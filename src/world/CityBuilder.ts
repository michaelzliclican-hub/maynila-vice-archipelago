import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { getTrafficLightState, type CityLayout } from './CityLayout';
import type { MaterialRegistry } from '@/rendering/tslMaterials';
import type { ProceduralTexturePack } from '@/rendering/proceduralTextures';

export interface BuiltCity {
  group: THREE.Group;
  update: (dt: number, nightFactor: number) => void;
  dispose: () => void;
}

interface PbrMapSetLike {
  albedo?: THREE.Texture | null;
  normal?: THREE.Texture | null;
  roughness?: THREE.Texture | null;
  ao?: THREE.Texture | null;
}

type ExtendedTexturePack = ProceduralTexturePack & {
  asphaltPbr?: PbrMapSetLike;
  concretePbr?: PbrMapSetLike;
  cobblePbr?: PbrMapSetLike;
  oldTownPbr?: PbrMapSetLike;
  pierTimberPbr?: PbrMapSetLike;
  cbdGlassPbr?: PbrMapSetLike;
};

// Authentic weathered Metro Manila photographic palette (zero bright pastels / cartoon swatches)
const PALETTE = {
  weatheredConcrete: '#8c8880',
  agedConcreteDark: '#6c6a64',
  grimyStone: '#7d786f',
  mossyAdobe: '#827765',
  agedPlasterWarm: '#9c8b73',
  agedPlasterOchre: '#a18c68',
  fadedTerracotta: '#8c5442',
  agedBrickRed: '#853c32',
  dpwhGreen: '#0d4a2b',
  fadedUtilityTeal: '#3a595c',
  sunBleachedOchre: '#9c7d42',
  weatheredMaroon: '#6e322e',
  dustyOffWhite: '#c2bbb0',
  oxidizedIron: '#24282e',
  galvanizedSteel: '#7a8087',
  darkSteel: '#31363d',
  anodizedAluminum: '#252b33',
  agedNarra: '#4d3524',
  weatheredHardwood: '#564334',
  weatheredRoadWhite: '#bdb7ab',
  weatheredRoadAmber: '#b38934',
  palmDark: '#233b20',
  palmMid: '#304a27',
  palmYoung: '#3d5830',
  palmDry: '#6c5b39',
  canopyDark: '#2f4827',
  canopyMid: '#3b5730',
  canopyOlive: '#476338',
  bougainvilleaDeep: '#8c314e',
  bougainvilleaRust: '#9a4638',
} as const;

interface InstanceEntry {
  matrix: THREE.Matrix4;
  color?: THREE.Color;
}

class InstanceBucket {
  private readonly entries: InstanceEntry[] = [];

  push(matrix: THREE.Matrix4, colorHex?: string): void {
    this.entries.push({
      matrix: matrix.clone(),
      color: colorHex ? new THREE.Color(colorHex) : undefined,
    });
  }

  pushTRS(
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
    sx = 1,
    sy = 1,
    sz = 1,
    colorHex?: string,
  ): void {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz));
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      q,
      new THREE.Vector3(sx, sy, sz),
    );
    this.entries.push({
      matrix: m,
      color: colorHex ? new THREE.Color(colorHex) : undefined,
    });
  }

  get count(): number {
    return this.entries.length;
  }

  build(
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    opts?: { castShadow?: boolean; receiveShadow?: boolean },
  ): THREE.InstancedMesh | null {
    if (this.entries.length === 0) return null;
    const mesh = new THREE.InstancedMesh(geometry, material, this.entries.length);
    let hasColor = false;
    for (let i = 0; i < this.entries.length; i++) {
      const e = this.entries[i];
      mesh.setMatrixAt(i, e.matrix);
      if (e.color) {
        mesh.setColorAt(i, e.color);
        hasColor = true;
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (hasColor && mesh.instanceColor) {
      mesh.instanceColor.needsUpdate = true;
    }
    mesh.castShadow = opts?.castShadow ?? false;
    mesh.receiveShadow = opts?.receiveShadow ?? false;
    mesh.computeBoundingSphere();
    return mesh;
  }
}

/**
 * Safely merges multiple simple BufferGeometries (position, normal, uv)
 * into one non-indexed BufferGeometry without external addon dependencies.
 */
function mergeSimpleGeometries(geometries: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const nonIndexed = geometries.map((g) => {
    const cloned = g.index ? g.toNonIndexed() : g.clone();
    if (!cloned.attributes.normal) cloned.computeVertexNormals();
    g.dispose();
    return cloned;
  });

  let totalVerts = 0;
  for (const g of nonIndexed) {
    totalVerts += g.attributes.position.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);

  let offset = 0;
  for (const g of nonIndexed) {
    const pos = g.attributes.position as THREE.BufferAttribute;
    const norm = g.attributes.normal as THREE.BufferAttribute;
    const uv = g.attributes.uv as THREE.BufferAttribute | undefined;
    const count = pos.count;

    for (let i = 0; i < count; i++) {
      const vi = (offset + i) * 3;
      positions[vi] = pos.getX(i);
      positions[vi + 1] = pos.getY(i);
      positions[vi + 2] = pos.getZ(i);

      normals[vi] = norm.getX(i);
      normals[vi + 1] = norm.getY(i);
      normals[vi + 2] = norm.getZ(i);

      const ti = (offset + i) * 2;
      if (uv) {
        uvs[ti] = uv.getX(i);
        uvs[ti + 1] = uv.getY(i);
      } else {
        uvs[ti] = 0;
        uvs[ti + 1] = 0;
      }
    }
    offset += count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.setAttribute('uv1', new THREE.BufferAttribute(uvs.slice(), 2));
  merged.computeBoundingSphere();
  return merged;
}

function createCanvasTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  repeatX = 1,
  repeatY = 1,
  isColor = true,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  draw(ctx, width, height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function makeStandardPbrMaterial(
  baseOpts: THREE.MeshStandardMaterialParameters,
  pbr?: PbrMapSetLike,
  opts?: {
    fallbackMap?: THREE.Texture | null;
    normalScale?: number;
    aoIntensity?: number;
  },
): THREE.MeshStandardMaterial {
  const params: THREE.MeshStandardMaterialParameters = { ...baseOpts };
  const albedo = pbr?.albedo ?? opts?.fallbackMap ?? undefined;
  if (albedo) params.map = albedo;
  if (pbr?.normal) {
    params.normalMap = pbr.normal;
    const ns = opts?.normalScale ?? 0.85;
    params.normalScale = new THREE.Vector2(ns, ns);
  }
  if (pbr?.roughness) {
    params.roughnessMap = pbr.roughness;
    params.roughness = 1.0;
  }
  if (pbr?.ao) {
    params.aoMap = pbr.ao;
    params.aoMapIntensity = opts?.aoIntensity ?? 0.8;
  }
  return new THREE.MeshStandardMaterial(params);
}

/**
 * Builds a gracefully curved, ringed/scarred coconut palm trunk
 * leaning along +Z (so rotY = -PI/2 tilts westward toward Manila Bay).
 */
function buildSlenderPalmTrunkGeometry(
  refHeight: number,
  leanDist: number,
): { geometry: THREE.BufferGeometry; tipLocal: THREE.Vector3 } {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, refHeight * 0.32, leanDist * 0.22),
    new THREE.Vector3(0, refHeight * 0.7, leanDist * 0.64),
    new THREE.Vector3(0, refHeight, leanDist),
  ]);

  const lengthSegs = 20;
  const radialSegs = 9;
  const frames = curve.computeFrenetFrames(lengthSegs, false);

  const verts: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= lengthSegs; i++) {
    const t = i / lengthSegs;
    const p = curve.getPointAt(t);
    const N = frames.normals[i];
    const B = frames.binormals[i];

    // Natural coconut root buttress flare + authentic stepped leaf-scar rings + slender crown neck
    const rootFlare = Math.pow(Math.max(0, 1 - t * 5.2), 2.1) * 0.095;
    const crownSwell = Math.pow(Math.max(0, (t - 0.88) / 0.12), 2) * 0.032;
    const ringStep = 1 + Math.sin(t * Math.PI * 34) * 0.055 + Math.cos(t * Math.PI * 17) * 0.022;
    const r = (THREE.MathUtils.lerp(0.215, 0.096, Math.pow(t, 0.82)) + rootFlare + crownSwell) * ringStep;

    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const theta = u * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      const vx = p.x + (N.x * cosT + B.x * sinT) * r;
      const vy = p.y + (N.y * cosT + B.y * sinT) * r;
      const vz = p.z + (N.z * cosT + B.z * sinT) * r;

      verts.push(vx, vy, vz);
      uvs.push(u * 2, t * 10);
    }
  }

  const row = radialSegs + 1;
  for (let i = 0; i < lengthSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * row + j;
      const b = (i + 1) * row + j;
      const c = (i + 1) * row + (j + 1);
      const d = i * row + (j + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('uv1', new THREE.Float32BufferAttribute(uvs.slice(), 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();

  return { geometry, tipLocal: new THREE.Vector3(0, refHeight, leanDist) };
}

/**
 * Builds a lush, multi-pinna feathered coconut palm frond with realistic rachis spine
 * and drooping serrated tropical leaflets.
 */
function buildArchedFrondGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const length = 5.15;
  const segs = 12;

  // Curved central rachis rib spine
  const rachisPts: THREE.Vector3[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const z = t * length * 0.92;
    const y = Math.sin(t * Math.PI * 0.82) * 1.18 - t * t * 2.05;
    rachisPts.push(new THREE.Vector3(0, y, z));
  }

  for (let i = 0; i < segs; i++) {
    const a = rachisPts[i];
    const b = rachisPts[i + 1];
    const dir = new THREE.Vector3().subVectors(b, a);
    const segLen = dir.length();
    const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
    const t = (i + 0.5) / segs;
    const r = THREE.MathUtils.lerp(0.048, 0.012, t);
    const segGeo = new THREE.CylinderGeometry(r * 0.82, r, segLen * 1.05, 4);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    segGeo.applyQuaternion(q);
    segGeo.translate(mid.x, mid.y, mid.z);
    parts.push(segGeo);
  }

  // Feathered serrated leaflet blades sweeping cleanly along both sides of the rachis
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.15);
  const steps = 15;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const y = 0.15 + t * (length - 0.15);
    const env = Math.sin(Math.pow(t, 0.72) * Math.PI) * 0.68;
    const notch = i % 2 === 0 ? 0.58 : 1.0;
    shape.lineTo(Math.max(0.04, env * notch), y);
  }
  shape.lineTo(0, length + 0.12);
  for (let i = steps; i >= 1; i--) {
    const t = i / steps;
    const y = 0.15 + t * (length - 0.15);
    const env = Math.sin(Math.pow(t, 0.72) * Math.PI) * 0.68;
    const notch = i % 2 === 0 ? 0.58 : 1.0;
    shape.lineTo(-Math.max(0.04, env * notch), y);
  }
  shape.closePath();

  const bladeGeo = new THREE.ShapeGeometry(shape, 3);
  const pos = bladeGeo.attributes.position as THREE.BufferAttribute;
  const uv = bladeGeo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const t = Math.min(1, y / length);
    const forwardZ = y * 0.92;
    // Drooping leaflet skirt along lateral edges for lush organic volume
    const leafletDroop = Math.pow(Math.abs(x), 1.35) * (0.58 + t * 0.45);
    const archY = Math.sin(t * Math.PI * 0.82) * 1.18 - t * t * 2.05 - leafletDroop;
    pos.setXYZ(i, x, archY, forwardZ);
    uv.setXY(i, x * 0.8 + 0.5, t);
  }
  bladeGeo.computeVertexNormals();
  parts.push(bladeGeo);

  return mergeSimpleGeometries(parts);
}

/**
 * Builds an authentic multi-forked dark-bark urban tropical street tree trunk
 * (Narra / Mahogany / Acacia style — NO single pole sticks!).
 */
function buildMultiBranchTrunkGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const UP = new THREE.Vector3(0, 1, 0);

  const addLimb = (a: THREE.Vector3, b: THREE.Vector3, rBot: number, rTop: number, segs = 6) => {
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    if (len < 0.02) return;
    const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
    const g = new THREE.CylinderGeometry(rTop, rBot, len, segs);
    const q = new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize());
    g.applyQuaternion(q);
    g.translate(mid.x, mid.y, mid.z);
    parts.push(g);
  };

  // Flared root collar & slightly crooked main trunk
  addLimb(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.04, 1.05, -0.03), 0.24, 0.16, 7);
  addLimb(new THREE.Vector3(0.04, 1.0, -0.03), new THREE.Vector3(-0.02, 1.95, 0.04), 0.16, 0.12, 7);

  // 5 primary diverging structural boughs + secondary forks into crown
  const boughs: Array<{ mid: [number, number, number]; tip: [number, number, number]; twig: [number, number, number] }> = [
    { mid: [0.58, 2.65, 0.44], tip: [1.15, 3.25, 0.82], twig: [0.85, 3.45, 0.2] },
    { mid: [-0.62, 2.62, 0.36], tip: [-1.18, 3.18, 0.72], twig: [-0.88, 3.38, -0.1] },
    { mid: [0.12, 2.75, -0.68], tip: [0.35, 3.32, -1.25], twig: [-0.28, 3.42, -1.05] },
    { mid: [-0.46, 2.82, -0.45], tip: [-0.92, 3.48, -0.86], twig: [-0.4, 3.68, -0.58] },
    { mid: [0.42, 2.95, -0.22], tip: [0.76, 3.72, -0.35], twig: [0.06, 3.92, 0.18] },
  ];

  const forkOrigin = new THREE.Vector3(-0.02, 1.88, 0.04);
  for (const b of boughs) {
    const midV = new THREE.Vector3(...b.mid);
    const tipV = new THREE.Vector3(...b.tip);
    const twigV = new THREE.Vector3(...b.twig);
    addLimb(forkOrigin, midV, 0.095, 0.062, 5);
    addLimb(midV, tipV, 0.06, 0.028, 4);
    addLimb(midV, twigV, 0.048, 0.022, 4);
  }

  return mergeSimpleGeometries(parts);
}

/**
 * Builds an irregular natural multi-cluster leafy tropical tree canopy out of
 * overlapping angled/cupped leaf-sprig cards positioned around the multi-forked boughs
 * (ZERO lollipop spheres or faceted icosahedra!).
 */
function buildLeafyTreeCanopyGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const clusters: Array<[number, number, number, number]> = [
    // Lower/outer spreading bough clusters
    [1.15, 3.28, 0.82, 1.38],
    [-1.18, 3.22, 0.72, 1.35],
    [0.35, 3.35, -1.24, 1.36],
    [-0.95, 3.45, -0.88, 1.32],
    [0.92, 3.48, -0.38, 1.28],
    [-0.18, 3.12, 1.05, 1.24],
    [0.72, 3.05, 0.12, 1.18],
    [-0.78, 3.15, -0.05, 1.22],
    // Mid-crown layered foliage
    [0.52, 3.82, 0.45, 1.3],
    [-0.55, 3.85, 0.36, 1.28],
    [0.12, 3.92, -0.64, 1.32],
    [-0.45, 3.96, -0.42, 1.2],
    [0.64, 3.74, -0.25, 1.2],
    // Irregular asymmetric upper crown tufts
    [0.08, 4.35, 0.14, 1.26],
    [-0.36, 4.24, -0.12, 1.08],
    [0.42, 4.22, -0.08, 1.06],
    [0.02, 4.18, 0.56, 1.04],
  ];

  // Each cluster is 3 crossed/pitched curved foliage cards for rich 3D parallax & dappled shadow
  for (let i = 0; i < clusters.length; i++) {
    const [cx, cy, cz, sz] = clusters[i];
    const baseYaw = i * 1.17;
    for (let k = 0; k < 3; k++) {
      const card = new THREE.PlaneGeometry(sz * 1.25, sz * 1.05, 2, 2);
      // Slight dome/cup curvature on card so lighting wraps organically
      const p = card.attributes.position as THREE.BufferAttribute;
      for (let v = 0; v < p.count; v++) {
        const vx = p.getX(v);
        const vy = p.getY(v);
        const bend = -(vx * vx + vy * vy) * 0.18;
        p.setZ(v, bend);
      }
      card.computeVertexNormals();
      const pitch = k === 0 ? -Math.PI * 0.42 : k === 1 ? 0.52 : -0.48;
      const roll = k === 0 ? 0.18 : (k - 1.5) * 0.34;
      card.rotateX(pitch);
      card.rotateZ(roll);
      card.rotateY(baseYaw + (k * Math.PI) / 3);
      card.translate(cx, cy, cz);
      parts.push(card);
    }
  }

  return mergeSimpleGeometries(parts);
}

/**
 * Builds an authentic tapered concrete Jersey barrier (extruded profile: wide flared base,
 * angled lower deflectors, narrow upper wall).
 */
function buildJerseyBarrierGeometry(length = 2.6): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.31, 0);
  shape.lineTo(0.31, 0);
  shape.lineTo(0.31, 0.14);
  shape.lineTo(0.16, 0.38);
  shape.lineTo(0.11, 0.92);
  shape.lineTo(-0.11, 0.92);
  shape.lineTo(-0.16, 0.38);
  shape.lineTo(-0.31, 0.14);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: length,
    bevelEnabled: false,
    steps: 1,
  });
  geo.translate(0, 0, -length * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a single cantilevered traffic light signal head housing with 3 protruding sun visors.
 */
function buildTrafficSignalHousingGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    // Main rectangular polycarbonate housing + rear backplate (lenses face -Z toward intersection/oncoming traffic)
    new THREE.BoxGeometry(0.42, 1.18, 0.34),
    new THREE.BoxGeometry(0.56, 1.32, 0.05).translate(0, 0, 0.17),
  ];
  // 3 cylindrical hooded sun visors over Red, Amber, Green lenses protruding along -Z
  for (const ly of [0.34, 0, -0.34]) {
    const visor = new THREE.CylinderGeometry(0.135, 0.135, 0.24, 10, 1, true, -Math.PI * 0.55, Math.PI * 1.1);
    visor.rotateX(Math.PI * 0.5);
    visor.rotateZ(Math.PI);
    visor.translate(0, ly, -0.25);
    parts.push(visor);
  }
  return mergeSimpleGeometries(parts);
}

