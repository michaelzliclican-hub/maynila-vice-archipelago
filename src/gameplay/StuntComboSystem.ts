import * as THREE from 'three';
import { getWaveHeight } from './WaterPhysics';

export type StuntKind = 'drift' | 'big_air' | 'speed_run' | 'buoy_gate';

export interface StuntComboState {
  active: boolean;
  kind: StuntKind | null;
  label: string | null;
  score: number;
  multiplier: number;
  bankTimerRatio: number;
  lastBankedCash: number;
  lastBankedLabel: string | null;
  resultBannerTimer: number;
  busted: boolean;
}

export interface StuntStatsState {
  bestComboScore: number;
  bestAirTimeSec: number;
  totalStuntCashPhp: number;
  buoysCleared: number;
}

export interface SlalomBuoySpec {
  id: string;
  label: string;
  x: number;
  z: number;
  yaw: number;
  radius: number;
  color: string;
}

export interface BuoyBlip {
  id: string;
  x: number;
  z: number;
  yaw: number;
  kind: 'buoy';
  color: string;
  label: string;
}

export interface StuntUpdateContext {
  x: number;
  y: number;
  z: number;
  speedKmh: number;
  inVehicle: boolean;
  inBoat: boolean;
  isDrifting: boolean;
  isAirborne: boolean;
  timeSec: number;
  rainIntensity: number;
}

export interface StuntUpdateResult {
  bankedCashPhp?: number;
  bankedLabel?: string;
  buoyCleared?: boolean;
}

export const STUNTS_STORAGE_KEY = 'maynila_stunts_v1';

const MAX_MULTIPLIER = 5;
const MIN_BANK_SCORE = 50;
const MIN_CRASH_BUST_SCORE = 60;
const CASH_CONVERSION_FACTOR = 0.45;

const DRIFT_MIN_SPEED_KMH = 28;
const DRIFT_POINTS_PER_SEC = 140;
const DRIFT_MULT_STEP_SEC = 1.2;
const DRIFT_BANK_DURATION = 2.8;

const AIR_MIN_SPEED_KMH = 35;
const AIR_MIN_DURATION_SEC = 0.55;
const AIR_POINTS_PER_SEC = 380;
const AIR_BANK_DURATION = 3.0;

const SPEED_RUN_MIN_KMH = 120;
const SPEED_RUN_POINTS_PER_SEC = 85;
const SPEED_RUN_BANK_DURATION = 2.5;

const BUOY_GATE_RADIUS = 9.5;
const BUOY_GATE_POINTS = 350;
const BUOY_GATE_COOLDOWN_SEC = 12.0;
const BUOY_GATE_BANK_DURATION = 3.0;
const BUOY_GATE_VERTICAL_TOLERANCE = 10.0;
const BUOY_FLASH_DURATION_SEC = 1.1;

const RESULT_BANNER_BANK_SEC = 2.8;
const RESULT_BANNER_BUST_SEC = 2.2;

const BUOY_COLOR_HEX = '#ff6b4a';

/**
 * 5 floating Manila Bay / Pasig River mouth marine slalom buoy gates.
 */
export const SLALOM_BUOYS: ReadonlyArray<SlalomBuoySpec> = [
  {
    id: 'buoy-gate-1',
    label: 'Buoy Gate 1',
    x: -210,
    z: 58,
    yaw: Math.atan2(-26, 44),
    radius: BUOY_GATE_RADIUS,
    color: BUOY_COLOR_HEX,
  },
  {
    id: 'buoy-gate-2',
    label: 'Buoy Gate 2',
    x: -236,
    z: 102,
    yaw: 0.25,
    radius: BUOY_GATE_RADIUS,
    color: BUOY_COLOR_HEX,
  },
  {
    id: 'buoy-gate-3',
    label: 'Buoy Gate 3',
    x: -262,
    z: -48,
    yaw: -0.18,
    radius: BUOY_GATE_RADIUS,
    color: BUOY_COLOR_HEX,
  },
  {
    id: 'buoy-gate-4',
    label: 'Buoy Gate 4',
    x: -230,
    z: -148,
    yaw: 0.3,
    radius: BUOY_GATE_RADIUS,
    color: BUOY_COLOR_HEX,
  },
  {
    id: 'buoy-gate-5',
    label: 'Buoy Gate 5 (River Mouth)',
    x: -208,
    z: -264,
    yaw: Math.PI * 0.5,
    radius: BUOY_GATE_RADIUS,
    color: BUOY_COLOR_HEX,
  },
];

