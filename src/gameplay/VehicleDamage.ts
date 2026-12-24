import * as THREE from 'three';

export type DamageStage = 'pristine' | 'scratched' | 'cracked' | 'critical';

export const REPAIR_COST_PHP = 500;

export interface RepairBaySpec {
  id: string;
  label: string;
  x: number;
  z: number;
  radius: number;
}

export const REPAIR_BAYS: ReadonlyArray<RepairBaySpec> = [
  { id: 'baywalk-auto', label: 'Roxas Baywalk Auto Service', x: -124, z: 18, radius: 6.5 },
  { id: 'oldtown-talyer', label: 'Poblacion Heritage Talyer', x: 26, z: 78, radius: 6.5 },
];

export interface ImpactDamageResult {
  integrity: number;
  damageDealt: number;
  stage: DamageStage;
  crossedCrackThreshold: boolean;
  crossedCriticalThreshold: boolean;
}

export interface RepairCostResult {
  costPhp: number;
  canRepair: boolean;
}

const IMPACT_THRESHOLD_MS = 4.5;
const IMPACT_MAX_EXCESS_MS = 30;
const MAX_IMPACT_DAMAGE = 28;
const FULL_INTEGRITY_EPSILON = 99.5;

/** Maps vehicle structural integrity [0..100] to its visual/physical damage stage. */
export function getDamageStage(integrity: number): DamageStage {
  const clamped = Number.isFinite(integrity) ? Math.max(0, Math.min(100, integrity)) : 0;
  if (clamped >= 85) return 'pristine';
  if (clamped >= 60) return 'scratched';
  if (clamped >= 30) return 'cracked';
  return 'critical';
}

/**
 * Converts a collision speed delta (m/s) into structural damage points.
 * Tiny bumps below 4.5 m/s are ignored; large crashes scale smoothly up to 28 pts.
 */
export function computeImpactDamage(speedDeltaMs: number): number {
  if (!Number.isFinite(speedDeltaMs) || speedDeltaMs < IMPACT_THRESHOLD_MS) {
    return 0;
  }
  const t = Math.min(1, (speedDeltaMs - IMPACT_THRESHOLD_MS) / IMPACT_MAX_EXCESS_MS);
  return MAX_IMPACT_DAMAGE * (1 - Math.pow(1 - t, 1.65));
}

/**
 * Applies an impact speed delta to vehicle integrity.
 * Clamps cleanly to [0, 100] and never hard-locks free roam at 0 integrity.
 */
export function applyImpactDamage(currentIntegrity: number, speedDeltaMs: number): ImpactDamageResult {
  const prev = Number.isFinite(currentIntegrity) ? Math.max(0, Math.min(100, currentIntegrity)) : 0;
  const rawDamage = computeImpactDamage(speedDeltaMs);
  const integrity = Math.max(0, Math.min(100, prev - rawDamage));
  const damageDealt = prev - integrity;
  return {
    integrity,
    damageDealt,
    stage: getDamageStage(integrity),
    crossedCrackThreshold: prev >= 60 && integrity < 60,
    crossedCriticalThreshold: prev >= 30 && integrity < 30,
  };
}

/**
 * Computes repair bay cost.
 * Repairs are ₱500 normally, free (₱0) when player cash is below ₱500 so free roam never hard-locks,
 * and unavailable when integrity is already >= 99.5%.
 */
export function computeRepairCost(currentCashPhp: number, integrity: number): RepairCostResult {
  if (!Number.isFinite(integrity) || integrity >= FULL_INTEGRITY_EPSILON) {
    return { costPhp: 0, canRepair: false };
  }
  const cash = Number.isFinite(currentCashPhp) ? currentCashPhp : 0;
  if (cash < REPAIR_COST_PHP) {
    return { costPhp: 0, canRepair: true };
  }
  return { costPhp: REPAIR_COST_PHP, canRepair: true };
}

/** Returns the closest repair bay containing `pos` within its drive-in radius, or null. */
export function findNearbyRepairBay(pos: { x: number; z: number }): RepairBaySpec | null {
  let closest: RepairBaySpec | null = null;
  let closestDistSq = Infinity;
  for (let i = 0; i < REPAIR_BAYS.length; i++) {
    const bay = REPAIR_BAYS[i];
    const dx = pos.x - bay.x;
    const dz = pos.z - bay.z;
    const distSq = dx * dx + dz * dz;
    if (distSq <= bay.radius * bay.radius && distSq < closestDistSq) {
      closest = bay;
      closestDistSq = distSq;
    }
  }
  return closest;
}

/**
 * Generates a procedural spiderweb cracked windshield alpha/overlay texture.
 * Headless-safe: returns null when `document` is unavailable (e.g. Node/Vitest).
 */
export function createCrackedGlassTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;

  const width = 256;
  const height = 128;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, width, height);

  const drawSpiderweb = (cx: number, cy: number, radius: number, rays: number, seed: number) => {
    let s = seed;
    const rand = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };

    const angles: number[] = [];
    for (let i = 0; i < rays; i++) {
      angles.push((i / rays) * Math.PI * 2 + (rand() - 0.5) * 0.24);
    }

    // Main bright fractures
    ctx.strokeStyle = 'rgba(232, 248, 255, 0.92)';
    ctx.lineCap = 'round';
    for (let i = 0; i < rays; i++) {
      const len = radius * (0.65 + rand() * 0.55);
      const a = angles[i];
      ctx.lineWidth = i % 3 === 0 ? 1.8 : 1.0;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      const midR = len * 0.45;
      const kink = (rand() - 0.5) * 0.14;
      ctx.lineTo(cx + Math.cos(a + kink) * midR, cy + Math.sin(a + kink) * midR);
      ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
      ctx.stroke();
    }

    // Concentric spiderweb rings
    const ringCount = 4;
    for (let r = 1; r <= ringCount; r++) {
      const ringR = radius * (r / (ringCount + 0.4)) * (0.85 + rand() * 0.25);
      ctx.lineWidth = r <= 2 ? 1.1 : 0.75;
      ctx.strokeStyle = r <= 2 ? 'rgba(220, 244, 255, 0.78)' : 'rgba(205, 236, 252, 0.52)';
      ctx.beginPath();
      for (let i = 0; i <= rays; i++) {
        const a = angles[i % rays];
        const jitter = ringR * (0.88 + rand() * 0.24);
        const px = cx + Math.cos(a) * jitter;
        const py = cy + Math.sin(a) * jitter;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    // Bright crushed impact core
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius * 0.22);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
    grad.addColorStop(0.55, 'rgba(208, 240, 255, 0.55)');
    grad.addColorStop(1, 'rgba(208, 240, 255, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 0.22, 0, Math.PI * 2);
    ctx.fill();
  };

  drawSpiderweb(86, 56, 58, 12, 1337);
  drawSpiderweb(188, 72, 42, 9, 7331);

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}
