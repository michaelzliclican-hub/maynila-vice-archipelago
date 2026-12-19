import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { CityLayout } from './CityLayout';
import type { MaterialRegistry } from '@/rendering/tslMaterials';
import type { ProceduralTexturePack } from '@/rendering/proceduralTextures';

export interface BuiltCity {
  group: THREE.Group;
  update: (dt: number, nightFactor: number) => void;
  dispose: () => void;
}

// MAYNILA sunlit hand-painted concept palette
const PALETTE = {
  cream: '#F3EBDC',
  warmStone: '#E6D9C3',
  limestone: '#DDD0BA',
  sand: '#DEC29B',
  teal: '#4E9A98',
  deepTeal: '#2F6F73',
  coral: '#E98B74',
  terracotta: '#B9543E',
  gold: '#D8A855',
  brightGold: '#F3C86A',
  charcoal: '#32353D',
  iron: '#262A32',
  olive: '#545946',
  mahogany: '#5A3A24',
  crimson: '#C44536',
  foliageDark: '#3A7D5B',
  foliageMid: '#4E946C',
  foliageLight: '#68A87B',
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
  merged.computeBoundingSphere();
  return merged;
}

function createCanvasTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  repeatX = 1,
  repeatY = 1,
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
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds a gracefully curved, naturally tapered slender coconut palm trunk
 * leaning along +Z (so rotY = -PI/2 tilts westward toward Manila Bay).
 */
function buildSlenderPalmTrunkGeometry(
  refHeight: number,
  leanDist: number,
): { geometry: THREE.BufferGeometry; tipLocal: THREE.Vector3 } {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, refHeight * 0.34, leanDist * 0.24),
    new THREE.Vector3(0, refHeight * 0.72, leanDist * 0.65),
    new THREE.Vector3(0, refHeight, leanDist),
  ]);

  const lengthSegs = 14;
  const radialSegs = 8;
  const frames = curve.computeFrenetFrames(lengthSegs, false);

  const verts: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= lengthSegs; i++) {
    const t = i / lengthSegs;
    const p = curve.getPointAt(t);
    const N = frames.normals[i];
    const B = frames.binormals[i];

    // Smooth slender taper from gentle root collar (0.24m) to slender crown neck (0.095m)
    const rootFlare = Math.pow(Math.max(0, 1 - t * 5.5), 2) * 0.045;
    const ringRipple = 1 + Math.sin(t * Math.PI * 22) * 0.032;
    const r = (THREE.MathUtils.lerp(0.195, 0.092, Math.pow(t, 0.85)) + rootFlare) * ringRipple;

    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const theta = u * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      const vx = p.x + (N.x * cosT + B.x * sinT) * r;
      const vy = p.y + (N.y * cosT + B.y * sinT) * r;
      const vz = p.z + (N.z * cosT + B.z * sinT) * r;

      verts.push(vx, vy, vz);
      uvs.push(u * 2, t * 8);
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
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();

  return { geometry, tipLocal: new THREE.Vector3(0, refHeight, leanDist) };
}

/**
 * Builds an arched, feathered tropical coconut palm frond with curved rachis and serrated leaflets.
 */
function buildArchedFrondGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  // Right edge with organic feathery coconut leaflet serrations
  shape.lineTo(0.14, 0.55);
  shape.lineTo(0.42, 1.05);
  shape.lineTo(0.26, 1.32);
  shape.lineTo(0.52, 1.85);
  shape.lineTo(0.32, 2.15);
  shape.lineTo(0.50, 2.72);
  shape.lineTo(0.28, 3.02);
  shape.lineTo(0.42, 3.55);
  shape.lineTo(0.20, 3.88);
  shape.lineTo(0.26, 4.32);
  shape.lineTo(0, 4.9);
  // Left edge mirrored
  shape.lineTo(-0.26, 4.32);
  shape.lineTo(-0.20, 3.88);
  shape.lineTo(-0.42, 3.55);
  shape.lineTo(-0.28, 3.02);
  shape.lineTo(-0.50, 2.72);
  shape.lineTo(-0.32, 2.15);
  shape.lineTo(-0.52, 1.85);
  shape.lineTo(-0.26, 1.32);
  shape.lineTo(-0.42, 1.05);
  shape.lineTo(-0.14, 0.55);
  shape.closePath();

  const geo = new THREE.ShapeGeometry(shape, 4);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const t = y / 4.9;
    // Graceful upward lift then lush tropical tip droop, plus V-fold across leaflets
    const forwardZ = y * 0.9;
    const archY = Math.sin(t * Math.PI * 0.84) * 1.25 - t * t * 1.88 - Math.abs(x) * 0.34;
    pos.setXYZ(i, x, archY, forwardZ);
  }
  geo.computeVertexNormals();
  return geo;
}

