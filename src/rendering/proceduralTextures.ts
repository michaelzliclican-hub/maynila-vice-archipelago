import * as THREE from 'three';

/**
 * Ultra-Max 100% Procedural GTA 5 Metro Manila Photorealism Texture & PBR Engine.
 * Zero external downloads/APIs; deterministic PRNG; Node-safe guards for Vitest.
 */

export interface PbrMapSet {
  albedo: THREE.CanvasTexture | null;
  normal: THREE.CanvasTexture | null;
  roughness: THREE.CanvasTexture | null;
  ao: THREE.CanvasTexture | null;
}

export interface GeneratedSurfaceMaps {
  normal: THREE.CanvasTexture | null;
  roughness: THREE.CanvasTexture | null;
  ao: THREE.CanvasTexture | null;
}

export interface HeightMapPbrOptions {
  /** Base roughness range [min, max] mapped from height/cavities (default [0.35, 0.92]) */
  roughnessMin?: number;
  roughnessMax?: number;
  /** Optional explicit per-pixel roughness field in [0, 1] */
  roughnessField?: Float32Array;
  /** Invert roughness-to-height relation (true = higher surfaces smoother, e.g. worn stone crowns) */
  invertHeightRoughness?: boolean;
  /** Crevice ambient occlusion intensity [0..1] (default 0.65) */
  aoStrength?: number;
  /** UV repeat X (default 1) */
  repeatX?: number;
  /** UV repeat Y (default 1) */
  repeatY?: number;
}

export interface ProceduralTexturePack {
  jeepneyLiveries: THREE.CanvasTexture[];
  jeepneySignboard: THREE.CanvasTexture | null;
  tricycleSidecar: THREE.CanvasTexture | null;
  cbdGlass: THREE.CanvasTexture | null;
  cbdGlassEmissive: THREE.CanvasTexture | null;
  oldTownWall: THREE.CanvasTexture | null;
  roadAsphalt: THREE.CanvasTexture | null;
  cobblestone: THREE.CanvasTexture | null;
  billboards: THREE.CanvasTexture[];
  asphaltPbr: PbrMapSet;
  concretePbr: PbrMapSet;
  cobblePbr: PbrMapSet;
  oldTownPbr: PbrMapSet;
  pierTimberPbr: PbrMapSet;
  cbdGlassPbr: PbrMapSet;
  cbdRoomAtlas: THREE.CanvasTexture | null;
  dispose: () => void;
}

const EMPTY_PBR: PbrMapSet = {
  albedo: null,
  normal: null,
  roughness: null,
  ao: null,
};

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clampByte(v: number): number {
  const n = Math.round(v);
  return n < 0 ? 0 : n > 255 ? 255 : n;
}

