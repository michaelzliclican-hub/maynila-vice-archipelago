import * as THREE from 'three';
import type { ProceduralTexturePack } from '@/rendering/proceduralTextures';
import { createVehicleRig, type VehicleRig } from './VehicleFactory';
import { createBoatRig, type BoatRig } from './BoatFactory';
import { getWaveHeight, PIER_BOUNDS } from './WaterPhysics';

export const RACES_STORAGE_KEY = 'maynila_races_v1';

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
}

export type RaceRecordsMap = Record<string, RaceRecord>;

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

export function sanitizeRaceRecords(raw: unknown): RaceRecordsMap {
  const result: RaceRecordsMap = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return result;
  }

  for (const [id, entry] of Object.entries(raw as Record<string, unknown>)) {
    if (!RACE_MAP.has(id) || !entry || typeof entry !== 'object' || Array.isArray(entry)) {
      continue;
    }
    const obj = entry as Record<string, unknown>;
    const bestTimeSec =
      typeof obj.bestTimeSec === 'number' && Number.isFinite(obj.bestTimeSec) && obj.bestTimeSec > 0
        ? Math.round(obj.bestTimeSec * 100) / 100
        : null;
    const wins =
      typeof obj.wins === 'number' && Number.isFinite(obj.wins) && obj.wins >= 0
        ? Math.floor(obj.wins)
        : 0;
    result[id] = { bestTimeSec, wins };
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

function ensureNormals(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  if (!geo.attributes.normal) {
    geo.computeVertexNormals();
  }
  return geo;
}

function wrapAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function segmentLength(ax: number, az: number, bx: number, bz: number): number {
  return Math.max(1, Math.hypot(bx - ax, bz - az));
}

export class RaceSystem {
  private readonly scene: THREE.Scene | null;
  private readonly textures: ProceduralTexturePack | null;
  private records: RaceRecordsMap;

  private status: RaceStatus = 'idle';
  private activeRace: RaceDefinition | null = null;
  private countdownSec = 0;
  private lastCountdownBeep = 0;
  private lap = 1;
  private gateIndex = 0;
  private raceElapsedSec = 0;
  private distanceToGate = 0;
  private position = 1;
  private finishPosition: number | null = null;
  private lastPrizePhp = 0;
  private resultBannerTimer = 0;
  private rivals: RivalRuntime[] = [];

  // 3D visuals (created only when scene !== null)
  private rootGroup: THREE.Group | null = null;
  private rivalGroup: THREE.Group | null = null;
  private activeGateGroup: THREE.Group | null = null;
  private activeGateRing: THREE.Mesh | null = null;
  private activeGatePillar: THREE.Mesh | null = null;
  private activeGateBase: THREE.Mesh | null = null;
  private previewGateGroup: THREE.Group | null = null;
  private previewGateRing: THREE.Mesh | null = null;
  private geometries: THREE.BufferGeometry[] = [];
  private materials: THREE.Material[] = [];

  constructor(scene: THREE.Scene | null, textures: ProceduralTexturePack | null = null) {
    this.scene = scene;
    this.textures = textures;
    this.records = loadRaceRecords();

    if (this.scene) {
      this.buildVisuals(this.scene);
    }
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    ensureNormals(geo);
    this.geometries.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    this.materials.push(mat);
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

    const activeRingGeo = this.trackGeo(new THREE.TorusGeometry(5.2, 0.36, 12, 40));
    const activeRingMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: '#2dd4bf',
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
      }),
    );
    const activeRing = new THREE.Mesh(activeRingGeo, activeRingMat);
    activeGroup.add(activeRing);

    const activeInnerRingGeo = this.trackGeo(new THREE.TorusGeometry(4.75, 0.14, 10, 36));
    const activeInnerRingMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: '#fbbf24',
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      }),
    );
    activeGroup.add(new THREE.Mesh(activeInnerRingGeo, activeInnerRingMat));

    const pillarGeo = this.trackGeo(new THREE.CylinderGeometry(1.1, 2.2, 24, 20, 1, true));
    const pillarMat = this.trackMat(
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
    activeGroup.add(pillar);

    const baseGeo = this.trackGeo(new THREE.RingGeometry(2.6, 5.4, 32));
    baseGeo.rotateX(-Math.PI * 0.5);
    const baseMat = this.trackMat(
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
    activeGroup.add(base);

    root.add(activeGroup);
    this.activeGateGroup = activeGroup;
    this.activeGateRing = activeRing;
    this.activeGatePillar = pillar;
    this.activeGateBase = base;

    // Preview ring for the following gate
    const previewGroup = new THREE.Group();
    previewGroup.name = 'race-preview-gate';
    previewGroup.visible = false;

    const previewRingGeo = this.trackGeo(new THREE.TorusGeometry(4.6, 0.2, 8, 32));
    const previewRingMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: '#fde68a',
        transparent: true,
        opacity: 0.3,
        depthWrite: false,
      }),
    );
    const previewRing = new THREE.Mesh(previewRingGeo, previewRingMat);
    previewGroup.add(previewRing);

    root.add(previewGroup);
    this.previewGateGroup = previewGroup;
    this.previewGateRing = previewRing;

    scene.add(root);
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
        r.fallbackMesh.geometry.dispose();
        if (Array.isArray(r.fallbackMesh.material)) {
          for (const m of r.fallbackMesh.material) m.dispose();
        } else {
          r.fallbackMesh.material.dispose();
        }
      }
    }
    this.rivals = [];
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

      if (this.rivalGroup) {
        if (race.mode === 'boat') {
          boatRig = createBoatRig(i === 0 ? 'speedboat' : 'bangka');
          boatRig.root.position.set(rx, ry, rz);
          boatRig.root.rotation.set(0, race.startYaw, 0);
          this.rivalGroup.add(boatRig.root);
        } else if (this.textures) {
          carRig = createVehicleRig('sportscar', this.textures, profile.vehicleColorIndex, {
            enableSpotLights: false,
          });
          carRig.root.position.set(rx, ry, rz);
          carRig.root.rotation.set(0, race.startYaw, 0);
          this.rivalGroup.add(carRig.root);
        } else {
          // Headless/minimal-texture fallback car chassis with valid normals
          const geo = ensureNormals(new THREE.BoxGeometry(2.0, 1.0, 4.3));
          const mat = new THREE.MeshStandardMaterial({
            color: profile.colorHex,
            roughness: 0.35,
            metalness: 0.4,
          });
          fallbackMesh = new THREE.Mesh(geo, mat);
          fallbackMesh.position.set(rx, ry, rz);
          fallbackMesh.rotation.y = race.startYaw;
          this.rivalGroup.add(fallbackMesh);
        }
      }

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
      });
    }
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
      this.activeGateGroup.visible = false;
      this.previewGateGroup.visible = false;
      return;
    }

    const race = this.activeRace;
    const currGate = race.gates[this.gateIndex];
    const isBoat = race.mode === 'boat';

    const currY = isBoat
      ? getWaveHeight(currGate.x, currGate.z, elapsedSec, rainIntensity) + 2.8
      : currGate.y + 2.6;
    const currYaw = this.getGateOrientationYaw(race, this.gateIndex);

    this.activeGateGroup.visible = true;
    this.activeGateGroup.position.set(currGate.x, currY, currGate.z);
    this.activeGateGroup.rotation.y = currYaw;

    const baseScale = isBoat ? 1.2 : 1.0;
    const pulse = 1 + Math.sin(elapsedSec * 4.6) * 0.08;
    if (this.activeGateRing) {
      this.activeGateRing.scale.set(baseScale * pulse, baseScale * pulse, 1);
    }
    if (this.activeGatePillar) {
      this.activeGatePillar.rotation.y = elapsedSec * 0.7;
      const mat = this.activeGatePillar.material as THREE.MeshBasicMaterial;
      mat.opacity = 0.14 + Math.sin(elapsedSec * 3.8) * 0.05;
    }
    if (this.activeGateBase) {
      this.activeGateBase.position.y = isBoat ? -2.65 : -2.42;
      const basePulse = baseScale * (0.96 + Math.sin(elapsedSec * 3.2) * 0.07);
      this.activeGateBase.scale.set(basePulse, 1, basePulse);
    }

    // Show preview gate unless we're on the very last gate of the final lap
    const isFinalGate = this.lap >= race.laps && this.gateIndex === race.gates.length - 1;
    if (isFinalGate) {
      this.previewGateGroup.visible = false;
    } else {
      const nextIdx = (this.gateIndex + 1) % race.gates.length;
      const nextGate = race.gates[nextIdx];
      const nextY = isBoat
        ? getWaveHeight(nextGate.x, nextGate.z, elapsedSec, rainIntensity) + 2.5
        : nextGate.y + 2.4;
      this.previewGateGroup.visible = true;
      this.previewGateGroup.position.set(nextGate.x, nextY, nextGate.z);
      this.previewGateGroup.rotation.y = this.getGateOrientationYaw(race, nextIdx);
      if (this.previewGateRing) {
        const previewScale = isBoat ? 1.15 : 0.95;
        this.previewGateRing.scale.set(previewScale, previewScale, 1);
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
          for (const w of a.carRig.wheels) {
            w.rotation.x += (a.speed * dt) / 0.38;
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
    this.position = 1;
    this.finishPosition = null;
    this.lastPrizePhp = 0;
    this.resultBannerTimer = 0;

    const firstGate = race.gates[0];
    const startY =
      race.mode === 'boat'
        ? getWaveHeight(race.startPos.x, race.startPos.z, 0, 0) + 0.06
        : race.startPos.y;

    this.distanceToGate = Math.hypot(
      firstGate.x - race.startPos.x,
      firstGate.z - race.startPos.z,
    );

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
    this.distanceToGate = 0;
    this.position = 1;
    this.finishPosition = null;
    this.lastPrizePhp = 0;
    this.resultBannerTimer = 0;
    this.clearRivals();
    this.syncGateVisuals(0, 0);
  }

  update(
    dt: number,
    playerPos: { x: number; y: number; z: number },
    elapsedSec: number,
    rainIntensity = 0,
  ): RaceUpdateResult {
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.25) : 0;

    if (this.status === 'idle' || !this.activeRace) {
      return {};
    }

    const race = this.activeRace;

    if (this.status === 'finished') {
      this.resultBannerTimer = Math.max(0, this.resultBannerTimer - safeDt);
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
      if (this.gateIndex + 1 >= race.gates.length) {
        if (this.lap >= race.laps) {
          // Race finished!
          this.status = 'finished';
          this.finishPosition = this.position;
          this.lastPrizePhp = this.prizeForPosition(race, this.finishPosition);
          this.resultBannerTimer = RESULT_BANNER_DURATION_SEC;

          const existing = this.records[race.id] ?? { bestTimeSec: null, wins: 0 };
          const roundedTime = Math.round(this.raceElapsedSec * 100) / 100;
          const nextBest =
            existing.bestTimeSec === null || roundedTime < existing.bestTimeSec
              ? roundedTime
              : existing.bestTimeSec;
          const nextWins = this.finishPosition === 1 ? existing.wins + 1 : existing.wins;
          this.records[race.id] = { bestTimeSec: nextBest, wins: nextWins };
          saveRaceRecords(this.records);

          result = {
            event: 'finished',
            finishPosition: this.finishPosition,
            prizePhp: this.lastPrizePhp,
            raceTitle: race.title,
          };
        } else {
          this.lap += 1;
          this.gateIndex = 0;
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

    this.syncGateVisuals(elapsedSec, rainIntensity);
    return result;
  }

  getState(): RaceState {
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
    };
  }

  getSummaries(): RaceSummary[] {
    return RACE_DEFINITIONS.map((race) => {
      const rec = this.records[race.id];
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
      };
    });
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
    this.clearRivals();

    if (this.rootGroup && this.scene) {
      this.scene.remove(this.rootGroup);
    }

    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.geometries = [];
    this.materials = [];

    this.rootGroup = null;
    this.rivalGroup = null;
    this.activeGateGroup = null;
    this.activeGateRing = null;
    this.activeGatePillar = null;
    this.activeGateBase = null;
    this.previewGateGroup = null;
    this.previewGateRing = null;
  }
}