export function buildCity(
  layout: CityLayout,
  world: RAPIER.World,
  materials: MaterialRegistry,
  textures: ProceduralTexturePack,
): BuiltCity {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const localMaterials: THREE.Material[] = [];
  const localTextures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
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

  // --- Shared Local Procedural Textures ---
  const makeAwningStripeTex = (stripeColor: string, baseColor = PALETTE.cream) =>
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
          // Subtle scalloped hem shadow along bottom edge
          ctx.fillStyle = 'rgba(38, 42, 50, 0.22)';
          ctx.fillRect(0, h - 10, w, 10);
        },
        2,
        1,
      ),
    );

  const awningTextures = [
    makeAwningStripeTex(PALETTE.coral),
    makeAwningStripeTex(PALETTE.teal),
    makeAwningStripeTex(PALETTE.gold),
    makeAwningStripeTex(PALETTE.crimson),
  ];

  const capizAlbedoTex = trackTex(
    createCanvasTexture(128, 128, (ctx, w, h) => {
      // Mahogany frame
      ctx.fillStyle = PALETTE.mahogany;
      ctx.fillRect(0, 0, w, h);
      // Warm pearlescent capiz shell grid
      const pad = 10;
      const cols = 4;
      const rows = 5;
      const cw = (w - pad * 2) / cols;
      const ch = (h - pad * 2) / rows;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const shimmer = (r + c) % 2 === 0 ? '#f4ecd8' : '#e6d8bc';
          ctx.fillStyle = shimmer;
          ctx.fillRect(pad + c * cw + 2, pad + r * ch + 2, cw - 4, ch - 4);
        }
      }
      ctx.strokeStyle = '#3d2415';
      ctx.lineWidth = 3;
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
          ctx.fillStyle = (r + c) % 2 === 0 ? '#ffcf86' : '#e5a858';
          ctx.fillRect(pad + c * cw + 3, pad + r * ch + 3, cw - 6, ch - 6);
        }
      }
    }),
  );

  const palmBarkTex = trackTex(
    createCanvasTexture(
      128,
      256,
      (ctx, w, h) => {
        ctx.fillStyle = '#9c7e60';
        ctx.fillRect(0, 0, w, h);
        for (let y = 0; y < h; y += 16) {
          ctx.fillStyle = 'rgba(72, 52, 36, 0.22)';
          ctx.fillRect(0, y, w, 3);
          ctx.fillStyle = 'rgba(226, 206, 176, 0.18)';
          ctx.fillRect(0, y + 3, w, 3);
        }
      },
      1,
      2,
    ),
  );

  const intramurosBannerTex = trackTex(
    createCanvasTexture(1024, 192, (ctx, w, h) => {
      ctx.fillStyle = PALETTE.cream;
      ctx.fillRect(0, 0, w, h);
      // Top & bottom Philippine woven diamond/stripe bands
      ctx.fillStyle = PALETTE.teal;
      ctx.fillRect(0, 0, w, 20);
      ctx.fillRect(0, h - 20, w, 20);
      ctx.fillStyle = PALETTE.coral;
      ctx.fillRect(0, 20, w, 9);
      ctx.fillRect(0, h - 29, w, 9);
      ctx.fillStyle = PALETTE.gold;
      for (let x = 24; x < w; x += 40) {
        ctx.beginPath();
        ctx.moveTo(x, 6);
        ctx.lineTo(x + 9, 15);
        ctx.lineTo(x, 24);
        ctx.lineTo(x - 9, 15);
        ctx.closePath();
        ctx.fill();
      }
      // Side ornamental vertical border bars for generous horizontal framing
      ctx.fillStyle = PALETTE.gold;
      ctx.fillRect(28, 36, 6, h - 72);
      ctx.fillRect(w - 34, 36, 6, h - 72);
      ctx.fillStyle = PALETTE.charcoal;
      ctx.font = '900 54px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('INTRAMUROS  •  MAYNILA', w * 0.5, h * 0.52);
    }),
  );

  // Rich weathered dark timber boardwalk decking texture for Sunset Pier
  const pierDeckTex = trackTex(
    createCanvasTexture(
      512,
      512,
      (ctx, w, h) => {
        ctx.fillStyle = '#5d4332';
        ctx.fillRect(0, 0, w, h);
        const planks = 12;
        const ph = h / planks;
        for (let i = 0; i < planks; i++) {
          const shade = ((i * 37) % 5) - 2;
          const r = 92 + shade * 6;
          const g = 67 + shade * 5;
          const b = 50 + shade * 4;
          ctx.fillStyle = `rgb(${r},${g},${b})`;
          ctx.fillRect(0, i * ph + 2, w, ph - 4);
          // Subtle wood grain streaks
          ctx.fillStyle = 'rgba(42, 28, 20, 0.16)';
          ctx.fillRect(0, i * ph + ph * 0.35, w, 2);
          ctx.fillRect(0, i * ph + ph * 0.7, w, 1.5);
          // Plank butt-joint seams
          const jointX = ((i * 157 + 80) % (w - 40)) + 20;
          ctx.fillStyle = '#2d1e15';
          ctx.fillRect(jointX, i * ph, 3, ph);
          // Plank gap
          ctx.fillRect(0, i * ph, w, 3);
        }
      },
      12,
      6,
    ),
  );

  // Architectural CBD lobby glass glazing (dark reflective glass + silver mullions + subtle warm interior)
  const cbdLobbyAlbedoTex = trackTex(
    createCanvasTexture(256, 128, (ctx, w, h) => {
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, '#1e3345');
      grad.addColorStop(0.55, '#263d4f');
      grad.addColorStop(1, '#192634');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      // Warm interior ceiling cove reflection & subtle backlit reception pillars
      ctx.fillStyle = 'rgba(246, 208, 146, 0.24)';
      ctx.fillRect(8, 12, w - 16, 18);
      ctx.fillStyle = 'rgba(230, 196, 140, 0.14)';
      for (let i = 0; i < 4; i++) {
        ctx.fillRect(16 + i * 62, 34, 44, 62);
      }
      // Subtle diagonal glass sky sheen
      ctx.fillStyle = 'rgba(182, 224, 236, 0.12)';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(w * 0.42, 0);
      ctx.lineTo(w * 0.18, h);
      ctx.lineTo(0, h);
      ctx.closePath();
      ctx.fill();
      // Crisp brushed-silver curtain-wall mullions & horizontal transoms
      ctx.fillStyle = '#9aa8b6';
      for (let x = 0; x <= w; x += 32) {
        ctx.fillRect(x - 2, 0, 4, h);
      }
      ctx.fillRect(0, 0, w, 5);
      ctx.fillRect(0, 32, w, 4);
      ctx.fillRect(0, h - 6, w, 6);
      // Double glass entry doors in center bay
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 2;
      ctx.strokeRect(w * 0.5 - 30, 36, 28, h - 42);
      ctx.strokeRect(w * 0.5 + 2, 36, 28, h - 42);
    }),
  );

  const cbdLobbyEmissiveTex = trackTex(
    createCanvasTexture(256, 128, (ctx, w, h) => {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, w, h);
      // Soft recessed warm interior ceiling coves & reception bays (muted behind dark mullions)
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, '#ffd48a');
      grad.addColorStop(0.5, '#b87d42');
      grad.addColorStop(1, '#3b2919');
      ctx.fillStyle = grad;
      for (let x = 4; x < w; x += 32) {
        ctx.fillRect(x, 6, 24, 24);
        ctx.fillRect(x + 2, 38, 20, h - 48);
      }
    }),
  );

  // Warm wood-mullioned Old Town Poblacion sari-sari / cafe shopfront glazing
  const oldTownShopAlbedoTex = trackTex(
    createCanvasTexture(256, 128, (ctx, w, h) => {
      // Mahogany frame & lower wainscot paneling
      ctx.fillStyle = PALETTE.mahogany;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#472c1a';
      ctx.fillRect(0, h - 34, w, 34);
      // 4 warm glazed display panes
      for (let i = 0; i < 4; i++) {
        const px = 10 + i * 60;
        const grad = ctx.createLinearGradient(0, 12, 0, h - 38);
        grad.addColorStop(0, '#3e352d');
        grad.addColorStop(0.5, '#5b4b38');
        grad.addColorStop(1, '#2f2720');
        ctx.fillStyle = grad;
        ctx.fillRect(px, 12, 50, h - 50);
        // Subtle colorful sari-sari display shelf silhouettes
        ctx.fillStyle = 'rgba(233, 139, 116, 0.35)';
        ctx.fillRect(px + 5, 42, 40, 6);
        ctx.fillStyle = 'rgba(78, 154, 152, 0.35)';
        ctx.fillRect(px + 5, 62, 40, 6);
        // Upper transom lattice
        ctx.strokeStyle = PALETTE.mahogany;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(px, 30);
        ctx.lineTo(px + 50, 30);
        ctx.moveTo(px + 25, 12);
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
        const grad = ctx.createLinearGradient(0, 14, 0, h - 40);
        grad.addColorStop(0, '#ffcb7a');
        grad.addColorStop(0.65, '#c27b3c');
        grad.addColorStop(1, '#402612');
        ctx.fillStyle = grad;
        ctx.fillRect(px, 14, 46, h - 54);
      }
    }),
  );

  // Soft 2D teardrop alpha-gradient lamp glow mist (ALL 4 edges fade cleanly to 0 alpha - zero paper triangles!)
  const lampGlowMistTex = trackTex(
    createCanvasTexture(128, 128, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      const img = ctx.createImageData(w, h);
      const data = img.data;
      for (let y = 0; y < h; y++) {
        const v = y / (h - 1); // 0 = top (lamp), 1 = bottom (ground)
        // Smooth rise from top apex (0->0.14), long gentle exponential decay down to 0 well before v=1
        const vertIn = Math.min(1, v / 0.14);
        const vertOut = Math.pow(Math.max(0, 1 - v), 1.85);
        const vertEnv = vertIn * vertIn * vertOut;
        // Beam softly widens as it descends, always fading smoothly to 0 before left/right edges!
        const halfSpread = 0.14 + v * 0.34;
        for (let x = 0; x < w; x++) {
          const u = (x / (w - 1)) * 2 - 1; // -1..1
          const horiz = Math.exp(-(u * u) / (2 * halfSpread * halfSpread));
          // Extra edge taper so u = ±1 is strictly 0.0
          const edgeMask = Math.pow(Math.max(0, 1 - Math.abs(u)), 1.4);
          const alpha = Math.max(0, Math.min(1, vertEnv * horiz * edgeMask * 1.15));
          const idx = (y * w + x) * 4;
          data[idx] = 255;
          data[idx + 1] = 216;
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

  // Soft radial bulb halo glow sprite texture (for subtle atmospheric lamp bloom)
  const lampHaloTex = trackTex(
    createCanvasTexture(64, 64, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, 1, w * 0.5, h * 0.5, w * 0.48);
      grad.addColorStop(0.0, 'rgba(255, 240, 198, 0.95)');
      grad.addColorStop(0.28, 'rgba(255, 206, 128, 0.48)');
      grad.addColorStop(0.65, 'rgba(255, 178, 92, 0.12)');
      grad.addColorStop(1.0, 'rgba(255, 170, 80, 0.0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }),
  );
  if (lampHaloTex) {
    lampHaloTex.wrapS = THREE.ClampToEdgeWrapping;
    lampHaloTex.wrapT = THREE.ClampToEdgeWrapping;
  }

  // --- Shared Stylized Materials ---
  const creamStoneMat = trackMat(
    new THREE.MeshStandardMaterial({ color: PALETTE.cream, roughness: 0.76, metalness: 0.04 }),
  );
  const warmLimestoneMat = trackMat(
    new THREE.MeshStandardMaterial({ color: PALETTE.warmStone, roughness: 0.8, metalness: 0.04 }),
  );
  const adobeStoneMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#c7a47c', roughness: 0.88, metalness: 0.03 }),
  );
  const darkIronMat = trackMat(
    new THREE.MeshStandardMaterial({ color: PALETTE.iron, roughness: 0.42, metalness: 0.68 }),
  );
  const charcoalSteelMat = trackMat(
    new THREE.MeshStandardMaterial({ color: PALETTE.charcoal, roughness: 0.38, metalness: 0.62 }),
  );
  const mullionMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#2b3440', roughness: 0.34, metalness: 0.72 }),
  );
  const woodTeakMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#8a5934', roughness: 0.82, metalness: 0.04 }),
  );
  const weatheredTimberMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#5c4738', roughness: 0.9, metalness: 0.03 }),
  );
  const terracottaRoofMat = trackMat(
    new THREE.MeshStandardMaterial({ color: PALETTE.terracotta, roughness: 0.82, metalness: 0.04 }),
  );
  const wireMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#1b1f26', roughness: 0.65, metalness: 0.25 }),
  );
  const concretePoleMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#7a7872', roughness: 0.9, metalness: 0.05 }),
  );
  const ceramicInsulatorMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#f1ede4', roughness: 0.28, metalness: 0.1 }),
  );
  const lobbyGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: cbdLobbyAlbedoTex ?? undefined,
      emissive: new THREE.Color('#ffcb77'),
      emissiveMap: cbdLobbyEmissiveTex ?? undefined,
      emissiveIntensity: 0.35,
      roughness: 0.16,
      metalness: 0.72,
    }),
  );
  const oldTownShopMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: oldTownShopAlbedoTex ?? undefined,
      emissive: new THREE.Color('#ffc470'),
      emissiveMap: oldTownShopEmissiveTex ?? undefined,
      emissiveIntensity: 0.22,
      roughness: 0.45,
      metalness: 0.18,
    }),
  );
  const silverMullionMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#b8c3ce', roughness: 0.3, metalness: 0.78 }),
  );
  const pierDeckMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: pierDeckTex ? '#ffffff' : '#634836',
      map: pierDeckTex ?? undefined,
      roughness: 0.84,
      metalness: 0.04,
    }),
  );
  const soilMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#46372b', roughness: 0.95, metalness: 0.01 }),
  );
  const cartDisplayMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#f5e8cc',
      emissive: new THREE.Color('#ffd082'),
      emissiveIntensity: 0.35,
      roughness: 0.18,
      metalness: 0.25,
    }),
  );
  const capizWindowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: capizAlbedoTex ?? undefined,
      emissive: new THREE.Color('#ffbe6b'),
      emissiveMap: capizEmissiveTex ?? undefined,
      emissiveIntensity: 0.25,
      roughness: 0.42,
      metalness: 0.08,
    }),
  );
  const cyanTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#5ad2df',
      emissive: new THREE.Color('#2fb4c7'),
      emissiveIntensity: 1.5,
      roughness: 0.24,
    }),
  );
  const beaconMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ef4444',
      emissive: new THREE.Color('#ef4444'),
      emissiveIntensity: 3.0,
    }),
  );
  const helipadSurfaceMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#343c48', roughness: 0.72, metalness: 0.08 }),
  );
  const helipadGoldMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: PALETTE.brightGold,
      emissive: new THREE.Color(PALETTE.gold),
      emissiveIntensity: 0.35,
      roughness: 0.45,
    }),
  );
  const helipadLightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#86efac',
      emissive: new THREE.Color('#22c55e'),
      emissiveIntensity: 1.8,
    }),
  );
  const whiteTintableMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.72, metalness: 0.06 }),
  );
  const glossyTintableMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.36, metalness: 0.12 }),
  );
  const foliageTintableMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.74, metalness: 0.02 }),
  );
  const hvacMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#9ea4aa', roughness: 0.62, metalness: 0.38 }),
  );
  const awningMaterials = awningTextures.map((tex, idx) =>
    trackMat(
      new THREE.MeshStandardMaterial({
        color: tex ? '#ffffff' : [PALETTE.coral, PALETTE.teal, PALETTE.gold, PALETTE.crimson][idx],
        map: tex ?? undefined,
        roughness: 0.62,
        metalness: 0.02,
      }),
    ),
  );
  const lampGlowConeMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#ffd285',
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
      color: '#ffe0a3',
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
      color: '#fff8e7',
      emissive: new THREE.Color('#ffe09e'),
      emissiveIntensity: 1.4,
      roughness: 0.2,
    }),
  );

  // Reusable unit primitive geometries for instancing
  const unitBoxGeo = trackGeo(new THREE.BoxGeometry(1, 1, 1));
  const unitCylGeo = trackGeo(new THREE.CylinderGeometry(0.5, 0.5, 1, 8));
  const wireSegGeo = trackGeo(new THREE.CylinderGeometry(1, 1, 1, 5, 1, true));
  // 3 crossed soft-gradient vertical mist planes (all 4 UV edges fade to 0 alpha -> zero hard cone edges!)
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

  // Helper to check promenade clearance from palms, pier entrance, and player spawn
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

  // =========================================================================
  // 1. GROUND LANDMASS SLAB (x >= shoreX) + RAPIER COLLIDER
  // =========================================================================
  const landW = 460;
  const landD = 620;
  const landCX = layout.shoreX + landW * 0.5;
  const landGeo = trackGeo(new THREE.BoxGeometry(landW, 4, landD));
  const landMesh = new THREE.Mesh(landGeo, materials.groundMaterial);
  landMesh.position.set(landCX, -2, 0);
  landMesh.receiveShadow = true;
  group.add(landMesh);

  const landBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(landCX, -2, 0));
  world.createCollider(RAPIER.ColliderDesc.cuboid(landW * 0.5, 2, landD * 0.5).setFriction(0.95), landBody);

  // =========================================================================
  // 2. MANILA BAY ANIMATED OCEAN PLANE
  // =========================================================================
  const oceanGeo = trackGeo(new THREE.PlaneGeometry(520, 920, 48, 48));
  oceanGeo.rotateX(-Math.PI * 0.5);
  const oceanMesh = new THREE.Mesh(oceanGeo, materials.oceanMaterial);
  oceanMesh.position.set(layout.shoreX - 245, -1.65, 0);
  oceanMesh.receiveShadow = true;
  group.add(oceanMesh);

  // =========================================================================
  // 3. ROXAS BAYWALK PROMENADE, HERITAGE SEAWALL, BENCHES & VENDOR CARTS
  // =========================================================================
  const PROM_Y = 0.345;
  const promW = layout.promenadeMaxX - layout.promenadeMinX;
  const promGeo = trackGeo(new THREE.BoxGeometry(promW, 0.35, 480));
  const promMesh = new THREE.Mesh(promGeo, materials.promenadeMaterial);
  promMesh.position.set(layout.promenadeMinX + promW * 0.5, 0.17, -5);
  promMesh.receiveShadow = true;
  group.add(promMesh);

  // Decorative coastal-teal & cream stone border runners along promenade edges
  const promEdgeTealMat = trackMat(
    new THREE.MeshStandardMaterial({ color: PALETTE.teal, roughness: 0.72, metalness: 0.05 }),
  );
  const eastCurbTrim = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.9, 0.37, 480)), creamStoneMat);
  eastCurbTrim.position.set(layout.promenadeMaxX - 0.45, 0.18, -5);
  eastCurbTrim.receiveShadow = true;
  group.add(eastCurbTrim);

  const inlayStrip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.5, 0.03, 476)), promEdgeTealMat);
  inlayStrip.position.set(layout.promenadeMinX + 4.0, PROM_Y + 0.005, -5);
  inlayStrip.receiveShadow = true;
  group.add(inlayStrip);

  // Heritage Stone Seawall split cleanly around Sunset Pier entrance (north & south)
  const wallNorthLen = Math.abs(-245 - layout.pier.minZ);
  const wallNorthCenterZ = layout.pier.minZ - wallNorthLen * 0.5;
  const wallSouthLen = Math.abs(235 - layout.pier.maxZ);
  const wallSouthCenterZ = layout.pier.maxZ + wallSouthLen * 0.5;
  const seawallX = layout.shoreX + 0.7;

  for (const seg of [
    { len: wallNorthLen, cz: wallNorthCenterZ },
    { len: wallSouthLen, cz: wallSouthCenterZ },
  ]) {
    const wall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.4, 1.35, seg.len)), materials.seawallMaterial);
    wall.position.set(seawallX, 0.68, seg.cz);
    wall.castShadow = true;
    wall.receiveShadow = true;
    group.add(wall);

    // Molded wider warm sandstone coping cap crowning the seawall + dark iron top rail accent
    const coping = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.88, 0.24, seg.len + 0.3)), warmLimestoneMat);
    coping.position.set(seawallX, 1.44, seg.cz);
    coping.castShadow = true;
    coping.receiveShadow = true;
    group.add(coping);

    const seawallRail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.14, 0.14, seg.len)), darkIronMat);
    seawallRail.position.set(seawallX - 0.55, 1.66, seg.cz);
    group.add(seawallRail);

    // Lower stone plinth apron facing the promenade
    const apron = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.62, 0.3, seg.len)), adobeStoneMat);
    apron.position.set(seawallX + 0.85, PROM_Y + 0.14, seg.cz);
    apron.receiveShadow = true;
    group.add(apron);
  }

  // Seawall static Rapier safety barriers (preserved identically with pier gap!)
  const wallNorthBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(seawallX, 0.9, wallNorthCenterZ),
  );
  world.createCollider(RAPIER.ColliderDesc.cuboid(0.8, 1.4, wallNorthLen * 0.5), wallNorthBody);

  const wallSouthBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(seawallX, 0.9, wallSouthCenterZ),
  );
  world.createCollider(RAPIER.ColliderDesc.cuboid(0.8, 1.4, wallSouthLen * 0.5), wallSouthBody);

  // Decorative seawall balustrade pillars & finials (instanced!)
  const seawallPillarGeo = trackGeo(
    mergeSimpleGeometries([
      new THREE.BoxGeometry(1.75, 0.3, 1.35).translate(0, 0.15, 0),
      new THREE.BoxGeometry(1.48, 1.25, 1.05).translate(0, 0.92, 0),
      new THREE.BoxGeometry(1.72, 0.22, 1.28).translate(0, 1.62, 0),
      new THREE.SphereGeometry(0.28, 8, 6).translate(0, 1.92, 0),
    ]),
  );
  const seawallPillarBucket = new InstanceBucket();
  for (let z = -238; z <= 228; z += 12) {
    if (z > layout.pier.minZ - 2.2 && z < layout.pier.maxZ + 2.2) continue;
    seawallPillarBucket.pushTRS(seawallX, 0.0, z);
  }
  const seawallPillarsMesh = seawallPillarBucket.build(seawallPillarGeo, creamStoneMat, {
    castShadow: true,
    receiveShadow: true,
  });
  if (seawallPillarsMesh) group.add(seawallPillarsMesh);

  // Twin grand heritage entrance piers flanking Sunset Pier opening
  for (const pz of [layout.pier.minZ - 0.8, layout.pier.maxZ + 0.8]) {
    const entryPier = new THREE.Mesh(
      trackGeo(
        mergeSimpleGeometries([
          new THREE.BoxGeometry(2.3, 0.5, 2.3).translate(0, 0.25, 0),
          new THREE.BoxGeometry(1.85, 2.4, 1.85).translate(0, 1.7, 0),
          new THREE.BoxGeometry(2.25, 0.34, 2.25).translate(0, 3.05, 0),
        ]),
      ),
      creamStoneMat,
    );
    entryPier.position.set(seawallX, 0.1, pz);
    entryPier.castShadow = true;
    entryPier.receiveShadow = true;
    group.add(entryPier);

    const globe = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.42, 10, 8)), materials.lampBulbMaterial);
    globe.position.set(seawallX, 3.72, pz);
    group.add(globe);
    glowConeBucket.pushTRS(seawallX, 2.05, pz, 0, 0, 0, 0.85, 0.68, 0.85);
    lampHaloBucket.pushTRS(seawallX, 3.72, pz, 0, 0, 0, 1.15, 1.15, 1.15);
  }

  // Vintage Heritage Seawall Lamps (instanced cast-iron posts + dual scroll lanterns + night glow cones)
  const vintageLampPostGeo = trackGeo(
    mergeSimpleGeometries([
      new THREE.CylinderGeometry(0.28, 0.38, 0.55, 8).translate(0, 0.275, 0),
      new THREE.CylinderGeometry(0.1, 0.17, 4.5, 8).translate(0, 2.8, 0),
      new THREE.BoxGeometry(0.14, 0.14, 1.35).translate(0, 4.88, 0),
      new THREE.CylinderGeometry(0.22, 0.12, 0.2, 6).translate(0, 5.18, -0.58),
      new THREE.CylinderGeometry(0.22, 0.12, 0.2, 6).translate(0, 5.18, 0.58),
    ]),
  );
  const vintageLampBulbGeo = trackGeo(
    mergeSimpleGeometries([
      new THREE.CylinderGeometry(0.18, 0.13, 0.38, 6).translate(0, 4.92, -0.58),
      new THREE.CylinderGeometry(0.18, 0.13, 0.38, 6).translate(0, 4.92, 0.58),
    ]),
  );
  const vintageLampPostBucket = new InstanceBucket();
  const vintageLampBulbBucket = new InstanceBucket();

  for (let z = -224; z <= 216; z += 24) {
    if (z > layout.pier.minZ - 4 && z < layout.pier.maxZ + 4) continue;
    const lx = layout.shoreX + 2.35;
    vintageLampPostBucket.pushTRS(lx, PROM_Y, z);
    vintageLampBulbBucket.pushTRS(lx, PROM_Y, z);
    glowConeBucket.pushTRS(lx, PROM_Y + 2.75, z, 0, 0, 0, 1.0, 0.85, 1.0);
    lampHaloBucket.pushTRS(lx, PROM_Y + 4.92, z - 0.58, 0, 0, 0, 0.85, 0.85, 0.85);
    lampHaloBucket.pushTRS(lx, PROM_Y + 4.92, z + 0.58, 0, 0, 0, 0.85, 0.85, 0.85);
  }
  const vintagePostsMesh = vintageLampPostBucket.build(vintageLampPostGeo, darkIronMat, {
    castShadow: true,
    receiveShadow: true,
  });
  if (vintagePostsMesh) group.add(vintagePostsMesh);
  const vintageBulbsMesh = vintageLampBulbBucket.build(vintageLampBulbGeo, materials.lampBulbMaterial);
  if (vintageBulbsMesh) group.add(vintageBulbsMesh);

  // Baywalk Benches (warm teak slats + charcoal wrought-iron legs/armrests, instanced!)
  const benchWoodGeo = trackGeo(
    mergeSimpleGeometries([
      // Seat slats
      new THREE.BoxGeometry(0.22, 0.06, 2.35).translate(-0.14, 0.48, 0),
      new THREE.BoxGeometry(0.22, 0.06, 2.35).translate(0.12, 0.48, 0),
      // Angled backrest slats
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
      // Armrests & backrest supports
      new THREE.BoxGeometry(0.52, 0.06, 0.08).translate(0.02, 0.66, -1.02),
      new THREE.BoxGeometry(0.52, 0.06, 0.08).translate(0.02, 0.66, 1.02),
      new THREE.BoxGeometry(0.07, 0.64, 0.07).rotateZ(-0.18).translate(0.28, 0.74, -1.02),
      new THREE.BoxGeometry(0.07, 0.64, 0.07).rotateZ(-0.18).translate(0.28, 0.74, 1.02),
    ]),
  );
  const benchWoodBucket = new InstanceBucket();
  const benchIronBucket = new InstanceBucket();

  // Municipal Trash Bins (teal/cream cylindrical drums with dark domed hoods)
  const binBodyGeo = trackGeo(new THREE.CylinderGeometry(0.26, 0.24, 0.76, 10));
  const binLidGeo = trackGeo(
    mergeSimpleGeometries([
      new THREE.CylinderGeometry(0.28, 0.29, 0.14, 10).translate(0, 0.82, 0),
      new THREE.SphereGeometry(0.26, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.5).translate(0, 0.88, 0),
    ]),
  );
  const binBodyBucket = new InstanceBucket();
  const binLidBucket = new InstanceBucket();

  for (let z = -212; z <= 202; z += 18) {
    // Sea-facing bench near seawall walk
    const bx = -164.2;
    if (isPromenadeSpotClear(bx, z, 3.0)) {
      benchWoodBucket.pushTRS(bx, PROM_Y, z);
      benchIronBucket.pushTRS(bx, PROM_Y, z);
      if (Math.abs(Math.floor(z / 18)) % 2 === 0) {
        binBodyBucket.pushTRS(bx + 0.15, PROM_Y + 0.38, z + 1.85, 0, 0, 0, 1, 1, 1, PALETTE.teal);
        binLidBucket.pushTRS(bx + 0.15, PROM_Y, z + 1.85);
      }
    }
    // Second staggered bench closer to inner walkway
    const bx2 = -152.0;
    const z2 = z + 9;
    if (isPromenadeSpotClear(bx2, z2, 3.4) && Math.abs(Math.floor(z / 18)) % 2 === 1) {
      benchWoodBucket.pushTRS(bx2, PROM_Y, z2);
      benchIronBucket.pushTRS(bx2, PROM_Y, z2);
    }
  }

  const benchWoodMesh = benchWoodBucket.build(benchWoodGeo, woodTeakMat, {
    castShadow: true,
    receiveShadow: true,
  });
  const benchIronMesh = benchIronBucket.build(benchIronGeo, darkIronMat, { castShadow: true });
  if (benchWoodMesh) group.add(benchWoodMesh);
  if (benchIronMesh) group.add(benchIronMesh);

  const binBodyMesh = binBodyBucket.build(binBodyGeo, whiteTintableMat, { castShadow: true });
  const binLidMesh = binLidBucket.build(binLidGeo, darkIronMat, { castShadow: true });
  if (binBodyMesh) group.add(binBodyMesh);
  if (binLidMesh) group.add(binLidMesh);

  // Colorful Philippine Street Food (Fishball, Kwek-Kwek, Buko) Vendor Carts with Striped Umbrellas
  const cartBodyBucket = new InstanceBucket();
  const cartMetalBucket = new InstanceBucket();
  const cartGlassBucket = new InstanceBucket();
  const cartUmbrellaBuckets = awningMaterials.map(() => new InstanceBucket());
  const cartGoodsBucket = new InstanceBucket();

  const cartFrameGeo = trackGeo(
    mergeSimpleGeometries([
      // Wheel hubs & rims on both sides
      new THREE.TorusGeometry(0.36, 0.045, 6, 14).rotateY(Math.PI * 0.5).translate(0, 0.38, -0.78),
      new THREE.TorusGeometry(0.36, 0.045, 6, 14).rotateY(Math.PI * 0.5).translate(0, 0.38, 0.78),
      // Support leg & axle
      new THREE.CylinderGeometry(0.035, 0.035, 1.62, 6).rotateX(Math.PI * 0.5).translate(0, 0.38, 0),
      new THREE.BoxGeometry(0.08, 0.55, 0.08).translate(-0.78, 0.28, -0.42),
      new THREE.BoxGeometry(0.08, 0.55, 0.08).translate(-0.78, 0.28, 0.42),
      // Push handlebar
      new THREE.BoxGeometry(0.45, 0.05, 0.05).translate(1.08, 1.05, -0.45),
      new THREE.BoxGeometry(0.45, 0.05, 0.05).translate(1.08, 1.05, 0.45),
      new THREE.BoxGeometry(0.05, 0.05, 0.96).translate(1.3, 1.05, 0),
      // Central umbrella pole
      new THREE.CylinderGeometry(0.045, 0.045, 2.75, 6).translate(0, 1.65, 0),
    ]),
  );
  const umbrellaCanopyGeo = trackGeo(new THREE.ConeGeometry(1.85, 0.62, 8));

  const vendorZList = [-176, -134, -92, -52, -26, 36, 76, 120, 164];
  const vendorColors = [PALETTE.teal, PALETTE.coral, PALETTE.gold, PALETTE.cream];

  for (let vi = 0; vi < vendorZList.length; vi++) {
    const vz = vendorZList[vi];
    const vx = -156.5 + (vi % 2 === 0 ? -1.4 : 1.4);
    if (!isPromenadeSpotClear(vx, vz, 2.8)) continue;
    const rotY = vi % 2 === 0 ? Math.PI * 0.5 : -Math.PI * 0.5 + 0.12;
    const bodyColor = vendorColors[vi % vendorColors.length];
    const umbrellaIdx = vi % awningMaterials.length;

    // Cart painted cabinet + side cooler
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rotY, 0));
    const basePos = new THREE.Vector3(vx, PROM_Y, vz);
    const localToWorld = (lx: number, ly: number, lz: number, sx: number, sy: number, sz: number) => {
      const p = new THREE.Vector3(lx, ly, lz).applyQuaternion(q).add(basePos);
      return new THREE.Matrix4().compose(p, q, new THREE.Vector3(sx, sy, sz));
    };

    cartBodyBucket.push(localToWorld(0, 0.78, 0, 1.95, 0.84, 1.18), bodyColor);
    // Side ice-cold buko/drinks cooler
    cartBodyBucket.push(
      localToWorld(-0.55, 0.42, 0.95, 0.68, 0.56, 0.52),
      vi % 2 === 0 ? PALETTE.coral : PALETTE.teal,
    );
    // Countertop rim
    cartBodyBucket.push(localToWorld(0, 1.24, 0, 2.08, 0.08, 1.28), PALETTE.cream);
    // Warm illuminated glass display showcase (fishball / kwek-kwek / taho)
    cartGlassBucket.push(localToWorld(-0.35, 1.54, 0, 0.92, 0.52, 0.88));
    // Skewered golden snacks / green buko coconuts piled on counter
    cartGoodsBucket.push(
      localToWorld(0.45, 1.44, -0.18, 0.34, 0.32, 0.34),
      vi % 2 === 0 ? '#5c9c56' : '#f09441',
    );
    cartGoodsBucket.push(
      localToWorld(0.55, 1.42, 0.22, 0.3, 0.28, 0.3),
      vi % 2 === 0 ? '#4d8a47' : '#f3c155',
    );
    // Wheels, frame, handle, umbrella pole
    cartMetalBucket.push(localToWorld(0, 0, 0, 1, 1, 1));
    // Striped umbrella canopy
    cartUmbrellaBuckets[umbrellaIdx].push(localToWorld(0, 3.02, 0, 1, 1, 1));
    // Warm hanging vendor bulb under the umbrella
    const bulbPos = new THREE.Vector3(0.32, 2.58, 0).applyQuaternion(q).add(basePos);
    festoonBulbBucket.pushTRS(bulbPos.x, bulbPos.y, bulbPos.z, 0, 0, 0, 0.85, 0.85, 0.85);
  }

  const cartBodyMesh = cartBodyBucket.build(unitBoxGeo, whiteTintableMat, {
    castShadow: true,
    receiveShadow: true,
  });
  const cartMetalMesh = cartMetalBucket.build(cartFrameGeo, charcoalSteelMat, { castShadow: true });
  const cartGlassMesh = cartGlassBucket.build(unitBoxGeo, cartDisplayMat);
  const cartGoodsMesh = cartGoodsBucket.build(sphereMedGeo, whiteTintableMat);
  if (cartBodyMesh) group.add(cartBodyMesh);
  if (cartMetalMesh) group.add(cartMetalMesh);
  if (cartGlassMesh) group.add(cartGlassMesh);
  if (cartGoodsMesh) group.add(cartGoodsMesh);
  for (let i = 0; i < cartUmbrellaBuckets.length; i++) {
    const m = cartUmbrellaBuckets[i].build(umbrellaCanopyGeo, awningMaterials[i], {
      castShadow: true,
      receiveShadow: true,
    });
    if (m) group.add(m);
  }

  // =========================================================================
  // 4. SUNSET PIER & DETAILED MAYNILA EYE FERRIS WHEEL
  // =========================================================================
  const PIER_Y = 0.4;
  const pierW = layout.pier.maxX - layout.pier.minX;
  const pierD = layout.pier.maxZ - layout.pier.minZ;
  const pierCX = (layout.pier.minX + layout.pier.maxX) * 0.5;
  const pierCZ = (layout.pier.minZ + layout.pier.maxZ) * 0.5;

  const pierMesh = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(pierW, 0.8, pierD)),
    pierDeckMat,
  );
  pierMesh.position.set(pierCX, 0.0, pierCZ);
  pierMesh.receiveShadow = true;
  group.add(pierMesh);

  // Subtle decorative pier timber edge deck trim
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

  // Pier structural under-deck pilings into Manila Bay + upgraded railings, bollards & pier lanterns
  const pierPilingBucket = new InstanceBucket();
  const pierPostBucket = new InstanceBucket();
  const pierLanternBulbBucket = new InstanceBucket();
  const pierBollardBucket = new InstanceBucket();

  for (let px = layout.pier.minX + 2; px <= layout.pier.maxX - 4; px += 8) {
    for (const pz of [layout.pier.minZ + 1.4, pierCZ, layout.pier.maxZ - 1.4]) {
      pierPilingBucket.pushTRS(px, -2.1, pz, 0, 0, 0, 0.72, 3.8, 0.72);
    }
  }
  const pilingsMesh = pierPilingBucket.build(unitCylGeo, weatheredTimberMat);
  if (pilingsMesh) group.add(pilingsMesh);

  // Twin horizontal top/mid timber railings along N/S/W edges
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
        // Tall pier lantern post + glowing lantern + dusk/night glow mist & halo
        pierPostBucket.pushTRS(px, PIER_Y + 1.75, rz, 0, 0, 0, 0.14, 1.65, 0.14);
        pierLanternBulbBucket.pushTRS(px, PIER_Y + 2.75, rz, 0, 0, 0, 0.52, 0.62, 0.52);
        glowConeBucket.pushTRS(px, PIER_Y + 1.55, rz, 0, 0, 0, 0.72, 0.58, 0.72);
        lampHaloBucket.pushTRS(px, PIER_Y + 2.75, rz, 0, 0, 0, 0.9, 0.9, 0.9);
      } else if (Math.round((px - layout.pier.minX) / 4.5) % 3 === 1) {
        // Cast-iron maritime mooring bollard slightly inside rail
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

  const pierPostsMesh = pierPostBucket.build(unitBoxGeo, weatheredTimberMat, { castShadow: true });
  const pierLanternsMesh = pierLanternBulbBucket.build(sphereMedGeo, materials.lampBulbMaterial);
  const pierBollardsMesh = pierBollardBucket.build(unitCylGeo, darkIronMat, { castShadow: true });
  if (pierPostsMesh) group.add(pierPostsMesh);
  if (pierLanternsMesh) group.add(pierLanternsMesh);
  if (pierBollardsMesh) group.add(pierBollardsMesh);

  // Detailed Maynila Eye Ferris Wheel (twin truss rims, sunburst hub, 16 upright-stabilized gondolas, rim LEDs)
  const wheelHubY = 24.5;
  const wheelOuterR = 19.2;
  const wheelGroup = new THREE.Group();
  wheelGroup.position.set(layout.pier.wheelX, wheelHubY, layout.pier.wheelZ);

  const wheelFrameMat = trackMat(
    new THREE.MeshStandardMaterial({ color: PALETTE.cream, metalness: 0.45, roughness: 0.32 }),
  );
  const wheelRimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: PALETTE.coral,
      emissive: new THREE.Color('#ff6b57'),
      emissiveIntensity: 1.2,
      roughness: 0.25,
    }),
  );
  const wheelGoldHubMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: PALETTE.brightGold,
      emissive: new THREE.Color(PALETTE.gold),
      emissiveIntensity: 1.0,
      metalness: 0.5,
      roughness: 0.25,
    }),
  );
  const gondolaWindowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#a8dce7',
      emissive: new THREE.Color('#ffd38c'),
      emissiveIntensity: 0.4,
      roughness: 0.16,
      metalness: 0.55,
    }),
  );

  // Heavy A-frame legs with concrete pier footings & cross-braces
  const legGeo = trackGeo(new THREE.CylinderGeometry(0.52, 0.88, 27.5, 10));
  const footingGeo = trackGeo(new THREE.BoxGeometry(2.6, 1.1, 2.6));
  for (const sx of [-3.2, 3.2]) {
    for (const dir of [-1, 1]) {
      const leg = new THREE.Mesh(legGeo, wheelFrameMat);
      leg.position.set(layout.pier.wheelX + sx, 12.2, layout.pier.wheelZ + dir * 4.7);
      leg.rotation.x = -dir * 0.34;
      leg.castShadow = true;
      group.add(leg);

      const foot = new THREE.Mesh(footingGeo, creamStoneMat);
      foot.position.set(layout.pier.wheelX + sx, PIER_Y + 0.45, layout.pier.wheelZ + dir * 9.2);
      group.add(foot);
    }
    // Horizontal cross-strut on each A-frame
    const brace = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.24, 0.24, 11.4, 8)), wheelFrameMat);
    brace.rotation.x = Math.PI * 0.5;
    brace.position.set(layout.pier.wheelX + sx, 9.2, layout.pier.wheelZ);
    group.add(brace);
  }
  // Central horizontal axle connecting the A-frames
  const mainAxle = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.85, 0.85, 7.6, 12)), charcoalSteelMat);
  mainAxle.rotation.z = Math.PI * 0.5;
  mainAxle.position.set(layout.pier.wheelX, wheelHubY, layout.pier.wheelZ);
  group.add(mainAxle);

  const wheelRotor = new THREE.Group();
  // Twin parallel outer truss rims + inner structural ring for rich 3D depth
  for (const ox of [-1.45, 1.45]) {
    const outerRim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(wheelOuterR, 0.44, 10, 36)), wheelRimMat);
    outerRim.rotation.y = Math.PI * 0.5;
    outerRim.position.x = ox;
    wheelRotor.add(outerRim);

    const innerRim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(13.2, 0.24, 8, 28)), wheelFrameMat);
    innerRim.rotation.y = Math.PI * 0.5;
    innerRim.position.x = ox;
    wheelRotor.add(innerRim);
  }

  // Sunburst hub medallions on both faces
  const hubDrum = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.8, 2.8, 3.6, 16)), wheelGoldHubMat);
  hubDrum.rotation.z = Math.PI * 0.5;
  wheelRotor.add(hubDrum);

  // Instanced spokes + rim cross-ties + glowing LED rim lights inside wheelRotor
  const spokeBucket = new InstanceBucket();
  const rimLedBucket = new InstanceBucket();
  const spokeCount = 16;
  const wheelSpokeGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.11, wheelOuterR * 2, 6));
  const rimLedColors = [PALETTE.brightGold, PALETTE.coral, PALETTE.teal, PALETTE.cream];

  for (let i = 0; i < spokeCount; i++) {
    const a = (i / spokeCount) * Math.PI * 2;
    if (i < spokeCount / 2) {
      for (const ox of [-1.45, 1.45]) {
        spokeBucket.pushTRS(ox, 0, 0, a, 0, 0);
      }
    }
    // Cross-tie bar between twin outer rims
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
    const ly = Math.sin(a) * (wheelOuterR + 0.42);
    const lz = Math.cos(a) * (wheelOuterR + 0.42);
    const c = rimLedColors[i % rimLedColors.length];
    rimLedBucket.pushTRS(-1.45, ly, lz, 0, 0, 0, 0.42, 0.42, 0.42, c);
    rimLedBucket.pushTRS(1.45, ly, lz, 0, 0, 0, 0.42, 0.42, 0.42, c);
  }
  const spokesMesh = spokeBucket.build(wheelSpokeGeo, wheelFrameMat);
  const wheelLedMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      emissive: new THREE.Color('#ffd38c'),
      emissiveIntensity: 1.5,
      roughness: 0.2,
    }),
  );
  const rimLedsMesh = rimLedBucket.build(sphereMedGeo, wheelLedMat);
  if (spokesMesh) wheelRotor.add(spokesMesh);
  if (rimLedsMesh) wheelRotor.add(rimLedsMesh);

  // 16 upright-stabilized gondolas suspended from the twin rims
  const gondolaPalette = [PALETTE.gold, PALETTE.teal, PALETTE.coral, PALETTE.cream];
  const gondolaBodyMats = gondolaPalette.map((hex) =>
    trackMat(new THREE.MeshStandardMaterial({ color: hex, roughness: 0.32, metalness: 0.18 })),
  );
  const gondolaCabinGeo = trackGeo(
    mergeSimpleGeometries([
      new THREE.BoxGeometry(2.1, 1.05, 1.95).translate(0, -1.65, 0),
      new THREE.BoxGeometry(2.26, 0.24, 2.15).translate(0, -0.35, 0),
      new THREE.CylinderGeometry(0.08, 0.08, 0.45, 6).translate(0, -0.12, 0),
    ]),
  );
  const gondolaGlassGeo = trackGeo(new THREE.BoxGeometry(2.14, 0.72, 1.98).translate(0, -0.82, 0));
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
  // 5. ROAD NETWORK, INSTANCED LANE DASHES, STOP BARS & ZEBRA CROSSWALKS
  // =========================================================================
  const stripeMat = trackMat(new THREE.MeshStandardMaterial({ color: PALETTE.cream, roughness: 0.55 }));
  const yellowLineMat = trackMat(new THREE.MeshStandardMaterial({ color: '#e6b84c', roughness: 0.5 }));
  const curbMat = trackMat(new THREE.MeshStandardMaterial({ color: PALETTE.limestone, roughness: 0.78 }));

  const whiteStripeBucket = new InstanceBucket();
  const yellowStripeBucket = new InstanceBucket();
  const curbBucket = new InstanceBucket();

  for (const r of layout.roads) {
    const w = r.axis === 'x' ? r.length : r.width;
    const d = r.axis === 'x' ? r.width : r.length;
    const roadMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, 0.08, d)), materials.roadMaterial);
    roadMesh.position.set(r.x, r.axis === 'z' ? 0.04 : 0.05, r.z);
    roadMesh.receiveShadow = true;
    group.add(roadMesh);

    // Instanced light-stone road curbs
    for (const side of [-1, 1]) {
      const cx = r.axis === 'z' ? r.x + side * (r.width * 0.5 + 0.3) : r.x;
      const cz = r.axis === 'x' ? r.z + side * (r.width * 0.5 + 0.3) : r.z;
      const sx = r.axis === 'z' ? 0.65 : r.length;
      const sz = r.axis === 'z' ? r.length : 0.65;
      curbBucket.pushTRS(cx, 0.08, cz, 0, 0, 0, sx, 0.16, sz);
    }

    // Instanced center lane dashes
    const dashCount = Math.floor(r.length / 18);
    const targetBucket = r.isBaywalk ? yellowStripeBucket : whiteStripeBucket;
    for (let k = 0; k < dashCount; k++) {
      const offset = -r.length * 0.5 + 10 + k * 18;
      const dx = r.axis === 'x' ? r.x + offset : r.x;
      const dz = r.axis === 'z' ? r.z + offset : r.z;
      const sx = r.axis === 'z' ? 0.32 : 7.5;
      const sz = r.axis === 'z' ? 7.5 : 0.32;
      targetBucket.pushTRS(dx, 0.102, dz, 0, 0, 0, sx, 0.02, sz);
    }
  }

  // Instanced crisp white zebra crosswalks & stop bars at every city intersection
  for (const ax of layout.nsAvenues) {
    for (const ez of layout.ewStreets) {
      for (const s of [-1, 1]) {
        for (let b = -2; b <= 2; b++) {
          whiteStripeBucket.pushTRS(ax + b * 2.4, 0.106, ez + s * 10.5, 0, 0, 0, 0.95, 0.025, 3.2);
          whiteStripeBucket.pushTRS(ax + s * 11.2, 0.106, ez + b * 2.4, 0, 0, 0, 3.2, 0.025, 0.95);
        }
      }
    }
  }

  const curbsMesh = curbBucket.build(unitBoxGeo, curbMat, { receiveShadow: true });
  const whiteStripesMesh = whiteStripeBucket.build(unitBoxGeo, stripeMat);
  const yellowStripesMesh = yellowStripeBucket.build(unitBoxGeo, yellowLineMat);
  if (curbsMesh) group.add(curbsMesh);
  if (whiteStripesMesh) group.add(whiteStripesMesh);
  if (yellowStripesMesh) group.add(yellowStripesMesh);

  // =========================================================================
  // 6. OLD TOWN COBBLESTONE PLAZA & UPGRADED HERITAGE FOUNTAIN
  // =========================================================================
  const PLAZA_Y = 0.14;
  const plazaGeo = trackGeo(new THREE.BoxGeometry(84, 0.14, 84));
  // Boost cobblestone UV tiling 2.6x for crisp, realistic Intramuros stone pavers
  const plazaUv = plazaGeo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < plazaUv.count; i++) {
    plazaUv.setXY(i, plazaUv.getX(i) * 2.6, plazaUv.getY(i) * 2.6);
  }
  plazaUv.needsUpdate = true;
  const plazaMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#d8c9b4',
      map: textures.cobblestone ?? undefined,
      roughness: 0.86,
    }),
  );
  const plazaMesh = new THREE.Mesh(plazaGeo, plazaMat);
  plazaMesh.position.set(20, 0.07, 40);
  plazaMesh.receiveShadow = true;
  group.add(plazaMesh);

  // Decorative cream stone circular plaza apron around the heritage fountain
  const plazaApron = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(12.2, 12.5, 0.08, 24)), warmLimestoneMat);
  plazaApron.position.set(20, PLAZA_Y + 0.02, 40);
  plazaApron.receiveShadow = true;
  group.add(plazaApron);

  // Tiered baroque heritage fountain (Rapier collider preserved identically!)
  const fountainOuter = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(7.6, 8.2, 1.25, 20)),
    materials.seawallMaterial,
  );
  fountainOuter.position.set(20, 0.68, 40);
  fountainOuter.castShadow = true;
  fountainOuter.receiveShadow = true;
  group.add(fountainOuter);

  const fountainRim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(7.45, 0.34, 8, 24)), creamStoneMat);
  fountainRim.rotation.x = Math.PI * 0.5;
  fountainRim.position.set(20, 1.32, 40);
  fountainRim.castShadow = true;
  group.add(fountainRim);

  const fountainWaterMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#34989d',
      emissive: new THREE.Color('#19646d'),
      emissiveIntensity: 0.25,
      roughness: 0.12,
      metalness: 0.52,
    }),
  );
  const fountainWater = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(6.85, 6.85, 0.22, 20)), fountainWaterMat);
  fountainWater.position.set(20, 1.22, 40);
  group.add(fountainWater);

  // Tiered pedestal & bowls
  const fountainTierGeo = trackGeo(
    mergeSimpleGeometries([
      new THREE.CylinderGeometry(1.1, 1.85, 2.4, 12).translate(0, 1.2, 0),
      new THREE.CylinderGeometry(3.2, 1.1, 0.72, 16).translate(0, 2.55, 0),
      new THREE.CylinderGeometry(0.65, 1.0, 2.0, 12).translate(0, 3.8, 0),
      new THREE.CylinderGeometry(1.85, 0.65, 0.55, 14).translate(0, 4.9, 0),
      new THREE.CylinderGeometry(0.28, 0.52, 1.1, 10).translate(0, 5.65, 0),
      new THREE.SphereGeometry(0.38, 10, 8).translate(0, 6.32, 0),
    ]),
  );
  const fountainTierMesh = new THREE.Mesh(fountainTierGeo, creamStoneMat);
  fountainTierMesh.position.set(20, 0.5, 40);
  fountainTierMesh.castShadow = true;
  fountainTierMesh.receiveShadow = true;
  group.add(fountainTierMesh);

  // Translucent shimmering water cascade cone
  const waterCascadeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#b8f0f2',
      emissive: new THREE.Color('#5ccad0'),
      emissiveIntensity: 0.22,
      transparent: true,
      opacity: 0.32,
      roughness: 0.1,
      side: THREE.DoubleSide,
    }),
  );
  const waterCascade = new THREE.Mesh(
    trackGeo(new THREE.ConeGeometry(2.9, 3.9, 14, 1, true)),
    waterCascadeMat,
  );
  waterCascade.position.set(20, 3.45, 40);
  group.add(waterCascade);

  // Rapier Fountain Collider (preserved identically!)
  const fBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(20, 1.2, 40));
  world.createCollider(RAPIER.ColliderDesc.cylinder(1.5, 7.8), fBody);

  // =========================================================================
  // 7. DISTRICT BUILDINGS (BGC/MAKATI CBD + INTRAMUROS/POBLACION OLD TOWN)
  // =========================================================================

  // Shared instanced architectural detail buckets for CBD & Old Town
  const cbdMullionBucket = new InstanceBucket();
  const cbdPodiumColumnBucket = new InstanceBucket();
  const cbdLobbyGlowBucket = new InstanceBucket();
  const cbdLobbyMullionBucket = new InstanceBucket();
  const cbdPlanterBoxBucket = new InstanceBucket();
  const cbdTreeTrunkBucket = new InstanceBucket();
  const cbdTreeCanopyBucket = new InstanceBucket();
  const cbdHvacBucket = new InstanceBucket();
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

  const heritageWallPalette = [
    PALETTE.cream,
    '#EBCEB2',
    '#E7A58C',
    '#7CB5B2',
    '#E5C88B',
    '#DFC7A9',
  ];
  const heritageWallMaterials = heritageWallPalette.map((hex) =>
    trackMat(
      new THREE.MeshStandardMaterial({
        color: hex,
        map: textures.oldTownWall ?? undefined,
        roughness: 0.8,
        metalness: 0.03,
      }),
    ),
  );
  const shutterColors = [PALETTE.teal, PALETTE.olive, PALETTE.mahogany, PALETTE.deepTeal];

  // Reusable wrought-iron balcony railing module (width 1m, height 0.92m, scaled along X)
  const balconyRailGeo = trackGeo(
    mergeSimpleGeometries([
      new THREE.BoxGeometry(1, 0.08, 0.08).translate(0, 0.88, 0),
      new THREE.BoxGeometry(1, 0.06, 0.06).translate(0, 0.14, 0),
      new THREE.BoxGeometry(0.05, 0.86, 0.05).translate(-0.46, 0.45, 0),
      new THREE.BoxGeometry(0.05, 0.86, 0.05).translate(-0.23, 0.45, 0),
      new THREE.BoxGeometry(0.05, 0.86, 0.05).translate(0, 0.45, 0),
      new THREE.BoxGeometry(0.05, 0.86, 0.05).translate(0.23, 0.45, 0),
      new THREE.BoxGeometry(0.05, 0.86, 0.05).translate(0.46, 0.45, 0),
    ]),
  );

  // Reusable rooftop HVAC unit geometry
  const hvacUnitGeo = trackGeo(
    mergeSimpleGeometries([
      new THREE.BoxGeometry(3.2, 1.5, 2.2).translate(0, 0.75, 0),
      new THREE.CylinderGeometry(0.65, 0.65, 0.25, 10).translate(-0.7, 1.62, 0),
      new THREE.CylinderGeometry(0.65, 0.65, 0.25, 10).translate(0.7, 1.62, 0),
    ]),
  );

  // Sculpted layered multi-tuft stylized foliage canopy (replaces simple spheres!)
  const ornamentalCanopyGeo = trackGeo(
    mergeSimpleGeometries([
      // Lower wide lush bough ring
      new THREE.IcosahedronGeometry(0.68, 0).scale(1.15, 0.82, 1.15).translate(0.56, -0.05, 0.34),
      new THREE.IcosahedronGeometry(0.66, 0).scale(1.12, 0.84, 1.12).translate(-0.58, -0.06, 0.28),
      new THREE.IcosahedronGeometry(0.68, 0).scale(1.15, 0.8, 1.1).translate(0.08, -0.08, -0.62),
      new THREE.IcosahedronGeometry(0.62, 0).scale(1.1, 0.82, 1.1).translate(-0.36, -0.02, -0.46),
      new THREE.IcosahedronGeometry(0.6, 0).scale(1.08, 0.82, 1.08).translate(0.42, 0.0, -0.34),
      // Mid layered foliage tufts
      new THREE.IcosahedronGeometry(0.72, 0).scale(1.05, 0.9, 1.05).translate(0.0, 0.34, 0.16),
      new THREE.IcosahedronGeometry(0.58, 0).scale(1.02, 0.88, 1.02).translate(-0.44, 0.42, -0.14),
      new THREE.IcosahedronGeometry(0.56, 0).scale(1.05, 0.88, 1.05).translate(0.46, 0.38, 0.08),
      new THREE.IcosahedronGeometry(0.54, 0).scale(1.0, 0.86, 1.0).translate(0.02, 0.44, -0.36),
      // Sunlit crown peak tufts
      new THREE.IcosahedronGeometry(0.52, 0).scale(1.02, 0.92, 1.02).translate(0.04, 0.78, 0.02),
      new THREE.IcosahedronGeometry(0.4, 0).translate(-0.26, 0.72, 0.18),
      new THREE.IcosahedronGeometry(0.38, 0).translate(0.28, 0.7, -0.14),
    ]),
  );

  // Helper to place sloped shop awnings using exact Y-then-X quaternion (prevents diagonal pitch on -X faces!)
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
    // Subtle dark wrought-iron support brackets anchoring both ends of the awning to the wall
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

  for (let bi = 0; bi < layout.buildings.length; bi++) {
    const b = layout.buildings[bi];

    if (b.district === 'cbd') {
      const mat = materials.cbdTowerMaterials[Math.abs(Math.floor(b.x + b.z)) % materials.cbdTowerMaterials.length];
      const tower = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(b.w, b.h, b.d)), mat);
      tower.position.set(b.x, b.h * 0.5, b.z);
      tower.castShadow = true;
      tower.receiveShadow = true;
      group.add(tower);

      // Architectural curtain-wall vertical mullion fins along all 4 facades (instanced!)
      const finH = b.h - 5.4;
      const finCenterY = 5.4 + finH * 0.5;
      const finsX = Math.max(3, Math.floor(b.w / 4.6));
      for (let f = 0; f <= finsX; f++) {
        const fx = b.x - b.w * 0.5 + (f / finsX) * b.w;
        cbdMullionBucket.pushTRS(fx, finCenterY, b.z + b.d * 0.5 + 0.08, 0, 0, 0, 0.24, finH, 0.28);
        cbdMullionBucket.pushTRS(fx, finCenterY, b.z - b.d * 0.5 - 0.08, 0, 0, 0, 0.24, finH, 0.28);
      }
      const finsZ = Math.max(3, Math.floor(b.d / 4.6));
      for (let f = 1; f < finsZ; f++) {
        const fz = b.z - b.d * 0.5 + (f / finsZ) * b.d;
        cbdMullionBucket.pushTRS(b.x + b.w * 0.5 + 0.08, finCenterY, fz, 0, 0, 0, 0.28, finH, 0.24);
        cbdMullionBucket.pushTRS(b.x - b.w * 0.5 - 0.08, finCenterY, fz, 0, 0, 0, 0.28, finH, 0.24);
      }
      // Mid-height architectural spandrel mechanical band on tall towers
      if (b.h > 54) {
        const midY = b.h * 0.55;
        cbdMullionBucket.pushTRS(b.x, midY, b.z, 0, 0, 0, b.w + 0.5, 1.35, b.d + 0.5);
      }
      // Roof parapet cap
      cbdMullionBucket.pushTRS(b.x, b.h + 0.45, b.z, 0, 0, 0, b.w + 0.45, 0.9, b.d + 0.45);

      // Refined cream limestone lobby podium (h = 5.2m) + pilasters + warm recessed glass entrances
      const podiumH = 5.2;
      const podium = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(b.w + 1.2, podiumH, b.d + 1.2)),
        creamStoneMat,
      );
      podium.position.set(b.x, podiumH * 0.5, b.z);
      podium.castShadow = true;
      podium.receiveShadow = true;
      group.add(podium);

      // Cantilevered dark-steel architectural entry canopy
      const canopy = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(b.w + 2.6, 0.42, b.d + 2.6)),
        charcoalSteelMat,
      );
      canopy.position.set(b.x, podiumH + 0.22, b.z);
      canopy.castShadow = true;
      group.add(canopy);

      // Recessed architectural reflective glass lobby entrances + 3D silver mullions on N/S & E/W facades
      const lobbyW = Math.min(b.w * 0.56, 12);
      const lobbyD = Math.min(b.d * 0.56, 12);
      cbdLobbyGlowBucket.pushTRS(b.x, 2.25, b.z + b.d * 0.5 + 0.62, 0, 0, 0, lobbyW, 3.9, 0.14);
      cbdLobbyGlowBucket.pushTRS(b.x, 2.25, b.z - b.d * 0.5 - 0.62, 0, 0, 0, lobbyW, 3.9, 0.14);
      cbdLobbyGlowBucket.pushTRS(b.x + b.w * 0.5 + 0.62, 2.25, b.z, 0, 0, 0, 0.14, 3.9, lobbyD);
      cbdLobbyGlowBucket.pushTRS(b.x - b.w * 0.5 - 0.62, 2.25, b.z, 0, 0, 0, 0.14, 3.9, lobbyD);

      // 3D brushed-silver architectural lobby mullions & dark transom headers
      const mCountX = 4;
      for (let m = 0; m <= mCountX; m++) {
        const mx = b.x - lobbyW * 0.5 + (m / mCountX) * lobbyW;
        cbdLobbyMullionBucket.pushTRS(mx, 2.25, b.z + b.d * 0.5 + 0.72, 0, 0, 0, 0.12, 4.0, 0.16);
        cbdLobbyMullionBucket.pushTRS(mx, 2.25, b.z - b.d * 0.5 - 0.72, 0, 0, 0, 0.12, 4.0, 0.16);
      }
      const mCountZ = 4;
      for (let m = 0; m <= mCountZ; m++) {
        const mz = b.z - lobbyD * 0.5 + (m / mCountZ) * lobbyD;
        cbdLobbyMullionBucket.pushTRS(b.x + b.w * 0.5 + 0.72, 2.25, mz, 0, 0, 0, 0.16, 4.0, 0.12);
        cbdLobbyMullionBucket.pushTRS(b.x - b.w * 0.5 - 0.72, 2.25, mz, 0, 0, 0, 0.16, 4.0, 0.12);
      }
      cbdLobbyMullionBucket.pushTRS(b.x, 4.22, b.z + b.d * 0.5 + 0.72, 0, 0, 0, lobbyW + 0.25, 0.18, 0.2);
      cbdLobbyMullionBucket.pushTRS(b.x, 4.22, b.z - b.d * 0.5 - 0.72, 0, 0, 0, lobbyW + 0.25, 0.18, 0.2);
      cbdLobbyMullionBucket.pushTRS(b.x + b.w * 0.5 + 0.72, 4.22, b.z, 0, 0, 0, 0.2, 0.18, lobbyD + 0.25);
      cbdLobbyMullionBucket.pushTRS(b.x - b.w * 0.5 - 0.72, 4.22, b.z, 0, 0, 0, 0.2, 0.18, lobbyD + 0.25);

      // Limestone podium pilaster columns flanking entrances & corners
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
          // Raised limestone sidewalk planter bed + ornamental tree at podium corners (road-safe!)
          const px = b.x + sx * (b.w * 0.5 + 1.55);
          const pz = b.z + sz * (b.d * 0.5 + 1.55);
          cbdPlanterBoxBucket.pushTRS(px, 0.42, pz, 0, 0, 0, 1.75, 0.84, 1.75);
          cbdTreeTrunkBucket.pushTRS(px, 1.65, pz, 0, 0, 0, 0.24, 1.75, 0.24);
          const canopyColor = (bi + sx + sz) % 2 === 0 ? PALETTE.foliageMid : PALETTE.foliageLight;
          cbdTreeCanopyBucket.pushTRS(px, 3.05, pz, 0, (bi * 0.9 + sx) % 3, 0, 1.0, 1.0, 1.0, canopyColor);
        }
      }

      if (b.style === 'stepped_tower') {
        const crownH = 12;
        const cw = b.w * 0.68;
        const cd = b.d * 0.68;
        const crown = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(cw, crownH, cd)), mat);
        crown.position.set(b.x, b.h + crownH * 0.5, b.z);
        crown.castShadow = true;
        group.add(crown);

        const cap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(b.w * 0.72, 1.4, b.d * 0.72)), charcoalSteelMat);
        cap.position.set(b.x, b.h + crownH + 0.7, b.z);
        group.add(cap);

        const trim = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(b.w * 0.73, 0.52, b.d * 0.73)), cyanTrimMat);
        trim.position.set(b.x, b.h + crownH - 0.5, b.z);
        group.add(trim);

        // Rooftop HVAC chiller on the lower setback terrace
        cbdHvacBucket.pushTRS(b.x + b.w * 0.36, b.h + 0.05, b.z, 0, Math.PI * 0.5, 0);

        if (b.hasBeacon) {
          const spire = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.14, 0.38, 12.5, 6)), charcoalSteelMat);
          spire.position.set(b.x, b.h + crownH + 7.2, b.z);
          group.add(spire);
          const crossArm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.6, 0.18, 0.18)), charcoalSteelMat);
          crossArm.position.set(b.x, b.h + crownH + 10.4, b.z);
          group.add(crossArm);
          const beacon = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.68, 8, 8)), beaconMat);
          beacon.position.set(b.x, b.h + crownH + 13.7, b.z);
          group.add(beacon);
        }
      } else if (b.hasHelipad) {
        const padY = b.h + 0.24;
        const pad = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(7.4, 7.6, 0.46, 22)), helipadSurfaceMat);
        pad.position.set(b.x, padY, b.z);
        group.add(pad);

        const ring = new THREE.Mesh(trackGeo(new THREE.RingGeometry(5.3, 6.05, 24)), helipadGoldMat);
        ring.rotation.x = -Math.PI * 0.5;
        ring.position.set(b.x, padY + 0.25, b.z);
        group.add(ring);

        // Crisp 'H' helipad markings (two vertical strokes + crossbar)
        const hY = padY + 0.27;
        helipadHBarBucket.pushTRS(b.x - 1.55, hY, b.z, 0, 0, 0, 0.72, 0.05, 5.2);
        helipadHBarBucket.pushTRS(b.x + 1.55, hY, b.z, 0, 0, 0, 0.72, 0.05, 5.2);
        helipadHBarBucket.pushTRS(b.x, hY, b.z, 0, 0, 0, 3.1, 0.05, 0.72);

        // 4 glowing perimeter aviation lights around helipad
        for (let hi = 0; hi < 4; hi++) {
          const ha = (hi / 4) * Math.PI * 2 + Math.PI * 0.25;
          helipadLightBucket.pushTRS(
            b.x + Math.cos(ha) * 6.8,
            padY + 0.32,
            b.z + Math.sin(ha) * 6.8,
            0,
            0,
            0,
            0.55,
            0.45,
            0.55,
          );
        }

        // Compact HVAC tucked cleanly into roof corner away from helipad
        cbdHvacBucket.pushTRS(b.x - b.w * 0.34, b.h + 0.05, b.z - b.d * 0.34, 0, 0, 0, 0.85, 0.85, 0.85);
      } else {
        // Standard CBD glass tower rooftop HVAC equipment & cooling towers
        cbdHvacBucket.pushTRS(b.x - b.w * 0.2, b.h + 0.05, b.z - b.d * 0.14, 0, 0, 0);
        cbdHvacBucket.pushTRS(b.x + b.w * 0.22, b.h + 0.05, b.z + b.d * 0.18, 0, Math.PI * 0.5, 0);
        cbdCoolingTowerBucket.pushTRS(b.x + b.w * 0.22, b.h + 1.2, b.z - b.d * 0.22, 0, 0, 0, 2.3, 2.3, 2.3);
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

      // Molded stone base plinth & carved upper cornice frieze (instanced!)
      oldTownCorniceBucket.pushTRS(b.x, 0.45, b.z, 0, 0, 0, b.w + 0.45, 0.9, b.d + 0.45);
      oldTownCorniceBucket.pushTRS(b.x, b.h - 0.25, b.z, 0, 0, 0, b.w + 0.95, 0.56, b.d + 0.95);
      if (b.h > 9.5) {
        // Mid-story stone belt course separating ground floor & bahay-na-bato upper level
        oldTownCorniceBucket.pushTRS(b.x, 4.95, b.z, 0, 0, 0, b.w + 0.55, 0.34, b.d + 0.55);
      }

      // Capiz-shell windows + louvered heritage shutters along upper floors (all 4 facades, instanced!)
      const upperFloors = b.h > 13.5 ? [7.0, 11.4] : b.h > 8.2 ? [6.6] : [];
      const shutterHex = shutterColors[bi % shutterColors.length];
      for (const fy of upperFloors) {
        if (fy > b.h - 1.6) continue;
        // Front & back (+Z / -Z)
        const countX = Math.max(2, Math.floor(b.w / 5.2));
        for (let wx = 0; wx < countX; wx++) {
          const px = b.x - b.w * 0.36 + (countX > 1 ? (wx / (countX - 1)) * (b.w * 0.72) : 0);
          for (const side of [-1, 1]) {
            const pz = b.z + side * (b.d * 0.5 + 0.08);
            oldTownCapizBucket.pushTRS(px, fy, pz, 0, 0, 0, 1.55, 2.15, 0.14);
            // Open angled louver shutters flanking each capiz window
            oldTownShutterBucket.pushTRS(px - 0.98, fy, pz + side * 0.06, 0, side * 0.22, 0, 0.42, 2.15, 0.1, shutterHex);
            oldTownShutterBucket.pushTRS(px + 0.98, fy, pz + side * 0.06, 0, -side * 0.22, 0, 0.42, 2.15, 0.1, shutterHex);
          }
        }
        // Left & right (+X / -X)
        const countZ = Math.max(2, Math.floor(b.d / 5.2));
        for (let wz = 0; wz < countZ; wz++) {
          const pz = b.z - b.d * 0.36 + (countZ > 1 ? (wz / (countZ - 1)) * (b.d * 0.72) : 0);
          for (const side of [-1, 1]) {
            const px = b.x + side * (b.w * 0.5 + 0.08);
            oldTownCapizBucket.pushTRS(px, fy, pz, 0, Math.PI * 0.5, 0, 1.55, 2.15, 0.14);
            oldTownShutterBucket.pushTRS(px + side * 0.06, fy, pz - 0.98, 0, Math.PI * 0.5 - side * 0.22, 0, 0.42, 2.15, 0.1, shutterHex);
            oldTownShutterBucket.pushTRS(px + side * 0.06, fy, pz + 0.98, 0, Math.PI * 0.5 + side * 0.22, 0, 0.42, 2.15, 0.1, shutterHex);
          }
        }
      }

      // Wrought-iron second-floor balconies on multi-story Old Town buildings (instanced!)
      if (b.h > 9.5) {
        const balcW = b.w * 0.64;
        const balcD = b.d * 0.64;
        // South (+Z) balcony
        oldTownBalconySlabBucket.pushTRS(b.x, 5.18, b.z + b.d * 0.5 + 0.68, 0, 0, 0, balcW, 0.24, 1.38);
        oldTownBalconyRailBucket.pushTRS(b.x, 5.3, b.z + b.d * 0.5 + 1.3, 0, 0, 0, balcW, 1, 1);
        oldTownBalconyRailBucket.pushTRS(b.x - balcW * 0.5, 5.3, b.z + b.d * 0.5 + 0.68, 0, Math.PI * 0.5, 0, 1.24, 1, 1);
        oldTownBalconyRailBucket.pushTRS(b.x + balcW * 0.5, 5.3, b.z + b.d * 0.5 + 0.68, 0, Math.PI * 0.5, 0, 1.24, 1, 1);

        // West (-X) balcony facing avenues/Baywalk
        oldTownBalconySlabBucket.pushTRS(b.x - b.w * 0.5 - 0.68, 5.18, b.z, 0, 0, 0, 1.38, 0.24, balcD);
        oldTownBalconyRailBucket.pushTRS(b.x - b.w * 0.5 - 1.3, 5.3, b.z, 0, Math.PI * 0.5, 0, balcD, 1, 1);
      }

      if (b.style === 'colonial') {
        // Steep terracotta hipped roof + carved ridge cap
        const roof = new THREE.Mesh(
          trackGeo(new THREE.ConeGeometry(Math.max(b.w, b.d) * 0.74, 4.9, 4)),
          terracottaRoofMat,
        );
        roof.rotation.y = Math.PI * 0.25;
        roof.position.set(b.x, b.h + 2.35, b.z);
        roof.castShadow = true;
        group.add(roof);
      } else {
        // Poblacion colorful striped sari-sari shop awnings on front & side facades + warm shopfront windows!
        const awningIdx = bi % awningMaterials.length;
        const awBucket = oldTownAwningBuckets[awningIdx];

        // Sloped striped awnings along +Z, -Z, and -X shopfronts (exact Y*X orientation -> horizontal along wall!)
        pushSlopedAwning(awBucket, b.x, 3.65, b.z + b.d * 0.5 + 0.95, 0, b.w * 0.88, 2.05);
        pushSlopedAwning(awBucket, b.x, 3.65, b.z - b.d * 0.5 - 0.95, Math.PI, b.w * 0.88, 2.05);
        pushSlopedAwning(awBucket, b.x - b.w * 0.5 - 0.95, 3.65, b.z, -Math.PI * 0.5, b.d * 0.82, 2.05);

        // Warm wood-mullioned sari-sari storefront display windows underneath awnings
        oldTownShopGlowBucket.pushTRS(b.x, 1.85, b.z + b.d * 0.5 + 0.08, 0, 0, 0, b.w * 0.62, 2.4, 0.12);
        oldTownShopGlowBucket.pushTRS(b.x - b.w * 0.5 - 0.08, 1.85, b.z, 0, Math.PI * 0.5, 0, b.d * 0.56, 2.4, 0.12);

        // Festive glowing neon signboard strip along roof parapet
        const neonBand = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(b.w * 0.78, 0.55, 0.28)),
          trackMat(
            new THREE.MeshStandardMaterial({
              color: b.accentHex,
              emissive: new THREE.Color(b.accentHex),
              emissiveIntensity: 1.8,
            }),
          ),
        );
        neonBand.position.set(b.x, b.h - 1.1, b.z + b.d * 0.5 + 0.18);
        group.add(neonBand);
      }
    }

    // Static Rapier Building Collider (preserved identically!)
    const bBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(b.x, b.h * 0.5, b.z));
    world.createCollider(RAPIER.ColliderDesc.cuboid(b.w * 0.5, b.h * 0.5, b.d * 0.5), bBody);
  }

  // Finalize all building detail InstancedMeshes
  const addInstanced = (mesh: THREE.InstancedMesh | null) => {
    if (mesh) group.add(mesh);
  };
  addInstanced(cbdMullionBucket.build(unitBoxGeo, mullionMat));
  addInstanced(cbdPodiumColumnBucket.build(unitBoxGeo, warmLimestoneMat, { castShadow: true, receiveShadow: true }));
  addInstanced(cbdLobbyGlowBucket.build(unitBoxGeo, lobbyGlowMat));
  addInstanced(cbdLobbyMullionBucket.build(unitBoxGeo, silverMullionMat));
  addInstanced(cbdPlanterBoxBucket.build(unitBoxGeo, creamStoneMat, { castShadow: true, receiveShadow: true }));
  addInstanced(cbdTreeTrunkBucket.build(unitCylGeo, weatheredTimberMat, { castShadow: true }));
  addInstanced(cbdTreeCanopyBucket.build(ornamentalCanopyGeo, foliageTintableMat, { castShadow: true }));
  addInstanced(cbdHvacBucket.build(hvacUnitGeo, hvacMat, { castShadow: true }));
  addInstanced(cbdCoolingTowerBucket.build(unitCylGeo, hvacMat, { castShadow: true }));
  addInstanced(helipadHBarBucket.build(unitBoxGeo, creamStoneMat));
  addInstanced(helipadLightBucket.build(sphereMedGeo, helipadLightMat));

  addInstanced(oldTownCapizBucket.build(unitBoxGeo, capizWindowMat));
  addInstanced(oldTownShutterBucket.build(unitBoxGeo, whiteTintableMat));
  addInstanced(oldTownBalconySlabBucket.build(unitBoxGeo, warmLimestoneMat, { castShadow: true, receiveShadow: true }));
  addInstanced(oldTownBalconyRailBucket.build(balconyRailGeo, darkIronMat, { castShadow: true }));
  addInstanced(oldTownCorniceBucket.build(unitBoxGeo, creamStoneMat, { receiveShadow: true }));
  addInstanced(oldTownShopGlowBucket.build(unitBoxGeo, oldTownShopMat));
  addInstanced(oldTownAwningBracketBucket.build(unitBoxGeo, darkIronMat));
  for (let i = 0; i < oldTownAwningBuckets.length; i++) {
    addInstanced(
      oldTownAwningBuckets[i].build(unitBoxGeo, awningMaterials[i], {
        castShadow: true,
        receiveShadow: true,
      }),
    );
  }

  // =========================================================================
  // 8. INTRAMUROS DRIVE-THROUGH COLONIAL STONE ARCHWAY (MOLDING & BANNER)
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
      const pillar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(pillarW, a.height, a.depth)), adobeStoneMat);
      pillar.position.set(px, a.height * 0.5, 0);
      pillar.castShadow = true;
      pillar.receiveShadow = true;
      archGroup.add(pillar);

      // Carved stone plinth base & decorative pilaster bands
      const plinth = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(pillarW + 0.7, 1.35, a.depth + 0.7)),
        warmLimestoneMat,
      );
      plinth.position.set(px, 0.68, 0);
      archGroup.add(plinth);

      const capital = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(pillarW + 0.65, 0.75, a.depth + 0.65)),
        creamStoneMat,
      );
      capital.position.set(px, a.height - 2.9, 0);
      archGroup.add(capital);

      // Decorative angled stone arch corbel brackets (high up at y = 8.6..10.2 so road stays wide open!)
      const corbel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.5, 1.6, a.depth * 0.85)), warmLimestoneMat);
      corbel.position.set(px - side * (pillarW * 0.5 + 0.55), a.height - 3.2, 0);
      corbel.rotation.z = side * 0.35;
      archGroup.add(corbel);

      // Hanging wrought-iron heritage gate lanterns on both faces of each pillar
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

    // Stepped stone entablature lintel & cornice molding
    const lintel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(a.spanWidth + 2.0, 3.4, a.depth + 0.8)), adobeStoneMat);
    lintel.position.set(0, a.height - 1.15, 0);
    lintel.castShadow = true;
    archGroup.add(lintel);

    const lowerMold = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(a.spanWidth + 2.6, 0.46, a.depth + 1.25)), creamStoneMat);
    lowerMold.position.set(0, a.height - 2.85, 0);
    archGroup.add(lowerMold);

    const upperCornice = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(a.spanWidth + 3.0, 0.58, a.depth + 1.5)), creamStoneMat);
    upperCornice.position.set(0, a.height + 0.62, 0);
    archGroup.add(upperCornice);

    // Heritage painted INTRAMUROS banner mounted on both faces of the lintel
    const bannerMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: intramurosBannerTex ? '#ffffff' : PALETTE.cream,
        map: intramurosBannerTex ?? undefined,
        roughness: 0.62,
      }),
    );
    const bannerGeo = trackGeo(new THREE.PlaneGeometry(innerSpan + 2.2, 2.35));
    for (const faceZ of [-1, 1]) {
      const banner = new THREE.Mesh(bannerGeo, bannerMat);
      banner.position.set(0, a.height - 1.15, faceZ * (a.depth * 0.5 + 0.45));
      if (faceZ < 0) banner.rotation.y = Math.PI;
      archGroup.add(banner);
    }

    // Colonial terracotta crest roof + stone finials
    const crestBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(a.spanWidth * 0.52, 1.7, a.depth + 1.0)), adobeStoneMat);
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
      const finial = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.45, 8, 6)), creamStoneMat);
      finial.position.set(fx, fx === 0 ? a.height + 3.35 : a.height + 1.25, 0);
      archGroup.add(finial);
    }

    group.add(archGroup);
  }

  // =========================================================================
  // 9. DRIVEABLE SKYWAY & BAYWALK STUNT JUMP RAMPS (EXACT COLLIDERS)
  // =========================================================================
  const rampMat = trackMat(new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.65, metalness: 0.25 }));
  const rampStripeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: PALETTE.brightGold,
      emissive: new THREE.Color(PALETTE.gold),
      emissiveIntensity: 0.75,
    }),
  );

  for (const ramp of layout.ramps) {
    const slopeAngle = Math.atan2(ramp.height, ramp.length);
    const slabLen = Math.hypot(ramp.length, ramp.height);
    const rampGroup = new THREE.Group();
    rampGroup.position.set(ramp.x, ramp.height * 0.5 - 0.15, ramp.z);
    rampGroup.rotation.y = ramp.rotationY;

    const slab = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(ramp.width, 0.6, slabLen)), rampMat);
    slab.rotation.x = -slopeAngle;
    slab.castShadow = true;
    slab.receiveShadow = true;
    rampGroup.add(slab);

    for (const side of [-1, 1]) {
      const curb = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.45, 0.85, slabLen)), rampStripeMat);
      curb.position.set(side * (ramp.width * 0.5 - 0.22), 0.25, 0);
      curb.rotation.x = -slopeAngle;
      rampGroup.add(curb);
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
  // 10. LUSH SLENDER CURVED SWAYING COCONUT PALMS (6 DRAW CALLS TOTAL!)
  // =========================================================================
  const PALM_REF_H = 11.5;
  const trunkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#a88a6c',
      map: palmBarkTex ?? undefined,
      roughness: 0.9,
      metalness: 0.02,
    }),
  );
  // Smooth 24-segment beveled cylindrical stone planter curb & recessed soil bed around Baywalk & Plaza palm bases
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
    new THREE.MeshStandardMaterial({ color: PALETTE.foliageDark, roughness: 0.62, side: THREE.DoubleSide }),
  );
  const frondHighlightMat = trackMat(
    new THREE.MeshStandardMaterial({ color: PALETTE.foliageLight, roughness: 0.58, side: THREE.DoubleSide }),
  );
  const coconutMat = trackMat(new THREE.MeshStandardMaterial({ color: '#5c3c22', roughness: 0.84 }));

  // 3 graceful slender curved trunk archetypes (no thick distorted trunks!)
  const trunkArchetypes = [1.45, 2.35, 3.25].map((leanDist) => {
    const built = buildSlenderPalmTrunkGeometry(PALM_REF_H, leanDist);
    trackGeo(built.geometry);
    return {
      geometry: built.geometry,
      tipLocal: built.tipLocal,
      bucket: new InstanceBucket(),
    };
  });

  // Build merged crown geometries (primary fronds, sunlit highlight fronds, coconuts + crown heart)
  const baseFrondGeo = buildArchedFrondGeometry();
  const primaryFrondParts: THREE.BufferGeometry[] = [];
  const highlightFrondParts: THREE.BufferGeometry[] = [];

  // 11 lush layered coconut fronds (upper perky tier + wide arching mid tier + drooping lower tier)
  const frondSpecs: Array<{ yaw: number; pitch: number; scale: number; highlight: boolean }> = [
    // Lower drooping ring (5 fronds)
    { yaw: 0.0, pitch: 0.14, scale: 1.08, highlight: false },
    { yaw: 1.26, pitch: 0.18, scale: 1.04, highlight: false },
    { yaw: 2.52, pitch: 0.12, scale: 1.1, highlight: true },
    { yaw: 3.78, pitch: 0.16, scale: 1.05, highlight: false },
    { yaw: 5.04, pitch: 0.14, scale: 1.06, highlight: true },
    // Middle lush ring (4 fronds)
    { yaw: 0.62, pitch: -0.06, scale: 0.98, highlight: true },
    { yaw: 2.15, pitch: -0.08, scale: 1.0, highlight: false },
    { yaw: 3.72, pitch: -0.05, scale: 0.96, highlight: true },
    { yaw: 5.25, pitch: -0.09, scale: 0.98, highlight: false },
    // Upper sunlit crown shoots (2 fronds)
    { yaw: 1.38, pitch: -0.28, scale: 0.78, highlight: true },
    { yaw: 4.52, pitch: -0.26, scale: 0.76, highlight: true },
  ];

  for (const fs of frondSpecs) {
    const fg = baseFrondGeo.clone();
    fg.scale(fs.scale, fs.scale, fs.scale);
    fg.rotateX(fs.pitch);
    fg.rotateY(fs.yaw);
    if (fs.highlight) highlightFrondParts.push(fg);
    else primaryFrondParts.push(fg);
  }
  baseFrondGeo.dispose();

  const crownPrimaryGeo = trackGeo(mergeSimpleGeometries(primaryFrondParts));
  const crownHighlightGeo = trackGeo(mergeSimpleGeometries(highlightFrondParts));

  const coconutParts: THREE.BufferGeometry[] = [
    new THREE.SphereGeometry(0.24, 7, 6).translate(0, -0.08, 0),
  ];
  for (let c = 0; c < 5; c++) {
    const ca = (c / 5) * Math.PI * 2;
    coconutParts.push(
      new THREE.SphereGeometry(0.21, 7, 6).translate(Math.cos(ca) * 0.28, -0.34, Math.sin(ca) * 0.28),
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
    // Slight ground root offset so baywalk/plaza palms sit firmly inside smooth flush stone tree-pit curbs
    const surfaceY = p.x < -140 ? PROM_Y : PLAZA_Y;
    const baseY = surfaceY - 0.04;

    arch.bucket.pushTRS(p.x, baseY, p.z, 0, p.leanDir, 0, scale, scale, scale);
    palmRingBucket.pushTRS(p.x, surfaceY, p.z);
    palmSoilBucket.pushTRS(p.x, surfaceY, p.z);

    // Exact world tip of curved slender trunk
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
  addInstanced(palmRingBucket.build(palmRingGeo, warmLimestoneMat, { castShadow: true, receiveShadow: true }));
  addInstanced(palmSoilBucket.build(palmSoilGeo, soilMat, { receiveShadow: true }));

  const palmCount = palmCrownStates.length;
  const crownPrimaryInst = new THREE.InstancedMesh(crownPrimaryGeo, frondPrimaryMat, Math.max(1, palmCount));
  const crownHighlightInst = new THREE.InstancedMesh(crownHighlightGeo, frondHighlightMat, Math.max(1, palmCount));
  const crownCoconutsInst = new THREE.InstancedMesh(crownCoconutsGeo, coconutMat, Math.max(1, palmCount));
  crownPrimaryInst.castShadow = true;
  crownHighlightInst.castShadow = true;
  crownPrimaryInst.count = palmCount;
  crownHighlightInst.count = palmCount;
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
      crownCoconutsInst.setMatrixAt(i, tmpMat);
    }
    crownPrimaryInst.instanceMatrix.needsUpdate = true;
    crownHighlightInst.instanceMatrix.needsUpdate = true;
    crownCoconutsInst.instanceMatrix.needsUpdate = true;
  };
  updatePalmCrowns(0);
  crownPrimaryInst.computeBoundingSphere();
  crownHighlightInst.computeBoundingSphere();
  crownCoconutsInst.computeBoundingSphere();
  group.add(crownPrimaryInst, crownHighlightInst, crownCoconutsInst);

  // =========================================================================
  // 11. INSTANCED CITY STREETLAMPS + SOFT NIGHT GLOW CONES
  // =========================================================================
  const streetLampPoleGeo = trackGeo(
    mergeSimpleGeometries([
      new THREE.CylinderGeometry(0.22, 0.3, 0.7, 8).translate(0, 0.35, 0),
      new THREE.CylinderGeometry(0.1, 0.17, 7.2, 8).translate(0, 4.1, 0),
      new THREE.BoxGeometry(2.15, 0.14, 0.14).translate(0.98, 7.62, 0),
      new THREE.BoxGeometry(1.02, 0.16, 0.5).translate(1.88, 7.56, 0),
    ]),
  );
  const streetLampBulbGeo = trackGeo(new THREE.BoxGeometry(0.86, 0.16, 0.38).translate(1.88, 7.42, 0));

  const streetPoleBucket = new InstanceBucket();
  const streetBulbBucket = new InstanceBucket();

  for (const lamp of layout.streetLamps) {
    streetPoleBucket.pushTRS(lamp.x, 0, lamp.z, 0, lamp.rotationY, 0);
    streetBulbBucket.pushTRS(lamp.x, 0, lamp.z, 0, lamp.rotationY, 0);

    // Subtle soft warm downward mist & bulb halo beneath each streetlamp head at dusk/night
    const bulbOff = new THREE.Vector3(1.88, 7.36, 0).applyAxisAngle(UP, lamp.rotationY);
    glowConeBucket.pushTRS(lamp.x + bulbOff.x, 4.9, lamp.z + bulbOff.z, 0, 0, 0, 1.18, 1.05, 1.18);
    lampHaloBucket.pushTRS(lamp.x + bulbOff.x, bulbOff.y, lamp.z + bulbOff.z, 0, 0, 0, 1.1, 1.1, 1.1);
  }
  addInstanced(streetPoleBucket.build(streetLampPoleGeo, darkIronMat, { castShadow: true }));
  addInstanced(streetBulbBucket.build(streetLampBulbGeo, materials.lampBulbMaterial));

  // =========================================================================
  // 12. POBLACION MARKET STALLS & LIVELY PLAZA STREET CLUTTER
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

  const cratePalette = [PALETTE.teal, PALETTE.coral, PALETTE.gold, PALETTE.olive, '#c94c38'];
  const producePalette = ['#f4c430', '#589c4c', '#e6644c', '#f29238'];

  // Upgraded Poblacion Market Stalls (timber posts, striped sloped roofs, counters, produce crates, bulbs)
  for (let si = 0; si < layout.marketStalls.length; si++) {
    const s = layout.marketStalls[si];
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, s.rotationY, 0));
    const base = new THREE.Vector3(s.x, PLAZA_Y, s.z);
    const put = (lx: number, ly: number, lz: number, sx: number, sy: number, sz: number, rx = 0) => {
      const p = new THREE.Vector3(lx, ly, lz).applyQuaternion(q).add(base);
      const rq = q.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, 0)));
      return new THREE.Matrix4().compose(p, rq, new THREE.Vector3(sx, sy, sz));
    };

    // Wooden counter table + front skirt
    stallWoodBucket.push(put(0, 0.52, 0, s.w, 1.04, s.d));
    // 4 corner bamboo/timber awning posts
    const hx = s.w * 0.46;
    const hz = s.d * 0.44;
    stallWoodBucket.push(put(-hx, 1.62, -hz, 0.16, 3.24, 0.16));
    stallWoodBucket.push(put(hx, 1.62, -hz, 0.16, 3.24, 0.16));
    stallWoodBucket.push(put(-hx, 1.5, hz, 0.16, 3.0, 0.16));
    stallWoodBucket.push(put(hx, 1.5, hz, 0.16, 3.0, 0.16));

    // Striped sloped canopy roof
    stallRoofBuckets[si % awningMaterials.length].push(put(0, 3.22, 0, s.w + 1.0, 0.2, s.d + 1.1, 0.14));

    // Hanging warm market bulb under each stall canopy
    const bp = new THREE.Vector3(0, 2.86, 0.2).applyQuaternion(q).add(base);
    festoonBulbBucket.pushTRS(bp.x, bp.y, bp.z, 0, 0, 0, 1.05, 1.05, 1.05);

    // Colorful produce trays & stacked palengke crates on/beside stall
    for (let c = 0; c < 3; c++) {
      const cx = -s.w * 0.3 + c * (s.w * 0.3);
      crateBucket.push(put(cx, 1.2, 0.25, 1.1, 0.36, 0.85), cratePalette[(si + c) % cratePalette.length]);
      produceBucket.push(put(cx, 1.44, 0.25, 0.85, 0.38, 0.65), producePalette[(si + c) % producePalette.length]);
    }
    // Side stacked plastic crates resting on cobblestones
    crateBucket.push(put(s.w * 0.5 + 0.55, 0.28, -0.45, 0.82, 0.56, 0.68), cratePalette[si % cratePalette.length]);
    crateBucket.push(put(s.w * 0.5 + 0.55, 0.82, -0.45, 0.8, 0.52, 0.66), cratePalette[(si + 2) % cratePalette.length]);
  }

  // Plastic Monoblock Tables, Stools & Striped Parasols around Poblacion Plaza (clear of fountain & tricycle!)
  const diningClusters: Array<[number, number]> = [
    [-6, 31],
    [-6, 48],
    [45, 31],
    [45, 48],
    [6, 52],
    [34, 27],
  ];
  const monoblockColors = [PALETTE.coral, PALETTE.teal, PALETTE.cream, PALETTE.gold];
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
    const tableColor = di % 2 === 0 ? PALETTE.cream : '#e6dfd2';
    monoblockTableBucket.pushTRS(dx, PLAZA_Y, dz, 0, di * 0.25, 0, 1, 1, 1, tableColor);

    // 4 colorful plastic monoblock stools tucked around each table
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

    // Tall striped street parasol shading the monoblock dining cluster
    parasolPoleBucket.pushTRS(dx, PLAZA_Y + 1.45, dz, 0, 0, 0, 0.09, 2.9, 0.09);
    parasolCanopyBuckets[di % awningMaterials.length].pushTRS(dx, PLAZA_Y + 2.98, dz, 0, di * 0.5, 0, 1.12, 1.0, 1.12);
  }

  // Terracotta Potted Plants & Lush Magenta/Coral Bougainvillea ringing the Heritage Fountain & plaza corners
  const terracottaPotGeo = trackGeo(
    mergeSimpleGeometries([
      new THREE.CylinderGeometry(0.56, 0.4, 0.82, 10).translate(0, 0.41, 0),
      new THREE.CylinderGeometry(0.64, 0.6, 0.14, 10).translate(0, 0.82, 0),
    ]),
  );
  const terracottaPotMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#c46347', roughness: 0.82, metalness: 0.02 }),
  );
  const flowerTuftGeo = trackGeo(new THREE.IcosahedronGeometry(0.24, 0));
  const bougainvilleaPalette = ['#d84c78', PALETTE.coral, '#e35b86', PALETTE.brightGold];

  for (let pi = 0; pi < 8; pi++) {
    const pa = (pi / 8) * Math.PI * 2 + Math.PI / 8;
    const px = 20 + Math.cos(pa) * 10.6;
    const pz = 40 + Math.sin(pa) * 10.6;
    potBucket.pushTRS(px, PLAZA_Y, pz);
    potPlantBucket.pushTRS(
      px,
      PLAZA_Y + 1.06,
      pz,
      0,
      pa * 1.7,
      0,
      0.86,
      0.82,
      0.86,
      pi % 2 === 0 ? PALETTE.foliageMid : PALETTE.foliageDark,
    );
    // Multi-cluster magenta/coral/gold bougainvillea blooms nestled visibly across outer layered foliage
    for (let fl = 0; fl < 6; fl++) {
      const fa = pa + fl * 1.05;
      const fr = 0.44 + (fl % 2) * 0.22;
      const fy = PLAZA_Y + 1.14 + (fl % 3) * 0.24;
      potFlowerBucket.pushTRS(
        px + Math.cos(fa) * fr,
        fy,
        pz + Math.sin(fa) * fr,
        fl * 0.4,
        fa,
        0,
        1.05,
        0.92,
        1.05,
        bougainvilleaPalette[(pi + fl) % bougainvilleaPalette.length],
      );
    }
  }
  // Extra corner plaza potted plants with bougainvillea blooms
  for (const [cx, cz] of [
    [-12, 16],
    [52, 16],
    [-12, 64],
    [52, 64],
  ]) {
    potBucket.pushTRS(cx, PLAZA_Y, cz, 0, 0, 0, 1.15, 1.08, 1.15);
    potPlantBucket.pushTRS(cx, PLAZA_Y + 1.2, cz, 0, cx, 0, 1.02, 0.96, 1.02, PALETTE.foliageDark);
    for (let fl = 0; fl < 4; fl++) {
      const fa = cx + fl * 1.55;
      potFlowerBucket.pushTRS(
        cx + Math.cos(fa) * 0.45,
        PLAZA_Y + 1.35 + (fl % 2) * 0.26,
        cz + Math.sin(fa) * 0.45,
        0,
        fa,
        0,
        1.05,
        0.95,
        1.05,
        bougainvilleaPalette[fl % bougainvilleaPalette.length],
      );
    }
  }

  addInstanced(stallWoodBucket.build(unitBoxGeo, woodTeakMat, { castShadow: true, receiveShadow: true }));
  for (let i = 0; i < stallRoofBuckets.length; i++) {
    addInstanced(stallRoofBuckets[i].build(unitBoxGeo, awningMaterials[i], { castShadow: true, receiveShadow: true }));
  }
  addInstanced(crateBucket.build(unitBoxGeo, whiteTintableMat, { castShadow: true, receiveShadow: true }));
  addInstanced(produceBucket.build(sphereMedGeo, whiteTintableMat));
  addInstanced(monoblockTableBucket.build(monoblockTableGeo, glossyTintableMat, { castShadow: true, receiveShadow: true }));
  addInstanced(monoblockStoolBucket.build(monoblockStoolGeo, glossyTintableMat, { castShadow: true }));
  addInstanced(parasolPoleBucket.build(unitCylGeo, charcoalSteelMat));
  for (let i = 0; i < parasolCanopyBuckets.length; i++) {
    addInstanced(parasolCanopyBuckets[i].build(umbrellaCanopyGeo, awningMaterials[i], { castShadow: true }));
  }
  addInstanced(potBucket.build(terracottaPotGeo, terracottaPotMat, { castShadow: true, receiveShadow: true }));
  addInstanced(potPlantBucket.build(ornamentalCanopyGeo, foliageTintableMat, { castShadow: true }));
  addInstanced(potFlowerBucket.build(flowerTuftGeo, whiteTintableMat));

  // =========================================================================
  // 13. OVERHEAD PHILIPPINE UTILITY POLES & DRAPED POWER WIRE CATENARIES (y >= 9m!)
  // =========================================================================
  const utilityPoleBucket = new InstanceBucket();
  const crossArmBucket = new InstanceBucket();
  const insulatorBucket = new InstanceBucket();
  const transformerBucket = new InstanceBucket();

  interface UtilityPoleNode {
    x: number;
    z: number;
    axis: 'x' | 'z';
  }

  const addUtilityLine = (poles: UtilityPoleNode[]) => {
    for (let i = 0; i < poles.length; i++) {
      const p = poles[i];
      // Tapered concrete Philippine utility pole (height 12.2m, firmly rooted below y=0)
      utilityPoleBucket.pushTRS(p.x, 5.95, p.z, 0, 0, 0, 0.36, 12.2, 0.36);

      const armRotY = p.axis === 'x' ? Math.PI * 0.5 : 0;
      // Upper & lower crossarms at y = 11.45m and y = 10.65m (wires always clear >= 9.3m!)
      crossArmBucket.pushTRS(p.x, 11.45, p.z, 0, armRotY, 0, 2.6, 0.16, 0.16);
      crossArmBucket.pushTRS(p.x, 10.65, p.z, 0, armRotY, 0, 2.2, 0.14, 0.14);

      for (const off of [-1.05, 0, 1.05]) {
        const ix = p.axis === 'x' ? p.x : p.x + off;
        const iz = p.axis === 'x' ? p.z + off : p.z;
        insulatorBucket.pushTRS(ix, 11.62, iz, 0, 0, 0, 0.16, 0.22, 0.16);
      }

      // Iconic cylindrical pole-mounted distribution transformer on every 3rd pole (y = 9.5m)
      if (i % 3 === 1) {
        const tx = p.x + (p.axis === 'x' ? 0 : 0.45);
        const tz = p.z + (p.axis === 'x' ? 0.45 : 0);
        transformerBucket.pushTRS(tx, 9.55, tz, 0, 0, 0, 0.62, 1.05, 0.62);
      }

      // Drape 3 upper power cables + 2 bundled lower telecom/service catenaries to next pole
      if (i < poles.length - 1) {
        const n = poles[i + 1];
        for (const off of [-1.05, 0, 1.05]) {
          const ox = p.axis === 'x' ? 0 : off;
          const oz = p.axis === 'x' ? off : 0;
          addCatenaryWire(
            new THREE.Vector3(p.x + ox, 11.55, p.z + oz),
            new THREE.Vector3(n.x + ox, 11.55, n.z + oz),
            0.85,
            6,
            0.03,
          );
        }
        // Lower thick bundled Philippine telecom cable (lowest point: 10.65 - 1.15 = 9.5m >= 9m!)
        for (const off of [-0.75, 0.75]) {
          const ox = p.axis === 'x' ? 0 : off;
          const oz = p.axis === 'x' ? off : 0;
          addCatenaryWire(
            new THREE.Vector3(p.x + ox, 10.65, p.z + oz),
            new THREE.Vector3(n.x + ox, 10.65, n.z + oz),
            1.1,
            6,
            0.042,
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

  // Cross-street overhead power spans draped across Poblacion Market Ave (y >= 9.6m!)
  for (let i = 0; i < marketNorthPoles.length; i += 2) {
    const a = marketNorthPoles[i];
    const b = marketSouthPoles[i];
    addCatenaryWire(new THREE.Vector3(a.x, 11.1, a.z), new THREE.Vector3(b.x, 11.1, b.z), 0.75, 5, 0.032);
    addCatenaryWire(new THREE.Vector3(a.x + 0.4, 10.65, a.z), new THREE.Vector3(b.x - 0.4, 10.65, b.z), 0.95, 5, 0.038);
  }

  // Line C: Intramuros Drive west sidewalk (x = 61.2, running north-south past Poblacion Plaza)
  const intramurosPoles: UtilityPoleNode[] = [8, 42, 78, 118, 158].map((z) => ({ x: 61.2, z, axis: 'z' }));
  addUtilityLine(intramurosPoles);

  addInstanced(utilityPoleBucket.build(unitCylGeo, concretePoleMat, { castShadow: true }));
  addInstanced(crossArmBucket.build(unitBoxGeo, weatheredTimberMat));
  addInstanced(insulatorBucket.build(unitCylGeo, ceramicInsulatorMat));
  addInstanced(transformerBucket.build(unitCylGeo, charcoalSteelMat, { castShadow: true }));

  // =========================================================================
  // 14. WARM GLOWING FESTOON STRING LIGHTS, VISIBLE WIRES & BANDERITAS
  // =========================================================================
  const festoonBulbGeo = trackGeo(new THREE.SphereGeometry(0.21, 7, 6));
  const pennantGeo = trackGeo(new THREE.ConeGeometry(0.26, 0.56, 3).rotateX(Math.PI));
  const pennantColors = [PALETTE.coral, PALETTE.gold, PALETTE.teal, PALETTE.cream];

  for (let fi = 0; fi < layout.festoonLines.length; fi++) {
    const fl = layout.festoonLines[fi];
    const isPlazaSpan = fl.y < 8.0;
    const sag = isPlazaSpan ? 1.05 : 0.72;
    const p1 = new THREE.Vector3(fl.x1, fl.y, fl.z1);
    const p2 = new THREE.Vector3(fl.x2, fl.y, fl.z2);

    // Visible dark festoon wire catenary
    addCatenaryWire(p1, p2, sag, 8, 0.024);

    // Instanced warm glowing fiesta bulbs & sockets along the sagging cable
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

      // Authentic Philippine fiesta banderitas (triangular pennants) between bulbs over Poblacion!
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

  // Finalize global festoon, pennant & lamp glow InstancedMeshes (wires built after billboards so suspension cables batch in!)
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
  // 15. DETAILED STEEL BILLBOARD SUPPORT FRAMES & SPOTLIGHTS
  // =========================================================================
  const bbSteelBucket = new InstanceBucket();
  const bbSpotLensBucket = new InstanceBucket();

  for (const bb of layout.billboards) {
    const tex = textures.billboards[bb.texIndex % Math.max(1, textures.billboards.length)];
    const mat = trackMat(
      new THREE.MeshStandardMaterial({
        map: tex ?? undefined,
        color: tex ? '#ffffff' : '#f43f5e',
        emissive: new THREE.Color('#ffffff'),
        emissiveMap: tex ?? undefined,
        emissiveIntensity: 0.78,
        roughness: 0.32,
      }),
    );
    const board = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(bb.w, bb.h, 0.55)), mat);
    board.position.set(bb.x, bb.y, bb.z);
    board.rotation.y = bb.rotY;
    board.castShadow = true;
    group.add(board);

    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, bb.rotY, 0));
    const center = new THREE.Vector3(bb.x, bb.y, bb.z);
    const putBB = (lx: number, ly: number, lz: number, sx: number, sy: number, sz: number, rx = 0, rz = 0) => {
      const p = new THREE.Vector3(lx, ly, lz).applyQuaternion(q).add(center);
      const rq = q.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, rz)));
      return new THREE.Matrix4().compose(p, rq, new THREE.Vector3(sx, sy, sz));
    };

    // Dark steel perimeter border bezel + rear truss backing rails
    bbSteelBucket.push(putBB(0, bb.h * 0.5 + 0.25, 0, bb.w + 0.9, 0.5, 0.8));
    bbSteelBucket.push(putBB(0, -bb.h * 0.5 - 0.25, 0, bb.w + 0.9, 0.5, 0.8));
    bbSteelBucket.push(putBB(-bb.w * 0.5 - 0.25, 0, 0, 0.5, bb.h + 0.6, 0.8));
    bbSteelBucket.push(putBB(bb.w * 0.5 + 0.25, 0, 0, 0.5, bb.h + 0.6, 0.8));
    // Rear structural horizontal backing beams
    bbSteelBucket.push(putBB(0, bb.h * 0.28, -0.55, bb.w * 0.94, 0.32, 0.36));
    bbSteelBucket.push(putBB(0, -bb.h * 0.28, -0.55, bb.w * 0.94, 0.32, 0.36));

    // Bottom steel maintenance catwalk + 3 angled billboard spotlight arms & glowing lenses
    bbSteelBucket.push(putBB(0, -bb.h * 0.5 - 0.52, 0.95, bb.w * 0.92, 0.14, 1.1));
    for (const sx of [-bb.w * 0.32, 0, bb.w * 0.32]) {
      bbSteelBucket.push(putBB(sx, -bb.h * 0.5 - 0.45, 1.65, 0.14, 0.14, 1.45));
      bbSteelBucket.push(putBB(sx, -bb.h * 0.5 - 0.28, 2.28, 0.68, 0.34, 0.42, -0.45));
      bbSpotLensBucket.push(putBB(sx, -bb.h * 0.5 - 0.2, 2.08, 0.56, 0.22, 0.12, -0.45));
    }

    // Twin structural steel support columns down to ground (skip directly over the heritage fountain at (20, 40)!)
    const nearFountain = Math.hypot(bb.x - 20, bb.z - 40) < 12;
    if (!nearFountain) {
      const legH = bb.y - bb.h * 0.5;
      if (legH > 0.5) {
        const legOffX = bb.w * 0.34;
        bbSteelBucket.push(putBB(-legOffX, -bb.h * 0.5 - legH * 0.5, -0.42, 0.65, legH, 0.65));
        bbSteelBucket.push(putBB(legOffX, -bb.h * 0.5 - legH * 0.5, -0.42, 0.65, legH, 0.65));
        // Cross-brace between twin support columns
        const diagLen = Math.hypot(legOffX * 2, Math.min(legH * 0.6, 6));
        const diagAng = Math.atan2(Math.min(legH * 0.6, 6), legOffX * 2);
        bbSteelBucket.push(putBB(0, -bb.h * 0.5 - legH * 0.45, -0.42, diagLen, 0.22, 0.22, 0, diagAng));
        bbSteelBucket.push(putBB(0, -bb.h * 0.5 - legH * 0.45, -0.42, diagLen, 0.22, 0.22, 0, -diagAng));
      }
    } else {
      // Suspend plaza billboard cleanly via taut steel cables from two slim masts at z=22.5 & z=57.5
      // (17.5m N/S of fountain -> 100% clear of the 12.5m fountain apron and ALL sightlines!)
      const mastH = 16.6;
      const mastPositions = [
        new THREE.Vector3(20, mastH, 22.5),
        new THREE.Vector3(20, mastH, 57.5),
      ];
      for (const mp of mastPositions) {
        bbSteelBucket.pushTRS(mp.x, mastH * 0.5, mp.z, 0, 0, 0, 0.28, mastH, 0.28);
        bbSteelBucket.pushTRS(mp.x, PLAZA_Y + 0.35, mp.z, 0, 0, 0, 0.58, 0.7, 0.58);
        // Tension cables fanning to upper left & right corners of billboard frame
        const topLeft = new THREE.Vector3(-bb.w * 0.46, bb.h * 0.5 + 0.25, 0).applyQuaternion(q).add(center);
        const topRight = new THREE.Vector3(bb.w * 0.46, bb.h * 0.5 + 0.25, 0).applyQuaternion(q).add(center);
        addWireSegment(mp, topLeft, 0.045);
        addWireSegment(mp, topRight, 0.045);
      }
    }
  }
  addInstanced(bbSteelBucket.build(unitBoxGeo, charcoalSteelMat, { castShadow: true }));
  addInstanced(bbSpotLensBucket.build(unitBoxGeo, spotlightLensMat));
  addInstanced(wireBucket.build(wireSegGeo, wireMat));

  // =========================================================================
  // 16. LIVE ANIMATION & CLEAN DISPOSAL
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

      // Blink skyscraper aviation red beacons
      const pulse = Math.sin(elapsed * 3.8) > 0.25 ? 3.5 : 0.3;
      beaconMat.emissiveIntensity = pulse;

      // Smooth dusk/night lighting response across districts
      wheelRimMat.emissiveIntensity = 0.65 + nightFactor * 2.1;
      wheelGoldHubMat.emissiveIntensity = 0.4 + nightFactor * 1.8;
      wheelLedMat.emissiveIntensity = 0.5 + nightFactor * 2.4;
      gondolaWindowMat.emissiveIntensity = 0.15 + nightFactor * 1.45;
      lobbyGlowMat.emissiveIntensity = 0.16 + nightFactor * 0.92;
      oldTownShopMat.emissiveIntensity = 0.12 + nightFactor * 0.98;
      cartDisplayMat.emissiveIntensity = 0.22 + nightFactor * 1.1;
      capizWindowMat.emissiveIntensity = 0.08 + nightFactor * 1.35;
      cyanTrimMat.emissiveIntensity = 0.7 + nightFactor * 2.2;
      spotlightLensMat.emissiveIntensity = 0.45 + nightFactor * 2.2;
      fountainWaterMat.emissiveIntensity = 0.12 + nightFactor * 0.65;
      waterCascadeMat.emissiveIntensity = 0.12 + nightFactor * 0.55;

      // Soft radial+vertical gradient mist & bulb halos under Baywalk, Pier & street lamps at dusk/night
      const nightGlow = Math.max(0, (nightFactor - 0.16) / 0.84);
      if (glowConesMesh) {
        const coneAlpha = nightGlow * 0.16;
        glowConesMesh.visible = coneAlpha > 0.006;
        lampGlowConeMat.opacity = coneAlpha;
      }
      if (lampHalosMesh) {
        const haloAlpha = nightGlow * 0.36;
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
