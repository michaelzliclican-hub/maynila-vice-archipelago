import * as THREE from 'three';

export interface ProtagonistAnimExtras {
  turnRate?: number;
  landImpact?: number;
  verticalVel?: number;
}

export interface ProtagonistRig {
  root: THREE.Group;
  pelvis: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  leftShoulder: THREE.Group;
  leftElbow: THREE.Group;
  rightShoulder: THREE.Group;
  rightElbow: THREE.Group;
  leftHip: THREE.Group;
  leftKnee: THREE.Group;
  rightHip: THREE.Group;
  rightKnee: THREE.Group;
  sunglassesFace: THREE.Group;
  sunglassesShirt: THREE.Group;
  setWearingSunglasses: (wearing: boolean) => void;
  updateAnimation: (
    dt: number,
    speed: number,
    sprint: boolean,
    inAir: boolean,
    extras?: ProtagonistAnimExtras,
  ) => void;
  dispose: () => void;
}

// Realistic Metro Manila photographic PBR palette (zero cartoon/pastel swatches, zero ink outlines)
const PALETTE = {
  linenBase: '#DDD4C3',
  linenShadow: '#C7BCA8',
  teal: '#2E6161',
  tealDeep: '#1F494A',
  tealLight: '#3F7675',
  terracotta: '#9B4D3C',
  terracottaDeep: '#7A382A',
  brass: '#A68243',
  goldWorn: '#C99B44',
  charcoal: '#262930',
  bagDark: '#1E2127',
  bagAccent: '#2A2E37',
  olive: '#474C3A',
  oliveDark: '#34382B',
  oliveLight: '#5B604C',
  skinMid: '#B97E56',
  skinLight: '#C88D64',
  skinShade: '#9B623F',
  hairDark: '#161210',
  sneakerLeather: '#D5CDBC',
} as const;

// ---------------------------------------------------------------------------
// Procedural Geometry Sculpting Helpers
// ---------------------------------------------------------------------------

/**
 * Creates a smooth closed or open elliptical lofted tube along vertical cross-sections.
 * Each ring is [y, rx, rz, offsetZ?].
 */
