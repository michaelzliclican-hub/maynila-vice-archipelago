import * as THREE from 'three';
import {
  MISSION_DEFINITIONS,
  MISSION_MAP,
  type MissionDefinition,
  type MissionState,
  type MissionStatus,
  type MissionSummary,
  type ProgressState,
} from './MissionDefinitions';

export type {
  MissionCheckpoint,
  MissionDefinition,
  MissionState,
  MissionStatus,
  MissionSummary,
  ProgressState,
} from './MissionDefinitions';
export { MISSION_DEFINITIONS, getMissionById } from './MissionDefinitions';

export const PROGRESS_STORAGE_KEY = 'maynila_progress_v1';

const RESULT_BANNER_DURATION_SEC = 4.5;
const CHECKPOINT_VERTICAL_TOLERANCE = 5.5;

const DEFAULT_PROGRESS: ProgressState = {
  cashPhp: 0,
  completedMissionIds: [],
  bestTimesSec: {},
  totalDistanceKm: 0,
  totalMissionsCompleted: 0,
};

function createEmptyProgress(): ProgressState {
  return {
    cashPhp: 0,
    completedMissionIds: [],
    bestTimesSec: {},
    totalDistanceKm: 0,
    totalMissionsCompleted: 0,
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

export function sanitizeProgressState(raw: unknown): ProgressState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createEmptyProgress();
  }
  const obj = raw as Record<string, unknown>;

  const cashPhp =
    typeof obj.cashPhp === 'number' && Number.isFinite(obj.cashPhp) && obj.cashPhp >= 0
      ? Math.floor(obj.cashPhp)
      : DEFAULT_PROGRESS.cashPhp;

  const completedSet = new Set<string>();
  if (Array.isArray(obj.completedMissionIds)) {
    for (const item of obj.completedMissionIds) {
      if (typeof item === 'string' && MISSION_MAP.has(item)) {
        completedSet.add(item);
      }
    }
  }
  const completedMissionIds = Array.from(completedSet);

  const bestTimesSec: Record<string, number> = {};
  if (obj.bestTimesSec && typeof obj.bestTimesSec === 'object' && !Array.isArray(obj.bestTimesSec)) {
    const timesObj = obj.bestTimesSec as Record<string, unknown>;
    for (const [id, value] of Object.entries(timesObj)) {
      if (
        MISSION_MAP.has(id) &&
        typeof value === 'number' &&
        Number.isFinite(value) &&
        value > 0
      ) {
        bestTimesSec[id] = Math.round(value * 100) / 100;
      }
    }
  }

  const totalDistanceKm =
    typeof obj.totalDistanceKm === 'number' &&
    Number.isFinite(obj.totalDistanceKm) &&
    obj.totalDistanceKm >= 0
      ? obj.totalDistanceKm
      : DEFAULT_PROGRESS.totalDistanceKm;

  const rawCompletedCount =
    typeof obj.totalMissionsCompleted === 'number' &&
    Number.isFinite(obj.totalMissionsCompleted) &&
    obj.totalMissionsCompleted >= 0
      ? Math.floor(obj.totalMissionsCompleted)
      : 0;
  const totalMissionsCompleted = Math.max(rawCompletedCount, completedMissionIds.length);

  return {
    cashPhp,
    completedMissionIds,
    bestTimesSec,
    totalDistanceKm,
    totalMissionsCompleted,
  };
}

export function loadProgressState(): ProgressState {
  const storage = getSafeStorage();
  if (!storage) return createEmptyProgress();
  try {
    const raw = storage.getItem(PROGRESS_STORAGE_KEY);
    if (!raw) return createEmptyProgress();
    const parsed: unknown = JSON.parse(raw);
    return sanitizeProgressState(parsed);
  } catch {
    return createEmptyProgress();
  }
}

export function saveProgressState(progress: ProgressState): void {
  const storage = getSafeStorage();
  if (!storage) return;
  try {
    const sanitized = sanitizeProgressState(progress);
    storage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore quota or restricted-context storage errors
  }
}

export interface MissionUpdateResult {
  event?: 'checkpoint' | 'completed' | 'failed';
  triggerWantedStars?: 0 | 1 | 2 | 3 | 4 | 5;
  rewardPhp?: number;
  missionTitle?: string;
}