interface BuoyVisual {
  spec: SlalomBuoySpec;
  group: THREE.Group;
  ringMat: THREE.MeshStandardMaterial;
  beaconMat: THREE.MeshStandardMaterial;
  poleMat: THREE.MeshStandardMaterial;
  phase: number;
}

function createEmptyStats(): StuntStatsState {
  return {
    bestComboScore: 0,
    bestAirTimeSec: 0,
    totalStuntCashPhp: 0,
    buoysCleared: 0,
  };
}

function getSafeStorage(): Pick<Storage, 'getItem' | 'setItem'> | null {
  try {
    if (typeof window === 'undefined') {
      const desc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
      if (!desc || typeof desc.get === 'function') {
        return null;
      }
    }
    if (typeof localStorage === 'undefined') return null;
    if (typeof localStorage.getItem !== 'function' || typeof localStorage.setItem !== 'function') {
      return null;
    }
    return localStorage;
  } catch {
    return null;
  }
}

function sanitizeNonNegInt(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return 0;
  return Math.floor(value);
}

function sanitizeNonNegFloat2(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return 0;
  return Math.round(value * 100) / 100;
}

export function sanitizeStuntStats(raw: unknown): StuntStatsState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createEmptyStats();
  }
  const obj = raw as Record<string, unknown>;
  return {
    bestComboScore: sanitizeNonNegInt(obj.bestComboScore),
    bestAirTimeSec: sanitizeNonNegFloat2(obj.bestAirTimeSec),
    totalStuntCashPhp: sanitizeNonNegInt(obj.totalStuntCashPhp),
    buoysCleared: sanitizeNonNegInt(obj.buoysCleared),
  };
}

export function loadStuntStats(): StuntStatsState {
  const storage = getSafeStorage();
  if (!storage) return createEmptyStats();
  try {
    const raw = storage.getItem(STUNTS_STORAGE_KEY);
    if (!raw) return createEmptyStats();
    const parsed: unknown = JSON.parse(raw);
    return sanitizeStuntStats(parsed);
  } catch {
    return createEmptyStats();
  }
}