export function buildCity(
  layout: CityLayout,
  world: RAPIER.World,
  materials: MaterialRegistry,
  textures: ProceduralTexturePack,
): BuiltCity {
  const extTextures = textures as ExtendedTexturePack;
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const localMaterials: THREE.Material[] = [];
  const localTextures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    if (!g.attributes.normal) {
      g.computeVertexNormals();
    }
    if (g.attributes.uv && !g.attributes.uv1) {
      g.setAttribute('uv1', g.attributes.uv);
    }
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    localMaterials.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T | null): T | null => {
    if (t) localTextures.push(t);
    return t;
  };

  // =========================================================================
  // LOCAL PROCEDURAL PHOTOREALISTIC TEXTURES (WEATHERED METRO MANILA)
  // =========================================================================

  // 1. Sun-faded, rain-streaked striped sari-sari / market tarpaulin awnings
  const makeWeatheredAwningTex = (stripeColor: string, baseColor = PALETTE.dustyOffWhite) =>
    trackTex(
      createCanvasTexture(
        128,
        128,
        (ctx, w, h) => {
          ctx.fillStyle = baseColor;
          ctx.fillRect(0, 0, w, h);
          ctx.fillStyle = stripeColor;
          const stripeW = w / 8;
          for (let i = 0; i < 8; i += 2) {
            ctx.fillRect(i * stripeW, 0, stripeW, h);
          }
          // Tropical monsoon grime streaks & sun-faded wash
          const grimeGrad = ctx.createLinearGradient(0, 0, 0, h);
          grimeGrad.addColorStop(0, 'rgba(32, 28, 22, 0.24)');
          grimeGrad.addColorStop(0.3, 'rgba(220, 210, 190, 0.1)');
          grimeGrad.addColorStop(0.85, 'rgba(36, 30, 24, 0.14)');
          grimeGrad.addColorStop(1, 'rgba(24, 20, 16, 0.42)');
          ctx.fillStyle = grimeGrad;
          ctx.fillRect(0, 0, w, h);
          for (let x = 6; x < w; x += 14) {
            ctx.fillStyle = 'rgba(28, 24, 20, 0.12)';
            ctx.fillRect(x, 0, 2, h);
          }
        },
        2,
        1,
      ),
    );

  const awningTextures = [
    makeWeatheredAwningTex(PALETTE.agedBrickRed),
    makeWeatheredAwningTex(PALETTE.fadedUtilityTeal),
    makeWeatheredAwningTex(PALETTE.sunBleachedOchre),
    makeWeatheredAwningTex(PALETTE.weatheredMaroon),
  ];

  // 2. Aged Intramuros dark-wood Capiz shell window panes (slightly yellowed & weathered)
  const capizAlbedoTex = trackTex(
    createCanvasTexture(128, 128, (ctx, w, h) => {
      ctx.fillStyle = '#332217';
      ctx.fillRect(0, 0, w, h);
      const pad = 10;
      const cols = 4;
      const rows = 5;
      const cw = (w - pad * 2) / cols;
      const ch = (h - pad * 2) / rows;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const v = (r * 7 + c * 13) % 3;
          ctx.fillStyle = v === 0 ? '#c4ba9e' : v === 1 ? '#b2a68d' : '#a89b82';
          ctx.fillRect(pad + c * cw + 2, pad + r * ch + 2, cw - 4, ch - 4);
          // Subtle aged corner dust
          ctx.fillStyle = 'rgba(42, 30, 20, 0.16)';
          ctx.fillRect(pad + c * cw + 2, pad + r * ch + 2, cw - 4, 3);
        }
      }
      ctx.strokeStyle = '#24160e';
      ctx.lineWidth = 4;
      ctx.strokeRect(pad, pad, w - pad * 2, h - pad * 2);
    }),
  );

  const capizEmissiveTex = trackTex(
    createCanvasTexture(128, 128, (ctx, w, h) => {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, w, h);
      const pad = 10;
      const cols = 4;
      const rows = 5;
      const cw = (w - pad * 2) / cols;
      const ch = (h - pad * 2) / rows;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          ctx.fillStyle = (r + c) % 2 === 0 ? '#e8a855' : '#bf7f38';
          ctx.fillRect(pad + c * cw + 3, pad + r * ch + 3, cw - 6, ch - 6);
        }
      }
    }),
  );

  // 3. Aged louvered hardwood shutters texture
  const shutterLouverTex = trackTex(
    createCanvasTexture(64, 128, (ctx, w, h) => {
      ctx.fillStyle = '#757575';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#333333';
      ctx.lineWidth = 5;
      ctx.strokeRect(3, 3, w - 6, h - 6);
      for (let y = 10; y < h - 10; y += 7) {
        ctx.fillStyle = 'rgba(0,0,0,0.42)';
        ctx.fillRect(7, y, w - 14, 3);
        ctx.fillStyle = 'rgba(255,255,255,0.16)';
        ctx.fillRect(7, y + 3, w - 14, 2);
      }
    }),
  );

  // 4. Photographic ringed/scarred coconut palm bark texture
  const palmBarkTex = trackTex(
    createCanvasTexture(
      128,
      256,
      (ctx, w, h) => {
        const g = ctx.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, '#726554');
        g.addColorStop(0.55, '#655849');
        g.addColorStop(1, '#4d4438');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
        // Horizontal leaf-scar rings with dark underside crevices & pale grey sun-bleached ridges
        for (let y = 0; y < h; y += 11) {
          const jitter = ((y * 17) % 5) - 2;
          ctx.fillStyle = 'rgba(32, 24, 18, 0.45)';
          ctx.fillRect(0, y, w, 3);
          ctx.fillStyle = 'rgba(170, 158, 138, 0.26)';
          ctx.fillRect(0, y + 3 + (jitter > 0 ? 1 : 0), w, 2);
        }
        // Vertical fibrous bark fissures
        for (let x = 2; x < w; x += 6) {
          ctx.fillStyle = x % 12 === 2 ? 'rgba(28, 22, 16, 0.22)' : 'rgba(145, 135, 118, 0.14)';
          ctx.fillRect(x, 0, 2, h);
        }
      },
      1,
      2,
    ),
  );

  // 5. Rough dark tropical urban tree bark texture
  const treeBarkTex = trackTex(
    createCanvasTexture(
      128,
      128,
      (ctx, w, h) => {
        ctx.fillStyle = '#3d332a';
        ctx.fillRect(0, 0, w, h);
        for (let x = 0; x < w; x += 5) {
          ctx.fillStyle = x % 10 === 0 ? 'rgba(20, 15, 11, 0.45)' : 'rgba(98, 86, 72, 0.22)';
          ctx.fillRect(x, 0, 2 + (x % 3), h);
        }
        for (let y = 0; y < h; y += 16) {
          ctx.fillStyle = 'rgba(24, 20, 16, 0.25)';
          ctx.fillRect(0, y, w, 2);
        }
      },
      2,
      3,
    ),
  );

  // 6. Alpha-tested natural tropical compound-leaf foliage cluster texture (NO cartoon blobs!)
  const tropicalLeafClusterTex = trackTex(
    createCanvasTexture(256, 256, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      // Draw radial twigs & layered elliptical tropical leaflets
      const cx = w * 0.5;
      const cy = h * 0.5;
      ctx.strokeStyle = '#2d261c';
      ctx.lineWidth = 3;
      for (let b = 0; b < 7; b++) {
        const ang = (b / 7) * Math.PI * 2 + 0.2;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(ang) * 95, cy + Math.sin(ang) * 95);
        ctx.stroke();
      }
      const greens = ['#1f351b', '#284122', '#314c29', '#3a572f', '#243a1f', '#445d34'];
      // Deterministic scatter of 115 realistic pointed tropical leaflets
      let seed = 4219;
      const rnd = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      for (let i = 0; i < 115; i++) {
        const rad = Math.pow(rnd(), 0.65) * 104;
        const ang = rnd() * Math.PI * 2;
        const lx = cx + Math.cos(ang) * rad;
        const ly = cy + Math.sin(ang) * rad;
        const leafLen = 14 + rnd() * 14;
        const leafW = 5 + rnd() * 4.5;
        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(ang + (rnd() - 0.5) * 0.9);
        ctx.fillStyle = greens[Math.floor(rnd() * greens.length)];
        ctx.beginPath();
        ctx.ellipse(0, 0, leafLen, leafW, 0, 0, Math.PI * 2);
        ctx.fill();
        // Subtle central leaf vein
        ctx.strokeStyle = 'rgba(130, 152, 96, 0.24)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(-leafLen * 0.7, 0);
        ctx.lineTo(leafLen * 0.7, 0);
        ctx.stroke();
        ctx.restore();
      }
    }),
  );
  if (tropicalLeafClusterTex) {
    tropicalLeafClusterTex.wrapS = THREE.ClampToEdgeWrapping;
    tropicalLeafClusterTex.wrapT = THREE.ClampToEdgeWrapping;
  }

  // 7. Authentic weathered Intramuros stone & oxidized-bronze archway plaque
  const intramurosBannerTex = trackTex(
    createCanvasTexture(1024, 192, (ctx, w, h) => {
      // Aged mossy limestone background
      ctx.fillStyle = '#7c7364';
      ctx.fillRect(0, 0, w, h);
      // Weathering mottled wash
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, 'rgba(34, 32, 26, 0.42)');
      grad.addColorStop(0.5, 'rgba(130, 120, 102, 0.12)');
      grad.addColorStop(1, 'rgba(30, 36, 26, 0.48)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      // Oxidized dark bronze inset plaque
      ctx.fillStyle = '#2d2822';
      ctx.fillRect(26, 22, w - 52, h - 44);
      ctx.strokeStyle = '#8f7b56';
      ctx.lineWidth = 5;
      ctx.strokeRect(34, 30, w - 68, h - 60);
      ctx.strokeStyle = '#5c4e36';
      ctx.lineWidth = 2;
      ctx.strokeRect(42, 38, w - 84, h - 76);
      // Engraved antique brass lettering
      ctx.fillStyle = '#c8b282';
      ctx.font = '700 54px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('INTRAMUROS  •  MAYNILA', w * 0.5, h * 0.52);
    }),
  );

  // 8. Fallback weathered sun-bleached pier timber (when pierTimberPbr isn't supplied)
  const pierDeckFallbackTex = trackTex(
    createCanvasTexture(
      512,
      512,
      (ctx, w, h) => {
        ctx.fillStyle = '#4e4137';
        ctx.fillRect(0, 0, w, h);
        const planks = 12;
        const ph = h / planks;
        for (let i = 0; i < planks; i++) {
          const shade = ((i * 37) % 5) - 2;
          const r = 82 + shade * 6;
          const g = 70 + shade * 5;
          const b = 59 + shade * 4;
          ctx.fillStyle = `rgb(${r},${g},${b})`;
          ctx.fillRect(0, i * ph + 2, w, ph - 4);
          ctx.fillStyle = 'rgba(28, 22, 18, 0.22)';
          ctx.fillRect(0, i * ph + ph * 0.35, w, 2);
          ctx.fillRect(0, i * ph + ph * 0.72, w, 1.5);
          const jointX = ((i * 157 + 80) % (w - 40)) + 20;
          ctx.fillStyle = '#241c16';
          ctx.fillRect(jointX, i * ph, 3, ph);
          ctx.fillRect(0, i * ph, w, 3);
        }
      },
      12,
      6,
    ),
  );

  // 9. Smoked reflective Makati/BGC corporate lobby glazing (refined champagne interior cove — zero flat orange slabs!)
  const cbdLobbyAlbedoTex = trackTex(
    createCanvasTexture(256, 128, (ctx, w, h) => {
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, '#0f1720');
      grad.addColorStop(0.45, '#131d27');
      grad.addColorStop(1, '#0b1118');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      // Subtle recessed warm architectural ceiling cove strip only along upper transom
      const coveG = ctx.createLinearGradient(0, 8, 0, 32);
      coveG.addColorStop(0, 'rgba(235, 214, 182, 0.28)');
      coveG.addColorStop(1, 'rgba(235, 214, 182, 0.0)');
      ctx.fillStyle = coveG;
      ctx.fillRect(6, 8, w - 12, 24);
      // Faint cool-marble interior structural piers behind smoked glass
      ctx.fillStyle = 'rgba(130, 146, 162, 0.09)';
      for (let i = 0; i < 4; i++) {
        ctx.fillRect(20 + i * 62, 34, 36, 68);
      }
      // Subtle diagonal architectural glass reflection glint
      ctx.fillStyle = 'rgba(175, 204, 224, 0.12)';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(w * 0.36, 0);
      ctx.lineTo(w * 0.14, h);
      ctx.lineTo(0, h);
      ctx.closePath();
      ctx.fill();
      // Crisp dark-anodized aluminum mullions & horizontal transoms
      ctx.fillStyle = '#252d36';
      for (let x = 0; x <= w; x += 32) {
        ctx.fillRect(x - 2, 0, 4, h);
      }
      ctx.fillRect(0, 0, w, 5);
      ctx.fillRect(0, 32, w, 4);
      ctx.fillRect(0, h - 6, w, 6);
      // Brushed stainless double corporate revolving/glass entry doors
      ctx.strokeStyle = '#606c78';
      ctx.lineWidth = 2;
      ctx.strokeRect(w * 0.5 - 30, 36, 28, h - 42);
      ctx.strokeRect(w * 0.5 + 2, 36, 28, h - 42);
    }),
  );

  const cbdLobbyEmissiveTex = trackTex(
    createCanvasTexture(256, 128, (ctx, w, h) => {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, w, h);
      // Delicate recessed champagne ceiling cove + soft dim lobby reception bounce (never an orange slab!)
      for (let x = 5; x < w; x += 32) {
        const topG = ctx.createLinearGradient(0, 6, 0, 30);
        topG.addColorStop(0, '#ead8b6');
        topG.addColorStop(0.45, '#7a684c');
        topG.addColorStop(1, '#141210');
        ctx.fillStyle = topG;
        ctx.fillRect(x, 6, 22, 24);

        const lowG = ctx.createLinearGradient(0, 38, 0, h - 8);
        lowG.addColorStop(0, '#3a3228');
        lowG.addColorStop(0.5, '#1c1916');
        lowG.addColorStop(1, '#080808');
        ctx.fillStyle = lowG;
        ctx.fillRect(x + 2, 38, 18, h - 48);
      }
    }),
  );

  // 10. Gritty weathered Poblacion sari-sari / karinderya storefront glazing + rolled steel shutter header
  const oldTownShopAlbedoTex = trackTex(
    createCanvasTexture(256, 128, (ctx, w, h) => {
      ctx.fillStyle = '#36261b';
      ctx.fillRect(0, 0, w, h);
      // Corrugated steel roll-up shutter housing at top
      ctx.fillStyle = '#4e5256';
      ctx.fillRect(0, 0, w, 15);
      ctx.fillStyle = '#303337';
      ctx.fillRect(0, 13, w, 3);
      // Grimy tiled lower wainscot
      ctx.fillStyle = '#36322d';
      ctx.fillRect(0, h - 34, w, 34);
      for (let i = 0; i < 4; i++) {
        const px = 10 + i * 60;
        const grad = ctx.createLinearGradient(0, 18, 0, h - 38);
        grad.addColorStop(0, '#1e1b18');
        grad.addColorStop(0.55, '#2d2721');
        grad.addColorStop(1, '#171411');
        ctx.fillStyle = grad;
        ctx.fillRect(px, 18, 50, h - 56);
        // Subtle muted interior shelf stock silhouettes
        ctx.fillStyle = 'rgba(128, 78, 62, 0.24)';
        ctx.fillRect(px + 5, 48, 40, 5);
        ctx.fillStyle = 'rgba(62, 92, 90, 0.24)';
        ctx.fillRect(px + 5, 66, 40, 5);
        // Security iron grille bars across shop glass
        ctx.strokeStyle = '#202224';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(px, 34);
        ctx.lineTo(px + 50, 34);
        ctx.moveTo(px + 25, 18);
        ctx.lineTo(px + 25, h - 38);
        ctx.stroke();
      }
    }),
  );

  const oldTownShopEmissiveTex = trackTex(
    createCanvasTexture(256, 128, (ctx, w, h) => {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 4; i++) {
        const px = 12 + i * 60;
        const grad = ctx.createLinearGradient(0, 20, 0, h - 40);
        grad.addColorStop(0, '#e5c690');
        grad.addColorStop(0.38, '#544028');
        grad.addColorStop(1, '#120d08');
        ctx.fillStyle = grad;
        ctx.fillRect(px, 20, 46, h - 58);
      }
    }),
  );

  // 11. Authentic Metro Manila weathered local shop signboards (replaces solid neon blocks!)
  const makeLocalShopSignTex = (title: string, subtitle: string, bg: string, fg: string, accent: string) =>
    trackTex(
      createCanvasTexture(512, 96, (ctx, w, h) => {
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = accent;
        ctx.fillRect(0, 0, w, 10);
        ctx.fillRect(0, h - 10, w, 10);
        ctx.fillStyle = fg;
        ctx.font = '800 36px Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(title, w * 0.5, h * 0.42);
        ctx.font = '600 18px Arial, sans-serif';
        ctx.fillStyle = '#d4cdc0';
        ctx.fillText(subtitle, w * 0.5, h * 0.76);
        // Subtle tropical dust & sun-fade overlay
        ctx.fillStyle = 'rgba(24, 22, 18, 0.22)';
        ctx.fillRect(0, 0, w, 18);
      }),
    );

  const localShopSignMats = [
    makeLocalShopSignTex('SARI-SARI STORE', 'COLD DRINKS • LOAD • MERIENDA', '#6e2522', '#e8dfd0', '#a67f32'),
    makeLocalShopSignTex('KARINDERYA & TAPSILOG', 'OPEN 24 HRS • LUTONG BAHAY', '#233c47', '#e5decb', '#9c5a2c'),
    makeLocalShopSignTex('MANILA HARDWARE', 'ELECTRICAL • PLUMBING • AUTO', '#26382b', '#e2dcd0', '#8f7230'),
    makeLocalShopSignTex('POBLACION BARBERS', 'HAIR CUT • SHAVE • COFFEE', '#382a23', '#e0d6c6', '#7d372f'),
  ].map((tex) =>
    trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        map: tex ?? undefined,
        emissive: new THREE.Color('#ffda9e'),
        emissiveMap: tex ?? undefined,
        emissiveIntensity: 0.25,
        roughness: 0.48,
        metalness: 0.08,
      }),
    ),
  );

  // 12. Cast-iron Manhole Cover texture
  const manholeTex = trackTex(
    createCanvasTexture(128, 128, (ctx, w, h) => {
      const cx = w * 0.5;
      const cy = h * 0.5;
      ctx.fillStyle = '#2c2f33';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#181a1d';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(cx, cy, 56, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#474b52';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy, 46, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, 24, 0, Math.PI * 2);
      ctx.stroke();
      // Embossed radial waffle grip pattern
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * 24, cy + Math.sin(a) * 24);
        ctx.lineTo(cx + Math.cos(a) * 46, cy + Math.sin(a) * 46);
        ctx.stroke();
      }
      // Subtle rust & asphalt dust in crevices
      ctx.fillStyle = 'rgba(84, 58, 38, 0.22)';
      ctx.beginPath();
      ctx.arc(cx, cy, 54, 0, Math.PI * 2);
      ctx.fill();
    }),
  );

  // 13. Roadside Storm Drain Grate texture
  const drainGrateTex = trackTex(
    createCanvasTexture(128, 128, (ctx, w, h) => {
      ctx.fillStyle = '#36393e';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#52565c';
      ctx.lineWidth = 8;
      ctx.strokeRect(4, 4, w - 8, h - 8);
      // Dark drainage slots
      ctx.fillStyle = '#0c0d0f';
      for (let y = 14; y < h - 14; y += 14) {
        ctx.fillRect(14, y, w * 0.36, 7);
        ctx.fillRect(w * 0.56, y, w * 0.32, 7);
      }
      // Rust tint along frame
      ctx.fillStyle = 'rgba(92, 54, 34, 0.22)';
      ctx.fillRect(0, 0, w, 12);
      ctx.fillRect(0, h - 12, w, 12);
    }),
  );

  // 14. Road Asphalt Oil Stain / Grime Decal texture
  const oilStainTex = trackTex(
    createCanvasTexture(128, 128, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      const g = ctx.createRadialGradient(w * 0.5, h * 0.5, 4, w * 0.5, h * 0.5, w * 0.46);
      g.addColorStop(0.0, 'rgba(10, 11, 13, 0.72)');
      g.addColorStop(0.35, 'rgba(14, 16, 18, 0.45)');
      g.addColorStop(0.7, 'rgba(20, 22, 24, 0.16)');
      g.addColorStop(1.0, 'rgba(20, 22, 24, 0.0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      // Secondary eccentric oil splatter lobes
      const g2 = ctx.createRadialGradient(w * 0.38, h * 0.62, 2, w * 0.38, h * 0.62, w * 0.24);
      g2.addColorStop(0, 'rgba(8, 9, 11, 0.55)');
      g2.addColorStop(1, 'rgba(8, 9, 11, 0.0)');
      ctx.fillStyle = g2;
      ctx.fillRect(0, 0, w, h);
    }),
  );
  if (oilStainTex) {
    oilStainTex.wrapS = THREE.ClampToEdgeWrapping;
    oilStainTex.wrapT = THREE.ClampToEdgeWrapping;
  }

  // 15. Twin Rubber Tire Skid Mark Decal texture
  const tireSkidTex = trackTex(
    createCanvasTexture(128, 256, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      const drawTrack = (tx: number) => {
        const g = ctx.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0.0, 'rgba(12, 13, 15, 0.0)');
        g.addColorStop(0.18, 'rgba(12, 13, 15, 0.44)');
        g.addColorStop(0.55, 'rgba(10, 11, 13, 0.52)');
        g.addColorStop(0.84, 'rgba(12, 13, 15, 0.36)');
        g.addColorStop(1.0, 'rgba(12, 13, 15, 0.0)');
        ctx.fillStyle = g;
        ctx.fillRect(tx - 10, 0, 20, h);
        // Subtle tire tread micro-grooves
        ctx.fillStyle = 'rgba(28, 30, 34, 0.22)';
        ctx.fillRect(tx - 3, 20, 2, h - 40);
        ctx.fillRect(tx + 2, 20, 2, h - 40);
      };
      drawTrack(w * 0.26);
      drawTrack(w * 0.74);
    }),
  );
  if (tireSkidTex) {
    tireSkidTex.wrapS = THREE.ClampToEdgeWrapping;
    tireSkidTex.wrapT = THREE.ClampToEdgeWrapping;
  }

  // 16. Reflective Yellow/Black Chevron Hazard Strip texture (for Concrete Jersey Barriers)
  const chevronHazardTex = trackTex(
    createCanvasTexture(
      256,
      64,
      (ctx, w, h) => {
        ctx.fillStyle = '#c49622';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#1b1d20';
        for (let x = -h; x < w + h; x += 48) {
          ctx.beginPath();
          ctx.moveTo(x, h);
          ctx.lineTo(x + 24, h);
          ctx.lineTo(x + 24 + h * 0.65, 0);
          ctx.lineTo(x + h * 0.65, 0);
          ctx.closePath();
          ctx.fill();
        }
        // Road grime weathering across chevron strip
        ctx.fillStyle = 'rgba(32, 30, 26, 0.24)';
        ctx.fillRect(0, h - 14, w, 14);
      },
      2,
      1,
    ),
  );

  // 17. High-Res Philippine DPWH / MMDA Green Directional Highway Gantry Sign generator (2048x512, glare-resistant!)
  const makeDpwhGantryTex = (line1: string, line2: string, routeBadge: string) => {
    const tex = trackTex(
      createCanvasTexture(2048, 512, (ctx, w, h) => {
        // Deep matte-reflectorized DPWH emerald highway green (resists headlight/sunset blowout)
        ctx.fillStyle = '#094a29';
        ctx.fillRect(0, 0, w, h);
        // Subtle weathering gradient
        const wGrad = ctx.createLinearGradient(0, 0, 0, h);
        wGrad.addColorStop(0, 'rgba(0, 0, 0, 0.16)');
        wGrad.addColorStop(0.42, 'rgba(255, 255, 255, 0.02)');
        wGrad.addColorStop(1, 'rgba(0, 0, 0, 0.24)');
        ctx.fillStyle = wGrad;
        ctx.fillRect(0, 0, w, h);
        // Crisp glare-balanced reflective white border
        ctx.strokeStyle = '#d4d8d2';
        ctx.lineWidth = 18;
        ctx.strokeRect(30, 30, w - 60, h - 60);
        // Vertical aluminum sign slat seams
        ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
        for (let sx = 512; sx < w; sx += 512) {
          ctx.fillRect(sx, 30, 5, h - 60);
        }
        // Philippine Route Shield badge on left
        ctx.fillStyle = '#d4d8d2';
        ctx.fillRect(80, 92, 260, 326);
        ctx.fillStyle = '#14171a';
        ctx.fillRect(96, 108, 228, 72);
        ctx.fillStyle = '#d8dcd6';
        ctx.font = '800 44px Arial, Helvetica, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('MMDA', 210, 146);
        ctx.fillStyle = '#111417';
        ctx.font = '900 102px Arial, Helvetica, sans-serif';
        ctx.fillText(routeBadge, 210, 304);

        // Main highway directional destinations (extra-crisp, bloom-safe luminance)
        ctx.fillStyle = '#e0e4de';
        ctx.font = '900 120px Arial, Helvetica, sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(line1, 396, 188);

        ctx.fillStyle = '#cfd8cd';
        ctx.font = '800 84px Arial, Helvetica, sans-serif';
        ctx.fillText(line2, 396, 352);
      }),
    );
    if (tex) tex.anisotropy = 16;
    return tex;
  };

  // 17B. Concrete Skyway Ramp deck texture with reflective directional launch chevrons
  const rampDeckTex = trackTex(
    createCanvasTexture(256, 512, (ctx, w, h) => {
      ctx.fillStyle = '#6f7276';
      ctx.fillRect(0, 0, w, h);
      // Weathered poured-concrete expansion joints & tire tracks
      ctx.fillStyle = 'rgba(26, 28, 32, 0.24)';
      ctx.fillRect(w * 0.18, 0, w * 0.18, h);
      ctx.fillRect(w * 0.64, 0, w * 0.18, h);
      ctx.fillStyle = 'rgba(30, 32, 36, 0.38)';
      for (let y = 0; y < h; y += 64) {
        ctx.fillRect(0, y, w, 4);
      }
      // Crisp yellow/white highway launch chevrons pointing toward +Z (high launch lip)
      ctx.strokeStyle = '#d8b248';
      ctx.lineWidth = 14;
      ctx.lineCap = 'square';
      for (let cy = 68; cy < h - 60; cy += 124) {
        ctx.beginPath();
        ctx.moveTo(w * 0.22, cy);
        ctx.lineTo(w * 0.5, cy + 44);
        ctx.lineTo(w * 0.78, cy);
        ctx.stroke();
      }
      // Side reflective white lane edge borders
      ctx.fillStyle = '#d4d0c5';
      ctx.fillRect(10, 0, 10, h);
      ctx.fillRect(w - 20, 0, 10, h);
    }),
  );

  // 18. Soft 2D teardrop alpha-gradient lamp glow mist (ALL 4 edges fade cleanly to 0 alpha)
  const lampGlowMistTex = trackTex(
    createCanvasTexture(128, 128, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      const img = ctx.createImageData(w, h);
      const data = img.data;
      for (let y = 0; y < h; y++) {
        const v = y / (h - 1);
        const vertIn = Math.min(1, v / 0.14);
        const vertOut = Math.pow(Math.max(0, 1 - v), 1.85);
        const vertEnv = vertIn * vertIn * vertOut;
        const halfSpread = 0.14 + v * 0.34;
        for (let x = 0; x < w; x++) {
          const u = (x / (w - 1)) * 2 - 1;
          const horiz = Math.exp(-(u * u) / (2 * halfSpread * halfSpread));
          const edgeMask = Math.pow(Math.max(0, 1 - Math.abs(u)), 1.4);
          const alpha = Math.max(0, Math.min(1, vertEnv * horiz * edgeMask * 1.12));
          const idx = (y * w + x) * 4;
          data[idx] = 255;
          data[idx + 1] = 214;
          data[idx + 2] = 148;
          data[idx + 3] = Math.round(alpha * 255);
        }
      }
      ctx.putImageData(img, 0, 0);
    }),
  );
  if (lampGlowMistTex) {
    lampGlowMistTex.wrapS = THREE.ClampToEdgeWrapping;
    lampGlowMistTex.wrapT = THREE.ClampToEdgeWrapping;
  }

  // 19. Soft radial bulb halo glow sprite texture
  const lampHaloTex = trackTex(
    createCanvasTexture(64, 64, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, 1, w * 0.5, h * 0.5, w * 0.48);
      grad.addColorStop(0.0, 'rgba(255, 236, 190, 0.92)');
      grad.addColorStop(0.28, 'rgba(255, 198, 120, 0.44)');
      grad.addColorStop(0.65, 'rgba(255, 168, 86, 0.11)');
      grad.addColorStop(1.0, 'rgba(255, 160, 76, 0.0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }),
  );
  if (lampHaloTex) {
    lampHaloTex.wrapS = THREE.ClampToEdgeWrapping;
    lampHaloTex.wrapT = THREE.ClampToEdgeWrapping;
  }

  // =========================================================================
  // SHARED PHOTOREALISTIC PBR MATERIALS (CONSUMING OPTIONAL pbr-textures MAPS)
  // =========================================================================
  const concretePbr = extTextures.concretePbr;
  const cobblePbr = extTextures.cobblePbr;
  const oldTownPbr = extTextures.oldTownPbr;
  const pierTimberPbr = extTextures.pierTimberPbr;
  const cbdGlassPbr = extTextures.cbdGlassPbr;

  const weatheredConcreteMat = trackMat(
    makeStandardPbrMaterial(
      { color: concretePbr?.albedo ? '#d2cec6' : PALETTE.weatheredConcrete, roughness: 0.88, metalness: 0.03 },
      concretePbr,
      { normalScale: 0.9, aoIntensity: 0.85 },
    ),
  );
  const darkConcreteMat = trackMat(
    makeStandardPbrMaterial(
      { color: concretePbr?.albedo ? '#a4a098' : PALETTE.agedConcreteDark, roughness: 0.9, metalness: 0.04 },
      concretePbr,
      { normalScale: 0.95, aoIntensity: 0.9 },
    ),
  );
  const cbdGranitePodiumMat = trackMat(
    makeStandardPbrMaterial(
      { color: concretePbr?.albedo ? '#84868a' : '#585c62', roughness: 0.62, metalness: 0.14 },
      concretePbr,
      { normalScale: 0.55, aoIntensity: 0.75 },
    ),
  );
  const mossyAdobeMat = trackMat(
    makeStandardPbrMaterial(
      { color: concretePbr?.albedo ? '#9c8f7a' : PALETTE.mossyAdobe, roughness: 0.92, metalness: 0.02 },
      concretePbr,
      { normalScale: 1.0, aoIntensity: 0.9 },
    ),
  );
  const darkIronMat = trackMat(
    new THREE.MeshStandardMaterial({ color: PALETTE.oxidizedIron, roughness: 0.52, metalness: 0.74 }),
  );
  const galvanizedSteelMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#5c636b', roughness: 0.56, metalness: 0.52 }),
  );
  const darkSteelMat = trackMat(
    new THREE.MeshStandardMaterial({ color: PALETTE.darkSteel, roughness: 0.42, metalness: 0.7 }),
  );
  const anodizedMullionMat = trackMat(
    makeStandardPbrMaterial(
      { color: PALETTE.anodizedAluminum, roughness: 0.34, metalness: 0.82 },
      cbdGlassPbr ? { normal: cbdGlassPbr.normal } : undefined,
      { normalScale: 0.25 },
    ),
  );
  const brushedAluminumMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#6b737d', roughness: 0.32, metalness: 0.84 }),
  );
  const agedWoodMat = trackMat(
    makeStandardPbrMaterial(
      { color: pierTimberPbr?.albedo ? '#98826e' : PALETTE.agedNarra, roughness: 0.86, metalness: 0.03 },
      pierTimberPbr,
      { normalScale: 0.8 },
    ),
  );
  const weatheredTimberMat = trackMat(
    makeStandardPbrMaterial(
      { color: pierTimberPbr?.albedo ? '#8c7e70' : PALETTE.weatheredHardwood, roughness: 0.9, metalness: 0.03 },
      pierTimberPbr,
      { normalScale: 0.9 },
    ),
  );
  const terracottaRoofMat = trackMat(
    new THREE.MeshStandardMaterial({ color: PALETTE.fadedTerracotta, roughness: 0.86, metalness: 0.03 }),
  );
  const wireMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#14171c', roughness: 0.72, metalness: 0.22 }),
  );
  const concretePoleMat = trackMat(
    makeStandardPbrMaterial(
      { color: concretePbr?.albedo ? '#adaaa2' : '#7a7872', roughness: 0.92, metalness: 0.04 },
      concretePbr,
      { normalScale: 0.8 },
    ),
  );
  const ceramicInsulatorMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#cfc9bc', roughness: 0.32, metalness: 0.08 }),
  );
  const lobbyGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: cbdLobbyAlbedoTex ?? undefined,
      emissive: new THREE.Color('#f2d8ae'),
      emissiveMap: cbdLobbyEmissiveTex ?? undefined,
      emissiveIntensity: 0.14,
      roughness: 0.08,
      metalness: 0.86,
    }),
  );
  const oldTownShopMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: oldTownShopAlbedoTex ?? undefined,
      emissive: new THREE.Color('#e8c78e'),
      emissiveMap: oldTownShopEmissiveTex ?? undefined,
      emissiveIntensity: 0.1,
      roughness: 0.18,
      metalness: 0.42,
    }),
  );
  const pierDeckMat = trackMat(
    makeStandardPbrMaterial(
      {
        color: pierTimberPbr?.albedo || pierDeckFallbackTex ? '#c8bfb5' : '#59483b',
        roughness: 0.86,
        metalness: 0.04,
      },
      pierTimberPbr,
      { fallbackMap: pierDeckFallbackTex, normalScale: 1.0, aoIntensity: 0.85 },
    ),
  );
  const soilMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#382c22', roughness: 0.96, metalness: 0.01 }),
  );
  const cartDisplayMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#d8ceb8',
      emissive: new THREE.Color('#ffc46e'),
      emissiveIntensity: 0.28,
      roughness: 0.2,
      metalness: 0.22,
    }),
  );
  const capizWindowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: capizAlbedoTex ?? undefined,
      emissive: new THREE.Color('#ffb457'),
      emissiveMap: capizEmissiveTex ?? undefined,
      emissiveIntensity: 0.2,
      roughness: 0.46,
      metalness: 0.06,
    }),
  );
  const shutterMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: shutterLouverTex ?? undefined,
      roughness: 0.78,
      metalness: 0.05,
    }),
  );
  const cyanTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#4eaec0',
      emissive: new THREE.Color('#2c8da3'),
      emissiveIntensity: 0.9,
      roughness: 0.26,
      metalness: 0.35,
    }),
  );
  const beaconMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#dc2626',
      emissive: new THREE.Color('#ef4444'),
      emissiveIntensity: 3.0,
    }),
  );
  const helipadSurfaceMat = trackMat(
    makeStandardPbrMaterial(
      { color: concretePbr?.albedo ? '#62666c' : '#393e45', roughness: 0.84, metalness: 0.06 },
      concretePbr,
      { normalScale: 0.7 },
    ),
  );
  const helipadPaintMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#bda24b',
      emissive: new THREE.Color('#8a7128'),
      emissiveIntensity: 0.14,
      roughness: 0.64,
    }),
  );
  const helipadLightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#6ee7b7',
      emissive: new THREE.Color('#16a34a'),
      emissiveIntensity: 1.6,
    }),
  );
  const whiteTintableMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.78, metalness: 0.06 }),
  );
  const scuffedPlasticMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.5, metalness: 0.06 }),
  );
  const hvacMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#848a90', roughness: 0.58, metalness: 0.46 }),
  );
  const acUnitMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#aba69a', roughness: 0.66, metalness: 0.22 }),
  );
  const pvcPipeMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#4c5259', roughness: 0.54, metalness: 0.28 }),
  );
  const awningMaterials = awningTextures.map((tex, idx) =>
    trackMat(
      new THREE.MeshStandardMaterial({
        color: tex
          ? '#ffffff'
          : [PALETTE.agedBrickRed, PALETTE.fadedUtilityTeal, PALETTE.sunBleachedOchre, PALETTE.weatheredMaroon][idx],
        map: tex ?? undefined,
        roughness: 0.74,
        metalness: 0.02,
      }),
    ),
  );
  const lampGlowConeMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#ffd082',
      map: lampGlowMistTex ?? undefined,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    }),
  );
  const lampHaloMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#ffdb9c',
      map: lampHaloTex ?? undefined,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    }),
  );
  const spotlightLensMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#fff6e0',
      emissive: new THREE.Color('#ffd58c'),
      emissiveIntensity: 1.2,
      roughness: 0.2,
    }),
  );
  const manholeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: manholeTex ?? undefined,
      roughness: 0.62,
      metalness: 0.72,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  const drainGrateMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: drainGrateTex ?? undefined,
      roughness: 0.64,
      metalness: 0.68,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  const oilStainMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: oilStainTex ?? undefined,
      transparent: true,
      opacity: 0.68,
      roughness: 0.22,
      metalness: 0.12,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    }),
  );
  const tireSkidMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: tireSkidTex ?? undefined,
      transparent: true,
      opacity: 0.56,
      roughness: 0.78,
      metalness: 0.02,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    }),
  );
  const chevronHazardMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: chevronHazardTex ?? undefined,
      roughness: 0.52,
      metalness: 0.14,
    }),
  );
  const treeBarkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#78685a',
      map: treeBarkTex ?? undefined,
      roughness: 0.92,
      metalness: 0.02,
    }),
  );
  const tropicalLeafMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: tropicalLeafClusterTex ?? undefined,
      alphaTest: 0.42,
      roughness: 0.74,
      metalness: 0.02,
      side: THREE.DoubleSide,
    }),
  );

  // Animated Traffic Light LED Lens Materials (NS phase & EW phase)
  const makeTrafficLedMat = (baseHex: string, emissiveHex: string) =>
    trackMat(
      new THREE.MeshStandardMaterial({
        color: baseHex,
        emissive: new THREE.Color(emissiveHex),
        emissiveIntensity: 0.05,
        roughness: 0.18,
        metalness: 0.12,
      }),
    );
  const nsRedMat = makeTrafficLedMat('#4a1212', '#ff2626');
  const nsAmberMat = makeTrafficLedMat('#4a340e', '#ffaa14');
  const nsGreenMat = makeTrafficLedMat('#0d3d24', '#16e86b');
  const ewRedMat = makeTrafficLedMat('#4a1212', '#ff2626');
  const ewAmberMat = makeTrafficLedMat('#4a340e', '#ffaa14');
  const ewGreenMat = makeTrafficLedMat('#0d3d24', '#16e86b');

  // Reusable unit primitive geometries for instancing
  const unitBoxGeo = trackGeo(new THREE.BoxGeometry(1, 1, 1));
  const unitCylGeo = trackGeo(new THREE.CylinderGeometry(0.5, 0.5, 1, 8));
  const wireSegGeo = trackGeo(new THREE.CylinderGeometry(1, 1, 1, 5, 1, true));
  const flatDecalGeo = trackGeo(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI * 0.5));
  const manholeDiscGeo = trackGeo(new THREE.CylinderGeometry(0.45, 0.45, 0.012, 14));
  const jerseyBarrierGeo = trackGeo(buildJerseyBarrierGeometry(2.6));
  const trafficHousingGeo = trackGeo(buildTrafficSignalHousingGeo());
  const ledLensGeo = trackGeo(new THREE.CylinderGeometry(0.105, 0.105, 0.05, 10).rotateX(Math.PI * 0.5));
  const multiBranchTrunkGeo = trackGeo(buildMultiBranchTrunkGeometry());
  const leafyCanopyGeo = trackGeo(buildLeafyTreeCanopyGeometry());

  const lampGlowConeGeo = trackGeo(
    mergeSimpleGeometries([
      new THREE.PlaneGeometry(5.0, 5.4),
      new THREE.PlaneGeometry(5.0, 5.4).rotateY(Math.PI / 3),
      new THREE.PlaneGeometry(5.0, 5.4).rotateY((Math.PI * 2) / 3),
    ]),
  );
  const lampHaloGeo = trackGeo(
    mergeSimpleGeometries([
      new THREE.PlaneGeometry(1.55, 1.55),
      new THREE.PlaneGeometry(1.55, 1.55).rotateY(Math.PI * 0.5),
    ]),
  );
  const sphereMedGeo = trackGeo(new THREE.SphereGeometry(0.5, 8, 7));

  // Global instanced buckets shared across districts for lean draw calls
  const wireBucket = new InstanceBucket();
  const glowConeBucket = new InstanceBucket();
  const lampHaloBucket = new InstanceBucket();
  const festoonBulbBucket = new InstanceBucket();
  const festoonSocketBucket = new InstanceBucket();
  const pennantBucket = new InstanceBucket();
  const utilityBoxBucket = new InstanceBucket();

  const UP = new THREE.Vector3(0, 1, 0);
  const addWireSegment = (a: THREE.Vector3, b: THREE.Vector3, radius: number) => {
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    if (len < 0.01) return;
    const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
    const q = new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize());
    const m = new THREE.Matrix4().compose(mid, q, new THREE.Vector3(radius, len, radius));
    wireBucket.push(m);
  };

  const addCatenaryWire = (
    p1: THREE.Vector3,
    p2: THREE.Vector3,
    sag: number,
    segments: number,
    radius = 0.032,
  ) => {
    let prev = p1.clone();
    for (let i = 1; i <= segments; i++) {
      const t = i / segments;
      const drop = 4 * sag * t * (1 - t);
      const curr = new THREE.Vector3(
        THREE.MathUtils.lerp(p1.x, p2.x, t),
        THREE.MathUtils.lerp(p1.y, p2.y, t) - drop,
        THREE.MathUtils.lerp(p1.z, p2.z, t),
      );
      addWireSegment(prev, curr, radius);
      prev = curr;
    }
  };

  const isPromenadeSpotClear = (x: number, z: number, minPalmDist = 3.2): boolean => {
    if (z > layout.pier.minZ - 3.5 && z < layout.pier.maxZ + 3.5) return false;
    if (Math.hypot(x - layout.playerSpawn.position.x, z - layout.playerSpawn.position.z) < 6.0) {
      return false;
    }
    for (const p of layout.palms) {
      if (Math.hypot(x - p.x, z - p.z) < minPalmDist) return false;
    }
    return true;
  };

  const addInstanced = (mesh: THREE.InstancedMesh | null) => {
    if (mesh) group.add(mesh);
  };

  // =========================================================================
  // 1. GROUND LANDMASS SLAB (x >= shoreX) + RAPIER COLLIDER (extended for Phase 2 Port & Cove)
  // =========================================================================
  const landW = 460;
  const landD = 760;
  const landCX = layout.shoreX + landW * 0.5;
  const landCZ = -80;
  const landGeo = trackGeo(new THREE.BoxGeometry(landW, 4, landD));
  const landMesh = new THREE.Mesh(landGeo, materials.groundMaterial);
  landMesh.position.set(landCX, -2, landCZ);
  landMesh.receiveShadow = true;
  group.add(landMesh);

  const landBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(landCX, -2, landCZ));
  world.createCollider(RAPIER.ColliderDesc.cuboid(landW * 0.5, 2, landD * 0.5).setFriction(0.95), landBody);

  // =========================================================================
  // 2. MANILA BAY ANIMATED OCEAN PLANE + PASIG RIVER CHANNEL
  // =========================================================================
  const oceanGeo = trackGeo(new THREE.PlaneGeometry(520, 1080, 48, 48));
  oceanGeo.rotateX(-Math.PI * 0.5);
  const oceanMesh = new THREE.Mesh(oceanGeo, materials.oceanMaterial);
  oceanMesh.position.set(layout.shoreX - 245, -1.65, -75);
  oceanMesh.receiveShadow = true;
  group.add(oceanMesh);

  // Pasig-style river surface cutting west-to-east north of BGC/CBD (bridges sit flush above it)
  const riverW = layout.river.xMax - layout.river.xMin;
  const riverD = layout.river.zMax - layout.river.zMin;
  const riverCX = (layout.river.xMin + layout.river.xMax) * 0.5;
  const riverCZ = (layout.river.zMin + layout.river.zMax) * 0.5;
  const riverMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#184b5c',
      roughness: 0.14,
      metalness: 0.65,
    }),
  );
  const riverWater = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(riverW, riverD, 16, 4)), riverMat);
  riverWater.rotation.x = -Math.PI * 0.5;
  riverWater.position.set(riverCX, 0.025, riverCZ);
  riverWater.receiveShadow = true;
  group.add(riverWater);

  // Riverbank concrete embankments (leave clean roadway openings at both Pasig bridges)
  const bankMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: PALETTE.weatheredConcrete,
      roughness: 0.88,
      metalness: 0.04,
    }),
  );
  const bridgeHalfGap = layout.river.bridgeWidth * 0.5 + 0.6;
  const sortedBridgeXs = [...layout.river.bridgeXs].sort((a, b) => a - b);
  const bankSpans: Array<[number, number]> = [];
  let spanStart = layout.river.xMin;
  for (const bx of sortedBridgeXs) {
    if (bx - bridgeHalfGap > spanStart) bankSpans.push([spanStart, bx - bridgeHalfGap]);
    spanStart = Math.max(spanStart, bx + bridgeHalfGap);
  }
  if (layout.river.xMax > spanStart) bankSpans.push([spanStart, layout.river.xMax]);
  for (const bz of [layout.river.zMin, layout.river.zMax]) {
    for (const [x0, x1] of bankSpans) {
      const segW = x1 - x0;
      const bank = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(segW, 0.55, 1.8)), bankMat);
      bank.position.set((x0 + x1) * 0.5, 0.22, bz);
      bank.receiveShadow = true;
      bank.castShadow = true;
      group.add(bank);
    }
  }

  // =========================================================================
  // 3. ROXAS BAYWALK PROMENADE, WEATHERED SEAWALL, BENCHES & STREET FOOD CARTS
  // =========================================================================
  const PROM_Y = 0.345;
  const promW = layout.promenadeMaxX - layout.promenadeMinX;
  const promGeo = trackGeo(new THREE.BoxGeometry(promW, 0.35, 480));
  const promMesh = new THREE.Mesh(promGeo, materials.promenadeMaterial);
  promMesh.position.set(layout.promenadeMinX + promW * 0.5, 0.17, -5);
  promMesh.receiveShadow = true;
  group.add(promMesh);

  // Weathered concrete boulevard curb edge & dark basalt drainage channel strip
  const eastCurbTrim = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.9, 0.37, 480)), weatheredConcreteMat);
  eastCurbTrim.position.set(layout.promenadeMaxX - 0.45, 0.18, -5);
  eastCurbTrim.receiveShadow = true;
  group.add(eastCurbTrim);

  const drainChannelStrip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.45, 0.03, 476)), darkConcreteMat);
  drainChannelStrip.position.set(layout.promenadeMinX + 4.1, PROM_Y + 0.004, -5);
  drainChannelStrip.receiveShadow = true;
  group.add(drainChannelStrip);

  // Gritty Water-Stained Manila Bay Seawall split cleanly around Sunset Pier entrance
  const wallNorthLen = Math.abs(-245 - layout.pier.minZ);
  const wallNorthCenterZ = layout.pier.minZ - wallNorthLen * 0.5;
  const wallSouthLen = Math.abs(235 - layout.pier.maxZ);
  const wallSouthCenterZ = layout.pier.maxZ + wallSouthLen * 0.5;
  const seawallX = layout.shoreX + 0.7;

  const seawallPostBucket = new InstanceBucket();

  for (const seg of [
    { len: wallNorthLen, cz: wallNorthCenterZ, minZ: -245, maxZ: layout.pier.minZ },
    { len: wallSouthLen, cz: wallSouthCenterZ, minZ: layout.pier.maxZ, maxZ: 235 },
  ]) {
    const wall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.4, 1.35, seg.len)), materials.seawallMaterial);
    wall.position.set(seawallX, 0.68, seg.cz);
    wall.castShadow = true;
    wall.receiveShadow = true;
    group.add(wall);

    // Salt-weathered concrete coping cap
    const coping = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.86, 0.24, seg.len + 0.25)), weatheredConcreteMat);
    coping.position.set(seawallX, 1.44, seg.cz);
    coping.castShadow = true;
    coping.receiveShadow = true;
    group.add(coping);

    // Dark oxidized cast-iron twin tubular baywalk safety railings
    const topRail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.09, 0.09, seg.len)), darkIronMat);
    topRail.position.set(seawallX - 0.58, 2.02, seg.cz);
    group.add(topRail);

    const midRail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.06, 0.06, seg.len)), darkIronMat);
    midRail.position.set(seawallX - 0.58, 1.78, seg.cz);
    group.add(midRail);

    // Instanced vertical iron stanchions along seawall coping
    for (let rz = seg.minZ + 2; rz <= seg.maxZ - 2; rz += 3.0) {
      seawallPostBucket.pushTRS(seawallX - 0.58, 1.79, rz, 0, 0, 0, 0.07, 0.54, 0.07);
    }

    // Damp lower concrete plinth curb facing the promenade
    const apron = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.62, 0.28, seg.len)), darkConcreteMat);
    apron.position.set(seawallX + 0.85, PROM_Y + 0.13, seg.cz);
    apron.receiveShadow = true;
    group.add(apron);
  }
  addInstanced(seawallPostBucket.build(unitBoxGeo, darkIronMat, { castShadow: true }));

  // Seawall static Rapier safety barriers (preserved identically with pier gap!)
  const wallNorthBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(seawallX, 0.9, wallNorthCenterZ),
  );
  world.createCollider(RAPIER.ColliderDesc.cuboid(0.8, 1.4, wallNorthLen * 0.5), wallNorthBody);

  const wallSouthBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(seawallX, 0.9, wallSouthCenterZ),
  );
  world.createCollider(RAPIER.ColliderDesc.cuboid(0.8, 1.4, wallSouthLen * 0.5), wallSouthBody);

  // Weathered seawall concrete balustrade piers (instanced)
  const seawallPillarGeo = trackGeo(
    mergeSimpleGeometries([
      new THREE.BoxGeometry(1.75, 0.3, 1.35).translate(0, 0.15, 0),
      new THREE.BoxGeometry(1.48, 1.25, 1.05).translate(0, 0.92, 0),
      new THREE.BoxGeometry(1.72, 0.22, 1.28).translate(0, 1.62, 0),
      new THREE.BoxGeometry(0.92, 0.18, 0.82).translate(0, 1.8, 0),
    ]),
  );
  const seawallPillarBucket = new InstanceBucket();
  for (let z = -238; z <= 228; z += 12) {
    if (z > layout.pier.minZ - 2.2 && z < layout.pier.maxZ + 2.2) continue;
    seawallPillarBucket.pushTRS(seawallX, 0.0, z);
  }
  addInstanced(seawallPillarBucket.build(seawallPillarGeo, weatheredConcreteMat, { castShadow: true, receiveShadow: true }));

  // Twin weathered concrete entrance piers flanking Sunset Pier opening
  for (const pz of [layout.pier.minZ - 0.8, layout.pier.maxZ + 0.8]) {
    const entryPier = new THREE.Mesh(
      trackGeo(
        mergeSimpleGeometries([
          new THREE.BoxGeometry(2.3, 0.5, 2.3).translate(0, 0.25, 0),
          new THREE.BoxGeometry(1.85, 2.4, 1.85).translate(0, 1.7, 0),
          new THREE.BoxGeometry(2.25, 0.34, 2.25).translate(0, 3.05, 0),
        ]),
      ),
      weatheredConcreteMat,
    );
    entryPier.position.set(seawallX, 0.1, pz);
    entryPier.castShadow = true;
    entryPier.receiveShadow = true;
    group.add(entryPier);

    const lanternCage = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.36, 0.42, 0.16, 8)), darkIronMat);
    lanternCage.position.set(seawallX, 3.32, pz);
    group.add(lanternCage);

    const globe = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.36, 10, 8)), materials.lampBulbMaterial);
    globe.position.set(seawallX, 3.68, pz);
    group.add(globe);

    const lanternCap = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.46, 0.28, 8)), darkIronMat);
    lanternCap.position.set(seawallX, 4.08, pz);
    group.add(lanternCap);

    glowConeBucket.pushTRS(seawallX, 2.05, pz, 0, 0, 0, 0.85, 0.68, 0.85);
    lampHaloBucket.pushTRS(seawallX, 3.68, pz, 0, 0, 0, 1.12, 1.12, 1.12);
  }

  // Realistic Dark Steel Baywalk Promenade Streetlamps (dual-arm Manila Bay design)
  const vintageLampPostGeo = trackGeo(
    mergeSimpleGeometries([
      new THREE.CylinderGeometry(0.26, 0.36, 0.65, 8).translate(0, 0.325, 0),
      new THREE.CylinderGeometry(0.09, 0.16, 4.7, 8).translate(0, 2.95, 0),
      new THREE.BoxGeometry(0.12, 0.12, 1.48).translate(0, 5.18, 0),
      new THREE.CylinderGeometry(0.24, 0.12, 0.22, 8).translate(0, 5.44, -0.66),
      new THREE.CylinderGeometry(0.24, 0.12, 0.22, 8).translate(0, 5.44, 0.66),
    ]),
  );
  const vintageLampBulbGeo = trackGeo(
    mergeSimpleGeometries([
      new THREE.CylinderGeometry(0.17, 0.12, 0.34, 8).translate(0, 5.18, -0.66),
      new THREE.CylinderGeometry(0.17, 0.12, 0.34, 8).translate(0, 5.18, 0.66),
    ]),
  );
  const vintageLampPostBucket = new InstanceBucket();
  const vintageLampBulbBucket = new InstanceBucket();

  for (let z = -224; z <= 216; z += 24) {
    if (z > layout.pier.minZ - 4 && z < layout.pier.maxZ + 4) continue;
    const lx = layout.shoreX + 2.35;
    vintageLampPostBucket.pushTRS(lx, PROM_Y, z);
    vintageLampBulbBucket.pushTRS(lx, PROM_Y, z);
    glowConeBucket.pushTRS(lx, PROM_Y + 2.9, z, 0, 0, 0, 1.0, 0.88, 1.0);
    lampHaloBucket.pushTRS(lx, PROM_Y + 5.18, z - 0.66, 0, 0, 0, 0.85, 0.85, 0.85);
    lampHaloBucket.pushTRS(lx, PROM_Y + 5.18, z + 0.66, 0, 0, 0, 0.85, 0.85, 0.85);
  }
  addInstanced(vintageLampPostBucket.build(vintageLampPostGeo, darkIronMat, { castShadow: true, receiveShadow: true }));
  addInstanced(vintageLampBulbBucket.build(vintageLampBulbGeo, materials.lampBulbMaterial));

  // Weathered Wood & Cast-Iron Baywalk Benches + Realistic Municipal Bins
  const benchWoodGeo = trackGeo(
    mergeSimpleGeometries([
      new THREE.BoxGeometry(0.22, 0.06, 2.35).translate(-0.14, 0.48, 0),
      new THREE.BoxGeometry(0.22, 0.06, 2.35).translate(0.12, 0.48, 0),
      new THREE.BoxGeometry(0.06, 0.18, 2.35).rotateZ(-0.18).translate(0.28, 0.76, 0),
      new THREE.BoxGeometry(0.06, 0.18, 2.35).rotateZ(-0.18).translate(0.32, 0.97, 0),
    ]),
  );
  const benchIronGeo = trackGeo(
    mergeSimpleGeometries([
      new THREE.BoxGeometry(0.58, 0.08, 0.08).translate(0, 0.42, -1.02),
      new THREE.BoxGeometry(0.58, 0.08, 0.08).translate(0, 0.42, 1.02),
      new THREE.BoxGeometry(0.08, 0.46, 0.08).translate(-0.22, 0.23, -1.02),
      new THREE.BoxGeometry(0.08, 0.46, 0.08).translate(0.22, 0.23, -1.02),
      new THREE.BoxGeometry(0.08, 0.46, 0.08).translate(-0.22, 0.23, 1.02),
      new THREE.BoxGeometry(0.08, 0.46, 0.08).translate(0.22, 0.23, 1.02),
      new THREE.BoxGeometry(0.52, 0.06, 0.08).translate(0.02, 0.66, -1.02),
      new THREE.BoxGeometry(0.52, 0.06, 0.08).translate(0.02, 0.66, 1.02),
      new THREE.BoxGeometry(0.07, 0.64, 0.07).rotateZ(-0.18).translate(0.28, 0.74, -1.02),
      new THREE.BoxGeometry(0.07, 0.64, 0.07).rotateZ(-0.18).translate(0.28, 0.74, 1.02),
    ]),
  );
  const benchWoodBucket = new InstanceBucket();
  const benchIronBucket = new InstanceBucket();

  const binBodyGeo = trackGeo(new THREE.CylinderGeometry(0.26, 0.24, 0.78, 10));
  const binLidGeo = trackGeo(
    mergeSimpleGeometries([
      new THREE.CylinderGeometry(0.28, 0.29, 0.14, 10).translate(0, 0.82, 0),
      new THREE.SphereGeometry(0.26, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.5).translate(0, 0.88, 0),
    ]),
  );
  const binBodyBucket = new InstanceBucket();
  const binLidBucket = new InstanceBucket();

  for (let z = -212; z <= 202; z += 18) {
    const bx = -164.2;
    if (isPromenadeSpotClear(bx, z, 3.0)) {
      benchWoodBucket.pushTRS(bx, PROM_Y, z);
      benchIronBucket.pushTRS(bx, PROM_Y, z);
      if (Math.abs(Math.floor(z / 18)) % 2 === 0) {
        const binColor = Math.abs(Math.floor(z / 18)) % 4 === 0 ? '#2f4037' : '#53595e';
        binBodyBucket.pushTRS(bx + 0.15, PROM_Y + 0.39, z + 1.85, 0, 0, 0, 1, 1, 1, binColor);
        binLidBucket.pushTRS(bx + 0.15, PROM_Y, z + 1.85);
      }
    }
    const bx2 = -152.0;
    const z2 = z + 9;
    if (isPromenadeSpotClear(bx2, z2, 3.4) && Math.abs(Math.floor(z / 18)) % 2 === 1) {
      benchWoodBucket.pushTRS(bx2, PROM_Y, z2);
      benchIronBucket.pushTRS(bx2, PROM_Y, z2);
    }
  }

  addInstanced(benchWoodBucket.build(benchWoodGeo, weatheredTimberMat, { castShadow: true, receiveShadow: true }));
  addInstanced(benchIronBucket.build(benchIronGeo, darkIronMat, { castShadow: true }));
  addInstanced(binBodyBucket.build(binBodyGeo, whiteTintableMat, { castShadow: true }));
  addInstanced(binLidBucket.build(binLidGeo, darkIronMat, { castShadow: true }));

  // Authentic Metro Manila Street Food Carts (Fishball, Kwek-Kwek, Buko Kariton)
  const cartBodyBucket = new InstanceBucket();
  const cartMetalBucket = new InstanceBucket();
  const cartGlassBucket = new InstanceBucket();
  const cartUmbrellaBuckets = awningMaterials.map(() => new InstanceBucket());
  const cartGoodsBucket = new InstanceBucket();

  const cartFrameGeo = trackGeo(
    mergeSimpleGeometries([
      new THREE.TorusGeometry(0.36, 0.045, 6, 14).rotateY(Math.PI * 0.5).translate(0, 0.38, -0.78),
      new THREE.TorusGeometry(0.36, 0.045, 6, 14).rotateY(Math.PI * 0.5).translate(0, 0.38, 0.78),
      new THREE.CylinderGeometry(0.035, 0.035, 1.62, 6).rotateX(Math.PI * 0.5).translate(0, 0.38, 0),
      new THREE.BoxGeometry(0.08, 0.55, 0.08).translate(-0.78, 0.28, -0.42),
      new THREE.BoxGeometry(0.08, 0.55, 0.08).translate(-0.78, 0.28, 0.42),
      new THREE.BoxGeometry(0.45, 0.05, 0.05).translate(1.08, 1.05, -0.45),
      new THREE.BoxGeometry(0.45, 0.05, 0.05).translate(1.08, 1.05, 0.45),
      new THREE.BoxGeometry(0.05, 0.05, 0.96).translate(1.3, 1.05, 0),
      new THREE.CylinderGeometry(0.045, 0.045, 2.75, 6).translate(0, 1.65, 0),
    ]),
  );
  const umbrellaCanopyGeo = trackGeo(new THREE.ConeGeometry(1.85, 0.62, 8));

  const vendorZList = [-176, -134, -92, -52, -26, 36, 76, 120, 164];
  const vendorColors = ['#7c352d', '#334d59', '#8a7038', '#68645d'];

  for (let vi = 0; vi < vendorZList.length; vi++) {
    const vz = vendorZList[vi];
    const vx = -156.5 + (vi % 2 === 0 ? -1.4 : 1.4);
    if (!isPromenadeSpotClear(vx, vz, 2.8)) continue;
    const rotY = vi % 2 === 0 ? Math.PI * 0.5 : -Math.PI * 0.5 + 0.12;
    const bodyColor = vendorColors[vi % vendorColors.length];
    const umbrellaIdx = vi % awningMaterials.length;

    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rotY, 0));
    const basePos = new THREE.Vector3(vx, PROM_Y, vz);
    const localToWorld = (lx: number, ly: number, lz: number, sx: number, sy: number, sz: number) => {
      const p = new THREE.Vector3(lx, ly, lz).applyQuaternion(q).add(basePos);
      return new THREE.Matrix4().compose(p, q, new THREE.Vector3(sx, sy, sz));
    };

    cartBodyBucket.push(localToWorld(0, 0.78, 0, 1.95, 0.84, 1.18), bodyColor);
    // Side weathered plastic icebox cooler
    cartBodyBucket.push(
      localToWorld(-0.55, 0.42, 0.95, 0.68, 0.56, 0.52),
      vi % 2 === 0 ? '#7b322b' : '#2f4c5c',
    );
    // Stainless-steel countertop rim
    cartBodyBucket.push(localToWorld(0, 1.24, 0, 2.08, 0.08, 1.28), '#9da3a8');
    cartGlassBucket.push(localToWorld(-0.35, 1.54, 0, 0.92, 0.52, 0.88));
    // Buko coconuts / golden fried street snacks
    cartGoodsBucket.push(
      localToWorld(0.45, 1.44, -0.18, 0.34, 0.32, 0.34),
      vi % 2 === 0 ? '#3f5934' : '#b86c28',
    );
    cartGoodsBucket.push(
      localToWorld(0.55, 1.42, 0.22, 0.3, 0.28, 0.3),
      vi % 2 === 0 ? '#354b2c' : '#c48d36',
    );
    cartMetalBucket.push(localToWorld(0, 0, 0, 1, 1, 1));
    cartUmbrellaBuckets[umbrellaIdx].push(localToWorld(0, 3.02, 0, 1, 1, 1));
    const bulbPos = new THREE.Vector3(0.32, 2.58, 0).applyQuaternion(q).add(basePos);
    festoonBulbBucket.pushTRS(bulbPos.x, bulbPos.y, bulbPos.z, 0, 0, 0, 0.85, 0.85, 0.85);
  }

  addInstanced(cartBodyBucket.build(unitBoxGeo, whiteTintableMat, { castShadow: true, receiveShadow: true }));
  addInstanced(cartMetalBucket.build(cartFrameGeo, darkSteelMat, { castShadow: true }));
  addInstanced(cartGlassBucket.build(unitBoxGeo, cartDisplayMat));
  addInstanced(cartGoodsBucket.build(sphereMedGeo, whiteTintableMat));
  for (let i = 0; i < cartUmbrellaBuckets.length; i++) {
    addInstanced(
      cartUmbrellaBuckets[i].build(umbrellaCanopyGeo, awningMaterials[i], { castShadow: true, receiveShadow: true }),
    );
  }

  // =========================================================================
  // 4. SUNSET PIER (pierTimberPbr) & REALISTIC STEEL-TRUSS MAYNILA EYE FERRIS WHEEL
  // =========================================================================
  const PIER_Y = 0.4;
  const pierW = layout.pier.maxX - layout.pier.minX;
  const pierD = layout.pier.maxZ - layout.pier.minZ;
  const pierCX = (layout.pier.minX + layout.pier.maxX) * 0.5;
  const pierCZ = (layout.pier.minZ + layout.pier.maxZ) * 0.5;

  const pierGeo = trackGeo(new THREE.BoxGeometry(pierW, 0.8, pierD));
  const pierUv = pierGeo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < pierUv.count; i++) {
    pierUv.setXY(i, pierUv.getX(i) * 8.0, pierUv.getY(i) * 6.0);
  }
  pierUv.needsUpdate = true;
  if (pierGeo.attributes.uv1) {
    pierGeo.setAttribute('uv1', pierUv.clone());
  }

  const pierMesh = new THREE.Mesh(pierGeo, pierDeckMat);
  pierMesh.position.set(pierCX, 0.0, pierCZ);
  pierMesh.receiveShadow = true;
  group.add(pierMesh);

  const pierTrim = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(pierW + 0.3, 0.24, pierD + 0.3)),
    weatheredTimberMat,
  );
  pierTrim.position.set(pierCX, 0.22, pierCZ);
  pierTrim.receiveShadow = true;
  group.add(pierTrim);

  // Rapier Pier Deck Collider (preserved identically)
  const pierBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(pierCX, 0.0, pierCZ));
  world.createCollider(RAPIER.ColliderDesc.cuboid(pierW * 0.5, 0.4, pierD * 0.5), pierBody);

  const pierPilingBucket = new InstanceBucket();
  const pierPostBucket = new InstanceBucket();
  const pierLanternBulbBucket = new InstanceBucket();
  const pierBollardBucket = new InstanceBucket();

  for (let px = layout.pier.minX + 2; px <= layout.pier.maxX - 4; px += 8) {
    for (const pz of [layout.pier.minZ + 1.4, pierCZ, layout.pier.maxZ - 1.4]) {
      pierPilingBucket.pushTRS(px, -2.1, pz, 0, 0, 0, 0.72, 3.8, 0.72);
    }
  }
  addInstanced(pierPilingBucket.build(unitCylGeo, weatheredTimberMat));

  for (const side of [-1, 1]) {
    const rz = pierCZ + side * (pierD * 0.5 - 0.35);
    const topRail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(pierW, 0.14, 0.22)), weatheredTimberMat);
    topRail.position.set(pierCX, PIER_Y + 0.96, rz);
    topRail.castShadow = true;
    group.add(topRail);

    const midRail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(pierW, 0.1, 0.14)), darkIronMat);
    midRail.position.set(pierCX, PIER_Y + 0.52, rz);
    group.add(midRail);

    for (let px = layout.pier.minX + 1.5; px <= layout.pier.maxX - 1.5; px += 4.5) {
      pierPostBucket.pushTRS(px, PIER_Y + 0.5, rz, 0, 0, 0, 0.18, 1.0, 0.18);
      if (Math.round((px - layout.pier.minX) / 4.5) % 3 === 0) {
        pierPostBucket.pushTRS(px, PIER_Y + 1.75, rz, 0, 0, 0, 0.14, 1.65, 0.14);
        pierLanternBulbBucket.pushTRS(px, PIER_Y + 2.75, rz, 0, 0, 0, 0.48, 0.58, 0.48);
        glowConeBucket.pushTRS(px, PIER_Y + 1.55, rz, 0, 0, 0, 0.72, 0.58, 0.72);
        lampHaloBucket.pushTRS(px, PIER_Y + 2.75, rz, 0, 0, 0, 0.88, 0.88, 0.88);
      } else if (Math.round((px - layout.pier.minX) / 4.5) % 3 === 1) {
        pierBollardBucket.pushTRS(px, PIER_Y + 0.32, rz - side * 0.72, 0, 0, 0, 0.36, 0.64, 0.36);
      }
    }
  }

  // West end railing + static collider (preserved identically)
  const endTopRail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 0.16, pierD)), weatheredTimberMat);
  endTopRail.position.set(layout.pier.minX + 0.3, PIER_Y + 0.98, pierCZ);
  group.add(endTopRail);
  const endMidRail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.16, 0.1, pierD)), darkIronMat);
  endMidRail.position.set(layout.pier.minX + 0.3, PIER_Y + 0.54, pierCZ);
  group.add(endMidRail);
  for (let pz = layout.pier.minZ + 1.5; pz <= layout.pier.maxZ - 1.5; pz += 4.2) {
    pierPostBucket.pushTRS(layout.pier.minX + 0.3, PIER_Y + 0.5, pz, 0, 0, 0, 0.18, 1.0, 0.18);
  }
  const endBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(layout.pier.minX + 0.3, 0.8, pierCZ),
  );
  world.createCollider(RAPIER.ColliderDesc.cuboid(0.5, 1.2, pierD * 0.5), endBody);

  addInstanced(pierPostBucket.build(unitBoxGeo, weatheredTimberMat, { castShadow: true }));
  addInstanced(pierLanternBulbBucket.build(sphereMedGeo, materials.lampBulbMaterial));
  addInstanced(pierBollardBucket.build(unitCylGeo, darkIronMat, { castShadow: true }));

  // Photorealistic Steel-Truss Maynila Eye Ferris Wheel (MOA Eye Pasay architectural realism)
  const wheelHubY = 24.5;
  const wheelOuterR = 19.2;
  const wheelGroup = new THREE.Group();
  wheelGroup.position.set(layout.pier.wheelX, wheelHubY, layout.pier.wheelZ);

  const wheelTrussSteelMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#9ea4aa', metalness: 0.68, roughness: 0.38 }),
  );
  const wheelRimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#464d56',
      emissive: new THREE.Color('#d48c46'),
      emissiveIntensity: 0.5,
      metalness: 0.65,
      roughness: 0.32,
    }),
  );
  const wheelHubMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#3c434c',
      emissive: new THREE.Color('#c88a3c'),
      emissiveIntensity: 0.45,
      metalness: 0.72,
      roughness: 0.3,
    }),
  );
  const gondolaWindowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#20303d',
      emissive: new THREE.Color('#ffcb82'),
      emissiveIntensity: 0.25,
      roughness: 0.12,
      metalness: 0.78,
    }),
  );

  // Heavy tubular steel A-frame legs with weathered concrete pier footings & cross-braces
  const legGeo = trackGeo(new THREE.CylinderGeometry(0.48, 0.82, 27.5, 10));
  const footingGeo = trackGeo(new THREE.BoxGeometry(2.6, 1.1, 2.6));
  for (const sx of [-3.2, 3.2]) {
    for (const dir of [-1, 1]) {
      const leg = new THREE.Mesh(legGeo, wheelTrussSteelMat);
      leg.position.set(layout.pier.wheelX + sx, 12.2, layout.pier.wheelZ + dir * 4.7);
      leg.rotation.x = -dir * 0.34;
      leg.castShadow = true;
      group.add(leg);

      const foot = new THREE.Mesh(footingGeo, darkConcreteMat);
      foot.position.set(layout.pier.wheelX + sx, PIER_Y + 0.45, layout.pier.wheelZ + dir * 9.2);
      group.add(foot);
    }
    const brace = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.22, 0.22, 11.4, 8)), wheelTrussSteelMat);
    brace.rotation.x = Math.PI * 0.5;
    brace.position.set(layout.pier.wheelX + sx, 9.2, layout.pier.wheelZ);
    group.add(brace);
  }
  const mainAxle = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.85, 0.85, 7.6, 12)), darkSteelMat);
  mainAxle.rotation.z = Math.PI * 0.5;
  mainAxle.position.set(layout.pier.wheelX, wheelHubY, layout.pier.wheelZ);
  group.add(mainAxle);

  const wheelRotor = new THREE.Group();
  for (const ox of [-1.45, 1.45]) {
    const outerRim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(wheelOuterR, 0.38, 10, 36)), wheelRimMat);
    outerRim.rotation.y = Math.PI * 0.5;
    outerRim.position.x = ox;
    wheelRotor.add(outerRim);

    const midRim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(16.6, 0.2, 8, 32)), wheelTrussSteelMat);
    midRim.rotation.y = Math.PI * 0.5;
    midRim.position.x = ox;
    wheelRotor.add(midRim);

    const innerRim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(12.2, 0.22, 8, 28)), wheelTrussSteelMat);
    innerRim.rotation.y = Math.PI * 0.5;
    innerRim.position.x = ox;
    wheelRotor.add(innerRim);
  }

  const hubDrum = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.6, 2.6, 3.6, 16)), wheelHubMat);
  hubDrum.rotation.z = Math.PI * 0.5;
  wheelRotor.add(hubDrum);

  const spokeBucket = new InstanceBucket();
  const rimLedBucket = new InstanceBucket();
  const spokeCount = 16;
  const wheelSpokeGeo = trackGeo(new THREE.CylinderGeometry(0.095, 0.095, wheelOuterR * 2, 6));
  const rimLedColors = ['#ffe1a8', '#ffb56b', '#d9ebff', '#ffd07d'];

  for (let i = 0; i < spokeCount; i++) {
    const a = (i / spokeCount) * Math.PI * 2;
    if (i < spokeCount / 2) {
      for (const ox of [-1.45, 1.45]) {
        spokeBucket.pushTRS(ox, 0, 0, a, 0, 0);
      }
    }
    const cy = Math.sin(a) * wheelOuterR;
    const cz = Math.cos(a) * wheelOuterR;
    const tieQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI * 0.5));
    spokeBucket.push(
      new THREE.Matrix4().compose(new THREE.Vector3(0, cy, cz), tieQ, new THREE.Vector3(1.1, 0.082, 1.1)),
    );
  }
  const ledCount = 48;
  for (let i = 0; i < ledCount; i++) {
    const a = (i / ledCount) * Math.PI * 2;
    const ly = Math.sin(a) * (wheelOuterR + 0.36);
    const lz = Math.cos(a) * (wheelOuterR + 0.36);
    const c = rimLedColors[i % rimLedColors.length];
    rimLedBucket.pushTRS(-1.45, ly, lz, 0, 0, 0, 0.36, 0.36, 0.36, c);
    rimLedBucket.pushTRS(1.45, ly, lz, 0, 0, 0, 0.36, 0.36, 0.36, c);
  }
  const spokesMesh = spokeBucket.build(wheelSpokeGeo, wheelTrussSteelMat);
  const wheelLedMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      emissive: new THREE.Color('#ffcf84'),
      emissiveIntensity: 1.4,
      roughness: 0.2,
    }),
  );
  const rimLedsMesh = rimLedBucket.build(sphereMedGeo, wheelLedMat);
  if (spokesMesh) wheelRotor.add(spokesMesh);
  if (rimLedsMesh) wheelRotor.add(rimLedsMesh);

  // 16 modern metallic/composite coastal observation gondolas (zero pastel boxes!)
  const gondolaPalette = ['#b8bec4', '#9aa2ab', '#c4c8cc', '#363d46'];
  const gondolaBodyMats = gondolaPalette.map((hex) =>
    trackMat(new THREE.MeshStandardMaterial({ color: hex, roughness: 0.32, metalness: 0.52 })),
  );
  const gondolaCabinGeo = trackGeo(
    mergeSimpleGeometries([
      new THREE.BoxGeometry(2.1, 1.02, 1.95).translate(0, -1.64, 0),
      new THREE.BoxGeometry(2.24, 0.22, 2.12).translate(0, -0.36, 0),
      new THREE.CylinderGeometry(0.08, 0.08, 0.45, 6).translate(0, -0.12, 0),
    ]),
  );
  const gondolaGlassGeo = trackGeo(new THREE.BoxGeometry(2.14, 0.74, 1.98).translate(0, -0.82, 0));
  const uprightGondolas: THREE.Group[] = [];

  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const podGroup = new THREE.Group();
    podGroup.position.set(0, Math.sin(a) * wheelOuterR, Math.cos(a) * wheelOuterR);

    const cabin = new THREE.Mesh(gondolaCabinGeo, gondolaBodyMats[i % gondolaBodyMats.length]);
    const glass = new THREE.Mesh(gondolaGlassGeo, gondolaWindowMat);
    podGroup.add(cabin, glass);

    wheelRotor.add(podGroup);
    uprightGondolas.push(podGroup);
  }

  wheelGroup.add(wheelRotor);
  group.add(wheelGroup);

  // =========================================================================
  // 5. ROAD NETWORK, MARKINGS, MANHOLES, DRAIN GRATES, OIL/SKID DECALS & JERSEY BARRIERS
  // =========================================================================
  const stripeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: PALETTE.weatheredRoadWhite,
      roughness: 0.72,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const yellowLineMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: PALETTE.weatheredRoadAmber,
      roughness: 0.68,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );

  const whiteStripeBucket = new InstanceBucket();
  const yellowStripeBucket = new InstanceBucket();
  const curbBucket = new InstanceBucket();
  const manholeBucket = new InstanceBucket();
  const drainGrateBucket = new InstanceBucket();
  const oilStainBucket = new InstanceBucket();
  const tireSkidBucket = new InstanceBucket();
  const jerseyBarrierBucket = new InstanceBucket();
  const jerseyChevronBucket = new InstanceBucket();

  const isNearIntersection = (x: number, z: number, pad = 14): boolean => {
    for (const ax of layout.nsAvenues) {
      for (const ez of layout.ewStreets) {
        if (Math.abs(x - ax) < pad && Math.abs(z - ez) < pad) return true;
      }
    }
    return false;
  };

  for (const r of layout.roads) {
    const w = r.axis === 'x' ? r.length : r.width;
    const d = r.axis === 'x' ? r.width : r.length;
    const roadMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, 0.08, d)), materials.roadMaterial);
    roadMesh.position.set(r.x, r.axis === 'z' ? 0.04 : 0.05, r.z);
    roadMesh.receiveShadow = true;
    group.add(roadMesh);

    // Weathered concrete road curbs
    for (const side of [-1, 1]) {
      const cx = r.axis === 'z' ? r.x + side * (r.width * 0.5 + 0.3) : r.x;
      const cz = r.axis === 'x' ? r.z + side * (r.width * 0.5 + 0.3) : r.z;
      const sx = r.axis === 'z' ? 0.65 : r.length;
      const sz = r.axis === 'z' ? r.length : 0.65;
      curbBucket.pushTRS(cx, 0.08, cz, 0, 0, 0, sx, 0.16, sz);
    }

    // Center lane dashes (skip intersection centers for cleaner realistic road markings!)
    const dashCount = Math.floor(r.length / 18);
    const targetBucket = r.isBaywalk ? yellowStripeBucket : whiteStripeBucket;
    for (let k = 0; k < dashCount; k++) {
      const offset = -r.length * 0.5 + 10 + k * 18;
      const dx = r.axis === 'x' ? r.x + offset : r.x;
      const dz = r.axis === 'z' ? r.z + offset : r.z;
      if (isNearIntersection(dx, dz, 12.5)) continue;
      const sx = r.axis === 'z' ? 0.28 : 7.0;
      const sz = r.axis === 'z' ? 7.0 : 0.28;
      targetBucket.pushTRS(dx, 0.102, dz, 0, 0, 0, sx, 0.018, sz);
    }

    // Cast-iron manhole covers along road shoulders / lane centers
    const mhStep = 34;
    for (let off = -r.length * 0.45; off <= r.length * 0.45; off += mhStep) {
      const sideSign = Math.round(off / mhStep) % 2 === 0 ? 1 : -1;
      const laneOff = sideSign * (r.width * 0.24);
      const mx = r.axis === 'x' ? r.x + off : r.x + laneOff;
      const mz = r.axis === 'z' ? r.z + off : r.z + laneOff;
      if (isNearIntersection(mx, mz, 14)) continue;
      manholeBucket.pushTRS(mx, 0.095, mz, 0, (mx + mz) * 0.13, 0);
    }

    // Roadside storm drain grates recessed along both curb gutters
    const grateStep = 26;
    for (let off = -r.length * 0.46; off <= r.length * 0.46; off += grateStep) {
      for (const side of [-1, 1]) {
        const gutter = side * (r.width * 0.5 - 0.52);
        const gx = r.axis === 'x' ? r.x + off : r.x + gutter;
        const gz = r.axis === 'z' ? r.z + off : r.z + gutter;
        if (isNearIntersection(gx, gz, 15)) continue;
        const sx = r.axis === 'z' ? 0.54 : 0.96;
        const sz = r.axis === 'z' ? 0.96 : 0.54;
        drainGrateBucket.pushTRS(gx, 0.096, gz, 0, 0, 0, sx, 0.012, sz);
      }
    }

    // Subtle asphalt oil stains & rubber braking tire skid decals along travel lanes
    const decalStep = 38;
    for (let off = -r.length * 0.42; off <= r.length * 0.42; off += decalStep) {
      const idx = Math.abs(Math.round(off / decalStep));
      const laneSign = idx % 2 === 0 ? 1 : -1;
      const laneCenter = laneSign * 4.2;
      const dx = r.axis === 'x' ? r.x + off : r.x + laneCenter;
      const dz = r.axis === 'z' ? r.z + off : r.z + laneCenter;
      if (isNearIntersection(dx, dz, 11)) continue;

      if (idx % 2 === 0) {
        const s = 2.2 + (idx % 3) * 0.7;
        oilStainBucket.pushTRS(dx, 0.098, dz, 0, idx * 1.1, 0, s, 1, s * 1.35);
      } else {
        const rotY = r.axis === 'x' ? Math.PI * 0.5 : 0;
        tireSkidBucket.pushTRS(dx, 0.098, dz, 0, rotY + (laneSign * 0.03), 0, 2.25, 1, 7.2);
      }
    }
  }

  // Zebra crosswalks, stop bars & intersection braking tire marks + oil drips
  for (const ax of layout.nsAvenues) {
    const halfNS = ax === -130 ? 10 : 8;
    for (const ez of layout.ewStreets) {
      for (const s of [-1, 1]) {
        // Zebra stripes
        for (let b = -2; b <= 2; b++) {
          whiteStripeBucket.pushTRS(ax + b * 2.4, 0.106, ez + s * 10.5, 0, 0, 0, 0.92, 0.022, 3.1);
          whiteStripeBucket.pushTRS(ax + s * (halfNS + 2.8), 0.106, ez + b * 2.4, 0, 0, 0, 3.1, 0.022, 0.92);
        }
        // Solid white stop bars ahead of crosswalks
        whiteStripeBucket.pushTRS(ax + s * 4.2, 0.105, ez + s * 13.0, 0, 0, 0, 7.2, 0.02, 0.45);
        whiteStripeBucket.pushTRS(ax + s * (halfNS + 5.2), 0.105, ez - s * 4.2, 0, 0, 0, 0.45, 0.02, 6.8);
        // Subtle jeepney/bus oil patch right at stop line
        oilStainBucket.pushTRS(ax + s * 4.2, 0.098, ez + s * 14.8, 0, s * 0.7, 0, 2.5, 1, 3.2);
      }
    }
  }

  // Weathered Concrete Jersey Barriers with Yellow/Black Chevron Strips (strictly OFF driving lanes!)
  const pushJerseyRow = (x: number, z: number, count: number, axis: 'x' | 'z') => {
    const spacing = 2.72;
    const rotY = axis === 'x' ? Math.PI * 0.5 : 0;
    for (let i = 0; i < count; i++) {
      const off = (i - (count - 1) * 0.5) * spacing;
      const bx = axis === 'x' ? x + off : x;
      const bz = axis === 'z' ? z + off : z;
      jerseyBarrierBucket.pushTRS(bx, 0.08, bz, 0, rotY, 0);
      // Reflective yellow/black hazard chevron strip along upper concrete face
      jerseyChevronBucket.pushTRS(bx, 0.84, bz, 0, rotY, 0, 0.28, 0.16, 2.45);
    }
  };
  // Flanking ramp-skyway outer curb edges (road z=-110 has edges at -118 and -102)
  pushJerseyRow(20, -118.8, 5, 'x');
  pushJerseyRow(20, -101.2, 5, 'x');
  // Flanking ramp-baywalk outer curb edges (road x=-130 has edges at -140 and -120)
  pushJerseyRow(-119.2, -70, 5, 'z');
  // Roadside utility/construction bays safely outside curbs
  pushJerseyRow(161.1, -60, 4, 'z');
  pushJerseyRow(20, -19.0, 4, 'x');
  pushJerseyRow(22, -201.0, 4, 'x');

  addInstanced(curbBucket.build(unitBoxGeo, weatheredConcreteMat, { receiveShadow: true }));
  addInstanced(whiteStripeBucket.build(unitBoxGeo, stripeMat));
  addInstanced(yellowStripeBucket.build(unitBoxGeo, yellowLineMat));
  addInstanced(manholeBucket.build(manholeDiscGeo, manholeMat, { receiveShadow: true }));
  addInstanced(drainGrateBucket.build(unitBoxGeo, drainGrateMat, { receiveShadow: true }));
  addInstanced(oilStainBucket.build(flatDecalGeo, oilStainMat));
  addInstanced(tireSkidBucket.build(flatDecalGeo, tireSkidMat));
  addInstanced(jerseyBarrierBucket.build(jerseyBarrierGeo, weatheredConcreteMat, { castShadow: true, receiveShadow: true }));
  addInstanced(jerseyChevronBucket.build(unitBoxGeo, chevronHazardMat));

  // =========================================================================
  // 5A. WEATHERED CONCRETE URBAN CITY SIDEWALK APRONS (REPLACES GREEN GRASS STRIPS!)
  // =========================================================================
  {
    const sidewalkMat = trackMat(
      makeStandardPbrMaterial(
        { color: concretePbr?.albedo ? '#b8b3aa' : '#85827a', roughness: 0.88, metalness: 0.03 },
        concretePbr,
        { normalScale: 0.85, aoIntensity: 0.85 },
      ),
    );
    const halfNSFor = (x: number) => (x === -130 ? 10 : 8);
    const addSidewalkSlab = (minX: number, maxX: number, minZ: number, maxZ: number) => {
      const sw = maxX - minX;
      const sd = maxZ - minZ;
      if (sw <= 1 || sd <= 1) return;
      const g = trackGeo(new THREE.BoxGeometry(sw, 0.14, sd));
      const uv = g.attributes.uv as THREE.BufferAttribute;
      const tileU = Math.max(1, Math.round(sw / 5.5));
      const tileV = Math.max(1, Math.round(sd / 5.5));
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, uv.getX(i) * tileU, uv.getY(i) * tileV);
      }
      uv.needsUpdate = true;
      g.setAttribute('uv1', uv.clone());
      const m = new THREE.Mesh(g, sidewalkMat);
      m.position.set((minX + maxX) * 0.5, 0.072, (minZ + maxZ) * 0.5);
      m.receiveShadow = true;
      group.add(m);
    };

    // Cover every CBD & Old Town city block (except the cobblestone plaza block i=1, j=2)
    for (let i = 0; i < layout.nsAvenues.length - 1; i++) {
      const minX = layout.nsAvenues[i] + halfNSFor(layout.nsAvenues[i]) + 0.55;
      const maxX = layout.nsAvenues[i + 1] - halfNSFor(layout.nsAvenues[i + 1]) - 0.55;
      for (let j = 0; j < layout.ewStreets.length - 1; j++) {
        if (i === 1 && j === 2) continue; // Old Town cobblestone plaza sits here
        const minZ = layout.ewStreets[j] + 8.55;
        const maxZ = layout.ewStreets[j + 1] - 8.55;
        addSidewalkSlab(minX, maxX, minZ, maxZ);
      }
    }
    // Outer perimeter sidewalk shoulders along East Ring Road, North Skyline, and South Heritage Blvd
    addSidewalkSlab(178.55, 196, -218, 198);
    addSidewalkSlab(-119.45, 178, -234, -218.55);
    addSidewalkSlab(-119.45, 178, 198.55, 214);
  }

  // =========================================================================
  // 5B. INTERSECTION TRAFFIC LIGHTS ON CANTILEVERED GALVANIZED MAST ARMS
  // =========================================================================
  const trafficMastGeo = trackGeo(
    mergeSimpleGeometries([
      // Concrete octagonal base collar + flanged steel plate
      new THREE.CylinderGeometry(0.32, 0.38, 0.65, 8).translate(0, 0.325, 0),
      // Tapered vertical galvanized steel mast
      new THREE.CylinderGeometry(0.11, 0.17, 7.1, 8).translate(0, 3.85, 0),
      // Horizontal cantilevered mast arm extending +X over travel lanes at y = 6.75m
      new THREE.CylinderGeometry(0.08, 0.125, 7.2, 8).rotateZ(-Math.PI * 0.5).translate(3.6, 6.75, 0),
      // Angled structural gusset tie rod
      new THREE.CylinderGeometry(0.035, 0.035, 2.2, 6).rotateZ(-0.98).translate(0.92, 6.18, 0),
      // Vertical hanger brackets for two overhead signal heads
      new THREE.CylinderGeometry(0.04, 0.04, 0.55, 6).translate(3.4, 6.45, 0),
      new THREE.CylinderGeometry(0.04, 0.04, 0.55, 6).translate(6.2, 6.45, 0),
      // Pedestrian crosswalk signal box mounted on vertical post
      new THREE.BoxGeometry(0.28, 0.44, 0.24).translate(0.22, 3.05, 0),
    ]),
  );

  const trafficMastBucket = new InstanceBucket();
  const trafficHousingBucket = new InstanceBucket();
  const nsRedBucket = new InstanceBucket();
  const nsAmberBucket = new InstanceBucket();
  const nsGreenBucket = new InstanceBucket();
  const ewRedBucket = new InstanceBucket();
  const ewAmberBucket = new InstanceBucket();
  const ewGreenBucket = new InstanceBucket();

  const addTrafficCorner = (
    px: number,
    py: number,
    pz: number,
    armYaw: number,
    phase: 'ns' | 'ew',
  ) => {
    trafficMastBucket.pushTRS(px, py, pz, 0, armYaw, 0);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, armYaw, 0));
    const origin = new THREE.Vector3(px, py, pz);

    const rBucket = phase === 'ns' ? nsRedBucket : ewRedBucket;
    const aBucket = phase === 'ns' ? nsAmberBucket : ewAmberBucket;
    const gBucket = phase === 'ns' ? nsGreenBucket : ewGreenBucket;

    // Two 3-lens hanging signal heads per mast arm facing oncoming traffic (-Z in local mast space)
    for (const armX of [3.4, 6.2]) {
      const hPos = new THREE.Vector3(armX, 5.92, -0.16).applyQuaternion(q).add(origin);
      trafficHousingBucket.push(new THREE.Matrix4().compose(hPos, q, new THREE.Vector3(1, 1, 1)));

      const lensZ = -0.34;
      const pR = new THREE.Vector3(armX, 6.26, lensZ).applyQuaternion(q).add(origin);
      const pA = new THREE.Vector3(armX, 5.92, lensZ).applyQuaternion(q).add(origin);
      const pG = new THREE.Vector3(armX, 5.58, lensZ).applyQuaternion(q).add(origin);
      rBucket.push(new THREE.Matrix4().compose(pR, q, new THREE.Vector3(1, 1, 1)));
      aBucket.push(new THREE.Matrix4().compose(pA, q, new THREE.Vector3(1, 1, 1)));
      gBucket.push(new THREE.Matrix4().compose(pG, q, new THREE.Vector3(1, 1, 1)));
    }
  };

  // Place cantilevered traffic signals at major city intersections
  const signalIntersections: Array<[number, number]> = [
    [-130, -110],
    [-130, -10],
    [-130, 90],
    [-30, -110],
    [-30, -10],
    [-30, 90],
    [70, -110],
    [70, -10],
    [70, 90],
    [-130, -210],
    [-30, -210],
    [70, -210],
  ];

  for (const [ax, ez] of signalIntersections) {
    const halfNS = ax === -130 ? 10 : 8;
    const halfEW = 8;
    const eastX = ax + halfNS + 1.45;
    const westX = ax - halfNS - 1.45;
    const northZ = ez - halfEW - 1.45;
    const southZ = ez + halfEW + 1.45;
    const westY = ax === -130 ? PROM_Y : 0;

    // Far-side cantilevered signals: local -Z faces back across the intersection toward oncoming drivers!
    // NE corner (arm -X, rotY=PI) -> lenses face +Z (Northbound traffic approaching from south)
    // SW corner (arm +X, rotY=0)  -> lenses face -Z (Southbound traffic approaching from north)
    // SE corner (arm -Z, rotY=PI/2) -> lenses face -X (Eastbound traffic approaching from west)
    // NW corner (arm +Z, rotY=-PI/2) -> lenses face +X (Westbound traffic approaching from east)
    addTrafficCorner(eastX, 0, northZ, Math.PI, 'ns');
    if (!(ax === -130 && ez === -10)) {
      // Skip SW corner right at Sunset Pier opening (x=-141.45, z=-0.55)
      addTrafficCorner(westX, westY, southZ, 0, 'ns');
    }
    addTrafficCorner(eastX, 0, southZ, Math.PI * 0.5, 'ew');
    if (ax !== -130 || ez !== -10) {
      addTrafficCorner(westX, westY, northZ, -Math.PI * 0.5, 'ew');
    }
  }

  addInstanced(trafficMastBucket.build(trafficMastGeo, galvanizedSteelMat, { castShadow: true }));
  addInstanced(trafficHousingBucket.build(trafficHousingGeo, darkIronMat, { castShadow: true }));
  addInstanced(nsRedBucket.build(ledLensGeo, nsRedMat));
  addInstanced(nsAmberBucket.build(ledLensGeo, nsAmberMat));
  addInstanced(nsGreenBucket.build(ledLensGeo, nsGreenMat));
  addInstanced(ewRedBucket.build(ledLensGeo, ewRedMat));
  addInstanced(ewAmberBucket.build(ledLensGeo, ewAmberMat));
  addInstanced(ewGreenBucket.build(ledLensGeo, ewGreenMat));

  // =========================================================================
  // 5C. PHILIPPINE DPWH / MMDA OVERHEAD HIGHWAY GANTRY SIGNS (y >= 6.9m!)
  // =========================================================================
  const gantrySteelBucket = new InstanceBucket();
  const gantryLampBucket = new InstanceBucket();

  const gantrySpecs: Array<{
    x: number;
    z: number;
    span: number;
    rotY: number;
    front: [string, string, string];
    back: [string, string, string];
    leftGroundY?: number;
  }> = [
    {
      x: -130,
      z: -32,
      span: 22.8,
      rotY: 0,
      front: ['↑ ROXAS BLVD', '← MANILA BAY   → EDSA / BGC', 'R-1'],
      back: ['↑ BAYWALK SOUTH', '← INTRAMUROS   → SUNSET PIER', 'R-1'],
      leftGroundY: PROM_Y,
    },
    {
      x: -78,
      z: -10,
      span: 18.8,
      rotY: Math.PI * 0.5,
      front: ['↑ BGC / MAKATI', '← SKYWAY   → POBLACION', 'C-4'],
      back: ['↑ ROXAS BLVD', '← SUNSET PIER   → MANILA BAY', 'C-4'],
    },
    {
      x: -30,
      z: -58,
      span: 18.8,
      rotY: 0,
      front: ['↑ BGC HIGH ST', '← AYALA AVE   → SKYWAY RAMP', 'N190'],
      back: ['↑ CENTRAL EDSA', '← ROXAS BLVD   → INTRAMUROS', 'N190'],
    },
    {
      x: -62,
      z: -110,
      span: 18.8,
      rotY: Math.PI * 0.5,
      front: ['↑ SKYWAY / BGC', 'MAKATI CBD   → EAST RING', 'SLEX'],
      back: ['↑ ROXAS BAYWALK', '← MANILA BAY   → NORTH SKYLINE', 'R-1'],
    },
    {
      x: 70,
      z: 44,
      span: 18.8,
      rotY: 0,
      front: ['↑ BGC / EDSA', '← POBLACION PLAZA   → EAST RING', 'N150'],
      back: ['↑ INTRAMUROS', '← MARKET AVE   → ROXAS BLVD', 'N150'],
    },
  ];

  for (const gs of gantrySpecs) {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, gs.rotY, 0));
    const center = new THREE.Vector3(gs.x, 0, gs.z);
    const putG = (lx: number, ly: number, lz: number, sx: number, sy: number, sz: number) => {
      const p = new THREE.Vector3(lx, ly, lz).applyQuaternion(q).add(center);
      return new THREE.Matrix4().compose(p, q, new THREE.Vector3(sx, sy, sz));
    };

    const halfSpan = gs.span * 0.5;
    const gantryH = 8.95;
    // Twin vertical lattice support columns cleanly outside curbs
    for (const side of [-1, 1]) {
      const baseY = side === -1 && gs.leftGroundY ? gs.leftGroundY : 0;
      const colH = gantryH - baseY;
      gantrySteelBucket.push(putG(side * halfSpan, baseY + colH * 0.5, -0.35, 0.34, colH, 0.34));
      gantrySteelBucket.push(putG(side * halfSpan, baseY + colH * 0.5, 0.35, 0.34, colH, 0.34));
      // Concrete pedestal footing
      gantrySteelBucket.push(putG(side * halfSpan, baseY + 0.4, 0, 0.9, 0.8, 1.35));
    }
    // Overhead horizontal double-chord steel truss bridge (bottom chord y = 7.15m >= 6.8m!)
    gantrySteelBucket.push(putG(0, 7.25, -0.35, gs.span + 0.4, 0.24, 0.24));
    gantrySteelBucket.push(putG(0, 7.25, 0.35, gs.span + 0.4, 0.24, 0.24));
    gantrySteelBucket.push(putG(0, 8.75, -0.35, gs.span + 0.4, 0.24, 0.24));
    gantrySteelBucket.push(putG(0, 8.75, 0.35, gs.span + 0.4, 0.24, 0.24));

    // Double-sided green DPWH directional signboards (bottom at y = 7.05m >= 6.8m!)
    const boardW = Math.min(gs.span - 3.6, 14.5);
    const boardH = 2.4;
    const boardY = 8.25;
    const frontTex = makeDpwhGantryTex(...gs.front);
    const backTex = makeDpwhGantryTex(...gs.back);

    const makeBoardMat = (tex: THREE.CanvasTexture | null) =>
      trackMat(
        new THREE.MeshStandardMaterial({
          color: '#d8ddd8',
          map: tex ?? undefined,
          emissive: new THREE.Color('#9cd4b2'),
          emissiveMap: tex ?? undefined,
          emissiveIntensity: 0.14,
          roughness: 0.66,
          metalness: 0.04,
        }),
      );

    const frontBoard = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(boardW, boardH)), makeBoardMat(frontTex));
    const frontPos = new THREE.Vector3(0, boardY, 0.52).applyQuaternion(q).add(center);
    frontBoard.position.copy(frontPos);
    frontBoard.quaternion.copy(q);
    group.add(frontBoard);

    const backBoard = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(boardW, boardH)), makeBoardMat(backTex));
    const backPos = new THREE.Vector3(0, boardY, -0.52).applyQuaternion(q).add(center);
    backBoard.position.copy(backPos);
    backBoard.quaternion.copy(q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(UP, Math.PI)));
    group.add(backBoard);

    // Overhead gantry sign floodlight brackets
    for (const sx of [-boardW * 0.28, boardW * 0.28]) {
      gantrySteelBucket.push(putG(sx, boardY + boardH * 0.5 + 0.15, 0.95, 0.12, 0.12, 0.9));
      gantryLampBucket.push(putG(sx, boardY + boardH * 0.5 + 0.08, 1.32, 0.42, 0.14, 0.22));
      gantrySteelBucket.push(putG(sx, boardY + boardH * 0.5 + 0.15, -0.95, 0.12, 0.12, 0.9));
      gantryLampBucket.push(putG(sx, boardY + boardH * 0.5 + 0.08, -1.32, 0.42, 0.14, 0.22));
    }
  }
  addInstanced(gantrySteelBucket.build(unitBoxGeo, galvanizedSteelMat, { castShadow: true }));
  addInstanced(gantryLampBucket.build(unitBoxGeo, spotlightLensMat));

  // =========================================================================
  // 6. OLD TOWN COBBLESTONE PLAZA (cobblePbr) & WEATHERED HERITAGE FOUNTAIN
  // =========================================================================
  const PLAZA_Y = 0.14;
  // Center fountain at (10, 40) with radius 6.2m -> 100% clear of oldtown-tricycle spawn at (22, 42)
  // and cleanly framed from the Old Town teleport at (20, 24)!
  const FOUNTAIN_X = 10;
  const FOUNTAIN_Z = 40;
  const plazaGeo = trackGeo(new THREE.BoxGeometry(84, 0.14, 84));
  const plazaMat = trackMat(
    makeStandardPbrMaterial(
      { color: cobblePbr?.albedo ? '#c8c2b7' : '#9c9589', roughness: 0.88, metalness: 0.04 },
      cobblePbr,
      { fallbackMap: textures.cobblestone, normalScale: 0.95, aoIntensity: 0.82 },
    ),
  );
  const plazaMesh = new THREE.Mesh(plazaGeo, plazaMat);
  plazaMesh.position.set(20, 0.07, 40);
  plazaMesh.receiveShadow = true;
  group.add(plazaMesh);

  const plazaApron = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(9.4, 9.7, 0.08, 24)), weatheredConcreteMat);
  plazaApron.position.set(FOUNTAIN_X, PLAZA_Y + 0.02, FOUNTAIN_Z);
  plazaApron.receiveShadow = true;
  group.add(plazaApron);

  // Weathered Baroque Heritage Fountain (Rapier collider preserved and aligned with fountain!)
  const fountainOuter = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(6.0, 6.45, 1.22, 20)),
    materials.seawallMaterial,
  );
  fountainOuter.position.set(FOUNTAIN_X, 0.68, FOUNTAIN_Z);
  fountainOuter.castShadow = true;
  fountainOuter.receiveShadow = true;
  group.add(fountainOuter);

  const fountainRim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(5.88, 0.3, 8, 24)), weatheredConcreteMat);
  fountainRim.rotation.x = Math.PI * 0.5;
  fountainRim.position.set(FOUNTAIN_X, 1.3, FOUNTAIN_Z);
  fountainRim.castShadow = true;
  group.add(fountainRim);

  const fountainWaterMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#1b474d',
      emissive: new THREE.Color('#0c2c32'),
      emissiveIntensity: 0.14,
      roughness: 0.08,
      metalness: 0.42,
    }),
  );
  const fountainWater = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(5.38, 5.38, 0.22, 20)), fountainWaterMat);
  fountainWater.position.set(FOUNTAIN_X, 1.2, FOUNTAIN_Z);
  group.add(fountainWater);

  const fountainTierGeo = trackGeo(
    mergeSimpleGeometries([
      new THREE.CylinderGeometry(0.95, 1.55, 2.2, 12).translate(0, 1.1, 0),
      new THREE.CylinderGeometry(2.65, 0.95, 0.65, 16).translate(0, 2.35, 0),
      new THREE.CylinderGeometry(0.55, 0.85, 1.8, 12).translate(0, 3.45, 0),
      new THREE.CylinderGeometry(1.55, 0.55, 0.48, 14).translate(0, 4.45, 0),
      new THREE.CylinderGeometry(0.24, 0.44, 0.95, 10).translate(0, 5.1, 0),
      new THREE.SphereGeometry(0.32, 10, 8).translate(0, 5.7, 0),
    ]),
  );
  const fountainTierMesh = new THREE.Mesh(fountainTierGeo, mossyAdobeMat);
  fountainTierMesh.position.set(FOUNTAIN_X, 0.5, FOUNTAIN_Z);
  fountainTierMesh.castShadow = true;
  fountainTierMesh.receiveShadow = true;
  group.add(fountainTierMesh);

  const waterCascadeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#a8ced4',
      emissive: new THREE.Color('#2c6a72'),
      emissiveIntensity: 0.12,
      transparent: true,
      opacity: 0.24,
      roughness: 0.1,
      side: THREE.DoubleSide,
    }),
  );
  const waterCascade = new THREE.Mesh(
    trackGeo(new THREE.ConeGeometry(2.4, 3.4, 14, 1, true)),
    waterCascadeMat,
  );
  waterCascade.position.set(FOUNTAIN_X, 3.15, FOUNTAIN_Z);
  group.add(waterCascade);

  // Rapier Fountain Collider (aligned cleanly with fountain at (10, 40) so tricycle at (22, 42) sits flush on cobblestones!)
  const fBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(FOUNTAIN_X, 1.2, FOUNTAIN_Z));
  world.createCollider(RAPIER.ColliderDesc.cylinder(1.5, 6.3), fBody);

  // =========================================================================
  // 7. DISTRICT BUILDINGS (BGC/MAKATI GLASS CBD + INTRAMUROS/POBLACION OLD TOWN)
  // =========================================================================
  const cbdMullionBucket = new InstanceBucket();
  const cbdPodiumColumnBucket = new InstanceBucket();
  const cbdLobbyGlowBucket = new InstanceBucket();
  const cbdLobbyMullionBucket = new InstanceBucket();
  const cbdPlanterBoxBucket = new InstanceBucket();
  const cbdPlanterSoilBucket = new InstanceBucket();
  const cbdTreeTrunkBucket = new InstanceBucket();
  const cbdTreeCanopyBucket = new InstanceBucket();
  const cbdHvacBucket = new InstanceBucket();
  const cbdPenthouseBucket = new InstanceBucket();
  const cbdCoolingTowerBucket = new InstanceBucket();
  const helipadHBarBucket = new InstanceBucket();
  const helipadLightBucket = new InstanceBucket();

  const oldTownCapizBucket = new InstanceBucket();
  const oldTownShutterBucket = new InstanceBucket();
  const oldTownBalconySlabBucket = new InstanceBucket();
  const oldTownBalconyRailBucket = new InstanceBucket();
  const oldTownCorniceBucket = new InstanceBucket();
  const oldTownAwningBuckets = awningMaterials.map(() => new InstanceBucket());
  const oldTownAwningBracketBucket = new InstanceBucket();
  const oldTownShopGlowBucket = new InstanceBucket();
  const facadeAcBodyBucket = new InstanceBucket();
  const facadeAcGrilleBucket = new InstanceBucket();
  const drainPipeBucket = new InstanceBucket();

  // Authentic weathered Intramuros & Poblacion colonial plaster / adobe wall tints (balanced for oldTownPbr)
  const heritageWallPalette = [
    '#d0c8ba',
    '#c6b49d',
    '#bd9988',
    '#a3aba0',
    '#c7b899',
    '#b8b0a3',
  ];
  const heritageWallMaterials = heritageWallPalette.map((hex) =>
    trackMat(
      makeStandardPbrMaterial(
        { color: hex, roughness: 0.88, metalness: 0.02 },
        oldTownPbr,
        { fallbackMap: textures.oldTownWall, normalScale: 0.9, aoIntensity: 0.85 },
      ),
    ),
  );
  const shutterColors = ['#354233', '#4a3222', '#37464a', '#523e2c'];

  // Oxidized wrought-iron balcony railing module with scroll supports
  const balconyRailGeo = trackGeo(
    mergeSimpleGeometries([
      new THREE.BoxGeometry(1, 0.08, 0.08).translate(0, 0.88, 0),
      new THREE.BoxGeometry(1, 0.06, 0.06).translate(0, 0.14, 0),
      new THREE.BoxGeometry(0.045, 0.86, 0.045).translate(-0.46, 0.45, 0),
      new THREE.BoxGeometry(0.045, 0.86, 0.045).translate(-0.23, 0.45, 0),
      new THREE.BoxGeometry(0.045, 0.86, 0.045).translate(0, 0.45, 0),
      new THREE.BoxGeometry(0.045, 0.86, 0.045).translate(0.23, 0.45, 0),
      new THREE.BoxGeometry(0.045, 0.86, 0.045).translate(0.46, 0.45, 0),
    ]),
  );

  // Detailed Industrial Rooftop HVAC Chiller Unit with dual fan shrouds & side ducting
  const hvacUnitGeo = trackGeo(
    mergeSimpleGeometries([
      new THREE.BoxGeometry(3.4, 1.55, 2.25).translate(0, 0.775, 0),
      new THREE.CylinderGeometry(0.68, 0.72, 0.34, 10).translate(-0.78, 1.72, 0),
      new THREE.CylinderGeometry(0.68, 0.72, 0.34, 10).translate(0.78, 1.72, 0),
      new THREE.BoxGeometry(0.62, 0.62, 1.55).translate(1.92, 0.55, 0),
    ]),
  );

  // Rooftop Elevator Mechanical Penthouse geometry
  const penthouseGeo = trackGeo(
    mergeSimpleGeometries([
      new THREE.BoxGeometry(5.6, 3.6, 4.4).translate(0, 1.8, 0),
      new THREE.BoxGeometry(5.9, 0.32, 4.7).translate(0, 3.72, 0),
      new THREE.BoxGeometry(1.8, 1.2, 0.4).translate(0, 2.3, 2.26),
    ]),
  );

  // Industrial Cooling Tower geometry (louvered base + exhaust fan stack)
  const coolingTowerGeo = trackGeo(
    mergeSimpleGeometries([
      new THREE.BoxGeometry(2.6, 1.9, 2.6).translate(0, 0.95, 0),
      new THREE.CylinderGeometry(0.88, 1.05, 0.95, 12).translate(0, 2.35, 0),
    ]),
  );

  // Window-type / Facade Split AC Condenser unit body + mounting brackets
  const acUnitBodyGeo = trackGeo(
    mergeSimpleGeometries([
      new THREE.BoxGeometry(0.76, 0.52, 0.42),
      new THREE.BoxGeometry(0.06, 0.06, 0.48).translate(-0.28, -0.29, -0.02),
      new THREE.BoxGeometry(0.06, 0.06, 0.48).translate(0.28, -0.29, -0.02),
    ]),
  );

  // Pad-mounted Meralco roadside utility transformer cabinet geometry
  const utilityCabinetGeo = trackGeo(
    mergeSimpleGeometries([
      new THREE.BoxGeometry(1.25, 0.22, 0.95).translate(0, 0.11, 0),
      new THREE.BoxGeometry(1.06, 1.38, 0.76).translate(0, 0.91, 0),
      new THREE.BoxGeometry(1.12, 0.1, 0.82).translate(0, 1.62, 0),
    ]),
  );

  const RIGHT_AXIS = new THREE.Vector3(1, 0, 0);
  const pushSlopedAwning = (
    bucket: InstanceBucket,
    x: number,
    y: number,
    z: number,
    yaw: number,
    width: number,
    depth: number,
  ) => {
    const qY = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
    const qX = new THREE.Quaternion().setFromAxisAngle(RIGHT_AXIS, 0.32);
    const q = qY.clone().multiply(qX);
    bucket.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(width, 0.14, depth)));
    for (const endSign of [-0.42, 0.42]) {
      const bOff = new THREE.Vector3(endSign * width, -0.42, -0.28).applyQuaternion(qY);
      const bq = qY.clone().multiply(new THREE.Quaternion().setFromAxisAngle(RIGHT_AXIS, -0.58));
      oldTownAwningBracketBucket.push(
        new THREE.Matrix4().compose(
          new THREE.Vector3(x + bOff.x, y + bOff.y, z + bOff.z),
          bq,
          new THREE.Vector3(0.08, 0.08, 1.35),
        ),
      );
    }
  };

  const pushFacadeAc = (x: number, y: number, z: number, yaw: number) => {
    const q = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
    facadeAcBodyBucket.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1)));
    const grillePos = new THREE.Vector3(-0.08, 0, 0.22).applyQuaternion(q).add(new THREE.Vector3(x, y, z));
    facadeAcGrilleBucket.push(new THREE.Matrix4().compose(grillePos, q, new THREE.Vector3(0.42, 0.38, 0.04)));
  };

  const canopyShades = [PALETTE.canopyDark, PALETTE.canopyMid, PALETTE.canopyOlive];

  for (let bi = 0; bi < layout.buildings.length; bi++) {
    const b = layout.buildings[bi];

    if (b.district === 'cbd') {
      const mat = materials.cbdTowerMaterials[Math.abs(Math.floor(b.x + b.z)) % materials.cbdTowerMaterials.length];
      const tower = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(b.w, b.h, b.d)), mat);
      tower.position.set(b.x, b.h * 0.5, b.z);
      tower.castShadow = true;
      tower.receiveShadow = true;
      group.add(tower);

      // Brushed dark-aluminum vertical curtain-wall mullions
      const finH = b.h - 5.4;
      const finCenterY = 5.4 + finH * 0.5;
      const finsX = Math.max(3, Math.floor(b.w / 4.6));
      for (let f = 0; f <= finsX; f++) {
        const fx = b.x - b.w * 0.5 + (f / finsX) * b.w;
        cbdMullionBucket.pushTRS(fx, finCenterY, b.z + b.d * 0.5 + 0.08, 0, 0, 0, 0.22, finH, 0.26);
        cbdMullionBucket.pushTRS(fx, finCenterY, b.z - b.d * 0.5 - 0.08, 0, 0, 0, 0.22, finH, 0.26);
      }
      const finsZ = Math.max(3, Math.floor(b.d / 4.6));
      for (let f = 1; f < finsZ; f++) {
        const fz = b.z - b.d * 0.5 + (f / finsZ) * b.d;
        cbdMullionBucket.pushTRS(b.x + b.w * 0.5 + 0.08, finCenterY, fz, 0, 0, 0, 0.26, finH, 0.22);
        cbdMullionBucket.pushTRS(b.x - b.w * 0.5 - 0.08, finCenterY, fz, 0, 0, 0, 0.26, finH, 0.22);
      }
      if (b.h > 52) {
        const midY = b.h * 0.55;
        cbdMullionBucket.pushTRS(b.x, midY, b.z, 0, 0, 0, b.w + 0.5, 1.45, b.d + 0.5);
      }
      // Roof mechanical parapet cap
      cbdMullionBucket.pushTRS(b.x, b.h + 0.48, b.z, 0, 0, 0, b.w + 0.45, 0.96, b.d + 0.45);

      // Honed dark architectural concrete/granite corporate podium
      const podiumH = 5.2;
      const podium = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(b.w + 1.2, podiumH, b.d + 1.2)),
        cbdGranitePodiumMat,
      );
      podium.position.set(b.x, podiumH * 0.5, b.z);
      podium.castShadow = true;
      podium.receiveShadow = true;
      group.add(podium);

      const canopy = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(b.w + 2.6, 0.4, b.d + 2.6)),
        darkSteelMat,
      );
      canopy.position.set(b.x, podiumH + 0.22, b.z);
      canopy.castShadow = true;
      group.add(canopy);

      // Recessed smoked-glass corporate lobby entrances + dark anodized mullions (flush with granite podium)
      const lobbyW = Math.min(b.w * 0.54, 11.4);
      const lobbyD = Math.min(b.d * 0.54, 11.4);
      cbdLobbyGlowBucket.pushTRS(b.x, 2.22, b.z + b.d * 0.5 + 0.56, 0, 0, 0, lobbyW, 3.85, 0.12);
      cbdLobbyGlowBucket.pushTRS(b.x, 2.22, b.z - b.d * 0.5 - 0.56, 0, 0, 0, lobbyW, 3.85, 0.12);
      cbdLobbyGlowBucket.pushTRS(b.x + b.w * 0.5 + 0.56, 2.22, b.z, 0, 0, 0, 0.12, 3.85, lobbyD);
      cbdLobbyGlowBucket.pushTRS(b.x - b.w * 0.5 - 0.56, 2.22, b.z, 0, 0, 0, 0.12, 3.85, lobbyD);

      const mCountX = 4;
      for (let m = 0; m <= mCountX; m++) {
        const mx = b.x - lobbyW * 0.5 + (m / mCountX) * lobbyW;
        cbdLobbyMullionBucket.pushTRS(mx, 2.22, b.z + b.d * 0.5 + 0.65, 0, 0, 0, 0.12, 3.95, 0.16);
        cbdLobbyMullionBucket.pushTRS(mx, 2.22, b.z - b.d * 0.5 - 0.65, 0, 0, 0, 0.12, 3.95, 0.16);
      }
      const mCountZ = 4;
      for (let m = 0; m <= mCountZ; m++) {
        const mz = b.z - lobbyD * 0.5 + (m / mCountZ) * lobbyD;
        cbdLobbyMullionBucket.pushTRS(b.x + b.w * 0.5 + 0.65, 2.22, mz, 0, 0, 0, 0.16, 3.95, 0.12);
        cbdLobbyMullionBucket.pushTRS(b.x - b.w * 0.5 - 0.65, 2.22, mz, 0, 0, 0, 0.16, 3.95, 0.12);
      }
      cbdLobbyMullionBucket.pushTRS(b.x, 4.18, b.z + b.d * 0.5 + 0.65, 0, 0, 0, lobbyW + 0.25, 0.18, 0.2);
      cbdLobbyMullionBucket.pushTRS(b.x, 4.18, b.z - b.d * 0.5 - 0.65, 0, 0, 0, lobbyW + 0.25, 0.18, 0.2);
      cbdLobbyMullionBucket.pushTRS(b.x + b.w * 0.5 + 0.65, 4.18, b.z, 0, 0, 0, 0.2, 0.18, lobbyD + 0.25);
      cbdLobbyMullionBucket.pushTRS(b.x - b.w * 0.5 - 0.65, 4.18, b.z, 0, 0, 0, 0.2, 0.18, lobbyD + 0.25);

      // Service-side facade AC condenser pods mounted cleanly on upper podium flank
      pushFacadeAc(b.x + b.w * 0.5 + 0.82, 4.35, b.z + b.d * 0.34, Math.PI * 0.5);
      pushFacadeAc(b.x + b.w * 0.5 + 0.82, 4.35, b.z - b.d * 0.34, Math.PI * 0.5);

      // Podium pilasters + weathered concrete planters + REALISTIC MULTI-BRANCH URBAN STREET TREES!
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          cbdPodiumColumnBucket.pushTRS(
            b.x + sx * (b.w * 0.5 + 0.88),
            podiumH * 0.5,
            b.z + sz * (b.d * 0.5 + 0.88),
            0,
            0,
            0,
            0.62,
            podiumH,
            0.62,
          );
          const px = b.x + sx * (b.w * 0.5 + 1.65);
          const pz = b.z + sz * (b.d * 0.5 + 1.65);
          cbdPlanterBoxBucket.pushTRS(px, 0.4, pz, 0, 0, 0, 1.85, 0.8, 1.85);
          cbdPlanterSoilBucket.pushTRS(px, 0.78, pz, 0, 0, 0, 1.56, 0.1, 1.56);
          const treeYaw = (bi * 1.37 + sx * 0.9 + sz * 1.4) % (Math.PI * 2);
          const treeScale = 0.88 + ((bi + (sx > 0 ? 1 : 0) + (sz > 0 ? 2 : 0)) % 3) * 0.12;
          cbdTreeTrunkBucket.pushTRS(px, 0.78, pz, 0, treeYaw, 0, treeScale, treeScale, treeScale);
          const canopyTint = canopyShades[Math.abs(bi + sx + sz) % canopyShades.length];
          cbdTreeCanopyBucket.pushTRS(px, 0.78, pz, 0, treeYaw, 0, treeScale, treeScale, treeScale, canopyTint);
        }
      }

      // Utility transformer cabinet tucked safely along podium service corner on every 3rd CBD tower
      if (bi % 3 === 0) {
        utilityBoxBucket.pushTRS(b.x - b.w * 0.5 - 1.35, 0, b.z + b.d * 0.25, 0, -Math.PI * 0.5, 0);
      }

      if (b.style === 'stepped_tower') {
        const crownH = 12;
        const cw = b.w * 0.68;
        const cd = b.d * 0.68;
        const crown = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(cw, crownH, cd)), mat);
        crown.position.set(b.x, b.h + crownH * 0.5, b.z);
        crown.castShadow = true;
        group.add(crown);

        const cap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(b.w * 0.72, 1.4, b.d * 0.72)), darkSteelMat);
        cap.position.set(b.x, b.h + crownH + 0.7, b.z);
        group.add(cap);

        const trim = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(b.w * 0.73, 0.44, b.d * 0.73)), cyanTrimMat);
        trim.position.set(b.x, b.h + crownH - 0.5, b.z);
        group.add(trim);

        // Rooftop HVAC chillers & cooling tower on setback terrace
        cbdHvacBucket.pushTRS(b.x + b.w * 0.36, b.h + 0.05, b.z, 0, Math.PI * 0.5, 0);
        cbdHvacBucket.pushTRS(b.x - b.w * 0.36, b.h + 0.05, b.z, 0, Math.PI * 0.5, 0, 0.88, 0.88, 0.88);
        cbdPenthouseBucket.pushTRS(b.x, b.h + crownH + 1.35, b.z - cd * 0.16, 0, 0, 0, 0.85, 0.85, 0.85);

        if (b.hasBeacon) {
          const spire = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.14, 0.38, 12.5, 6)), galvanizedSteelMat);
          spire.position.set(b.x, b.h + crownH + 7.2, b.z);
          group.add(spire);
          const crossArm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.6, 0.18, 0.18)), galvanizedSteelMat);
          crossArm.position.set(b.x, b.h + crownH + 10.4, b.z);
          group.add(crossArm);
          const beacon = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.62, 8, 8)), beaconMat);
          beacon.position.set(b.x, b.h + crownH + 13.7, b.z);
          group.add(beacon);
        }
      } else if (b.hasHelipad) {
        const padY = b.h + 0.24;
        const pad = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(7.4, 7.6, 0.46, 22)), helipadSurfaceMat);
        pad.position.set(b.x, padY, b.z);
        group.add(pad);

        const ring = new THREE.Mesh(trackGeo(new THREE.RingGeometry(5.3, 6.0, 24)), helipadPaintMat);
        ring.rotation.x = -Math.PI * 0.5;
        ring.position.set(b.x, padY + 0.25, b.z);
        group.add(ring);

        const hY = padY + 0.27;
        helipadHBarBucket.pushTRS(b.x - 1.55, hY, b.z, 0, 0, 0, 0.72, 0.05, 5.2);
        helipadHBarBucket.pushTRS(b.x + 1.55, hY, b.z, 0, 0, 0, 0.72, 0.05, 5.2);
        helipadHBarBucket.pushTRS(b.x, hY, b.z, 0, 0, 0, 3.1, 0.05, 0.72);

        for (let hi = 0; hi < 4; hi++) {
          const ha = (hi / 4) * Math.PI * 2 + Math.PI * 0.25;
          helipadLightBucket.pushTRS(
            b.x + Math.cos(ha) * 6.8,
            padY + 0.32,
            b.z + Math.sin(ha) * 6.8,
            0,
            0,
            0,
            0.52,
            0.42,
            0.52,
          );
        }

        cbdHvacBucket.pushTRS(b.x - b.w * 0.34, b.h + 0.05, b.z - b.d * 0.34, 0, 0, 0, 0.85, 0.85, 0.85);
      } else {
        // Rooftop elevator penthouse, HVAC chillers & industrial cooling towers
        cbdPenthouseBucket.pushTRS(b.x - b.w * 0.14, b.h + 0.05, b.z - b.d * 0.12, 0, 0, 0);
        cbdHvacBucket.pushTRS(b.x + b.w * 0.22, b.h + 0.05, b.z + b.d * 0.18, 0, Math.PI * 0.5, 0);
        cbdHvacBucket.pushTRS(b.x - b.w * 0.22, b.h + 0.05, b.z + b.d * 0.22, 0, 0, 0, 0.85, 0.85, 0.85);
        cbdCoolingTowerBucket.pushTRS(b.x + b.w * 0.24, b.h + 0.05, b.z - b.d * 0.24, 0, 0, 0);
      }
    } else {
      // --- INTRAMUROS COLONIAL HERITAGE & POBLACION SHOP BUILDINGS ---
      const wallMat =
        b.style === 'colonial' && bi % 3 === 0
          ? materials.oldTownWallMaterial
          : heritageWallMaterials[Math.abs(Math.floor(b.x * 3 + b.z)) % heritageWallMaterials.length];

      const bodyMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(b.w, b.h, b.d)), wallMat);
      bodyMesh.position.set(b.x, b.h * 0.5, b.z);
      bodyMesh.castShadow = true;
      bodyMesh.receiveShadow = true;
      group.add(bodyMesh);

      // Molded weathered concrete/stone base plinth & cornice frieze
      oldTownCorniceBucket.pushTRS(b.x, 0.45, b.z, 0, 0, 0, b.w + 0.45, 0.9, b.d + 0.45);
      oldTownCorniceBucket.pushTRS(b.x, b.h - 0.25, b.z, 0, 0, 0, b.w + 0.92, 0.54, b.d + 0.92);
      if (b.h > 9.5) {
        oldTownCorniceBucket.pushTRS(b.x, 4.95, b.z, 0, 0, 0, b.w + 0.55, 0.34, b.d + 0.55);
      }

      // Vertical PVC/galvanized rainwater drainage downspouts along building corners
      for (const csx of [-1, 1]) {
        const pipeX = b.x + csx * (b.w * 0.5 + 0.1);
        const pipeZ = b.z + (csx > 0 ? 1 : -1) * (b.d * 0.5 - 0.65);
        drainPipeBucket.pushTRS(pipeX, b.h * 0.5, pipeZ, 0, 0, 0, 0.15, b.h - 0.3, 0.15);
      }

      // Capiz-shell windows + aged dark-wood louvered shutters + weathered window-type AC units
      const upperFloors = b.h > 13.5 ? [7.0, 11.4] : b.h > 8.2 ? [6.6] : [];
      const shutterHex = shutterColors[bi % shutterColors.length];
      for (const fy of upperFloors) {
        if (fy > b.h - 1.6) continue;
        const countX = Math.max(2, Math.floor(b.w / 5.2));
        for (let wx = 0; wx < countX; wx++) {
          const px = b.x - b.w * 0.36 + (countX > 1 ? (wx / (countX - 1)) * (b.w * 0.72) : 0);
          for (const side of [-1, 1]) {
            const pz = b.z + side * (b.d * 0.5 + 0.08);
            oldTownCapizBucket.pushTRS(px, fy, pz, 0, 0, 0, 1.55, 2.15, 0.14);
            oldTownShutterBucket.pushTRS(px - 0.98, fy, pz + side * 0.06, 0, side * 0.22, 0, 0.42, 2.15, 0.1, shutterHex);
            oldTownShutterBucket.pushTRS(px + 0.98, fy, pz + side * 0.06, 0, -side * 0.22, 0, 0.42, 2.15, 0.1, shutterHex);
            // Authentic Metro Manila window-type AC unit tucked beneath select upper windows
            if ((bi + wx) % 2 === 0) {
              pushFacadeAc(px + 0.35, fy - 1.38, pz + side * 0.18, side > 0 ? 0 : Math.PI);
            }
          }
        }
        const countZ = Math.max(2, Math.floor(b.d / 5.2));
        for (let wz = 0; wz < countZ; wz++) {
          const pz = b.z - b.d * 0.36 + (countZ > 1 ? (wz / (countZ - 1)) * (b.d * 0.72) : 0);
          for (const side of [-1, 1]) {
            const px = b.x + side * (b.w * 0.5 + 0.08);
            oldTownCapizBucket.pushTRS(px, fy, pz, 0, Math.PI * 0.5, 0, 1.55, 2.15, 0.14);
            oldTownShutterBucket.pushTRS(px + side * 0.06, fy, pz - 0.98, 0, Math.PI * 0.5 - side * 0.22, 0, 0.42, 2.15, 0.1, shutterHex);
            oldTownShutterBucket.pushTRS(px + side * 0.06, fy, pz + 0.98, 0, Math.PI * 0.5 + side * 0.22, 0, 0.42, 2.15, 0.1, shutterHex);
            if ((bi + wz) % 3 === 1) {
              pushFacadeAc(px + side * 0.18, fy - 1.38, pz - 0.35, side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
            }
          }
        }
      }

      // Oxidized wrought-iron second-floor balconies on multi-story Old Town buildings
      if (b.h > 9.5) {
        const balcW = b.w * 0.64;
        const balcD = b.d * 0.64;
        oldTownBalconySlabBucket.pushTRS(b.x, 5.18, b.z + b.d * 0.5 + 0.68, 0, 0, 0, balcW, 0.24, 1.38);
        oldTownBalconyRailBucket.pushTRS(b.x, 5.3, b.z + b.d * 0.5 + 1.3, 0, 0, 0, balcW, 1, 1);
        oldTownBalconyRailBucket.pushTRS(b.x - balcW * 0.5, 5.3, b.z + b.d * 0.5 + 0.68, 0, Math.PI * 0.5, 0, 1.24, 1, 1);
        oldTownBalconyRailBucket.pushTRS(b.x + balcW * 0.5, 5.3, b.z + b.d * 0.5 + 0.68, 0, Math.PI * 0.5, 0, 1.24, 1, 1);

        oldTownBalconySlabBucket.pushTRS(b.x - b.w * 0.5 - 0.68, 5.18, b.z, 0, 0, 0, 1.38, 0.24, balcD);
        oldTownBalconyRailBucket.pushTRS(b.x - b.w * 0.5 - 1.3, 5.3, b.z, 0, Math.PI * 0.5, 0, balcD, 1, 1);
      }

      if (b.style === 'colonial') {
        const roof = new THREE.Mesh(
          trackGeo(new THREE.ConeGeometry(Math.max(b.w, b.d) * 0.74, 4.9, 4)),
          terracottaRoofMat,
        );
        roof.rotation.y = Math.PI * 0.25;
        roof.position.set(b.x, b.h + 2.35, b.z);
        roof.castShadow = true;
        group.add(roof);
      } else {
        // Sun-faded striped sari-sari shop awnings + gritty storefront display windows
        const awningIdx = bi % awningMaterials.length;
        const awBucket = oldTownAwningBuckets[awningIdx];

        pushSlopedAwning(awBucket, b.x, 3.65, b.z + b.d * 0.5 + 0.95, 0, b.w * 0.88, 2.05);
        pushSlopedAwning(awBucket, b.x, 3.65, b.z - b.d * 0.5 - 0.95, Math.PI, b.w * 0.88, 2.05);
        pushSlopedAwning(awBucket, b.x - b.w * 0.5 - 0.95, 3.65, b.z, -Math.PI * 0.5, b.d * 0.82, 2.05);

        oldTownShopGlowBucket.pushTRS(b.x, 1.85, b.z + b.d * 0.5 + 0.08, 0, 0, 0, b.w * 0.62, 2.4, 0.12);
        oldTownShopGlowBucket.pushTRS(b.x - b.w * 0.5 - 0.08, 1.85, b.z, 0, Math.PI * 0.5, 0, b.d * 0.56, 2.4, 0.12);

        // Authentic weathered backlit local shop signboard (replaces solid glowing neon blocks)
        const signMat = localShopSignMats[bi % localShopSignMats.length];
        const signBoard = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(Math.min(b.w * 0.76, 11.5), 1.35, 0.24)),
          signMat,
        );
        signBoard.position.set(b.x, Math.min(b.h - 1.15, 5.25), b.z + b.d * 0.5 + 0.2);
        group.add(signBoard);
      }
    }

    // Static Rapier Building Collider (preserved identically!)
    const bBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(b.x, b.h * 0.5, b.z));
    world.createCollider(RAPIER.ColliderDesc.cuboid(b.w * 0.5, b.h * 0.5, b.d * 0.5), bBody);
  }

  // Additional realistic multi-branch urban boulevard trees along BGC High St / Ayala sidewalks (clear of roads!)
  const boulevardTreeCoords: Array<[number, number]> = [
    [-42.5, -155],
    [-17.5, -155],
    [-42.5, -62],
    [-17.5, -62],
    [57.5, -155],
    [82.5, -155],
    [57.5, -62],
    [82.5, -62],
  ];
  for (let ti = 0; ti < boulevardTreeCoords.length; ti++) {
    const [tx, tz] = boulevardTreeCoords[ti];
    cbdPlanterBoxBucket.pushTRS(tx, 0.36, tz, 0, 0, 0, 1.9, 0.72, 1.9);
    cbdPlanterSoilBucket.pushTRS(tx, 0.7, tz, 0, 0, 0, 1.62, 0.1, 1.62);
    const tyaw = ti * 1.45;
    cbdTreeTrunkBucket.pushTRS(tx, 0.7, tz, 0, tyaw, 0, 1.08, 1.08, 1.08);
    cbdTreeCanopyBucket.pushTRS(tx, 0.7, tz, 0, tyaw, 0, 1.08, 1.08, 1.08, canopyShades[ti % canopyShades.length]);
  }

  addInstanced(cbdMullionBucket.build(unitBoxGeo, anodizedMullionMat));
  addInstanced(cbdPodiumColumnBucket.build(unitBoxGeo, darkConcreteMat, { castShadow: true, receiveShadow: true }));
  addInstanced(cbdLobbyGlowBucket.build(unitBoxGeo, lobbyGlowMat));
  addInstanced(cbdLobbyMullionBucket.build(unitBoxGeo, brushedAluminumMat));
  addInstanced(cbdPlanterBoxBucket.build(unitBoxGeo, weatheredConcreteMat, { castShadow: true, receiveShadow: true }));
  addInstanced(cbdPlanterSoilBucket.build(unitBoxGeo, soilMat, { receiveShadow: true }));
  addInstanced(cbdTreeTrunkBucket.build(multiBranchTrunkGeo, treeBarkMat, { castShadow: true, receiveShadow: true }));
  addInstanced(cbdTreeCanopyBucket.build(leafyCanopyGeo, tropicalLeafMat, { castShadow: true, receiveShadow: true }));
  addInstanced(cbdHvacBucket.build(hvacUnitGeo, hvacMat, { castShadow: true }));
  addInstanced(cbdPenthouseBucket.build(penthouseGeo, darkConcreteMat, { castShadow: true, receiveShadow: true }));
  addInstanced(cbdCoolingTowerBucket.build(coolingTowerGeo, hvacMat, { castShadow: true }));
  addInstanced(helipadHBarBucket.build(unitBoxGeo, helipadPaintMat));
  addInstanced(helipadLightBucket.build(sphereMedGeo, helipadLightMat));

  addInstanced(oldTownCapizBucket.build(unitBoxGeo, capizWindowMat));
  addInstanced(oldTownShutterBucket.build(unitBoxGeo, shutterMat));
  addInstanced(oldTownBalconySlabBucket.build(unitBoxGeo, darkConcreteMat, { castShadow: true, receiveShadow: true }));
  addInstanced(oldTownBalconyRailBucket.build(balconyRailGeo, darkIronMat, { castShadow: true }));
  addInstanced(oldTownCorniceBucket.build(unitBoxGeo, weatheredConcreteMat, { receiveShadow: true }));
  addInstanced(oldTownShopGlowBucket.build(unitBoxGeo, oldTownShopMat));
  addInstanced(oldTownAwningBracketBucket.build(unitBoxGeo, darkIronMat));
  addInstanced(facadeAcBodyBucket.build(acUnitBodyGeo, acUnitMat, { castShadow: true }));
  addInstanced(facadeAcGrilleBucket.build(unitBoxGeo, darkIronMat));
  addInstanced(drainPipeBucket.build(unitCylGeo, pvcPipeMat, { castShadow: true }));
  for (let i = 0; i < oldTownAwningBuckets.length; i++) {
    addInstanced(
      oldTownAwningBuckets[i].build(unitBoxGeo, awningMaterials[i], {
        castShadow: true,
        receiveShadow: true,
      }),
    );
  }

  // =========================================================================
  // 8. INTRAMUROS WEATHERED MOSSY ADOBE STONE ARCHWAY (EXACT COLLIDERS!)
  // =========================================================================
  {
    const a = layout.archway;
    const archGroup = new THREE.Group();
    archGroup.position.set(a.x, 0, a.z);
    archGroup.rotation.y = a.rotY;

    const pillarW = 4.2;
    const innerSpan = a.spanWidth - pillarW * 2;
    for (const side of [-1, 1]) {
      const px = side * (innerSpan * 0.5 + pillarW * 0.5);
      const pillar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(pillarW, a.height, a.depth)), mossyAdobeMat);
      pillar.position.set(px, a.height * 0.5, 0);
      pillar.castShadow = true;
      pillar.receiveShadow = true;
      archGroup.add(pillar);

      const plinth = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(pillarW + 0.7, 1.35, a.depth + 0.7)),
        darkConcreteMat,
      );
      plinth.position.set(px, 0.68, 0);
      archGroup.add(plinth);

      const capital = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(pillarW + 0.65, 0.75, a.depth + 0.65)),
        weatheredConcreteMat,
      );
      capital.position.set(px, a.height - 2.9, 0);
      archGroup.add(capital);

      const corbel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.5, 1.6, a.depth * 0.85)), mossyAdobeMat);
      corbel.position.set(px - side * (pillarW * 0.5 + 0.55), a.height - 3.2, 0);
      corbel.rotation.z = side * 0.35;
      archGroup.add(corbel);

      for (const faceZ of [-1, 1]) {
        const bracket = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.16, 0.16, 0.85)), darkIronMat);
        bracket.position.set(px, 5.4, faceZ * (a.depth * 0.5 + 0.42));
        archGroup.add(bracket);
        const lantern = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.24, 0.18, 0.52, 6)), materials.lampBulbMaterial);
        lantern.position.set(px, 5.05, faceZ * (a.depth * 0.5 + 0.78));
        archGroup.add(lantern);
      }

      // Exact Rapier pillar collider (preserved identically!)
      const worldOff = new THREE.Vector3(px, a.height * 0.5, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), a.rotY);
      const pBody = world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed().setTranslation(a.x + worldOff.x, worldOff.y, a.z + worldOff.z),
      );
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), a.rotY);
      pBody.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, false);
      world.createCollider(RAPIER.ColliderDesc.cuboid(pillarW * 0.5, a.height * 0.5, a.depth * 0.5), pBody);
    }

    const lintel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(a.spanWidth + 2.0, 3.4, a.depth + 0.8)), mossyAdobeMat);
    lintel.position.set(0, a.height - 1.15, 0);
    lintel.castShadow = true;
    archGroup.add(lintel);

    const lowerMold = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(a.spanWidth + 2.6, 0.46, a.depth + 1.25)), darkConcreteMat);
    lowerMold.position.set(0, a.height - 2.85, 0);
    archGroup.add(lowerMold);

    const upperCornice = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(a.spanWidth + 3.0, 0.58, a.depth + 1.5)), weatheredConcreteMat);
    upperCornice.position.set(0, a.height + 0.62, 0);
    archGroup.add(upperCornice);

    const bannerMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: intramurosBannerTex ? '#ffffff' : PALETTE.mossyAdobe,
        map: intramurosBannerTex ?? undefined,
        roughness: 0.72,
        metalness: 0.18,
      }),
    );
    const bannerGeo = trackGeo(new THREE.PlaneGeometry(innerSpan + 2.2, 2.35));
    for (const faceZ of [-1, 1]) {
      const banner = new THREE.Mesh(bannerGeo, bannerMat);
      banner.position.set(0, a.height - 1.15, faceZ * (a.depth * 0.5 + 0.45));
      if (faceZ < 0) banner.rotation.y = Math.PI;
      archGroup.add(banner);
    }

    const crestBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(a.spanWidth * 0.52, 1.7, a.depth + 1.0)), mossyAdobeMat);
    crestBase.position.set(0, a.height + 1.55, 0);
    archGroup.add(crestBase);

    const crestRoof = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(a.spanWidth * 0.58, 0.65, a.depth + 1.65)),
      terracottaRoofMat,
    );
    crestRoof.position.set(0, a.height + 2.65, 0);
    crestRoof.castShadow = true;
    archGroup.add(crestRoof);

    for (const fx of [-a.spanWidth * 0.46, 0, a.spanWidth * 0.46]) {
      const finial = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.42, 8, 6)), weatheredConcreteMat);
      finial.position.set(fx, fx === 0 ? a.height + 3.35 : a.height + 1.25, 0);
      archGroup.add(finial);
    }

    group.add(archGroup);
  }

  // =========================================================================
  // 9. DRIVEABLE SKYWAY & BAYWALK STUNT JUMP RAMPS (CONCRETE + CHEVRONS + EXACT COLLIDERS!)
  // =========================================================================
  const rampDeckMat = trackMat(
    makeStandardPbrMaterial(
      { color: '#c8c5bc', roughness: 0.82, metalness: 0.06 },
      concretePbr ? { normal: concretePbr.normal, ao: concretePbr.ao } : undefined,
      { fallbackMap: rampDeckTex, normalScale: 0.65 },
    ),
  );
  if (rampDeckTex) rampDeckMat.map = rampDeckTex;

  const rampCurbMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: chevronHazardTex ?? undefined,
      roughness: 0.5,
      metalness: 0.12,
    }),
  );
  const rampAmberLightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#f5b83d',
      emissive: new THREE.Color('#f59e0b'),
      emissiveIntensity: 1.8,
      roughness: 0.22,
    }),
  );

  for (const ramp of layout.ramps) {
    const slopeAngle = Math.atan2(ramp.height, ramp.length);
    const slabLen = Math.hypot(ramp.length, ramp.height);
    const rampGroup = new THREE.Group();
    rampGroup.position.set(ramp.x, ramp.height * 0.5 - 0.15, ramp.z);
    rampGroup.rotation.y = ramp.rotationY;

    const slab = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(ramp.width, 0.6, slabLen)), rampDeckMat);
    slab.rotation.x = -slopeAngle;
    slab.castShadow = true;
    slab.receiveShadow = true;
    rampGroup.add(slab);

    // Concrete abutment pier & reflective chevron hazard backplate under the HIGH launch lip (+Z end!)
    const pierH = Math.max(1.2, ramp.height - 0.35);
    const backWall = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(ramp.width - 0.2, pierH, 0.9)),
      weatheredConcreteMat,
    );
    backWall.position.set(0, -ramp.height * 0.5 + pierH * 0.5 + 0.15, ramp.length * 0.5 - 0.55);
    backWall.castShadow = true;
    backWall.receiveShadow = true;
    rampGroup.add(backWall);

    const backChevron = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(ramp.width - 0.15, 0.78, 0.14)),
      rampCurbMat,
    );
    backChevron.position.set(0, ramp.height * 0.5 - 0.52, ramp.length * 0.5 - 0.06);
    rampGroup.add(backChevron);

    // Mid-span structural concrete pier supporting ramp belly under elevated half
    const midPierH = Math.max(0.8, ramp.height * 0.52);
    const midPier = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(ramp.width - 0.9, midPierH, 0.75)),
      weatheredConcreteMat,
    );
    midPier.position.set(0, -ramp.height * 0.5 + midPierH * 0.5 + 0.15, ramp.length * 0.14);
    midPier.castShadow = true;
    rampGroup.add(midPier);

    for (const side of [-1, 1]) {
      const curb = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.45, 0.85, slabLen)), rampCurbMat);
      curb.position.set(side * (ramp.width * 0.5 - 0.22), 0.25, 0);
      curb.rotation.x = -slopeAngle;
      rampGroup.add(curb);

      // Amber safety beacon lights on both high launch-lip corner posts (+Z)
      const beacon = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.22, 8, 6)), rampAmberLightMat);
      beacon.position.set(side * (ramp.width * 0.5 - 0.22), ramp.height * 0.5 + 0.54, ramp.length * 0.5 - 0.25);
      rampGroup.add(beacon);
    }
    group.add(rampGroup);

    // Matching sloped static Rapier collider (preserved identically!)
    const qY = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ramp.rotationY);
    const qX = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -slopeAngle);
    const q = qY.multiply(qX);
    const rBody = world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed()
        .setTranslation(ramp.x, ramp.height * 0.5 - 0.15, ramp.z)
        .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }),
    );
    world.createCollider(RAPIER.ColliderDesc.cuboid(ramp.width * 0.5, 0.3, slabLen * 0.5).setFriction(0.95), rBody);
  }

  // =========================================================================
  // 10. FULLER REALISTIC SWAYING COCONUT PALMS (NATURAL TROPICAL OLIVES/GREENS!)
  // =========================================================================
  const PALM_REF_H = 11.5;
  const trunkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#a0907c',
      map: palmBarkTex ?? undefined,
      roughness: 0.92,
      metalness: 0.02,
    }),
  );
  const palmCurbProfile = [
    new THREE.Vector2(1.08, -0.02),
    new THREE.Vector2(1.08, 0.18),
    new THREE.Vector2(1.03, 0.24),
    new THREE.Vector2(0.86, 0.24),
    new THREE.Vector2(0.82, 0.18),
    new THREE.Vector2(0.82, 0.08),
  ];
  const palmRingGeo = trackGeo(new THREE.LatheGeometry(palmCurbProfile, 24));
  const palmSoilGeo = trackGeo(new THREE.CylinderGeometry(0.84, 0.84, 0.16, 24).translate(0, 0.08, 0));
  const palmRingBucket = new InstanceBucket();
  const palmSoilBucket = new InstanceBucket();

  const frondPrimaryMat = trackMat(
    new THREE.MeshStandardMaterial({ color: PALETTE.palmDark, roughness: 0.68, metalness: 0.03, side: THREE.DoubleSide }),
  );
  const frondHighlightMat = trackMat(
    new THREE.MeshStandardMaterial({ color: PALETTE.palmMid, roughness: 0.64, metalness: 0.03, side: THREE.DoubleSide }),
  );
  const frondDryMat = trackMat(
    new THREE.MeshStandardMaterial({ color: PALETTE.palmDry, roughness: 0.84, metalness: 0.01, side: THREE.DoubleSide }),
  );
  const coconutMat = trackMat(new THREE.MeshStandardMaterial({ color: '#46331e', roughness: 0.86 }));

  const trunkArchetypes = [1.45, 2.35, 3.25].map((leanDist) => {
    const built = buildSlenderPalmTrunkGeometry(PALM_REF_H, leanDist);
    trackGeo(built.geometry);
    return {
      geometry: built.geometry,
      tipLocal: built.tipLocal,
      bucket: new InstanceBucket(),
    };
  });

  // 18 lush layered natural coconut fronds across 4 tiers (including 2 authentic sun-dried lower fronds!)
  const baseFrondGeo = buildArchedFrondGeometry();
  const primaryFrondParts: THREE.BufferGeometry[] = [];
  const highlightFrondParts: THREE.BufferGeometry[] = [];
  const dryFrondParts: THREE.BufferGeometry[] = [];

  const frondSpecs: Array<{ yaw: number; pitch: number; scale: number; tier: 'primary' | 'highlight' | 'dry' }> = [
    // Aging dry lower drooping fronds (2 fronds — real Manila Baywalk realism)
    { yaw: 0.48, pitch: 0.36, scale: 1.0, tier: 'dry' },
    { yaw: 3.65, pitch: 0.34, scale: 0.96, tier: 'dry' },
    // Heavy outer drooping ring (6 fronds)
    { yaw: 0.0, pitch: 0.2, scale: 1.12, tier: 'primary' },
    { yaw: 1.05, pitch: 0.22, scale: 1.08, tier: 'primary' },
    { yaw: 2.09, pitch: 0.18, scale: 1.14, tier: 'highlight' },
    { yaw: 3.14, pitch: 0.21, scale: 1.09, tier: 'primary' },
    { yaw: 4.19, pitch: 0.19, scale: 1.1, tier: 'highlight' },
    { yaw: 5.24, pitch: 0.22, scale: 1.08, tier: 'primary' },
    // Mid lush arching ring (6 fronds)
    { yaw: 0.52, pitch: -0.02, scale: 1.02, tier: 'highlight' },
    { yaw: 1.57, pitch: -0.05, scale: 1.0, tier: 'primary' },
    { yaw: 2.62, pitch: -0.03, scale: 1.04, tier: 'highlight' },
    { yaw: 3.66, pitch: -0.06, scale: 0.98, tier: 'primary' },
    { yaw: 4.71, pitch: -0.02, scale: 1.02, tier: 'highlight' },
    { yaw: 5.76, pitch: -0.05, scale: 1.0, tier: 'primary' },
    // Upper young sunlit crown shoots (4 fronds)
    { yaw: 0.82, pitch: -0.26, scale: 0.82, tier: 'highlight' },
    { yaw: 2.38, pitch: -0.3, scale: 0.78, tier: 'highlight' },
    { yaw: 3.95, pitch: -0.25, scale: 0.8, tier: 'primary' },
    { yaw: 5.52, pitch: -0.28, scale: 0.76, tier: 'highlight' },
  ];

  for (const fs of frondSpecs) {
    const fg = baseFrondGeo.clone();
    fg.scale(fs.scale, fs.scale, fs.scale);
    fg.rotateX(fs.pitch);
    fg.rotateY(fs.yaw);
    if (fs.tier === 'dry') dryFrondParts.push(fg);
    else if (fs.tier === 'highlight') highlightFrondParts.push(fg);
    else primaryFrondParts.push(fg);
  }
  baseFrondGeo.dispose();

  const crownPrimaryGeo = trackGeo(mergeSimpleGeometries(primaryFrondParts));
  const crownHighlightGeo = trackGeo(mergeSimpleGeometries(highlightFrondParts));
  const crownDryGeo = trackGeo(mergeSimpleGeometries(dryFrondParts));

  // Fibrous crown-shaft heart + dense cluster of 7 hanging coconuts
  const coconutParts: THREE.BufferGeometry[] = [
    new THREE.CylinderGeometry(0.18, 0.24, 0.62, 8).translate(0, -0.18, 0),
  ];
  for (let c = 0; c < 7; c++) {
    const ca = (c / 7) * Math.PI * 2;
    const rad = c % 2 === 0 ? 0.3 : 0.24;
    const cy = c % 2 === 0 ? -0.36 : -0.52;
    coconutParts.push(
      new THREE.SphereGeometry(0.2, 7, 6).scale(0.95, 1.15, 0.95).translate(Math.cos(ca) * rad, cy, Math.sin(ca) * rad),
    );
  }
  const crownCoconutsGeo = trackGeo(mergeSimpleGeometries(coconutParts));

  interface PalmCrownState {
    basePos: THREE.Vector3;
    baseYaw: number;
    scale: number;
    phase: number;
  }
  const palmCrownStates: PalmCrownState[] = [];

  for (let i = 0; i < layout.palms.length; i++) {
    const p = layout.palms[i];
    const archIdx = p.leanAngle < 0.16 ? 0 : p.leanAngle < 0.24 ? 1 : 2;
    const arch = trunkArchetypes[archIdx];
    const scale = p.height / PALM_REF_H;
    const isBeachPalm = p.z < -300;
    const surfaceY = isBeachPalm ? 0.008 : p.x < -140 ? PROM_Y : PLAZA_Y;
    const baseY = surfaceY - 0.04;

    arch.bucket.pushTRS(p.x, baseY, p.z, 0, p.leanDir, 0, scale, scale, scale);
    // Natural sandy beach palms grow straight out of sand without concrete street-planter rings
    if (!isBeachPalm) {
      palmRingBucket.pushTRS(p.x, surfaceY, p.z);
      palmSoilBucket.pushTRS(p.x, surfaceY, p.z);
    }

    const tipWorld = arch.tipLocal
      .clone()
      .multiplyScalar(scale)
      .applyAxisAngle(UP, p.leanDir)
      .add(new THREE.Vector3(p.x, baseY, p.z));

    palmCrownStates.push({
      basePos: tipWorld,
      baseYaw: p.leanDir + i * 0.7,
      scale,
      phase: p.x * 0.11 + p.z * 0.07,
    });

    // Compact static Rapier trunk collider (preserved identically!)
    const pBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(p.x, 2.5, p.z));
    world.createCollider(RAPIER.ColliderDesc.cylinder(2.5, 0.42), pBody);
  }

  for (const arch of trunkArchetypes) {
    addInstanced(arch.bucket.build(arch.geometry, trunkMat, { castShadow: true, receiveShadow: true }));
  }
  addInstanced(palmRingBucket.build(palmRingGeo, weatheredConcreteMat, { castShadow: true, receiveShadow: true }));
  addInstanced(palmSoilBucket.build(palmSoilGeo, soilMat, { receiveShadow: true }));

  const palmCount = palmCrownStates.length;
  const crownPrimaryInst = new THREE.InstancedMesh(crownPrimaryGeo, frondPrimaryMat, Math.max(1, palmCount));
  const crownHighlightInst = new THREE.InstancedMesh(crownHighlightGeo, frondHighlightMat, Math.max(1, palmCount));
  const crownDryInst = new THREE.InstancedMesh(crownDryGeo, frondDryMat, Math.max(1, palmCount));
  const crownCoconutsInst = new THREE.InstancedMesh(crownCoconutsGeo, coconutMat, Math.max(1, palmCount));
  crownPrimaryInst.castShadow = true;
  crownHighlightInst.castShadow = true;
  crownDryInst.castShadow = true;
  crownPrimaryInst.count = palmCount;
  crownHighlightInst.count = palmCount;
  crownDryInst.count = palmCount;
  crownCoconutsInst.count = palmCount;

  const tmpMat = new THREE.Matrix4();
  const tmpQuat = new THREE.Quaternion();
  const tmpEuler = new THREE.Euler();
  const tmpScale = new THREE.Vector3();

  const updatePalmCrowns = (timeSec: number) => {
    for (let i = 0; i < palmCount; i++) {
      const pc = palmCrownStates[i];
      const swayZ = Math.sin(timeSec * 1.35 + pc.phase) * 0.055;
      const swayX = Math.cos(timeSec * 1.05 + pc.phase) * 0.04;
      tmpEuler.set(swayX, pc.baseYaw, swayZ);
      tmpQuat.setFromEuler(tmpEuler);
      tmpScale.setScalar(pc.scale);
      tmpMat.compose(pc.basePos, tmpQuat, tmpScale);

      crownPrimaryInst.setMatrixAt(i, tmpMat);
      crownHighlightInst.setMatrixAt(i, tmpMat);
      crownDryInst.setMatrixAt(i, tmpMat);
      crownCoconutsInst.setMatrixAt(i, tmpMat);
    }
    crownPrimaryInst.instanceMatrix.needsUpdate = true;
    crownHighlightInst.instanceMatrix.needsUpdate = true;
    crownDryInst.instanceMatrix.needsUpdate = true;
    crownCoconutsInst.instanceMatrix.needsUpdate = true;
  };
  updatePalmCrowns(0);
  crownPrimaryInst.computeBoundingSphere();
  crownHighlightInst.computeBoundingSphere();
  crownDryInst.computeBoundingSphere();
  crownCoconutsInst.computeBoundingSphere();
  group.add(crownPrimaryInst, crownHighlightInst, crownDryInst, crownCoconutsInst);

  // =========================================================================
  // 11. INSTANCED CITY STREETLAMPS + SOFT NIGHT GLOW HALOS
  // =========================================================================
  const streetLampPoleGeo = trackGeo(
    mergeSimpleGeometries([
      new THREE.CylinderGeometry(0.2, 0.28, 0.65, 8).translate(0, 0.325, 0),
      new THREE.CylinderGeometry(0.095, 0.16, 7.2, 8).translate(0, 4.1, 0),
      new THREE.BoxGeometry(2.15, 0.13, 0.13).translate(0.98, 7.62, 0),
      new THREE.BoxGeometry(0.98, 0.16, 0.46).translate(1.88, 7.56, 0),
    ]),
  );
  const streetLampBulbGeo = trackGeo(new THREE.BoxGeometry(0.84, 0.15, 0.36).translate(1.88, 7.42, 0));

  const streetPoleBucket = new InstanceBucket();
  const streetBulbBucket = new InstanceBucket();

  for (const lamp of layout.streetLamps) {
    streetPoleBucket.pushTRS(lamp.x, 0, lamp.z, 0, lamp.rotationY, 0);
    streetBulbBucket.pushTRS(lamp.x, 0, lamp.z, 0, lamp.rotationY, 0);

    const bulbOff = new THREE.Vector3(1.88, 7.36, 0).applyAxisAngle(UP, lamp.rotationY);
    glowConeBucket.pushTRS(lamp.x + bulbOff.x, 4.9, lamp.z + bulbOff.z, 0, 0, 0, 1.18, 1.05, 1.18);
    lampHaloBucket.pushTRS(lamp.x + bulbOff.x, bulbOff.y, lamp.z + bulbOff.z, 0, 0, 0, 1.08, 1.08, 1.08);
  }
  addInstanced(streetPoleBucket.build(streetLampPoleGeo, darkIronMat, { castShadow: true }));
  addInstanced(streetBulbBucket.build(streetLampBulbGeo, materials.lampBulbMaterial));

  // =========================================================================
  // 12. POBLACION MARKET STALLS & GRITTY URBAN STREET CLUTTER
  // =========================================================================
  const stallWoodBucket = new InstanceBucket();
  const stallRoofBuckets = awningMaterials.map(() => new InstanceBucket());
  const crateBucket = new InstanceBucket();
  const produceBucket = new InstanceBucket();
  const monoblockTableBucket = new InstanceBucket();
  const monoblockStoolBucket = new InstanceBucket();
  const parasolPoleBucket = new InstanceBucket();
  const parasolCanopyBuckets = awningMaterials.map(() => new InstanceBucket());
  const potBucket = new InstanceBucket();
  const potPlantBucket = new InstanceBucket();
  const potFlowerBucket = new InstanceBucket();

  // Authentic weathered plastic beer/softdrink & palengke crate tones
  const cratePalette = ['#7d2e28', '#2c485c', '#8c6e2f', '#3d4d34', '#5c4b3a'];
  const producePalette = ['#b88d2c', '#3c6130', '#a34834', '#bf712e'];

  for (let si = 0; si < layout.marketStalls.length; si++) {
    const s = layout.marketStalls[si];
    // Keep Old Town arrival zone at (20, 24) wide open by tucking the immediate foreground stall (16, 18) back
    const isNearOldTownSpawn = Math.abs(s.x - 20) < 6 && Math.abs(s.z - 18) < 2;
    const sxPos = isNearOldTownSpawn ? 13.8 : s.x;
    const szPos = isNearOldTownSpawn ? 13.8 : s.z;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, s.rotationY, 0));
    const base = new THREE.Vector3(sxPos, PLAZA_Y, szPos);
    const put = (lx: number, ly: number, lz: number, sx: number, sy: number, sz: number, rx = 0) => {
      const p = new THREE.Vector3(lx, ly, lz).applyQuaternion(q).add(base);
      const rq = q.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, 0)));
      return new THREE.Matrix4().compose(p, rq, new THREE.Vector3(sx, sy, sz));
    };

    stallWoodBucket.push(put(0, 0.52, 0, s.w, 1.04, s.d));
    const hx = s.w * 0.46;
    const hz = s.d * 0.44;
    stallWoodBucket.push(put(-hx, 1.62, -hz, 0.16, 3.24, 0.16));
    stallWoodBucket.push(put(hx, 1.62, -hz, 0.16, 3.24, 0.16));
    stallWoodBucket.push(put(-hx, 1.5, hz, 0.16, 3.0, 0.16));
    stallWoodBucket.push(put(hx, 1.5, hz, 0.16, 3.0, 0.16));

    stallRoofBuckets[si % awningMaterials.length].push(put(0, 3.22, 0, s.w + 1.0, 0.2, s.d + 1.1, 0.14));

    const bp = new THREE.Vector3(0, 2.86, 0.2).applyQuaternion(q).add(base);
    festoonBulbBucket.pushTRS(bp.x, bp.y, bp.z, 0, 0, 0, 1.05, 1.05, 1.05);

    for (let c = 0; c < 3; c++) {
      const cx = -s.w * 0.3 + c * (s.w * 0.3);
      crateBucket.push(put(cx, 1.2, 0.25, 1.1, 0.36, 0.85), cratePalette[(si + c) % cratePalette.length]);
      produceBucket.push(put(cx, 1.44, 0.25, 0.85, 0.38, 0.65), producePalette[(si + c) % producePalette.length]);
    }
    crateBucket.push(put(s.w * 0.5 + 0.55, 0.28, -0.45, 0.82, 0.56, 0.68), cratePalette[si % cratePalette.length]);
    crateBucket.push(put(s.w * 0.5 + 0.55, 0.82, -0.45, 0.8, 0.52, 0.66), cratePalette[(si + 2) % cratePalette.length]);
  }

  // Weathered Philippine Monoblock Tables, Stools & Faded Market Parasols (clear of fountain & tricycle!)
  const diningClusters: Array<[number, number]> = [
    [-6, 31],
    [-6, 48],
    [45, 31],
    [45, 48],
    [28, 52],
    [34, 27],
  ];
  const monoblockColors = ['#bdb6a8', '#395566', '#8a3e35', '#7c766c'];
  const monoblockTableGeo = trackGeo(
    mergeSimpleGeometries([
      new THREE.BoxGeometry(1.55, 0.08, 1.55).translate(0, 0.76, 0),
      new THREE.BoxGeometry(0.1, 0.76, 0.1).translate(-0.66, 0.38, -0.66),
      new THREE.BoxGeometry(0.1, 0.76, 0.1).translate(0.66, 0.38, -0.66),
      new THREE.BoxGeometry(0.1, 0.76, 0.1).translate(-0.66, 0.38, 0.66),
      new THREE.BoxGeometry(0.1, 0.76, 0.1).translate(0.66, 0.38, 0.66),
    ]),
  );
  const monoblockStoolGeo = trackGeo(
    mergeSimpleGeometries([
      new THREE.BoxGeometry(0.46, 0.07, 0.46).translate(0, 0.46, 0),
      new THREE.BoxGeometry(0.07, 0.46, 0.07).translate(-0.18, 0.23, -0.18),
      new THREE.BoxGeometry(0.07, 0.46, 0.07).translate(0.18, 0.23, -0.18),
      new THREE.BoxGeometry(0.07, 0.46, 0.07).translate(-0.18, 0.23, 0.18),
      new THREE.BoxGeometry(0.07, 0.46, 0.07).translate(0.18, 0.23, 0.18),
    ]),
  );

  for (let di = 0; di < diningClusters.length; di++) {
    const [dx, dz] = diningClusters[di];
    const tableColor = di % 2 === 0 ? '#c4bdb0' : '#aba496';
    monoblockTableBucket.pushTRS(dx, PLAZA_Y, dz, 0, di * 0.25, 0, 1, 1, 1, tableColor);

    for (let st = 0; st < 4; st++) {
      const sa = (st / 4) * Math.PI * 2 + di * 0.3;
      const sx = dx + Math.cos(sa) * 1.18;
      const sz = dz + Math.sin(sa) * 1.18;
      monoblockStoolBucket.pushTRS(
        sx,
        PLAZA_Y,
        sz,
        0,
        sa,
        0,
        1,
        1,
        1,
        monoblockColors[(di + st) % monoblockColors.length],
      );
    }

    parasolPoleBucket.pushTRS(dx, PLAZA_Y + 1.45, dz, 0, 0, 0, 0.09, 2.9, 0.09);
    parasolCanopyBuckets[di % awningMaterials.length].pushTRS(dx, PLAZA_Y + 2.98, dz, 0, di * 0.5, 0, 1.12, 1.0, 1.12);
  }

  // Pad-mounted utility transformer cabinets along Old Town sidewalks (clear of roads!)
  for (const [ux, uz, uRot] of [
    [-16, 77.5, 0],
    [56, 77.5, Math.PI],
    [58.5, 14, -Math.PI * 0.5],
    [58.5, 64, -Math.PI * 0.5],
  ] as Array<[number, number, number]>) {
    utilityBoxBucket.pushTRS(ux, PLAZA_Y, uz, 0, uRot, 0);
  }

  // Weathered Terracotta Planters + Natural Leafy Tropical Shrubs & Muted Bougainvillea
  const terracottaPotGeo = trackGeo(
    mergeSimpleGeometries([
      new THREE.CylinderGeometry(0.56, 0.4, 0.82, 10).translate(0, 0.41, 0),
      new THREE.CylinderGeometry(0.64, 0.6, 0.14, 10).translate(0, 0.82, 0),
    ]),
  );
  const terracottaPotMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#864a38', roughness: 0.86, metalness: 0.02 }),
  );
  const shrubLeafGeo = trackGeo(
    mergeSimpleGeometries([
      new THREE.PlaneGeometry(1.15, 1.0).rotateX(-0.45).translate(0, 0.38, 0),
      new THREE.PlaneGeometry(1.15, 1.0).rotateX(-0.45).rotateY(Math.PI / 3).translate(0, 0.42, 0),
      new THREE.PlaneGeometry(1.15, 1.0).rotateX(-0.45).rotateY((Math.PI * 2) / 3).translate(0, 0.4, 0),
      new THREE.PlaneGeometry(0.95, 0.9).rotateX(-Math.PI * 0.42).translate(0, 0.62, 0),
    ]),
  );
  const flowerTuftGeo = trackGeo(new THREE.IcosahedronGeometry(0.13, 0));
  const bougainvilleaPalette = [PALETTE.bougainvilleaDeep, PALETTE.bougainvilleaRust, '#7d2842'];

  for (let pi = 0; pi < 8; pi++) {
    const pa = (pi / 8) * Math.PI * 2 + Math.PI / 8;
    const px = FOUNTAIN_X + Math.cos(pa) * 8.4;
    const pz = FOUNTAIN_Z + Math.sin(pa) * 8.4;
    potBucket.pushTRS(px, PLAZA_Y, pz);
    potPlantBucket.pushTRS(
      px,
      PLAZA_Y + 0.78,
      pz,
      0,
      pa * 1.7,
      0,
      1.05,
      1.0,
      1.05,
      canopyShades[pi % canopyShades.length],
    );
    for (let fl = 0; fl < 5; fl++) {
      const fa = pa + fl * 1.25;
      const fr = 0.36 + (fl % 2) * 0.16;
      const fy = PLAZA_Y + 1.12 + (fl % 3) * 0.18;
      potFlowerBucket.pushTRS(
        px + Math.cos(fa) * fr,
        fy,
        pz + Math.sin(fa) * fr,
        fl * 0.4,
        fa,
        0,
        0.9,
        0.82,
        0.9,
        bougainvilleaPalette[(pi + fl) % bougainvilleaPalette.length],
      );
    }
  }
  for (const [cx, cz] of [
    [-12, 16],
    [52, 16],
    [-12, 64],
    [52, 64],
  ]) {
    potBucket.pushTRS(cx, PLAZA_Y, cz, 0, 0, 0, 1.15, 1.08, 1.15);
    potPlantBucket.pushTRS(cx, PLAZA_Y + 0.88, cz, 0, cx, 0, 1.2, 1.15, 1.2, PALETTE.canopyDark);
    for (let fl = 0; fl < 4; fl++) {
      const fa = cx + fl * 1.55;
      potFlowerBucket.pushTRS(
        cx + Math.cos(fa) * 0.4,
        PLAZA_Y + 1.28 + (fl % 2) * 0.2,
        cz + Math.sin(fa) * 0.4,
        0,
        fa,
        0,
        0.9,
        0.85,
        0.9,
        bougainvilleaPalette[fl % bougainvilleaPalette.length],
      );
    }
  }

  addInstanced(stallWoodBucket.build(unitBoxGeo, agedWoodMat, { castShadow: true, receiveShadow: true }));
  for (let i = 0; i < stallRoofBuckets.length; i++) {
    addInstanced(stallRoofBuckets[i].build(unitBoxGeo, awningMaterials[i], { castShadow: true, receiveShadow: true }));
  }
  addInstanced(crateBucket.build(unitBoxGeo, whiteTintableMat, { castShadow: true, receiveShadow: true }));
  addInstanced(produceBucket.build(sphereMedGeo, whiteTintableMat));
  addInstanced(monoblockTableBucket.build(monoblockTableGeo, scuffedPlasticMat, { castShadow: true, receiveShadow: true }));
  addInstanced(monoblockStoolBucket.build(monoblockStoolGeo, scuffedPlasticMat, { castShadow: true }));
  addInstanced(parasolPoleBucket.build(unitCylGeo, darkSteelMat));
  for (let i = 0; i < parasolCanopyBuckets.length; i++) {
    addInstanced(parasolCanopyBuckets[i].build(umbrellaCanopyGeo, awningMaterials[i], { castShadow: true }));
  }
  addInstanced(utilityBoxBucket.build(utilityCabinetGeo, hvacMat, { castShadow: true, receiveShadow: true }));
  addInstanced(potBucket.build(terracottaPotGeo, terracottaPotMat, { castShadow: true, receiveShadow: true }));
  addInstanced(potPlantBucket.build(shrubLeafGeo, tropicalLeafMat, { castShadow: true }));
  addInstanced(potFlowerBucket.build(flowerTuftGeo, whiteTintableMat));

  // =========================================================================
  // 13. METRO MANILA CONCRETE UTILITY POLES & DENSE OVERHEAD WIRE BUNDLES (y >= 9.5m!)
  // =========================================================================
  const utilityPoleBucket = new InstanceBucket();
  const crossArmBucket = new InstanceBucket();
  const insulatorBucket = new InstanceBucket();
  const transformerBucket = new InstanceBucket();
  const wireCoilBucket = new InstanceBucket();

  const wireCoilGeo = trackGeo(new THREE.TorusGeometry(0.42, 0.055, 6, 12));

  interface UtilityPoleNode {
    x: number;
    z: number;
    axis: 'x' | 'z';
  }

  const addUtilityLine = (poles: UtilityPoleNode[]) => {
    for (let i = 0; i < poles.length; i++) {
      const p = poles[i];
      // Tapered concrete Philippine Meralco utility pole (height 12.6m)
      utilityPoleBucket.pushTRS(p.x, 6.15, p.z, 0, 0, 0, 0.36, 12.6, 0.36);

      const armRotY = p.axis === 'x' ? Math.PI * 0.5 : 0;
      // Upper primary & mid telecom crossarms (all draped bundles stay strictly >= 9.5m!)
      crossArmBucket.pushTRS(p.x, 11.95, p.z, 0, armRotY, 0, 2.7, 0.16, 0.16);
      crossArmBucket.pushTRS(p.x, 11.15, p.z, 0, armRotY, 0, 2.35, 0.14, 0.14);

      for (const off of [-1.1, 0, 1.1]) {
        const ix = p.axis === 'x' ? p.x : p.x + off;
        const iz = p.axis === 'x' ? p.z + off : p.z;
        insulatorBucket.pushTRS(ix, 12.12, iz, 0, 0, 0, 0.16, 0.22, 0.16);
      }

      // Iconic coiled black fiber-optic service reserve loop strapped beneath crossarm
      wireCoilBucket.pushTRS(
        p.x + (p.axis === 'x' ? 0.55 : 0),
        10.55,
        p.z + (p.axis === 'x' ? 0 : 0.55),
        0,
        armRotY,
        0,
      );

      // Cylindrical Meralco distribution transformer drum on every 2nd/3rd pole (y = 9.95m)
      if (i % 3 === 1) {
        const tx = p.x + (p.axis === 'x' ? 0 : 0.45);
        const tz = p.z + (p.axis === 'x' ? 0.45 : 0);
        transformerBucket.pushTRS(tx, 9.95, tz, 0, 0, 0, 0.64, 1.12, 0.64);
      }

      // Drape 3 upper power cables + 4 dense Metro Manila spaghetti telecom wire bundles (lowest point >= 9.65m!)
      if (i < poles.length - 1) {
        const n = poles[i + 1];
        for (const off of [-1.1, 0, 1.1]) {
          const ox = p.axis === 'x' ? 0 : off;
          const oz = p.axis === 'x' ? off : 0;
          addCatenaryWire(
            new THREE.Vector3(p.x + ox, 12.05, p.z + oz),
            new THREE.Vector3(n.x + ox, 12.05, n.z + oz),
            0.85,
            6,
            0.028,
          );
        }
        // Dense sagging lower telecom/cable bundles (11.15 - 1.35 = 9.8m >= 9.5m!)
        const bundleSpecs: Array<{ off: number; sag: number; radius: number }> = [
          { off: -0.88, sag: 1.15, radius: 0.044 },
          { off: -0.35, sag: 1.32, radius: 0.052 },
          { off: 0.35, sag: 1.24, radius: 0.046 },
          { off: 0.88, sag: 1.38, radius: 0.055 },
        ];
        for (const bs of bundleSpecs) {
          const ox = p.axis === 'x' ? 0 : bs.off;
          const oz = p.axis === 'x' ? bs.off : 0;
          addCatenaryWire(
            new THREE.Vector3(p.x + ox, 11.15, p.z + oz),
            new THREE.Vector3(n.x + ox, 11.15, n.z + oz),
            bs.sag,
            7,
            bs.radius,
          );
        }
      }
    }
  };

  // Line A & B: Both sidewalks along Poblacion Market Ave (z = 81.2 & z = 98.8, clear of archway at x = -88)
  const marketNorthPoles: UtilityPoleNode[] = [-62, -20, 20, 58, 102, 146].map((x) => ({ x, z: 81.2, axis: 'x' }));
  const marketSouthPoles: UtilityPoleNode[] = [-62, -20, 20, 58, 102, 146].map((x) => ({ x, z: 98.8, axis: 'x' }));
  addUtilityLine(marketNorthPoles);
  addUtilityLine(marketSouthPoles);

  // Cross-street overhead power/telecom spans draped across Poblacion Market Ave (y >= 9.75m!)
  for (let i = 0; i < marketNorthPoles.length; i += 2) {
    const a = marketNorthPoles[i];
    const b = marketSouthPoles[i];
    addCatenaryWire(new THREE.Vector3(a.x, 11.55, a.z), new THREE.Vector3(b.x, 11.55, b.z), 0.78, 5, 0.034);
    addCatenaryWire(new THREE.Vector3(a.x + 0.4, 11.15, a.z), new THREE.Vector3(b.x - 0.4, 11.15, b.z), 1.05, 5, 0.046);
    addCatenaryWire(new THREE.Vector3(a.x - 0.35, 10.95, a.z), new THREE.Vector3(b.x + 0.35, 10.95, b.z), 1.15, 5, 0.04);
  }

  // Line C: Intramuros Drive west sidewalk (x = 61.2, running north-south past Poblacion Plaza)
  const intramurosPoles: UtilityPoleNode[] = [8, 42, 78, 118, 158].map((z) => ({ x: 61.2, z, axis: 'z' }));
  addUtilityLine(intramurosPoles);

  addInstanced(utilityPoleBucket.build(unitCylGeo, concretePoleMat, { castShadow: true }));
  addInstanced(crossArmBucket.build(unitBoxGeo, galvanizedSteelMat));
  addInstanced(insulatorBucket.build(unitCylGeo, ceramicInsulatorMat));
  addInstanced(transformerBucket.build(unitCylGeo, hvacMat, { castShadow: true }));
  addInstanced(wireCoilBucket.build(wireCoilGeo, wireMat));

  // =========================================================================
  // 14. WARM TUNGSTEN FESTOON STRING LIGHTS & WEATHERED BANDERITAS
  // =========================================================================
  const festoonBulbGeo = trackGeo(new THREE.SphereGeometry(0.19, 7, 6));
  const pennantGeo = trackGeo(new THREE.ConeGeometry(0.24, 0.52, 3).rotateX(Math.PI));
  const pennantColors = [PALETTE.agedBrickRed, PALETTE.sunBleachedOchre, PALETTE.fadedUtilityTeal, PALETTE.dustyOffWhite];

  for (let fi = 0; fi < layout.festoonLines.length; fi++) {
    const fl = layout.festoonLines[fi];
    const isPlazaSpan = fl.y < 8.0;
    const sag = isPlazaSpan ? 1.05 : 0.72;
    const p1 = new THREE.Vector3(fl.x1, fl.y, fl.z1);
    const p2 = new THREE.Vector3(fl.x2, fl.y, fl.z2);

    addCatenaryWire(p1, p2, sag, 8, 0.024);

    const bulbs = 9;
    const spanAngle = Math.atan2(fl.x2 - fl.x1, fl.z2 - fl.z1);
    for (let i = 1; i < bulbs; i++) {
      const t = i / bulbs;
      const drop = 4 * sag * t * (1 - t);
      const bx = THREE.MathUtils.lerp(fl.x1, fl.x2, t);
      const by = fl.y - drop;
      const bz = THREE.MathUtils.lerp(fl.z1, fl.z2, t);

      festoonSocketBucket.pushTRS(bx, by - 0.06, bz, 0, 0, 0, 0.14, 0.18, 0.14);
      festoonBulbBucket.pushTRS(bx, by - 0.24, bz);

      if (isPlazaSpan || i % 2 === 1) {
        const pt = (i - 0.5) / bulbs;
        const pDrop = 4 * sag * pt * (1 - pt);
        const px = THREE.MathUtils.lerp(fl.x1, fl.x2, pt);
        const py = fl.y - pDrop - 0.26;
        const pz = THREE.MathUtils.lerp(fl.z1, fl.z2, pt);
        pennantBucket.pushTRS(px, py, pz, 0, spanAngle, 0, 1, 1, 1, pennantColors[(fi + i) % pennantColors.length]);
      }
    }
  }

  addInstanced(festoonSocketBucket.build(unitCylGeo, darkIronMat));
  addInstanced(festoonBulbBucket.build(festoonBulbGeo, materials.festoonBulbMaterial));
  addInstanced(pennantBucket.build(pennantGeo, whiteTintableMat));

  const glowConesMesh = glowConeBucket.build(lampGlowConeGeo, lampGlowConeMat);
  if (glowConesMesh) {
    glowConesMesh.visible = false;
    group.add(glowConesMesh);
  }
  const lampHalosMesh = lampHaloBucket.build(lampHaloGeo, lampHaloMat);
  if (lampHalosMesh) {
    lampHalosMesh.visible = false;
    group.add(lampHalosMesh);
  }

  // =========================================================================
  // 15. STEEL TRUSS HIGHWAY BILLBOARD SUPPORT FRAMES & SPOTLIGHTS
  // =========================================================================
  const bbSteelBucket = new InstanceBucket();
  const bbSpotLensBucket = new InstanceBucket();

  for (const bb of layout.billboards) {
    // Relocate the plaza-center billboard cleanly to the east plaza perimeter (54, 40)
    // so it NEVER impales the Old Town spawn at (20, 24) or blocks the heritage fountain vista!
    const isPlazaBillboard = Math.hypot(bb.x - 20, bb.z - 40) < 12;
    const bx = isPlazaBillboard ? 54 : bb.x;
    const by = isPlazaBillboard ? 11.5 : bb.y;
    const bz = isPlazaBillboard ? 40 : bb.z;
    const bRotY = isPlazaBillboard ? -Math.PI * 0.5 : bb.rotY;

    const tex = textures.billboards[bb.texIndex % Math.max(1, textures.billboards.length)];
    const mat = trackMat(
      new THREE.MeshStandardMaterial({
        map: tex ?? undefined,
        color: tex ? '#ffffff' : '#525860',
        emissive: new THREE.Color('#ffffff'),
        emissiveMap: tex ?? undefined,
        emissiveIntensity: 0.65,
        roughness: 0.36,
      }),
    );
    const board = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(bb.w, bb.h, 0.55)), mat);
    board.position.set(bx, by, bz);
    board.rotation.y = bRotY;
    board.castShadow = true;
    group.add(board);

    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, bRotY, 0));
    const center = new THREE.Vector3(bx, by, bz);
    const putBB = (lx: number, ly: number, lz: number, sx: number, sy: number, sz: number, rx = 0, rz = 0) => {
      const p = new THREE.Vector3(lx, ly, lz).applyQuaternion(q).add(center);
      const rq = q.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, rz)));
      return new THREE.Matrix4().compose(p, rq, new THREE.Vector3(sx, sy, sz));
    };

    bbSteelBucket.push(putBB(0, bb.h * 0.5 + 0.25, 0, bb.w + 0.9, 0.5, 0.8));
    bbSteelBucket.push(putBB(0, -bb.h * 0.5 - 0.25, 0, bb.w + 0.9, 0.5, 0.8));
    bbSteelBucket.push(putBB(-bb.w * 0.5 - 0.25, 0, 0, 0.5, bb.h + 0.6, 0.8));
    bbSteelBucket.push(putBB(bb.w * 0.5 + 0.25, 0, 0, 0.5, bb.h + 0.6, 0.8));
    bbSteelBucket.push(putBB(0, bb.h * 0.28, -0.55, bb.w * 0.94, 0.32, 0.36));
    bbSteelBucket.push(putBB(0, -bb.h * 0.28, -0.55, bb.w * 0.94, 0.32, 0.36));

    // Bottom steel maintenance catwalk + safety rail + 3 angled floodlights
    bbSteelBucket.push(putBB(0, -bb.h * 0.5 - 0.52, 0.95, bb.w * 0.92, 0.14, 1.1));
    bbSteelBucket.push(putBB(0, -bb.h * 0.5 + 0.08, 1.45, bb.w * 0.92, 0.07, 0.07));
    for (const sx of [-bb.w * 0.32, 0, bb.w * 0.32]) {
      bbSteelBucket.push(putBB(sx, -bb.h * 0.5 - 0.45, 1.65, 0.14, 0.14, 1.45));
      bbSteelBucket.push(putBB(sx, -bb.h * 0.5 - 0.28, 2.28, 0.68, 0.34, 0.42, -0.45));
      bbSpotLensBucket.push(putBB(sx, -bb.h * 0.5 - 0.2, 2.08, 0.56, 0.22, 0.12, -0.45));
    }

    const legH = by - bb.h * 0.5;
    if (legH > 0.5) {
      const legOffX = bb.w * 0.34;
      bbSteelBucket.push(putBB(-legOffX, -bb.h * 0.5 - legH * 0.5, -0.42, 0.65, legH, 0.65));
      bbSteelBucket.push(putBB(legOffX, -bb.h * 0.5 - legH * 0.5, -0.42, 0.65, legH, 0.65));
      const diagLen = Math.hypot(legOffX * 2, Math.min(legH * 0.6, 6));
      const diagAng = Math.atan2(Math.min(legH * 0.6, 6), legOffX * 2);
      bbSteelBucket.push(putBB(0, -bb.h * 0.5 - legH * 0.45, -0.42, diagLen, 0.22, 0.22, 0, diagAng));
      bbSteelBucket.push(putBB(0, -bb.h * 0.5 - legH * 0.45, -0.42, diagLen, 0.22, 0.22, 0, -diagAng));
    }
  }
  addInstanced(bbSteelBucket.build(unitBoxGeo, darkSteelMat, { castShadow: true }));
  addInstanced(bbSpotLensBucket.build(unitBoxGeo, spotlightLensMat));
  addInstanced(wireBucket.build(wireSegGeo, wireMat));

  // =========================================================================
  // PHASE 2 LANDMARKS: ELEVATED SKYWAY, PASIG CABLE BRIDGE, PORT & COVE
  // =========================================================================
  {
    const sky = layout.skyway;
    const deckLen = sky.zStart - sky.zEnd;
    const deckCZ = (sky.zStart + sky.zEnd) * 0.5;
    const skyConcreteMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#8f8c84',
        roughness: 0.85,
        metalness: 0.06,
      }),
    );
    const skyBarrierMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#b4afa4',
        roughness: 0.78,
        metalness: 0.05,
      }),
    );
    const skyYellowMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#d4a33a',
        roughness: 0.55,
      }),
    );

    const deckThick = 1.2;
    const deckMesh = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(sky.width, deckThick, deckLen)),
      materials.roadMaterial,
    );
    deckMesh.position.set(sky.x, sky.deckY - deckThick * 0.5, deckCZ);
    deckMesh.castShadow = true;
    deckMesh.receiveShadow = true;
    group.add(deckMesh);

    const deckBody = world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(sky.x, sky.deckY - deckThick * 0.5, deckCZ),
    );
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(sky.width * 0.5, deckThick * 0.5, deckLen * 0.5).setFriction(0.95),
      deckBody,
    );

    for (const side of [-1, 1]) {
      const bx = sky.x + side * (sky.width * 0.5 - 0.35);
      const bar = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.65, 1.05, deckLen)),
        skyBarrierMat,
      );
      bar.position.set(bx, sky.deckY + 0.52, deckCZ);
      bar.castShadow = true;
      group.add(bar);

      const bBody = world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed().setTranslation(bx, sky.deckY + 0.52, deckCZ),
      );
      world.createCollider(RAPIER.ColliderDesc.cuboid(0.35, 0.55, deckLen * 0.5), bBody);
    }

    const sDashGeo = trackGeo(new THREE.BoxGeometry(0.26, 0.04, 6.5));
    for (let z = sky.zEnd + 10; z <= sky.zStart - 10; z += 16) {
      const dash = new THREE.Mesh(sDashGeo, skyYellowMat);
      dash.position.set(sky.x, sky.deckY + 0.03, z);
      group.add(dash);
    }

    for (const pz of sky.pierZs) {
      for (const side of [-1, 1]) {
        const px = sky.x + side * 6.2;
        const pier = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.85, 1.0, sky.deckY - deckThick, 10)),
          skyConcreteMat,
        );
        pier.position.set(px, (sky.deckY - deckThick) * 0.5, pz);
        pier.castShadow = true;
        pier.receiveShadow = true;
        group.add(pier);
      }
      const cap = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(sky.width + 1.2, 1.1, 2.2)),
        skyConcreteMat,
      );
      cap.position.set(sky.x, sky.deckY - deckThick - 0.55, pz);
      cap.castShadow = true;
      group.add(cap);
    }

    const buildSkyRamp = (zEdge: number, length: number, dirSign: number) => {
      const slopeAngle = Math.atan2(sky.deckY, length);
      const slabLen = Math.hypot(length, sky.deckY);
      const cz = zEdge + dirSign * (length * 0.5);
      const cy = sky.deckY * 0.5 - 0.35;
      const rotX = dirSign > 0 ? slopeAngle : -slopeAngle;

      const rampMesh = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(sky.width, 0.8, slabLen)),
        materials.roadMaterial,
      );
      rampMesh.position.set(sky.x, cy, cz);
      rampMesh.rotation.x = rotX;
      rampMesh.castShadow = true;
      rampMesh.receiveShadow = true;
      group.add(rampMesh);

      const qX = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), rotX);
      const rBody = world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed()
          .setTranslation(sky.x, cy, cz)
          .setRotation({ x: qX.x, y: qX.y, z: qX.z, w: qX.w }),
      );
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(sky.width * 0.5, 0.4, slabLen * 0.5).setFriction(0.95),
        rBody,
      );

      for (const side of [-1, 1]) {
        const curb = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.55, 0.9, slabLen)),
          skyYellowMat,
        );
        curb.position.set(sky.x + side * (sky.width * 0.5 - 0.28), cy + 0.5, cz);
        curb.rotation.x = rotX;
        group.add(curb);
      }
    };
    buildSkyRamp(sky.zStart, sky.southRampLength, 1);
    buildSkyRamp(sky.zEnd, sky.northRampLength, -1);

    const archMat = trackMat(new THREE.MeshStandardMaterial({ color: '#134e32', roughness: 0.55 }));
    const signBeam = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(sky.width + 1.5, 2.2, 0.65)), archMat);
    signBeam.position.set(sky.x, sky.deckY + 6.6, -55);
    group.add(signBeam);
    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.45, 7.6, 0.45)), skyConcreteMat);
      leg.position.set(sky.x + side * (sky.width * 0.5 + 0.2), sky.deckY + 3.8, -55);
      group.add(leg);
    }
  }

  // --- Pasig Cable-Stayed Bridge (Twin A-Pylons & Tensioned Stay Cables) ---
  {
    const bx = layout.river.mainBridgeX;
    const bridgeZ = (layout.river.zMin + layout.river.zMax) * 0.5;
    const pylonMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#dedad2',
        roughness: 0.72,
        metalness: 0.08,
      }),
    );
    const cableMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#cfd5dc',
        roughness: 0.35,
        metalness: 0.85,
      }),
    );

    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.7, 38, 2.2)), pylonMat);
      leg.position.set(bx + side * 8.2, 18, bridgeZ);
      leg.rotation.z = side * 0.14;
      leg.castShadow = true;
      group.add(leg);
    }
    const crossBeam = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(13.8, 1.8, 1.9)), pylonMat);
    crossBeam.position.set(bx, 22, bridgeZ);
    group.add(crossBeam);

    const cableAnchorZs = [-38, -28, -18, 18, 28, 38];
    for (const side of [-1, 1]) {
      const topX = bx + side * 5.8;
      const topY = 34;
      for (const dz of cableAnchorZs) {
        const endX = bx + side * 8.6;
        const endY = 0.6;
        const endZ = bridgeZ + dz;
        const start = new THREE.Vector3(topX, topY - Math.abs(dz) * 0.16, bridgeZ);
        const end = new THREE.Vector3(endX, endY, endZ);
        const dir = new THREE.Vector3().subVectors(end, start);
        const len = dir.length();
        const cable = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.08, 0.08, len, 6)), cableMat);
        cable.position.copy(start).addScaledVector(dir, 0.5);
        cable.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
        group.add(cable);
      }
    }

    for (const bridgeX of layout.river.bridgeXs) {
      for (const side of [-1, 1]) {
        const rail = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.55, 1.15, layout.river.zMax - layout.river.zMin + 12)),
          pylonMat,
        );
        rail.position.set(bridgeX + side * (layout.river.bridgeWidth * 0.5 + 0.35), 0.62, bridgeZ);
        rail.castShadow = true;
        group.add(rail);
      }
    }
  }

  // --- North Harbor Port Container Yard & Industrial Gantry Cranes ---
  {
    const containerGeo = trackGeo(new THREE.BoxGeometry(1, 1, 1));
    const containerMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        roughness: 0.62,
        metalness: 0.38,
      }),
    );
    const cBucket = new InstanceBucket();
    for (const c of layout.portContainers) {
      cBucket.pushTRS(c.x, c.y, c.z, 0, c.rotY, 0, c.w, c.h, c.d, c.color);
      const cBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(c.x, c.y, c.z));
      world.createCollider(RAPIER.ColliderDesc.cuboid(c.w * 0.5, c.h * 0.5, c.d * 0.5), cBody);
    }
    const cMesh = cBucket.build(containerGeo, containerMat, { castShadow: true, receiveShadow: true });
    if (cMesh) group.add(cMesh);

    const craneMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#9c2c24', roughness: 0.48, metalness: 0.55 }),
    );
    const craneDarkMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#2b3036', roughness: 0.6, metalness: 0.5 }),
    );
    for (const crane of layout.portCranes) {
      const cg = new THREE.Group();
      cg.position.set(crane.x, 0, crane.z);
      cg.rotation.y = crane.rotY;
      for (const sx of [-5.5, 5.5]) {
        for (const sz of [-4.5, 4.5]) {
          const leg = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.1, 28, 1.1)), craneMat);
          leg.position.set(sx, 14, sz);
          leg.castShadow = true;
          cg.add(leg);
        }
      }
      const girder = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(13, 1.8, 10.5)), craneMat);
      girder.position.set(0, 27.5, 0);
      cg.add(girder);
      const boom = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.6, 1.8, 42)), craneMat);
      boom.position.set(0, 25.5, 12);
      boom.castShadow = true;
      cg.add(boom);
      const cab = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.2, 2.8, 3.6)), craneDarkMat);
      cab.position.set(0, 23.2, 4);
      cg.add(cab);
      group.add(cg);
    }
  }

  // --- Tropical Cove Sandy Beach & Coastal Boulders ---
  {
    const cove = layout.tropicalCove;
    const sandMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#c9b38c',
        roughness: 0.94,
        metalness: 0.01,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    );
    // Thin disc aligned flush with landmass Rapier collider (top at y = 0.008, bottom at -0.032)
    // so feet, tires, and shadows rest on the sand without sinking or z-fighting.
    const sandGeo = trackGeo(new THREE.CylinderGeometry(1, 1.06, 0.04, 24));
    const sandMesh = new THREE.Mesh(sandGeo, sandMat);
    sandMesh.scale.set(cove.radiusX, 1, cove.radiusZ);
    sandMesh.position.set(cove.cx, -0.012, cove.cz);
    sandMesh.receiveShadow = true;
    group.add(sandMesh);

    const boulderMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#635d55',
        roughness: 0.9,
        metalness: 0.04,
      }),
    );
    for (const b of cove.boulders) {
      const rock = new THREE.Mesh(trackGeo(new THREE.DodecahedronGeometry(b.r, 0)), boulderMat);
      rock.position.set(b.x, b.r * 0.32, b.z);
      rock.scale.set(1.2, 0.72, 1.0);
      rock.castShadow = true;
      rock.receiveShadow = true;
      group.add(rock);
    }
  }

  // =========================================================================
  // 16. LIVE ANIMATION (TRAFFIC SIGNAL CYCLE, PALM SWAY, WHEEL, NIGHT GLOW)
  // =========================================================================
  let elapsed = 0;
  return {
    group,
    update: (dt, nightFactor) => {
      elapsed += dt;

      // Rotate Maynila Eye Ferris Wheel smoothly and keep all 16 gondolas level upright
      wheelRotor.rotation.x += dt * 0.14;
      for (let i = 0; i < uprightGondolas.length; i++) {
        uprightGondolas[i].rotation.x = -wheelRotor.rotation.x;
      }

      // Gentle tropical Manila Bay breeze swaying all instanced coconut palm crowns
      updatePalmCrowns(elapsed);

      // Shared 16-second Metro Manila intersection traffic light phase cycle (synced with TrafficSystem!)
      const tl = getTrafficLightState(elapsed);
      const onIntensity = 3.2 + nightFactor * 2.6;
      const offIntensity = 0.04;

      nsGreenMat.emissiveIntensity = tl.nsGreen ? onIntensity : offIntensity;
      nsAmberMat.emissiveIntensity = tl.nsAmber ? onIntensity : offIntensity;
      nsRedMat.emissiveIntensity = tl.nsRed ? onIntensity : offIntensity;
      ewGreenMat.emissiveIntensity = tl.ewGreen ? onIntensity : offIntensity;
      ewAmberMat.emissiveIntensity = tl.ewAmber ? onIntensity : offIntensity;
      ewRedMat.emissiveIntensity = tl.ewRed ? onIntensity : offIntensity;

      // Blink skyscraper aviation red beacons
      const pulse = Math.sin(elapsed * 3.8) > 0.25 ? 3.5 : 0.3;
      beaconMat.emissiveIntensity = pulse;

      // Smooth dusk/night lighting response across districts
      wheelRimMat.emissiveIntensity = 0.35 + nightFactor * 1.9;
      wheelHubMat.emissiveIntensity = 0.28 + nightFactor * 1.6;
      wheelLedMat.emissiveIntensity = 0.45 + nightFactor * 2.4;
      gondolaWindowMat.emissiveIntensity = 0.12 + nightFactor * 1.45;
      lobbyGlowMat.emissiveIntensity = 0.08 + nightFactor * 0.58;
      oldTownShopMat.emissiveIntensity = 0.06 + nightFactor * 0.54;
      cartDisplayMat.emissiveIntensity = 0.18 + nightFactor * 1.05;
      capizWindowMat.emissiveIntensity = 0.08 + nightFactor * 1.3;
      cyanTrimMat.emissiveIntensity = 0.45 + nightFactor * 1.8;
      spotlightLensMat.emissiveIntensity = 0.4 + nightFactor * 2.2;
      fountainWaterMat.emissiveIntensity = 0.08 + nightFactor * 0.38;
      waterCascadeMat.emissiveIntensity = 0.08 + nightFactor * 0.32;
      for (const sm of localShopSignMats) {
        sm.emissiveIntensity = 0.16 + nightFactor * 0.75;
      }

      // Soft radial+vertical gradient mist & bulb halos under Baywalk, Pier & street lamps at dusk/night
      const nightGlow = Math.max(0, (nightFactor - 0.16) / 0.84);
      if (glowConesMesh) {
        const coneAlpha = nightGlow * 0.15;
        glowConesMesh.visible = coneAlpha > 0.006;
        lampGlowConeMat.opacity = coneAlpha;
      }
      if (lampHalosMesh) {
        const haloAlpha = nightGlow * 0.34;
        lampHalosMesh.visible = haloAlpha > 0.01;
        lampHaloMat.opacity = haloAlpha;
      }
    },
    dispose: () => {
      for (const g of geometries) g.dispose();
      for (const m of localMaterials) m.dispose();
      for (const t of localTextures) t.dispose();
    },
  };
}