export interface MissionBlip {
  id: string;
  x: number;
  z: number;
  yaw: number;
  kind: 'checkpoint' | 'mission_start';
  color: string;
  label: string;
}

interface StartBeaconVisual {
  missionId: string;
  group: THREE.Group;
  ring: THREE.Mesh;
  pillar: THREE.Mesh;
}

export class MissionSystem {
  private readonly scene: THREE.Scene | null;
  private progress: ProgressState;

  private status: MissionStatus = 'idle';
  private activeMission: MissionDefinition | null = null;
  private checkpointIndex = 0;
  private distanceToCheckpoint = 0;
  private timeRemainingSec = 0;
  private activeElapsedSec = 0;
  private lastRewardPhp = 0;
  private lastResultTitle: string | null = null;
  private resultBannerTimer = 0;

  // Lightweight 3D beacon visuals (only created when scene !== null)
  private rootGroup: THREE.Group | null = null;
  private startBeacons: StartBeaconVisual[] = [];
  private activeBeaconGroup: THREE.Group | null = null;
  private activePillar: THREE.Mesh | null = null;
  private activeRing: THREE.Mesh | null = null;
  private activeGlowDisc: THREE.Mesh | null = null;
  private previewRing: THREE.Mesh | null = null;
  private geometries: THREE.BufferGeometry[] = [];
  private materials: THREE.Material[] = [];

  constructor(scene: THREE.Scene | null) {
    this.scene = scene;
    this.progress = loadProgressState();
    if (this.scene) {
      this.buildVisuals(this.scene);
      this.syncBeaconVisibility(0);
    }
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.geometries.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    this.materials.push(mat);
    return mat;
  }

