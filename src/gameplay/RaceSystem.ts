import * as THREE from 'three';
import type { ProceduralTexturePack } from '@/rendering/proceduralTextures';
import { createVehicleRig, type VehicleRig } from './VehicleFactory';
import { createBoatRig, type BoatRig } from './BoatFactory';
import { getWaveHeight, PIER_BOUNDS } from './WaterPhysics';

export const RACES_STORAGE_KEY = 'maynila_races_v1';
export const GHOSTS_STORAGE_KEY = 'maynila_race_ghosts_v1';

export const GHOST_SAMPLE_INTERVAL_SEC = 0.1; // 10 Hz
export const GHOST_MAX_SAMPLES_PER_LAP = 1200;
const SPLIT_DELTA_DURATION_SEC = 2.4;

export type RaceStatus = 'idle' | 'countdown' | 'racing' | 'finished';
export type RaceMode = 'car' | 'boat';

export interface RaceSummary {
  id: string;
  title: string;
  mode: RaceMode;
  laps: number;
  prize1stPhp: number;
  prize2ndPhp: number;
  prize3rdPhp: number;
  bestTimeSec: number | null;
  wins: number;
  bestLapSec: number | null;
  hasGhost: boolean;
}

export interface RaceState {
  status: RaceStatus;
  activeRaceId: string | null;
  activeTitle: string | null;
  mode: RaceMode;
  countdownSec: number;
  lastCountdownBeep: number;
  lap: number;
  totalLaps: number;
  gateIndex: number;
  totalGates: number;
  position: number;
  totalRacers: number;
  elapsedSec: number;
  distanceToGate: number;
  finishPosition: number | null;
  lastPrizePhp: number;
  resultBannerTimer: number;
  lastSplitDeltaSec: number | null;
  lastSplitDeltaTimer: number;
  ghostActive: boolean;
  bestLapSec: number | null;
}

export interface RacePerfStats {
  rivalMeshCount: number;
  rivalSpotLightCount: number;
  gatePoolCount: number;
  ghostActive: boolean;
}

export interface RaceUpdateResult {
  event?: 'countdown_tick' | 'go' | 'gate' | 'lap' | 'finished';
  countdownValue?: number;
  prizePhp?: number;
  finishPosition?: number;
  raceTitle?: string;
}

export interface RaceGate {
  x: number;
  y: number;
  z: number;
  radius: number;
}

export interface RaceDefinition {
  id: string;
  title: string;
  mode: RaceMode;
  laps: number;
  prize1stPhp: number;
  prize2ndPhp: number;
  prize3rdPhp: number;
  startPos: { x: number; y: number; z: number };
  startYaw: number;
  gates: RaceGate[];
}

export interface RaceRecord {
  bestTimeSec: number | null;
  wins: number;
  bestGateSplits: number[];
}

export type RaceRecordsMap = Record<string, RaceRecord>;

export interface GhostSample {
  t: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface GhostPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface GhostRecord {
  bestLapSec: number;
  samples: GhostSample[];
}

export type GhostRecordsMap = Record<string, GhostRecord>;

export interface RaceBlip {
  id: string;
  x: number;
  z: number;
  yaw: number;
  kind: 'racer' | 'race_gate';
  color: string;
  label: string;
}

const TOTAL_RACERS = 4; // Player + 3 AI rivals
const COUNTDOWN_DURATION_SEC = 3.0;
const RESULT_BANNER_DURATION_SEC = 5.5;
const CAR_RIG_Y = 0.56;
const CAR_GATE_RADIUS = 13;
const BOAT_GATE_RADIUS = 16;
const BAY_MAX_SAFE_X = -196;
const PIER_MARGIN = 6;

export const RACE_DEFINITIONS: readonly RaceDefinition[] = [
  {
    id: 'roxas-gp',
    title: 'Roxas Sunset Grand Prix',
    mode: 'car',
    laps: 2,
    prize1stPhp: 15000,
    prize2ndPhp: 7500,
    prize3rdPhp: 3500,
    // Starts on Roxas Blvd (-130, 140) heading north toward (-130, -10)
    startPos: { x: -130, y: CAR_RIG_Y, z: 140 },
    startYaw: Math.PI,
    gates: [
      { x: -130, y: 0.2, z: -10, radius: CAR_GATE_RADIUS },
      { x: -130, y: 0.2, z: -210, radius: CAR_GATE_RADIUS },
      { x: -30, y: 0.2, z: -210, radius: CAR_GATE_RADIUS },
      { x: -30, y: 0.2, z: -10, radius: CAR_GATE_RADIUS },
      { x: -30, y: 0.2, z: 190, radius: CAR_GATE_RADIUS },
      { x: -130, y: 0.2, z: 190, radius: CAR_GATE_RADIUS },
      { x: -130, y: 0.2, z: 140, radius: CAR_GATE_RADIUS },
    ],
  },
  {
    id: 'bgc-circuit',
    title: 'BGC Midnight Circuit',
    mode: 'car',
    laps: 2,
    prize1stPhp: 18000,
    prize2ndPhp: 9000,
    prize3rdPhp: 4000,
    // Flat CBD loop strictly on Ayala/Intramuros/North Skyline/Central EDSA (avoids x=170 Skyway)
    startPos: { x: -30, y: CAR_RIG_Y, z: -110 },
    startYaw: Math.PI,
    gates: [
      { x: -30, y: 0.2, z: -210, radius: CAR_GATE_RADIUS },
      { x: 70, y: 0.2, z: -210, radius: CAR_GATE_RADIUS },
      { x: 70, y: 0.2, z: -10, radius: CAR_GATE_RADIUS },
      { x: -30, y: 0.2, z: -10, radius: CAR_GATE_RADIUS },
      { x: -30, y: 0.2, z: -110, radius: CAR_GATE_RADIUS },
    ],
  },
  {
    id: 'bay-regatta',
    title: 'Manila Bay Bangka Regatta',
    mode: 'boat',
    laps: 2,
    prize1stPhp: 20000,
    prize2ndPhp: 10000,
    prize3rdPhp: 5000,
    // Open-water loop west of shore (x <= -210) with every leg >= 12m clear of Sunset Pier
    startPos: { x: -210, y: 0.04, z: 48 },
    startYaw: Math.atan2(-248 - -210, 122 - 48),
    gates: [
      { x: -248, y: 0, z: 122, radius: BOAT_GATE_RADIUS },
      { x: -292, y: 0, z: 10, radius: BOAT_GATE_RADIUS },
      { x: -265, y: 0, z: -120, radius: BOAT_GATE_RADIUS },
      { x: -222, y: 0, z: -205, radius: BOAT_GATE_RADIUS },
      { x: -270, y: 0, z: -28, radius: BOAT_GATE_RADIUS },
      { x: -268, y: 0, z: 30, radius: BOAT_GATE_RADIUS },
      { x: -210, y: 0, z: 48, radius: BOAT_GATE_RADIUS },
    ],
  },
];

const RACE_MAP = new Map<string, RaceDefinition>(RACE_DEFINITIONS.map((r) => [r.id, r]));

interface RivalProfile {
  name: string;
  colorHex: string;
  vehicleColorIndex: number;
  carSpeedBase: number;
  boatSpeedBase: number;
}

const RIVAL_PROFILES: readonly RivalProfile[] = [
  {
    name: 'Mateo Cruz',
    colorHex: '#e879f9',
    vehicleColorIndex: 1,
    carSpeedBase: 26.8,
    boatSpeedBase: 16.4,
  },
  {
    name: 'Tala Reyes',
    colorHex: '#fb7185',
    vehicleColorIndex: 2,
    carSpeedBase: 25.4,
    boatSpeedBase: 15.6,
  },
  {
    name: 'Rico Santos',
    colorHex: '#c084fc',
    vehicleColorIndex: 3,
    carSpeedBase: 24.2,
    boatSpeedBase: 14.8,
  },
];

interface RivalRuntime {
  id: string;
  profile: RivalProfile;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  lap: number;
  gateIndex: number;
  finished: boolean;
  finishTimeSec: number | null;
  carRig: VehicleRig | null;
  boatRig: BoatRig | null;
  fallbackMesh: THREE.Mesh | null;
  meshCount: number;
  spotLightCount: number;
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

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function sanitizeGateSplits(raw: unknown, maxLen: number): number[] {
  if (!Array.isArray(raw)) return [];
  const limit = Math.min(raw.length, maxLen);
  const out: number[] = [];
  for (let i = 0; i < limit; i++) {
    const val = raw[i];
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
      out.push(round2(val));
    } else {
      out.push(0);
    }
  }
  while (out.length > 0 && out[out.length - 1] === 0) {
    out.pop();
  }
  return out;
}

export function sanitizeRaceRecords(raw: unknown): RaceRecordsMap {
  const result: RaceRecordsMap = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return result;
  }