function smoothstep01(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function makeCanvas(width: number, height: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return c;
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  isColor = true,
  anisotropy = 8,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createPrng(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function hashFastPixel(x: number, y: number, seed: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1597334677)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/**
 * Generates a seamlessly tileable 2D periodic FBM Float32Array in [0, 1].
 * Supports independent X/Y base periods for seamless anisotropic wood grain or vertical streaks.
 */
function buildTileableFbmField(
  w: number,
  h: number,
  basePeriodX: number,
  basePeriodY: number,
  octaves: number,
  seed: number,
  persistence = 0.52,
): Float32Array {
  const out = new Float32Array(w * h);
  let amp = 1;
  let norm = 0;

  for (let oct = 0; oct < octaves; oct++) {
    const periodX = basePeriodX << oct;
    const periodY = basePeriodY << oct;
    const octSeed = seed + oct * 9719;
    const lattice = new Float32Array(periodX * periodY);
    for (let ly = 0; ly < periodY; ly++) {
      const rowOff = ly * periodX;
      for (let lx = 0; lx < periodX; lx++) {
        let hHash =
          (Math.imul(lx, 374761393) + Math.imul(ly, 668265263) + Math.imul(octSeed, 1442695041)) | 0;
        hHash = Math.imul(hHash ^ (hHash >>> 13), 1274126177);
        lattice[rowOff + lx] = ((hHash ^ (hHash >>> 16)) >>> 0) / 4294967295;
      }
    }

    const scaleX = periodX / w;
    const scaleY = periodY / h;
    for (let y = 0; y < h; y++) {
      const fy = y * scaleY;
      const y0 = Math.floor(fy) % periodY;
      const y1 = (y0 + 1) % periodY;
      const ty = fy - Math.floor(fy);
      const sy = ty * ty * (3 - 2 * ty);
      const r0 = y0 * periodX;
      const r1 = y1 * periodX;
      const outRow = y * w;

      for (let x = 0; x < w; x++) {
        const fx = x * scaleX;
        const x0 = Math.floor(fx) % periodX;
        const x1 = (x0 + 1) % periodX;
        const tx = fx - Math.floor(fx);
        const sx = tx * tx * (3 - 2 * tx);

        const v00 = lattice[r0 + x0];
        const v10 = lattice[r0 + x1];
        const v01 = lattice[r1 + x0];
        const v11 = lattice[r1 + x1];

        const nx0 = v00 + (v10 - v00) * sx;
        const nx1 = v01 + (v11 - v01) * sx;
        out[outRow + x] += (nx0 + (nx1 - nx0) * sy) * amp;
      }
    }

    norm += amp;
    amp *= persistence;
  }

  const invNorm = norm > 0 ? 1 / norm : 1;
  for (let i = 0; i < out.length; i++) {
    out[i] = clamp01(out[i] * invNorm);
  }
  return out;
}

/**
 * Generates seamless Sobel tangent-space Normal (linear NoColorSpace),
 * Roughness (linear NoColorSpace), and Crevice Ambient Occlusion (linear NoColorSpace)
 * CanvasTextures directly from a Float32 height field in [0, 1].
 */
export function generateNormalRoughnessAoFromHeight(
  heightFloat32: Float32Array,
  w: number,
  h: number,
  strength = 2.4,
  options: HeightMapPbrOptions = {},
): GeneratedSurfaceMaps {
  if (typeof document === 'undefined' || heightFloat32.length < w * h) {
    return { normal: null, roughness: null, ao: null };
  }

  const normalCanvas = makeCanvas(w, h);
  const roughCanvas = makeCanvas(w, h);
  const aoCanvas = makeCanvas(w, h);
  if (!normalCanvas || !roughCanvas || !aoCanvas) {
    return { normal: null, roughness: null, ao: null };
  }

  const nCtx = normalCanvas.getContext('2d');
  const rCtx = roughCanvas.getContext('2d');
  const aCtx = aoCanvas.getContext('2d');
  if (!nCtx || !rCtx || !aCtx) {
    return { normal: null, roughness: null, ao: null };
  }

  const nImg = nCtx.createImageData(w, h);
  const rImg = rCtx.createImageData(w, h);
  const aImg = aCtx.createImageData(w, h);
  const nData = nImg.data;
  const rData = rImg.data;
  const aData = aImg.data;

  const roughMin = options.roughnessMin ?? 0.35;
  const roughMax = options.roughnessMax ?? 0.92;
  const invertRough = options.invertHeightRoughness ?? true;
  const aoStrength = options.aoStrength ?? 0.68;
  const roughOverride = options.roughnessField;
  const repeatX = options.repeatX ?? 1;
  const repeatY = options.repeatY ?? 1;

  const sample = (x: number, y: number): number => {
    const wx = ((x % w) + w) % w;
    const wy = ((y % h) + h) % h;
    return heightFloat32[wy * w + wx];
  };

  for (let y = 0; y < h; y++) {
    const ym1 = y === 0 ? h - 1 : y - 1;
    const yp1 = y === h - 1 ? 0 : y + 1;
    const rowOff = y * w;
    const rowM1 = ym1 * w;
    const rowP1 = yp1 * w;

    for (let x = 0; x < w; x++) {
      const xm1 = x === 0 ? w - 1 : x - 1;
      const xp1 = x === w - 1 ? 0 : x + 1;

      const tl = heightFloat32[rowM1 + xm1];
      const t = heightFloat32[rowM1 + x];
      const tr = heightFloat32[rowM1 + xp1];
      const l = heightFloat32[rowOff + xm1];
      const c = heightFloat32[rowOff + x];
      const r = heightFloat32[rowOff + xp1];
      const bl = heightFloat32[rowP1 + xm1];
      const b = heightFloat32[rowP1 + x];
      const br = heightFloat32[rowP1 + xp1];

      // 3x3 Sobel derivatives (Three.js OpenGL tangent-space: +X right, +Y up, +Z out)
      const dX = tr + 2 * r + br - (tl + 2 * l + bl);
      const dY = bl + 2 * b + br - (tl + 2 * t + tr);

      const nx = -dX * strength;
      const ny = dY * strength;
      const nz = 1.0;
      const invLen = 1.0 / Math.sqrt(nx * nx + ny * ny + nz * nz);

      const pIdx = (rowOff + x) * 4;
      nData[pIdx] = clampByte((nx * invLen * 0.5 + 0.5) * 255);
      nData[pIdx + 1] = clampByte((ny * invLen * 0.5 + 0.5) * 255);
      nData[pIdx + 2] = clampByte((nz * invLen * 0.5 + 0.5) * 255);
      nData[pIdx + 3] = 255;

      // Multi-radius crevice Ambient Occlusion
      const ringNear = (tl + t + tr + l + r + bl + b + br) * 0.125;
      const ringFar =
        (sample(x - 4, y) +
          sample(x + 4, y) +
          sample(x, y - 4) +
          sample(x, y + 4) +
          sample(x - 3, y - 3) +
          sample(x + 3, y - 3) +
          sample(x - 3, y + 3) +
          sample(x + 3, y + 3)) *
        0.125;

      const cavityNear = Math.max(0, ringNear - c);
      const cavityFar = Math.max(0, ringFar - c);
      const depthBias = 0.78 + 0.22 * clamp01(c);
      const aoVal = clamp01(depthBias - (cavityNear * 1.65 + cavityFar * 1.15) * aoStrength);
      const aoByte = clampByte(aoVal * 255);
      aData[pIdx] = aoByte;
      aData[pIdx + 1] = aoByte;
      aData[pIdx + 2] = aoByte;
      aData[pIdx + 3] = 255;

      // Physically grounded Roughness map (crevices catch dust -> slightly rougher)
      let roughVal: number;
      if (roughOverride && roughOverride.length === heightFloat32.length) {
        roughVal = clamp01(roughOverride[rowOff + x] + cavityNear * 0.14);
      } else {
        const slope = Math.min(1, Math.sqrt(dX * dX + dY * dY) * 0.6);
        const hFactor = invertRough ? 1 - clamp01(c) : clamp01(c);
        roughVal = clamp01(lerp(roughMin, roughMax, hFactor * 0.75 + slope * 0.15 + cavityNear * 0.35));
      }
      const rByte = clampByte(roughVal * 255);
      rData[pIdx] = rByte;
      rData[pIdx + 1] = rByte;
      rData[pIdx + 2] = rByte;
      rData[pIdx + 3] = 255;
    }
  }

  nCtx.putImageData(nImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  aCtx.putImageData(aImg, 0, 0);

  return {
    normal: finalizeTexture(normalCanvas, repeatX, repeatY, false),
    roughness: finalizeTexture(roughCanvas, repeatX, repeatY, false),
    ao: finalizeTexture(aoCanvas, repeatX, repeatY, false),
  };
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function drawWeatheredChromeStrip(
  ctx: CanvasRenderingContext2D,
  w: number,
  y: number,
  h: number,
  rivetSpacing = 24,
  seed = 41,
): void {
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, '#3e4650');
  g.addColorStop(0.22, '#cfd8e0');
  g.addColorStop(0.45, '#8996a3');
  g.addColorStop(0.75, '#dce3ea');
  g.addColorStop(1, '#2b313a');
  ctx.fillStyle = g;
  ctx.fillRect(0, y, w, h);

  // Fine brushed stainless steel horizontal scratches
  const rand = createPrng(seed);
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  for (let i = 0; i < 45; i++) {
    ctx.fillRect(rand() * w, y + rand() * h, 14 + rand() * 54, 1);
  }

  // Stainless steel rivets with recessed grime shadow
  for (let x = rivetSpacing * 0.5; x < w; x += rivetSpacing) {
    ctx.fillStyle = 'rgba(18, 20, 24, 0.55)';
    ctx.beginPath();
    ctx.arc(x + 0.9, y + h * 0.54 + 0.8, h * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e8edf2';
    ctx.beginPath();
    ctx.arc(x, y + h * 0.48, h * 0.19, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawWeatheringGrimeBand(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  bandHeight: number,
  seed: number,
  intensity = 0.55,
): void {
  const rand = createPrng(seed);
  const startY = h - bandHeight;
  const g = ctx.createLinearGradient(0, startY, 0, h);
  g.addColorStop(0, 'rgba(32, 29, 25, 0)');
  g.addColorStop(0.45, `rgba(34, 30, 25, ${intensity * 0.45})`);
  g.addColorStop(1, `rgba(22, 20, 17, ${intensity})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, startY, w, bandHeight);

  // Splattered Metro Manila asphalt dust & exhaust specks along lower rocker panel
  for (let i = 0; i < 360; i++) {
    const x = rand() * w;
    const t = Math.pow(rand(), 0.55);
    const y = startY + t * bandHeight;
    const r = 0.8 + rand() * 3.4;
    const dark = rand() > 0.32;
    ctx.fillStyle = dark
      ? `rgba(26, 24, 21, ${(0.12 + rand() * 0.28) * intensity})`
      : `rgba(116, 108, 96, ${(0.08 + rand() * 0.2) * intensity})`;
    ctx.beginPath();
    ctx.ellipse(x, y, r * (1 + rand() * 1.4), r * 0.7, (rand() - 0.5) * 0.4, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawPhilippineSunMedallion(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  ringColor: string,
  sunColor: string,
): void {
  ctx.save();
  ctx.translate(cx, cy);

  ctx.strokeStyle = '#d9ccb2';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 1.12, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#181c22';
  ctx.beginPath();
  ctx.arc(0, 0, radius * 1.02, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = ringColor;
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.94, 0, Math.PI * 2);
  ctx.stroke();

  for (let i = 0; i < 8; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 4);
    ctx.fillStyle = sunColor;
    ctx.beginPath();
    ctx.moveTo(0, -radius * 0.86);
    ctx.lineTo(radius * 0.13, -radius * 0.34);
    ctx.lineTo(-radius * 0.13, -radius * 0.34);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#ece2c8';
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * radius * 0.17, -radius * 0.7);
      ctx.lineTo(s * radius * 0.2, -radius * 0.36);
      ctx.lineTo(s * radius * 0.11, -radius * 0.36);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  const coreG = ctx.createRadialGradient(-radius * 0.12, -radius * 0.12, 2, 0, 0, radius * 0.35);
  coreG.addColorStop(0, '#f7e5b4');
  coreG.addColorStop(0.55, sunColor);
  coreG.addColorStop(1, '#8c5d19');
  ctx.fillStyle = coreG;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.34, 0, Math.PI * 2);
  ctx.fill();

  for (const ang of [-Math.PI * 0.5, Math.PI * 0.2, Math.PI * 0.8]) {
    ctx.fillStyle = '#e5bc63';
    ctx.beginPath();
    ctx.arc(Math.cos(ang) * radius * 1.12, Math.sin(ang) * radius * 1.12, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

// ============================================================================
// 1. ASPHALT PBR SET (512x512) — Dark Weathered Metro Manila Asphalt
// ============================================================================

function createAsphaltPbr(): PbrMapSet {
  const S = 512;
  const canvas = makeCanvas(S, S);
  if (!canvas) return { ...EMPTY_PBR };
  const ctx = canvas.getContext('2d');
  if (!ctx) return { ...EMPTY_PBR };

  const fbmCoarse = buildTileableFbmField(S, S, 4, 4, 4, 4101, 0.54);
  const fbmAgg = buildTileableFbmField(S, S, 32, 32, 3, 4207, 0.58);
  const fbmCrackWarp = buildTileableFbmField(S, S, 8, 8, 3, 4313, 0.5);

  const height = new Float32Array(S * S);
  const rough = new Float32Array(S * S);
  const img = ctx.createImageData(S, S);
  const data = img.data;

  // Deterministic oil drip spots along driving tracks
  const rand = createPrng(4409);
  const oilSpots: Array<{ x: number; y: number; rx: number; ry: number; strength: number }> = [];
  const laneCenters = [132, 378];
  for (let i = 0; i < 11; i++) {
    const cx = laneCenters[i % laneCenters.length] + (rand() - 0.5) * 44;
    oilSpots.push({
      x: (cx + S) % S,
      y: rand() * S,
      rx: 10 + rand() * 18,
      ry: 16 + rand() * 34,
      strength: 0.45 + rand() * 0.45,
    });
  }

  // Patched repair scar bounds (cold-mix asphalt repair slab)
  const patchX0 = 286;
  const patchX1 = 448;
  const patchY0 = 132;
  const patchY1 = 316;

  const tireTrackX = [94, 174, 336, 418];

  for (let y = 0; y < S; y++) {
    const rowOff = y * S;
    const ny = y / S;
    // Periodic sinusoidal crack centerline wrapping cleanly at y=0/S
    const crack1X = 248 + Math.sin(ny * Math.PI * 2) * 16 + Math.sin(ny * Math.PI * 6 + 1.3) * 6;

    for (let x = 0; x < S; x++) {
      const idx = rowOff + x;
      const nx = x / S;
      const coarse = fbmCoarse[idx];
      const agg = fbmAgg[idx];
      const warp = (fbmCrackWarp[idx] - 0.5) * 26;
      const micro = hashFastPixel(x, y, 4517);
      const chip = hashFastPixel(x >> 1, y >> 1, 4621);

      // Base dark weathered Metro Manila asphalt (#23272e .. #353a43)
      let baseR = 35 + coarse * 17 + agg * 15;
      let baseG = 37 + coarse * 17 + agg * 15;
      let baseB = 42 + coarse * 18 + agg * 15;

      // Crushed basalt / limestone mineral chips
      let hVal = 0.44 + coarse * 0.14 + agg * 0.28 + (micro - 0.5) * 0.14;
      let rVal = 0.8 + (1 - agg) * 0.12 + (micro - 0.5) * 0.06;

      if (chip > 0.87 && micro > 0.52) {
        // Light grey granite aggregate chip
        const spark = 18 + (micro - 0.52) * 58;
        baseR += spark;
        baseG += spark * 0.98;
        baseB += spark * 0.94;
        hVal += 0.11;
        rVal += 0.04;
      } else if (chip < 0.14) {
        // Dark volcanic basalt stone
        baseR -= 9;
        baseG -= 9;
        baseB -= 8;
        hVal += 0.05;
      }

      // Subtle worn vehicle tire tracks (broken up by coarse noise to avoid repeating lane stripes)
      let tireWear = 0;
      for (let t = 0; t < tireTrackX.length; t++) {
        const dx = Math.abs(x - tireTrackX[t]);
        if (dx < 42) {
          const w = smoothstep01(1 - dx / 42);
          if (w > tireWear) tireWear = w;
        }
      }
      tireWear *= 0.45 + coarse * 0.55;
      if (tireWear > 0) {
        baseR -= tireWear * 3.0;
        baseG -= tireWear * 3.0;
        baseB -= tireWear * 2.8;
        hVal -= tireWear * 0.02;
        rVal -= tireWear * 0.1;
      }

      // Organic cold-mix asphalt repair patch scar with softened tar perimeter seam
      const edgeWarp = (fbmCrackWarp[idx] - 0.5) * 14;
      const inPatchX = x > patchX0 + edgeWarp && x < patchX1 + edgeWarp;
      const inPatchY = y > patchY0 + edgeWarp && y < patchY1 + edgeWarp;
      if (inPatchX && inPatchY) {
        const dEdge = Math.min(
          Math.abs(x - (patchX0 + edgeWarp)),
          Math.abs(x - (patchX1 + edgeWarp)),
          Math.abs(y - (patchY0 + edgeWarp)),
          Math.abs(y - (patchY1 + edgeWarp)),
        );
        if (dEdge < 4.5) {
          const seal = smoothstep01(1 - dEdge / 4.5);
          baseR = lerp(baseR, 27, seal * 0.42);
          baseG = lerp(baseG, 29, seal * 0.42);
          baseB = lerp(baseB, 33, seal * 0.42);
          hVal -= seal * 0.05;
          rVal = lerp(rVal, 0.48, seal * 0.45);
        } else {
          baseR = baseR * 0.93 + 1.5;
          baseG = baseG * 0.93 + 1.5;
          baseB = baseB * 0.94 + 2;
          hVal += 0.015;
          rVal -= 0.025;
        }
      }

      // Softened sinuous tar-sealed crack seams (~35% softer contrast to avoid visible multi-lane tiling)
      const distCrack1 = Math.abs(x - (crack1X + warp * 0.55));
      const transY = 394 + Math.sin(nx * Math.PI * 2) * 14 + Math.cos(nx * Math.PI * 4) * 7 + warp * 0.45;
      const distCrack2 = Math.abs(y - transY);
      const minCrackDist = Math.min(distCrack1, distCrack2);

      if (minCrackDist < 4.8) {
        const crackFade = 0.55 + coarse * 0.45;
        if (minCrackDist < 1.3) {
          baseR = lerp(baseR, 25, 0.58 * crackFade);
          baseG = lerp(baseG, 27, 0.58 * crackFade);
          baseB = lerp(baseB, 31, 0.58 * crackFade);
          hVal = lerp(hVal, 0.28, 0.65 * crackFade);
          rVal = lerp(rVal, 0.46, 0.55 * crackFade);
        } else {
          const bead = smoothstep01(1 - (minCrackDist - 1.3) / 3.5) * crackFade;
          baseR = lerp(baseR, 27, bead * 0.42);
          baseG = lerp(baseG, 29, bead * 0.42);
          baseB = lerp(baseB, 33, bead * 0.42);
          hVal += bead * 0.035;
          rVal = lerp(rVal, 0.42, bead * 0.48);
        }
      }

      // Oil drips & engine fluid stains (darker, distinctly low roughness)
      for (let oi = 0; oi < oilSpots.length; oi++) {
        const sp = oilSpots[oi];
        let dx = Math.abs(x - sp.x);
        if (dx > S * 0.5) dx = S - dx;
        let dy = Math.abs(y - sp.y);
        if (dy > S * 0.5) dy = S - dy;
        const ell = (dx * dx) / (sp.rx * sp.rx) + (dy * dy) / (sp.ry * sp.ry);
        if (ell < 1.35) {
          const stain = smoothstep01(1 - ell / (0.8 + coarse * 0.55)) * sp.strength;
          baseR = lerp(baseR, 19, stain * 0.65);
          baseG = lerp(baseG, 20, stain * 0.65);
          baseB = lerp(baseB, 22, stain * 0.6);
          rVal = lerp(rVal, 0.2, stain * 0.78);
        }
      }

      // Subtle gritty curb silt dust near outer edges (x near 0 or S-1)
      const edgeDist = Math.min(x, S - 1 - x);
      if (edgeDist < 24) {
        const dust = smoothstep01(1 - edgeDist / 24) * (0.22 + coarse * 0.28);
        baseR = lerp(baseR, 94, dust * 0.35);
        baseG = lerp(baseG, 90, dust * 0.35);
        baseB = lerp(baseB, 84, dust * 0.35);
        rVal = lerp(rVal, 0.94, dust * 0.4);
      }

      height[idx] = clamp01(hVal);
      rough[idx] = clamp01(rVal);

      const p = idx * 4;
      data[p] = clampByte(baseR);
      data[p + 1] = clampByte(baseG);
      data[p + 2] = clampByte(baseB);
      data[p + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);

  const albedo = finalizeTexture(canvas, 1, 1, true);
  const maps = generateNormalRoughnessAoFromHeight(height, S, S, 2.1, {
    roughnessField: rough,
    aoStrength: 0.58,
    repeatX: 1,
    repeatY: 1,
  });

  return {
    albedo,
    normal: maps.normal,
    roughness: maps.roughness,
    ao: maps.ao,
  };
}

// ============================================================================
// 2. CONCRETE PBR SET (512x512) — Gritty Weathered Manila Baywalk Concrete
// ============================================================================

function createConcretePbr(): PbrMapSet {
  const S = 512;
  const canvas = makeCanvas(S, S);
  if (!canvas) return { ...EMPTY_PBR };
  const ctx = canvas.getContext('2d');
  if (!ctx) return { ...EMPTY_PBR };

  const fbmStain = buildTileableFbmField(S, S, 4, 4, 4, 5107, 0.56);
  const fbmGrit = buildTileableFbmField(S, S, 24, 24, 3, 5219, 0.55);
  const fbmCrack = buildTileableFbmField(S, S, 8, 8, 3, 5323, 0.5);

  const height = new Float32Array(S * S);
  const rough = new Float32Array(S * S);
  const img = ctx.createImageData(S, S);
  const data = img.data;

  // 2x2 poured Baywalk concrete/sandstone slabs (256x256 each)
  const slabTint = [
    [0, 0, 0],
    [-6, -5, -4],
    [5, 4, 2],
    [-3, -4, -2],
  ];

  for (let y = 0; y < S; y++) {
    const rowOff = y * S;
    const slabRow = y < 256 ? 0 : 1;
    const localY = y & 255;
    const distJointY = Math.min(localY, 255 - localY);

    for (let x = 0; x < S; x++) {
      const idx = rowOff + x;
      const slabCol = x < 256 ? 0 : 1;
      const localX = x & 255;
      const distJointX = Math.min(localX, 255 - localX);
      const distJoint = Math.min(distJointX, distJointY);

      const stain = fbmStain[idx];
      const grit = fbmGrit[idx];
      const micro = hashFastPixel(x, y, 5431);
      const pore = hashFastPixel(x >> 1, y >> 1, 5503);

      // Subtle broom-finish troweled striations
      const broom = Math.sin(x * 0.45 + grit * 4.5) * 0.015;
      const tint = slabTint[slabRow * 2 + slabCol];

      // Authentic weathered tropical concrete-sandstone (#848179 .. #a8a399)
      let r = 138 + tint[0] + (stain - 0.5) * 28 + (grit - 0.5) * 18 + (micro - 0.5) * 10;
      let g = 135 + tint[1] + (stain - 0.5) * 27 + (grit - 0.5) * 17 + (micro - 0.5) * 10;
      let b = 128 + tint[2] + (stain - 0.5) * 24 + (grit - 0.5) * 16 + (micro - 0.5) * 9;

      let hVal = 0.66 + (grit - 0.5) * 0.16 + (stain - 0.5) * 0.08 + broom + (micro - 0.5) * 0.05;
      let roughVal = 0.8 + (grit - 0.5) * 0.14 + (micro - 0.5) * 0.06;

      // Tiny pitted air-bubble concrete pores
      if (pore < 0.045 && micro < 0.35) {
        hVal -= 0.18;
        r -= 22;
        g -= 22;
        b -= 20;
        roughVal += 0.08;
      }

      // Monsoon water staining & dark damp runoff patches near joints & corners
      const jointProximity = smoothstep01(1 - distJoint / 44);
      const dampMask = smoothstep01((stain - 0.48) * 2.5 + jointProximity * 0.55);
      if (dampMask > 0.05) {
        r = lerp(r, r * 0.66 - 4, dampMask * 0.65);
        g = lerp(g, g * 0.68 - 2, dampMask * 0.65);
        b = lerp(b, b * 0.64 - 5, dampMask * 0.65);
        roughVal = lerp(roughVal, 0.44, dampMask * 0.55);
      }

      // Subtle pedestrian polish in slab centers
      const cx = (localX - 128) / 128;
      const cy = (localY - 128) / 128;
      const centerPolish = smoothstep01(1 - Math.sqrt(cx * cx + cy * cy));
      roughVal -= centerPolish * 0.12;

      // Fine hairline stress crack across upper-left slab
      if (slabRow === 0 && slabCol === 0 && localX > 24 && localX < 188) {
        const crackY = 96 + localX * 0.38 + (fbmCrack[idx] - 0.5) * 20;
        const dc = Math.abs(localY - crackY);
        if (dc < 1.5) {
          const cf = 1 - dc / 1.5;
          r = lerp(r, 56, cf * 0.8);
          g = lerp(g, 55, cf * 0.8);
          b = lerp(b, 51, cf * 0.8);
          hVal -= cf * 0.28;
          roughVal = Math.max(roughVal, 0.92);
        }
      }

      // Deep chamfered expansion joints between poured slabs
      if (distJoint < 7) {
        const chipNoise = (grit - 0.5) * 2.4;
        const dAdj = Math.max(0, distJoint + chipNoise);
        if (dAdj < 2.2) {
          // Recessed dark silt-filled expansion gap
          r = 46 + micro * 12;
          g = 47 + micro * 12;
          b = 43 + micro * 10;
          hVal = 0.08;
          roughVal = 0.95;
        } else if (dAdj < 6.5) {
          // Chamfered concrete bevel lip
          const bevel = smoothstep01((dAdj - 2.2) / 4.3);
          hVal = lerp(0.24, hVal, bevel);
          r = lerp(84, r, bevel);
          g = lerp(83, g, bevel);
          b = lerp(78, b, bevel);
        }
      }

      height[idx] = clamp01(hVal);
      rough[idx] = clamp01(roughVal);

      const p = idx * 4;
      data[p] = clampByte(r);
      data[p + 1] = clampByte(g);
      data[p + 2] = clampByte(b);
      data[p + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);

  const albedo = finalizeTexture(canvas, 1, 1, true);
  const maps = generateNormalRoughnessAoFromHeight(height, S, S, 2.8, {
    roughnessField: rough,
    aoStrength: 0.72,
    repeatX: 1,
    repeatY: 1,
  });

  return {
    albedo,
    normal: maps.normal,
    roughness: maps.roughness,
    ao: maps.ao,
  };
}

// ============================================================================
// 3. COBBLESTONE PBR SET (512x512, repeat 14x14) — Intramuros Granite Setts
// ============================================================================

function createCobblePbr(): PbrMapSet {
  const S = 512;
  const canvas = makeCanvas(S, S);
  if (!canvas) return { ...EMPTY_PBR };
  const ctx = canvas.getContext('2d');
  if (!ctx) return { ...EMPTY_PBR };

  const fbmStone = buildTileableFbmField(S, S, 16, 16, 4, 7109, 0.56);
  const fbmMoss = buildTileableFbmField(S, S, 8, 8, 3, 7213, 0.52);
  const fbmMacro = buildTileableFbmField(S, S, 2, 2, 3, 7559, 0.56);

  const height = new Float32Array(S * S);
  const rough = new Float32Array(S * S);
  const img = ctx.createImageData(S, S);
  const data = img.data;

  // Cohesive weathered Intramuros piedra-china granite swatches (low inter-stone contrast to eliminate moiré)
  const graniteSwatches: ReadonlyArray<[number, number, number]> = [
    [98, 94, 88], // warm weathered basalt granite
    [104, 98, 90], // volcanic andesite
    [108, 101, 92], // aged grey-ochre granite
    [92, 90, 86], // muted slate granite
    [102, 95, 86], // warm heritage stone
    [95, 92, 85], // weathered dark limestone
  ];

  const rows = 12;
  const cols = 8;
  const rowH = S / rows;
  const colW = S / cols;

  // Precompute deterministic per-stone characteristics wrapping seamlessly across rows/cols
  const stoneCount = rows * cols;
  const stoneColorR = new Float32Array(stoneCount);
  const stoneColorG = new Float32Array(stoneCount);
  const stoneColorB = new Float32Array(stoneCount);
  const stoneHeight = new Float32Array(stoneCount);
  const stoneTiltX = new Float32Array(stoneCount);
  const stoneTiltY = new Float32Array(stoneCount);
  const stonePolish = new Float32Array(stoneCount);

  const rand = createPrng(7771);
  for (let i = 0; i < stoneCount; i++) {
    const sw = graniteSwatches[Math.floor(rand() * graniteSwatches.length)];
    const j = (rand() - 0.5) * 9;
    stoneColorR[i] = sw[0] + j;
    stoneColorG[i] = sw[1] + j * 0.95;
    stoneColorB[i] = sw[2] + j * 0.9;
    stoneHeight[i] = 0.78 + rand() * 0.14;
    stoneTiltX[i] = (rand() - 0.5) * 0.08;
    stoneTiltY[i] = (rand() - 0.5) * 0.08;
    stonePolish[i] = 0.58 + rand() * 0.14;
  }

  for (let y = 0; y < S; y++) {
    const rowOff = y * S;
    const fy = y / rowH;
    const rowIdx = Math.floor(fy) % rows;
    const ry = fy - Math.floor(fy); // [0..1] within stone row
    const stagger = (rowIdx & 1) === 1 ? 0.5 : 0;

    for (let x = 0; x < S; x++) {
      const idx = rowOff + x;
      const stoneNoise = fbmStone[idx];
      const mossNoise = fbmMoss[idx];
      const macroGrime = fbmMacro[idx];
      const micro = hashFastPixel(x, y, 7331);
      const speck = hashFastPixel(x >> 1, y >> 1, 7451);

      // Slight organic edge wobble for hand-dressed granite blocks
      const edgeJitterX = (stoneNoise - 0.5) * 0.075;
      const edgeJitterY = (mossNoise - 0.5) * 0.085;

      const fx = x / colW + stagger;
      const colIdx = ((Math.floor(fx) % cols) + cols) % cols;
      const rx = fx - Math.floor(fx);

      const u = rx + edgeJitterX;
      const v = ry + edgeJitterY;

      // Tightly fitted rounded-box signed edge distance inside cell [0..1]
      const dx = Math.abs(u - 0.5) * 2;
      const dy = Math.abs(v - 0.5) * 2;
      const cornerDx = Math.max(0, dx - 0.8);
      const cornerDy = Math.max(0, dy - 0.76);
      const edgeDist = Math.max(dx, dy) + Math.sqrt(cornerDx * cornerDx + cornerDy * cornerDy) * 0.35;

      const mortarCutoff = 0.922;
      const bevelStart = 0.76;

      let r: number;
      let g: number;
      let b: number;
      let hVal: number;
      let roughVal: number;

      if (edgeDist >= mortarCutoff) {
        // Tight warm damp earthy mortar crevices (cohesive luminance, zero harsh black grid)
        const dampMoss = smoothstep01((mossNoise - 0.56) * 3.0);
        r = lerp(69 + (stoneNoise - 0.5) * 14, 58, dampMoss);
        g = lerp(64 + (stoneNoise - 0.5) * 13, 66, dampMoss);
        b = lerp(57 + (stoneNoise - 0.5) * 12, 49, dampMoss);
        hVal = 0.24 + stoneNoise * 0.08 + (micro - 0.5) * 0.03;
        roughVal = lerp(0.88, 0.58, dampMoss * 0.55);
      } else {
        const sIdx = rowIdx * cols + colIdx;
        const bevelT =
          edgeDist > bevelStart
            ? smoothstep01(1 - (edgeDist - bevelStart) / (mortarCutoff - bevelStart))
            : 1.0;

        // Subtle hand-cut crown + per-stone tilt + granite grain
        const dome = Math.sqrt(Math.max(0.08, 1 - (dx * dx * 0.24 + dy * dy * 0.24)));
        const tilt = (rx - 0.5) * stoneTiltX[sIdx] + (ry - 0.5) * stoneTiltY[sIdx];
        const grain = (stoneNoise - 0.5) * 0.1 + (micro - 0.5) * 0.04;

        hVal = lerp(0.32, stoneHeight[sIdx] * (0.9 + dome * 0.1) + tilt + grain, bevelT);

        // Cohesive weathered granite + multi-scale organic macro grime & foot-traffic patina
        const macroTone = (macroGrime - 0.5) * 26;
        const macroWarm = smoothstep01((macroGrime - 0.45) * 2.0) * 6;
        let sr = stoneColorR[sIdx] + macroTone + macroWarm + (stoneNoise - 0.5) * 18 + (micro - 0.5) * 9;
        let sg = stoneColorG[sIdx] + macroTone + macroWarm * 0.6 + (stoneNoise - 0.5) * 17 + (micro - 0.5) * 9;
        let sb = stoneColorB[sIdx] + macroTone + (stoneNoise - 0.5) * 16 + (micro - 0.5) * 8;

        if (speck > 0.87) {
          sr += 10;
          sg += 9;
          sb += 8;
        } else if (speck < 0.13) {
          sr -= 10;
          sg -= 10;
          sb -= 9;
        }

        // Gentle warm darkening toward mortar shoulder
        const edgeDarken = 1 - (1 - bevelT) * 0.22;
        r = sr * edgeDarken;
        g = sg * edgeDarken;
        b = sb * edgeDarken;

        // Organic damp-edged roughness variation modulated by macro grime
        const dampEdge = (1 - bevelT) * smoothstep01((mossNoise - 0.42) * 2.2);
        roughVal = lerp(stonePolish[sIdx], stonePolish[sIdx] + 0.16, 1 - bevelT);
        roughVal = lerp(roughVal, 0.42, dampEdge * 0.55);
        roughVal += (stoneNoise - 0.5) * 0.08 + (0.5 - macroGrime) * 0.08;
      }

      height[idx] = clamp01(hVal);
      rough[idx] = clamp01(roughVal);

      const p = idx * 4;
      data[p] = clampByte(r);
      data[p + 1] = clampByte(g);
      data[p + 2] = clampByte(b);
      data[p + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);

  const albedo = finalizeTexture(canvas, 14, 14, true);
  const maps = generateNormalRoughnessAoFromHeight(height, S, S, 2.3, {
    roughnessField: rough,
    aoStrength: 0.52,
    repeatX: 14,
    repeatY: 14,
  });

  return {
    albedo,
    normal: maps.normal,
    roughness: maps.roughness,
    ao: maps.ao,
  };
}

// ============================================================================
// 4. OLD TOWN PBR SET (512x512) — Intramuros Adobe/Plaster + Capiz + Shutters
// ============================================================================

function createOldTownPbr(): PbrMapSet {
  const S = 512;
  const canvas = makeCanvas(S, S);
  if (!canvas) return { ...EMPTY_PBR };
  const ctx = canvas.getContext('2d');
  if (!ctx) return { ...EMPTY_PBR };

  const fbmPlaster = buildTileableFbmField(S, S, 6, 6, 4, 1571, 0.56);
  const fbmStreak = buildTileableFbmField(S, S, 18, 3, 3, 1898, 0.5);
  const fbmMoss = buildTileableFbmField(S, S, 8, 8, 3, 1642, 0.55);

  const height = new Float32Array(S * S);
  const rough = new Float32Array(S * S);

  // Pass 1: Synthesize authentic weathered adobe stone & lime-plaster wall substrate
  const baseImg = ctx.createImageData(S, S);
  const bData = baseImg.data;
  const blockH = 32;
  const blockW = 64;

  for (let y = 0; y < S; y++) {
    const rowOff = y * S;
    const bRow = Math.floor(y / blockH);
    const localY = y % blockH;
    const rowShift = (bRow & 1) === 1 ? blockW * 0.5 : 0;

    // Tropical humidity darkening at ground base (bottom 65px) and below top cornice
    const baseMossFactor = smoothstep01(1 - (S - 1 - y) / 74);

    for (let x = 0; x < S; x++) {
      const idx = rowOff + x;
      const plaster = fbmPlaster[idx];
      const mossN = fbmMoss[idx];
      const micro = hashFastPixel(x, y, 1711);

      // Vertical tropical rain-runoff humidity streaks (seamlessly tileable)
      const streakSample = fbmStreak[idx];
      const humidityStreak = smoothstep01((streakSample - 0.52) * 2.8) * (0.28 + 0.4 * plaster);

      const bx = (x + rowShift) % S;
      const localX = bx % blockW;
      const isMortar = localX < 2 || localY < 2;

      // Exposed dark volcanic adobe patches where old lime plaster chipped away
      const exposedAdobe = smoothstep01((plaster - 0.68) * 5.2);

      // Warm sunlit Intramuros limestone & ochre-terracotta adobe plaster (authentic warm colonial stone)
      let r = 188 + (plaster - 0.5) * 32 + (micro - 0.5) * 11;
      let g = 166 + (plaster - 0.5) * 28 + (micro - 0.5) * 10;
      let b = 136 + (plaster - 0.5) * 24 + (micro - 0.5) * 9;

      let hVal = 0.64 + (plaster - 0.5) * 0.15 + (micro - 0.5) * 0.05;
      let rVal = 0.87 + (micro - 0.5) * 0.07;

      if (exposedAdobe > 0.05) {
        // Warm terracotta-ochre adobe tuff showing through worn lime plaster
        const adobeVar = hashFastPixel(Math.floor(bx / blockW), bRow, 1599);
        const ar = 138 + adobeVar * 26;
        const ag = 109 + adobeVar * 20;
        const ab = 83 + adobeVar * 16;
        r = lerp(r, ar, exposedAdobe * 0.82);
        g = lerp(g, ag, exposedAdobe * 0.82);
        b = lerp(b, ab, exposedAdobe * 0.82);
        hVal -= exposedAdobe * 0.13;
        rVal = Math.min(0.96, rVal + exposedAdobe * 0.07);
      }

      if (isMortar) {
        const mortarVis = 0.28 + exposedAdobe * 0.62;
        r = lerp(r, 108, mortarVis * 0.48);
        g = lerp(g, 92, mortarVis * 0.48);
        b = lerp(b, 74, mortarVis * 0.48);
        hVal -= 0.07 * mortarVis;
      }

      // Warm-umber tropical rain-runoff humidity streaks (never cool olive-grey)
      if (humidityStreak > 0.02) {
        r = lerp(r, r * 0.72, humidityStreak * 0.46);
        g = lerp(g, g * 0.69, humidityStreak * 0.46);
        b = lerp(b, b * 0.63, humidityStreak * 0.46);
        rVal = lerp(rVal, 0.74, humidityStreak * 0.3);
      }

      // Subtle dark tropical moss strictly near damp ground base
      const mossAmt = baseMossFactor * smoothstep01((mossN - 0.4) * 2.5);
      if (mossAmt > 0.02) {
        r = lerp(r, 64, mossAmt * 0.62);
        g = lerp(g, 72, mossAmt * 0.62);
        b = lerp(b, 48, mossAmt * 0.62);
        hVal += mossAmt * 0.03;
        rVal = lerp(rVal, 0.68, mossAmt * 0.45);
      }

      height[idx] = clamp01(hVal);
      rough[idx] = clamp01(rVal);

      const p = idx * 4;
      bData[p] = clampByte(r);
      bData[p + 1] = clampByte(g);
      bData[p + 2] = clampByte(b);
      bData[p + 3] = 255;
    }
  }
  ctx.putImageData(baseImg, 0, 0);

  // Helper to stamp architectural relief into height & roughness arrays
  const stampRectPbr = (
    rx: number,
    ry: number,
    rw: number,
    rh: number,
    hVal: number,
    rVal: number,
    blend = 1.0,
  ) => {
    const x0 = Math.max(0, Math.floor(rx));
    const y0 = Math.max(0, Math.floor(ry));
    const x1 = Math.min(S, Math.ceil(rx + rw));
    const y1 = Math.min(S, Math.ceil(ry + rh));
    for (let py = y0; py < y1; py++) {
      const off = py * S;
      for (let px = x0; px < x1; px++) {
        height[off + px] = lerp(height[off + px], hVal, blend);
        rough[off + px] = lerp(rough[off + px], rVal, blend);
      }
    }
  };

  // Carved warm limestone stringcourse moldings separating stories + subtle moss patina
  for (const my of [0, 248, 496]) {
    ctx.fillStyle = '#ae9b82';
    ctx.fillRect(0, my, S, 15);
    ctx.fillStyle = 'rgba(232, 214, 186, 0.48)';
    ctx.fillRect(0, my, S, 3);
    ctx.fillStyle = 'rgba(66, 70, 48, 0.34)';
    ctx.fillRect(0, Math.max(0, my - 3), S, 4);
    ctx.fillStyle = 'rgba(54, 40, 28, 0.45)';
    ctx.fillRect(0, my + 14, S, 6);

    stampRectPbr(0, my, S, 14, 0.88, 0.84, 0.9);
    stampRectPbr(0, my + 14, S, 5, 0.45, 0.88, 0.65);
  }

  // 2 stories x 3 arched Intramuros bahay-na-bato windows with aged shutters & capiz panes
  const rand = createPrng(1902);
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 3; col++) {
      const cx = 86 + col * 170;
      const topY = 44 + row * 252;
      const winW = 74;
      const winH = 114;
      const wx = cx - winW * 0.5;

      // Warm damp rain-drip runoff stains below window sill corners
      for (const sx of [wx - 8, wx + winW + 1]) {
        const dripG = ctx.createLinearGradient(sx, topY + winH + 10, sx, topY + winH + 68);
        dripG.addColorStop(0, 'rgba(64, 48, 34, 0.48)');
        dripG.addColorStop(0.5, 'rgba(58, 46, 34, 0.24)');
        dripG.addColorStop(1, 'rgba(58, 46, 34, 0)');
        ctx.fillStyle = dripG;
        ctx.fillRect(sx, topY + winH + 10, 11, 60);
      }

      // Deep weathered stone arch surround
      ctx.fillStyle = 'rgba(42, 34, 26, 0.44)';
      ctx.beginPath();
      ctx.arc(cx, topY + 26, winW * 0.56, Math.PI, 0);
      ctx.lineTo(wx + winW + 6, topY + winH + 10);
      ctx.lineTo(wx - 6, topY + winH + 10);
      ctx.closePath();
      ctx.fill();

      // Flanking aged colonial dark-olive/teak louvered wooden shutters
      const shutterW = 24;
      for (const side of [-1, 1]) {
        const sx = side < 0 ? wx - shutterW - 3 : wx + winW + 3;
        ctx.fillStyle = '#3e473b';
        ctx.fillRect(sx, topY + 18, shutterW, winH - 18);
        // Sun-bleached wood wear along upper shutter rails
        ctx.fillStyle = 'rgba(130, 126, 108, 0.22)';
        ctx.fillRect(sx + 2, topY + 20, shutterW - 4, 14);
        ctx.strokeStyle = '#252b23';
        ctx.lineWidth = 2;
        ctx.strokeRect(sx, topY + 18, shutterW, winH - 18);

        stampRectPbr(sx, topY + 18, shutterW, winH - 18, 0.82, 0.68, 0.95);

        // Louver slats with dark recess & raised slat edge
        for (let ly = topY + 26; ly < topY + winH - 6; ly += 8) {
          ctx.fillStyle = 'rgba(18, 22, 16, 0.62)';
          ctx.fillRect(sx + 3, ly, shutterW - 6, 3);
          ctx.fillStyle = 'rgba(104, 114, 96, 0.35)';
          ctx.fillRect(sx + 3, ly + 3, shutterW - 6, 2);
          stampRectPbr(sx + 3, ly, shutterW - 6, 3, 0.52, 0.82, 0.9);
          stampRectPbr(sx + 3, ly + 3, shutterW - 6, 3, 0.88, 0.64, 0.9);
        }
      }

      // Aged mahogany-walnut arched window frame
      ctx.fillStyle = '#382418';
      ctx.beginPath();
      ctx.arc(cx, topY + 24, winW * 0.5, Math.PI, 0);
      ctx.lineTo(wx + winW, topY + winH);
      ctx.lineTo(wx, topY + winH);
      ctx.closePath();
      ctx.fill();

      const paneX = wx + 7;
      const paneY = topY + 24;
      const paneW = winW - 14;
      const paneH = winH - 32;
      const gridCols = 4;
      const gridRows = 5;
      const cellW = paneW / gridCols;
      const cellH = paneH / gridRows;

      // Recessed window opening height & low-roughness capiz shell surface
      stampRectPbr(wx, topY + 12, winW, winH - 12, 0.34, 0.72, 0.9);
      stampRectPbr(paneX, paneY, paneW, paneH, 0.2, 0.28, 0.95);

      // Arched transom fanlight
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, topY + 24, paneW * 0.5, Math.PI, 0);
      ctx.closePath();
      ctx.fillStyle = '#b9ad97';
      ctx.fill();
      ctx.strokeStyle = '#3e2719';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();

      // Authentic weathered translucent oyster-shell capiz squares
      for (let gr = 0; gr < gridRows; gr++) {
        for (let gc = 0; gc < gridCols; gc++) {
          const gx = paneX + gc * cellW;
          const gy = paneY + gr * cellH;
          const tone = 168 + Math.floor((rand() - 0.5) * 32);
          ctx.fillStyle = `rgb(${tone}, ${tone - 9}, ${tone - 22})`;
          ctx.fillRect(gx + 1, gy + 1, cellW - 2, cellH - 2);
          // Subtle warm interior room dimness behind shell
          ctx.fillStyle = rand() > 0.65 ? 'rgba(130, 96, 52, 0.24)' : 'rgba(28, 24, 20, 0.28)';
          ctx.fillRect(gx + 2, gy + 2, cellW - 4, cellH - 4);
        }
      }

      // Dark-wood capiz lattice mullions (slightly proud of shell panes)
      ctx.strokeStyle = '#301e13';
      ctx.lineWidth = 2.2;
      ctx.strokeRect(paneX, paneY, paneW, paneH);
      for (let gc = 1; gc < gridCols; gc++) {
        const lx = paneX + gc * cellW;
        ctx.beginPath();
        ctx.moveTo(lx, paneY);
        ctx.lineTo(lx, paneY + paneH);
        ctx.stroke();
        stampRectPbr(lx - 1, paneY, 2.5, paneH, 0.38, 0.7, 0.9);
      }
      for (let gr = 1; gr < gridRows; gr++) {
        const ly = paneY + gr * cellH;
        ctx.beginPath();
        ctx.moveTo(paneX, ly);
        ctx.lineTo(paneX + paneW, ly);
        ctx.stroke();
        stampRectPbr(paneX, ly - 1, paneW, 2.5, 0.38, 0.7, 0.9);
      }

      // Protruding weathered warm limestone window sill + damp underside shadow
      ctx.fillStyle = '#b4a086';
      ctx.fillRect(wx - 10, topY + winH, winW + 20, 10);
      ctx.fillStyle = 'rgba(236, 220, 194, 0.5)';
      ctx.fillRect(wx - 10, topY + winH, winW + 20, 2);
      ctx.fillStyle = 'rgba(64, 52, 38, 0.36)';
      ctx.fillRect(wx - 8, topY + winH + 7, winW + 16, 3);
      stampRectPbr(wx - 10, topY + winH, winW + 20, 10, 0.92, 0.85, 0.95);

      // Recessed dark ventanilla with oxidized wrought-iron balusters
      ctx.fillStyle = '#261d17';
      ctx.fillRect(wx + 2, topY + winH + 10, winW - 4, 24);
      stampRectPbr(wx + 2, topY + winH + 10, winW - 4, 24, 0.16, 0.75, 0.9);
      ctx.fillStyle = '#736c63';
      for (let bx = wx + 8; bx < wx + winW - 6; bx += 11) {
        ctx.fillRect(bx, topY + winH + 12, 4, 20);
        stampRectPbr(bx, topY + winH + 12, 4, 20, 0.7, 0.48, 0.9);
      }
    }
  }

  const albedo = finalizeTexture(canvas, 1, 1, true);
  const maps = generateNormalRoughnessAoFromHeight(height, S, S, 3.2, {
    roughnessField: rough,
    aoStrength: 0.78,
    repeatX: 1,
    repeatY: 1,
  });

  return {
    albedo,
    normal: maps.normal,
    roughness: maps.roughness,
    ao: maps.ao,
  };
}

// ============================================================================
// 5. PIER TIMBER PBR SET (512x512) — Weathered Dark Tropical Hardwood Planks
// ============================================================================

function createPierTimberPbr(): PbrMapSet {
  const S = 512;
  const canvas = makeCanvas(S, S);
  if (!canvas) return { ...EMPTY_PBR };
  const ctx = canvas.getContext('2d');
  if (!ctx) return { ...EMPTY_PBR };

  const fbmGrain = buildTileableFbmField(S, S, 2, 16, 4, 6101, 0.56);
  const fbmBleach = buildTileableFbmField(S, S, 4, 4, 3, 6211, 0.52);

  const height = new Float32Array(S * S);
  const rough = new Float32Array(S * S);
  const img = ctx.createImageData(S, S);
  const data = img.data;

  const plankCount = 8;
  const plankH = S / plankCount; // 64px per plank
  const rand = createPrng(6337);

  // Per-plank wood characteristics
  const plankTone = new Float32Array(plankCount);
  const plankBleach = new Float32Array(plankCount);
  const plankButtX = new Float32Array(plankCount);
  const plankKnotX = new Float32Array(plankCount);
  const plankKnotY = new Float32Array(plankCount);

  for (let p = 0; p < plankCount; p++) {
    plankTone[p] = (rand() - 0.5) * 18;
    plankBleach[p] = 0.25 + rand() * 0.45;
    plankButtX[p] = Math.floor(((p * 173 + 92 + rand() * 54) % (S - 80)) + 40);
    plankKnotX[p] = 48 + rand() * (S - 96);
    plankKnotY[p] = 18 + rand() * (plankH - 36);
  }

  for (let y = 0; y < S; y++) {
    const rowOff = y * S;
    const plankIdx = Math.min(plankCount - 1, Math.floor(y / plankH));
    const localY = y - plankIdx * plankH;
    const distGapY = Math.min(localY, plankH - 1 - localY);
    // Subtle cupped plank profile (slightly domed in middle, beveled at edges)
    const plankCup = Math.sin((localY / plankH) * Math.PI);

    const buttX = plankButtX[plankIdx];
    const knotX = plankKnotX[plankIdx];
    const knotY = plankKnotY[plankIdx];
    const toneShift = plankTone[plankIdx];
    const bleachAmt = plankBleach[plankIdx];

    for (let x = 0; x < S; x++) {
      const idx = rowOff + x;
      const micro = hashFastPixel(x, y, 6449);

      // Seamlessly tileable anisotropic horizontal wood grain sampling
      const grainX = (x + plankIdx * 97) % S;
      const grainY = (y + plankIdx * 37) % S;
      const gSample = fbmGrain[grainY * S + grainX];
      const bleachN = fbmBleach[idx];

      // Knot swirl distortion
      const kdx = (x - knotX) * 0.35;
      const kdy = localY - knotY;
      const kDist = Math.sqrt(kdx * kdx + kdy * kdy);
      const knotPull = kDist < 18 ? (1 - kDist / 18) * 3.4 : 0;

      // Growth rings & weathered hardwood fiber streaks
      const ringPhase = (localY * 0.42 + gSample * 11.5 + knotPull) * Math.PI * 0.35;
      const fiber = Math.sin(ringPhase) * 0.5 + 0.5;
      const fineFiber = Math.sin(localY * 1.9 + gSample * 18) * 0.5 + 0.5;

      // Check gap between planks (horizontal) and butt end-joint (vertical)
      let distButt = Math.abs(x - buttX);
      if (distButt > S * 0.5) distButt = S - distButt;

      let r: number;
      let g: number;
      let b: number;
      let hVal: number;
      let rVal: number;

      if (distGapY < 2.5 || distButt < 1.8) {
        // Deep dark drainage gap between pier planks
        r = 18 + micro * 8;
        g = 16 + micro * 7;
        b = 14 + micro * 6;
        hVal = 0.04;
        rVal = 0.96;
      } else {
        const edgeBevel = Math.min(
          smoothstep01((distGapY - 2.5) / 4.5),
          smoothstep01((distButt - 1.8) / 3.5),
        );

        // Dark weathered tropical yakal/molave hardwood base (#3e332a) -> sun-bleached driftwood silver (#6b6359)
        const sunSilver = smoothstep01((bleachN + fiber * 0.35 - 0.42) * 1.8) * bleachAmt;
        const darkR = 56 + toneShift + fiber * 22 + fineFiber * 8;
        const darkG = 46 + toneShift * 0.9 + fiber * 19 + fineFiber * 7;
        const darkB = 37 + toneShift * 0.8 + fiber * 15 + fineFiber * 6;

        r = lerp(darkR, 108 + toneShift * 0.5 + fiber * 18, sunSilver);
        g = lerp(darkG, 101 + toneShift * 0.5 + fiber * 17, sunSilver);
        b = lerp(darkB, 92 + toneShift * 0.4 + fiber * 15, sunSilver);

        // Dark wood knot core
        if (kDist < 10) {
          const kf = smoothstep01(1 - kDist / 10);
          r = lerp(r, 32, kf * 0.75);
          g = lerp(g, 25, kf * 0.75);
          b = lerp(b, 20, kf * 0.75);
        }

        // Subtle coastal salt/algae tint near damp plank gaps
        if (distGapY < 10 && bleachN > 0.52) {
          const algae = (1 - distGapY / 10) * (bleachN - 0.52) * 1.1;
          r = lerp(r, 44, algae);
          g = lerp(g, 56, algae);
          b = lerp(b, 38, algae);
        }

        // Height: cupped plank + raised fibrous grain ridges + matte sun-dried hardwood roughness
        hVal = lerp(
          0.22,
          0.56 + plankCup * 0.12 + fiber * 0.13 + fineFiber * 0.05 + (micro - 0.5) * 0.04,
          edgeBevel,
        );
        rVal = lerp(0.94, 0.83 + (1 - fiber) * 0.11 + sunSilver * 0.04, edgeBevel);

        // Galvanized/rusted iron nail heads in pairs flanking butt joints & mid-span joists
        const nailXList = [
          (buttX - 11 + S) % S,
          (buttX + 11) % S,
          (buttX + 256) % S,
        ];
        const nailYList = [16, plankH - 16];

        for (let nxI = 0; nxI < nailXList.length; nxI++) {
          let ndx = Math.abs(x - nailXList[nxI]);
          if (ndx > S * 0.5) ndx = S - ndx;
          if (ndx > 12) continue;
          for (let nyI = 0; nyI < nailYList.length; nyI++) {
            const ndy = localY - nailYList[nyI];
            const nDist = Math.sqrt(ndx * ndx + ndy * ndy);
            if (nDist < 11) {
              // Subtle rust-bleed halo around corroded nail head
              const rustHalo = smoothstep01(1 - nDist / 11) * 0.42;
              r = lerp(r, 78, rustHalo);
              g = lerp(g, 46, rustHalo);
              b = lerp(b, 30, rustHalo);
            }
            if (nDist < 4.2) {
              // Recessed dimple ring + oxidized iron bolt head
              if (nDist > 2.9) {
                hVal = 0.34;
                r *= 0.65;
                g *= 0.65;
                b *= 0.65;
              } else {
                hVal = 0.84 - (nDist / 2.9) * 0.12;
                r = 74 + micro * 16;
                g = 68 + micro * 14;
                b = 64 + micro * 12;
                rVal = 0.56;
              }
            }
          }
        }
      }

      height[idx] = clamp01(hVal);
      rough[idx] = clamp01(rVal);

      const p = idx * 4;
      data[p] = clampByte(r);
      data[p + 1] = clampByte(g);
      data[p + 2] = clampByte(b);
      data[p + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);

  const albedo = finalizeTexture(canvas, 1, 1, true);
  const maps = generateNormalRoughnessAoFromHeight(height, S, S, 2.7, {
    roughnessField: rough,
    aoStrength: 0.8,
    repeatX: 1,
    repeatY: 1,
  });

  return {
    albedo,
    normal: maps.normal,
    roughness: maps.roughness,
    ao: maps.ao,
  };
}

// ============================================================================
// 6. CBD GLASS PBR SET (512x512, repeat 2x4) + EMISSIVE MAP
// ============================================================================

function createCbdGlassPbrAndEmissive(): {
  pbr: PbrMapSet;
  emissive: THREE.CanvasTexture | null;
} {
  const S = 512;
  const cA = makeCanvas(S, S);
  const cE = makeCanvas(S, S);
  if (!cA || !cE) return { pbr: { ...EMPTY_PBR }, emissive: null };
  const ctxA = cA.getContext('2d');
  const ctxE = cE.getContext('2d');
  if (!ctxA || !ctxE) return { pbr: { ...EMPTY_PBR }, emissive: null };

  const height = new Float32Array(S * S);
  const rough = new Float32Array(S * S);
  const fbmGlassWarp = buildTileableFbmField(S, S, 4, 4, 2, 2027, 0.5);

  // Fill mullion aluminum frame defaults
  height.fill(0.9);
  rough.fill(0.35);

  // Dark anodized brushed aluminum curtain-wall base
  ctxA.fillStyle = '#20262e';
  ctxA.fillRect(0, 0, S, S);
  ctxE.fillStyle = '#000000';
  ctxE.fillRect(0, 0, S, S);

  const cols = 8;
  const rows = 12;
  const cw = S / cols;
  const ch = S / rows;
  const rand = createPrng(2026);

  for (let r = 0; r < rows; r++) {
    const isMechanicalFloor = r === 5 || r === 11;
    const isSkyLobby = r === 2 || r === 8;
    const floorActivity = isSkyLobby ? 0.74 : rand() > 0.3 ? 0.46 : 0.18;
    const floorWarmBias = isSkyLobby ? 0.82 : rand() > 0.42 ? 0.66 : 0.34;

    for (let c = 0; c < cols; c++) {
      const px = Math.round(c * cw + 4);
      const py = Math.round(r * ch + 5);
      const pw = Math.round(cw - 8);
      const ph = Math.round(ch - 10);

      if (isMechanicalFloor) {
        // Dark architectural ventilation louvers
        ctxA.fillStyle = '#181e26';
        ctxA.fillRect(px, py, pw, ph);
        ctxA.fillStyle = '#2b333f';
        for (let ly = py + 3; ly < py + ph - 2; ly += 5) {
          ctxA.fillRect(px + 1, ly, pw - 2, 2);
        }
        const yMax = Math.min(S, py + ph);
        const xMax = Math.min(S, px + pw);
        for (let yy = Math.max(0, py); yy < yMax; yy++) {
          const rowOff = yy * S;
          const slat = (yy - py) % 5 < 2 ? 0.76 : 0.32;
          for (let xx = Math.max(0, px); xx < xMax; xx++) {
            height[rowOff + xx] = slat;
            rough[rowOff + xx] = 0.48;
          }
        }
        continue;
      }

      // Smoked Makati/BGC architectural low-E glass (deep slate-blue/bronze, NO bright pastel cyan!)
      const tint = rand();
      const glassGrad = ctxA.createLinearGradient(px, py, px, py + ph);
      if (tint > 0.62) {
        glassGrad.addColorStop(0, '#334656');
        glassGrad.addColorStop(0.55, '#1e2c38');
        glassGrad.addColorStop(1, '#141e28');
      } else if (tint > 0.28) {
        glassGrad.addColorStop(0, '#2c3d4c');
        glassGrad.addColorStop(0.55, '#1a2632');
        glassGrad.addColorStop(1, '#121b24');
      } else {
        glassGrad.addColorStop(0, '#38444e');
        glassGrad.addColorStop(0.5, '#222c34');
        glassGrad.addColorStop(1, '#161e25');
      }
      ctxA.fillStyle = glassGrad;
      ctxA.fillRect(px, py, pw, ph);

      // Subtle architectural blind / spandrel shadow variation behind glass
      const blindStyle = rand();
      const blindDrop = blindStyle > 0.62 ? 0.22 + rand() * 0.36 : 0;
      const hasVerticalDrape = blindStyle < 0.25;
      if (blindDrop > 0) {
        ctxA.fillStyle = 'rgba(14, 18, 24, 0.32)';
        ctxA.fillRect(px, py, pw, ph * blindDrop);
        ctxA.fillStyle = 'rgba(180, 190, 200, 0.09)';
        for (let by = py + 3; by < py + ph * blindDrop; by += 4) {
          ctxA.fillRect(px + 1, by, pw - 2, 1);
        }
      } else if (hasVerticalDrape) {
        const sideW = pw * (0.2 + rand() * 0.16);
        ctxA.fillStyle = 'rgba(16, 20, 26, 0.34)';
        ctxA.fillRect(px, py, sideW, ph);
        ctxA.fillRect(px + pw - sideW * 0.7, py, sideW * 0.7, ph);
      }

      // Thin structural sub-mullion center bar
      const midX = Math.round(px + pw * 0.5);
      ctxA.fillStyle = 'rgba(20, 25, 32, 0.72)';
      ctxA.fillRect(midX - 1, py, 2, ph);

      // Stamp recessed mirror-smooth glass height & ~0.08 roughness (with subtle architectural oil-canning wave)
      const paneWarpPhase = (c * 1.7 + r * 2.3) * 0.9;
      const yMax = Math.min(S, py + ph);
      const xMax = Math.min(S, px + pw);
      for (let yy = Math.max(0, py); yy < yMax; yy++) {
        const rowOff = yy * S;
        const vy = (yy - py) / Math.max(1, ph);
        for (let xx = Math.max(0, px); xx < xMax; xx++) {
          const vx = (xx - px) / Math.max(1, pw);
          const isSubMullion = Math.abs(xx - midX) <= 1;
          if (isSubMullion) {
            height[rowOff + xx] = 0.72;
            rough[rowOff + xx] = 0.34;
          } else {
            // Subtle bowed glass pane distortion (authentic skyscraper sky reflection wave!)
            const bow = Math.sin(vx * Math.PI) * Math.sin(vy * Math.PI) * 0.022;
            const warp = (fbmGlassWarp[rowOff + xx] - 0.5) * 0.018 * Math.cos(paneWarpPhase);
            height[rowOff + xx] = 0.24 + bow + warp;
            rough[rowOff + xx] = 0.075 + fbmGlassWarp[rowOff + xx] * 0.025;
          }
        }
      }

      // Emissive warm tungsten / cool executive LED office illumination
      if (rand() < floorActivity) {
        const isWarm = rand() < floorWarmBias;
        const intensity = (isSkyLobby ? 0.74 : 0.38) + rand() * 0.45;
        const eGrad = ctxE.createLinearGradient(px, py, px, py + ph);
        if (isWarm) {
          eGrad.addColorStop(0, '#ffe8ba');
          eGrad.addColorStop(0.55, '#dfa85b');
          eGrad.addColorStop(1, '#8c5d2a');
        } else {
          eGrad.addColorStop(0, '#d8ebfa');
          eGrad.addColorStop(0.6, '#8bb5d1');
          eGrad.addColorStop(1, '#4c6d87');
        }
        ctxE.save();
        ctxE.globalAlpha = intensity;
        ctxE.fillStyle = eGrad;
        ctxE.fillRect(px + 2, py + 2, pw - 4, ph - 4);

        // Recessed ceiling troffer light strip
        ctxE.fillStyle = 'rgba(255, 252, 240, 0.52)';
        ctxE.fillRect(px + 4, py + 3, pw - 8, 2.5);
        // Desk/sill dark silhouette at bottom
        ctxE.fillStyle = 'rgba(12, 16, 22, 0.46)';
        ctxE.fillRect(px + 2, py + ph - 7, pw - 4, 5);

        if (blindDrop > 0) {
          ctxE.fillStyle = 'rgba(0, 0, 0, 0.66)';
          ctxE.fillRect(px + 2, py + 2, pw - 4, (ph - 4) * blindDrop);
        } else if (hasVerticalDrape) {
          ctxE.fillStyle = 'rgba(0, 0, 0, 0.58)';
          ctxE.fillRect(px + 2, py + 2, pw * 0.26, ph - 4);
        }
        if (rand() > 0.55) {
          ctxE.fillStyle = 'rgba(0, 0, 0, 0.38)';
          ctxE.fillRect(midX - 1, py + 2, 2.5, ph - 4);
        }
        ctxE.restore();
      }
    }
  }

  // Brushed aluminum horizontal spandrel beams & vertical structural mullions
  for (let r = 0; r <= rows; r++) {
    const sy = Math.round(r * ch);
    ctxA.fillStyle = '#1b2028';
    ctxA.fillRect(0, sy - 3, S, 7);
    ctxA.fillStyle = 'rgba(154, 170, 184, 0.24)';
    ctxA.fillRect(0, sy + 3, S, 1.5);
  }
  for (let c = 0; c <= cols; c++) {
    const sx = Math.round(c * cw);
    ctxA.fillStyle = '#1e242c';
    ctxA.fillRect(sx - 2, 0, 5, S);
    ctxA.fillStyle = 'rgba(170, 184, 198, 0.2)';
    ctxA.fillRect(sx + 2, 0, 1, S);
  }

  // Add fine brushed aluminum roughness micro-variation on mullions (~0.32 - 0.39)
  for (let y = 0; y < S; y++) {
    const rowOff = y * S;
    for (let x = 0; x < S; x++) {
      if (height[rowOff + x] > 0.8) {
        const brush = (hashFastPixel(x >> 2, y, 2099) - 0.5) * 0.06;
        rough[rowOff + x] = clamp01(0.35 + brush);
      }
    }
  }

  const albedo = finalizeTexture(cA, 2, 4, true);
  const emissive = finalizeTexture(cE, 2, 4, true);
  const maps = generateNormalRoughnessAoFromHeight(height, S, S, 2.5, {
    roughnessField: rough,
    aoStrength: 0.62,
    repeatX: 2,
    repeatY: 4,
  });

  return {
    pbr: {
      albedo,
      normal: maps.normal,
      roughness: maps.roughness,
      ao: maps.ao,
    },
    emissive,
  };
}

// ============================================================================
// 7. CBD ROOM ATLAS (512x512, 4x4 Grid) — TSL 3D Interior Parallax Mapping
// ============================================================================

type RoomArchetype = 'exec_office' | 'open_bpo' | 'condo_living' | 'conference' | 'dim_office';

function createCbdRoomAtlas(): THREE.CanvasTexture | null {
  const S = 512;
  const GRID = 4;
  const CELL = S / GRID; // 128x128 per interior room
  const canvas = makeCanvas(S, S);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#090c11';
  ctx.fillRect(0, 0, S, S);

  const archetypes: RoomArchetype[] = [
    'exec_office',
    'open_bpo',
    'condo_living',
    'conference',
    'open_bpo',
    'dim_office',
    'exec_office',
    'condo_living',
    'conference',
    'condo_living',
    'dim_office',
    'open_bpo',
    'exec_office',
    'open_bpo',
    'dim_office',
    'condo_living',
  ];

  const rand = createPrng(8842);

  for (let row = 0; row < GRID; row++) {
    for (let col = 0; col < GRID; col++) {
      const cellIdx = row * GRID + col;
      const type = archetypes[cellIdx];
      const ox = col * CELL;
      const oy = row * CELL;

      ctx.save();
      ctx.beginPath();
      ctx.rect(ox + 1, oy + 1, CELL - 2, CELL - 2);
      ctx.clip();

      const isDim = type === 'dim_office';
      const isWarm =
        type === 'condo_living' || type === 'exec_office' || (type === 'conference' && rand() > 0.35);

      // Perspective box interior base: back wall, shaded left/right side walls, ceiling, floor
      const ceilH = 22;
      const floorY = 98;
      const sideW = 16;

      // Back wall gradient illuminated from ceiling lights
      const wallG = ctx.createLinearGradient(ox, oy + ceilH, ox, oy + floorY);
      if (isDim) {
        wallG.addColorStop(0, '#18202c');
        wallG.addColorStop(1, '#0e131b');
      } else if (isWarm) {
        wallG.addColorStop(0, '#cbb38f');
        wallG.addColorStop(0.55, '#967c5c');
        wallG.addColorStop(1, '#584736');
      } else {
        wallG.addColorStop(0, '#bfd0df');
        wallG.addColorStop(0.55, '#8094a8');
        wallG.addColorStop(1, '#435262');
      }
      ctx.fillStyle = wallG;
      ctx.fillRect(ox + sideW, oy + ceilH, CELL - sideW * 2, floorY - ceilH);

      // Shaded perspective side walls (gives convincing 3D interior room box depth!)
      const leftWallG = ctx.createLinearGradient(ox, oy, ox + sideW, oy);
      leftWallG.addColorStop(0, isDim ? '#090c11' : isWarm ? '#3a2d22' : '#26313d');
      leftWallG.addColorStop(1, isDim ? '#121822' : isWarm ? '#6e5841' : '#58697a');
      ctx.fillStyle = leftWallG;
      ctx.fillRect(ox, oy + ceilH, sideW, floorY - ceilH);

      const rightWallG = ctx.createLinearGradient(ox + CELL - sideW, oy, ox + CELL, oy);
      rightWallG.addColorStop(0, isDim ? '#121822' : isWarm ? '#6e5841' : '#58697a');
      rightWallG.addColorStop(1, isDim ? '#090c11' : isWarm ? '#3a2d22' : '#26313d');
      ctx.fillStyle = rightWallG;
      ctx.fillRect(ox + CELL - sideW, oy + ceilH, sideW, floorY - ceilH);

      // Ceiling plane + recessed LED troffer lights
      ctx.fillStyle = isDim ? '#0f141c' : isWarm ? '#6d5e4c' : '#5e6d7d';
      ctx.fillRect(ox, oy, CELL, ceilH);
      if (!isDim) {
        const lightColor = isWarm ? '#fff0cf' : '#e6f4ff';
        const glowColor = isWarm ? 'rgba(255, 224, 158, 0.35)' : 'rgba(200, 232, 255, 0.32)';
        // Glowing ceiling troffer fixtures
        for (const lx of [ox + 26, ox + 74]) {
          ctx.fillStyle = glowColor;
          ctx.fillRect(lx - 4, oy + 5, 34, 14);
          ctx.fillStyle = lightColor;
          ctx.fillRect(lx, oy + 8, 26, 6);
        }
        // Soft overhead downlight cone on back wall
        const coneG = ctx.createRadialGradient(
          ox + CELL * 0.5,
          oy + ceilH + 4,
          6,
          ox + CELL * 0.5,
          oy + ceilH + 26,
          60,
        );
        coneG.addColorStop(0, isWarm ? 'rgba(255, 234, 185, 0.42)' : 'rgba(220, 240, 255, 0.35)');
        coneG.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = coneG;
        ctx.fillRect(ox + sideW, oy + ceilH, CELL - sideW * 2, floorY - ceilH);
      }

      // Floor plane catching subtle light bounce
      const floorG = ctx.createLinearGradient(ox, oy + floorY, ox, oy + CELL);
      floorG.addColorStop(0, isDim ? '#0c1016' : isWarm ? '#453527' : '#2f3944');
      floorG.addColorStop(1, isDim ? '#06080c' : isWarm ? '#211912' : '#181e26');
      ctx.fillStyle = floorG;
      ctx.fillRect(ox, oy + floorY, CELL, CELL - floorY);

      // Room-specific interior architectural & furniture details
      if (type === 'exec_office') {
        // Warm wood wall paneling & bookshelf
        ctx.fillStyle = '#473020';
        ctx.fillRect(ox + 20, oy + 32, 34, 62);
        ctx.fillStyle = '#2e1e14';
        for (let sy = oy + 40; sy < oy + 90; sy += 12) {
          ctx.fillRect(ox + 23, sy, 28, 3);
        }
        // Framed abstract artwork on back wall
        ctx.fillStyle = '#251d18';
        ctx.fillRect(ox + 64, oy + 38, 34, 24);
        ctx.fillStyle = '#b48a54';
        ctx.fillRect(ox + 67, oy + 41, 28, 18);

        // Executive desk + glowing warm brass desk lamp
        ctx.fillStyle = '#231914';
        ctx.fillRect(ox + 26, oy + 84, 76, 18);
        const lampG = ctx.createRadialGradient(ox + 88, oy + 72, 2, ox + 88, oy + 76, 26);
        lampG.addColorStop(0, 'rgba(255, 232, 165, 0.95)');
        lampG.addColorStop(0.45, 'rgba(255, 190, 96, 0.38)');
        lampG.addColorStop(1, 'rgba(255, 180, 80, 0)');
        ctx.fillStyle = lampG;
        ctx.fillRect(ox + 60, oy + 48, 52, 48);
        ctx.fillStyle = '#ffeab0';
        ctx.fillRect(ox + 84, oy + 70, 9, 6);
        ctx.fillStyle = '#181310';
        ctx.fillRect(ox + 87, oy + 76, 3, 8);
      } else if (type === 'open_bpo') {
        // Glass office partition & glowing whiteboard
        ctx.fillStyle = 'rgba(225, 238, 248, 0.24)';
        ctx.fillRect(ox + 22, oy + 34, 38, 44);
        ctx.fillStyle = '#cddbe6';
        ctx.fillRect(ox + 68, oy + 38, 34, 22);

        // Cubicle desks + glowing dual monitor screens
        ctx.fillStyle = '#1d2530';
        ctx.fillRect(ox + 16, oy + 84, 96, 16);
        for (const mx of [ox + 28, ox + 58, ox + 84]) {
          ctx.fillStyle = '#11161d';
          ctx.fillRect(mx - 1, oy + 69, 18, 12);
          ctx.fillStyle = rand() > 0.35 ? '#8fd8ff' : '#ffd898';
          ctx.fillRect(mx, oy + 70, 16, 10);
          ctx.fillStyle = '#151b23';
          ctx.fillRect(mx + 6, oy + 81, 4, 4);
        }
        // Task chair silhouettes
        ctx.fillStyle = '#141920';
        ctx.fillRect(ox + 42, oy + 78, 12, 22);
        ctx.fillRect(ox + 76, oy + 80, 11, 20);
      } else if (type === 'condo_living') {
        // Warm residential pendant + floor lamp + modern sofa silhouette + sheer curtain
        const floorLampG = ctx.createRadialGradient(ox + 34, oy + 60, 2, ox + 34, oy + 62, 34);
        floorLampG.addColorStop(0, 'rgba(255, 230, 170, 0.92)');
        floorLampG.addColorStop(0.5, 'rgba(245, 178, 92, 0.35)');
        floorLampG.addColorStop(1, 'rgba(245, 178, 92, 0)');
        ctx.fillStyle = floorLampG;
        ctx.fillRect(ox + 8, oy + 30, 56, 66);
        ctx.fillStyle = '#fff0c8';
        ctx.fillRect(ox + 29, oy + 54, 10, 11);
        ctx.fillStyle = '#201812';
        ctx.fillRect(ox + 33, oy + 65, 2, 32);

        // Low sofa + coffee table silhouette
        ctx.fillStyle = '#2e2520';
        ctx.fillRect(ox + 46, oy + 78, 56, 18);
        ctx.fillStyle = '#3f332c';
        ctx.fillRect(ox + 48, oy + 72, 52, 8);

        // Sheer side curtain drape
        ctx.fillStyle = 'rgba(235, 224, 206, 0.25)';
        ctx.fillRect(ox + CELL - 24, oy + 14, 18, 96);
      } else if (type === 'conference') {
        // Large boardroom display screen + linear suspended chandelier + long conference table
        ctx.fillStyle = '#141c26';
        ctx.fillRect(ox + 34, oy + 38, 60, 32);
        ctx.fillStyle = 'rgba(130, 182, 224, 0.32)';
        ctx.fillRect(ox + 37, oy + 41, 54, 26);

        // Suspended linear light bar
        ctx.fillStyle = '#fff3d6';
        ctx.fillRect(ox + 30, oy + 26, 68, 3.5);

        // Conference table + row of chair backs
        ctx.fillStyle = '#26201c';
        ctx.fillRect(ox + 22, oy + 86, 84, 14);
        ctx.fillStyle = 'rgba(255, 240, 210, 0.16)';
        ctx.fillRect(ox + 28, oy + 87, 72, 2);
        ctx.fillStyle = '#15181e';
        for (const chX of [ox + 28, ox + 48, ox + 68, ox + 88]) {
          ctx.fillRect(chX, oy + 78, 10, 18);
        }
      } else {
        // Dim after-hours office: faint green exit sign or standby monitor LED
        ctx.fillStyle = '#121822';
        ctx.fillRect(ox + 24, oy + 84, 80, 16);
        if (rand() > 0.4) {
          ctx.fillStyle = 'rgba(84, 210, 150, 0.55)';
          ctx.fillRect(ox + 56, oy + 28, 14, 5);
        } else {
          ctx.fillStyle = 'rgba(110, 165, 225, 0.42)';
          ctx.fillRect(ox + 44, oy + 72, 16, 9);
        }
      }

      // Optional partially lowered venetian blinds on select rooms
      if (rand() > 0.58) {
        const dropH = 18 + Math.floor(rand() * 28);
        ctx.fillStyle = 'rgba(16, 20, 26, 0.52)';
        ctx.fillRect(ox, oy, CELL, dropH);
        ctx.fillStyle = 'rgba(210, 218, 226, 0.14)';
        for (let by = oy + 3; by < oy + dropH; by += 4) {
          ctx.fillRect(ox + 2, by, CELL - 4, 1);
        }
      }

      // Subtle dark interior perimeter frame to guarantee zero mipmap bleed across atlas cells
      ctx.strokeStyle = 'rgba(8, 11, 16, 0.85)';
      ctx.lineWidth = 3;
      ctx.strokeRect(ox + 1.5, oy + 1.5, CELL - 3, CELL - 3);
      ctx.restore();
    }
  }

  return finalizeTexture(canvas, 1, 1, true, 4);
}

// ============================================================================
// 8. JEEPNEY LIVERIES (3 x 1024x256) — Weathered Chrome & Airbrushed Sarao Art
// ============================================================================

interface JeepneyLiveryConfig {
  topColor: string;
  midColor: string;
  lowColor: string;
  waveA: string;
  waveB: string;
  accentLine: string;
  route: string;
  subRoute: string;
  plateCode: string;
  motif: 'flames' | 'waves' | 'sunburst';
  seed: number;
}

function createJeepneyLivery(cfg: JeepneyLiveryConfig): THREE.CanvasTexture | null {
  const W = 1024;
  const H = 256;
  const canvas = makeCanvas(W, H);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Deep automotive metallic lacquer base coat (realistic rich pigments, never pastel)
  const baseGrad = ctx.createLinearGradient(0, 0, 0, H);
  baseGrad.addColorStop(0, cfg.topColor);
  baseGrad.addColorStop(0.54, cfg.midColor);
  baseGrad.addColorStop(0.8, cfg.lowColor);
  baseGrad.addColorStop(1, '#15181e');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, W, H);

  // Subtle metallic automotive clearcoat horizon reflection band
  const sheen = ctx.createLinearGradient(0, 18, 0, 98);
  sheen.addColorStop(0, 'rgba(255, 250, 240, 0.16)');
  sheen.addColorStop(0.55, 'rgba(255, 248, 236, 0.04)');
  sheen.addColorStop(1, 'rgba(0, 0, 0, 0.12)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 18, W, 80);

  // Brushed stainless-steel Sarao lower side skirt panel
  const steelGrad = ctx.createLinearGradient(0, 178, 0, H - 16);
  steelGrad.addColorStop(0, '#788492');
  steelGrad.addColorStop(0.28, '#c9d2dc');
  steelGrad.addColorStop(0.62, '#697482');
  steelGrad.addColorStop(1, '#363d46');
  ctx.fillStyle = steelGrad;
  ctx.fillRect(0, 182, W, 56);

  // Fine stamped diamond-plate tread pattern on stainless steel lower flank
  ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
  for (let y = 188; y < 232; y += 10) {
    for (let x = (y % 20 === 8 ? 6 : 16); x < W; x += 20) {
      ctx.fillRect(x, y, 6, 2);
    }
  }

  // Sweeping airbrushed Filipino folk-art ribbon across the painted mid-body
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, 142);
  ctx.bezierCurveTo(180, 108, 345, 186, 562, 138);
  ctx.bezierCurveTo(735, 98, 865, 162, W, 118);
  ctx.lineTo(W, 174);
  ctx.bezierCurveTo(855, 206, 712, 146, 542, 182);
  ctx.bezierCurveTo(332, 224, 176, 154, 0, 186);
  ctx.closePath();
  ctx.fillStyle = cfg.waveA;
  ctx.fill();
  ctx.strokeStyle = '#e8dfc9';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Secondary metallic gold/accent ribbon
  ctx.beginPath();
  ctx.moveTo(0, 168);
  ctx.bezierCurveTo(210, 138, 370, 206, 592, 162);
  ctx.bezierCurveTo(765, 126, 882, 180, W, 146);
  ctx.lineTo(W, 184);
  ctx.bezierCurveTo(875, 210, 745, 164, 575, 192);
  ctx.bezierCurveTo(355, 228, 195, 170, 0, 194);
  ctx.closePath();
  ctx.fillStyle = cfg.waveB;
  ctx.fill();
  ctx.restore();

  // Front-flank airbrushed Sarao/Francisco folk motif
  ctx.save();
  if (cfg.motif === 'flames' || cfg.motif === 'sunburst') {
    for (let i = 0; i < 4; i++) {
      const yBase = 48 + i * 22;
      const len = 178 - i * 20;
      const fGrad = ctx.createLinearGradient(14, yBase, len, yBase);
      fGrad.addColorStop(0, i % 2 === 0 ? cfg.accentLine : '#e2b14a');
      fGrad.addColorStop(1, 'rgba(220, 140, 42, 0.25)');
      ctx.beginPath();
      ctx.moveTo(14, yBase);
      ctx.quadraticCurveTo(len * 0.55, yBase - 16, len, yBase - 3);
      ctx.quadraticCurveTo(len * 0.55, yBase + 7, 14, yBase + 13);
      ctx.closePath();
      ctx.fillStyle = fGrad;
      ctx.fill();
      ctx.strokeStyle = 'rgba(240, 232, 212, 0.72)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
  } else {
    ctx.strokeStyle = '#dfd4be';
    ctx.lineWidth = 3;
    for (let i = 0; i < 3; i++) {
      const cx = 62 + i * 46;
      const cy = 92 + (i % 2) * 14;
      ctx.beginPath();
      ctx.arc(cx, cy, 20, Math.PI * 0.75, Math.PI * 2.15);
      ctx.stroke();
    }
  }
  ctx.restore();

  // Stamped sheet-metal body panel seams & side louver vents
  ctx.save();
  ctx.strokeStyle = 'rgba(14, 17, 22, 0.52)';
  ctx.lineWidth = 2;
  for (const sx of [248, 512, 774]) {
    ctx.beginPath();
    ctx.moveTo(sx, 18);
    ctx.lineTo(sx, H - 18);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.beginPath();
    ctx.moveTo(sx + 2, 18);
    ctx.lineTo(sx + 2, H - 18);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(14, 17, 22, 0.52)';
  }
  // Pressed chrome engine louvers
  for (let l = 0; l < 6; l++) {
    ctx.fillStyle = 'rgba(12, 15, 20, 0.72)';
    ctx.fillRect(788 + l * 10, 188, 4, 30);
    ctx.fillStyle = 'rgba(225, 232, 240, 0.5)';
    ctx.fillRect(790 + l * 10, 188, 2, 30);
  }
  ctx.restore();

  // Airbrushed Filipino jeepney calligraphy route banner
  ctx.save();
  const textX = 208;
  const textY = 96;
  ctx.font = 'italic 900 56px Georgia, Impact, "Arial Black", serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  ctx.fillStyle = 'rgba(10, 12, 16, 0.88)';
  ctx.fillText(cfg.route, textX + 5, textY + 5);

  ctx.strokeStyle = '#9c7026';
  ctx.lineWidth = 5.5;
  ctx.lineJoin = 'round';
  ctx.strokeText(cfg.route, textX, textY);

  const letterGrad = ctx.createLinearGradient(0, textY - 26, 0, textY + 24);
  letterGrad.addColorStop(0, '#f7f3e8');
  letterGrad.addColorStop(0.55, '#dfd3b7');
  letterGrad.addColorStop(1, '#c89b44');
  ctx.fillStyle = letterGrad;
  ctx.fillText(cfg.route, textX, textY);

  // Sub-route metal plate + LTFRB franchise stencil
  ctx.font = '800 17px "Trebuchet MS", Arial, sans-serif';
  ctx.fillStyle = '#151920';
  drawRoundedRectPath(ctx, textX, textY + 32, 294, 25, 6);
  ctx.fill();
  ctx.strokeStyle = '#c8a052';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.fillStyle = '#e7decb';
  ctx.fillText(cfg.subRoute, textX + 14, textY + 45);

  // Authentic stenciled LTFRB body code on lower stainless panel
  ctx.font = '700 13px "Courier New", monospace';
  ctx.fillStyle = 'rgba(24, 28, 34, 0.78)';
  ctx.fillText(cfg.plateCode, 540, 204);
  ctx.restore();

  // Philippine 8-ray sunburst medallion
  drawPhilippineSunMedallion(ctx, 908, 98, 52, cfg.waveA, '#ddb04e');

  // Weathered chrome molding rails top & bottom
  drawWeatheredChromeStrip(ctx, W, 6, 12, 26, cfg.seed + 11);
  drawWeatheredChromeStrip(ctx, W, 174, 10, 30, cfg.seed + 23);
  drawWeatheredChromeStrip(ctx, W, H - 24, 12, 24, cfg.seed + 37);

  // Realistic Manila road grime, soot & mud splatter along lower rocker panel
  drawWeatheringGrimeBand(ctx, W, H, 54, cfg.seed + 71, 0.68);

  // Fine paint micro-scratches & road-wear patina
  const rand = createPrng(cfg.seed + 99);
  ctx.strokeStyle = 'rgba(235, 230, 220, 0.11)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 42; i++) {
    const sx = rand() * W;
    const sy = 24 + rand() * (H - 48);
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + 10 + rand() * 34, sy + (rand() - 0.5) * 3);
    ctx.stroke();
  }

  ctx.fillStyle = '#121419';
  ctx.fillRect(0, H - 10, W, 10);

  return finalizeTexture(canvas, 1, 1, true);
}

// ============================================================================
// 9. JEEPNEY SIGNBOARD (1024x224) — Backlit Acrylic Metro Manila Route Sign
// ============================================================================

function createJeepneySignboard(): THREE.CanvasTexture | null {
  const W = 1024;
  const H = 224;
  const canvas = makeCanvas(W, H);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Dark anodized aluminum housing + smoky backlit acrylic diffuser
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#0b0f16');
  bg.addColorStop(0.5, '#131924');
  bg.addColorStop(1, '#090d13');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Uneven fluorescent backlight tube falloff behind acrylic
  const glow = ctx.createRadialGradient(W * 0.5, H * 0.5, 24, W * 0.5, H * 0.5, W * 0.48);
  glow.addColorStop(0, 'rgba(255, 212, 128, 0.28)');
  glow.addColorStop(0.6, 'rgba(218, 138, 72, 0.1)');
  glow.addColorStop(1, 'rgba(10, 14, 20, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // Subtle LED/acrylic diffuser grid
  ctx.fillStyle = 'rgba(255, 244, 218, 0.045)';
  for (let y = 18; y < H - 18; y += 10) {
    for (let x = 18; x < W - 18; x += 12) {
      ctx.fillRect(x, y, 2, 2);
    }
  }

  // Brushed aluminum outer frame & inner amber neon trim
  ctx.strokeStyle = '#4e5866';
  ctx.lineWidth = 12;
  drawRoundedRectPath(ctx, 8, 8, W - 16, H - 16, 14);
  ctx.stroke();

  ctx.strokeStyle = '#d99f3c';
  ctx.lineWidth = 4;
  drawRoundedRectPath(ctx, 22, 22, W - 44, H - 44, 9);
  ctx.stroke();

  // Corner mounting bolts
  for (const bx of [38, W - 38]) {
    for (const by of [38, H - 38]) {
      ctx.fillStyle = '#6c7785';
      ctx.beginPath();
      ctx.arc(bx, by, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 20px "Trebuchet MS", Arial, sans-serif';
  ctx.fillStyle = '#e07b5c';
  ctx.fillText('METRO MANILA  •  PUJ EXPRESS', W * 0.5, 48);

  // Crisp backlit route typography
  ctx.save();
  ctx.font = '900 68px Impact, "Arial Black", sans-serif';
  ctx.lineWidth = 10;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#06080d';
  ctx.strokeText('ROXAS BLVD • BGC • QUIAPO', W * 0.5, 118);
  ctx.shadowColor = '#f5a93b';
  ctx.shadowBlur = 14;
  const txtG = ctx.createLinearGradient(0, 84, 0, 150);
  txtG.addColorStop(0, '#fffaf0');
  txtG.addColorStop(0.55, '#ffe399');
  txtG.addColorStop(1, '#e0a238');
  ctx.fillStyle = txtG;
  ctx.fillText('ROXAS BLVD • BGC • QUIAPO', W * 0.5, 118);
  ctx.restore();

  ctx.font = '800 19px "Trebuchet MS", Arial, sans-serif';
  ctx.fillStyle = '#9ecfd6';
  ctx.fillText('INTRAMUROS  •  POBLACION  •  SUNSET PIER', W * 0.5, 176);

  // Realistic plexiglass grime & fine road-dust scratches
  const rand = createPrng(3109);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 36; i++) {
    const sx = rand() * W;
    const sy = rand() * H;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + 18 + rand() * 44, sy + (rand() - 0.5) * 14);
    ctx.stroke();
  }

  return finalizeTexture(canvas, 1, 1, true);
}

// ============================================================================
// 10. TRICYCLE SIDECAR (512x512) — Weathered Galvanized Sheet Metal TODA #08
// ============================================================================

function createTricycleSidecar(): THREE.CanvasTexture | null {
  const S = 512;
  const canvas = makeCanvas(S, S);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Weathered sun-baked automotive teal-slate enamel on sheet metal
  const bg = ctx.createLinearGradient(0, 0, 0, S);
  bg.addColorStop(0, '#2e5d66');
  bg.addColorStop(0.45, '#214750');
  bg.addColorStop(0.6, '#18343b');
  bg.addColorStop(1, '#1d2128');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, S, S);

  // Weathered off-white painted center stripe
  ctx.fillStyle = '#d6cbb8';
  ctx.fillRect(0, 232, S, 108);

  // Burnished ochre & weathered brick pinstripes
  ctx.fillStyle = '#b88635';
  ctx.fillRect(0, 218, S, 15);
  ctx.fillStyle = '#a44332';
  ctx.fillRect(0, 338, S, 20);
  ctx.fillStyle = '#cf9e46';
  ctx.fillRect(0, 358, S, 7);

  // Welded sheet-metal vertical panel seams & rust-edge wear
  ctx.strokeStyle = 'rgba(18, 22, 28, 0.55)';
  ctx.lineWidth = 2;
  for (const sx of [168, 344]) {
    ctx.beginPath();
    ctx.moveTo(sx, 22);
    ctx.lineTo(sx, 470);
    ctx.stroke();
  }

  // Weathered chrome-beaded top edge
  drawWeatheredChromeStrip(ctx, S, 8, 14, 24, 901);

  // Painted municipal TODA #08 franchise crest
  ctx.save();
  drawRoundedRectPath(ctx, 56, 44, S - 112, 152, 16);
  ctx.fillStyle = '#151a22';
  ctx.fill();
  ctx.strokeStyle = '#cfa048';
  ctx.lineWidth = 5;
  ctx.stroke();

  drawRoundedRectPath(ctx, 68, 56, S - 136, 128, 10);
  ctx.strokeStyle = '#a84735';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 56px Impact, "Arial Black", sans-serif';
  ctx.fillStyle = '#07090d';
  ctx.fillText('TODA #08', S * 0.5 + 3, 105);
  ctx.fillStyle = '#ebe3d3';
  ctx.fillText('TODA #08', S * 0.5, 102);

  ctx.font = '800 22px "Trebuchet MS", Arial, sans-serif';
  ctx.fillStyle = '#d9ad52';
  ctx.fillText('MAYNILA BAY EXPRESS', S * 0.5, 154);
  ctx.restore();

  // Center weathered stencil text
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 31px Georgia, serif';
  ctx.fillStyle = '#1d2229';
  ctx.fillText('BAYWALK • POBLACION', S * 0.5, 274);
  ctx.font = '700 19px "Trebuchet MS", Arial, sans-serif';
  ctx.fillStyle = '#8f3526';
  ctx.fillText('FRANCHISE NO.  MNL-084', S * 0.5, 312);
  ctx.restore();

  // Scuffed lower dark skirt with reflective amber/black diagonal safety tape
  ctx.fillStyle = '#181c22';
  ctx.fillRect(0, 384, S, 128);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 396, S, 62);
  ctx.clip();
  ctx.fillStyle = '#cfa032';
  for (let x = -80; x < S + 80; x += 52) {
    ctx.beginPath();
    ctx.moveTo(x, 458);
    ctx.lineTo(x + 24, 458);
    ctx.lineTo(x + 56, 396);
    ctx.lineTo(x + 32, 396);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Subtle chipped paint / oxidized rust flecks along lower sheet metal & seams
  const rand = createPrng(909);
  for (let i = 0; i < 110; i++) {
    const rx = rand() * S;
    const ry = 20 + rand() * (S - 40);
    const rw = 2 + rand() * 10;
    const rh = 1.5 + rand() * 4;
    ctx.fillStyle =
      rand() > 0.45
        ? `rgba(104, 56, 34, ${0.14 + rand() * 0.25})`
        : `rgba(182, 188, 194, ${0.08 + rand() * 0.16})`;
    ctx.fillRect(rx, ry, rw, rh);
  }

  drawWeatheredChromeStrip(ctx, S, 472, 16, 28, 912);
  drawWeatheringGrimeBand(ctx, S, S, 88, 919, 0.72);

  return finalizeTexture(canvas, 1, 1, true);
}

// ============================================================================
// 11. PHOTOREALISTIC METRO MANILA BILLBOARDS (5 x 1024x512)
// ============================================================================

type BillboardTheme = 'maynila' | 'tapsilog' | 'bgc' | 'sarisari' | 'ktv';

function createBillboard(
  theme: BillboardTheme,
  kicker: string,
  title: string,
  subtitle: string,
  footer: string,
  isLed: boolean,
): THREE.CanvasTexture | null {
  const W = 1024;
  const H = 512;
  const canvas = makeCanvas(W, H);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const rand = createPrng(title.length * 1319 + (isLed ? 73 : 19));

  if (theme === 'maynila') {
    // Photographic luxury twilight real-estate LED billboard (Manila Bay golden horizon)
    const skyG = ctx.createLinearGradient(0, 0, 0, H);
    skyG.addColorStop(0, '#0f1b2d');
    skyG.addColorStop(0.46, '#2e3e58');
    skyG.addColorStop(0.74, '#9a5a3a');
    skyG.addColorStop(0.86, '#d9984e');
    skyG.addColorStop(1, '#121c2a');
    ctx.fillStyle = skyG;
    ctx.fillRect(0, 0, W, H);

    // Photographic horizon sun bloom + bay water reflection
    const sunG = ctx.createRadialGradient(230, 380, 12, 230, 380, 260);
    sunG.addColorStop(0, 'rgba(255, 236, 178, 0.85)');
    sunG.addColorStop(0.35, 'rgba(232, 146, 70, 0.35)');
    sunG.addColorStop(1, 'rgba(18, 28, 42, 0)');
    ctx.fillStyle = sunG;
    ctx.fillRect(0, 120, 520, 392);

    // Distant twilight tower silhouettes on left third
    ctx.fillStyle = '#0d1420';
    const bldgs = [
      [34, 210, 56, 220],
      [98, 142, 70, 288],
      [176, 184, 52, 246],
      [236, 238, 62, 192],
    ];
    for (const [bx, by, bw, bh] of bldgs) {
      ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = 'rgba(255, 220, 150, 0.55)';
      for (let wy = by + 14; wy < by + bh - 24; wy += 16) {
        if (rand() > 0.35) ctx.fillRect(bx + 8, wy, bw - 16, 3);
      }
      ctx.fillStyle = '#0d1420';
    }
    // Water horizon band with golden shimmer streaks
    ctx.fillStyle = '#101b29';
    ctx.fillRect(0, 404, W, 108);
    ctx.fillStyle = 'rgba(244, 184, 96, 0.34)';
    for (let i = 0; i < 24; i++) {
      const sw = 40 + rand() * 140;
      ctx.fillRect(110 + (rand() - 0.5) * 260, 412 + rand() * 78, sw, 2.5);
    }
  } else if (theme === 'tapsilog') {
    // Rich dark culinary studio vinyl billboard (Poblacion Night Grill)
    const bgG = ctx.createRadialGradient(240, 265, 30, 360, 265, 680);
    bgG.addColorStop(0, '#5a2315');
    bgG.addColorStop(0.5, '#26120e');
    bgG.addColorStop(1, '#110a09');
    ctx.fillStyle = bgG;
    ctx.fillRect(0, 0, W, H);

    // Dramatic studio-lit sizzling cast-iron plate photography cue
    ctx.fillStyle = '#121113';
    ctx.beginPath();
    ctx.ellipse(212, 304, 152, 82, -0.06, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#3c332e';
    ctx.lineWidth = 6;
    ctx.stroke();

    // Warm golden rim-lit garlic rice & seared beef tapa vignette
    const dishG = ctx.createRadialGradient(204, 294, 14, 212, 304, 130);
    dishG.addColorStop(0, '#e39a42');
    dishG.addColorStop(0.5, '#7a3418');
    dishG.addColorStop(1, '#1c120e');
    ctx.fillStyle = dishG;
    ctx.beginPath();
    ctx.ellipse(212, 302, 128, 64, -0.06, 0, Math.PI * 2);
    ctx.fill();

    // Soft smoky steam glow
    const steamG = ctx.createRadialGradient(212, 210, 10, 212, 220, 140);
    steamG.addColorStop(0, 'rgba(255, 228, 185, 0.22)');
    steamG.addColorStop(1, 'rgba(255, 228, 185, 0)');
    ctx.fillStyle = steamG;
    ctx.fillRect(60, 70, 320, 240);

    // Crimson "24 HOURS" editorial corner tag
    ctx.fillStyle = '#b42c22';
    ctx.fillRect(W - 210, 42, 168, 44);
    ctx.font = '900 22px "Trebuchet MS", Arial, sans-serif';
    ctx.fillStyle = '#f5efe2';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('OPEN 24 HRS', W - 126, 64);
  } else if (theme === 'bgc') {
    // Sleek dark architectural corporate LED display (Bonifacio Global City)
    const bgG = ctx.createLinearGradient(0, 0, W, H);
    bgG.addColorStop(0, '#0b1420');
    bgG.addColorStop(0.55, '#132638');
    bgG.addColorStop(1, '#091019');
    ctx.fillStyle = bgG;
    ctx.fillRect(0, 0, W, H);

    // Dramatic diagonal architectural glass facade perspective grid on left
    ctx.save();
    ctx.strokeStyle = 'rgba(130, 188, 224, 0.24)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 14; i++) {
      ctx.beginPath();
      ctx.moveTo(28 + i * 28, 0);
      ctx.lineTo(-40 + i * 28, H);
      ctx.stroke();
    }
    for (let j = 0; j < 10; j++) {
      ctx.beginPath();
      ctx.moveTo(0, 44 + j * 48);
      ctx.lineTo(390, 88 + j * 44);
      ctx.stroke();
    }
    // Glowing vertical glass atrium accent strip
    const beamG = ctx.createLinearGradient(160, 0, 250, H);
    beamG.addColorStop(0, 'rgba(128, 212, 236, 0.34)');
    beamG.addColorStop(0.5, 'rgba(128, 212, 236, 0.08)');
    beamG.addColorStop(1, 'rgba(235, 188, 102, 0.24)');
    ctx.fillStyle = beamG;
    ctx.fillRect(140, 0, 96, H);
    ctx.restore();
  } else if (theme === 'sarisari') {
    // Authentic Metro Manila dark-roast Kape / Convenience stretched vinyl ad
    const bgG = ctx.createLinearGradient(0, 0, W, H);
    bgG.addColorStop(0, '#2a1b14');
    bgG.addColorStop(0.55, '#472a1c');
    bgG.addColorStop(1, '#1d130e');
    ctx.fillStyle = bgG;
    ctx.fillRect(0, 0, W, H);

    // Warm copper studio spotlight behind iced coffee glass silhouette
    const spotG = ctx.createRadialGradient(204, 266, 20, 204, 266, 220);
    spotG.addColorStop(0, 'rgba(235, 168, 86, 0.55)');
    spotG.addColorStop(0.55, 'rgba(148, 82, 36, 0.24)');
    spotG.addColorStop(1, 'rgba(29, 19, 14, 0)');
    ctx.fillStyle = spotG;
    ctx.fillRect(0, 40, 430, 430);

    // Tall frosted glass iced barako silhouette
    ctx.fillStyle = '#1b110c';
    ctx.beginPath();
    ctx.moveTo(140, 148);
    ctx.lineTo(268, 148);
    ctx.lineTo(246, 392);
    ctx.lineTo(162, 392);
    ctx.closePath();
    ctx.fill();
    const coffeeG = ctx.createLinearGradient(0, 168, 0, 384);
    coffeeG.addColorStop(0, '#d8b482');
    coffeeG.addColorStop(0.32, '#8b4e24');
    coffeeG.addColorStop(1, '#26140a');
    ctx.fillStyle = coffeeG;
    ctx.beginPath();
    ctx.moveTo(150, 174);
    ctx.lineTo(258, 174);
    ctx.lineTo(238, 382);
    ctx.lineTo(170, 382);
    ctx.closePath();
    ctx.fill();
    // Crisp specular glass rim highlight
    ctx.fillStyle = 'rgba(255, 248, 235, 0.34)';
    ctx.fillRect(166, 176, 12, 196);
  } else {
    // Moody Makati / Baywalk KTV Nightlife LED screen (neon-noir photographic bokeh)
    const bgG = ctx.createLinearGradient(0, 0, W, H);
    bgG.addColorStop(0, '#0e0b18');
    bgG.addColorStop(0.5, '#24122b');
    bgG.addColorStop(1, '#0c1624');
    ctx.fillStyle = bgG;
    ctx.fillRect(0, 0, W, H);

    // Out-of-focus urban night bokeh orbs
    const bokehColors = [
      'rgba(232, 68, 128, 0.28)',
      'rgba(74, 206, 224, 0.24)',
      'rgba(246, 178, 76, 0.22)',
    ];
    for (let i = 0; i < 18; i++) {
      const bx = 40 + rand() * 340;
      const by = 50 + rand() * (H - 100);
      const br = 22 + rand() * 58;
      const bG = ctx.createRadialGradient(bx, by, 2, bx, by, br);
      bG.addColorStop(0, bokehColors[i % bokehColors.length]);
      bG.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = bG;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fill();
    }

    // Crisp neon equalizer bars
    for (let i = 0; i < 9; i++) {
      const bh = 68 + ((i * 53 + 29) % 148);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(236, 78, 138, 0.78)' : 'rgba(78, 212, 228, 0.78)';
      ctx.fillRect(72 + i * 26, 358 - bh, 14, bh);
    }
  }

  // Dark subtle readability vignette behind right-side typography
  const textFade = ctx.createLinearGradient(340, 0, W, 0);
  textFade.addColorStop(0, 'rgba(8, 11, 16, 0)');
  textFade.addColorStop(0.32, 'rgba(8, 11, 16, 0.48)');
  textFade.addColorStop(1, 'rgba(8, 11, 16, 0.65)');
  ctx.fillStyle = textFade;
  ctx.fillRect(340, 0, W - 340, H);

  // Commercial editorial typography block (right stage)
  const tx = 418;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  // Kicker label + accent rule
  const accentHex =
    theme === 'bgc'
      ? '#7ccae0'
      : theme === 'ktv'
        ? '#e85d99'
        : theme === 'sarisari'
          ? '#df9c4c'
          : '#e5b254';

  ctx.fillStyle = accentHex;
  ctx.fillRect(tx, 108, 48, 4);
  ctx.font = '800 22px "Trebuchet MS", Arial, sans-serif';
  ctx.fillStyle = '#cbd4de';
  ctx.fillText(kicker, tx + 64, 110);

  // Bold photographic headline
  ctx.save();
  ctx.font = '900 84px Impact, "Arial Black", sans-serif';
  ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
  ctx.fillText(title, tx + 4, 216);
  ctx.fillStyle = '#f4f0e6';
  ctx.fillText(title, tx, 212);
  ctx.restore();

  // Clean commercial subtitle strip
  ctx.fillStyle = accentHex;
  ctx.fillRect(tx, 274, 540, 3);
  ctx.font = '800 28px "Trebuchet MS", Arial, sans-serif';
  ctx.fillStyle = accentHex;
  ctx.fillText(subtitle, tx, 316);

  // Fine footer details (location / hotline / corporate tagline)
  ctx.font = '600 18px "Trebuchet MS", Arial, sans-serif';
  ctx.fillStyle = 'rgba(218, 224, 232, 0.76)';
  ctx.fillText(footer, tx, 374);

  // Hardware finish: LED cabinet pixel matrix + module seams OR weathered vinyl tarp grommets + grime
  if (isLed) {
    // Subtle LED diode scanlines
    ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
    for (let y = 0; y < H; y += 4) {
      ctx.fillRect(0, y, W, 1);
    }
    // Modular LED cabinet seams (4x2 panels)
    ctx.strokeStyle = 'rgba(8, 10, 14, 0.42)';
    ctx.lineWidth = 2;
    for (const sx of [256, 512, 768]) {
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, H);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(0, 256);
    ctx.lineTo(W, 256);
    ctx.stroke();
  } else {
    // Stretched highway vinyl tarp weathering, vertical rain dust & perimeter grommets
    const edgeDirt = ctx.createLinearGradient(0, 0, 0, 68);
    edgeDirt.addColorStop(0, 'rgba(18, 16, 14, 0.45)');
    edgeDirt.addColorStop(1, 'rgba(18, 16, 14, 0)');
    ctx.fillStyle = edgeDirt;
    ctx.fillRect(0, 0, W, 68);

    drawWeatheringGrimeBand(ctx, W, H, 62, title.length * 41, 0.42);

    // Subtle vertical stretched vinyl tension fold shadows
    for (const vx of [190, 512, 830]) {
      const fG = ctx.createLinearGradient(vx - 12, 0, vx + 12, 0);
      fG.addColorStop(0, 'rgba(0,0,0,0)');
      fG.addColorStop(0.5, 'rgba(0,0,0,0.14)');
      fG.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = fG;
      ctx.fillRect(vx - 12, 0, 24, H);
    }

    // Perimeter metal grommet rivets
    ctx.fillStyle = '#383e46';
    for (let gx = 28; gx < W; gx += 74) {
      ctx.beginPath();
      ctx.arc(gx, 14, 4, 0, Math.PI * 2);
      ctx.arc(gx, H - 14, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Dark structural steel billboard frame bezel
  ctx.strokeStyle = '#181d24';
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, W - 14, H - 14);

  return finalizeTexture(canvas, 1, 1, true);
}

// ============================================================================
// PUBLIC TEXTURE PACK FACTORY
// ============================================================================

export function createProceduralTexturePack(): ProceduralTexturePack {
  const jeepneyLiveries = [
    createJeepneyLivery({
      topColor: '#8f221b',
      midColor: '#6d1612',
      lowColor: '#3f0c0a',
      waveA: '#1c5e68',
      waveB: '#c5963e',
      accentLine: '#c94c32',
      route: 'MAYNILA PRIDE',
      subRoute: 'ROXAS BLVD  •  QUIAPO',
      plateCode: 'LTFRB PUJ-0412  •  SARAO MOTORS',
      motif: 'flames',
      seed: 101,
    }),
    createJeepneyLivery({
      topColor: '#1b5064',
      midColor: '#12394a',
      lowColor: '#0b222e',
      waveA: '#a63829',
      waveB: '#cfa147',
      accentLine: '#c74d36',
      route: 'BAYWALK STAR',
      subRoute: 'SUNSET PIER  •  BGC LOOP',
      plateCode: 'LTFRB PUJ-0884  •  FRANCISCO',
      motif: 'waves',
      seed: 202,
    }),
    createJeepneyLivery({
      topColor: '#234c36',
      midColor: '#173626',
      lowColor: '#0e2218',
      waveA: '#bd8f39',
      waveB: '#9e3326',
      accentLine: '#d6a547',
      route: 'HARING KALSADA',
      subRoute: 'INTRAMUROS  •  POBLACION',
      plateCode: 'LTFRB PUJ-0629  •  NCR METRO',
      motif: 'sunburst',
      seed: 303,
    }),
  ].filter((t): t is THREE.CanvasTexture => t !== null);

  const jeepneySignboard = createJeepneySignboard();
  const tricycleSidecar = createTricycleSidecar();

  const asphaltPbr = createAsphaltPbr();
  const concretePbr = createConcretePbr();
  const cobblePbr = createCobblePbr();
  const oldTownPbr = createOldTownPbr();
  const pierTimberPbr = createPierTimberPbr();
  const cbdGlassRes = createCbdGlassPbrAndEmissive();
  const cbdGlassPbr = cbdGlassRes.pbr;
  const cbdGlassEmissive = cbdGlassRes.emissive;
  const cbdRoomAtlas = createCbdRoomAtlas();

  const billboards = [
    createBillboard(
      'maynila',
      'ROXAS BOULEVARD WATERFRONT',
      'MAYNILA 2026',
      'PEARL OF THE BAY RESIDENCES',
      'NOW PRE-SELLING  •  BAYWALK DISTRICT  •  MANILA',
      true,
    ),
    createBillboard(
      'tapsilog',
      'EST. 1988  •  ORIGINAL SIZZLING',
      'TAPSILOG 24/7',
      'POBLACION NIGHT MARKET GRILL',
      'GARLIC RICE  •  BEEF TAPA  •  OPEN ALL NIGHT',
      false,
    ),
    createBillboard(
      'bgc',
      'METRO MANILA FINANCIAL CORE',
      'BGC SKYLINE',
      'PRIME GRADE-A GLASS TOWERS',
      'BONIFACIO GLOBAL CITY  •  AYALA CORRIDOR',
      true,
    ),
    createBillboard(
      'sarisari',
      'BATANGAS DARK ROAST',
      'SARI-SARI',
      'COLD DRINKS  •  LOAD  •  KAPE BARAKO',
      'EVERY CORNER IN METRO MANILA  •  ICE COLD 24H',
      false,
    ),
    createBillboard(
      'ktv',
      'VIP ROOMS  •  LIVE SOUND',
      'BAYWALK KTV',
      'OPEN LATE  •  SUNSET PIER LOUNGE',
      'ROXAS BLVD SOUTH  •  VALET PARKING AVAILABLE',
      true,
    ),
  ].filter((t): t is THREE.CanvasTexture => t !== null);

  // Deduplicated texture registry so shared legacy/PBR textures dispose cleanly once
  const uniqueTextures = new Set<THREE.Texture>();
  const register = (t: THREE.Texture | null | undefined) => {
    if (t) uniqueTextures.add(t);
  };
  const registerPbr = (set: PbrMapSet) => {
    register(set.albedo);
    register(set.normal);
    register(set.roughness);
    register(set.ao);
  };

  for (const t of jeepneyLiveries) register(t);
  for (const t of billboards) register(t);
  register(jeepneySignboard);
  register(tricycleSidecar);
  register(cbdGlassEmissive);
  register(cbdRoomAtlas);
  registerPbr(asphaltPbr);
  registerPbr(concretePbr);
  registerPbr(cobblePbr);
  registerPbr(oldTownPbr);
  registerPbr(pierTimberPbr);
  registerPbr(cbdGlassPbr);

  return {
    // Preserved legacy fields backed by the upgraded photorealistic PBR albedo maps
    jeepneyLiveries,
    jeepneySignboard,
    tricycleSidecar,
    cbdGlass: cbdGlassPbr.albedo,
    cbdGlassEmissive,
    oldTownWall: oldTownPbr.albedo,
    roadAsphalt: asphaltPbr.albedo,
    cobblestone: cobblePbr.albedo,
    billboards,
    // New Ultra-Max PBR map sets + 3D Interior Parallax Room Atlas
    asphaltPbr,
    concretePbr,
    cobblePbr,
    oldTownPbr,
    pierTimberPbr,
    cbdGlassPbr,
    cbdRoomAtlas,
    dispose: () => {
      for (const tex of uniqueTextures) {
        tex.dispose();
      }
      uniqueTextures.clear();
    },
  };
}