  private buildVisuals(scene: THREE.Scene): void {
    const root = new THREE.Group();
    root.name = 'mission-beacons';
    this.rootGroup = root;

    // Shared geometries (all include vertex normals for WebGPU MRT compatibility)
    const startRingGeo = this.trackGeo(new THREE.TorusGeometry(4.2, 0.22, 10, 32));
    startRingGeo.rotateX(Math.PI * 0.5);
    const startPillarGeo = this.trackGeo(new THREE.CylinderGeometry(1.1, 2.2, 9, 20, 1, true));

    const startRingMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: '#22d3ee',
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      }),
    );
    const startPillarMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: '#06b6d4',
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    );

    for (const mission of MISSION_DEFINITIONS) {
      const g = new THREE.Group();
      g.name = `mission-start-${mission.id}`;
      g.position.set(mission.startPos.x, mission.startPos.y, mission.startPos.z);

      const ring = new THREE.Mesh(startRingGeo, startRingMat);
      ring.position.y = 0.22;
      g.add(ring);

      const pillar = new THREE.Mesh(startPillarGeo, startPillarMat);
      pillar.position.y = 4.6;
      g.add(pillar);

      root.add(g);
      this.startBeacons.push({ missionId: mission.id, group: g, ring, pillar });
    }

    // Active golden checkpoint beacon
    const activeGroup = new THREE.Group();
    activeGroup.name = 'mission-active-checkpoint';
    activeGroup.visible = false;

    const pillarGeo = this.trackGeo(new THREE.CylinderGeometry(2.6, 3.6, 42, 24, 1, true));
    const pillarMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: '#fbbf24',
        transparent: true,
        opacity: 0.26,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    );
    const pillar = new THREE.Mesh(pillarGeo, pillarMat);
    pillar.position.y = 21;
    activeGroup.add(pillar);

    const ringGeo = this.trackGeo(new THREE.TorusGeometry(6.5, 0.38, 12, 40));
    ringGeo.rotateX(Math.PI * 0.5);
    const ringMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: '#fcd34d',
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      }),
    );
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.35;
    activeGroup.add(ring);

    const discGeo = this.trackGeo(new THREE.RingGeometry(1.5, 6.4, 36));
    discGeo.rotateX(-Math.PI * 0.5);
    const discMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: '#f59e0b',
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    );
    const disc = new THREE.Mesh(discGeo, discMat);
    disc.position.y = 0.14;
    activeGroup.add(disc);

    root.add(activeGroup);
    this.activeBeaconGroup = activeGroup;
    this.activePillar = pillar;
    this.activeRing = ring;
    this.activeGlowDisc = disc;

    // Faint next-checkpoint preview ring
    const previewGeo = this.trackGeo(new THREE.TorusGeometry(5.2, 0.2, 8, 32));
    previewGeo.rotateX(Math.PI * 0.5);
    const previewMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: '#fef08a',
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      }),
    );
    const previewRing = new THREE.Mesh(previewGeo, previewMat);
    previewRing.name = 'mission-preview-checkpoint';
    previewRing.visible = false;
    root.add(previewRing);
    this.previewRing = previewRing;

    scene.add(root);
  }

  private syncBeaconVisibility(elapsedSec: number): void {
    if (!this.rootGroup) return;

    const completedSet = new Set(this.progress.completedMissionIds);
    const showStarts = this.status !== 'active';

    for (const beacon of this.startBeacons) {
      const visible = showStarts && !completedSet.has(beacon.missionId);
      beacon.group.visible = visible;
      if (visible) {
        const pulse = 1 + Math.sin(elapsedSec * 2.6 + beacon.group.position.x * 0.07) * 0.07;
        beacon.ring.scale.set(pulse, 1, pulse);
      }
    }

    if (this.status === 'active' && this.activeMission) {
      const cp = this.activeMission.checkpoints[this.checkpointIndex];
      if (cp && this.activeBeaconGroup && this.activeRing && this.activePillar && this.activeGlowDisc) {
        this.activeBeaconGroup.visible = true;
        this.activeBeaconGroup.position.set(cp.x, cp.y, cp.z);

        const radiusScale = Math.max(0.7, cp.radius / 6.8);
        const pulse = 1 + Math.sin(elapsedSec * 4.5) * 0.1;
        this.activeRing.scale.set(radiusScale * pulse, 1, radiusScale * pulse);
        this.activeGlowDisc.scale.set(radiusScale * (0.96 + Math.sin(elapsedSec * 3.0) * 0.06), 1, radiusScale * (0.96 + Math.sin(elapsedSec * 3.0) * 0.06));
        this.activePillar.scale.set(radiusScale * 0.45, 1, radiusScale * 0.45);
        this.activePillar.rotation.y = elapsedSec * 0.8;
      }

      const nextCp = this.activeMission.checkpoints[this.checkpointIndex + 1];
      if (nextCp && this.previewRing) {
        this.previewRing.visible = true;
        this.previewRing.position.set(nextCp.x, nextCp.y + 0.3, nextCp.z);
        const nextScale = Math.max(0.65, nextCp.radius / 6.5);
        this.previewRing.scale.set(nextScale, 1, nextScale);
      } else if (this.previewRing) {
        this.previewRing.visible = false;
      }
    } else {
      if (this.activeBeaconGroup) this.activeBeaconGroup.visible = false;
      if (this.previewRing) this.previewRing.visible = false;
    }
  }

  startMission(id: string): MissionDefinition | null {
    const mission = MISSION_MAP.get(id);
    if (!mission || mission.checkpoints.length === 0) return null;

    this.activeMission = mission;
    this.status = 'active';
    this.checkpointIndex = 0;
    this.timeRemainingSec = mission.timeLimitSec;
    this.activeElapsedSec = 0;
    this.lastRewardPhp = 0;
    this.lastResultTitle = null;
    this.resultBannerTimer = 0;

    const first = mission.checkpoints[0];
    this.distanceToCheckpoint = Math.hypot(
      first.x - mission.startPos.x,
      first.y - mission.startPos.y,
      first.z - mission.startPos.z,
    );

    this.syncBeaconVisibility(0);
    return mission;
  }

  abandonMission(): MissionDefinition | null {
    const abandoned = this.activeMission;
    this.activeMission = null;
    this.status = 'idle';
    this.checkpointIndex = 0;
    this.distanceToCheckpoint = 0;
    this.timeRemainingSec = 0;
    this.activeElapsedSec = 0;
    this.resultBannerTimer = 0;
    this.syncBeaconVisibility(0);
    return abandoned;
  }

  resetProgress(): void {
    this.progress = createEmptyProgress();
    saveProgressState(this.progress);
    if (this.status === 'completed' || this.status === 'failed') {
      this.status = 'idle';
      this.resultBannerTimer = 0;
      this.lastResultTitle = null;
      this.lastRewardPhp = 0;
    }
    this.syncBeaconVisibility(0);
  }

  addDistanceMeters(m: number): void {
    if (typeof m !== 'number' || !Number.isFinite(m) || m <= 0) return;
    this.progress.totalDistanceKm += m / 1000;
  }

  public addCash(amount: number): void {
    if (typeof amount !== 'number' || !Number.isFinite(amount)) return;
    const rounded = Math.round(amount);
    if (rounded <= 0) return;
    this.progress.cashPhp += rounded;
    saveProgressState(this.progress);
  }

  public spendCash(amount: number): boolean {
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) return true;
    const rounded = Math.round(amount);
    if (rounded <= 0) return true;
    if (this.progress.cashPhp < rounded) return false;
    this.progress.cashPhp -= rounded;
    saveProgressState(this.progress);
    return true;
  }

  update(
    dt: number,
    playerPos: { x: number; y: number; z: number },
    elapsedSec: number,
  ): MissionUpdateResult {
    const safeDt = typeof dt === 'number' && Number.isFinite(dt) && dt > 0 ? dt : 0;

    if (this.status !== 'active' || !this.activeMission) {
      if (this.resultBannerTimer > 0) {
        this.resultBannerTimer = Math.max(0, this.resultBannerTimer - safeDt);
        if (this.resultBannerTimer === 0 && (this.status === 'completed' || this.status === 'failed')) {
          this.status = 'idle';
        }
      }
      this.syncBeaconVisibility(elapsedSec);
      return {};
    }

    const mission = this.activeMission;
    this.timeRemainingSec = Math.max(0, this.timeRemainingSec - safeDt);
    this.activeElapsedSec += safeDt;

    const cp = mission.checkpoints[this.checkpointIndex];
    const dx = playerPos.x - cp.x;
    const dy = playerPos.y - cp.y;
    const dz = playerPos.z - cp.z;
    const horizDist = Math.hypot(dx, dz);
    this.distanceToCheckpoint = Math.hypot(dx, dy, dz);

    if (this.timeRemainingSec <= 0) {
      this.status = 'failed';
      this.activeMission = null;
      this.checkpointIndex = 0;
      this.distanceToCheckpoint = 0;
      this.lastRewardPhp = 0;
      this.lastResultTitle = mission.title;
      this.resultBannerTimer = RESULT_BANNER_DURATION_SEC;
      this.syncBeaconVisibility(elapsedSec);
      return { event: 'failed', missionTitle: mission.title };
    }

    if (horizDist <= cp.radius && Math.abs(dy) <= CHECKPOINT_VERTICAL_TOLERANCE) {
      const isFinal = this.checkpointIndex >= mission.checkpoints.length - 1;
      if (isFinal) {
        const completionSec = Math.max(0, Math.round(this.activeElapsedSec * 100) / 100);
        this.progress.cashPhp += mission.rewardPhp;
        this.progress.totalMissionsCompleted += 1;
        if (!this.progress.completedMissionIds.includes(mission.id)) {
          this.progress.completedMissionIds.push(mission.id);
        }
        const prevBest = this.progress.bestTimesSec[mission.id];
        if (prevBest === undefined || completionSec < prevBest) {
          this.progress.bestTimesSec[mission.id] = completionSec;
        }
        saveProgressState(this.progress);

        this.status = 'completed';
        this.activeMission = null;
        this.checkpointIndex = 0;
        this.distanceToCheckpoint = 0;
        this.lastRewardPhp = mission.rewardPhp;
        this.lastResultTitle = mission.title;
        this.resultBannerTimer = RESULT_BANNER_DURATION_SEC;
        this.syncBeaconVisibility(elapsedSec);

        return {
          event: 'completed',
          rewardPhp: mission.rewardPhp,
          missionTitle: mission.title,
          triggerWantedStars: cp.triggerWantedStars,
        };
      }

      this.checkpointIndex += 1;
      const nextCp = mission.checkpoints[this.checkpointIndex];
      this.distanceToCheckpoint = Math.hypot(
        playerPos.x - nextCp.x,
        playerPos.y - nextCp.y,
        playerPos.z - nextCp.z,
      );
      this.syncBeaconVisibility(elapsedSec);

      return {
        event: 'checkpoint',
        triggerWantedStars: cp.triggerWantedStars,
        missionTitle: mission.title,
      };
    }

    this.syncBeaconVisibility(elapsedSec);
    return {};
  }

  getState(): MissionState {
    const active = this.activeMission;
    const cp = active ? active.checkpoints[this.checkpointIndex] : null;
    return {
      status: this.status,
      activeMissionId: active ? active.id : null,
      activeTitle: active ? active.title : null,
      checkpointIndex: active ? this.checkpointIndex : 0,
      checkpointTotal: active ? active.checkpoints.length : 0,
      checkpointLabel: cp ? cp.label : null,
      distanceToCheckpoint: Math.round(this.distanceToCheckpoint * 10) / 10,
      timeRemainingSec: Math.round(this.timeRemainingSec * 100) / 100,
      lastRewardPhp: this.lastRewardPhp,
      lastResultTitle: this.lastResultTitle,
      resultBannerTimer: Math.round(this.resultBannerTimer * 100) / 100,
    };
  }

  getProgress(): ProgressState {
    return {
      cashPhp: this.progress.cashPhp,
      completedMissionIds: [...this.progress.completedMissionIds],
      bestTimesSec: { ...this.progress.bestTimesSec },
      totalDistanceKm: this.progress.totalDistanceKm,
      totalMissionsCompleted: this.progress.totalMissionsCompleted,
    };
  }

  getSummaries(): MissionSummary[] {
    const completedSet = new Set(this.progress.completedMissionIds);
    return MISSION_DEFINITIONS.map((m) => ({
      id: m.id,
      title: m.title,
      subtitle: m.subtitle,
      district: m.district,
      rewardPhp: m.rewardPhp,
      timeLimitSec: m.timeLimitSec,
      recommendedVehicle: m.recommendedVehicle,
      completed: completedSet.has(m.id),
      bestTimeSec: this.progress.bestTimesSec[m.id] ?? null,
    }));
  }

  getBlips(): MissionBlip[] {
    if (this.status === 'active' && this.activeMission) {
      const cp = this.activeMission.checkpoints[this.checkpointIndex];
      if (!cp) return [];
      return [
        {
          id: `cp-${this.activeMission.id}-${this.checkpointIndex}`,
          x: cp.x,
          z: cp.z,
          yaw: 0,
          kind: 'checkpoint',
          color: '#fbbf24',
          label: cp.label,
        },
      ];
    }

    const completedSet = new Set(this.progress.completedMissionIds);
    const blips: MissionBlip[] = [];
    for (const m of MISSION_DEFINITIONS) {
      if (completedSet.has(m.id)) continue;
      blips.push({
        id: `mission-start-${m.id}`,
        x: m.startPos.x,
        z: m.startPos.z,
        yaw: 0,
        kind: 'mission_start',
        color: '#22d3ee',
        label: m.title,
      });
    }
    return blips;
  }

  getActiveCheckpointPosition(): { x: number; y: number; z: number } | null {
    if (this.status !== 'active' || !this.activeMission) return null;
    const cp = this.activeMission.checkpoints[this.checkpointIndex];
    return cp ? { x: cp.x, y: cp.y, z: cp.z } : null;
  }

  dispose(): void {
    if (this.rootGroup && this.scene) {
      this.scene.remove(this.rootGroup);
    }
    for (const geo of this.geometries) {
      geo.dispose();
    }
    for (const mat of this.materials) {
      mat.dispose();
    }
    this.geometries = [];
    this.materials = [];
    this.startBeacons = [];
    this.activeBeaconGroup = null;
    this.activePillar = null;
    this.activeRing = null;
    this.activeGlowDisc = null;
    this.previewRing = null;
    this.rootGroup = null;
  }
}
