/**
 * Pure water-boundary, wave-height, surface-normal, and buoyancy physics
 * for Manila Bay and the Pasig-style River channel.
 *
 * Verified world water boundaries (aligned with CityLayout / CityBuilder):
 * - Manila Bay Ocean: x < -175.5, baseline y = -0.25
 * - Pasig River: z in [-292, -236], x in [-175.5, 220], baseline y = 0.025
 */

export const OCEAN_BASE_Y = -0.25;
export const RIVER_BASE_Y = 0.025;
export const SHORE_X = -175.5;

export const RIVER_Z_MIN = -292;
export const RIVER_Z_MAX = -236;
export const RIVER_X_MIN = SHORE_X;
export const RIVER_X_MAX = 220;

export const PIER_BOUNDS = {
  minX: -242,
  maxX: -174,
  minZ: -16,
  maxZ: 16,
  topY: 0.4,
} as const;

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

const RIVER_MOUTH_BLEND_WIDTH = 14;
const GRAVITY = 9.81;
const BUOYANCY_STIFFNESS = 24.0;
const BUOYANCY_DAMPING = 5.2;
const MAX_SUBMERSION_DEPTH = 3.0;

/**
 * Returns true if (x, z) lies inside the Pasig-style river channel bounds.
 */
export function isPointInRiver(x: number, z: number): boolean {
  return (
    x >= RIVER_X_MIN &&
    x <= RIVER_X_MAX &&
    z >= RIVER_Z_MIN &&
    z <= RIVER_Z_MAX
  );
}

/**
 * Returns true if (x, z) lies in either Manila Bay ocean or the Pasig river.
 */
export function isPointInWater(x: number, z: number): boolean {
  return x < SHORE_X || isPointInRiver(x, z);
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function sampleOceanHeight(x: number, z: number, timeSec: number, rain: number): number {
  // Normalized layered sine/cosine swells (sum of absolute weights = 1.0)
  const wave =
    0.45 * Math.sin(x * 0.055 + z * 0.032 + timeSec * 1.15) +
    0.3 * Math.cos(x * 0.028 - z * 0.068 + timeSec * 0.88) +
    0.15 * Math.sin((x - z) * 0.115 + timeSec * 1.65) +
    0.1 * Math.cos(x * 0.17 + z * 0.14 - timeSec * 2.1);

  // Amplitude scales smoothly from ~0.22m dry to ~0.58m Monsoon storm
  const amplitude = 0.22 + rain * 0.36;
  return OCEAN_BASE_Y + wave * amplitude;
}

function sampleRiverHeight(x: number, z: number, timeSec: number, rain: number): number {
  // Gentler downstream ripples drifting west toward Manila Bay
  const ripple =
    0.52 * Math.sin(x * 0.11 + timeSec * 1.55 + z * 0.07) +
    0.31 * Math.cos(z * 0.19 - x * 0.05 + timeSec * 1.1) +
    0.17 * Math.sin((x + z) * 0.24 + timeSec * 2.2);

  const amplitude = 0.055 + rain * 0.085;
  return RIVER_BASE_Y + ripple * amplitude;
}

/**
 * Evaluates water surface elevation (meters) at world (x, z) and time.
 * Uses larger layered ocean swells in Manila Bay and gentler ripples in the Pasig River,
 * with a smooth blend zone at the river mouth so boats cross without a vertical discontinuity.
 */
export function getWaveHeight(
  x: number,
  z: number,
  timeSec: number,
  rainIntensity = 0,
): number {
  const rain = clamp01(rainIntensity);
  const t = Number.isFinite(timeSec) ? timeSec : 0;

  if (x >= SHORE_X && z >= RIVER_Z_MIN && z <= RIVER_Z_MAX) {
    const riverH = sampleRiverHeight(x, z, t, rain);
    const blend = clamp01((x - SHORE_X) / RIVER_MOUTH_BLEND_WIDTH);
    if (blend >= 1) return riverH;
    const smooth = blend * blend * (3 - 2 * blend);
    const oceanH = sampleOceanHeight(x, z, t, rain);
    return oceanH + (riverH - oceanH) * smooth;
  }

  return sampleOceanHeight(x, z, t, rain);
}

/**
 * Evaluates the normalized upward water surface normal via central finite differences.
 */
export function getWaveNormal(
  x: number,
  z: number,
  timeSec: number,
  rainIntensity = 0,
): Vec3Like {
  const eps = 0.35;
  const hL = getWaveHeight(x - eps, z, timeSec, rainIntensity);
  const hR = getWaveHeight(x + eps, z, timeSec, rainIntensity);
  const hD = getWaveHeight(x, z - eps, timeSec, rainIntensity);
  const hU = getWaveHeight(x, z + eps, timeSec, rainIntensity);

  const dhdx = (hR - hL) / (2 * eps);
  const dhdz = (hU - hD) / (2 * eps);

  const nx = -dhdx;
  const ny = 1;
  const nz = -dhdz;
  const invLen = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);

  return {
    x: nx * invLen,
    y: ny * invLen,
    z: nz * invLen,
  };
}

/**
 * Spring-damper upward buoyancy acceleration (m/s^2) for boats and vehicles
 * entering water. Gravity (-9.81 m/s^2) is applied externally by the caller.
 *
 * Equilibrium (balancing 9.81 m/s^2 gravity at verticalVel = 0) occurs at
 * submersionDepth ~= 0.409 m.
 */
export function computeBuoyancyAccel(
  submersionDepth: number,
  verticalVel: number,
): number {
  if (!Number.isFinite(submersionDepth) || submersionDepth <= 0) {
    return 0;
  }
  const vel = Number.isFinite(verticalVel) ? verticalVel : 0;
  const depth = Math.min(submersionDepth, MAX_SUBMERSION_DEPTH);
  const dampingFactor = Math.min(1, depth * 4.0);
  const accel = depth * BUOYANCY_STIFFNESS - vel * BUOYANCY_DAMPING * dampingFactor;
  return Math.max(-6, Math.min(42, accel));
}

/**
 * Equilibrium submersion depth (meters) where spring buoyancy cancels gravity.
 */
export const BUOYANCY_EQUILIBRIUM_DEPTH = GRAVITY / BUOYANCY_STIFFNESS;
