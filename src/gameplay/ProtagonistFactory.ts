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

// MAYNILA — PROTAGONIST CONCEPT exact PBR palette (zero cartoon/comic BackSide ink outlines)
const PALETTE = {
  shirtCream: '#F3EBDC',
  shirtShadow: '#DBD0BC',
  tealPalm: '#4E9A98',
  tealDeep: '#316C6B',
  tealLight: '#69B3B0',
  coral: '#E98B74',
  coralDeep: '#BD624D',
  gold: '#D8A855',
  goldDeep: '#A97B31',
  tankCharcoal: '#32353D',
  bagDark: '#2c2f36',
  bagPanel: '#393d46',
  cargoOlive: '#545946',
  cargoDark: '#3d4132',
  cargoLight: '#686e58',
  skinMid: '#B97F56',
  skinLight: '#C99067',
  skinShade: '#98613E',
  hairEspresso: '#1c1410',
  hairHighlight: '#3b2b22',
  sneakerCream: '#efe9dc',
  sneakerRim: '#2c2f36',
  midsoleCream: '#dcd5c6',
  leatherBrown: '#6d4427',
  leatherDark: '#3d2515',
  steelBrushed: '#cfd6de',
  gunmetal: '#434952',
} as const;

// ---------------------------------------------------------------------------
// Procedural Geometry Sculpting Helpers (All guaranteed valid vertex normals)
// ---------------------------------------------------------------------------

/**
 * Smooth closed or open elliptical lofted geometry along vertical cross-sections.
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
      positions.push(Math.sin(theta) * rx, y, Math.cos(theta) * rz + zOff);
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
 * Creates a smooth tapered hair lock ribbon swept along a 3D curve with outward-facing normals.
 * Eliminates blobby capsule/helmet-dome silhouettes.
 */