function createLoftedGeometry(
  rings: Array<[number, number, number, number?]>,
  radialSegments = 20,
  capTop = true,
  capBottom = true,
): THREE.BufferGeometry {
  const ringCount = rings.length;
  const cols = radialSegments + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const yMin = rings[0][0];
  const yMax = rings[ringCount - 1][0];
  const ySpan = Math.max(0.0001, Math.abs(yMax - yMin));

  for (let r = 0; r < ringCount; r++) {
    const [y, rx, rz, zOff = 0] = rings[r];
    const v = Math.abs(y - yMin) / ySpan;
    for (let s = 0; s <= radialSegments; s++) {
      const u = s / radialSegments;
      const theta = u * Math.PI * 2;
      const x = Math.sin(theta) * rx;
      const z = Math.cos(theta) * rz + zOff;
      positions.push(x, y, z);
      uvs.push(u, v);
    }
  }

  for (let r = 0; r < ringCount - 1; r++) {
    for (let s = 0; s < radialSegments; s++) {
      const a = r * cols + s;
      const b = a + 1;
      const c = (r + 1) * cols + s;
      const d = c + 1;
      if (yMax >= yMin) {
        indices.push(a, b, d, a, d, c);
      } else {
        indices.push(a, d, b, a, c, d);
      }
    }
  }

  if (capBottom) {
    const [y0, , , zOff0 = 0] = rings[0];
    const centerIdx = positions.length / 3;
    positions.push(0, y0, zOff0);
    uvs.push(0.5, 0);
    for (let s = 0; s < radialSegments; s++) {
      if (yMax >= yMin) {
        indices.push(centerIdx, s + 1, s);
      } else {
        indices.push(centerIdx, s, s + 1);
      }
    }
  }

  if (capTop) {
    const lastStart = (ringCount - 1) * cols;
    const [yN, , , zOffN = 0] = rings[ringCount - 1];
    const centerIdx = positions.length / 3;
    positions.push(0, yN, zOffN);
    uvs.push(0.5, 1);
    for (let s = 0; s < radialSegments; s++) {
      if (yMax >= yMin) {
        indices.push(centerIdx, lastStart + s, lastStart + s + 1);
      } else {
        indices.push(centerIdx, lastStart + s + 1, lastStart + s);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a fitted athletic charcoal tank top with a true U-scoop front neckline
 * so bare collarbone/upper-chest skin sits seamlessly above it with zero clipping.
 */
function createScoopTankGeometry(): THREE.BufferGeometry {
  const rings: Array<[number, number, number, number]> = [
    [-0.015, 0.156, 0.103, 0.001], // tucked into belt
    [0.090, 0.159, 0.107, 0.003], // tapered waist
    [0.195, 0.175, 0.118, 0.006], // lower ribcage
    [0.305, 0.192, 0.125, 0.008], // athletic pecs
    [0.385, 0.188, 0.118, 0.005], // upper chest
    [0.445, 0.168, 0.098, -0.004], // shoulder / back top line
  ];

  const radialSegments = 32;
  const ringCount = rings.length;
  const cols = radialSegments + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r < ringCount; r++) {
    const [baseY, rx, rz, zOff] = rings[r];
    const v = r / (ringCount - 1);
    for (let s = 0; s <= radialSegments; s++) {
      const u = s / radialSegments;
      const theta = u * Math.PI * 2; // 0 = front center (+Z)
      const angleFromFront = Math.min(theta, Math.PI * 2 - theta);

      let y = baseY;
      let localRz = rz;
      let localZOff = zOff;
      // Carve a smooth U-scoop neckline into the upper two rings on the front chest
      // while matching the forward pectoral contour so it never dips inside chest skin
      if (r >= ringCount - 2 && angleFromFront < 0.92) {
        const t = angleFromFront / 0.92;
        const scoop = Math.cos(t * Math.PI * 0.5);
        const s2 = scoop * scoop;
        const drop = r === ringCount - 1 ? 0.097 : 0.047;
        y -= s2 * drop;
        if (r === ringCount - 1) {
          localRz += s2 * 0.024;
          localZOff += s2 * 0.009;
        } else {
          localRz += s2 * 0.006;
        }
      }

      const x = Math.sin(theta) * rx;
      const z = Math.cos(theta) * localRz + localZOff;
      positions.push(x, y, z);
      uvs.push(u, v);
    }
  }

  for (let r = 0; r < ringCount - 1; r++) {
    for (let s = 0; s < radialSegments; s++) {
      const a = r * cols + s;
      const b = a + 1;
      const c = (r + 1) * cols + s;
      const d = c + 1;
      indices.push(a, b, d, a, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a thick curved open-front camp-collar overshirt shell wrapping cleanly
 * over the shoulders and torso with zero floating shoulder gaps.
 */
function createOpenShirtGeometry(): THREE.BufferGeometry {
  // Profile from hem (bottom) to seamless shoulder yoke (top): [y, rx, rz, zOff, openHalfAngle]
  const rings: Array<[number, number, number, number, number]> = [
    [-0.065, 0.194, 0.134, -0.002, 0.44], // relaxed natural hem below belt
    [0.020, 0.188, 0.130, -0.002, 0.42],
    [0.120, 0.186, 0.128, -0.002, 0.40],
    [0.240, 0.194, 0.134, 0.000, 0.37],
    [0.340, 0.200, 0.135, -0.002, 0.41],
    [0.404, 0.190, 0.120, -0.005, 0.50], // natural sloped upper-chest to deltoid
    [0.444, 0.156, 0.098, -0.007, 0.58], // smooth trapezius shoulder slope (zero boxy shelf!)
    [0.464, 0.098, 0.082, -0.008, 0.66], // closes smoothly inward right to neck collar
  ];

  const thickness = 0.011;
  const arcSegments = 28;
  const ringCount = rings.length;
  const cols = arcSegments + 1;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let layer = 0; layer < 2; layer++) {
    const dr = layer === 0 ? 0 : -thickness;
    for (let r = 0; r < ringCount; r++) {
      const [y, rx, rz, zOff, openHalf] = rings[r];
      const v = Math.min(1, r / (ringCount - 2));
      const startAngle = openHalf;
      const endAngle = Math.PI * 2 - openHalf;
      for (let s = 0; s <= arcSegments; s++) {
        const t = s / arcSegments;
        const theta = startAngle + t * (endAngle - startAngle);
        const hemCurve = r === 0 ? -Math.cos(theta) * 0.016 : 0;
        const x = Math.sin(theta) * (rx + dr);
        const z = Math.cos(theta) * (rz + dr) + zOff;
        positions.push(x, y + hemCurve, z);
        uvs.push(t, v);
      }
    }
  }

  const layerStride = ringCount * cols;

  for (let r = 0; r < ringCount - 1; r++) {
    for (let s = 0; s < arcSegments; s++) {
      const a = r * cols + s;
      const b = a + 1;
      const c = (r + 1) * cols + s;
      const d = c + 1;
      indices.push(a, b, d, a, d, c);
    }
  }

  for (let r = 0; r < ringCount - 1; r++) {
    for (let s = 0; s < arcSegments; s++) {
      const a = layerStride + r * cols + s;
      const b = a + 1;
      const c = layerStride + (r + 1) * cols + s;
      const d = c + 1;
      indices.push(a, d, b, a, c, d);
    }
  }

  // Stitch left & right front placket vertical edges
  for (let r = 0; r < ringCount - 1; r++) {
    const o0 = r * cols;
    const o1 = (r + 1) * cols;
    const i0 = layerStride + r * cols;
    const i1 = layerStride + (r + 1) * cols;
    indices.push(o0, o1, i1, o0, i1, i0);

    const ro0 = r * cols + arcSegments;
    const ro1 = (r + 1) * cols + arcSegments;
    const ri0 = layerStride + r * cols + arcSegments;
    const ri1 = layerStride + (r + 1) * cols + arcSegments;
    indices.push(ro0, ri1, ro1, ro0, ri0, ri1);
  }

  // Stitch bottom hem and inner collar edge
  for (let s = 0; s < arcSegments; s++) {
    const bo0 = s;
    const bo1 = s + 1;
    const bi0 = layerStride + s;
    const bi1 = layerStride + s + 1;
    indices.push(bo0, bi1, bo1, bo0, bi0, bi1);

    const topOff = (ringCount - 1) * cols;
    const to0 = topOff + s;
    const to1 = topOff + s + 1;
    const ti0 = layerStride + topOff + s;
    const ti1 = layerStride + topOff + s + 1;
    indices.push(to0, to1, ti1, to0, ti1, ti0);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpting transform shared by the head mesh and its perfectly symmetrical back/side fade hair shell.
 */
function sculptHeadVertex(v: THREE.Vector3, out: THREE.Vector3): void {
  const nx = v.x / 0.114;
  const ny = v.y / 0.114;
  const nz = v.z / 0.114;

  let x = v.x * 0.86;
  let y = v.y * 1.13;
  let z = v.z * 0.96;

  // Symmetrical cranium fullness at upper back
  if (ny > 0.12 && nz < 0) {
    const backLift = Math.max(0, ny - 0.12) * Math.max(0, -nz);
    z -= backLift * 0.011;
    y += backLift * 0.005;
  }

  // Taper lower face into strong masculine jawline & defined chin
  if (ny < 0.0) {
    const lower = Math.min(1, -ny);
    const chinNarrow = Math.pow(lower, 1.35) * 0.24;
    x *= 1 - chinNarrow;

    const jawCorner =
      Math.exp(-Math.pow((ny + 0.48) / 0.25, 2)) *
      Math.exp(-Math.pow((Math.abs(nx) - 0.68) / 0.28, 2)) *
      Math.max(0, nz + 0.35);
    x += Math.sign(x) * jawCorner * 0.009;

    const chinMask =
      Math.max(0, nz - 0.2) *
      Math.exp(-Math.pow((ny + 0.78) / 0.28, 2)) *
      Math.exp(-Math.pow(nx / 0.38, 2));
    z += chinMask * 0.018;
    y -= chinMask * 0.010;
  }

  // Subtle brow ridge, orbital socket recess & athletic cheekbones
  if (nz > 0.45) {
    const frontMask = Math.min(1, (nz - 0.45) / 0.55);
    const brow = Math.exp(-Math.pow((ny - 0.16) / 0.14, 2)) * Math.exp(-Math.pow(nx / 0.65, 2));
    z += brow * frontMask * 0.007;

    const socket =
      Math.exp(-Math.pow((ny - 0.01) / 0.12, 2)) *
      (Math.exp(-Math.pow((nx - 0.34) / 0.18, 2)) + Math.exp(-Math.pow((nx + 0.34) / 0.18, 2)));
    z -= socket * frontMask * 0.0055;

    const cheek =
      Math.exp(-Math.pow((ny + 0.18) / 0.18, 2)) *
      (Math.exp(-Math.pow((nx - 0.50) / 0.22, 2)) + Math.exp(-Math.pow((nx + 0.50) / 0.22, 2)));
    z += cheek * frontMask * 0.0065;
    x += Math.sign(x) * cheek * frontMask * 0.004;
  }

  out.set(x, y, z);
}

/**
 * Creates a smooth sculpted athletic male head with UV seam at -Z and u=0.5 facing +Z.
 */
function createSculptedHeadGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.114, 36, 28);
  geo.rotateY(-Math.PI * 0.5);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const out = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    sculptHeadVertex(v, out);
    pos.setXYZ(i, out.x, out.y, out.z);
  }

  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a 100% symmetrical close-cropped tapered fade hair shell derived directly from
 * the sculpted skull so it hugs the ENTIRE back, sides & upper temples with zero poke-through.
 */
function createSymmetricalFadeHairShell(): THREE.BufferGeometry {
  const base = createSculptedHeadGeometry();
  const pos = base.attributes.position as THREE.BufferAttribute;
  const norm = base.attributes.normal as THREE.BufferAttribute;
  const uv = base.attributes.uv as THREE.BufferAttribute;
  const srcIndex = base.getIndex();

  const newPos: number[] = [];
  const newUvs: number[] = [];
  const newIndices: number[] = [];
  const keepVert = new Array<boolean>(pos.count).fill(false);

  const v = new THREE.Vector3();
  const n = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    n.fromBufferAttribute(norm, i);

    // Symmetrical hairline boundary in sculpted head space:
    // Front forehead edge raised slightly so tapered 3D fringe locks form a natural swept hairline
    const foreheadCut = 0.068 + 0.012 * Math.max(0, 1 - Math.abs(v.x) / 0.074);
    const isTop = v.y >= foreheadCut;
    const isSideFade = v.z <= 0.028 && v.y >= -0.012 && Math.abs(v.x) >= 0.052;
    const isBackFade = v.z <= -0.005 && v.y >= -0.056;

    const inHair = isTop || isSideFade || isBackFade;
    keepVert[i] = inHair;

    // Feather shell thickness smoothly down to ~0.0012m near the forehead/temple front edge
    // so there is zero rectangular step where hair meets forehead skin
    const frontProximity = v.z > 0.03 ? Math.max(0, 1 - (v.y - foreheadCut) / 0.028) : 0;
    const baseThick = v.y > 0.05 ? 0.0058 : v.y > 0.0 ? 0.0046 : 0.0034;
    const thickness = THREE.MathUtils.lerp(baseThick, 0.0012, THREE.MathUtils.clamp(frontProximity, 0, 1));
    newPos.push(v.x + n.x * thickness, v.y + n.y * thickness, v.z + n.z * thickness);
    newUvs.push(uv.getX(i), uv.getY(i));
  }

  if (srcIndex) {
    for (let i = 0; i < srcIndex.count; i += 3) {
      const a = srcIndex.getX(i);
      const b = srcIndex.getX(i + 1);
      const c = srcIndex.getX(i + 2);
      if (keepVert[a] && keepVert[b] && keepVert[c]) {
        newIndices.push(a, b, c);
      }
    }
  }

  base.dispose();

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(newPos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(newUvs, 2));
  geo.setIndex(newIndices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a closed flat-ribbon crossbody strap sweeping along a 3D closed curve
 * with outward-facing normals and zero protruding strap ends.
 */
function createClosedStrapRibbonGeometry(
  curve: THREE.CatmullRomCurve3,
  width: number,
  thickness: number,
  segments = 64,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const halfW = width * 0.5;
  const halfT = thickness * 0.5;
  const centerRef = new THREE.Vector3(0, 0.24, 0);

  const tangent = new THREE.Vector3();
  const outward = new THREE.Vector3();
  const side = new THREE.Vector3();
  const pt = new THREE.Vector3();

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    curve.getPointAt(t % 1, pt);
    curve.getTangentAt(t % 1, tangent).normalize();

    outward.copy(pt).sub(centerRef);
    outward.addScaledVector(tangent, -outward.dot(tangent));
    if (outward.lengthSq() < 1e-5) outward.set(0, 1, 0);
    outward.normalize();

    side.crossVectors(tangent, outward).normalize();

    const corners: Array<[number, number]> = [
      [-halfW, halfT],
      [halfW, halfT],
      [halfW, -halfT],
      [-halfW, -halfT],
    ];
    for (let c = 0; c < 4; c++) {
      const [sw, st] = corners[c];
      positions.push(
        pt.x + side.x * sw + outward.x * st,
        pt.y + side.y * sw + outward.y * st,
        pt.z + side.z * sw + outward.z * st,
      );
      uvs.push(c / 4, t * 6);
    }
  }

  for (let i = 0; i < segments; i++) {
    const base = i * 4;
    const next = (i + 1) * 4;
    for (let c = 0; c < 4; c++) {
      const cNext = (c + 1) % 4;
      const a = base + c;
      const b = base + cNext;
      const d = next + cNext;
      const e = next + c;
      indices.push(a, b, d, a, d, e);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// ---------------------------------------------------------------------------
// Procedural PBR Micro-Surface Bump & Roughness Texture Generators (Node-safe)
// ---------------------------------------------------------------------------

function createPbrCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  return [c, ctx];
}

function createSkinPoreBumpTexture(): THREE.CanvasTexture | null {
  const pair = createPbrCanvas(256);
  if (!pair) return null;
  const [c, ctx] = pair;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);

  let seed = 918273;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 4200; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const v = Math.floor(104 + rand() * 48);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x, y, 1.4, 1.4);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.needsUpdate = true;
  return tex;
}

function createLinenWeaveBumpTexture(): THREE.CanvasTexture | null {
  const pair = createPbrCanvas(256);
  if (!pair) return null;
  const [c, ctx] = pair;
  ctx.fillStyle = '#7e7e7e';
  ctx.fillRect(0, 0, 256, 256);

  // Authentic woven cotton-linen warp & weft threads with organic slub variation
  for (let y = 0; y < 256; y += 3) {
    const lum = y % 6 === 0 ? 156 : 112;
    ctx.fillStyle = `rgba(${lum},${lum},${lum},0.48)`;
    ctx.fillRect(0, y, 256, 1.5);
  }
  for (let x = 0; x < 256; x += 3) {
    const lum = x % 6 === 0 ? 164 : 108;
    ctx.fillStyle = `rgba(${lum},${lum},${lum},0.42)`;
    ctx.fillRect(x, 0, 1.5, 256);
  }
  // Subtle diagonal fabric crease variation
  ctx.strokeStyle = 'rgba(70,70,70,0.2)';
  ctx.lineWidth = 4;
  for (let i = -256; i < 512; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 120, 256);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  tex.needsUpdate = true;
  return tex;
}

function createRibbedCottonBumpTexture(): THREE.CanvasTexture | null {
  const pair = createPbrCanvas(128);
  if (!pair) return null;
  const [c, ctx] = pair;
  ctx.fillStyle = '#787878';
  ctx.fillRect(0, 0, 128, 128);
  for (let x = 0; x < 128; x += 4) {
    ctx.fillStyle = '#b4b4b4';
    ctx.fillRect(x, 0, 2, 128);
    ctx.fillStyle = '#4e4e4e';
    ctx.fillRect(x + 2, 0, 2, 128);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 2);
  tex.needsUpdate = true;
  return tex;
}

function createRipstopNylonMaps(): {
  albedo: THREE.CanvasTexture | null;
  bump: THREE.CanvasTexture | null;
} {
  const pair = createPbrCanvas(256);
  if (!pair) return { albedo: null, bump: null };
  const [c, ctx] = pair;
  ctx.fillStyle = PALETTE.bagDark;
  ctx.fillRect(0, 0, 256, 256);

  // Fine ballistic nylon grain
  for (let y = 0; y < 256; y += 2) {
    ctx.fillStyle = y % 4 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.06)';
    ctx.fillRect(0, y, 256, 1);
  }
  // Ripstop grid reinforcement threads
  ctx.strokeStyle = 'rgba(255,255,255,0.075)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 256; i += 16) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 256);
    ctx.moveTo(0, i);
    ctx.lineTo(256, i);
    ctx.stroke();
  }
  const albedo = new THREE.CanvasTexture(c);
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.repeat.set(3, 3);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.needsUpdate = true;

  const bPair = createPbrCanvas(256);
  let bump: THREE.CanvasTexture | null = null;
  if (bPair) {
    const [bc, bctx] = bPair;
    bctx.fillStyle = '#787878';
    bctx.fillRect(0, 0, 256, 256);
    bctx.strokeStyle = '#c2c2c2';
    bctx.lineWidth = 1.6;
    for (let i = 0; i < 256; i += 16) {
      bctx.beginPath();
      bctx.moveTo(i, 0);
      bctx.lineTo(i, 256);
      bctx.moveTo(0, i);
      bctx.lineTo(256, i);
      bctx.stroke();
    }
    bump = new THREE.CanvasTexture(bc);
    bump.wrapS = THREE.RepeatWrapping;
    bump.wrapT = THREE.RepeatWrapping;
    bump.repeat.set(3, 3);
    bump.needsUpdate = true;
  }
  return { albedo, bump };
}

function createTwillBumpTexture(): THREE.CanvasTexture | null {
  const pair = createPbrCanvas(256);
  if (!pair) return null;
  const [c, ctx] = pair;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = '#a8a8a8';
  ctx.lineWidth = 1.6;
  for (let i = -256; i < 512; i += 5) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 128, 256);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.needsUpdate = true;
  return tex;
}

function createLeatherGrainBumpTexture(): THREE.CanvasTexture | null {
  const pair = createPbrCanvas(256);
  if (!pair) return null;
  const [c, ctx] = pair;
  ctx.fillStyle = '#828282';
  ctx.fillRect(0, 0, 256, 256);

  let seed = 4451;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 1600; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const r = 1.5 + rand() * 2.4;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(175,175,175,0.35)' : 'rgba(85,85,85,0.35)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------------------
// High-Res Procedural PBR Canvas Textures (Authentic Photographic Tones)
// ---------------------------------------------------------------------------

function createTropicalShirtTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 1024;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = PALETTE.linenBase;
  ctx.fillRect(0, 0, size, size);

  // Fine woven cotton-linen cross-slub grain
  ctx.fillStyle = 'rgba(94, 78, 58, 0.08)';
  for (let y = 0; y < size; y += 3) {
    ctx.fillRect(0, y, size, 1);
  }
  ctx.fillStyle = 'rgba(94, 78, 58, 0.06)';
  for (let x = 0; x < size; x += 5) {
    ctx.fillRect(x, 0, 1, size);
  }

  // Subtle fabric fold / hem AO shading
  const hemGrad = ctx.createLinearGradient(0, 0, 0, size);
  hemGrad.addColorStop(0, 'rgba(68, 56, 42, 0.14)');
  hemGrad.addColorStop(0.14, 'rgba(68, 56, 42, 0.0)');
  hemGrad.addColorStop(0.84, 'rgba(68, 56, 42, 0.0)');
  hemGrad.addColorStop(1, 'rgba(68, 56, 42, 0.16)');
  ctx.fillStyle = hemGrad;
  ctx.fillRect(0, 0, size, size);

  const drawVerticalWeaveBand = (cx: number, yStart: number, height: number, bandW = 44) => {
    ctx.save();
    ctx.globalAlpha = 0.82;
    const half = bandW * 0.5;
    ctx.strokeStyle = PALETTE.terracotta;
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(cx - half, yStart);
    ctx.lineTo(cx - half, yStart + height);
    ctx.moveTo(cx + half, yStart);
    ctx.lineTo(cx + half, yStart + height);
    ctx.stroke();

    ctx.strokeStyle = PALETTE.brass;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(cx - half + 6, yStart);
    ctx.lineTo(cx - half + 6, yStart + height);
    ctx.moveTo(cx + half - 6, yStart);
    ctx.lineTo(cx + half - 6, yStart + height);
    ctx.stroke();

    const step = 38;
    for (let y = yStart + 20; y < yStart + height - 16; y += step) {
      ctx.fillStyle = PALETTE.terracotta;
      ctx.beginPath();
      ctx.moveTo(cx, y - 14);
      ctx.lineTo(cx + 13, y);
      ctx.lineTo(cx, y + 14);
      ctx.lineTo(cx - 13, y);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = PALETTE.linenBase;
      ctx.beginPath();
      ctx.moveTo(cx, y - 8);
      ctx.lineTo(cx + 7.5, y);
      ctx.lineTo(cx, y + 8);
      ctx.lineTo(cx - 7.5, y);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = PALETTE.brass;
      ctx.beginPath();
      ctx.arc(cx, y, 3.4, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = PALETTE.brass;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(cx - 12, y - 18);
      ctx.lineTo(cx, y - 24);
      ctx.lineTo(cx + 12, y - 18);
      ctx.stroke();
    }
    ctx.restore();
  };

  const drawHorizontalWeaveBand = (xStart: number, cy: number, width: number, bandH = 36) => {
    ctx.save();
    ctx.globalAlpha = 0.82;
    const half = bandH * 0.5;
    ctx.strokeStyle = PALETTE.terracotta;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(xStart, cy - half);
    ctx.lineTo(xStart + width, cy - half);
    ctx.moveTo(xStart, cy + half);
    ctx.lineTo(xStart + width, cy + half);
    ctx.stroke();

    ctx.strokeStyle = PALETTE.brass;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(xStart, cy - half + 5);
    ctx.lineTo(xStart + width, cy - half + 5);
    ctx.moveTo(xStart, cy + half - 5);
    ctx.lineTo(xStart + width, cy + half - 5);
    ctx.stroke();

    for (let x = xStart + 18; x < xStart + width - 14; x += 30) {
      ctx.fillStyle = PALETTE.brass;
      ctx.beginPath();
      ctx.moveTo(x, cy - 11);
      ctx.lineTo(x + 11, cy);
      ctx.lineTo(x, cy + 11);
      ctx.lineTo(x - 11, cy);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = PALETTE.terracotta;
      ctx.beginPath();
      ctx.arc(x, cy, 4.0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  };

  drawVerticalWeaveBand(92, 160, 740, 44);
  drawVerticalWeaveBand(932, 160, 740, 44);
  drawVerticalWeaveBand(512, 120, 430, 48);

  drawHorizontalWeaveBand(445, 790, 150, 34);
  drawHorizontalWeaveBand(455, 620, 130, 32);
  drawHorizontalWeaveBand(250, 145, 135, 32);
  drawHorizontalWeaveBand(640, 145, 135, 32);

  const drawPalm = (px: number, py: number, scale: number, lean = 0.16) => {
    ctx.save();
    ctx.globalAlpha = 0.78;
    ctx.translate(px, py);
    ctx.scale(scale, scale);

    ctx.strokeStyle = PALETTE.tealDeep;
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 68);
    ctx.quadraticCurveTo(lean * 38, 16, lean * 18, -36);
    ctx.stroke();

    ctx.strokeStyle = PALETTE.teal;
    ctx.lineWidth = 6.5;
    ctx.beginPath();
    ctx.moveTo(0, 64);
    ctx.quadraticCurveTo(lean * 36, 16, lean * 18, -36);
    ctx.stroke();

    const cx = lean * 18;
    const cy = -36;
    const fronds: Array<[number, number, number]> = [
      [-2.85, 76, 1],
      [-2.35, 84, 1],
      [-1.78, 72, 1],
      [-1.18, 74, -1],
      [-0.65, 84, -1],
      [-0.18, 76, -1],
      [0.32, 62, -1],
      [2.85, 58, 1],
    ];

    for (const [angle, len, droopSign] of fronds) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angle);

      ctx.strokeStyle = PALETTE.tealDeep;
      ctx.lineWidth = 3.0;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(len * 0.5, -14 * droopSign, len, 10 * droopSign);
      ctx.stroke();

      ctx.fillStyle = PALETTE.teal;
      const steps = 11;
      for (let i = 2; i <= steps; i++) {
        const f = i / steps;
        const bx = f * len;
        const by = 2 * (1 - f) * f * (-14 * droopSign) + f * f * (10 * droopSign);
        const leafLen = Math.sin(f * Math.PI) * 24 + 6;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + 7, by + leafLen * droopSign);
        ctx.lineTo(bx - 3, by + leafLen * 0.72 * droopSign);
        ctx.closePath();
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + 5, by - leafLen * 0.45 * droopSign);
        ctx.lineTo(bx - 2, by - leafLen * 0.3 * droopSign);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();
  };

  drawPalm(195, 295, 1.38, 0.22);
  drawPalm(828, 295, 1.38, -0.22);
  drawPalm(185, 765, 1.32, 0.16);
  drawPalm(842, 765, 1.32, -0.16);
  drawPalm(375, 275, 1.5, -0.18);
  drawPalm(665, 315, 1.45, 0.2);
  drawPalm(645, 745, 1.48, -0.16);
  drawPalm(355, 735, 1.36, 0.18);
  drawPalm(290, 520, 1.15, 0.15);
  drawPalm(735, 525, 1.15, -0.15);

  const stars: Array<[number, number, string, number]> = [
    [130, 505, PALETTE.brass, 14],
    [890, 505, PALETTE.brass, 14],
    [425, 465, PALETTE.teal, 13],
    [595, 485, PALETTE.terracotta, 13],
    [465, 690, PALETTE.terracotta, 12],
    [560, 235, PALETTE.brass, 13],
    [255, 195, PALETTE.terracotta, 11],
    [765, 195, PALETTE.brass, 11],
    [285, 865, PALETTE.brass, 12],
    [735, 865, PALETTE.terracotta, 12],
  ];
  for (const [sx, sy, col, rad] of stars) {
    ctx.save();
    ctx.globalAlpha = 0.72;
    ctx.translate(sx, sy);
    ctx.fillStyle = col;
    for (let k = 0; k < 8; k++) {
      ctx.rotate(Math.PI / 4);
      ctx.beginPath();
      ctx.moveTo(0, -rad);
      ctx.lineTo(rad * 0.22, -rad * 0.22);
      ctx.lineTo(0, 0);
      ctx.lineTo(-rad * 0.22, -rad * 0.22);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // Softly blend fine linen weave over printed dye so print reads as dyed fabric, not stickers
  ctx.fillStyle = 'rgba(221, 212, 195, 0.12)';
  for (let y = 0; y < size; y += 6) {
    ctx.fillRect(0, y, size, 1.5);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createFaceTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  // Base realistic warm Filipino moreno skin gradient
  const skinGrad = ctx.createLinearGradient(0, 0, 0, size);
  skinGrad.addColorStop(0.0, '#b57b53');
  skinGrad.addColorStop(0.38, '#c68b62');
  skinGrad.addColorStop(0.58, '#b87d55');
  skinGrad.addColorStop(0.82, '#a46a44');
  skinGrad.addColorStop(1.0, '#8d5736');
  ctx.fillStyle = skinGrad;
  ctx.fillRect(0, 0, size, size);

  // Subtle organic skin pore / complexion micro-variation
  let poreSeed = 7711;
  const poreRand = () => {
    poreSeed = (poreSeed * 1664525 + 1013904223) >>> 0;
    return poreSeed / 4294967296;
  };
  for (let i = 0; i < 1800; i++) {
    const px = poreRand() * size;
    const py = 175 + poreRand() * 240;
    ctx.fillStyle = poreRand() > 0.5 ? 'rgba(220,165,125,0.06)' : 'rgba(95,52,28,0.07)';
    ctx.fillRect(px, py, 1.5, 1.5);
  }

  // 100% symmetrical dark hairline fade around top, sides, temples & entire back down to nape
  const drawHairFade = () => {
    // Top crown scalp dark hair
    const topGrad = ctx.createLinearGradient(0, 0, 0, 190);
    topGrad.addColorStop(0, '#1c1511');
    topGrad.addColorStop(0.80, '#211914');
    topGrad.addColorStop(0.94, 'rgba(33, 25, 20, 0.52)');
    topGrad.addColorStop(1, 'rgba(33, 25, 20, 0)');
    ctx.fillStyle = topGrad;
    ctx.fillRect(0, 0, size, 190);

    // Symmetrical back & side buzz-fade wrapping cleanly all the way down to nape (y=360)
    for (const [x0, x1] of [
      [0, 174],
      [338, 512],
    ]) {
      const fadeGrad = ctx.createLinearGradient(0, 140, 0, 370);
      fadeGrad.addColorStop(0.0, '#1e1612');
      fadeGrad.addColorStop(0.58, '#281f1a');
      fadeGrad.addColorStop(0.82, 'rgba(48, 36, 28, 0.58)');
      fadeGrad.addColorStop(0.95, 'rgba(72, 52, 38, 0.18)');
      fadeGrad.addColorStop(1.0, 'rgba(72, 52, 38, 0)');
      ctx.fillStyle = fadeGrad;
      ctx.fillRect(x0, 140, x1 - x0, 230);
    }

    // Crisp sideburn taper right ahead of ears (softened & symmetrical at x=174..190 and x=322..338)
    for (const sx of [180, 332]) {
      const sbGrad = ctx.createLinearGradient(0, 200, 0, 305);
      sbGrad.addColorStop(0, 'rgba(38, 28, 22, 0.62)');
      sbGrad.addColorStop(0.65, 'rgba(54, 40, 31, 0.24)');
      sbGrad.addColorStop(1, 'rgba(54, 40, 31, 0)');
      ctx.fillStyle = sbGrad;
      ctx.fillRect(sx - 5, 200, 10, 105);
    }

    // Soft feathered forehead hairline curve (natural photographic skin tone)
    const foreheadGrad = ctx.createRadialGradient(256, 210, 22, 256, 198, 86);
    foreheadGrad.addColorStop(0, '#c78c63');
    foreheadGrad.addColorStop(0.68, '#be8259');
    foreheadGrad.addColorStop(0.86, 'rgba(186, 128, 88, 0.65)');
    foreheadGrad.addColorStop(1, 'rgba(186, 128, 88, 0)');
    ctx.fillStyle = foreheadGrad;
    ctx.beginPath();
    ctx.ellipse(256, 196, 68, 38, 0, 0, Math.PI * 2);
    ctx.fill();
  };
  drawHairFade();

  const drawRadialTone = (x: number, y: number, rx: number, ry: number, color: string) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, 1, 0, 0, rx);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  // Stronger sculpted masculine brow, cheekbone & jawline shading (holds crisp under ACESFilmic!)
  drawRadialTone(204, 294, 26, 20, 'rgba(165, 88, 58, 0.22)');
  drawRadialTone(308, 294, 26, 20, 'rgba(165, 88, 58, 0.22)');
  drawRadialTone(196, 326, 28, 20, 'rgba(84, 46, 26, 0.30)');
  drawRadialTone(316, 326, 28, 20, 'rgba(84, 46, 26, 0.30)');
  // Forehead brow-bone warm highlight & subtle temple contour
  drawRadialTone(256, 205, 42, 16, 'rgba(244, 198, 158, 0.26)');
  drawRadialTone(224, 248, 26, 16, 'rgba(92, 52, 32, 0.36)');
  drawRadialTone(288, 248, 26, 16, 'rgba(92, 52, 32, 0.36)');

  // Subtle, even groomed athletic 5-o'clock stubble across jaw, chin & upper lip (zero blotchy chin patch!)
  drawRadialTone(256, 362, 58, 34, 'rgba(46, 32, 24, 0.14)');
  drawRadialTone(220, 352, 26, 22, 'rgba(46, 32, 24, 0.11)');
  drawRadialTone(292, 352, 26, 22, 'rgba(46, 32, 24, 0.11)');
  drawRadialTone(256, 323, 25, 8.5, 'rgba(46, 32, 24, 0.13)'); // subtle mustache shadow

  // Fine, even micro-stippled stubble texture (soft & groomed like concept portrait)
  ctx.fillStyle = 'rgba(38, 25, 18, 0.14)';
  let seed = 2026;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 620; i++) {
    const angle = nextRand() * Math.PI * 2;
    const dist = Math.sqrt(nextRand());
    const sx = 256 + Math.cos(angle) * dist * 54;
    const sy = 356 + Math.sin(angle) * dist * 32;
    if (Math.abs(sx - 256) < 22 && Math.abs(sy - 336) < 9.5) continue;
    ctx.fillRect(sx, sy, 1.1, 1.1);
  }

  // Bolder, thicker dark-espresso masculine eyebrows (matching concept portraits!)
  const drawBrow = (dir: -1 | 1) => {
    ctx.save();
    ctx.fillStyle = '#170f0b';
    ctx.beginPath();
    ctx.moveTo(256 + dir * 10, 224);
    ctx.quadraticCurveTo(256 + dir * 29, 215, 256 + dir * 51, 224);
    ctx.lineTo(256 + dir * 48, 234);
    ctx.quadraticCurveTo(256 + dir * 28, 226, 256 + dir * 11, 235);
    ctx.closePath();
    ctx.fill();

    // Crisp brow-ridge shadow right below inner brow
    ctx.strokeStyle = 'rgba(72, 38, 22, 0.38)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(256 + dir * 12, 237);
    ctx.quadraticCurveTo(256 + dir * 28, 232, 256 + dir * 45, 237);
    ctx.stroke();
    ctx.restore();
  };
  drawBrow(-1);
  drawBrow(1);

  // Larger, sharper expressive eyes with crisp ink upper lash lines & warm dark-brown irises
  for (const dir of [-1, 1] as const) {
    const ex = 256 + dir * 30.5;
    const ey = 252;

    // Distinct upper eyelid fold
    ctx.strokeStyle = 'rgba(54, 28, 16, 0.72)';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(ex - 16 * dir, ey - 8);
    ctx.quadraticCurveTo(ex, ey - 15, ex + 17 * dir, ey - 6);
    ctx.stroke();

    // Almond sclera
    ctx.fillStyle = '#f8f2ec';
    ctx.beginPath();
    ctx.moveTo(ex - 16.5, ey + 0.5);
    ctx.quadraticCurveTo(ex, ey - 9.8, ex + 16.5, ey + 0.5);
    ctx.quadraticCurveTo(ex, ey + 8.2, ex - 16.5, ey + 0.5);
    ctx.closePath();
    ctx.fill();

    ctx.save();
    ctx.clip();
    // Rich dark-brown iris
    ctx.fillStyle = '#24130b';
    ctx.beginPath();
    ctx.arc(ex, ey, 7.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#53301c';
    ctx.beginPath();
    ctx.arc(ex, ey + 0.9, 5.2, 0, Math.PI * 2);
    ctx.fill();

    // Deep pupil
    ctx.fillStyle = '#0e0704';
    ctx.beginPath();
    ctx.arc(ex, ey, 3.2, 0, Math.PI * 2);
    ctx.fill();

    // Crisp dual white catchlights
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(ex - 2.3, ey - 2.2, 2.0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(ex + 2.4, ey + 1.8, 1.0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Natural dark upper lash rim & subtle lower lid shading (zero cartoon ink lines)
    ctx.strokeStyle = 'rgba(28, 17, 12, 0.78)';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ex - 16.5, ey + 0.5);
    ctx.quadraticCurveTo(ex, ey - 10.0, ex + 16.5, ey + 0.5);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(68, 38, 24, 0.42)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(ex - 13.5, ey + 2.2);
    ctx.quadraticCurveTo(ex, ey + 8.5, ex + 13.5, ey + 2.2);
    ctx.stroke();
  }

  // Sculpted nose bridge highlight, side contours & nostrils
  const noseHighlight = ctx.createLinearGradient(256, 244, 256, 302);
  noseHighlight.addColorStop(0, 'rgba(248, 208, 170, 0.42)');
  noseHighlight.addColorStop(0.75, 'rgba(248, 208, 170, 0.52)');
  noseHighlight.addColorStop(1, 'rgba(248, 208, 170, 0.0)');
  ctx.strokeStyle = noseHighlight;
  ctx.lineWidth = 6.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(256, 247);
  ctx.lineTo(256, 298);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(84, 46, 26, 0.52)';
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.moveTo(248, 252);
  ctx.lineTo(245, 297);
  ctx.moveTo(264, 252);
  ctx.lineTo(267, 297);
  ctx.stroke();

  // Under-nose shadow & nostrils
  drawRadialTone(256, 307, 16, 6, 'rgba(72, 36, 20, 0.36)');
  ctx.fillStyle = 'rgba(58, 28, 16, 0.62)';
  ctx.beginPath();
  ctx.ellipse(248, 303, 4.6, 2.5, 0.22, 0, Math.PI * 2);
  ctx.ellipse(264, 303, 4.6, 2.5, -0.22, 0, Math.PI * 2);
  ctx.fill();

  // Confident sculpted lips with crisp dark parting line & subtle half-smile
  ctx.fillStyle = '#8e4d39';
  ctx.beginPath();
  ctx.moveTo(232, 336);
  ctx.quadraticCurveTo(245, 328, 256, 331.5);
  ctx.quadraticCurveTo(267, 328, 280, 335);
  ctx.quadraticCurveTo(256, 339.5, 232, 336);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#ac674f';
  ctx.beginPath();
  ctx.moveTo(234, 336.5);
  ctx.quadraticCurveTo(256, 348.5, 278, 335.5);
  ctx.quadraticCurveTo(256, 339.5, 234, 336.5);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(244, 200, 174, 0.32)';
  ctx.beginPath();
  ctx.ellipse(256, 341, 9.5, 2.4, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(72, 36, 24, 0.65)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(231, 336);
  ctx.quadraticCurveTo(256, 340.5, 281, 334.5);
  ctx.stroke();

  // Natural subtle under-lip cleft shadow
  drawRadialTone(256, 352, 14, 5.5, 'rgba(66, 34, 20, 0.26)');

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createCargoPantsTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = PALETTE.olive;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(32, 36, 25, 0.08)';
  ctx.lineWidth = 1.2;
  for (let i = -size; i < size * 2; i += 8) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + size * 0.5, size);
    ctx.stroke();
  }

  const creases: Array<[number, number, number, number, string]> = [
    [60, 240, 450, 262, 'rgba(35, 39, 28, 0.24)'],
    [70, 252, 440, 274, 'rgba(130, 138, 108, 0.15)'],
    [50, 390, 460, 410, 'rgba(35, 39, 28, 0.22)'],
    [80, 110, 430, 130, 'rgba(35, 39, 28, 0.16)'],
  ];
  for (const [x1, y1, x2, y2, col] of creases) {
    ctx.strokeStyle = col;
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.quadraticCurveTo((x1 + x2) * 0.5, (y1 + y2) * 0.5 + 14, x2, y2);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(30, 34, 24, 0.32)';
  ctx.lineWidth = 2.2;
  ctx.setLineDash([6, 4]);
  for (const sx of [126, 132, 380, 386]) {
    ctx.beginPath();
    ctx.moveTo(sx, 0);
    ctx.lineTo(sx, size);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  const cuffGrad = ctx.createLinearGradient(0, size - 48, 0, size);
  cuffGrad.addColorStop(0, 'rgba(28, 32, 22, 0)');
  cuffGrad.addColorStop(1, 'rgba(28, 32, 22, 0.26)');
  ctx.fillStyle = cuffGrad;
  ctx.fillRect(0, size - 48, size, 48);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createTankTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = PALETTE.charcoal;
  ctx.fillRect(0, 0, 256, 256);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
  for (let x = 0; x < 256; x += 4) {
    ctx.fillRect(x, 0, 1.5, 256);
  }
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.06)');
  grad.addColorStop(0.45, 'rgba(0, 0, 0, 0.0)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.16)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createHairTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = PALETTE.hairDark;
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 180; i++) {
    const x = (i / 180) * 256;
    ctx.strokeStyle = i % 3 === 0 ? 'rgba(84, 62, 48, 0.36)' : 'rgba(10, 7, 6, 0.56)';
    ctx.lineWidth = i % 3 === 0 ? 1.5 : 2.2;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.quadraticCurveTo(x + Math.sin(i * 0.4) * 8, 128, x + 6, 256);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------------------
// Main Sculpted Protagonist Rig Builder
// ---------------------------------------------------------------------------

export function createProtagonistRig(): ProtagonistRig {
  const root = new THREE.Group();
  const textures: THREE.Texture[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const shirtTex = createTropicalShirtTexture();
  if (shirtTex) textures.push(shirtTex);
  const faceTex = createFaceTexture();
  if (faceTex) textures.push(faceTex);
  const cargoTex = createCargoPantsTexture();
  if (cargoTex) textures.push(cargoTex);
  const tankTex = createTankTexture();
  if (tankTex) textures.push(tankTex);
  const hairTex = createHairTexture();
  if (hairTex) textures.push(hairTex);

  const skinBumpTex = createSkinPoreBumpTexture();
  if (skinBumpTex) textures.push(skinBumpTex);
  const linenBumpTex = createLinenWeaveBumpTexture();
  if (linenBumpTex) textures.push(linenBumpTex);
  const ribBumpTex = createRibbedCottonBumpTexture();
  if (ribBumpTex) textures.push(ribBumpTex);
  const twillBumpTex = createTwillBumpTexture();
  if (twillBumpTex) textures.push(twillBumpTex);
  const ripstopMaps = createRipstopNylonMaps();
  if (ripstopMaps.albedo) textures.push(ripstopMaps.albedo);
  if (ripstopMaps.bump) textures.push(ripstopMaps.bump);
  const leatherBumpTex = createLeatherGrainBumpTexture();
  if (leatherBumpTex) textures.push(leatherBumpTex);

  // Realistic PBR Materials (ZERO cartoon BackSide ink outlines anywhere!)
  const skinMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: PALETTE.skinMid,
      roughness: 0.48,
      metalness: 0.0,
      bumpMap: skinBumpTex ?? undefined,
      bumpScale: 0.0018,
      sheen: 0.18,
      sheenRoughness: 0.65,
      sheenColor: new THREE.Color('#cf734e'),
    }),
  );
  const faceMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      map: faceTex ?? undefined,
      roughness: 0.46,
      metalness: 0.0,
      bumpMap: skinBumpTex ?? undefined,
      bumpScale: 0.0014,
      sheen: 0.16,
      sheenRoughness: 0.65,
      sheenColor: new THREE.Color('#cf734e'),
    }),
  );
  const hairMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: hairTex ? '#ffffff' : PALETTE.hairDark,
      map: hairTex ?? undefined,
      bumpMap: hairTex ?? undefined,
      bumpScale: 0.0035,
      roughness: 0.52,
      metalness: 0.06,
    }),
  );
  const tankMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: tankTex ? '#ffffff' : PALETTE.charcoal,
      map: tankTex ?? undefined,
      bumpMap: ribBumpTex ?? undefined,
      bumpScale: 0.0035,
      roughness: 0.88,
      metalness: 0.0,
    }),
  );
  const shirtMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: shirtTex ? '#ffffff' : PALETTE.linenBase,
      map: shirtTex ?? undefined,
      bumpMap: linenBumpTex ?? undefined,
      bumpScale: 0.0042,
      roughness: 0.86,
      metalness: 0.0,
      sheen: 0.26,
      sheenRoughness: 0.85,
      sheenColor: new THREE.Color('#eee6d8'),
    }),
  );
  const cargoMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: cargoTex ? '#ffffff' : PALETTE.olive,
      map: cargoTex ?? undefined,
      bumpMap: twillBumpTex ?? undefined,
      bumpScale: 0.004,
      roughness: 0.88,
      metalness: 0.0,
    }),
  );
  const cargoTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: PALETTE.oliveDark,
      bumpMap: twillBumpTex ?? undefined,
      bumpScale: 0.0035,
      roughness: 0.9,
      metalness: 0.0,
    }),
  );
  // Matte ripstop tactical ballistic nylon for crossbody sling bag & belt
  const bagMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: ripstopMaps.albedo ? '#ffffff' : PALETTE.bagDark,
      map: ripstopMaps.albedo ?? undefined,
      bumpMap: ripstopMaps.bump ?? undefined,
      bumpScale: 0.0045,
      roughness: 0.78,
      metalness: 0.04,
    }),
  );
  const bagPanelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: PALETTE.bagAccent,
      bumpMap: ripstopMaps.bump ?? undefined,
      bumpScale: 0.0038,
      roughness: 0.74,
      metalness: 0.06,
    }),
  );
  const goldMat = trackMat(
    new THREE.MeshStandardMaterial({ color: PALETTE.goldWorn, metalness: 0.94, roughness: 0.2 }),
  );
  const silverMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#cfd8e2', metalness: 0.94, roughness: 0.22 }),
  );
  const gunmetalMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#454c56', metalness: 0.88, roughness: 0.28 }),
  );
  const sneakerMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: PALETTE.sneakerLeather,
      bumpMap: leatherBumpTex ?? undefined,
      bumpScale: 0.0032,
      roughness: 0.54,
      metalness: 0.02,
    }),
  );
  const coralMat = trackMat(
    new THREE.MeshStandardMaterial({ color: PALETTE.terracotta, roughness: 0.72, metalness: 0.0 }),
  );
  const goldAccentMat = trackMat(
    new THREE.MeshStandardMaterial({ color: PALETTE.brass, roughness: 0.64, metalness: 0.08 }),
  );
  const midsoleMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#ccc4b4', roughness: 0.78, metalness: 0.0 }),
  );
  const outsoleMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#8e816f', roughness: 0.92, metalness: 0.0 }),
  );
  const glassesFrameMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: '#111317',
      roughness: 0.18,
      metalness: 0.12,
      clearcoat: 0.85,
      clearcoatRoughness: 0.1,
    }),
  );
  const glassesLensMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: '#081018',
      roughness: 0.04,
      metalness: 0.35,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      reflectivity: 1.0,
    }),
  );
  const braceletLightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#633c22',
      bumpMap: leatherBumpTex ?? undefined,
      bumpScale: 0.003,
      roughness: 0.56,
      metalness: 0.02,
    }),
  );
  const braceletDarkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#3c2414',
      bumpMap: leatherBumpTex ?? undefined,
      bumpScale: 0.003,
      roughness: 0.62,
      metalness: 0.02,
    }),
  );

  // Clean PBR mesh helpers (zero cartoon BackSide ink outline shells)
  const addOutlinedMesh = (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    _unusedThickness = 0,
    castShadow = true,
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(trackGeo(geo), mat);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  const addOutlinedLimb = (
    parent: THREE.Object3D,
    rings: Array<[number, number, number, number?]>,
    radialSegments: number,
    mat: THREE.Material,
    _unusedThickness = 0,
  ): THREE.Mesh => {
    const solidGeo = createLoftedGeometry(rings, radialSegments, true, true);
    const mesh = new THREE.Mesh(trackGeo(solidGeo), mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  // =========================================================================
  // 1. PELVIS, BELT & WAIST (y = 0.93m -> sneaker soles sit at exact y = 0.000)
  // =========================================================================
  const BASE_PELVIS_Y = 0.93;
  const pelvis = new THREE.Group();
  pelvis.position.set(0, BASE_PELVIS_Y, 0);
  root.add(pelvis);

  addOutlinedLimb(
    pelvis,
    [
      [-0.08, 0.162, 0.106, 0],
      [-0.02, 0.174, 0.114, 0],
      [0.04, 0.168, 0.111, 0],
      [0.09, 0.160, 0.106, 0],
    ],
    20,
    cargoMat,
    0.0042,
  );

  // Woven charcoal belt + loops + crisp brushed silver frame buckle
  const beltGeo = createLoftedGeometry(
    [
      [0.048, 0.169, 0.113, 0.001],
      [0.094, 0.166, 0.111, 0.001],
    ],
    22,
    true,
    true,
  );
  const belt = new THREE.Mesh(trackGeo(beltGeo), bagMat);
  belt.castShadow = true;
  pelvis.add(belt);

  for (const angle of [-0.55, 0.55, -1.65, 1.65, Math.PI]) {
    const loop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.015, 0.056, 0.014)), cargoTrimMat);
    loop.position.set(Math.sin(angle) * 0.166, 0.071, Math.cos(angle) * 0.111);
    loop.rotation.y = angle;
    pelvis.add(loop);
  }

  const buckleGroup = new THREE.Group();
  buckleGroup.position.set(0, 0.071, 0.114);
  const buckleTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.056, 0.008, 0.012)), silverMat);
  buckleTop.position.y = 0.019;
  const buckleBot = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.056, 0.008, 0.012)), silverMat);
  buckleBot.position.y = -0.019;
  const buckleL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.008, 0.046, 0.012)), silverMat);
  buckleL.position.x = -0.024;
  const buckleR = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.008, 0.046, 0.012)), silverMat);
  buckleR.position.x = 0.024;
  const bucklePin = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.026, 0.006, 0.014)), silverMat);
  bucklePin.position.x = 0.008;
  buckleGroup.add(buckleTop, buckleBot, buckleL, buckleR, bucklePin);
  pelvis.add(buckleGroup);

  // =========================================================================
  // 2. ATHLETIC TORSO, CONTINUOUS COLLARBONE SKIN, SCOOP TANK, SHIRT & SLING
  // =========================================================================
  const torso = new THREE.Group();
  torso.position.set(0, 0.08, 0);
  pelvis.add(torso);

  // Continuous tanned upper-chest, collarbone & trapezius skin core (ZERO slit above tank!)
  const upperChestSkinGeo = createLoftedGeometry(
    [
      [0.310, 0.172, 0.114, 0.006],
      [0.382, 0.178, 0.112, 0.006],
      [0.436, 0.160, 0.094, 0.002], // collarbones & shoulders
      [0.468, 0.088, 0.074, 0.002], // trapezius tapering seamlessly into neck
      [0.492, 0.064, 0.062, 0.004], // overlaps inside neck cleanly
    ],
    24,
    true,
    true,
  );
  const upperChestSkin = new THREE.Mesh(trackGeo(upperChestSkinGeo), skinMat);
  upperChestSkin.castShadow = true;
  upperChestSkin.receiveShadow = true;
  torso.add(upperChestSkin);

  // Fitted athletic charcoal tank top (#32353D) with carved U-scoop neckline
  const tankGeo = createScoopTankGeometry();
  const tankMesh = new THREE.Mesh(trackGeo(tankGeo), tankMat);
  tankMesh.castShadow = true;
  tankMesh.receiveShadow = true;
  torso.add(tankMesh);

  // Subtle ribbed neckline trim hugging the carved U-scoop edge cleanly
  const tankNeckCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.088, 0.432, 0.076),
    new THREE.Vector3(-0.062, 0.376, 0.118),
    new THREE.Vector3(0, 0.348, 0.128),
    new THREE.Vector3(0.062, 0.376, 0.118),
    new THREE.Vector3(0.088, 0.432, 0.076),
  ]);
  const tankNeckTrim = new THREE.Mesh(
    trackGeo(new THREE.TubeGeometry(tankNeckCurve, 22, 0.0055, 6, false)),
    tankMat,
  );
  torso.add(tankNeckTrim);

  // Metallic Manila gold chain necklace (#D8A855) resting cleanly on bare collarbone skin
  const chainCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(0, 0.468, -0.064),
      new THREE.Vector3(-0.066, 0.456, -0.018),
      new THREE.Vector3(-0.066, 0.422, 0.068),
      new THREE.Vector3(-0.042, 0.392, 0.114),
      new THREE.Vector3(0, 0.384, 0.122),
      new THREE.Vector3(0.042, 0.392, 0.114),
      new THREE.Vector3(0.066, 0.422, 0.068),
      new THREE.Vector3(0.066, 0.456, -0.018),
    ],
    true,
  );
  const goldChain = new THREE.Mesh(
    trackGeo(new THREE.TubeGeometry(chainCurve, 44, 0.0055, 8, true)),
    goldMat,
  );
  goldChain.castShadow = true;
  torso.add(goldChain);

  // Open cream short-sleeve tropical overshirt (closed shoulder yoke -> zero gaps!)
  const openShirtGeo = createOpenShirtGeometry();
  addOutlinedMesh(torso, openShirtGeo, shirtMat, 0.004);

  // Left-chest shirt pocket (+X) with coral/gold woven trim stripe
  const pocketGroup = new THREE.Group();
  pocketGroup.position.set(0.125, 0.285, 0.120);
  pocketGroup.rotation.y = 0.46;
  const chestPocket = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.074, 0.084, 0.012)), shirtMat);
  const pocketTrimCoral = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.075, 0.014, 0.014)), coralMat);
  pocketTrimCoral.position.y = 0.028;
  const pocketTrimGold = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.075, 0.006, 0.015)), goldAccentMat);
  pocketTrimGold.position.y = 0.028;
  pocketGroup.add(chestPocket, pocketTrimCoral, pocketTrimGold);
  torso.add(pocketGroup);

  // Flush rolled camp-collar wrapping tightly around neck yoke into clean front lapels
  const backCollarCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.084, 0.446, 0.064),
    new THREE.Vector3(-0.086, 0.460, -0.014),
    new THREE.Vector3(0, 0.470, -0.072),
    new THREE.Vector3(0.086, 0.460, -0.014),
    new THREE.Vector3(0.084, 0.446, 0.064),
  ]);
  addOutlinedMesh(
    torso,
    new THREE.TubeGeometry(backCollarCurve, 24, 0.017, 8, false),
    shirtMat,
    0.0028,
  );

  for (const side of [-1, 1] as const) {
    const lapelShape = new THREE.Shape();
    lapelShape.moveTo(0, 0);
    lapelShape.lineTo(side * 0.068, 0.014);
    lapelShape.lineTo(side * 0.076, -0.082);
    lapelShape.lineTo(side * 0.008, -0.098);
    lapelShape.closePath();

    const lapelGeo = new THREE.ExtrudeGeometry(lapelShape, {
      depth: 0.012,
      bevelEnabled: true,
      bevelSize: 0.0035,
      bevelThickness: 0.0035,
      bevelSegments: 2,
    });
    const lapel = addOutlinedMesh(torso, lapelGeo, shirtMat, 0.0026, false);
    lapel.position.set(side * 0.068, 0.442, 0.104);
    lapel.rotation.y = side * 0.46;
    lapel.rotation.x = 0.22;
    lapel.rotation.z = side * 0.10;
  }

  // Folded Wayfarers tucked clearly on center-right of charcoal tank U-scoop neckline (clear of sling strap!)
  const sunglassesShirt = new THREE.Group();
  sunglassesShirt.position.set(0.026, 0.336, 0.138);
  sunglassesShirt.rotation.z = -0.08;
  sunglassesShirt.rotation.x = 0.06;
  for (const ty of [-0.027, 0.027]) {
    const tFrame = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.042, 0.046, 0.014)), glassesFrameMat);
    tFrame.position.set(0, ty, 0);
    const tLens = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.032, 0.036, 0.016)), glassesLensMat);
    tLens.position.set(0, ty, 0.001);
    const tRivet = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.004, 0.006, 0.017)), silverMat);
    tRivet.position.set(0.015, ty + Math.sign(ty) * 0.016, 0.001);
    sunglassesShirt.add(tFrame, tLens, tRivet);
  }
  const tBridge = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.014, 0.016, 0.014)), glassesFrameMat);
  tBridge.position.set(0.006, 0, 0);
  const tHookArm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.009, 0.058, 0.012)), glassesFrameMat);
  tHookArm.position.set(-0.016, 0.036, -0.007);
  sunglassesShirt.add(tBridge, tHookArm);
  sunglassesShirt.visible = false;
  torso.add(sunglassesShirt);

  // Tightly fitted diagonal matte-charcoal crossbody sling strap (ZERO protruding waist loop!)
  const slingStrapCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-0.146, 0.456, 0.006), // right shoulder crest
      new THREE.Vector3(-0.116, 0.382, 0.129), // upper right chest
      new THREE.Vector3(-0.038, 0.290, 0.146), // mid chest
      new THREE.Vector3(0.052, 0.196, 0.146), // entering front-left pouch
      new THREE.Vector3(0.152, 0.132, 0.102), // exiting pouch flush to left rib
      new THREE.Vector3(0.191, 0.122, -0.004), // snug wrap around left side (no protruding ring!)
      new THREE.Vector3(0.140, 0.140, -0.108), // lower left back
      new THREE.Vector3(0.018, 0.246, -0.146), // center back diagonal
      new THREE.Vector3(-0.100, 0.376, -0.132), // upper right shoulder blade
      new THREE.Vector3(-0.140, 0.442, -0.066), // approaching right shoulder crest
    ],
    true,
  );
  const strapGeo = createClosedStrapRibbonGeometry(slingStrapCurve, 0.032, 0.010, 72);
  addOutlinedMesh(torso, strapGeo, bagMat, 0.0024);

  // Flush quick-release tactical buckle on back diagonal strap
  const backBuckle = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.042, 0.048, 0.015)), bagPanelMat);
  backBuckle.position.set(-0.038, 0.308, -0.144);
  backBuckle.rotation.z = -0.76;
  backBuckle.rotation.x = 0.14;
  torso.add(backBuckle);

  // Flattened, beveled matte rectangular-trapezoid tactical sling pouch (matches concept callout!)
  const pouchGroup = new THREE.Group();
  pouchGroup.position.set(0.105, 0.158, 0.142);
  pouchGroup.rotation.set(0.05, 0.44, -0.68);

  const pouchShape = new THREE.Shape();
  pouchShape.moveTo(-0.088, 0.030);
  pouchShape.quadraticCurveTo(0, 0.042, 0.088, 0.030);
  pouchShape.quadraticCurveTo(0.096, 0.026, 0.092, 0.012);
  pouchShape.lineTo(0.074, -0.032);
  pouchShape.quadraticCurveTo(0.068, -0.040, 0.054, -0.040);
  pouchShape.lineTo(-0.054, -0.040);
  pouchShape.quadraticCurveTo(-0.068, -0.040, -0.074, -0.032);
  pouchShape.lineTo(-0.092, 0.012);
  pouchShape.quadraticCurveTo(-0.096, 0.026, -0.088, 0.030);

  const pouchBodyGeo = new THREE.ExtrudeGeometry(pouchShape, {
    depth: 0.026,
    bevelEnabled: true,
    bevelSize: 0.007,
    bevelThickness: 0.007,
    bevelSegments: 2,
  });
  pouchBodyGeo.center();
  addOutlinedMesh(pouchGroup, pouchBodyGeo, bagMat, 0.0028);

  // Flattened secondary front zippered pocket panel
  const pocketFaceShape = new THREE.Shape();
  pocketFaceShape.moveTo(-0.066, 0.016);
  pocketFaceShape.lineTo(0.066, 0.016);
  pocketFaceShape.lineTo(0.056, -0.028);
  pocketFaceShape.lineTo(-0.056, -0.028);
  pocketFaceShape.closePath();

  const pocketFaceGeo = new THREE.ExtrudeGeometry(pocketFaceShape, {
    depth: 0.009,
    bevelEnabled: true,
    bevelSize: 0.003,
    bevelThickness: 0.003,
    bevelSegments: 2,
  });
  pocketFaceGeo.center();
  const pouchFront = new THREE.Mesh(trackGeo(pocketFaceGeo), bagPanelMat);
  pouchFront.position.set(0, -0.006, 0.018);
  pouchGroup.add(pouchFront);

  // Matte gunmetal zipper tracks & silver pull-tabs
  const mainZip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.156, 0.006, 0.006)), gunmetalMat);
  mainZip.position.set(0, 0.030, 0.014);
  const frontZip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.122, 0.0055, 0.006)), gunmetalMat);
  frontZip.position.set(0, 0.011, 0.025);
  pouchGroup.add(mainZip, frontZip);

  const pullTab1 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.010, 0.020, 0.005)), silverMat);
  pullTab1.position.set(-0.064, 0.022, 0.019);
  pullTab1.rotation.z = 0.25;
  const pullTab2 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0085, 0.017, 0.005)), silverMat);
  pullTab2.position.set(-0.050, 0.003, 0.029);
  pullTab2.rotation.z = 0.18;
  pouchGroup.add(pullTab1, pullTab2);

  // Small dark tactical leather patch at outer lower corner
  const patch = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.024, 0.014, 0.004)), braceletDarkMat);
  patch.position.set(0.044, -0.016, 0.026);
  pouchGroup.add(patch);

  torso.add(pouchGroup);

  // =========================================================================
  // 3. NECK, SCULPTED HEAD, SYMMETRICAL SLEEK FADE HAIR & WAYFARER SUNGLASSES
  // =========================================================================
  const head = new THREE.Group();
  head.position.set(0, 0.468, 0.006);
  torso.add(head);

  // Tapered athletic neck seamlessly seated into collarbone skin
  addOutlinedLimb(
    head,
    [
      [-0.015, 0.070, 0.066, -0.003],
      [0.036, 0.058, 0.057, -0.001],
      [0.095, 0.055, 0.056, 0.002],
    ],
    18,
    skinMat,
    0.0026,
  );

  // Sculpted athletic male head with high-contrast painted face texture
  const skullGeo = createSculptedHeadGeometry();
  const skull = addOutlinedMesh(head, skullGeo, faceMat, 0.0032);
  skull.position.set(0, 0.192, 0.010);

  // Smooth sculpted nose
  const noseGroup = new THREE.Group();
  noseGroup.position.set(0, 0.175, 0.114);
  const noseBridge = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.0095, 0.027, 6, 10)), skinMat);
  noseBridge.position.set(0, 0.008, 0.003);
  noseBridge.rotation.x = -0.22;
  noseBridge.scale.set(0.92, 1.0, 1.15);
  const noseTip = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.012, 10, 8)), skinMat);
  noseTip.position.set(0, -0.010, 0.009);
  noseTip.scale.set(1.06, 0.80, 0.96);
  noseGroup.add(noseBridge, noseTip);
  for (const side of [-1, 1] as const) {
    const nostrilWing = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.0072, 8, 6)), skinMat);
    nostrilWing.position.set(side * 0.010, -0.013, 0.002);
    nostrilWing.scale.set(0.9, 0.72, 0.9);
    noseGroup.add(nostrilWing);
  }
  head.add(noseGroup);

  // Sculpted ears
  for (const side of [-1, 1] as const) {
    const earGeo = new THREE.SphereGeometry(0.0235, 12, 10);
    earGeo.scale(0.42, 1.16, 0.74);
    const ear = addOutlinedMesh(head, earGeo, skinMat, 0.0022, false);
    ear.position.set(side * 0.097, 0.184, -0.002);
    ear.rotation.y = side * -0.26;
    ear.rotation.z = side * -0.08;
  }

  // Sleek close-cropped modern fade haircut (100% symmetrical back/sides + ~35% lower swept top!)
  const hairGroup = new THREE.Group();
  hairGroup.position.set(0, 0.192, 0.010);
  head.add(hairGroup);

  // Perfectly symmetrical fade hair shell wrapping ALL of back, sides & crown with zero skull clipping
  const symFadeShellGeo = createSymmetricalFadeHairShell();
  addOutlinedMesh(hairGroup, symFadeShellGeo, hairMat, 0.0026);

  // Sleek, neatly swept textured top & feathered fringe locks matching concept sheet hairline!
  const topLocks: Array<{
    pos: [number, number, number];
    rot: [number, number, number];
    scale: [number, number, number];
    r: number;
    len: number;
  }> = [
    // Low contoured crown base sweep
    { pos: [-0.006, 0.082, 0.002], rot: [1.46, -0.14, 0.14], scale: [1.34, 1.08, 0.56], r: 0.044, len: 0.072 },
    // Sleek front textured sweep (low profile, angled smoothly toward -X)
    { pos: [-0.016, 0.084, 0.044], rot: [1.28, -0.26, 0.18], scale: [1.14, 0.88, 0.50], r: 0.032, len: 0.052 },
    // Right temple tapered sweep (softens right temple edge)
    { pos: [-0.052, 0.070, 0.030], rot: [1.34, -0.38, 0.32], scale: [0.92, 0.88, 0.46], r: 0.025, len: 0.054 },
    // Subtle center textured ridge
    { pos: [0.008, 0.090, 0.024], rot: [1.38, -0.18, 0.10], scale: [0.96, 0.88, 0.46], r: 0.028, len: 0.058 },
    // Left side-part neat fold (softens left temple corner smoothly)
    { pos: [0.048, 0.074, 0.022], rot: [1.42, 0.22, -0.28], scale: [0.92, 0.86, 0.46], r: 0.025, len: 0.056 },
    // Symmetrical rear-crown blend
    { pos: [0.0, 0.078, -0.042], rot: [1.72, 0.0, 0.0], scale: [1.26, 0.96, 0.54], r: 0.038, len: 0.056 },
    // Feathered forehead fringe wisps breaking up the hairline cleanly
    { pos: [-0.038, 0.078, 0.064], rot: [1.10, -0.38, 0.24], scale: [0.84, 0.72, 0.40], r: 0.020, len: 0.038 },
    { pos: [-0.008, 0.080, 0.070], rot: [1.08, -0.22, 0.14], scale: [0.88, 0.70, 0.38], r: 0.019, len: 0.038 },
    { pos: [0.024, 0.079, 0.064], rot: [1.14, -0.06, -0.06], scale: [0.84, 0.68, 0.38], r: 0.019, len: 0.036 },
    { pos: [0.052, 0.068, 0.046], rot: [1.22, 0.36, -0.32], scale: [0.76, 0.72, 0.36], r: 0.017, len: 0.034 },
  ];
  for (const lock of topLocks) {
    const geo = new THREE.CapsuleGeometry(lock.r, lock.len, 7, 12);
    const mesh = addOutlinedMesh(hairGroup, geo, hairMat, 0.0022);
    mesh.position.set(...lock.pos);
    mesh.rotation.set(...lock.rot);
    mesh.scale.set(...lock.scale);
  }

  // Sleek Dark Wayfarer Sunglasses on face
  const sunglassesFace = new THREE.Group();
  sunglassesFace.position.set(0, 0.198, 0.115);

  const bridgeBar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.028, 0.009, 0.010)), glassesFrameMat);
  bridgeBar.position.set(0, 0.010, 0.002);
  sunglassesFace.add(bridgeBar);

  for (const side of [-1, 1] as const) {
    const eyeGroup = new THREE.Group();
    eyeGroup.position.set(side * 0.041, 0, 0);
    eyeGroup.rotation.y = side * 0.16;

    const frameShape = new THREE.Shape();
    frameShape.moveTo(-0.033, 0.021);
    frameShape.lineTo(0.033, 0.021);
    frameShape.lineTo(0.029, -0.018);
    frameShape.quadraticCurveTo(0, -0.024, -0.029, -0.018);
    frameShape.closePath();

    const frameGeo = new THREE.ExtrudeGeometry(frameShape, {
      depth: 0.009,
      bevelEnabled: true,
      bevelSize: 0.002,
      bevelThickness: 0.002,
      bevelSegments: 2,
    });
    frameGeo.center();
    const frameMesh = new THREE.Mesh(trackGeo(frameGeo), glassesFrameMat);
    eyeGroup.add(frameMesh);

    const lensMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.054, 0.034, 0.012)), glassesLensMat);
    lensMesh.position.z = 0.001;
    eyeGroup.add(lensMesh);

    const rivet = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.007, 0.0035, 0.013)), silverMat);
    rivet.position.set(side * 0.026, 0.014, 0.001);
    eyeGroup.add(rivet);

    sunglassesFace.add(eyeGroup);

    const temple = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.007, 0.010, 0.118)), glassesFrameMat);
    temple.position.set(side * 0.081, 0.010, -0.058);
    temple.rotation.y = side * 0.09;
    sunglassesFace.add(temple);

    const earTip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.007, 0.022, 0.014)), glassesFrameMat);
    earTip.position.set(side * 0.087, -0.002, -0.115);
    earTip.rotation.x = 0.45;
    sunglassesFace.add(earTip);
  }
  head.add(sunglassesFace);

  // =========================================================================
  // 4. ARTICULATED ATHLETIC ARMS, RELAXED HANDS, SILVER WATCH & BRACELET
  // =========================================================================
  const buildArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.188, 0.394, -0.004);
    torso.add(shoulder);

    // Smooth tapered anatomical deltoid drape blending seamlessly from sloped shirt yoke into sleeve
    const capGeo = new THREE.SphereGeometry(0.061, 18, 14);
    capGeo.scale(0.84, 0.88, 0.96);
    const shoulderCap = addOutlinedMesh(shoulder, capGeo, shirtMat, 0);
    shoulderCap.position.set(side * 0.002, -0.014, 0);

    // Relaxed natural short sleeve tapering smoothly from shoulder seam down to cuff
    const sleeve = addOutlinedLimb(
      shoulder,
      [
        [-0.172, 0.060, 0.062, 0],
        [-0.102, 0.059, 0.061, 0],
        [-0.032, 0.060, 0.062, 0],
        [0.004, 0.055, 0.058, 0],
      ],
      20,
      shirtMat,
      0,
    );
    sleeve.position.set(side * 0.008, 0, 0);
    sleeve.rotation.z = side * 0.04;

    // Tapered athletic upper arm
    const upperArm = addOutlinedLimb(
      shoulder,
      [
        [-0.290, 0.043, 0.043, 0],
        [-0.220, 0.050, 0.051, 0.003],
        [-0.140, 0.053, 0.053, 0.002],
        [-0.060, 0.051, 0.052, 0],
      ],
      18,
      skinMat,
      0,
    );
    upperArm.position.set(side * 0.010, 0, 0);

    const elbowCap = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.043, 12, 10)), skinMat);
    elbowCap.position.set(side * 0.010, -0.288, 0);
    shoulder.add(elbowCap);

    const elbow = new THREE.Group();
    elbow.position.set(side * 0.010, -0.288, 0);
    shoulder.add(elbow);

    // Tapered athletic forearm (open-ended outline -> zero wrist seam ring!)
    addOutlinedLimb(
      elbow,
      [
        [-0.242, 0.032, 0.028, 0.002],
        [-0.160, 0.038, 0.036, 0.002],
        [-0.065, 0.047, 0.045, 0.003],
        [0.004, 0.044, 0.043, 0],
      ],
      16,
      skinMat,
      0.0028,
    );

    // Relaxed natural sculpted hand (rounded lofted palm + softly curled fingers & thumb)
    const handGroup = new THREE.Group();
    handGroup.position.set(0, -0.246, 0.005);
    handGroup.rotation.z = side * -0.06;
    handGroup.rotation.x = 0.08;
    elbow.add(handGroup);

    const palmGeo = createLoftedGeometry(
      [
        [-0.064, 0.017, 0.034, 0.002],
        [-0.034, 0.020, 0.036, 0.002],
        [0.004, 0.026, 0.028, 0.000],
      ],
      14,
      true,
      true,
    );
    addOutlinedMesh(handGroup, palmGeo, skinMat, 0.0022);

    // Softly inward-curled relaxed fingers (proximal + distal curl)
    const fingerUpperGeo = new THREE.CapsuleGeometry(0.014, 0.026, 6, 10);
    fingerUpperGeo.scale(0.82, 1.0, 1.72);
    const fingerUpper = addOutlinedMesh(handGroup, fingerUpperGeo, skinMat, 0.002);
    fingerUpper.position.set(side * -0.005, -0.072, 0.004);
    fingerUpper.rotation.z = side * -0.24;
    fingerUpper.rotation.x = 0.14;

    const fingerTipGeo = new THREE.CapsuleGeometry(0.012, 0.020, 6, 8);
    fingerTipGeo.scale(0.80, 1.0, 1.55);
    const fingerTip = addOutlinedMesh(handGroup, fingerTipGeo, skinMat, 0.0018, false);
    fingerTip.position.set(side * -0.014, -0.095, 0.008);
    fingerTip.rotation.z = side * -0.44;
    fingerTip.rotation.x = 0.22;

    // Relaxed naturally curved thumb
    const thumbGeo = new THREE.CapsuleGeometry(0.0095, 0.030, 6, 8);
    const thumb = addOutlinedMesh(handGroup, thumbGeo, skinMat, 0.0018, false);
    thumb.position.set(side * -0.012, -0.038, 0.034);
    thumb.rotation.x = 0.44;
    thumb.rotation.z = side * -0.28;

    // Wrist accessories (exact concept sheet match)
    if (side === 1) {
      // Character's LEFT wrist (+X): stainless-steel wristwatch
      const watchGroup = new THREE.Group();
      watchGroup.position.set(0, -0.218, 0.002);

      const band = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.037, 0.036, 0.024, 16)),
        silverMat,
      );
      band.scale.set(1.04, 1.0, 0.94);
      watchGroup.add(band);

      const bezel = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.023, 0.023, 0.012, 18)),
        silverMat,
      );
      bezel.rotation.z = Math.PI * 0.5;
      bezel.position.set(0.035, 0, 0.005);
      watchGroup.add(bezel);

      const dial = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.0185, 0.0185, 0.013, 18)),
        bagMat,
      );
      dial.rotation.z = Math.PI * 0.5;
      dial.position.set(0.0365, 0, 0.005);
      watchGroup.add(dial);

      const handMin = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.002, 0.012, 0.0025)), silverMat);
      handMin.position.set(0.0435, 0.003, 0.006);
      const handHr = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.002, 0.0025, 0.009)), silverMat);
      handHr.position.set(0.0435, 0, 0.009);
      const crown = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.004, 0.004, 0.006, 8)), silverMat);
      crown.position.set(0.036, -0.024, 0.005);
      watchGroup.add(handMin, handHr, crown);

      elbow.add(watchGroup);
    } else {
      // Character's RIGHT wrist (-X): braided/beaded brown bracelet
      const braceGroup = new THREE.Group();
      braceGroup.position.set(0, -0.216, 0.002);

      const cord = new THREE.Mesh(
        trackGeo(new THREE.TorusGeometry(0.035, 0.006, 8, 18)),
        braceletDarkMat,
      );
      cord.rotation.x = Math.PI * 0.5;
      braceGroup.add(cord);

      const beadCount = 12;
      const beadGeo = trackGeo(new THREE.SphereGeometry(0.0075, 8, 6));
      for (let b = 0; b < beadCount; b++) {
        const a = (b / beadCount) * Math.PI * 2;
        const bead = new THREE.Mesh(beadGeo, b % 2 === 0 ? braceletLightMat : braceletDarkMat);
        bead.position.set(Math.cos(a) * 0.036, 0.002 * Math.sin(b * 2), Math.sin(a) * 0.033);
        braceGroup.add(bead);
      }
      elbow.add(braceGroup);
    }

    return { shoulder, elbow };
  };

  const rightArm = buildArm(-1);
  const leftArm = buildArm(1);

  // =========================================================================
  // 5. ARTICULATED OLIVE CARGO LEGS (ZERO KNEE SEAM RINGS!) & CREAM SNEAKERS
  // =========================================================================
  const buildLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.098, -0.02, 0);
    pelvis.add(hip);

    // Open-ended outline on thigh -> clean vertical contour with ZERO horizontal black ring at knee!
    addOutlinedLimb(
      hip,
      [
        [-0.435, 0.068, 0.072, 0.003],
        [-0.290, 0.082, 0.086, 0.004],
        [-0.130, 0.090, 0.093, 0.002],
        [0.035, 0.086, 0.088, 0],
      ],
      20,
      cargoMat,
      0.0042,
    );

    // 3D Outer-Thigh Cargo Pocket with contoured flap, bellows & subtle pleat
    const pocketGroup = new THREE.Group();
    pocketGroup.position.set(side * 0.086, -0.255, 0.006);
    pocketGroup.rotation.z = side * 0.05;

    const pocketBodyGeo = new THREE.BoxGeometry(0.028, 0.148, 0.118);
    addOutlinedMesh(pocketGroup, pocketBodyGeo, cargoMat, 0.0028);

    const pocketFlapGeo = new THREE.BoxGeometry(0.034, 0.036, 0.122);
    const flap = addOutlinedMesh(pocketGroup, pocketFlapGeo, cargoTrimMat, 0.0022);
    flap.position.set(side * 0.002, 0.058, 0);
    flap.rotation.z = side * -0.06;

    const pleat = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.030, 0.105, 0.012)), cargoTrimMat);
    pleat.position.set(side * 0.002, -0.015, 0);
    pocketGroup.add(pleat);
    hip.add(pocketGroup);

    const backWelt = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.082, 0.014, 0.012)), cargoTrimMat);
    backWelt.position.set(side * 0.006, -0.055, -0.088);
    hip.add(backWelt);

    // Knee pivot at world y = 0.93 - 0.02 - 0.43 = 0.48m
    const knee = new THREE.Group();
    knee.position.set(0, -0.43, 0);
    hip.add(knee);

    const kneeJoint = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.067, 14, 12)), cargoMat);
    knee.add(kneeJoint);

    // Open-ended outline on calf -> seamless fabric flow from thigh through knee down to ankle cuff!
    addOutlinedLimb(
      knee,
      [
        [-0.388, 0.050, 0.054, -0.002],
        [-0.355, 0.055, 0.058, -0.003],
        [-0.195, 0.065, 0.070, -0.005],
        [-0.060, 0.069, 0.073, 0.002],
        [0.010, 0.067, 0.070, 0.002],
      ],
      20,
      cargoMat,
      0.0040,
    );

    const ankleCollar = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.042, 0.044, 0.036, 14)),
      midsoleMat,
    );
    ankleCollar.position.set(0, -0.398, -0.002);
    knee.add(ankleCollar);

    // Detailed Cream Sneaker (#F3EBDC) with sole bottom strictly at local y = 0.000
    const shoeGroup = new THREE.Group();
    shoeGroup.position.set(0, -0.48, 0.032);
    knee.add(shoeGroup);

    const outsoleGeo = new THREE.BoxGeometry(0.116, 0.012, 0.268);
    const outsole = new THREE.Mesh(trackGeo(outsoleGeo), outsoleMat);
    outsole.position.set(0, 0.006, 0.006);
    outsole.castShadow = true;
    outsole.receiveShadow = true;
    shoeGroup.add(outsole);

    const soleToe = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.056, 0.058, 0.012, 16)),
      outsoleMat,
    );
    soleToe.scale.set(1.0, 1.0, 0.82);
    soleToe.position.set(0, 0.006, 0.125);
    shoeGroup.add(soleToe);

    const midsoleGeo = new THREE.BoxGeometry(0.114, 0.022, 0.262);
    const midsole = addOutlinedMesh(shoeGroup, midsoleGeo, midsoleMat, 0.0026);
    midsole.position.set(0, 0.023, 0.006);

    const midsoleToe = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.054, 0.056, 0.022, 16)),
      midsoleMat,
    );
    midsoleToe.scale.set(1.0, 1.0, 0.80);
    midsoleToe.position.set(0, 0.023, 0.122);
    shoeGroup.add(midsoleToe);

    const upperGeo = new THREE.BoxGeometry(0.106, 0.058, 0.212);
    const upper = addOutlinedMesh(shoeGroup, upperGeo, sneakerMat, 0.0028);
    upper.position.set(0, 0.062, -0.010);

    const toeBoxGeo = new THREE.SphereGeometry(0.054, 16, 12);
    toeBoxGeo.scale(0.98, 0.62, 1.24);
    const toeBox = addOutlinedMesh(shoeGroup, toeBoxGeo, sneakerMat, 0.0026);
    toeBox.position.set(0, 0.052, 0.096);

    const collarGeo = new THREE.CylinderGeometry(0.052, 0.054, 0.036, 16);
    collarGeo.scale(1.02, 1.0, 1.18);
    const collar = new THREE.Mesh(trackGeo(collarGeo), sneakerMat);
    collar.position.set(0, 0.088, -0.042);
    shoeGroup.add(collar);

    const tongue = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.062, 0.044, 0.018)), sneakerMat);
    tongue.position.set(0, 0.090, 0.024);
    tongue.rotation.x = -0.45;
    shoeGroup.add(tongue);

    for (let l = 0; l < 4; l++) {
      const lace = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.056, 0.006, 0.008)), midsoleMat);
      lace.position.set(0, 0.084 - l * 0.0085, 0.034 + l * 0.018);
      lace.rotation.x = 0.36;
      shoeGroup.add(lace);
    }

    for (const flank of [-1, 1] as const) {
      const coralStripe = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.008, 0.020, 0.094)),
        coralMat,
      );
      coralStripe.position.set(flank * 0.054, 0.056, 0.014);
      coralStripe.rotation.x = -0.34;
      shoeGroup.add(coralStripe);

      const goldStripe = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.008, 0.009, 0.084)),
        goldAccentMat,
      );
      goldStripe.position.set(flank * 0.0545, 0.044, 0.022);
      goldStripe.rotation.x = -0.34;
      shoeGroup.add(goldStripe);
    }

    const heelCap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.109, 0.038, 0.042)), coralMat);
    heelCap.position.set(0, 0.058, -0.098);
    shoeGroup.add(heelCap);

    const heelTab = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.046, 0.016, 0.012)), goldAccentMat);
    heelTab.position.set(0, 0.088, -0.114);
    shoeGroup.add(heelTab);

    return { hip, knee };
  };

  const rightLeg = buildLeg(-1);
  const leftLeg = buildLeg(1);

  // =========================================================================
  // 6. NATURAL PROCEDURAL ANIMATION STATE
  // =========================================================================
  let animTime = 0;
  let idleTime = 0;
  let landSpring = 0;
  let landSpringVel = 0;
  let smoothTurnLean = 0;
  let smoothSpeedBlend = 0;

  return {
    root,
    pelvis,
    torso,
    head,
    leftShoulder: leftArm.shoulder,
    leftElbow: leftArm.elbow,
    rightShoulder: rightArm.shoulder,
    rightElbow: rightArm.elbow,
    leftHip: leftLeg.hip,
    leftKnee: leftLeg.knee,
    rightHip: rightLeg.hip,
    rightKnee: rightLeg.knee,
    sunglassesFace,
    sunglassesShirt,
    setWearingSunglasses: (wearing: boolean) => {
      sunglassesFace.visible = wearing;
      sunglassesShirt.visible = !wearing;
    },
    updateAnimation: (
      dt: number,
      speed: number,
      sprint: boolean,
      inAir: boolean,
      extras?: ProtagonistAnimExtras,
    ) => {
      const safeDt = Math.min(dt, 0.05);
      idleTime += safeDt;

      if (extras?.landImpact && extras.landImpact > 0.01) {
        landSpringVel -= extras.landImpact * 1.45;
      }
      const springForce = -landSpring * 125 - landSpringVel * 16;
      landSpringVel += springForce * safeDt;
      landSpring = THREE.MathUtils.clamp(landSpring + landSpringVel * safeDt, -0.14, 0.05);

      const targetLean = THREE.MathUtils.clamp((extras?.turnRate ?? 0) * (sprint ? 0.045 : 0.028), -0.16, 0.16);
      smoothTurnLean = THREE.MathUtils.lerp(smoothTurnLean, targetLean, Math.min(1, safeDt * 10));

      const moving = speed > 0.25;
      const targetBlend = moving ? THREE.MathUtils.clamp(speed / (sprint ? 10.5 : 5.8), 0.25, 1.0) : 0;
      smoothSpeedBlend = THREE.MathUtils.lerp(smoothSpeedBlend, targetBlend, Math.min(1, safeDt * 11));

      const strideFreq = sprint ? 11.8 : 7.8;
      animTime += safeDt * (moving ? strideFreq * (0.65 + 0.35 * smoothSpeedBlend) : 2.1);

      const lerpRate = Math.min(1, safeDt * 11);

      if (inAir) {
        const vVel = extras?.verticalVel ?? 0;
        const rising = vVel > 0.5;
        pelvis.position.x = THREE.MathUtils.lerp(pelvis.position.x, 0, lerpRate);
        pelvis.position.y = THREE.MathUtils.lerp(pelvis.position.y, BASE_PELVIS_Y + (rising ? 0.04 : -0.02), lerpRate);
        pelvis.rotation.z = THREE.MathUtils.lerp(pelvis.rotation.z, smoothTurnLean * 0.6, lerpRate);

        torso.rotation.x = THREE.MathUtils.lerp(torso.rotation.x, rising ? 0.10 : 0.16, lerpRate);
        torso.rotation.y = THREE.MathUtils.lerp(torso.rotation.y, 0.05, lerpRate);
        torso.rotation.z = THREE.MathUtils.lerp(torso.rotation.z, smoothTurnLean * 0.5, lerpRate);
        head.rotation.x = THREE.MathUtils.lerp(head.rotation.x, rising ? -0.06 : 0.08, lerpRate);
        head.rotation.y = THREE.MathUtils.lerp(head.rotation.y, 0, lerpRate);

        leftLeg.hip.rotation.x = THREE.MathUtils.lerp(leftLeg.hip.rotation.x, rising ? -0.58 : -0.24, lerpRate);
        leftLeg.knee.rotation.x = THREE.MathUtils.lerp(leftLeg.knee.rotation.x, rising ? 0.86 : 0.42, lerpRate);
        rightLeg.hip.rotation.x = THREE.MathUtils.lerp(rightLeg.hip.rotation.x, rising ? 0.24 : 0.14, lerpRate);
        rightLeg.knee.rotation.x = THREE.MathUtils.lerp(rightLeg.knee.rotation.x, rising ? 0.54 : 0.28, lerpRate);

        leftArm.shoulder.rotation.x = THREE.MathUtils.lerp(leftArm.shoulder.rotation.x, rising ? -0.68 : -0.35, lerpRate);
        rightArm.shoulder.rotation.x = THREE.MathUtils.lerp(rightArm.shoulder.rotation.x, rising ? -0.52 : -0.28, lerpRate);
        leftArm.shoulder.rotation.z = THREE.MathUtils.lerp(leftArm.shoulder.rotation.z, 0.26, lerpRate);
        rightArm.shoulder.rotation.z = THREE.MathUtils.lerp(rightArm.shoulder.rotation.z, -0.26, lerpRate);
        leftArm.elbow.rotation.x = THREE.MathUtils.lerp(leftArm.elbow.rotation.x, -0.55, lerpRate);
        rightArm.elbow.rotation.x = THREE.MathUtils.lerp(rightArm.elbow.rotation.x, -0.55, lerpRate);
        return;
      }

      const landKneeFlex = Math.max(0, -landSpring * 2.6);

      if (moving) {
        const amp = (sprint ? 0.72 : 0.44) * smoothSpeedBlend;
        const s = Math.sin(animTime);
        const c = Math.cos(animTime);

        const strideLift = Math.abs(c) * (sprint ? 0.055 : 0.026) * smoothSpeedBlend;
        pelvis.position.y = BASE_PELVIS_Y + strideLift - (sprint ? 0.022 : 0.008) * smoothSpeedBlend + landSpring;
        pelvis.position.x = s * (sprint ? 0.024 : 0.016) * smoothSpeedBlend;
        pelvis.rotation.z = THREE.MathUtils.lerp(
          pelvis.rotation.z,
          -s * 0.045 * smoothSpeedBlend + smoothTurnLean * 0.55,
          lerpRate,
        );

        torso.rotation.x = THREE.MathUtils.lerp(
          torso.rotation.x,
          (sprint ? 0.165 : 0.055) * smoothSpeedBlend + landKneeFlex * 0.35,
          lerpRate,
        );
        torso.rotation.y = THREE.MathUtils.lerp(torso.rotation.y, s * (sprint ? 0.16 : 0.10), lerpRate);
        torso.rotation.z = THREE.MathUtils.lerp(torso.rotation.z, smoothTurnLean * 0.75, lerpRate);

        head.rotation.x = THREE.MathUtils.lerp(head.rotation.x, -(sprint ? 0.09 : 0.03), lerpRate);
        head.rotation.y = THREE.MathUtils.lerp(head.rotation.y, -smoothTurnLean * 1.15 - s * 0.04, lerpRate);

        const leftSwingKnee = Math.max(0, -c) * amp * (sprint ? 1.32 : 1.05);
        const rightSwingKnee = Math.max(0, c) * amp * (sprint ? 1.32 : 1.05);
        leftLeg.hip.rotation.x = s * amp - landKneeFlex * 0.55;
        rightLeg.hip.rotation.x = -s * amp - landKneeFlex * 0.55;
        leftLeg.knee.rotation.x = leftSwingKnee + landKneeFlex;
        rightLeg.knee.rotation.x = rightSwingKnee + landKneeFlex;

        const armAmp = amp * (sprint ? 0.98 : 0.76);
        leftArm.shoulder.rotation.x = -s * armAmp;
        rightArm.shoulder.rotation.x = s * armAmp;
        leftArm.shoulder.rotation.z = THREE.MathUtils.lerp(leftArm.shoulder.rotation.z, sprint ? 0.14 : 0.10, lerpRate);
        rightArm.shoulder.rotation.z = THREE.MathUtils.lerp(rightArm.shoulder.rotation.z, sprint ? -0.14 : -0.10, lerpRate);

        const baseElbow = sprint ? -0.68 : -0.24;
        leftArm.elbow.rotation.x = baseElbow - Math.max(0, -s) * (sprint ? 0.62 : 0.32);
        rightArm.elbow.rotation.x = baseElbow - Math.max(0, s) * (sprint ? 0.62 : 0.32);
      } else {
        const breath = Math.sin(idleTime * 1.85);
        const weightShift = Math.sin(idleTime * 0.62);
        const headScan = Math.sin(idleTime * 0.43);

        pelvis.position.y = BASE_PELVIS_Y + breath * 0.006 + landSpring;
        pelvis.position.x = THREE.MathUtils.lerp(pelvis.position.x, weightShift * 0.012, Math.min(1, safeDt * 5));
        pelvis.rotation.z = THREE.MathUtils.lerp(pelvis.rotation.z, weightShift * 0.022, Math.min(1, safeDt * 5));

        torso.rotation.x = THREE.MathUtils.lerp(
          torso.rotation.x,
          breath * 0.014 + landKneeFlex * 0.35,
          lerpRate,
        );
        torso.rotation.y = THREE.MathUtils.lerp(torso.rotation.y, 0.045 * weightShift, Math.min(1, safeDt * 4));
        torso.rotation.z = THREE.MathUtils.lerp(torso.rotation.z, -weightShift * 0.018, Math.min(1, safeDt * 5));

        head.rotation.x = THREE.MathUtils.lerp(head.rotation.x, -breath * 0.012, Math.min(1, safeDt * 4));
        head.rotation.y = THREE.MathUtils.lerp(head.rotation.y, headScan * 0.08, Math.min(1, safeDt * 3));

        leftLeg.hip.rotation.x = THREE.MathUtils.lerp(leftLeg.hip.rotation.x, -0.02 - landKneeFlex * 0.5, lerpRate);
        rightLeg.hip.rotation.x = THREE.MathUtils.lerp(rightLeg.hip.rotation.x, 0.02 - landKneeFlex * 0.5, lerpRate);
        leftLeg.knee.rotation.x = THREE.MathUtils.lerp(leftLeg.knee.rotation.x, 0.03 + landKneeFlex, lerpRate);
        rightLeg.knee.rotation.x = THREE.MathUtils.lerp(rightLeg.knee.rotation.x, 0.02 + landKneeFlex, lerpRate);

        leftArm.shoulder.rotation.x = THREE.MathUtils.lerp(leftArm.shoulder.rotation.x, 0.03 + breath * 0.012, lerpRate);
        rightArm.shoulder.rotation.x = THREE.MathUtils.lerp(rightArm.shoulder.rotation.x, -0.02 - breath * 0.012, lerpRate);
        leftArm.shoulder.rotation.z = THREE.MathUtils.lerp(leftArm.shoulder.rotation.z, 0.068 + breath * 0.007, lerpRate);
        rightArm.shoulder.rotation.z = THREE.MathUtils.lerp(rightArm.shoulder.rotation.z, -0.068 - breath * 0.007, lerpRate);
        leftArm.elbow.rotation.x = THREE.MathUtils.lerp(leftArm.elbow.rotation.x, -0.16, lerpRate);
        rightArm.elbow.rotation.x = THREE.MathUtils.lerp(rightArm.elbow.rotation.x, -0.14, lerpRate);
      }
    },
    dispose: () => {
      for (const t of textures) t.dispose();
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}

// ---------------------------------------------------------------------------
// Optional Drop-In Custom Rigged GLB Protagonist Loader (Zero Cost When Unused)
// ---------------------------------------------------------------------------

export async function loadCustomProtagonistGLB(url: string): Promise<ProtagonistRig> {
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync(url);

  const root = new THREE.Group();
  const model = gltf.scene;

  const box = new THREE.Box3().setFromObject(model);
  const size = new THREE.Vector3();
  box.getSize(size);
  if (size.y > 0.01) {
    const scale = 1.82 / size.y;
    model.scale.multiplyScalar(scale);
    box.setFromObject(model);
  }
  model.position.y -= box.min.y;

  model.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    }
  });
  root.add(model);

  const findGroupOrProxy = (patterns: RegExp[]): THREE.Group => {
    let found: THREE.Object3D | null = null;
    model.traverse((obj) => {
      if (!found && patterns.some((re) => re.test(obj.name))) {
        found = obj;
      }
    });
    if (found && (found as THREE.Group).isGroup) {
      return found as THREE.Group;
    }
    return new THREE.Group();
  };

  const pelvis = findGroupOrProxy([/pelvis/i, /hips/i]);
  const torso = findGroupOrProxy([/spine/i, /torso/i, /chest/i]);
  const head = findGroupOrProxy([/head/i]);
  const leftShoulder = findGroupOrProxy([/left.*arm/i, /shoulder.*l/i, /left.*shoulder/i]);
  const leftElbow = findGroupOrProxy([/left.*forearm/i, /elbow.*l/i]);
  const rightShoulder = findGroupOrProxy([/right.*arm/i, /shoulder.*r/i, /right.*shoulder/i]);
  const rightElbow = findGroupOrProxy([/right.*forearm/i, /elbow.*r/i]);
  const leftHip = findGroupOrProxy([/left.*upleg/i, /left.*thigh/i, /hip.*l/i]);
  const leftKnee = findGroupOrProxy([/left.*leg/i, /knee.*l/i]);
  const rightHip = findGroupOrProxy([/right.*upleg/i, /right.*thigh/i, /hip.*r/i]);
  const rightKnee = findGroupOrProxy([/right.*leg/i, /knee.*r/i]);
  const sunglassesFace = findGroupOrProxy([/sunglasses.*face/i, /glasses.*face/i, /wayfarer/i]);
  const sunglassesShirt = findGroupOrProxy([/sunglasses.*shirt/i, /glasses.*shirt/i]);

  let mixer: THREE.AnimationMixer | null = null;
  const actions: Partial<Record<'idle' | 'walk' | 'run' | 'jump', THREE.AnimationAction>> = {};
  let activeKey: 'idle' | 'walk' | 'run' | 'jump' | null = null;

  if (gltf.animations.length > 0) {
    mixer = new THREE.AnimationMixer(model);
    for (const clip of gltf.animations) {
      if (!actions.idle && /idle/i.test(clip.name)) actions.idle = mixer.clipAction(clip);
      else if (!actions.run && /run|sprint/i.test(clip.name)) actions.run = mixer.clipAction(clip);
      else if (!actions.walk && /walk/i.test(clip.name)) actions.walk = mixer.clipAction(clip);
      else if (!actions.jump && /jump|air/i.test(clip.name)) actions.jump = mixer.clipAction(clip);
    }
    if (!actions.idle) {
      actions.idle = mixer.clipAction(gltf.animations[0]);
    }
    actions.idle.play();
    activeKey = 'idle';
  }

  let fallbackTime = 0;

  return {
    root,
    pelvis,
    torso,
    head,
    leftShoulder,
    leftElbow,
    rightShoulder,
    rightElbow,
    leftHip,
    leftKnee,
    rightHip,
    rightKnee,
    sunglassesFace,
    sunglassesShirt,
    setWearingSunglasses: (wearing: boolean) => {
      sunglassesFace.visible = wearing;
      sunglassesShirt.visible = !wearing;
    },
    updateAnimation: (dt: number, speed: number, sprint: boolean, inAir: boolean) => {
      if (mixer) {
        const nextKey: 'idle' | 'walk' | 'run' | 'jump' = inAir
          ? (actions.jump ? 'jump' : 'idle')
          : speed > 0.3
            ? (sprint && actions.run ? 'run' : actions.walk ? 'walk' : 'idle')
            : 'idle';
        if (nextKey !== activeKey) {
          const prev = activeKey ? actions[activeKey] : undefined;
          const next = actions[nextKey];
          if (next) {
            next.reset().fadeIn(0.18).play();
            prev?.fadeOut(0.18);
            activeKey = nextKey;
          }
        }
        mixer.update(dt);
      } else {
        fallbackTime += dt * (speed > 0.3 ? (sprint ? 11 : 7.5) : 2.0);
        model.position.y = -box.min.y + (speed > 0.3 ? Math.abs(Math.sin(fallbackTime)) * 0.04 : Math.sin(fallbackTime) * 0.006);
      }
    },
    dispose: () => {
      mixer?.stopAllAction();
      model.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          mesh.geometry?.dispose();
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const mat of mats) {
            if (!mat) continue;
            const std = mat as THREE.MeshStandardMaterial;
            std.map?.dispose();
            std.normalMap?.dispose();
            std.roughnessMap?.dispose();
            std.metalnessMap?.dispose();
            mat.dispose();
          }
        }
      });
    },
  };
}