export function saveStuntStats(stats: StuntStatsState): void {
  const storage = getSafeStorage();
  if (!storage) return;
  try {
    const sanitized = sanitizeStuntStats(stats);
    storage.setItem(STUNTS_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore quota or restricted-context storage errors
  }
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

export class StuntComboSystem {
  private readonly scene: THREE.Scene | null;
  private stats: StuntStatsState;

  // Active combo state
  private active = false;
  private kind: StuntKind | null = null;
  private label: string | null = null;
  private rawScore = 0;
  private multiplier = 1;
  private bankTimer = 0;
  private bankDuration = 1;

  // Result banner state
  private lastBankedCash = 0;
  private lastBankedLabel: string | null = null;
  private resultBannerTimer = 0;
  private busted = false;

  // Continuous gesture trackers
  private driftAccumSec = 0;
  private airTimeSec = 0;
  private wasAirborne = false;

  // Buoy gate state
  private readonly buoyCooldowns: number[];
  private readonly buoyFlashes: number[];

  // Three.js scene resources (null/empty when headless)
  private rootGroup: THREE.Group | null = null;
  private buoyVisuals: BuoyVisual[] = [];
  private sharedGeometries: THREE.BufferGeometry[] = [];
  private sharedMaterials: THREE.Material[] = [];

  constructor(scene: THREE.Scene | null) {
    this.scene = scene;
    this.stats = loadStuntStats();
    this.buoyCooldowns = SLALOM_BUOYS.map(() => 0);
    this.buoyFlashes = SLALOM_BUOYS.map(() => 0);

    if (this.scene) {
      this.buildBuoyVisuals(this.scene);
    }
  }

  private buildBuoyVisuals(scene: THREE.Scene): void {
    const root = new THREE.Group();
    root.name = 'stunt-slalom-buoys';

    // All primitive geometries carry valid vertex normals for WebGPU MRT.
    const gateRingGeo = new THREE.TorusGeometry(4.0, 0.26, 10, 28);
    const poleGeo = new THREE.CylinderGeometry(0.16, 0.22, 4.4, 8);
    const floatGeo = new THREE.TorusGeometry(0.46, 0.16, 8, 14);
    const beaconGeo = new THREE.SphereGeometry(0.28, 10, 8);
    this.sharedGeometries.push(gateRingGeo, poleGeo, floatGeo, beaconGeo);

    const floatMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.45,
      metalness: 0.08,
    });
    this.sharedMaterials.push(floatMat);

    const poleOffsetX = 4.15;

    SLALOM_BUOYS.forEach((spec, idx) => {
      const group = new THREE.Group();
      group.name = spec.id;
      group.position.set(spec.x, getWaveHeight(spec.x, spec.z, 0, 0), spec.z);
      group.rotation.y = spec.yaw;

      const ringMat = new THREE.MeshStandardMaterial({
        color: 0xff6b4a,
        emissive: 0xff4522,
        emissiveIntensity: 0.55,
        roughness: 0.36,
        metalness: 0.12,
      });
      const poleMat = new THREE.MeshStandardMaterial({
        color: 0xff8062,
        roughness: 0.42,
        metalness: 0.15,
      });
      const beaconMat = new THREE.MeshStandardMaterial({
        color: 0xffedd5,
        emissive: 0xff7a33,
        emissiveIntensity: 1.0,
        roughness: 0.2,
        metalness: 0.05,
      });
      this.sharedMaterials.push(ringMat, poleMat, beaconMat);

      const gateRing = new THREE.Mesh(gateRingGeo, ringMat);
      gateRing.position.set(0, 2.2, 0);
      gateRing.castShadow = false;
      gateRing.receiveShadow = false;
      group.add(gateRing);

      for (const side of [-1, 1] as const) {
        const px = side * poleOffsetX;

        const pole = new THREE.Mesh(poleGeo, poleMat);
        pole.position.set(px, 1.9, 0);
        group.add(pole);

        const collar = new THREE.Mesh(floatGeo, floatMat);
        collar.rotation.x = Math.PI * 0.5;
        collar.position.set(px, 0.04, 0);
        group.add(collar);

        const beacon = new THREE.Mesh(beaconGeo, beaconMat);
        beacon.position.set(px, 4.28, 0);
        group.add(beacon);
      }

      root.add(group);
      this.buoyVisuals.push({
        spec,
        group,
        ringMat,
        beaconMat,
        poleMat,
        phase: idx * 1.17,
      });
    });

    scene.add(root);
    this.rootGroup = root;
  }

  private clearActiveCombo(): void {
    this.active = false;
    this.kind = null;
    this.label = null;
    this.rawScore = 0;
    this.multiplier = 1;
    this.bankTimer = 0;
    this.bankDuration = 1;
    this.driftAccumSec = 0;
    this.airTimeSec = 0;
    this.wasAirborne = false;
  }

  public registerCrash(): void {
    if (this.active && Math.round(this.rawScore) >= MIN_CRASH_BUST_SCORE) {
      this.clearActiveCombo();
      this.busted = true;
      this.lastBankedCash = 0;
      this.lastBankedLabel = 'COMBO LOST';
      this.resultBannerTimer = RESULT_BANNER_BUST_SEC;
    }
  }

  public reset(): void {
    this.clearActiveCombo();
    this.lastBankedCash = 0;
    this.lastBankedLabel = null;
    this.resultBannerTimer = 0;
    this.busted = false;
    for (let i = 0; i < this.buoyCooldowns.length; i++) {
      this.buoyCooldowns[i] = 0;
      this.buoyFlashes[i] = 0;
    }
  }

  public update(dt: number, ctx: StuntUpdateContext): StuntUpdateResult {
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    const result: StuntUpdateResult = {};

    // Count down result banner
    if (this.resultBannerTimer > 0) {
      this.resultBannerTimer = Math.max(0, this.resultBannerTimer - safeDt);
      if (this.resultBannerTimer === 0) {
        this.busted = false;
      }
    }

    // Count down buoy cooldowns & flash timers
    for (let i = 0; i < SLALOM_BUOYS.length; i++) {
      if (this.buoyCooldowns[i] > 0) {
        this.buoyCooldowns[i] = Math.max(0, this.buoyCooldowns[i] - safeDt);
      }
      if (this.buoyFlashes[i] > 0) {
        this.buoyFlashes[i] = Math.max(0, this.buoyFlashes[i] - safeDt);
      }
    }

    let actionTriggered = false;
    let driftActive = false;
    let buoyTriggered = false;
    let bigAirLanded = false;

    // 1. Marine Buoy Gates (boat mode)
    if (ctx.inBoat) {
      for (let i = 0; i < SLALOM_BUOYS.length; i++) {
        if (this.buoyCooldowns[i] > 0) continue;
        const buoy = SLALOM_BUOYS[i];
        const dx = ctx.x - buoy.x;
        const dz = ctx.z - buoy.z;
        const horizDist = Math.hypot(dx, dz);
        if (horizDist <= buoy.radius) {
          const waterY = getWaveHeight(buoy.x, buoy.z, ctx.timeSec, ctx.rainIntensity);
          if (Math.abs(ctx.y - waterY) <= BUOY_GATE_VERTICAL_TOLERANCE) {
            this.buoyCooldowns[i] = BUOY_GATE_COOLDOWN_SEC;
            this.buoyFlashes[i] = BUOY_FLASH_DURATION_SEC;

            this.active = true;
            this.busted = false;
            this.kind = 'buoy_gate';
            this.label = 'BUOY GATE';
            this.rawScore += BUOY_GATE_POINTS;
            this.multiplier = Math.min(MAX_MULTIPLIER, this.multiplier + 1);
            this.bankTimer = BUOY_GATE_BANK_DURATION;
            this.bankDuration = BUOY_GATE_BANK_DURATION;

            this.stats.buoysCleared += 1;
            saveStuntStats(this.stats);

            buoyTriggered = true;
            actionTriggered = true;
            result.buoyCleared = true;
            break;
          }
        }
      }
    }

    // 2. Big Air tracking & landing reward
    if (ctx.inVehicle && ctx.isAirborne) {
      if (this.wasAirborne || ctx.speedKmh > AIR_MIN_SPEED_KMH) {
        this.wasAirborne = true;
        this.airTimeSec += safeDt;
      }
    } else if (this.wasAirborne) {
      if (ctx.inVehicle && this.airTimeSec >= AIR_MIN_DURATION_SEC) {
        const landedAirSec = Math.round(this.airTimeSec * 100) / 100;
        const airPoints = Math.round(this.airTimeSec * AIR_POINTS_PER_SEC);

        this.active = true;
        this.busted = false;
        this.kind = 'big_air';
        this.label = 'BIG AIR';
        this.rawScore += airPoints;
        this.multiplier = Math.min(MAX_MULTIPLIER, this.multiplier + 1);
        this.bankTimer = AIR_BANK_DURATION;
        this.bankDuration = AIR_BANK_DURATION;

        if (landedAirSec > this.stats.bestAirTimeSec) {
          this.stats.bestAirTimeSec = landedAirSec;
          saveStuntStats(this.stats);
        }

        bigAirLanded = true;
        actionTriggered = true;
      }
      this.airTimeSec = 0;
      this.wasAirborne = false;
    }

    // 3. Drift
    if (ctx.inVehicle && ctx.isDrifting && ctx.speedKmh > DRIFT_MIN_SPEED_KMH) {
      driftActive = true;
      actionTriggered = true;
      this.busted = false;
      this.active = true;
      this.driftAccumSec += safeDt;

      const driftMult = Math.min(
        MAX_MULTIPLIER,
        1 + Math.floor(this.driftAccumSec / DRIFT_MULT_STEP_SEC),
      );
      if (driftMult > this.multiplier) {
        this.multiplier = driftMult;
      }

      this.rawScore += DRIFT_POINTS_PER_SEC * safeDt * this.multiplier;
      if (!buoyTriggered && !bigAirLanded) {
        this.kind = 'drift';
        this.label = 'DRIFT';
      }
      this.bankTimer = DRIFT_BANK_DURATION;
      this.bankDuration = DRIFT_BANK_DURATION;
    } else {
      this.driftAccumSec = 0;
    }

    // 4. Speed Run
    if (ctx.inVehicle && ctx.speedKmh >= SPEED_RUN_MIN_KMH) {
      actionTriggered = true;
      this.busted = false;
      this.active = true;
      this.rawScore += SPEED_RUN_POINTS_PER_SEC * safeDt;
      if (!driftActive && !buoyTriggered && !bigAirLanded) {
        this.kind = 'speed_run';
        this.label = 'SPEED RUN';
        this.bankTimer = SPEED_RUN_BANK_DURATION;
        this.bankDuration = SPEED_RUN_BANK_DURATION;
      }
    }

    // 5. Bank countdown (pause while actively tracking a qualifying airborne jump)
    if (this.active && !actionTriggered && !this.wasAirborne) {
      this.bankTimer -= safeDt;
      if (this.bankTimer <= 0) {
        const finalScore = Math.round(this.rawScore);
        if (finalScore >= MIN_BANK_SCORE) {
          const totalScore = finalScore * this.multiplier;
          const cash = Math.max(MIN_BANK_SCORE, Math.round(totalScore * CASH_CONVERSION_FACTOR));
          const baseLabel = this.label ?? 'STUNT';
          const bankedLabel =
            this.multiplier > 1 ? `${baseLabel} ×${this.multiplier}` : baseLabel;

          if (totalScore > this.stats.bestComboScore) {
            this.stats.bestComboScore = totalScore;
          }
          this.stats.totalStuntCashPhp += cash;
          saveStuntStats(this.stats);

          this.lastBankedCash = cash;
          this.lastBankedLabel = bankedLabel;
          this.resultBannerTimer = RESULT_BANNER_BANK_SEC;
          this.busted = false;
          this.clearActiveCombo();

          result.bankedCashPhp = cash;
          result.bankedLabel = bankedLabel;
        } else {
          this.clearActiveCombo();
        }
      }
    }

    // 6. Animate floating buoy gates on live Manila Bay waves
    this.updateBuoyVisuals(ctx.timeSec, ctx.rainIntensity);

    return result;
  }

  private updateBuoyVisuals(timeSec: number, rainIntensity: number): void {
    if (this.buoyVisuals.length === 0) return;

    const sampleSpan = 2.0;
    const t = Number.isFinite(timeSec) ? timeSec : 0;

    for (let i = 0; i < this.buoyVisuals.length; i++) {
      const visual = this.buoyVisuals[i];
      const { spec, group, ringMat, beaconMat, poleMat, phase } = visual;

      const waterY = getWaveHeight(spec.x, spec.z, t, rainIntensity);
      const hLeft = getWaveHeight(spec.x - sampleSpan, spec.z, t, rainIntensity);
      const hRight = getWaveHeight(spec.x + sampleSpan, spec.z, t, rainIntensity);
      const hBack = getWaveHeight(spec.x, spec.z - sampleSpan, t, rainIntensity);
      const hFront = getWaveHeight(spec.x, spec.z + sampleSpan, t, rainIntensity);

      group.position.set(spec.x, waterY - 0.08, spec.z);
      group.rotation.z = Math.max(-0.18, Math.min(0.18, (hRight - hLeft) / (sampleSpan * 2)));
      group.rotation.x = Math.max(-0.18, Math.min(0.18, (hBack - hFront) / (sampleSpan * 2)));

      const flash = this.buoyFlashes[i] / BUOY_FLASH_DURATION_SEC;
      const onCooldown = this.buoyCooldowns[i] > 0;
      const pulse = 0.5 + 0.5 * Math.sin(t * 3.4 + phase);

      if (flash > 0) {
        ringMat.color.setHex(0xfff1d6);
        ringMat.emissive.setHex(0xffd166);
        ringMat.emissiveIntensity = 1.1 + flash * 1.9;
        beaconMat.emissive.setHex(0xffffff);
        beaconMat.emissiveIntensity = 1.8 + flash * 2.2;
        poleMat.color.setHex(0xffd166);
      } else if (onCooldown) {
        ringMat.color.setHex(0x9a4d3f);
        ringMat.emissive.setHex(0x6b2819);
        ringMat.emissiveIntensity = 0.22;
        beaconMat.emissive.setHex(0x38bdf8);
        beaconMat.emissiveIntensity = 0.35 + pulse * 0.3;
        poleMat.color.setHex(0xa86455);
      } else {
        ringMat.color.setHex(0xff6b4a);
        ringMat.emissive.setHex(0xff4522);
        ringMat.emissiveIntensity = 0.45 + pulse * 0.25;
        beaconMat.emissive.setHex(0xff7a33);
        beaconMat.emissiveIntensity = 0.75 + pulse * 0.85;
        poleMat.color.setHex(0xff8062);
      }
    }
  }

  public getComboState(): StuntComboState {
    return {
      active: this.active,
      kind: this.kind,
      label: this.label,
      score: Math.round(this.rawScore),
      multiplier: this.multiplier,
      bankTimerRatio:
        this.active && this.bankDuration > 0 ? clamp01(this.bankTimer / this.bankDuration) : 0,
      lastBankedCash: this.lastBankedCash,
      lastBankedLabel: this.lastBankedLabel,
      resultBannerTimer: this.resultBannerTimer,
      busted: this.busted,
    };
  }

  public getStats(): StuntStatsState {
    return { ...this.stats };
  }

  public getBuoyBlips(): BuoyBlip[] {
    return SLALOM_BUOYS.map((buoy) => ({
      id: buoy.id,
      x: buoy.x,
      z: buoy.z,
      yaw: buoy.yaw,
      kind: 'buoy',
      color: buoy.color,
      label: buoy.label,
    }));
  }

  public dispose(): void {
    if (this.rootGroup && this.scene) {
      this.scene.remove(this.rootGroup);
    }
    for (const geo of this.sharedGeometries) {
      geo.dispose();
    }
    for (const mat of this.sharedMaterials) {
      mat.dispose();
    }
    this.sharedGeometries = [];
    this.sharedMaterials = [];
    this.buoyVisuals = [];
    this.rootGroup = null;
  }
}