  for (const [id, entry] of Object.entries(raw as Record<string, unknown>)) {
    const race = RACE_MAP.get(id);
    if (!race || !entry || typeof entry !== 'object' || Array.isArray(entry)) {
      continue;
    }
    const obj = entry as Record<string, unknown>;
    const bestTimeSec =
      typeof obj.bestTimeSec === 'number' && Number.isFinite(obj.bestTimeSec) && obj.bestTimeSec > 0
        ? round2(obj.bestTimeSec)
        : null;
    const wins =
      typeof obj.wins === 'number' && Number.isFinite(obj.wins) && obj.wins >= 0
        ? Math.floor(obj.wins)
        : 0;
    const bestGateSplits = sanitizeGateSplits(obj.bestGateSplits, race.laps * race.gates.length);
    result[id] = { bestTimeSec, wins, bestGateSplits };
  }

  return result;
}

export function loadRaceRecords(): RaceRecordsMap {
  const storage = getSafeStorage();
  if (!storage) return {};
  try {
    const raw = storage.getItem(RACES_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return sanitizeRaceRecords(parsed);
  } catch {
    return {};
  }
}

export function saveRaceRecords(records: RaceRecordsMap): void {
  const storage = getSafeStorage();
  if (!storage) return;
  try {
    const sanitized = sanitizeRaceRecords(records);
    storage.setItem(RACES_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore quota or restricted-context storage errors
  }
}

export function sanitizeGhostRecords(raw: unknown): GhostRecordsMap {
  const result: GhostRecordsMap = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return result;
  }

  for (const [id, entry] of Object.entries(raw as Record<string, unknown>)) {
    if (!RACE_MAP.has(id) || !entry || typeof entry !== 'object' || Array.isArray(entry)) {
      continue;
    }
    const obj = entry as Record<string, unknown>;
    const bestLapSec =
      typeof obj.bestLapSec === 'number' && Number.isFinite(obj.bestLapSec) && obj.bestLapSec > 0
        ? round2(obj.bestLapSec)
        : null;
    if (bestLapSec === null || !Array.isArray(obj.samples)) {
      continue;
    }

    const samples: GhostSample[] = [];
    for (let i = 0; i < obj.samples.length && samples.length < GHOST_MAX_SAMPLES_PER_LAP; i++) {
      const s = obj.samples[i];
      if (!s || typeof s !== 'object' || Array.isArray(s)) continue;
      const so = s as Record<string, unknown>;
      if (
        typeof so.t !== 'number' || !Number.isFinite(so.t) || so.t < 0 ||
        typeof so.x !== 'number' || !Number.isFinite(so.x) ||
        typeof so.y !== 'number' || !Number.isFinite(so.y) ||
        typeof so.z !== 'number' || !Number.isFinite(so.z) ||
        typeof so.yaw !== 'number' || !Number.isFinite(so.yaw)
      ) {
        continue;
      }
      samples.push({
        t: round2(so.t),
        x: round2(so.x),
        y: round2(so.y),
        z: round2(so.z),
        yaw: round3(so.yaw),
      });
    }

    if (samples.length === 0) continue;
    samples.sort((a, b) => a.t - b.t);
    result[id] = { bestLapSec, samples };
  }

  return result;
}

export function loadGhostRecords(): GhostRecordsMap {
  const storage = getSafeStorage();
  if (!storage) return {};
  try {
    const raw = storage.getItem(GHOSTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return sanitizeGhostRecords(parsed);
  } catch {
    return {};
  }
}

export function saveGhostRecords(records: GhostRecordsMap): void {
  const storage = getSafeStorage();
  if (!storage) return;
  try {
    const sanitized = sanitizeGhostRecords(records);
    storage.setItem(GHOSTS_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore quota or restricted-context storage errors
  }
}

function wrapAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Smoothly interpolates a recorded ghost sample trace at `lapElapsedSec`.
 * Uses linear interpolation for position and shortest-arc interpolation for yaw.
 */
export function sampleGhostPose(
  samples: readonly GhostSample[],
  lapElapsedSec: number,
): GhostPose | null {
  const len = samples.length;
  if (len === 0) return null;
  if (len === 1) {
    const only = samples[0];
    return { x: only.x, y: only.y, z: only.z, yaw: only.yaw };
  }

  const t = Number.isFinite(lapElapsedSec) ? lapElapsedSec : samples[0].t;
  if (t <= samples[0].t) {
    const first = samples[0];
    return { x: first.x, y: first.y, z: first.z, yaw: first.yaw };
  }
  const last = samples[len - 1];
  if (t >= last.t) {
    return { x: last.x, y: last.y, z: last.z, yaw: last.yaw };
  }

  // Binary search for bracket [lo, lo + 1] such that samples[lo].t <= t <= samples[lo + 1].t
  let lo = 0;
  let hi = len - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].t <= t) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const a = samples[lo];
  const b = samples[hi];
  const span = b.t - a.t;
  const alpha = span > 1e-6 ? clamp((t - a.t) / span, 0, 1) : 0;

  return {
    x: a.x + (b.x - a.x) * alpha,
    y: a.y + (b.y - a.y) * alpha,
    z: a.z + (b.z - a.z) * alpha,
    yaw: wrapAngle(a.yaw + wrapAngle(b.yaw - a.yaw) * alpha),
  };
}

function ensureNormals(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  if (!geo.attributes.normal) {
    geo.computeVertexNormals();
  }
  return geo;
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function segmentLength(ax: number, az: number, bx: number, bz: number): number {
  return Math.max(1, Math.hypot(bx - ax, bz - az));
}

function optimizeRivalHierarchy(
  root: THREE.Object3D,
  animatedPivots: Set<THREE.Object3D>,
): { meshCount: number; spotLightCount: number } {
  const lightsToRemove: THREE.Object3D[] = [];
  let meshCount = 0;

  root.traverse((obj) => {
    if (obj instanceof THREE.SpotLight || obj instanceof THREE.PointLight) {
      lightsToRemove.push(obj);
      return;
    }
    if (obj instanceof THREE.Mesh) {
      meshCount += 1;
      obj.castShadow = false;
      obj.receiveShadow = false;
      if (obj !== root && !animatedPivots.has(obj)) {
        obj.matrixAutoUpdate = false;
        obj.updateMatrix();
      }
    } else if (obj !== root && !animatedPivots.has(obj) && obj.children.length === 0) {
      obj.matrixAutoUpdate = false;
      obj.updateMatrix();
    }
  });

  for (const light of lightsToRemove) {
    light.parent?.remove(light);
  }

  return { meshCount, spotLightCount: 0 };
}

export class RaceSystem {
  private readonly scene: THREE.Scene | null;
  private readonly textures: ProceduralTexturePack | null;
  private records: RaceRecordsMap;
  private ghostRecords: GhostRecordsMap;

  private status: RaceStatus = 'idle';
  private activeRace: RaceDefinition | null = null;
  private countdownSec = 0;
  private lastCountdownBeep = 0;
  private lap = 1;
  private gateIndex = 0;
  private raceElapsedSec = 0;
  private lapElapsedSec = 0;
  private distanceToGate = 0;
  private position = 1;
  private finishPosition: number | null = null;
  private lastPrizePhp = 0;
  private resultBannerTimer = 0;
  private lastSplitDeltaSec: number | null = null;
  private lastSplitDeltaTimer = 0;
  private runGateSplits: number[] = [];

  // Ghost recording & playback
  private ghostActive = false;
  private activeGhostSamples: GhostSample[] = [];
  private currentLapSamples: GhostSample[] = [];
  private sampleAccumSec = 0;
  private prevPlayerX = 0;
  private prevPlayerZ = 0;
  private hasPrevPlayerPos = false;
  private lastPlayerYaw = 0;

  private rivals: RivalRuntime[] = [];
  private rivalMeshCount = 0;
  private rivalSpotLightCount = 0;

  // 3D visuals (created only when scene !== null)
  private rootGroup: THREE.Group | null = null;
  private rivalGroup: THREE.Group | null = null;
  private activeGateGroup: THREE.Group | null = null;
  private activeGateRing: THREE.Mesh | null = null;
  private activeGatePillar: THREE.Mesh | null = null;
  private activeGatePillarMat: THREE.MeshBasicMaterial | null = null;
  private activeGateBase: THREE.Mesh | null = null;
  private previewGateGroup: THREE.Group | null = null;
  private previewGateRing: THREE.Mesh | null = null;

  // Shared / pooled gate and fallback resources (disposed once in dispose())
  private gateGeometries: THREE.BufferGeometry[] = [];
  private gateMaterials: THREE.Material[] = [];
  private fallbackCarGeo: THREE.BufferGeometry | null = null;
  private fallbackCarMats: Map<string, THREE.MeshStandardMaterial> = new Map();

  // Lightweight reusable translucent cyan-gold ghost rig (disposed on abandon/finish/dispose)
  private ghostGroup: THREE.Group | null = null;
  private ghostMode: RaceMode | null = null;
  private ghostGeometries: THREE.BufferGeometry[] = [];
  private ghostMaterials: THREE.Material[] = [];

  // Cached gate transform state to skip redundant matrix/material writes
  private lastGateVisible = false;
  private lastGateX = Number.NaN;
  private lastGateY = Number.NaN;
  private lastGateZ = Number.NaN;
  private lastGateYaw = Number.NaN;
  private lastGateRingScale = Number.NaN;
  private lastGateBaseY = Number.NaN;
  private lastGateBaseScale = Number.NaN;
  private lastPillarOpacity = Number.NaN;
  private lastPreviewVisible = false;
  private lastPreviewX = Number.NaN;
  private lastPreviewY = Number.NaN;
  private lastPreviewZ = Number.NaN;
  private lastPreviewYaw = Number.NaN;
  private lastPreviewScale = Number.NaN;

  constructor(scene: THREE.Scene | null, textures: ProceduralTexturePack | null = null) {
    this.scene = scene;
    this.textures = textures;
    this.records = loadRaceRecords();
    this.ghostRecords = loadGhostRecords();

    if (this.scene) {
      this.buildVisuals(this.scene);
    }
  }

  private trackGateGeo<T extends THREE.BufferGeometry>(geo: T): T {
    ensureNormals(geo);
    this.gateGeometries.push(geo);
    return geo;
  }

  private trackGateMat<T extends THREE.Material>(mat: T): T {
    this.gateMaterials.push(mat);
    return mat;
  }

  private buildVisuals(scene: THREE.Scene): void {
    const root = new THREE.Group();
    root.name = 'race-system-root';
    this.rootGroup = root;

    const rivalGroup = new THREE.Group();
    rivalGroup.name = 'race-rivals';
    root.add(rivalGroup);
    this.rivalGroup = rivalGroup;

    // Active vertical pulsing teal-gold gate ring + subtle pillar
    const activeGroup = new THREE.Group();
    activeGroup.name = 'race-active-gate';
    activeGroup.visible = false;

    const activeRingGeo = this.trackGateGeo(new THREE.TorusGeometry(5.2, 0.36, 12, 40));
    const activeRingMat = this.trackGateMat(
      new THREE.MeshBasicMaterial({
        color: '#2dd4bf',
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
      }),
    );
    const activeRing = new THREE.Mesh(activeRingGeo, activeRingMat);
    activeRing.castShadow = false;
    activeRing.receiveShadow = false;
    activeGroup.add(activeRing);

    const activeInnerRingGeo = this.trackGateGeo(new THREE.TorusGeometry(4.75, 0.14, 10, 36));
    const activeInnerRingMat = this.trackGateMat(
      new THREE.MeshBasicMaterial({
        color: '#fbbf24',
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      }),
    );
    const activeInnerRing = new THREE.Mesh(activeInnerRingGeo, activeInnerRingMat);
    activeInnerRing.castShadow = false;
    activeInnerRing.receiveShadow = false;
    activeInnerRing.matrixAutoUpdate = false;
    activeInnerRing.updateMatrix();
    activeGroup.add(activeInnerRing);

    const pillarGeo = this.trackGateGeo(new THREE.CylinderGeometry(1.1, 2.2, 24, 20, 1, true));
    const pillarMat = this.trackGateMat(
      new THREE.MeshBasicMaterial({
        color: '#fbbf24',
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    );
    const pillar = new THREE.Mesh(pillarGeo, pillarMat);
    pillar.position.y = 9.5;
    pillar.castShadow = false;
    pillar.receiveShadow = false;
    activeGroup.add(pillar);

    const baseGeo = this.trackGateGeo(new THREE.RingGeometry(2.6, 5.4, 32));
    baseGeo.rotateX(-Math.PI * 0.5);
    const baseMat = this.trackGateMat(
      new THREE.MeshBasicMaterial({
        color: '#14b8a6',
        transparent: true,
        opacity: 0.3,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    );
    const base = new THREE.Mesh(baseGeo, baseMat);
    base.position.y = -2.4;
    base.castShadow = false;
    base.receiveShadow = false;
    activeGroup.add(base);

    root.add(activeGroup);
    this.activeGateGroup = activeGroup;
    this.activeGateRing = activeRing;
    this.activeGatePillar = pillar;
    this.activeGatePillarMat = pillarMat;
    this.activeGateBase = base;

    // Preview ring for the following gate
    const previewGroup = new THREE.Group();
    previewGroup.name = 'race-preview-gate';
    previewGroup.visible = false;

    const previewRingGeo = this.trackGateGeo(new THREE.TorusGeometry(4.6, 0.2, 8, 32));
    const previewRingMat = this.trackGateMat(
      new THREE.MeshBasicMaterial({
        color: '#fde68a',
        transparent: true,
        opacity: 0.3,
        depthWrite: false,
      }),
    );
    const previewRing = new THREE.Mesh(previewRingGeo, previewRingMat);
    previewRing.castShadow = false;
    previewRing.receiveShadow = false;
    previewGroup.add(previewRing);

    root.add(previewGroup);
    this.previewGateGroup = previewGroup;
    this.previewGateRing = previewRing;

    scene.add(root);
  }

  private getPooledFallbackCarGeo(): THREE.BufferGeometry {
    if (!this.fallbackCarGeo) {
      this.fallbackCarGeo = ensureNormals(new THREE.BoxGeometry(2.0, 1.0, 4.3));
    }
    return this.fallbackCarGeo;
  }

  private getPooledFallbackCarMat(colorHex: string): THREE.MeshStandardMaterial {
    let mat = this.fallbackCarMats.get(colorHex);
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({
        color: colorHex,
        roughness: 0.35,
        metalness: 0.4,
      });
      this.fallbackCarMats.set(colorHex, mat);
    }
    return mat;
  }

  private ensureGhostRig(mode: RaceMode): void {
    if (!this.rootGroup) return;
    if (this.ghostGroup && this.ghostMode === mode) {
      this.ghostGroup.visible = true;
      return;
    }

    // Mode changed or first spawn: clean any old ghost shell so only ONE exists
    this.clearGhostRig();

    const group = new THREE.Group();
    group.name = 'race-ghost-rig';
    group.visible = true;

    const cyanMat = new THREE.MeshBasicMaterial({
      color: '#22d3ee',
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const goldMat = new THREE.MeshBasicMaterial({
      color: '#fbbf24',
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.ghostMaterials.push(cyanMat, goldMat);

    const addPart = (
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      x: number,
      y: number,
      z: number,
      rx = 0,
    ): void => {
      ensureNormals(geo);
      this.ghostGeometries.push(geo);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      if (rx !== 0) mesh.rotation.x = rx;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.renderOrder = 3;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      group.add(mesh);
    };

    if (mode === 'boat') {
      // Sleek translucent cyan-gold ghost bangka/cruiser hull
      addPart(new THREE.BoxGeometry(1.65, 0.55, 5.1), cyanMat, 0, 0.32, 0);
      addPart(new THREE.BoxGeometry(1.1, 0.42, 1.9), goldMat, 0, 0.78, -0.35);
      addPart(new THREE.ConeGeometry(0.84, 1.35, 4), cyanMat, 0, 0.38, 3.1, Math.PI * 0.5);
      addPart(new THREE.BoxGeometry(0.26, 0.06, 4.4), goldMat, 0, 0.62, 0.15);
    } else {
      // Sleek translucent cyan-gold ghost coupe silhouette
      addPart(new THREE.BoxGeometry(1.92, 0.54, 4.35), cyanMat, 0, 0.34, 0);
      addPart(new THREE.BoxGeometry(1.5, 0.48, 2.05), cyanMat, 0, 0.82, -0.2);
      addPart(new THREE.BoxGeometry(1.86, 0.09, 0.36), goldMat, 0, 0.76, -1.96);
      addPart(new THREE.BoxGeometry(0.26, 0.05, 4.1), goldMat, 0, 0.64, 0.05);
    }

    this.rootGroup.add(group);
    this.ghostGroup = group;
    this.ghostMode = mode;
  }

  private clearGhostRig(): void {
    if (this.ghostGroup) {
      this.rootGroup?.remove(this.ghostGroup);
      this.ghostGroup = null;
    }
    for (const g of this.ghostGeometries) g.dispose();
    for (const m of this.ghostMaterials) m.dispose();
    this.ghostGeometries = [];
    this.ghostMaterials = [];
    this.ghostMode = null;
  }

  private syncGhostVisual(): void {
    if (!this.ghostActive || this.activeGhostSamples.length === 0 || !this.activeRace) {
      if (this.ghostGroup) this.ghostGroup.visible = false;
      return;
    }
    const pose = sampleGhostPose(this.activeGhostSamples, this.lapElapsedSec);
    if (!pose) {
      if (this.ghostGroup) this.ghostGroup.visible = false;
      return;
    }
    if (this.rootGroup) {
      this.ensureGhostRig(this.activeRace.mode);
      if (this.ghostGroup) {
        this.ghostGroup.visible = true;
        this.ghostGroup.position.set(pose.x, pose.y, pose.z);
        this.ghostGroup.rotation.set(0, pose.yaw, 0);
      }
    }
  }

  private clearRivals(): void {
    for (const r of this.rivals) {
      if (r.carRig) {
        this.rivalGroup?.remove(r.carRig.root);
        r.carRig.dispose();
      }
      if (r.boatRig) {
        this.rivalGroup?.remove(r.boatRig.root);
        r.boatRig.dispose();
      }
      if (r.fallbackMesh) {
        this.rivalGroup?.remove(r.fallbackMesh);
        // Geometry & material are pooled and disposed in dispose()
      }
    }
    this.rivals = [];
    this.rivalMeshCount = 0;
    this.rivalSpotLightCount = 0;
  }

  private spawnRivals(race: RaceDefinition): void {
    this.clearRivals();

    const forwardX = Math.sin(race.startYaw);
    const forwardZ = Math.cos(race.startYaw);
    // Right-hand lateral perpendicular vector
    const rightX = Math.cos(race.startYaw);
    const rightZ = -Math.sin(race.startYaw);

    const gridOffsets =
      race.mode === 'boat'
        ? [
            { back: 1.5, side: 5.5 },
            { back: 8.0, side: -5.0 },
            { back: 12.0, side: 5.0 },
          ]
        : [
            { back: 0.4, side: 3.4 },
            { back: 7.2, side: -3.4 },
            { back: 10.6, side: 3.4 },
          ];

    let totalMeshes = 0;
    let totalSpotLights = 0;

    for (let i = 0; i < RIVAL_PROFILES.length; i++) {
      const profile = RIVAL_PROFILES[i];
      const off = gridOffsets[i];
      let rx = race.startPos.x - forwardX * off.back + rightX * off.side;
      let rz = race.startPos.z - forwardZ * off.back + rightZ * off.side;
      if (race.mode === 'boat') {
        rx = Math.min(rx, BAY_MAX_SAFE_X);
      }
      const ry =
        race.mode === 'boat'
          ? getWaveHeight(rx, rz, 0, 0) + 0.05
          : CAR_RIG_Y;

      let carRig: VehicleRig | null = null;
      let boatRig: BoatRig | null = null;
      let fallbackMesh: THREE.Mesh | null = null;
      let meshCount = 0;
      let spotLightCount = 0;

      if (this.rivalGroup) {
        if (race.mode === 'boat') {
          boatRig = createBoatRig(i === 0 ? 'speedboat' : 'bangka');
          boatRig.root.position.set(rx, ry, rz);
          boatRig.root.rotation.set(0, race.startYaw, 0);
          const stats = optimizeRivalHierarchy(boatRig.root, new Set([boatRig.propeller]));
          meshCount = stats.meshCount;
          spotLightCount = stats.spotLightCount;
          this.rivalGroup.add(boatRig.root);
        } else if (this.textures) {
          carRig = createVehicleRig('sportscar', this.textures, profile.vehicleColorIndex, {
            enableSpotLights: false,
          });
          carRig.root.position.set(rx, ry, rz);
          carRig.root.rotation.set(0, race.startYaw, 0);
          const stats = optimizeRivalHierarchy(carRig.root, new Set(carRig.wheels));
          meshCount = stats.meshCount;
          spotLightCount = stats.spotLightCount;
          this.rivalGroup.add(carRig.root);
        } else {
          // Headless/minimal-texture pooled fallback car chassis with valid normals
          fallbackMesh = new THREE.Mesh(
            this.getPooledFallbackCarGeo(),
            this.getPooledFallbackCarMat(profile.colorHex),
          );
          fallbackMesh.position.set(rx, ry, rz);
          fallbackMesh.rotation.y = race.startYaw;
          fallbackMesh.castShadow = false;
          fallbackMesh.receiveShadow = false;
          meshCount = 1;
          spotLightCount = 0;
          this.rivalGroup.add(fallbackMesh);
        }
      }

      totalMeshes += meshCount;
      totalSpotLights += spotLightCount;

      this.rivals.push({
        id: `rival-${i + 1}`,
        profile,
        x: rx,
        y: ry,
        z: rz,
        yaw: race.startYaw,
        speed: 0,
        lap: 1,
        gateIndex: 0,
        finished: false,
        finishTimeSec: null,
        carRig,
        boatRig,
        fallbackMesh,
        meshCount,
        spotLightCount,
      });
    }

    this.rivalMeshCount = totalMeshes;
    this.rivalSpotLightCount = totalSpotLights;
  }

  private getGateOrientationYaw(race: RaceDefinition, idx: number): number {
    const count = race.gates.length;
    const prev = idx === 0 ? race.startPos : race.gates[(idx - 1 + count) % count];
    const curr = race.gates[idx];
    return Math.atan2(curr.x - prev.x, curr.z - prev.z);
  }

  private syncGateVisuals(elapsedSec: number, rainIntensity: number): void {
    if (!this.activeGateGroup || !this.previewGateGroup) return;

    const showGates =
      this.activeRace !== null && (this.status === 'countdown' || this.status === 'racing');

    if (!showGates || !this.activeRace) {
      if (this.lastGateVisible) {
        this.activeGateGroup.visible = false;
        this.lastGateVisible = false;
      }
      if (this.lastPreviewVisible) {
        this.previewGateGroup.visible = false;
        this.lastPreviewVisible = false;
      }
      return;
    }

    const race = this.activeRace;
    const currGate = race.gates[this.gateIndex];
    const isBoat = race.mode === 'boat';

    const currY = isBoat
      ? getWaveHeight(currGate.x, currGate.z, elapsedSec, rainIntensity) + 2.8
      : currGate.y + 2.6;
    const currYaw = this.getGateOrientationYaw(race, this.gateIndex);

    if (!this.lastGateVisible) {
      this.activeGateGroup.visible = true;
      this.lastGateVisible = true;
    }
    if (
      Math.abs(currGate.x - this.lastGateX) > 1e-3 ||
      Math.abs(currY - this.lastGateY) > 1e-3 ||
      Math.abs(currGate.z - this.lastGateZ) > 1e-3
    ) {
      this.activeGateGroup.position.set(currGate.x, currY, currGate.z);
      this.lastGateX = currGate.x;
      this.lastGateY = currY;
      this.lastGateZ = currGate.z;
    }
    if (Math.abs(currYaw - this.lastGateYaw) > 1e-3 || Number.isNaN(this.lastGateYaw)) {
      this.activeGateGroup.rotation.y = currYaw;
      this.lastGateYaw = currYaw;
    }

    const baseScale = isBoat ? 1.2 : 1.0;
    const pulse = 1 + Math.sin(elapsedSec * 4.6) * 0.08;
    const ringScale = baseScale * pulse;
    if (
      this.activeGateRing &&
      (Math.abs(ringScale - this.lastGateRingScale) > 0.002 || Number.isNaN(this.lastGateRingScale))
    ) {
      this.activeGateRing.scale.set(ringScale, ringScale, 1);
      this.lastGateRingScale = ringScale;
    }
    if (this.activeGatePillar) {
      this.activeGatePillar.rotation.y = elapsedSec * 0.7;
      const nextOpacity = 0.14 + Math.sin(elapsedSec * 3.8) * 0.05;
      if (
        this.activeGatePillarMat &&
        (Math.abs(nextOpacity - this.lastPillarOpacity) > 0.004 ||
          Number.isNaN(this.lastPillarOpacity))
      ) {
        this.activeGatePillarMat.opacity = nextOpacity;
        this.lastPillarOpacity = nextOpacity;
      }
    }
    if (this.activeGateBase) {
      const baseY = isBoat ? -2.65 : -2.42;
      if (baseY !== this.lastGateBaseY) {
        this.activeGateBase.position.y = baseY;
        this.lastGateBaseY = baseY;
      }
      const basePulse = baseScale * (0.96 + Math.sin(elapsedSec * 3.2) * 0.07);
      if (
        Math.abs(basePulse - this.lastGateBaseScale) > 0.002 ||
        Number.isNaN(this.lastGateBaseScale)
      ) {
        this.activeGateBase.scale.set(basePulse, 1, basePulse);
        this.lastGateBaseScale = basePulse;
      }
    }

    // Show preview gate unless we're on the very last gate of the final lap
    const isFinalGate = this.lap >= race.laps && this.gateIndex === race.gates.length - 1;
    if (isFinalGate) {
      if (this.lastPreviewVisible) {
        this.previewGateGroup.visible = false;
        this.lastPreviewVisible = false;
      }
    } else {
      const nextIdx = (this.gateIndex + 1) % race.gates.length;
      const nextGate = race.gates[nextIdx];
      const nextY = isBoat
        ? getWaveHeight(nextGate.x, nextGate.z, elapsedSec, rainIntensity) + 2.5
        : nextGate.y + 2.4;
      const nextYaw = this.getGateOrientationYaw(race, nextIdx);

      if (!this.lastPreviewVisible) {
        this.previewGateGroup.visible = true;
        this.lastPreviewVisible = true;
      }
      if (
        Math.abs(nextGate.x - this.lastPreviewX) > 1e-3 ||
        Math.abs(nextY - this.lastPreviewY) > 1e-3 ||
        Math.abs(nextGate.z - this.lastPreviewZ) > 1e-3
      ) {
        this.previewGateGroup.position.set(nextGate.x, nextY, nextGate.z);
        this.lastPreviewX = nextGate.x;
        this.lastPreviewY = nextY;
        this.lastPreviewZ = nextGate.z;
      }
      if (Math.abs(nextYaw - this.lastPreviewYaw) > 1e-3 || Number.isNaN(this.lastPreviewYaw)) {
        this.previewGateGroup.rotation.y = nextYaw;
        this.lastPreviewYaw = nextYaw;
      }
      const previewScale = isBoat ? 1.15 : 0.95;
      if (this.previewGateRing && previewScale !== this.lastPreviewScale) {
        this.previewGateRing.scale.set(previewScale, previewScale, 1);
        this.lastPreviewScale = previewScale;
      }
    }
  }

  private computeProgress(
    race: RaceDefinition,
    lap: number,
    gateIdx: number,
    x: number,
    z: number,
    finished: boolean,
  ): number {
    const totalGates = race.gates.length;
    if (finished) {
      return race.laps * totalGates + 100;
    }
    const target = race.gates[gateIdx];
    const prev = gateIdx === 0 ? race.startPos : race.gates[gateIdx - 1];
    const segLen = segmentLength(prev.x, prev.z, target.x, target.z);
    const dist = Math.hypot(target.x - x, target.z - z);
    const frac = clamp(1 - dist / segLen, 0, 1);
    return (lap - 1) * totalGates + gateIdx + frac;
  }

  private updateRivals(
    dt: number,
    race: RaceDefinition,
    playerPos: { x: number; y: number; z: number },
    playerProgress: number,
    elapsedSec: number,
    rainIntensity: number,
  ): void {
    const isBoat = race.mode === 'boat';
    const minSep = isBoat ? 6.5 : 4.8;

    for (let i = 0; i < this.rivals.length; i++) {
      const rival = this.rivals[i];
      const target = race.gates[rival.gateIndex];
      const dx = target.x - rival.x;
      const dz = target.z - rival.z;
      const dist = Math.hypot(dx, dz);

      const desiredYaw = Math.atan2(dx, dz);
      const yawErr = wrapAngle(desiredYaw - rival.yaw);
      const turnRate = isBoat ? 1.85 : 2.65;
      rival.yaw = wrapAngle(rival.yaw + clamp(yawErr, -turnRate * dt, turnRate * dt));

      // Mild rubber-banding to keep races competitive without feeling unfair
      const rivalProgress = this.computeProgress(
        race,
        rival.lap,
        rival.gateIndex,
        rival.x,
        rival.z,
        rival.finished,
      );
      const gap = rivalProgress - playerProgress;
      let rubber = 1.0;
      if (gap < -0.35) {
        rubber = clamp(1.0 + (-gap - 0.35) * 0.14, 1.0, 1.18);
      } else if (gap > 0.55) {
        rubber = clamp(1.0 - (gap - 0.55) * 0.12, 0.85, 1.0);
      }

      const cornerSlow = Math.abs(yawErr) > 0.45 ? 0.72 : Math.abs(yawErr) > 0.22 ? 0.88 : 1.0;
      const baseSpeed = isBoat ? rival.profile.boatSpeedBase : rival.profile.carSpeedBase;
      const targetSpeed = rival.finished ? baseSpeed * 0.4 : baseSpeed * rubber * cornerSlow;
      const accel = isBoat ? 10.5 : 16.0;
      if (rival.speed < targetSpeed) {
        rival.speed = Math.min(targetSpeed, rival.speed + accel * dt);
      } else {
        rival.speed = Math.max(targetSpeed, rival.speed - accel * 1.2 * dt);
      }

      rival.x += Math.sin(rival.yaw) * rival.speed * dt;
      rival.z += Math.cos(rival.yaw) * rival.speed * dt;

      // Keep boats safely west of shoreline and clear of Sunset Pier
      if (isBoat) {
        rival.x = Math.min(rival.x, BAY_MAX_SAFE_X);
        if (
          rival.z > PIER_BOUNDS.minZ - PIER_MARGIN &&
          rival.z < PIER_BOUNDS.maxZ + PIER_MARGIN &&
          rival.x > PIER_BOUNDS.minX - PIER_MARGIN
        ) {
          rival.x = PIER_BOUNDS.minX - PIER_MARGIN;
        }
      }

      // Check rival gate progression
      if (!rival.finished && dist <= target.radius) {
        if (rival.gateIndex + 1 >= race.gates.length) {
          if (rival.lap >= race.laps) {
            rival.finished = true;
            rival.finishTimeSec = this.raceElapsedSec;
          } else {
            rival.lap += 1;
            rival.gateIndex = 0;
          }
        } else {
          rival.gateIndex += 1;
        }
      }
    }

    // Contact-free separation between rivals and relative to player
    for (let i = 0; i < this.rivals.length; i++) {
      const a = this.rivals[i];
      for (let j = i + 1; j < this.rivals.length; j++) {
        const b = this.rivals[j];
        const sx = b.x - a.x;
        const sz = b.z - a.z;
        const d = Math.hypot(sx, sz);
        if (d > 0.001 && d < minSep) {
          const push = (minSep - d) * 0.5;
          const nx = sx / d;
          const nz = sz / d;
          a.x -= nx * push;
          a.z -= nz * push;
          b.x += nx * push;
          b.z += nz * push;
        }
      }

      const px = a.x - playerPos.x;
      const pz = a.z - playerPos.z;
      const pd = Math.hypot(px, pz);
      if (pd > 0.001 && pd < minSep) {
        const push = (minSep - pd) * 0.65;
        a.x += (px / pd) * push;
        a.z += (pz / pd) * push;
      }

      // Update rival elevation & 3D rigs
      if (isBoat) {
        const waveY = getWaveHeight(a.x, a.z, elapsedSec, rainIntensity);
        a.y = waveY + 0.05;
        if (a.boatRig) {
          a.boatRig.root.position.set(a.x, a.y, a.z);
          const pitch = Math.sin(elapsedSec * 2.2 + i) * 0.045 - Math.min(0.06, a.speed * 0.003);
          const roll = Math.cos(elapsedSec * 1.9 + i * 1.3) * 0.055;
          a.boatRig.root.rotation.set(pitch, a.yaw, roll);
          a.boatRig.propeller.rotation.z += dt * (4 + a.speed * 1.4);
        }
      } else {
        a.y = CAR_RIG_Y;
        if (a.carRig) {
          a.carRig.root.position.set(a.x, a.y, a.z);
          a.carRig.root.rotation.y = a.yaw;
          const wheelStep = (a.speed * dt) / 0.38;
          if (wheelStep !== 0) {
            for (let wi = 0; wi < a.carRig.wheels.length; wi++) {
              a.carRig.wheels[wi].rotation.x += wheelStep;
            }
          }
        } else if (a.fallbackMesh) {
          a.fallbackMesh.position.set(a.x, a.y, a.z);
          a.fallbackMesh.rotation.y = a.yaw;
        }
      }
    }
  }

  private computePlayerPosition(
    race: RaceDefinition,
    playerPos: { x: number; y: number; z: number },
  ): number {
    const playerProgress = this.computeProgress(
      race,
      this.lap,
      this.gateIndex,
      playerPos.x,
      playerPos.z,
      this.status === 'finished',
    );
    let rank = 1;
    for (const r of this.rivals) {
      if (r.finished && this.status !== 'finished') {
        rank += 1;
        continue;
      }
      const rp = this.computeProgress(race, r.lap, r.gateIndex, r.x, r.z, r.finished);
      if (rp > playerProgress) {
        rank += 1;
      }
    }
    return rank;
  }

  private prizeForPosition(race: RaceDefinition, pos: number): number {
    if (pos === 1) return race.prize1stPhp;
    if (pos === 2) return race.prize2ndPhp;
    if (pos === 3) return race.prize3rdPhp;
    return 0;
  }

  private resolvePlayerYaw(
    playerPos: { x: number; y: number; z: number },
    explicitYaw?: number,
  ): number {
    if (typeof explicitYaw === 'number' && Number.isFinite(explicitYaw)) {
      this.lastPlayerYaw = explicitYaw;
    } else if (this.hasPrevPlayerPos) {
      const dx = playerPos.x - this.prevPlayerX;
      const dz = playerPos.z - this.prevPlayerZ;
      if (dx * dx + dz * dz > 0.0001) {
        this.lastPlayerYaw = Math.atan2(dx, dz);
      }
    }
    this.prevPlayerX = playerPos.x;
    this.prevPlayerZ = playerPos.z;
    this.hasPrevPlayerPos = true;
    return this.lastPlayerYaw;
  }

  private pushGhostSample(
    t: number,
    playerPos: { x: number; y: number; z: number },
    yaw: number,
  ): void {
    if (this.currentLapSamples.length >= GHOST_MAX_SAMPLES_PER_LAP) return;
    this.currentLapSamples.push({
      t: round2(t),
      x: round2(playerPos.x),
      y: round2(playerPos.y),
      z: round2(playerPos.z),
      yaw: round3(yaw),
    });
  }

  private finalizeCompletedLap(
    race: RaceDefinition,
    playerPos: { x: number; y: number; z: number },
    yaw: number,
  ): void {
    const lapTimeSec = round2(this.lapElapsedSec);
    if (lapTimeSec > 0 && this.currentLapSamples.length > 0) {
      const last = this.currentLapSamples[this.currentLapSamples.length - 1];
      if (this.lapElapsedSec - last.t > 0.001) {
        this.pushGhostSample(this.lapElapsedSec, playerPos, yaw);
      }
      const existing = this.ghostRecords[race.id];
      if (!existing || lapTimeSec < existing.bestLapSec) {
        const snapshot = this.currentLapSamples.slice();
        this.ghostRecords[race.id] = { bestLapSec: lapTimeSec, samples: snapshot };
        saveGhostRecords(this.ghostRecords);
        this.activeGhostSamples = snapshot;
      }
    }
  }

  startRace(
    id: string,
  ): { title: string; mode: RaceMode; startPos: { x: number; y: number; z: number }; startYaw: number } | null {
    const race = RACE_MAP.get(id);
    if (!race || race.gates.length === 0) return null;

    this.activeRace = race;
    this.status = 'countdown';
    this.countdownSec = COUNTDOWN_DURATION_SEC;
    this.lastCountdownBeep = 4; // First update emits countdown_tick for 3
    this.lap = 1;
    this.gateIndex = 0;
    this.raceElapsedSec = 0;
    this.lapElapsedSec = 0;
    this.position = 1;
    this.finishPosition = null;
    this.lastPrizePhp = 0;
    this.resultBannerTimer = 0;
    this.lastSplitDeltaSec = null;
    this.lastSplitDeltaTimer = 0;
    this.runGateSplits = [];

    // Prepare ghost playback from stored best lap (activates on GO)
    const savedGhost = this.ghostRecords[race.id];
    this.activeGhostSamples = savedGhost ? savedGhost.samples.slice() : [];
    this.ghostActive = false;
    this.currentLapSamples = [];
    this.sampleAccumSec = 0;
    this.hasPrevPlayerPos = false;
    this.lastPlayerYaw = race.startYaw;

    const firstGate = race.gates[0];
    const startY =
      race.mode === 'boat'
        ? getWaveHeight(race.startPos.x, race.startPos.z, 0, 0) + 0.06
        : race.startPos.y;

    this.distanceToGate = Math.hypot(
      firstGate.x - race.startPos.x,
      firstGate.z - race.startPos.z,
    );

    this.clearGhostRig();
    this.spawnRivals(race);
    this.syncGateVisuals(0, 0);

    return {
      title: race.title,
      mode: race.mode,
      startPos: { x: race.startPos.x, y: startY, z: race.startPos.z },
      startYaw: race.startYaw,
    };
  }

  abandonRace(): void {
    this.activeRace = null;
    this.status = 'idle';
    this.countdownSec = 0;
    this.lastCountdownBeep = 0;
    this.lap = 1;
    this.gateIndex = 0;
    this.raceElapsedSec = 0;
    this.lapElapsedSec = 0;
    this.distanceToGate = 0;
    this.position = 1;
    this.finishPosition = null;
    this.lastPrizePhp = 0;
    this.resultBannerTimer = 0;
    this.lastSplitDeltaSec = null;
    this.lastSplitDeltaTimer = 0;
    this.runGateSplits = [];
    this.ghostActive = false;
    this.activeGhostSamples = [];
    this.currentLapSamples = [];
    this.sampleAccumSec = 0;
    this.hasPrevPlayerPos = false;
    this.clearGhostRig();
    this.clearRivals();
    this.syncGateVisuals(0, 0);
  }

  update(
    dt: number,
    playerPos: { x: number; y: number; z: number },
    elapsedSec: number,
    rainIntensity = 0,
    playerYaw?: number,
  ): RaceUpdateResult {
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.25) : 0;

    if (this.status === 'idle' || !this.activeRace) {
      return {};
    }

    const race = this.activeRace;

    if (this.status === 'finished') {
      this.resultBannerTimer = Math.max(0, this.resultBannerTimer - safeDt);
      this.lastSplitDeltaTimer = Math.max(0, this.lastSplitDeltaTimer - safeDt);
      this.syncGateVisuals(elapsedSec, rainIntensity);
      if (this.resultBannerTimer <= 0) {
        this.clearRivals();
      }
      return {};
    }

    if (this.status === 'countdown') {
      this.countdownSec = Math.max(0, this.countdownSec - safeDt);
      const currGate = race.gates[this.gateIndex];
      this.distanceToGate = Math.hypot(currGate.x - playerPos.x, currGate.z - playerPos.z);

      // Keep boat rivals gently bobbing during countdown
      if (race.mode === 'boat') {
        for (let i = 0; i < this.rivals.length; i++) {
          const r = this.rivals[i];
          r.y = getWaveHeight(r.x, r.z, elapsedSec, rainIntensity) + 0.05;
          if (r.boatRig) {
            r.boatRig.root.position.y = r.y;
            r.boatRig.root.rotation.z = Math.cos(elapsedSec * 1.8 + i) * 0.04;
            r.boatRig.propeller.rotation.z += safeDt * 3.0;
          }
        }
      }

      this.syncGateVisuals(elapsedSec, rainIntensity);

      if (this.countdownSec <= 0) {
        this.status = 'racing';
        this.lastCountdownBeep = 0;
        this.lapElapsedSec = 0;
        this.sampleAccumSec = 0;
        this.currentLapSamples = [];
        const yaw = this.resolvePlayerYaw(playerPos, playerYaw);
        this.pushGhostSample(0, playerPos, yaw);
        this.ghostActive = this.activeGhostSamples.length > 0;
        this.syncGhostVisual();
        return { event: 'go', countdownValue: 0, raceTitle: race.title };
      }

      const ceilVal = Math.ceil(this.countdownSec);
      if (ceilVal < this.lastCountdownBeep && ceilVal >= 1) {
        this.lastCountdownBeep = ceilVal;
        return { event: 'countdown_tick', countdownValue: ceilVal, raceTitle: race.title };
      }
      return {};
    }

    // Active racing
    this.raceElapsedSec += safeDt;
    this.lapElapsedSec += safeDt;
    this.lastSplitDeltaTimer = Math.max(0, this.lastSplitDeltaTimer - safeDt);

    const yaw = this.resolvePlayerYaw(playerPos, playerYaw);
    this.sampleAccumSec += safeDt;
    while (this.sampleAccumSec + 1e-6 >= GHOST_SAMPLE_INTERVAL_SEC) {
      this.sampleAccumSec -= GHOST_SAMPLE_INTERVAL_SEC;
      this.pushGhostSample(this.lapElapsedSec, playerPos, yaw);
    }

    const playerProgress = this.computeProgress(
      race,
      this.lap,
      this.gateIndex,
      playerPos.x,
      playerPos.z,
      false,
    );
    this.updateRivals(safeDt, race, playerPos, playerProgress, elapsedSec, rainIntensity);

    const currGate = race.gates[this.gateIndex];
    const dist = Math.hypot(currGate.x - playerPos.x, currGate.z - playerPos.z);
    this.distanceToGate = dist;
    this.position = this.computePlayerPosition(race, playerPos);

    let result: RaceUpdateResult = {};

    if (dist <= currGate.radius) {
      // Checkpoint split delta calculation (cumulative gate index across all laps)
      const cumulativeIdx = (this.lap - 1) * race.gates.length + this.gateIndex;
      const splitTimeSec = round2(this.raceElapsedSec);
      this.runGateSplits[cumulativeIdx] = splitTimeSec;

      const existingRec = this.records[race.id];
      const prevBestSplit =
        existingRec?.bestGateSplits && cumulativeIdx < existingRec.bestGateSplits.length
          ? existingRec.bestGateSplits[cumulativeIdx]
          : 0;
      if (typeof prevBestSplit === 'number' && Number.isFinite(prevBestSplit) && prevBestSplit > 0) {
        this.lastSplitDeltaSec = round2(this.raceElapsedSec - prevBestSplit);
        this.lastSplitDeltaTimer = SPLIT_DELTA_DURATION_SEC;
      }

      if (this.gateIndex + 1 >= race.gates.length) {
        this.finalizeCompletedLap(race, playerPos, yaw);

        if (this.lap >= race.laps) {
          // Race finished!
          this.status = 'finished';
          this.finishPosition = this.position;
          this.lastPrizePhp = this.prizeForPosition(race, this.finishPosition);
          this.resultBannerTimer = RESULT_BANNER_DURATION_SEC;
          this.ghostActive = false;
          this.clearGhostRig();

          const existing: RaceRecord = existingRec ?? {
            bestTimeSec: null,
            wins: 0,
            bestGateSplits: [],
          };
          const roundedTime = round2(this.raceElapsedSec);
          const nextBest =
            existing.bestTimeSec === null || roundedTime < existing.bestTimeSec
              ? roundedTime
              : existing.bestTimeSec;
          const nextWins = this.finishPosition === 1 ? existing.wins + 1 : existing.wins;
          const maxGates = race.laps * race.gates.length;
          const mergedSplits: number[] = [];
          for (let si = 0; si < maxGates; si++) {
            const prev = existing.bestGateSplits[si] ?? 0;
            const curr = this.runGateSplits[si] ?? 0;
            if (prev > 0 && curr > 0) {
              mergedSplits[si] = Math.min(prev, curr);
            } else if (curr > 0) {
              mergedSplits[si] = curr;
            } else if (prev > 0) {
              mergedSplits[si] = prev;
            } else {
              mergedSplits[si] = 0;
            }
          }
          this.records[race.id] = {
            bestTimeSec: nextBest,
            wins: nextWins,
            bestGateSplits: sanitizeGateSplits(mergedSplits, maxGates),
          };
          saveRaceRecords(this.records);

          result = {
            event: 'finished',
            finishPosition: this.finishPosition,
            prizePhp: this.lastPrizePhp,
            raceTitle: race.title,
          };
        } else {
          // Start next lap (activate ghost immediately if Lap 1 recorded or prior ghost exists!)
          this.lap += 1;
          this.gateIndex = 0;
          this.lapElapsedSec = 0;
          this.sampleAccumSec = 0;
          this.currentLapSamples = [];
          this.pushGhostSample(0, playerPos, yaw);
          this.ghostActive = this.activeGhostSamples.length > 0;
          const nextGate = race.gates[0];
          this.distanceToGate = Math.hypot(nextGate.x - playerPos.x, nextGate.z - playerPos.z);
          result = { event: 'lap', raceTitle: race.title };
        }
      } else {
        this.gateIndex += 1;
        const nextGate = race.gates[this.gateIndex];
        this.distanceToGate = Math.hypot(nextGate.x - playerPos.x, nextGate.z - playerPos.z);
        result = { event: 'gate', raceTitle: race.title };
      }
    }

    this.syncGhostVisual();
    this.syncGateVisuals(elapsedSec, rainIntensity);
    return result;
  }

  getState(): RaceState {
    const activeGhost = this.activeRace ? this.ghostRecords[this.activeRace.id] : undefined;
    return {
      status: this.status,
      activeRaceId: this.activeRace?.id ?? null,
      activeTitle: this.activeRace?.title ?? null,
      mode: this.activeRace?.mode ?? 'car',
      countdownSec: this.countdownSec,
      lastCountdownBeep: this.lastCountdownBeep,
      lap: this.lap,
      totalLaps: this.activeRace?.laps ?? 0,
      gateIndex: this.gateIndex,
      totalGates: this.activeRace?.gates.length ?? 0,
      position: this.position,
      totalRacers: TOTAL_RACERS,
      elapsedSec: this.raceElapsedSec,
      distanceToGate: this.distanceToGate,
      finishPosition: this.finishPosition,
      lastPrizePhp: this.lastPrizePhp,
      resultBannerTimer: this.resultBannerTimer,
      lastSplitDeltaSec: this.lastSplitDeltaSec,
      lastSplitDeltaTimer: this.lastSplitDeltaTimer,
      ghostActive: this.ghostActive,
      bestLapSec: activeGhost?.bestLapSec ?? null,
    };
  }

  getSummaries(): RaceSummary[] {
    return RACE_DEFINITIONS.map((race) => {
      const rec = this.records[race.id];
      const ghost = this.ghostRecords[race.id];
      return {
        id: race.id,
        title: race.title,
        mode: race.mode,
        laps: race.laps,
        prize1stPhp: race.prize1stPhp,
        prize2ndPhp: race.prize2ndPhp,
        prize3rdPhp: race.prize3rdPhp,
        bestTimeSec: rec?.bestTimeSec ?? null,
        wins: rec?.wins ?? 0,
        bestLapSec: ghost?.bestLapSec ?? null,
        hasGhost: Boolean(ghost && ghost.samples.length > 0),
      };
    });
  }

  getPerfStats(): RacePerfStats {
    return {
      rivalMeshCount: this.rivalMeshCount,
      rivalSpotLightCount: this.rivalSpotLightCount,
      gatePoolCount: this.gateGeometries.length,
      ghostActive: this.ghostActive,
    };
  }

  getBlips(): RaceBlip[] {
    if (!this.activeRace || (this.status !== 'countdown' && this.status !== 'racing')) {
      return [];
    }

    const blips: RaceBlip[] = [];
    const gate = this.activeRace.gates[this.gateIndex];
    if (gate) {
      blips.push({
        id: `race-gate-${this.gateIndex}`,
        x: gate.x,
        z: gate.z,
        yaw: this.getGateOrientationYaw(this.activeRace, this.gateIndex),
        kind: 'race_gate',
        color: '#2dd4bf',
        label: `Gate ${this.gateIndex + 1}`,
      });
    }

    for (const r of this.rivals) {
      blips.push({
        id: r.id,
        x: r.x,
        z: r.z,
        yaw: r.yaw,
        kind: 'racer',
        color: r.profile.colorHex,
        label: r.profile.name,
      });
    }

    return blips;
  }

  dispose(): void {
    this.clearGhostRig();
    this.clearRivals();

    if (this.rootGroup && this.scene) {
      this.scene.remove(this.rootGroup);
    }

    for (const g of this.gateGeometries) g.dispose();
    for (const m of this.gateMaterials) m.dispose();
    this.gateGeometries = [];
    this.gateMaterials = [];

    this.fallbackCarGeo?.dispose();
    this.fallbackCarGeo = null;
    for (const mat of this.fallbackCarMats.values()) {
      mat.dispose();
    }
    this.fallbackCarMats.clear();

    this.rootGroup = null;
    this.rivalGroup = null;
    this.activeGateGroup = null;
    this.activeGateRing = null;
    this.activeGatePillar = null;
    this.activeGatePillarMat = null;
    this.activeGateBase = null;
    this.previewGateGroup = null;
    this.previewGateRing = null;
    this.ghostActive = false;
  }
}