function createTaperedHairLockGeometry(
  curve: THREE.CatmullRomCurve3,
  baseWidth: number,
  baseHeight: number,
  tipWidthScale = 0.14,
  tipHeightScale = 0.22,
  lengthSegments = 10,
  radialSegments = 8,
): THREE.BufferGeometry {
  const cols = radialSegments + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const pt = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const up = new THREE.Vector3();
  const side = new THREE.Vector3();

  for (let i = 0; i <= lengthSegments; i++) {
    const t = i / lengthSegments;
    curve.getPointAt(t, pt);
    curve.getTangentAt(t, tangent).normalize();

    up.copy(pt);
    if (up.lengthSq() < 1e-6) up.set(0, 1, 0);
    up.addScaledVector(tangent, -up.dot(tangent));
    if (up.lengthSq() < 1e-6) up.set(0, 1, 0);
    up.normalize();

    side.crossVectors(tangent, up).normalize();

    // Gentle fullness near root-to-mid, crisp taper toward feathered tip
    const rootRound = i === 0 ? 0.68 : 1.0;
    const widthProfile =
      rootRound *
      THREE.MathUtils.lerp(1.0, tipWidthScale, Math.pow(t, 1.35)) *
      (1 + 0.16 * Math.sin(t * Math.PI));
    const heightProfile =
      rootRound *
      THREE.MathUtils.lerp(1.0, tipHeightScale, Math.pow(t, 1.15)) *
      (1 + 0.10 * Math.sin(t * Math.PI));

    const rx = baseWidth * 0.5 * widthProfile;
    const ry = baseHeight * 0.5 * heightProfile;

    for (let s = 0; s <= radialSegments; s++) {
      const u = s / radialSegments;
      const a = u * Math.PI * 2;
      const ca = Math.cos(a) * rx;
      const sa = Math.sin(a) * ry;
      // Subtle crest ridge along the top of each lock for realistic strand highlights
      const ridge = sa > 0 ? sa * 1.12 : sa * 0.72;
      positions.push(
        pt.x + side.x * ca + up.x * ridge,
        pt.y + side.y * ca + up.y * ridge,
        pt.z + side.z * ca + up.z * ridge,
      );
      uvs.push(u, t);
    }
  }

  for (let i = 0; i < lengthSegments; i++) {
    for (let s = 0; s < radialSegments; s++) {
      const a = i * cols + s;
      const b = a + 1;
      const c = (i + 1) * cols + s;
      const d = c + 1;
      indices.push(a, c, d, a, d, b);
    }
  }

  // Cap root end
  curve.getPointAt(0, pt);
  const rootCenter = positions.length / 3;
  positions.push(pt.x, pt.y, pt.z);
  uvs.push(0.5, 0);
  for (let s = 0; s < radialSegments; s++) {
    indices.push(rootCenter, s, s + 1);
  }

  // Cap tip end
  curve.getPointAt(1, pt);
  const tipStart = lengthSegments * cols;
  const tipCenter = positions.length / 3;
  positions.push(pt.x, pt.y, pt.z);
  uvs.push(0.5, 1);
  for (let s = 0; s < radialSegments; s++) {
    indices.push(tipCenter, tipStart + s + 1, tipStart + s);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Fitted athletic charcoal ribbed tank top (#32353D) with carved U-scoop neckline.
 */
function createScoopTankGeometry(): THREE.BufferGeometry {
  // Strictly inset inside SHIRT_RINGS inner wall so zero dark tank pokes through cream shirt panels
  const rings: Array<[number, number, number, number]> = [
    [-0.015, 0.148, 0.096, 0.000], // tucked cleanly into belt
    [0.090, 0.150, 0.099, 0.000], // athletic waist taper
    [0.195, 0.160, 0.106, 0.001], // lower ribcage
    [0.305, 0.166, 0.111, 0.002], // contoured pecs (clears shirt inner wall cleanly)
    [0.386, 0.158, 0.100, -0.002], // upper chest
    [0.446, 0.132, 0.078, -0.006], // shoulder / back line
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
      const theta = u * Math.PI * 2;
      const angleFromFront = Math.min(theta, Math.PI * 2 - theta);

      let y = baseY;
      let localRz = rz;
      let localZOff = zOff;
      if (r >= ringCount - 2 && angleFromFront < 0.90) {
        const t = angleFromFront / 0.90;
        const scoop = Math.cos(t * Math.PI * 0.5);
        const s2 = scoop * scoop;
        const drop = r === ringCount - 1 ? 0.098 : 0.048;
        y -= s2 * drop;
        if (r === ringCount - 1) {
          localRz += s2 * 0.018;
          localZOff += s2 * 0.004;
        } else {
          localRz += s2 * 0.004;
        }
      }

      // Subtle pectoral contour confined strictly to the open chest center
      const pecMask =
        r === 3 && angleFromFront < 0.42
          ? Math.sin(angleFromFront * 3.8) * Math.cos(angleFromFront * 1.4) * 0.0025
          : 0;
      const x = Math.sin(theta) * rx;
      const z = Math.cos(theta) * (localRz + Math.max(0, pecMask)) + localZOff;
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
 * Thick double-walled open camp-collar overshirt shell wrapping tightly over shoulders & back.
 */
const SHIRT_RINGS: ReadonlyArray<[number, number, number, number, number]> = [
  [-0.068, 0.194, 0.135, -0.002, 0.43], // relaxed hem below belt
  [0.020, 0.189, 0.131, -0.002, 0.41],
  [0.120, 0.188, 0.130, -0.001, 0.39],
  [0.240, 0.198, 0.138, 0.000, 0.36],
  [0.340, 0.204, 0.139, -0.001, 0.40],
  [0.404, 0.194, 0.124, -0.004, 0.49],
  [0.444, 0.160, 0.102, -0.006, 0.58],
  [0.464, 0.102, 0.085, -0.007, 0.66],
];

function createOpenShirtGeometry(): THREE.BufferGeometry {
  const thickness = 0.009;
  const arcSegments = 30;
  const ringCount = SHIRT_RINGS.length;
  const cols = arcSegments + 1;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let layer = 0; layer < 2; layer++) {
    const dr = layer === 0 ? 0 : -thickness;
    for (let r = 0; r < ringCount; r++) {
      const [y, rx, rz, zOff, openHalf] = SHIRT_RINGS[r];
      const v = Math.min(1, r / (ringCount - 2));
      const startAngle = openHalf;
      const endAngle = Math.PI * 2 - openHalf;
      for (let s = 0; s <= arcSegments; s++) {
        const t = s / arcSegments;
        const theta = startAngle + t * (endAngle - startAngle);
        const hemCurve = r === 0 ? -Math.cos(theta) * 0.016 : 0;
        // Subtle natural vertical fabric drape ripples along lower shirt body
        const drape = r <= 3 ? Math.sin(theta * 5.0) * 0.0028 * (1 - r / 4) : 0;
        const x = Math.sin(theta) * (rx + dr + drape);
        const z = Math.cos(theta) * (rz + dr + drape) + zOff;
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

  // Stitch left & right placket vertical edges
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
 * Computes a folded front button-placket strip right along either open shirt edge.
 */
function createPlacketStripGeometry(side: -1 | 1): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  for (let r = 0; r <= 5; r++) {
    const [y, rx, rz, zOff, openHalf] = SHIRT_RINGS[r];
    const theta = side === 1 ? openHalf : Math.PI * 2 - openHalf;
    const x = Math.sin(theta) * (rx + 0.0025);
    const z = Math.cos(theta) * (rz + 0.0025) + zOff;
    const hemCurve = r === 0 ? -Math.cos(theta) * 0.016 : 0;
    pts.push(new THREE.Vector3(x, y + hemCurve, z));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const segs = 20;
  const halfW = 0.014;
  const halfT = 0.0038;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const pt = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const out = new THREE.Vector3();
  const wid = new THREE.Vector3();

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, pt);
    curve.getTangentAt(t, tan).normalize();
    out.set(pt.x, 0, pt.z).normalize();
    wid.crossVectors(tan, out).normalize();

    const corners: Array<[number, number]> = [
      [-halfW, halfT],
      [halfW, halfT],
      [halfW, -halfT],
      [-halfW, -halfT],
    ];
    for (let c = 0; c < 4; c++) {
      const [sw, st] = corners[c];
      positions.push(
        pt.x + wid.x * sw + out.x * st,
        pt.y + wid.y * sw + out.y * st,
        pt.z + wid.z * sw + out.z * st,
      );
      uvs.push(c / 4, t);
    }
  }
  for (let i = 0; i < segs; i++) {
    const b = i * 4;
    const n = (i + 1) * 4;
    for (let c = 0; c < 4; c++) {
      const cn = (c + 1) % 4;
      indices.push(b + c, b + cn, n + cn, b + c, n + cn, n + c);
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
 * Shared vertex sculpting function for the head and its fitted side/back fade hair shell.
 */
function sculptHeadVertex(v: THREE.Vector3, out: THREE.Vector3): void {
  const nx = v.x / 0.114;
  const ny = v.y / 0.114;
  const nz = v.z / 0.114;

  let x = v.x * 0.855;
  let y = v.y * 1.135;
  let z = v.z * 0.965;

  // Balanced occipital cranium fullness
  if (ny > 0.10 && nz < 0) {
    const backLift = Math.max(0, ny - 0.10) * Math.max(0, -nz);
    z -= backLift * 0.012;
    y += backLift * 0.005;
  }

  // Tapered masculine jawline, defined gonion corner & subtle sculpted chin
  if (ny < 0.0) {
    const lower = Math.min(1, -ny);
    x *= 1 - Math.pow(lower, 1.32) * 0.255;

    const jawCorner =
      Math.exp(-Math.pow((ny + 0.46) / 0.24, 2)) *
      Math.exp(-Math.pow((Math.abs(nx) - 0.67) / 0.26, 2)) *
      Math.max(0, nz + 0.36);
    x += Math.sign(x) * jawCorner * 0.0095;

    const chinMask =
      Math.max(0, nz - 0.20) *
      Math.exp(-Math.pow((ny + 0.78) / 0.26, 2)) *
      Math.exp(-Math.pow(nx / 0.34, 2));
    z += chinMask * 0.019;
    y -= chinMask * 0.010;
  }

  // Subtle brow ridge, orbital recesses, athletic cheekbones & temple flattening
  if (nz > 0.42) {
    const frontMask = Math.min(1, (nz - 0.42) / 0.58);
    const brow = Math.exp(-Math.pow((ny - 0.17) / 0.13, 2)) * Math.exp(-Math.pow(nx / 0.64, 2));
    z += brow * frontMask * 0.008;

    const socket =
      Math.exp(-Math.pow((ny - 0.015) / 0.12, 2)) *
      (Math.exp(-Math.pow((nx - 0.34) / 0.18, 2)) + Math.exp(-Math.pow((nx + 0.34) / 0.18, 2)));
    z -= socket * frontMask * 0.0062;

    const cheek =
      Math.exp(-Math.pow((ny + 0.17) / 0.17, 2)) *
      (Math.exp(-Math.pow((nx - 0.51) / 0.22, 2)) + Math.exp(-Math.pow((nx + 0.51) / 0.22, 2)));
    z += cheek * frontMask * 0.0072;
    x += Math.sign(x) * cheek * frontMask * 0.0045;
  }

  // Subtle temple taper so forehead frames naturally
  if (ny > 0.18 && ny < 0.65 && Math.abs(nx) > 0.58 && nz > -0.1) {
    const tMask =
      Math.exp(-Math.pow((ny - 0.36) / 0.22, 2)) * Math.max(0, Math.abs(nx) - 0.58);
    x -= Math.sign(x) * tMask * 0.006;
  }

  out.set(x, y, z);
}

/**
 * Smooth sculpted athletic male head with UV seam at -Z and u=0.5 facing +Z.
 */
function createSculptedHeadGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.114, 40, 30);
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
 * Close-cropped tapered side & back fade hair shell fitted flush to sculpted cranium.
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

    const foreheadCut = 0.068 + 0.012 * Math.max(0, 1 - Math.abs(v.x) / 0.072);
    const isTop = v.y >= foreheadCut;
    const isSideFade = v.z <= 0.026 && v.y >= -0.012 && Math.abs(v.x) >= 0.052;
    const isBackFade = v.z <= -0.004 && v.y >= -0.056;

    keepVert[i] = isTop || isSideFade || isBackFade;

    const frontProximity = v.z > 0.03 ? Math.max(0, 1 - (v.y - foreheadCut) / 0.028) : 0;
    const napeFade = v.z < -0.02 && v.y < -0.02 ? THREE.MathUtils.clamp((-0.02 - v.y) / 0.038, 0, 1) : 0;
    const baseThick = v.y > 0.05 ? 0.0048 : v.y > 0.0 ? 0.0038 : 0.0028;
    const thickness = THREE.MathUtils.lerp(
      baseThick,
      0.0009,
      Math.max(THREE.MathUtils.clamp(frontProximity, 0, 1), napeFade),
    );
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
 * Closed flat-ribbon crossbody sling strap hugging the torso tightly with outward normals.
 */
function createClosedStrapRibbonGeometry(
  curve: THREE.CatmullRomCurve3,
  width: number,
  thickness: number,
  segments = 76,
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
      uvs.push(c / 4, t * 7);
    }
  }

  for (let i = 0; i < segments; i++) {
    const base = i * 4;
    const next = (i + 1) * 4;
    for (let c = 0; c < 4; c++) {
      const cNext = (c + 1) % 4;
      indices.push(base + c, base + cNext, next + cNext, base + c, next + cNext, next + c);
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
 * Rounded anatomical foot-plan shape in XZ (mapped to XY before rotating X=-PI/2).
 * Heel sits at negative z, toe box at positive z.
 */
function createSneakerPlanShape(halfWidth: number, heelZ: number, toeZ: number): THREE.Shape {
  const s = new THREE.Shape();
  // Start at heel center (x = 0, y = -heelZ in extruded XY -> rotated to +Z)
  s.moveTo(0, heelZ);
  s.bezierCurveTo(halfWidth * 0.78, heelZ, halfWidth * 0.90, heelZ * 0.65, halfWidth * 0.88, heelZ * 0.25);
  s.bezierCurveTo(halfWidth * 0.86, 0.0, halfWidth * 1.02, toeZ * 0.35, halfWidth * 0.96, toeZ * 0.68);
  s.bezierCurveTo(halfWidth * 0.88, toeZ * 0.94, halfWidth * 0.45, toeZ, 0, toeZ);
  s.bezierCurveTo(-halfWidth * 0.45, toeZ, -halfWidth * 0.88, toeZ * 0.94, -halfWidth * 0.96, toeZ * 0.68);
  s.bezierCurveTo(-halfWidth * 1.02, toeZ * 0.35, -halfWidth * 0.86, 0.0, -halfWidth * 0.88, heelZ * 0.25);
  s.bezierCurveTo(-halfWidth * 0.90, heelZ * 0.65, -halfWidth * 0.78, heelZ, 0, heelZ);
  s.closePath();
  return s;
}

/**
 * Builds a realistic sneaker side stripe ribbon hugging either shoe flank.
 */
function createSneakerStripeGeometry(side: -1 | 1, yOffset = 0): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector3(side * 0.052, 0.044 + yOffset, -0.068),
    new THREE.Vector3(side * 0.055, 0.052 + yOffset, -0.022),
    new THREE.Vector3(side * 0.056, 0.062 + yOffset, 0.028),
    new THREE.Vector3(side * 0.052, 0.068 + yOffset, 0.072),
  ];
  const curve = new THREE.CatmullRomCurve3(pts);
  const segs = 12;
  const halfH = yOffset < -0.008 ? 0.0036 : 0.0085;
  const halfT = 0.0028;
  const pos: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];
  const p = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const out = new THREE.Vector3(side, 0, 0);
  const up = new THREE.Vector3();

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, p);
    curve.getTangentAt(t, tan).normalize();
    up.crossVectors(out, tan).normalize();
    if (up.y < 0) up.negate();
    const taper = THREE.MathUtils.lerp(1.18, 0.52, t);
    const corners: Array<[number, number]> = [
      [-halfH * taper, halfT],
      [halfH * taper, halfT],
      [halfH * taper, -halfT],
      [-halfH * taper, -halfT],
    ];
    for (let c = 0; c < 4; c++) {
      const [h, th] = corners[c];
      pos.push(p.x + out.x * th + up.x * h, p.y + out.y * th + up.y * h, p.z + out.z * th + up.z * h);
      uvs.push(t, c / 4);
    }
  }
  for (let i = 0; i < segs; i++) {
    const b = i * 4;
    const n = (i + 1) * 4;
    for (let c = 0; c < 4; c++) {
      const cn = (c + 1) % 4;
      if (side === 1) {
        idx.push(b + c, b + cn, n + cn, b + c, n + cn, n + c);
      } else {
        idx.push(b + c, n + c, n + cn, b + c, n + cn, b + cn);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

// ---------------------------------------------------------------------------
// Procedural PBR Micro-Surface & High-Res Canvas Textures (Module-Cached)
// ---------------------------------------------------------------------------

interface CachedProtagonistTextures {
  shirtTex: THREE.CanvasTexture | null;
  faceTex: THREE.CanvasTexture | null;
  cargoTex: THREE.CanvasTexture | null;
  tankTex: THREE.CanvasTexture | null;
  hairTex: THREE.CanvasTexture | null;
  skinBumpTex: THREE.CanvasTexture | null;
  linenBumpTex: THREE.CanvasTexture | null;
  ribBumpTex: THREE.CanvasTexture | null;
  twillBumpTex: THREE.CanvasTexture | null;
  nylonAlbedoTex: THREE.CanvasTexture | null;
  nylonBumpTex: THREE.CanvasTexture | null;
  leatherBumpTex: THREE.CanvasTexture | null;
}

let cachedTextures: CachedProtagonistTextures | null = null;
let cachedTextureRefs = 0;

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
  for (let i = 0; i < 4600; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const v = Math.floor(106 + rand() * 44);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x, y, 1.3, 1.3);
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

  for (let y = 0; y < 256; y += 3) {
    const lum = y % 6 === 0 ? 156 : 112;
    ctx.fillStyle = `rgba(${lum},${lum},${lum},0.46)`;
    ctx.fillRect(0, y, 256, 1.5);
  }
  for (let x = 0; x < 256; x += 3) {
    const lum = x % 6 === 0 ? 162 : 108;
    ctx.fillStyle = `rgba(${lum},${lum},${lum},0.40)`;
    ctx.fillRect(x, 0, 1.5, 256);
  }
  ctx.strokeStyle = 'rgba(72,72,72,0.18)';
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
    ctx.fillStyle = '#c0c0c0';
    ctx.fillRect(x, 0, 2, 128);
    ctx.fillStyle = '#484848';
    ctx.fillRect(x + 2, 0, 2, 128);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 2);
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

  for (let y = 0; y < 256; y += 2) {
    ctx.fillStyle = y % 4 === 0 ? 'rgba(255,255,255,0.032)' : 'rgba(0,0,0,0.055)';
    ctx.fillRect(0, y, 256, 1);
  }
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
    bctx.strokeStyle = '#c8c8c8';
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

  ctx.strokeStyle = '#acacac';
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
  for (let i = 0; i < 1800; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const r = 1.4 + rand() * 2.2;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(175,175,175,0.34)' : 'rgba(85,85,85,0.34)';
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

/**
 * 1024×1024 procedural camp-collar shirt texture:
 * warm cream #F3EBDC, coastal teal palm fronds #4E9A98, coral/gold Philippine
 * diamond geometric bands (#E98B74 / #D8A855), cotton micro-grain & subtle drape folds.
 */
function createTropicalShirtTexture(): THREE.CanvasTexture | null {
  const pair = createPbrCanvas(1024);
  if (!pair) return null;
  const [c, ctx] = pair;
  const size = 1024;

  ctx.fillStyle = PALETTE.shirtCream;
  ctx.fillRect(0, 0, size, size);

  // Subtle woven cotton-linen cross-slub micro-grain
  ctx.fillStyle = 'rgba(116, 98, 76, 0.065)';
  for (let y = 0; y < size; y += 3) ctx.fillRect(0, y, size, 1);
  ctx.fillStyle = 'rgba(116, 98, 76, 0.05)';
  for (let x = 0; x < size; x += 5) ctx.fillRect(x, 0, 1, size);

  // Natural vertical seam-fold shadow modulation
  for (const fx of [185, 345, 512, 678, 840]) {
    const fold = ctx.createLinearGradient(fx - 36, 0, fx + 36, 0);
    fold.addColorStop(0, 'rgba(92, 76, 56, 0)');
    fold.addColorStop(0.5, 'rgba(92, 76, 56, 0.065)');
    fold.addColorStop(1, 'rgba(92, 76, 56, 0)');
    ctx.fillStyle = fold;
    ctx.fillRect(fx - 36, 0, 72, size);
  }

  // Collar yoke & bottom hem soft AO shading
  const vGrad = ctx.createLinearGradient(0, 0, 0, size);
  vGrad.addColorStop(0, 'rgba(84, 68, 50, 0.13)');
  vGrad.addColorStop(0.14, 'rgba(84, 68, 50, 0)');
  vGrad.addColorStop(0.84, 'rgba(84, 68, 50, 0)');
  vGrad.addColorStop(1, 'rgba(84, 68, 50, 0.15)');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, size, size);

  const drawVerticalWeaveBand = (cx: number, yStart: number, height: number, bandW = 46) => {
    ctx.save();
    ctx.globalAlpha = 0.88;
    const half = bandW * 0.5;

    ctx.fillStyle = 'rgba(216, 168, 85, 0.14)';
    ctx.fillRect(cx - half, yStart, bandW, height);

    ctx.strokeStyle = PALETTE.coral;
    ctx.lineWidth = 4.6;
    ctx.beginPath();
    ctx.moveTo(cx - half, yStart);
    ctx.lineTo(cx - half, yStart + height);
    ctx.moveTo(cx + half, yStart);
    ctx.lineTo(cx + half, yStart + height);
    ctx.stroke();

    ctx.strokeStyle = PALETTE.gold;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(cx - half + 6, yStart);
    ctx.lineTo(cx - half + 6, yStart + height);
    ctx.moveTo(cx + half - 6, yStart);
    ctx.lineTo(cx + half - 6, yStart + height);
    ctx.stroke();

    const step = 38;
    for (let y = yStart + 20; y < yStart + height - 14; y += step) {
      // Inabel/Ifugao-inspired diamond loom motif
      ctx.fillStyle = PALETTE.coral;
      ctx.beginPath();
      ctx.moveTo(cx, y - 14);
      ctx.lineTo(cx + 13.5, y);
      ctx.lineTo(cx, y + 14);
      ctx.lineTo(cx - 13.5, y);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = PALETTE.shirtCream;
      ctx.beginPath();
      ctx.moveTo(cx, y - 8.5);
      ctx.lineTo(cx + 8, y);
      ctx.lineTo(cx, y + 8.5);
      ctx.lineTo(cx - 8, y);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = PALETTE.gold;
      ctx.beginPath();
      ctx.arc(cx, y, 3.6, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = PALETTE.tealPalm;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(cx - 11, y - 19);
      ctx.lineTo(cx, y - 24);
      ctx.lineTo(cx + 11, y - 19);
      ctx.stroke();
    }
    ctx.restore();
  };

  const drawHorizontalWeaveBand = (xStart: number, cy: number, width: number, bandH = 38) => {
    ctx.save();
    ctx.globalAlpha = 0.88;
    const half = bandH * 0.5;
    ctx.fillStyle = 'rgba(233, 139, 116, 0.14)';
    ctx.fillRect(xStart, cy - half, width, bandH);

    ctx.strokeStyle = PALETTE.coral;
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.moveTo(xStart, cy - half);
    ctx.lineTo(xStart + width, cy - half);
    ctx.moveTo(xStart, cy + half);
    ctx.lineTo(xStart + width, cy + half);
    ctx.stroke();

    ctx.strokeStyle = PALETTE.gold;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(xStart, cy - half + 5.5);
    ctx.lineTo(xStart + width, cy - half + 5.5);
    ctx.moveTo(xStart, cy + half - 5.5);
    ctx.lineTo(xStart + width, cy + half - 5.5);
    ctx.stroke();

    for (let x = xStart + 18; x < xStart + width - 14; x += 30) {
      ctx.fillStyle = PALETTE.gold;
      ctx.beginPath();
      ctx.moveTo(x, cy - 11);
      ctx.lineTo(x + 11, cy);
      ctx.lineTo(x, cy + 11);
      ctx.lineTo(x - 11, cy);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = PALETTE.coral;
      ctx.beginPath();
      ctx.arc(x, cy, 4.1, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  };

  // Front placket framing vertical borders, center back Philippine weave band & hem border
  drawVerticalWeaveBand(74, 140, 770, 46);
  drawVerticalWeaveBand(950, 140, 770, 46);
  drawVerticalWeaveBand(512, 130, 560, 48);

  // Full bottom hem geometric band (y ~ 960 -> bottom hem v = 0)
  drawHorizontalWeaveBand(0, 956, size, 40);
  // Subtle shoulder yoke borders
  drawHorizontalWeaveBand(230, 142, 165, 32);
  drawHorizontalWeaveBand(630, 142, 165, 32);
  drawHorizontalWeaveBand(442, 745, 140, 34);

  const drawPalm = (px: number, py: number, scale: number, lean = 0.16) => {
    ctx.save();
    ctx.globalAlpha = 0.86;
    ctx.translate(px, py);
    ctx.scale(scale, scale);

    ctx.strokeStyle = PALETTE.tealDeep;
    ctx.lineWidth = 9.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 68);
    ctx.quadraticCurveTo(lean * 38, 16, lean * 18, -36);
    ctx.stroke();

    ctx.strokeStyle = PALETTE.tealPalm;
    ctx.lineWidth = 6.2;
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
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(len * 0.5, -14 * droopSign, len, 10 * droopSign);
      ctx.stroke();

      ctx.fillStyle = PALETTE.tealPalm;
      const steps = 12;
      for (let i = 2; i <= steps; i++) {
        const f = i / steps;
        const bx = f * len;
        const by = 2 * (1 - f) * f * (-14 * droopSign) + f * f * (10 * droopSign);
        const leafLen = Math.sin(f * Math.PI) * 25 + 6;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + 7, by + leafLen * droopSign);
        ctx.lineTo(bx - 3, by + leafLen * 0.72 * droopSign);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = i % 2 === 0 ? PALETTE.tealPalm : PALETTE.tealLight;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + 5, by - leafLen * 0.45 * droopSign);
        ctx.lineTo(bx - 2, by - leafLen * 0.30 * droopSign);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = PALETTE.tealPalm;
      }
      ctx.restore();
    }
    ctx.restore();
  };

  drawPalm(195, 290, 1.38, 0.22);
  drawPalm(828, 290, 1.38, -0.22);
  drawPalm(185, 760, 1.30, 0.16);
  drawPalm(842, 760, 1.30, -0.16);
  drawPalm(375, 275, 1.48, -0.18);
  drawPalm(665, 315, 1.44, 0.20);
  drawPalm(645, 745, 1.42, -0.16);
  drawPalm(355, 735, 1.34, 0.18);
  drawPalm(290, 520, 1.15, 0.15);
  drawPalm(735, 525, 1.15, -0.15);

  // Subtle Philippine 8-ray sun-star coastal motif accents
  const stars: Array<[number, number, string, number]> = [
    [136, 505, PALETTE.gold, 15],
    [888, 505, PALETTE.gold, 15],
    [422, 465, PALETTE.tealPalm, 14],
    [600, 485, PALETTE.coral, 14],
    [465, 650, PALETTE.coral, 12],
    [560, 235, PALETTE.gold, 13],
    [255, 195, PALETTE.coral, 11],
    [765, 195, PALETTE.gold, 11],
    [285, 860, PALETTE.gold, 12],
    [735, 860, PALETTE.coral, 12],
  ];
  for (const [sx, sy, col, rad] of stars) {
    ctx.save();
    ctx.globalAlpha = 0.78;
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

  // Printed fabric wash so dye settles naturally into cotton weave
  ctx.fillStyle = 'rgba(243, 235, 220, 0.08)';
  for (let y = 0; y < size; y += 6) ctx.fillRect(0, y, size, 1.5);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createFaceTexture(): THREE.CanvasTexture | null {
  const pair = createPbrCanvas(512);
  if (!pair) return null;
  const [c, ctx] = pair;
  const size = 512;

  // Natural Southeast Asian warm tan complexion gradient
  const skinGrad = ctx.createLinearGradient(0, 0, 0, size);
  skinGrad.addColorStop(0.0, '#b27850');
  skinGrad.addColorStop(0.38, '#c78c63');
  skinGrad.addColorStop(0.58, '#b97f56');
  skinGrad.addColorStop(0.82, '#aa714b');
  skinGrad.addColorStop(1.0, '#a06843');
  ctx.fillStyle = skinGrad;
  ctx.fillRect(0, 0, size, size);

  let poreSeed = 7711;
  const poreRand = () => {
    poreSeed = (poreSeed * 1664525 + 1013904223) >>> 0;
    return poreSeed / 4294967296;
  };
  for (let i = 0; i < 2000; i++) {
    const px = poreRand() * size;
    const py = 175 + poreRand() * 240;
    ctx.fillStyle = poreRand() > 0.5 ? 'rgba(226,170,130,0.06)' : 'rgba(92,50,28,0.07)';
    ctx.fillRect(px, py, 1.4, 1.4);
  }

  // Symmetrical dark-espresso hairline & side/back fade
  const topGrad = ctx.createLinearGradient(0, 0, 0, 192);
  topGrad.addColorStop(0, '#19120e');
  topGrad.addColorStop(0.78, '#221914');
  topGrad.addColorStop(0.94, 'rgba(34, 25, 20, 0.52)');
  topGrad.addColorStop(1, 'rgba(34, 25, 20, 0)');
  ctx.fillStyle = topGrad;
  ctx.fillRect(0, 0, size, 192);

  for (const [x0, x1] of [
    [0, 174],
    [338, 512],
  ]) {
    const fadeGrad = ctx.createLinearGradient(0, 140, 0, 372);
    fadeGrad.addColorStop(0.0, '#1d1511');
    fadeGrad.addColorStop(0.56, '#2a1f19');
    fadeGrad.addColorStop(0.82, 'rgba(48, 36, 28, 0.56)');
    fadeGrad.addColorStop(0.95, 'rgba(72, 52, 38, 0.16)');
    fadeGrad.addColorStop(1.0, 'rgba(72, 52, 38, 0)');
    ctx.fillStyle = fadeGrad;
    ctx.fillRect(x0, 140, x1 - x0, 232);
  }

  for (const sx of [180, 332]) {
    const sbGrad = ctx.createLinearGradient(0, 200, 0, 308);
    sbGrad.addColorStop(0, 'rgba(36, 26, 20, 0.62)');
    sbGrad.addColorStop(0.66, 'rgba(52, 38, 29, 0.24)');
    sbGrad.addColorStop(1, 'rgba(52, 38, 29, 0)');
    ctx.fillStyle = sbGrad;
    ctx.fillRect(sx - 5, 200, 10, 108);
  }

  const foreheadGrad = ctx.createRadialGradient(256, 210, 22, 256, 198, 86);
  foreheadGrad.addColorStop(0, '#c88d64');
  foreheadGrad.addColorStop(0.68, '#be835a');
  foreheadGrad.addColorStop(0.86, 'rgba(186, 128, 88, 0.65)');
  foreheadGrad.addColorStop(1, 'rgba(186, 128, 88, 0)');
  ctx.fillStyle = foreheadGrad;
  ctx.beginPath();
  ctx.ellipse(256, 196, 68, 38, 0, 0, Math.PI * 2);
  ctx.fill();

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

  // Cheek warmth, sculpted hollow below cheekbones, forehead highlight & eye-socket AO
  drawRadialTone(204, 292, 26, 20, 'rgba(170, 90, 60, 0.20)');
  drawRadialTone(308, 292, 26, 20, 'rgba(170, 90, 60, 0.20)');
  drawRadialTone(196, 326, 28, 20, 'rgba(84, 46, 26, 0.30)');
  drawRadialTone(316, 326, 28, 20, 'rgba(84, 46, 26, 0.30)');
  drawRadialTone(256, 205, 42, 16, 'rgba(246, 202, 162, 0.26)');
  drawRadialTone(224, 248, 26, 16, 'rgba(90, 50, 30, 0.36)');
  drawRadialTone(288, 248, 26, 16, 'rgba(90, 50, 30, 0.36)');

  // Subtle groomed light 5-o'clock stubble across jaw, chin & upper lip
  drawRadialTone(256, 362, 58, 34, 'rgba(42, 28, 20, 0.14)');
  drawRadialTone(220, 352, 26, 22, 'rgba(42, 28, 20, 0.11)');
  drawRadialTone(292, 352, 26, 22, 'rgba(42, 28, 20, 0.11)');
  drawRadialTone(256, 323, 24, 8, 'rgba(42, 28, 20, 0.12)');

  ctx.fillStyle = 'rgba(36, 24, 17, 0.16)';
  let seed = 2026;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 720; i++) {
    const angle = nextRand() * Math.PI * 2;
    const dist = Math.sqrt(nextRand());
    const sx = 256 + Math.cos(angle) * dist * 54;
    const sy = 356 + Math.sin(angle) * dist * 32;
    if (Math.abs(sx - 256) < 22 && Math.abs(sy - 336) < 9.5) continue;
    ctx.fillRect(sx, sy, 1.05, 1.05);
  }

  // Feathered individual-stroke dark-espresso eyebrows
  for (const dir of [-1, 1] as const) {
    ctx.save();
    ctx.fillStyle = 'rgba(26, 18, 13, 0.85)';
    ctx.beginPath();
    ctx.moveTo(256 + dir * 10, 224);
    ctx.quadraticCurveTo(256 + dir * 29, 215, 256 + dir * 50, 224);
    ctx.lineTo(256 + dir * 48, 232);
    ctx.quadraticCurveTo(256 + dir * 28, 225, 256 + dir * 11, 233);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = 'rgba(18, 12, 8, 0.72)';
    ctx.lineWidth = 1.4;
    for (let h = 0; h < 14; h++) {
      const f = h / 13;
      const bx = 256 + dir * (11 + f * 37);
      const by = 229 - Math.sin(f * Math.PI) * 5;
      ctx.beginPath();
      ctx.moveTo(bx, by + 3);
      ctx.lineTo(bx + dir * 4, by - 4.5);
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(72, 38, 22, 0.36)';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(256 + dir * 12, 236);
    ctx.quadraticCurveTo(256 + dir * 28, 231, 256 + dir * 45, 236);
    ctx.stroke();
    ctx.restore();
  }

  // Expressive realistic eyes: shaded sclera, radial dark-espresso iris & corneal glints
  for (const dir of [-1, 1] as const) {
    const ex = 256 + dir * 30.5;
    const ey = 252;

    ctx.strokeStyle = 'rgba(54, 28, 16, 0.70)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(ex - 16 * dir, ey - 8);
    ctx.quadraticCurveTo(ex, ey - 14.5, ex + 17 * dir, ey - 6);
    ctx.stroke();

    ctx.fillStyle = '#efe7df';
    ctx.beginPath();
    ctx.moveTo(ex - 16.5, ey + 0.5);
    ctx.quadraticCurveTo(ex, ey - 9.8, ex + 16.5, ey + 0.5);
    ctx.quadraticCurveTo(ex, ey + 8.0, ex - 16.5, ey + 0.5);
    ctx.closePath();
    ctx.fill();

    ctx.save();
    ctx.clip();
    // Subtle upper-eyelid ambient shadow over sclera
    const lidAO = ctx.createLinearGradient(0, ey - 10, 0, ey + 2);
    lidAO.addColorStop(0, 'rgba(65, 42, 32, 0.42)');
    lidAO.addColorStop(1, 'rgba(65, 42, 32, 0)');
    ctx.fillStyle = lidAO;
    ctx.fillRect(ex - 18, ey - 10, 36, 12);

    // Rich layered dark-brown iris
    ctx.fillStyle = '#1e1009';
    ctx.beginPath();
    ctx.arc(ex, ey, 7.6, 0, Math.PI * 2);
    ctx.fill();

    const irisGrad = ctx.createRadialGradient(ex, ey + 0.5, 2.0, ex, ey, 7.2);
    irisGrad.addColorStop(0, '#5a331d');
    irisGrad.addColorStop(0.65, '#321b0f');
    irisGrad.addColorStop(1, '#160b06');
    ctx.fillStyle = irisGrad;
    ctx.beginPath();
    ctx.arc(ex, ey + 0.4, 6.2, 0, Math.PI * 2);
    ctx.fill();

    // Pupil
    ctx.fillStyle = '#090402';
    ctx.beginPath();
    ctx.arc(ex, ey, 3.1, 0, Math.PI * 2);
    ctx.fill();

    // Crisp corneal glints
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(ex - 2.3, ey - 2.2, 1.9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath();
    ctx.arc(ex + 2.3, ey + 1.8, 0.95, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = 'rgba(26, 16, 11, 0.80)';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ex - 16.5, ey + 0.5);
    ctx.quadraticCurveTo(ex, ey - 9.8, ex + 16.5, ey + 0.5);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(72, 42, 28, 0.38)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(ex - 13.5, ey + 2.2);
    ctx.quadraticCurveTo(ex, ey + 8.3, ex + 13.5, ey + 2.2);
    ctx.stroke();
  }

  // Nose bridge highlight, side contours, nostrils & subtle philtrum
  const noseHighlight = ctx.createLinearGradient(256, 244, 256, 302);
  noseHighlight.addColorStop(0, 'rgba(248, 208, 170, 0.42)');
  noseHighlight.addColorStop(0.75, 'rgba(248, 208, 170, 0.54)');
  noseHighlight.addColorStop(1, 'rgba(248, 208, 170, 0)');
  ctx.strokeStyle = noseHighlight;
  ctx.lineWidth = 6.0;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(256, 247);
  ctx.lineTo(256, 298);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(84, 46, 26, 0.48)';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(248, 252);
  ctx.lineTo(245, 297);
  ctx.moveTo(264, 252);
  ctx.lineTo(267, 297);
  ctx.stroke();

  drawRadialTone(256, 307, 16, 6, 'rgba(72, 36, 20, 0.36)');
  ctx.fillStyle = 'rgba(54, 26, 15, 0.62)';
  ctx.beginPath();
  ctx.ellipse(248, 303, 4.5, 2.4, 0.22, 0, Math.PI * 2);
  ctx.ellipse(264, 303, 4.5, 2.4, -0.22, 0, Math.PI * 2);
  ctx.fill();
  drawRadialTone(256, 320, 5, 8, 'rgba(78, 42, 24, 0.16)');

  // Natural confident sculpted lips
  ctx.fillStyle = '#91503c';
  ctx.beginPath();
  ctx.moveTo(232, 336);
  ctx.quadraticCurveTo(245, 328, 256, 331.5);
  ctx.quadraticCurveTo(267, 328, 280, 335);
  ctx.quadraticCurveTo(256, 339.5, 232, 336);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#ae6950';
  ctx.beginPath();
  ctx.moveTo(234, 336.5);
  ctx.quadraticCurveTo(256, 348.5, 278, 335.5);
  ctx.quadraticCurveTo(256, 339.5, 234, 336.5);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(244, 202, 176, 0.30)';
  ctx.beginPath();
  ctx.ellipse(256, 341, 9.5, 2.3, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(70, 34, 22, 0.64)';
  ctx.lineWidth = 1.7;
  ctx.beginPath();
  ctx.moveTo(231, 336);
  ctx.quadraticCurveTo(256, 340.5, 281, 334.5);
  ctx.stroke();

  drawRadialTone(256, 352, 14, 5.5, 'rgba(66, 34, 20, 0.25)');

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createCargoPantsTexture(): THREE.CanvasTexture | null {
  const pair = createPbrCanvas(512);
  if (!pair) return null;
  const [c, ctx] = pair;
  const size = 512;

  ctx.fillStyle = PALETTE.cargoOlive;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(32, 36, 25, 0.085)';
  ctx.lineWidth = 1.2;
  for (let i = -size; i < size * 2; i += 7) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + size * 0.5, size);
    ctx.stroke();
  }

  const creases: Array<[number, number, number, number, string]> = [
    [60, 240, 450, 262, 'rgba(34, 38, 26, 0.24)'],
    [70, 252, 440, 274, 'rgba(136, 144, 114, 0.16)'],
    [50, 390, 460, 410, 'rgba(34, 38, 26, 0.22)'],
    [80, 110, 430, 130, 'rgba(34, 38, 26, 0.16)'],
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

  // Twin vertical flat-felled cargo outseam stitching
  ctx.strokeStyle = 'rgba(30, 34, 24, 0.34)';
  ctx.lineWidth = 2.0;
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
  cuffGrad.addColorStop(1, 'rgba(28, 32, 22, 0.28)');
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
  const pair = createPbrCanvas(256);
  if (!pair) return null;
  const [c, ctx] = pair;

  ctx.fillStyle = PALETTE.tankCharcoal;
  ctx.fillRect(0, 0, 256, 256);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.042)';
  for (let x = 0; x < 256; x += 4) ctx.fillRect(x, 0, 1.5, 256);

  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.065)');
  grad.addColorStop(0.45, 'rgba(0, 0, 0, 0)');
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
  const pair = createPbrCanvas(256);
  if (!pair) return null;
  const [c, ctx] = pair;

  ctx.fillStyle = PALETTE.hairEspresso;
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 200; i++) {
    const x = (i / 200) * 256;
    ctx.strokeStyle = i % 3 === 0 ? 'rgba(98, 70, 52, 0.34)' : 'rgba(10, 6, 4, 0.56)';
    ctx.lineWidth = i % 3 === 0 ? 1.4 : 2.1;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.quadraticCurveTo(x + Math.sin(i * 0.4) * 7, 128, x + 5, 256);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function acquireCachedTextures(): CachedProtagonistTextures {
  if (!cachedTextures) {
    const ripstop = createRipstopNylonMaps();
    cachedTextures = {
      shirtTex: createTropicalShirtTexture(),
      faceTex: createFaceTexture(),
      cargoTex: createCargoPantsTexture(),
      tankTex: createTankTexture(),
      hairTex: createHairTexture(),
      skinBumpTex: createSkinPoreBumpTexture(),
      linenBumpTex: createLinenWeaveBumpTexture(),
      ribBumpTex: createRibbedCottonBumpTexture(),
      twillBumpTex: createTwillBumpTexture(),
      nylonAlbedoTex: ripstop.albedo,
      nylonBumpTex: ripstop.bump,
      leatherBumpTex: createLeatherGrainBumpTexture(),
    };
  }
  cachedTextureRefs += 1;
  return cachedTextures;
}

function releaseCachedTextures(): void {
  cachedTextureRefs = Math.max(0, cachedTextureRefs - 1);
  if (cachedTextureRefs === 0 && cachedTextures) {
    for (const tex of Object.values(cachedTextures)) {
      tex?.dispose();
    }
    cachedTextures = null;
  }
}

// ---------------------------------------------------------------------------
// Main Sculpted Protagonist Rig Builder
// ---------------------------------------------------------------------------

export function createProtagonistRig(): ProtagonistRig {
  const root = new THREE.Group();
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

  const tex = acquireCachedTextures();

  // Coastal Stylized-Realistic PBR Materials (zero cartoon BackSide ink outlines!)
  const skinMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: PALETTE.skinMid,
      roughness: 0.56,
      metalness: 0.0,
      bumpMap: tex.skinBumpTex ?? undefined,
      bumpScale: 0.0016,
      sheen: 0.22,
      sheenRoughness: 0.72,
      sheenColor: new THREE.Color('#da865c'),
    }),
  );
  const faceMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      map: tex.faceTex ?? undefined,
      roughness: 0.54,
      metalness: 0.0,
      bumpMap: tex.skinBumpTex ?? undefined,
      bumpScale: 0.0013,
      sheen: 0.20,
      sheenRoughness: 0.72,
      sheenColor: new THREE.Color('#da865c'),
    }),
  );
  const hairMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: tex.hairTex ? '#ffffff' : PALETTE.hairEspresso,
      map: tex.hairTex ?? undefined,
      bumpMap: tex.hairTex ?? undefined,
      bumpScale: 0.0040,
      roughness: 0.48,
      metalness: 0.08,
    }),
  );
  const tankMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: tex.tankTex ? '#ffffff' : PALETTE.tankCharcoal,
      map: tex.tankTex ?? undefined,
      bumpMap: tex.ribBumpTex ?? undefined,
      bumpScale: 0.0042,
      roughness: 0.88,
      metalness: 0.0,
    }),
  );
  const shirtMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: tex.shirtTex ? '#ffffff' : PALETTE.shirtCream,
      map: tex.shirtTex ?? undefined,
      bumpMap: tex.linenBumpTex ?? undefined,
      bumpScale: 0.0042,
      roughness: 0.86,
      metalness: 0.0,
      sheen: 0.26,
      sheenRoughness: 0.86,
      sheenColor: new THREE.Color('#f7efe2'),
    }),
  );
  const shirtCreamPlainMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: PALETTE.shirtCream,
      bumpMap: tex.linenBumpTex ?? undefined,
      bumpScale: 0.0038,
      roughness: 0.86,
      metalness: 0.0,
      sheen: 0.26,
      sheenRoughness: 0.86,
      sheenColor: new THREE.Color('#f7efe2'),
    }),
  );
  const buttonMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#e8decb',
      roughness: 0.34,
      metalness: 0.08,
    }),
  );
  const cargoMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: tex.cargoTex ? '#ffffff' : PALETTE.cargoOlive,
      map: tex.cargoTex ?? undefined,
      bumpMap: tex.twillBumpTex ?? undefined,
      bumpScale: 0.0042,
      roughness: 0.89,
      metalness: 0.0,
    }),
  );
  const cargoTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: PALETTE.cargoDark,
      bumpMap: tex.twillBumpTex ?? undefined,
      bumpScale: 0.0038,
      roughness: 0.90,
      metalness: 0.0,
    }),
  );
  const bagMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: tex.nylonAlbedoTex ? '#ffffff' : PALETTE.bagDark,
      map: tex.nylonAlbedoTex ?? undefined,
      bumpMap: tex.nylonBumpTex ?? undefined,
      bumpScale: 0.0048,
      roughness: 0.80,
      metalness: 0.04,
    }),
  );
  const bagPanelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: PALETTE.bagPanel,
      bumpMap: tex.nylonBumpTex ?? undefined,
      bumpScale: 0.0038,
      roughness: 0.76,
      metalness: 0.06,
    }),
  );
  // Exact gold link chain PBR spec requested: metalness 0.96, roughness 0.16
  const goldMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: PALETTE.gold,
      metalness: 0.96,
      roughness: 0.16,
    }),
  );
  const silverMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: PALETTE.steelBrushed,
      metalness: 0.94,
      roughness: 0.24,
    }),
  );
  const gunmetalMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: PALETTE.gunmetal,
      metalness: 0.88,
      roughness: 0.28,
    }),
  );
  const watchDialMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: '#171b22',
      roughness: 0.14,
      metalness: 0.20,
      clearcoat: 0.85,
      clearcoatRoughness: 0.08,
    }),
  );
  const sneakerMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: PALETTE.sneakerCream,
      bumpMap: tex.leatherBumpTex ?? undefined,
      bumpScale: 0.0032,
      roughness: 0.54,
      metalness: 0.02,
    }),
  );
  const coralMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: PALETTE.coral,
      roughness: 0.68,
      metalness: 0.0,
    }),
  );
  const goldAccentMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: PALETTE.gold,
      roughness: 0.58,
      metalness: 0.12,
    }),
  );
  const midsoleMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: PALETTE.midsoleCream,
      roughness: 0.78,
      metalness: 0.0,
    }),
  );
  const cupsoleRimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: PALETTE.sneakerRim,
      roughness: 0.88,
      metalness: 0.0,
    }),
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
      color: '#071018',
      roughness: 0.03,
      metalness: 0.42,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      reflectivity: 1.0,
    }),
  );
  const braceletLightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: PALETTE.leatherBrown,
      bumpMap: tex.leatherBumpTex ?? undefined,
      bumpScale: 0.0032,
      roughness: 0.58,
      metalness: 0.02,
    }),
  );
  const braceletDarkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: PALETTE.leatherDark,
      bumpMap: tex.leatherBumpTex ?? undefined,
      bumpScale: 0.0032,
      roughness: 0.64,
      metalness: 0.02,
    }),
  );

  const addMesh = (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    castShadow = true,
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(trackGeo(geo), mat);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  const addLimb = (
    parent: THREE.Object3D,
    rings: Array<[number, number, number, number?]>,
    radialSegments: number,
    mat: THREE.Material,
  ): THREE.Mesh => addMesh(parent, createLoftedGeometry(rings, radialSegments, true, true), mat);

  // =========================================================================
  // 1. PELVIS, BELT & WAIST (y = 0.93m -> sneaker soles sit at exact y = 0.000)
  // =========================================================================
  const BASE_PELVIS_Y = 0.93;
  const pelvis = new THREE.Group();
  pelvis.position.set(0, BASE_PELVIS_Y, 0);
  root.add(pelvis);

  addLimb(
    pelvis,
    [
      [-0.082, 0.162, 0.106, 0],
      [-0.020, 0.174, 0.114, 0],
      [0.042, 0.168, 0.111, 0],
      [0.092, 0.160, 0.106, 0],
    ],
    22,
    cargoMat,
  );

  // Tactical woven belt + loops + metallic brushed steel frame buckle
  const beltGeo = createLoftedGeometry(
    [
      [0.048, 0.169, 0.113, 0.001],
      [0.094, 0.166, 0.111, 0.001],
    ],
    24,
    true,
    true,
  );
  addMesh(pelvis, beltGeo, bagMat);

  for (const angle of [-0.55, 0.55, -1.65, 1.65, Math.PI]) {
    const loop = addMesh(pelvis, new THREE.BoxGeometry(0.015, 0.056, 0.014), cargoTrimMat, false);
    loop.position.set(Math.sin(angle) * 0.166, 0.071, Math.cos(angle) * 0.111);
    loop.rotation.y = angle;
  }

  const buckleGroup = new THREE.Group();
  buckleGroup.position.set(0, 0.071, 0.114);
  const buckleTop = addMesh(buckleGroup, new THREE.BoxGeometry(0.056, 0.008, 0.012), silverMat, false);
  buckleTop.position.y = 0.019;
  const buckleBot = addMesh(buckleGroup, new THREE.BoxGeometry(0.056, 0.008, 0.012), silverMat, false);
  buckleBot.position.y = -0.019;
  const buckleL = addMesh(buckleGroup, new THREE.BoxGeometry(0.008, 0.046, 0.012), silverMat, false);
  buckleL.position.x = -0.024;
  const buckleR = addMesh(buckleGroup, new THREE.BoxGeometry(0.008, 0.046, 0.012), silverMat, false);
  buckleR.position.x = 0.024;
  const bucklePin = addMesh(buckleGroup, new THREE.BoxGeometry(0.026, 0.006, 0.014), gunmetalMat, false);
  bucklePin.position.x = 0.008;
  pelvis.add(buckleGroup);

  // =========================================================================
  // 2. ATHLETIC TORSO, RIBBED TANK, GOLD LINK CHAIN, OPEN SHIRT & SLING BAG
  // =========================================================================
  const torso = new THREE.Group();
  torso.position.set(0, 0.08, 0);
  pelvis.add(torso);

  // Continuous warm tan upper chest, collarbone & trapezius core (nested cleanly inside tank/shirt)
  addLimb(
    torso,
    [
      [0.310, 0.154, 0.100, 0.002],
      [0.382, 0.150, 0.096, 0.001],
      [0.436, 0.124, 0.075, -0.004],
      [0.466, 0.078, 0.068, -0.001],
      [0.488, 0.062, 0.060, 0.001],
    ],
    26,
    skinMat,
  );

  // Charcoal ribbed tank top (#32353D) with U-scoop neckline & trim
  addMesh(torso, createScoopTankGeometry(), tankMat);

  const tankNeckCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.082, 0.432, 0.064),
    new THREE.Vector3(-0.056, 0.376, 0.098),
    new THREE.Vector3(0, 0.348, 0.106),
    new THREE.Vector3(0.056, 0.376, 0.098),
    new THREE.Vector3(0.082, 0.432, 0.064),
  ]);
  addMesh(torso, new THREE.TubeGeometry(tankNeckCurve, 24, 0.0055, 8, false), tankMat, false);

  // Gold link chain necklace (interlocking torus links along curve!)
  const chainCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(0, 0.464, -0.064),
      new THREE.Vector3(-0.064, 0.452, -0.018),
      new THREE.Vector3(-0.064, 0.420, 0.060),
      new THREE.Vector3(-0.039, 0.392, 0.098),
      new THREE.Vector3(0, 0.384, 0.107),
      new THREE.Vector3(0.039, 0.392, 0.098),
      new THREE.Vector3(0.064, 0.420, 0.060),
      new THREE.Vector3(0.064, 0.452, -0.018),
    ],
    true,
  );
  const linkCount = 46;
  const linkGeo = trackGeo(new THREE.TorusGeometry(0.0056, 0.0019, 6, 10));
  const chainLinks = new THREE.InstancedMesh(linkGeo, goldMat, linkCount);
  chainLinks.castShadow = true;
  const dummy = new THREE.Object3D();
  const cPt = new THREE.Vector3();
  const cNext = new THREE.Vector3();
  for (let i = 0; i < linkCount; i++) {
    const t = i / linkCount;
    chainCurve.getPointAt(t, cPt);
    chainCurve.getPointAt((t + 1 / linkCount) % 1, cNext);
    dummy.position.copy(cPt);
    dummy.lookAt(cNext);
    dummy.rotateZ(i % 2 === 0 ? 0.35 : Math.PI * 0.5 + 0.35);
    dummy.scale.set(1.0, 1.38, 1.0);
    dummy.updateMatrix();
    chainLinks.setMatrixAt(i, dummy.matrix);
  }
  chainLinks.instanceMatrix.needsUpdate = true;
  torso.add(chainLinks);

  // Open cream camp-collar overshirt with double-walled hem & drape folds
  addMesh(torso, createOpenShirtGeometry(), shirtMat);

  // Tailored front button plackets + mother-of-pearl buttons
  for (const side of [-1, 1] as const) {
    addMesh(torso, createPlacketStripGeometry(side), shirtCreamPlainMat, false);
  }
  const btnGeo = trackGeo(new THREE.CylinderGeometry(0.0052, 0.0052, 0.003, 10));
  btnGeo.rotateX(Math.PI * 0.5);
  for (let b = 0; b < 4; b++) {
    const rY = 0.02 + b * 0.088;
    // Right front placket (x < 0) holds 4 buttons cleanly exposed along open front
    const rx = THREE.MathUtils.lerp(0.188, 0.198, b / 3);
    const rz = THREE.MathUtils.lerp(0.130, 0.135, b / 3);
    const openHalf = THREE.MathUtils.lerp(0.41, 0.39, b / 3);
    const theta = Math.PI * 2 - openHalf;
    const btn = new THREE.Mesh(btnGeo, buttonMat);
    btn.position.set(Math.sin(theta) * (rx + 0.006), rY, Math.cos(theta) * (rz + 0.006) - 0.001);
    btn.rotation.y = theta;
    torso.add(btn);
  }

  // Contoured beveled left-chest pocket (+X) with coral/gold woven trim band
  const pocketGroup = new THREE.Group();
  pocketGroup.position.set(0.123, 0.285, 0.119);
  pocketGroup.rotation.y = 0.46;

  const pocketShape = new THREE.Shape();
  pocketShape.moveTo(-0.036, 0.042);
  pocketShape.lineTo(0.036, 0.042);
  pocketShape.lineTo(0.036, -0.026);
  pocketShape.lineTo(0, -0.042);
  pocketShape.lineTo(-0.036, -0.026);
  pocketShape.closePath();

  const chestPocketGeo = new THREE.ExtrudeGeometry(pocketShape, {
    depth: 0.008,
    bevelEnabled: true,
    bevelSize: 0.0022,
    bevelThickness: 0.0022,
    bevelSegments: 2,
  });
  chestPocketGeo.center();
  addMesh(pocketGroup, chestPocketGeo, shirtCreamPlainMat, false);

  const pocketCoral = addMesh(pocketGroup, new THREE.BoxGeometry(0.075, 0.013, 0.012), coralMat, false);
  pocketCoral.position.set(0, 0.028, 0.002);
  const pocketGold = addMesh(pocketGroup, new THREE.BoxGeometry(0.076, 0.005, 0.013), goldAccentMat, false);
  pocketGold.position.set(0, 0.028, 0.0025);
  const pocketBtn = new THREE.Mesh(btnGeo, buttonMat);
  pocketBtn.position.set(0, 0.012, 0.008);
  pocketGroup.add(pocketBtn);
  torso.add(pocketGroup);

  // Rolled camp-collar stand wrapping cleanly around neck into folded lapels
  const backCollarCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.084, 0.446, 0.064),
    new THREE.Vector3(-0.086, 0.460, -0.014),
    new THREE.Vector3(0, 0.470, -0.072),
    new THREE.Vector3(0.086, 0.460, -0.014),
    new THREE.Vector3(0.084, 0.446, 0.064),
  ]);
  addMesh(torso, new THREE.TubeGeometry(backCollarCurve, 26, 0.017, 10, false), shirtCreamPlainMat);

  for (const side of [-1, 1] as const) {
    const lapelShape = new THREE.Shape();
    lapelShape.moveTo(0, 0);
    lapelShape.lineTo(side * 0.068, 0.014);
    lapelShape.lineTo(side * 0.078, -0.084);
    lapelShape.lineTo(side * 0.008, -0.098);
    lapelShape.closePath();

    const lapelGeo = new THREE.ExtrudeGeometry(lapelShape, {
      depth: 0.011,
      bevelEnabled: true,
      bevelSize: 0.0032,
      bevelThickness: 0.0032,
      bevelSegments: 2,
    });
    const lapel = addMesh(torso, lapelGeo, shirtCreamPlainMat, false);
    lapel.position.set(side * 0.068, 0.442, 0.104);
    lapel.rotation.y = side * 0.46;
    lapel.rotation.x = 0.22;
    lapel.rotation.z = side * 0.10;
  }

  // Folded Wayfarers tucked cleanly on charcoal tank neckline when not worn
  const sunglassesShirt = new THREE.Group();
  sunglassesShirt.position.set(0.024, 0.338, 0.118);
  sunglassesShirt.rotation.z = -0.08;
  sunglassesShirt.rotation.x = 0.06;
  for (const ty of [-0.027, 0.027]) {
    const tFrame = addMesh(sunglassesShirt, new THREE.BoxGeometry(0.042, 0.046, 0.014), glassesFrameMat, false);
    tFrame.position.set(0, ty, 0);
    const tLens = addMesh(sunglassesShirt, new THREE.BoxGeometry(0.032, 0.036, 0.016), glassesLensMat, false);
    tLens.position.set(0, ty, 0.001);
    const tRivet = addMesh(sunglassesShirt, new THREE.BoxGeometry(0.004, 0.006, 0.017), silverMat, false);
    tRivet.position.set(0.015, ty + Math.sign(ty) * 0.016, 0.001);
  }
  const tBridge = addMesh(sunglassesShirt, new THREE.BoxGeometry(0.014, 0.016, 0.014), glassesFrameMat, false);
  tBridge.position.set(0.006, 0, 0);
  const tHookArm = addMesh(sunglassesShirt, new THREE.BoxGeometry(0.009, 0.058, 0.012), glassesFrameMat, false);
  tHookArm.position.set(-0.016, 0.036, -0.007);
  sunglassesShirt.visible = false;
  torso.add(sunglassesShirt);

  // Offset crossbody sling strap clearly outside outer shirt/lapel/shoulder surfaces (+12..16mm clearance)
  const slingStrapCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-0.130, 0.468, -0.004), // clean over right shoulder crest seam
      new THREE.Vector3(-0.098, 0.386, 0.144), // upper right chest clearing lapel
      new THREE.Vector3(-0.016, 0.296, 0.154), // mid chest clear of shirt/tank
      new THREE.Vector3(0.062, 0.206, 0.152), // entering pouch cleanly
      new THREE.Vector3(0.162, 0.140, 0.112), // exiting pouch around left rib
      new THREE.Vector3(0.205, 0.128, -0.004), // clear wrap around left side
      new THREE.Vector3(0.154, 0.148, -0.104), // lower left back
      new THREE.Vector3(0.022, 0.252, -0.150), // center back diagonal
      new THREE.Vector3(-0.095, 0.382, -0.132), // upper right shoulder blade
      new THREE.Vector3(-0.130, 0.458, -0.068), // approaching right shoulder crest
    ],
    true,
  );
  addMesh(torso, createClosedStrapRibbonGeometry(slingStrapCurve, 0.032, 0.009, 76), bagMat);

  // Front strap metallic quick-release buckle + rear adjuster buckle
  const frontStrapBuckle = new THREE.Group();
  frontStrapBuckle.position.set(-0.048, 0.332, 0.152);
  frontStrapBuckle.rotation.set(-0.12, -0.26, -0.78);
  addMesh(frontStrapBuckle, new THREE.BoxGeometry(0.038, 0.026, 0.012), gunmetalMat, false);
  const fBucklePin = addMesh(frontStrapBuckle, new THREE.BoxGeometry(0.040, 0.006, 0.014), silverMat, false);
  fBucklePin.position.y = 0.002;
  torso.add(frontStrapBuckle);

  const backBuckle = addMesh(torso, new THREE.BoxGeometry(0.040, 0.044, 0.014), gunmetalMat, false);
  backBuckle.position.set(-0.036, 0.312, -0.144);
  backBuckle.rotation.z = -0.76;
  backBuckle.rotation.x = 0.14;

  // Contoured matte tactical crossbody sling pouch flush across front-left chest
  const pouchGroup = new THREE.Group();
  pouchGroup.position.set(0.104, 0.172, 0.150);
  pouchGroup.rotation.set(0.05, 0.46, -0.62);

  const pouchShape = new THREE.Shape();
  pouchShape.moveTo(-0.088, 0.030);
  pouchShape.quadraticCurveTo(0, 0.044, 0.088, 0.030);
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
    bevelSegments: 3,
  });
  pouchBodyGeo.center();
  addMesh(pouchGroup, pouchBodyGeo, bagMat);

  // Angled front zippered pocket panel
  const pocketFaceShape = new THREE.Shape();
  pocketFaceShape.moveTo(-0.068, 0.018);
  pocketFaceShape.lineTo(0.068, 0.014);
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
  const pouchFront = addMesh(pouchGroup, pocketFaceGeo, bagPanelMat, false);
  pouchFront.position.set(0, -0.006, 0.018);

  // Gunmetal zipper seams + metallic teeth dots + pull-tabs
  const mainZip = addMesh(pouchGroup, new THREE.BoxGeometry(0.158, 0.0065, 0.006), gunmetalMat, false);
  mainZip.position.set(0, 0.031, 0.014);
  const frontZip = addMesh(pouchGroup, new THREE.BoxGeometry(0.126, 0.0055, 0.006), gunmetalMat, false);
  frontZip.position.set(0, 0.011, 0.025);
  frontZip.rotation.z = -0.03;

  const pullTab1 = addMesh(pouchGroup, new THREE.BoxGeometry(0.010, 0.022, 0.005), silverMat, false);
  pullTab1.position.set(-0.064, 0.023, 0.019);
  pullTab1.rotation.z = 0.25;
  const pullTab2 = addMesh(pouchGroup, new THREE.BoxGeometry(0.0085, 0.018, 0.005), silverMat, false);
  pullTab2.position.set(-0.050, 0.003, 0.029);
  pullTab2.rotation.z = 0.18;

  // Leather logo tab at outer lower corner
  const patch = addMesh(pouchGroup, new THREE.BoxGeometry(0.024, 0.014, 0.004), braceletDarkMat, false);
  patch.position.set(0.044, -0.016, 0.026);
  torso.add(pouchGroup);

  // =========================================================================
  // 3. NECK, SCULPTED HEAD, MULTI-LOCK SWEPT-BACK HAIR & WAYFARER SUNGLASSES
  // =========================================================================
  const head = new THREE.Group();
  head.position.set(0, 0.456, 0.005);
  torso.add(head);

  // Athletic tapered neck blending smoothly into trapezius & collar
  addLimb(
    head,
    [
      [-0.018, 0.072, 0.068, -0.004],
      [0.034, 0.059, 0.058, -0.001],
      [0.092, 0.056, 0.057, 0.002],
    ],
    20,
    skinMat,
  );

  // Sculpted athletic head with detailed painted face texture (tucked ~1cm for natural neck proportion)
  const skull = addMesh(head, createSculptedHeadGeometry(), faceMat);
  skull.position.set(0, 0.184, 0.009);

  // Sculpted nose bridge, rounded tip & nostril wings
  const noseGroup = new THREE.Group();
  noseGroup.position.set(0, 0.167, 0.113);
  const noseBridge = addMesh(noseGroup, new THREE.CapsuleGeometry(0.0092, 0.029, 7, 12), skinMat, false);
  noseBridge.position.set(0, 0.008, 0.0025);
  noseBridge.rotation.x = -0.24;
  noseBridge.scale.set(0.88, 1.0, 1.18);
  const noseTip = addMesh(noseGroup, new THREE.SphereGeometry(0.0118, 12, 10), skinMat, false);
  noseTip.position.set(0, -0.010, 0.0095);
  noseTip.scale.set(1.06, 0.78, 0.96);
  for (const side of [-1, 1] as const) {
    const nostrilWing = addMesh(noseGroup, new THREE.SphereGeometry(0.0072, 10, 8), skinMat, false);
    nostrilWing.position.set(side * 0.010, -0.013, 0.002);
    nostrilWing.scale.set(0.9, 0.72, 0.9);
  }
  head.add(noseGroup);

  // Sculpted ears (outer helix rim + inner concha + earlobe)
  for (const side of [-1, 1] as const) {
    const earGroup = new THREE.Group();
    earGroup.position.set(side * 0.097, 0.176, -0.003);
    earGroup.rotation.y = side * -0.24;
    earGroup.rotation.z = side * -0.08;

    const earBase = new THREE.SphereGeometry(0.022, 14, 12);
    earBase.scale(0.38, 1.14, 0.70);
    addMesh(earGroup, earBase, skinMat, false);

    const helix = new THREE.TorusGeometry(0.0155, 0.0044, 6, 14, Math.PI * 1.45);
    helix.rotateY(Math.PI * 0.5);
    helix.rotateZ(Math.PI * 0.25);
    const helixMesh = addMesh(earGroup, helix, skinMat, false);
    helixMesh.position.set(side * 0.003, 0.002, -0.001);
    helixMesh.scale.set(0.65, 1.18, 0.88);
    head.add(earGroup);
  }

  // Layered textured swept-back dark-espresso hair with side fade (ZERO helmet dome!)
  const hairGroup = new THREE.Group();
  hairGroup.position.set(0, 0.184, 0.009);
  head.add(hairGroup);

  addMesh(hairGroup, createSymmetricalFadeHairShell(), hairMat);

  // Multi-lock tapered swept-back curved hair strands
  const hairLockSpecs: Array<{
    pts: Array<[number, number, number]>;
    w: number;
    h: number;
    tw?: number;
    th?: number;
  }> = [
    // Front swept-back quiff / crest locks
    { pts: [[-0.036, 0.086, 0.068], [-0.032, 0.118, 0.044], [-0.024, 0.128, -0.006], [-0.018, 0.112, -0.064]], w: 0.034, h: 0.024, tw: 0.30 },
    { pts: [[-0.014, 0.092, 0.072], [-0.012, 0.128, 0.048], [-0.004, 0.138, -0.008], [-0.002, 0.118, -0.070]], w: 0.038, h: 0.028, tw: 0.28 },
    { pts: [[0.012, 0.092, 0.070], [0.010, 0.130, 0.044], [0.016, 0.136, -0.012], [0.018, 0.114, -0.072]], w: 0.036, h: 0.026, tw: 0.26 },
    { pts: [[0.036, 0.088, 0.064], [0.036, 0.118, 0.038], [0.034, 0.126, -0.018], [0.032, 0.106, -0.072]], w: 0.032, h: 0.022, tw: 0.26 },

    // Side-part volume locks & diagonal sweep
    { pts: [[-0.056, 0.076, 0.048], [-0.058, 0.102, 0.022], [-0.054, 0.108, -0.024], [-0.044, 0.088, -0.072]], w: 0.028, h: 0.020, tw: 0.22 },
    { pts: [[0.056, 0.076, 0.044], [0.058, 0.100, 0.018], [0.054, 0.106, -0.026], [0.046, 0.084, -0.072]], w: 0.028, h: 0.020, tw: 0.22 },
    { pts: [[-0.070, 0.064, 0.024], [-0.074, 0.082, -0.006], [-0.068, 0.078, -0.050], [-0.056, 0.056, -0.082]], w: 0.022, h: 0.014, tw: 0.18 },
    { pts: [[0.070, 0.064, 0.022], [0.074, 0.080, -0.008], [0.068, 0.076, -0.052], [0.056, 0.054, -0.082]], w: 0.022, h: 0.014, tw: 0.18 },

    // Secondary texture accent strands breaking up top silhouette
    { pts: [[-0.026, 0.098, 0.056], [-0.022, 0.132, 0.024], [-0.014, 0.132, -0.028], [-0.008, 0.104, -0.076]], w: 0.022, h: 0.016, tw: 0.14 },
    { pts: [[0.002, 0.104, 0.058], [0.000, 0.140, 0.026], [0.006, 0.138, -0.030], [0.008, 0.108, -0.080]], w: 0.024, h: 0.017, tw: 0.14 },
    { pts: [[0.026, 0.096, 0.052], [0.024, 0.130, 0.020], [0.028, 0.128, -0.032], [0.026, 0.098, -0.080]], w: 0.020, h: 0.015, tw: 0.14 },

    // Feathered forehead fringe wisps
    { pts: [[-0.046, 0.084, 0.068], [-0.036, 0.094, 0.078], [-0.020, 0.098, 0.074]], w: 0.018, h: 0.012, tw: 0.12 },
    { pts: [[-0.018, 0.086, 0.076], [-0.006, 0.098, 0.083], [0.010, 0.102, 0.076]], w: 0.019, h: 0.012, tw: 0.12 },
    { pts: [[0.018, 0.086, 0.074], [0.032, 0.094, 0.076], [0.046, 0.088, 0.064]], w: 0.017, h: 0.011, tw: 0.12 },

    // Rear crown taper blending seamlessly into occipital fade
    { pts: [[-0.032, 0.104, -0.034], [-0.028, 0.086, -0.082], [-0.020, 0.052, -0.104]], w: 0.026, h: 0.016, tw: 0.16 },
    { pts: [[0.0, 0.110, -0.034], [0.0, 0.090, -0.086], [0.0, 0.054, -0.106]], w: 0.030, h: 0.017, tw: 0.16 },
    { pts: [[0.032, 0.104, -0.034], [0.028, 0.086, -0.082], [0.020, 0.052, -0.104]], w: 0.026, h: 0.016, tw: 0.16 },
  ];

  for (const spec of hairLockSpecs) {
    const curve = new THREE.CatmullRomCurve3(spec.pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
    const lockGeo = createTaperedHairLockGeometry(curve, spec.w, spec.h, spec.tw ?? 0.2, 0.22, 10, 8);
    addMesh(hairGroup, lockGeo, hairMat);
  }

  // Wayfarer Sunglasses on face (contoured extruded lenses recessed inside acetate frame)
  const sunglassesFace = new THREE.Group();
  sunglassesFace.position.set(0, 0.190, 0.114);

  const bridgeBar = addMesh(sunglassesFace, new THREE.BoxGeometry(0.028, 0.009, 0.010), glassesFrameMat, false);
  bridgeBar.position.set(0, 0.010, 0.002);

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
      depth: 0.0085,
      bevelEnabled: true,
      bevelSize: 0.002,
      bevelThickness: 0.002,
      bevelSegments: 2,
    });
    frameGeo.center();
    addMesh(eyeGroup, frameGeo, glassesFrameMat, false);

    const lensShape = new THREE.Shape();
    lensShape.moveTo(-0.027, 0.016);
    lensShape.lineTo(0.027, 0.016);
    lensShape.lineTo(0.0235, -0.014);
    lensShape.quadraticCurveTo(0, -0.019, -0.0235, -0.014);
    lensShape.closePath();
    const lensGeo = new THREE.ExtrudeGeometry(lensShape, {
      depth: 0.0095,
      bevelEnabled: false,
    });
    lensGeo.center();
    const lensMesh = addMesh(eyeGroup, lensGeo, glassesLensMat, false);
    lensMesh.position.z = 0.0014;

    const rivet = addMesh(eyeGroup, new THREE.BoxGeometry(0.007, 0.0032, 0.0125), silverMat, false);
    rivet.position.set(side * 0.025, 0.014, 0.001);

    sunglassesFace.add(eyeGroup);

    const temple = addMesh(sunglassesFace, new THREE.BoxGeometry(0.0068, 0.0095, 0.118), glassesFrameMat, false);
    temple.position.set(side * 0.081, 0.010, -0.058);
    temple.rotation.y = side * 0.09;

    const earTip = addMesh(sunglassesFace, new THREE.BoxGeometry(0.0068, 0.022, 0.014), glassesFrameMat, false);
    earTip.position.set(side * 0.087, -0.002, -0.115);
    earTip.rotation.x = 0.45;
  }
  head.add(sunglassesFace);

  // =========================================================================
  // 4. ATHLETIC ARMS, ROLLED CUFFS, SCULPTED 5-FINGER HANDS, WATCH & BRACELET
  // =========================================================================
  const buildArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.188, 0.394, -0.004);
    torso.add(shoulder);

    // Smooth deltoid cap blending seamlessly from sloped shoulder yoke
    const capGeo = new THREE.SphereGeometry(0.062, 18, 14);
    capGeo.scale(0.84, 0.88, 0.96);
    const shoulderCap = addMesh(shoulder, capGeo, shirtCreamPlainMat);
    shoulderCap.position.set(side * 0.002, -0.014, 0);

    // Short sleeve tapering down to rolled cuff fold
    const sleeve = addLimb(
      shoulder,
      [
        [-0.162, 0.061, 0.063, 0],
        [-0.098, 0.059, 0.061, 0],
        [-0.032, 0.060, 0.062, 0],
        [0.004, 0.055, 0.058, 0],
      ],
      20,
      shirtMat,
    );
    sleeve.position.set(side * 0.008, 0, 0);
    sleeve.rotation.z = side * 0.04;

    // Rolled short-sleeve cuff ring
    const cuffGeo = new THREE.TorusGeometry(0.059, 0.0095, 10, 22);
    cuffGeo.rotateX(Math.PI * 0.5);
    const cuff = addMesh(shoulder, cuffGeo, shirtCreamPlainMat);
    cuff.position.set(side * 0.014, -0.162, 0);
    cuff.rotation.z = side * 0.04;
    cuff.scale.set(1.03, 1.0, 1.06);

    // Rounded bicep & athletic upper arm
    const upperArm = addLimb(
      shoulder,
      [
        [-0.290, 0.043, 0.043, 0],
        [-0.220, 0.052, 0.053, 0.004],
        [-0.140, 0.053, 0.053, 0.002],
        [-0.060, 0.051, 0.052, 0],
      ],
      18,
      skinMat,
    );
    upperArm.position.set(side * 0.010, 0, 0);

    const elbowCap = addMesh(shoulder, new THREE.SphereGeometry(0.043, 12, 10), skinMat, false);
    elbowCap.position.set(side * 0.010, -0.288, 0);

    const elbow = new THREE.Group();
    elbow.position.set(side * 0.010, -0.288, 0);
    shoulder.add(elbow);

    // Tapered athletic forearm
    addLimb(
      elbow,
      [
        [-0.242, 0.032, 0.028, 0.002],
        [-0.160, 0.039, 0.037, 0.002],
        [-0.065, 0.048, 0.046, 0.003],
        [0.004, 0.044, 0.043, 0],
      ],
      18,
      skinMat,
    );

    // Sculpted athletic hand (palm + 4 individually curved fingers + opposable thumb)
    const handGroup = new THREE.Group();
    handGroup.position.set(0, -0.246, 0.005);
    handGroup.rotation.z = side * -0.06;
    handGroup.rotation.x = 0.08;
    elbow.add(handGroup);

    const palmGeo = createLoftedGeometry(
      [
        [-0.062, 0.016, 0.035, 0.002],
        [-0.032, 0.019, 0.036, 0.002],
        [0.004, 0.025, 0.028, 0.000],
      ],
      16,
      true,
      true,
    );
    addMesh(handGroup, palmGeo, skinMat);

    // Four distinct relaxed curved fingers (index -> pinky across Z)
    const fingerSpecs: Array<{ z: number; len1: number; len2: number; r: number; curl: number }> = [
      { z: 0.024, len1: 0.028, len2: 0.022, r: 0.0076, curl: 0.24 }, // index
      { z: 0.008, len1: 0.032, len2: 0.024, r: 0.0078, curl: 0.30 }, // middle
      { z: -0.009, len1: 0.029, len2: 0.022, r: 0.0073, curl: 0.34 }, // ring
      { z: -0.024, len1: 0.022, len2: 0.017, r: 0.0064, curl: 0.38 }, // pinky
    ];
    for (const f of fingerSpecs) {
      const fPivot = new THREE.Group();
      fPivot.position.set(side * -0.002, -0.058, f.z);
      fPivot.rotation.z = side * -f.curl;
      handGroup.add(fPivot);

      const seg1 = addMesh(fPivot, new THREE.CapsuleGeometry(f.r, f.len1, 5, 8), skinMat, false);
      seg1.position.y = -f.len1 * 0.5;

      const fDist = new THREE.Group();
      fDist.position.y = -f.len1;
      fDist.rotation.z = side * -(f.curl + 0.28);
      fPivot.add(fDist);

      const seg2 = addMesh(fDist, new THREE.CapsuleGeometry(f.r * 0.84, f.len2, 5, 8), skinMat, false);
      seg2.position.y = -f.len2 * 0.5;
    }

    // Two-segment curved opposable thumb
    const thumbPivot = new THREE.Group();
    thumbPivot.position.set(side * -0.008, -0.026, 0.028);
    thumbPivot.rotation.set(0.46, 0, side * -0.28);
    handGroup.add(thumbPivot);
    const th1 = addMesh(thumbPivot, new THREE.CapsuleGeometry(0.0088, 0.024, 5, 8), skinMat, false);
    th1.position.y = -0.014;
    const th2 = addMesh(thumbPivot, new THREE.CapsuleGeometry(0.0076, 0.020, 5, 8), skinMat, false);
    th2.position.set(side * -0.006, -0.036, 0.006);
    th2.rotation.set(0.32, 0, side * -0.26);

    // Wrist accessories
    if (side === 1) {
      // Character's LEFT wrist (+X): brushed stainless-steel wristwatch with dark dial
      const watchGroup = new THREE.Group();
      watchGroup.position.set(0, -0.218, 0.002);

      const band = addMesh(watchGroup, new THREE.CylinderGeometry(0.037, 0.036, 0.022, 18), silverMat, false);
      band.scale.set(1.04, 1.0, 0.94);

      const caseBody = addMesh(watchGroup, new THREE.CylinderGeometry(0.0235, 0.022, 0.012, 20), silverMat, false);
      caseBody.rotation.z = Math.PI * 0.5;
      caseBody.position.set(0.035, 0, 0.005);

      const bezelRing = addMesh(watchGroup, new THREE.TorusGeometry(0.0205, 0.0028, 8, 20), silverMat, false);
      bezelRing.rotation.y = Math.PI * 0.5;
      bezelRing.position.set(0.041, 0, 0.005);

      const dial = addMesh(watchGroup, new THREE.CylinderGeometry(0.019, 0.019, 0.013, 20), watchDialMat, false);
      dial.rotation.z = Math.PI * 0.5;
      dial.position.set(0.0362, 0, 0.005);

      const handMin = addMesh(watchGroup, new THREE.BoxGeometry(0.002, 0.013, 0.0024), silverMat, false);
      handMin.position.set(0.0435, 0.003, 0.006);
      const handHr = addMesh(watchGroup, new THREE.BoxGeometry(0.002, 0.0024, 0.0095), silverMat, false);
      handHr.position.set(0.0435, 0, 0.009);
      const crown = addMesh(watchGroup, new THREE.CylinderGeometry(0.0042, 0.0042, 0.006, 8), silverMat, false);
      crown.position.set(0.036, -0.025, 0.005);

      elbow.add(watchGroup);
    } else {
      // Character's RIGHT wrist (-X): dual-strand braided woven brown bracelet
      const braceGroup = new THREE.Group();
      braceGroup.position.set(0, -0.216, 0.002);

      const strandA = addMesh(braceGroup, new THREE.TorusGeometry(0.035, 0.0045, 8, 22), braceletDarkMat, false);
      strandA.rotation.x = Math.PI * 0.5 + 0.08;
      strandA.position.y = 0.003;

      const strandB = addMesh(braceGroup, new THREE.TorusGeometry(0.035, 0.0045, 8, 22), braceletLightMat, false);
      strandB.rotation.x = Math.PI * 0.5 - 0.08;
      strandB.position.y = -0.003;

      const weaveCount = 14;
      const knotGeo = trackGeo(new THREE.SphereGeometry(0.0056, 7, 6));
      for (let b = 0; b < weaveCount; b++) {
        const a = (b / weaveCount) * Math.PI * 2;
        const knot = new THREE.Mesh(knotGeo, b % 2 === 0 ? braceletLightMat : braceletDarkMat);
        knot.position.set(Math.cos(a) * 0.036, Math.sin(b * 2.2) * 0.0045, Math.sin(a) * 0.033);
        braceGroup.add(knot);
      }

      const clasp = addMesh(braceGroup, new THREE.BoxGeometry(0.009, 0.011, 0.007), goldAccentMat, false);
      clasp.position.set(-0.037, 0, 0.002);

      elbow.add(braceGroup);
    }

    return { shoulder, elbow };
  };

  const rightArm = buildArm(-1);
  const leftArm = buildArm(1);

  // =========================================================================
  // 5. OLIVE CARGO PANTS (CONTOURED + BELLOWED POCKETS) & LOW-TOP SNEAKERS
  // =========================================================================
  const buildLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.098, -0.02, 0);
    pelvis.add(hip);

    // Contoured athletic thigh
    addLimb(
      hip,
      [
        [-0.435, 0.068, 0.072, 0.003],
        [-0.290, 0.083, 0.087, 0.004],
        [-0.130, 0.091, 0.094, 0.002],
        [0.035, 0.086, 0.088, 0],
      ],
      22,
      cargoMat,
    );

    // 3D beveled bellowed outer-thigh cargo pocket + angled flap + snap dots
    const pocketGroup = new THREE.Group();
    pocketGroup.position.set(side * 0.087, -0.255, 0.006);
    pocketGroup.rotation.z = side * 0.05;

    const pocketBaseShape = new THREE.Shape();
    pocketBaseShape.moveTo(-0.056, 0.070);
    pocketBaseShape.lineTo(0.056, 0.070);
    pocketBaseShape.lineTo(0.056, -0.064);
    pocketBaseShape.quadraticCurveTo(0.056, -0.074, 0.044, -0.074);
    pocketBaseShape.lineTo(-0.044, -0.074);
    pocketBaseShape.quadraticCurveTo(-0.056, -0.074, -0.056, -0.064);
    pocketBaseShape.closePath();

    const pocketBodyGeo = new THREE.ExtrudeGeometry(pocketBaseShape, {
      depth: 0.022,
      bevelEnabled: true,
      bevelSize: 0.005,
      bevelThickness: 0.004,
      bevelSegments: 2,
    });
    pocketBodyGeo.center();
    pocketBodyGeo.rotateY(Math.PI * 0.5);
    addMesh(pocketGroup, pocketBodyGeo, cargoMat);

    // Center box-pleat channel
    const pleat = addMesh(pocketGroup, new THREE.BoxGeometry(0.028, 0.112, 0.012), cargoTrimMat, false);
    pleat.position.set(side * 0.004, -0.012, 0);

    // Contoured pocket flap
    const flapGeo = new THREE.BoxGeometry(0.035, 0.036, 0.124);
    const flap = addMesh(pocketGroup, flapGeo, cargoTrimMat);
    flap.position.set(side * 0.004, 0.058, 0);
    flap.rotation.z = side * -0.06;

    for (const sz of [-0.034, 0.034]) {
      const snap = addMesh(pocketGroup, new THREE.CylinderGeometry(0.004, 0.004, 0.006, 8), gunmetalMat, false);
      snap.rotation.z = Math.PI * 0.5;
      snap.position.set(side * 0.022, 0.050, sz);
    }
    hip.add(pocketGroup);

    const backWelt = addMesh(hip, new THREE.BoxGeometry(0.084, 0.014, 0.012), cargoTrimMat, false);
    backWelt.position.set(side * 0.006, -0.055, -0.088);

    // Knee pivot at world y = 0.93 - 0.02 - 0.43 = 0.48m
    const knee = new THREE.Group();
    knee.position.set(0, -0.43, 0);
    hip.add(knee);

    addMesh(knee, new THREE.SphereGeometry(0.067, 14, 12), cargoMat, false);

    // Tapered calf -> tailored ankle cuff
    addLimb(
      knee,
      [
        [-0.388, 0.050, 0.054, -0.002],
        [-0.355, 0.055, 0.059, -0.003],
        [-0.195, 0.066, 0.071, -0.005],
        [-0.060, 0.069, 0.073, 0.002],
        [0.010, 0.067, 0.070, 0.002],
      ],
      22,
      cargoMat,
    );

    const cuffHem = addMesh(knee, new THREE.TorusGeometry(0.051, 0.006, 8, 20), cargoTrimMat, false);
    cuffHem.rotation.x = Math.PI * 0.5;
    cuffHem.position.set(0, -0.388, -0.002);
    cuffHem.scale.set(1.0, 1.08, 1.0);

    const ankleCollar = addMesh(knee, new THREE.CylinderGeometry(0.042, 0.044, 0.036, 16), midsoleMat, false);
    ankleCollar.position.set(0, -0.398, -0.002);

    // Sculpted Low-Top Cream Sneaker (#efe9dc) resting EXACTLY at local y = 0.000
    const shoeGroup = new THREE.Group();
    shoeGroup.position.set(0, -0.48, 0.032);
    knee.add(shoeGroup);

    // 1. Dark charcoal cupsole rim / rubber outsole (y = 0.000 to 0.014)
    const outsoleShape = createSneakerPlanShape(0.058, -0.126, 0.148);
    const outsoleGeo = new THREE.ExtrudeGeometry(outsoleShape, {
      depth: 0.011,
      bevelEnabled: true,
      bevelSize: 0.002,
      bevelThickness: 0.0015,
      bevelSegments: 2,
    });
    outsoleGeo.rotateX(Math.PI * 0.5);
    outsoleGeo.computeBoundingBox();
    if (outsoleGeo.boundingBox) {
      outsoleGeo.translate(0, -outsoleGeo.boundingBox.min.y, 0);
    }
    addMesh(shoeGroup, outsoleGeo, cupsoleRimMat);

    // 2. Sculpted cream rubber midsole (y = 0.012 to 0.036)
    const midsoleShape = createSneakerPlanShape(0.055, -0.123, 0.144);
    const midsoleGeo = new THREE.ExtrudeGeometry(midsoleShape, {
      depth: 0.020,
      bevelEnabled: true,
      bevelSize: 0.0025,
      bevelThickness: 0.002,
      bevelSegments: 2,
    });
    midsoleGeo.rotateX(Math.PI * 0.5);
    midsoleGeo.computeBoundingBox();
    if (midsoleGeo.boundingBox) {
      midsoleGeo.translate(0, 0.012 - midsoleGeo.boundingBox.min.y, 0);
    }
    addMesh(shoeGroup, midsoleGeo, midsoleMat);

    // 3. Contoured cream leather upper body
    const upperShape = createSneakerPlanShape(0.051, -0.118, 0.104);
    const upperGeo = new THREE.ExtrudeGeometry(upperShape, {
      depth: 0.048,
      bevelEnabled: true,
      bevelSize: 0.004,
      bevelThickness: 0.005,
      bevelSegments: 3,
    });
    upperGeo.rotateX(Math.PI * 0.5);
    upperGeo.computeBoundingBox();
    if (upperGeo.boundingBox) {
      upperGeo.translate(0, 0.030 - upperGeo.boundingBox.min.y, 0);
    }
    addMesh(shoeGroup, upperGeo, sneakerMat);

    // Smooth domed rounded toe box
    const toeBoxGeo = new THREE.SphereGeometry(0.053, 18, 14);
    toeBoxGeo.scale(0.98, 0.62, 1.24);
    const toeBox = addMesh(shoeGroup, toeBoxGeo, sneakerMat);
    toeBox.position.set(0, 0.052, 0.090);

    // Padded collar
    const collarGeo = new THREE.CylinderGeometry(0.050, 0.053, 0.034, 18);
    collarGeo.scale(1.0, 1.0, 1.18);
    const collar = addMesh(shoeGroup, collarGeo, sneakerMat, false);
    collar.position.set(0, 0.088, -0.046);

    const collarPad = addMesh(shoeGroup, new THREE.TorusGeometry(0.044, 0.009, 8, 18), cupsoleRimMat, false);
    collarPad.rotation.x = Math.PI * 0.5;
    collarPad.position.set(0, 0.098, -0.046);
    collarPad.scale.set(1.0, 1.18, 1.0);

    // Padded tongue + coral woven tongue tag
    const tongue = addMesh(shoeGroup, new THREE.BoxGeometry(0.060, 0.046, 0.017), sneakerMat, false);
    tongue.position.set(0, 0.092, 0.022);
    tongue.rotation.x = -0.46;
    const tongueTag = addMesh(shoeGroup, new THREE.BoxGeometry(0.028, 0.012, 0.004), coralMat, false);
    tongueTag.position.set(0, 0.105, 0.021);
    tongueTag.rotation.x = -0.46;

    // Crisscrossed flat cream laces + silver top eyelets
    for (let l = 0; l < 5; l++) {
      const lace = addMesh(shoeGroup, new THREE.BoxGeometry(0.054, 0.0055, 0.0085), midsoleMat, false);
      lace.position.set(0, 0.088 - l * 0.0075, 0.028 + l * 0.0155);
      lace.rotation.x = 0.36;
      lace.rotation.z = l % 2 === 0 ? 0.08 : -0.08;
    }

    // Swept coral side stripes (#E98B74) + fine gold accent pin-stripe (#D8A855)
    for (const flank of [-1, 1] as const) {
      addMesh(shoeGroup, createSneakerStripeGeometry(flank, 0), coralMat, false);
      addMesh(shoeGroup, createSneakerStripeGeometry(flank, -0.012), goldAccentMat, false);
    }

    // Dark charcoal heel tab & Achilles counter (#2c2f36) with thin coral accent bar
    const heelCounter = addMesh(shoeGroup, new THREE.BoxGeometry(0.094, 0.036, 0.032), cupsoleRimMat, false);
    heelCounter.position.set(0, 0.056, -0.106);

    const heelTab = addMesh(shoeGroup, new THREE.BoxGeometry(0.044, 0.020, 0.014), cupsoleRimMat, false);
    heelTab.position.set(0, 0.088, -0.115);

    const heelStripe = addMesh(shoeGroup, new THREE.BoxGeometry(0.046, 0.006, 0.015), coralMat, false);
    heelStripe.position.set(0, 0.076, -0.116);

    return { hip, knee };
  };

  const rightLeg = buildLeg(-1);
  const leftLeg = buildLeg(1);

  // =========================================================================
  // 6. NATURAL PROCEDURAL ANIMATION STATE (100% Zero Per-Frame Allocations)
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

      const targetLean = THREE.MathUtils.clamp(
        (extras?.turnRate ?? 0) * (sprint ? 0.045 : 0.028),
        -0.16,
        0.16,
      );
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
        pelvis.position.y = THREE.MathUtils.lerp(
          pelvis.position.y,
          BASE_PELVIS_Y + (rising ? 0.04 : -0.02),
          lerpRate,
        );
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
        pelvis.position.y =
          BASE_PELVIS_Y + strideLift - (sprint ? 0.022 : 0.008) * smoothSpeedBlend + landSpring;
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
        leftArm.shoulder.rotation.z = THREE.MathUtils.lerp(
          leftArm.shoulder.rotation.z,
          sprint ? 0.14 : 0.10,
          lerpRate,
        );
        rightArm.shoulder.rotation.z = THREE.MathUtils.lerp(
          rightArm.shoulder.rotation.z,
          sprint ? -0.14 : -0.10,
          lerpRate,
        );

        const baseElbow = sprint ? -0.68 : -0.24;
        leftArm.elbow.rotation.x = baseElbow - Math.max(0, -s) * (sprint ? 0.62 : 0.32);
        rightArm.elbow.rotation.x = baseElbow - Math.max(0, s) * (sprint ? 0.62 : 0.32);
      } else {
        const breath = Math.sin(idleTime * 1.85);
        const weightShift = Math.sin(idleTime * 0.62);
        const headScan = Math.sin(idleTime * 0.43);

        pelvis.position.y = BASE_PELVIS_Y + breath * 0.006 + landSpring;
        pelvis.position.x = THREE.MathUtils.lerp(
          pelvis.position.x,
          weightShift * 0.012,
          Math.min(1, safeDt * 5),
        );
        pelvis.rotation.z = THREE.MathUtils.lerp(
          pelvis.rotation.z,
          weightShift * 0.022,
          Math.min(1, safeDt * 5),
        );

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

        leftArm.shoulder.rotation.x = THREE.MathUtils.lerp(
          leftArm.shoulder.rotation.x,
          0.03 + breath * 0.012,
          lerpRate,
        );
        rightArm.shoulder.rotation.x = THREE.MathUtils.lerp(
          rightArm.shoulder.rotation.x,
          -0.02 - breath * 0.012,
          lerpRate,
        );
        leftArm.shoulder.rotation.z = THREE.MathUtils.lerp(
          leftArm.shoulder.rotation.z,
          0.068 + breath * 0.007,
          lerpRate,
        );
        rightArm.shoulder.rotation.z = THREE.MathUtils.lerp(
          rightArm.shoulder.rotation.z,
          -0.068 - breath * 0.007,
          lerpRate,
        );
        leftArm.elbow.rotation.x = THREE.MathUtils.lerp(leftArm.elbow.rotation.x, -0.16, lerpRate);
        rightArm.elbow.rotation.x = THREE.MathUtils.lerp(rightArm.elbow.rotation.x, -0.14, lerpRate);
      }
    },
    dispose: () => {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      releaseCachedTextures();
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
        model.position.y =
          -box.min.y +
          (speed > 0.3 ? Math.abs(Math.sin(fallbackTime)) * 0.04 : Math.sin(fallbackTime) * 0.006);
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
