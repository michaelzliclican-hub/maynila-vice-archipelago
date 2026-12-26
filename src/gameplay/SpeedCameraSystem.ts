import * as THREE from 'three';

export const SPEED_TRAPS_STORAGE_KEY = 'maynila_speed_traps_v1';
export const SPEED_TRAP_COOLDOWN_SEC = 5.0;
export const SPEED_TRAP_BANNER_SEC = 3.2;
export const SPEED_TRAP_FLASH_SEC = 0.35;
export const SPEED_TRAP_MIN_TRIGGER_KMH = 45;
export const SPEED_TRAP_PB_BONUS_PHP = 300;
export const SPEED_TRAP_MAX_VERTICAL_DELTA = 4.5;
export const SPEED_TRAP_GATE_HALF_DEPTH = 4.5;
export const SPEED_TRAP_ROAD_MARGIN = 1.5;

/** Incremental cash payouts for reaching 1★, 2★, and 3★ for the first time. */
export const SPEED_TRAP_TIER_REWARDS_PHP = Object.freeze({
  1: 750,
  2: 1500,
  3: 2500,
});

const CUMULATIVE_TIER_PHP: readonly [number, number, number, number] = [
  0,
  SPEED_TRAP_TIER_REWARDS_PHP[1],
  SPEED_TRAP_TIER_REWARDS_PHP[1] + SPEED_TRAP_TIER_REWARDS_PHP[2],
  SPEED_TRAP_TIER_REWARDS_PHP[1] +
    SPEED_TRAP_TIER_REWARDS_PHP[2] +
    SPEED_TRAP_TIER_REWARDS_PHP[3],
];

const STROBE_DURATION_SEC = 0.55;
const BLIP_COLOR_RADAR = '#fb7185';
const MAX_RECORDED_KMH = 999;

export interface SpeedTrapDefinition {
  id: string;
  label: string;
  districtLabel: string;
  x: number;
  y: number;
  deckY: number;
  z: number;
  yaw: number; // 0 = spans E-W across N-S road; PI/2 = spans N-S across E-W road
  roadWidth: number;
  maxVerticalDelta: number;
  tier1Kmh: number;
  tier2Kmh: number;
  tier3Kmh: number;
}

export interface SpeedTrapRecord {
  bestKmh: number;
  stars: 0 | 1 | 2 | 3;
}

export type SpeedTrapRecordsMap = Record<string, SpeedTrapRecord>;

export interface SpeedTrapSummary {
  id: string;
  label: string;
  districtLabel: string;
  bestKmh: number;
  stars: 0 | 1 | 2 | 3;
  tier1Kmh: number;
  tier2Kmh: number;
  tier3Kmh: number;
}

export interface SpeedTrapState {
  earnedStars: number;
  totalStars: number; // 18 (6 * 3)
  bestOverallKmh: number;
  trapsCleared: number; // traps with >= 1 star
  flashTimer: number; // 0..0.35s brief white-amber flash
  bannerTimer: number; // countdown for banner
  lastTrapLabel: string | null;
  lastSpeedKmh: number;
  lastStars: 0 | 1 | 2 | 3;
  lastBonusPhp: number;
  lastIsNewBest: boolean;
}

export interface SpeedTrapUpdateResult {
  triggered: boolean;
  label: string | null;
  speedKmh: number;
  stars: 0 | 1 | 2 | 3;
  bonusPhp: number;
  isNewBest: boolean;
}

export interface SpeedTrapBlip {
  id: string;
  x: number;
  z: number;
  yaw: number;
  kind: 'speed_trap';
  color: string;
  label: string;
}

/**
 * 6 iconic Metro Manila highway & boulevard speed traps anchored to verified
 * clear straightaways (clear of buildings, jump ramps, race starts, and DPWH gantries).
 */
export const SPEED_TRAP_DEFINITIONS: readonly SpeedTrapDefinition[] = [
  {
    id: 'roxas-blvd',
    label: 'Roxas Blvd Straight',
    districtLabel: 'Roxas Baywalk',
    x: -130,
    y: 1.0,
    deckY: 0,
    z: 44,
    yaw: 0,
    roadWidth: 20,
    maxVerticalDelta: SPEED_TRAP_MAX_VERTICAL_DELTA,
    tier1Kmh: 75,
    tier2Kmh: 105,
    tier3Kmh: 135,
  },
  {
    id: 'ayala-ave',
    label: 'Ayala Ave CBD',
    districtLabel: 'Maynila CBD',
    x: -30,
    y: 1.0,
    deckY: 0,
    z: -160,
    yaw: 0,
    roadWidth: 16,
    maxVerticalDelta: SPEED_TRAP_MAX_VERTICAL_DELTA,
    tier1Kmh: 80,
    tier2Kmh: 110,
    tier3Kmh: 140,
  },
  {
    id: 'central-edsa',
    label: 'Central EDSA',
    districtLabel: 'Maynila CBD',
    x: 120,
    y: 1.0,
    deckY: 0,
    z: -10,
    yaw: Math.PI * 0.5,
    roadWidth: 16,
    maxVerticalDelta: SPEED_TRAP_MAX_VERTICAL_DELTA,
    tier1Kmh: 80,
    tier2Kmh: 112,
    tier3Kmh: 142,
  },
  {
    id: 'intramuros-ave',
    label: 'Intramuros Ave',
    districtLabel: 'Intramuros & Poblacion',
    x: 70,
    y: 1.0,
    deckY: 0,
    z: 140,
    yaw: 0,
    roadWidth: 16,
    maxVerticalDelta: SPEED_TRAP_MAX_VERTICAL_DELTA,
    tier1Kmh: 75,
    tier2Kmh: 105,
    tier3Kmh: 135,
  },
  {
    id: 'metro-skyway',
    label: 'Metro Skyway',
    districtLabel: 'Metro Skyway',
    x: 170,
    y: 10.55,
    deckY: 9.2,
    z: -60,
    yaw: 0,
    roadWidth: 14,
    maxVerticalDelta: SPEED_TRAP_MAX_VERTICAL_DELTA,
    tier1Kmh: 90,
    tier2Kmh: 120,
    tier3Kmh: 155,
  },
  {
    id: 'pasig-bridge',
    label: 'Pasig River Bridge',
    districtLabel: 'North Harbor & Cove',
    x: -30,
    y: 1.0,
    deckY: 0,
    z: -256,
    yaw: 0,
    roadWidth: 16,
    maxVerticalDelta: SPEED_TRAP_MAX_VERTICAL_DELTA,
    tier1Kmh: 80,
    tier2Kmh: 110,
    tier3Kmh: 140,
  },
];

const TRAP_DEF_MAP = new Map<string, SpeedTrapDefinition>(
  SPEED_TRAP_DEFINITIONS.map((d) => [d.id, d]),
);

const NO_TRIGGER_RESULT: SpeedTrapUpdateResult = Object.freeze({
  triggered: false,
  label: null,
  speedKmh: 0,
  stars: 0,
  bonusPhp: 0,
  isNewBest: false,
});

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

export function computeSpeedTrapStars(
  def: Pick<SpeedTrapDefinition, 'tier1Kmh' | 'tier2Kmh' | 'tier3Kmh'>,
  speedKmh: number,
): 0 | 1 | 2 | 3 {
  if (!Number.isFinite(speedKmh)) return 0;
  if (speedKmh >= def.tier3Kmh) return 3;
  if (speedKmh >= def.tier2Kmh) return 2;
  if (speedKmh >= def.tier1Kmh) return 1;
  return 0;
}

/**
 * Validates and normalizes parsed `localStorage` input against known speed trap IDs.
 * Guarded against malformed data, prototype pollution, and mismatched star tiers.
 */
export function sanitizeSpeedTrapRecords(raw: unknown): SpeedTrapRecordsMap {
  const out: SpeedTrapRecordsMap = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return out;
  }

  const record = raw as Record<string, unknown>;
  for (let i = 0; i < SPEED_TRAP_DEFINITIONS.length; i++) {
    const def = SPEED_TRAP_DEFINITIONS[i];
    if (!Object.prototype.hasOwnProperty.call(record, def.id)) continue;
    const entry = record[def.id];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;

    const rawBest = (entry as Record<string, unknown>).bestKmh;
    if (typeof rawBest !== 'number' || !Number.isFinite(rawBest) || rawBest <= 0) continue;

    const bestKmh = Math.min(MAX_RECORDED_KMH, Math.round(rawBest));
    if (bestKmh <= 0) continue;

    out[def.id] = {
      bestKmh,
      stars: computeSpeedTrapStars(def, bestKmh),
    };
  }

  return out;
}

export function loadSpeedTrapRecords(): SpeedTrapRecordsMap {
  const storage = getSafeStorage();
  if (!storage) return {};
  try {
    const raw = storage.getItem(SPEED_TRAPS_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return sanitizeSpeedTrapRecords(parsed);
  } catch {
    return {};
  }
}

export function saveSpeedTrapRecords(records: SpeedTrapRecordsMap): void {
  const storage = getSafeStorage();
  if (!storage) return;
  try {
    const sanitized = sanitizeSpeedTrapRecords(records);
    storage.setItem(SPEED_TRAPS_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota or restricted-context errors
  }
}

interface TrapNode {
  def: SpeedTrapDefinition;
  cosYaw: number;
  sinYaw: number;
  bulbFront: THREE.Mesh;
  bulbBack: THREE.Mesh;
  strobeActive: boolean;
}

/**
 * Procedural 6-gantry Metro Manila highway & boulevard speed camera system.
 * Uses a lightweight shared geometry/material pool with zero per-frame allocations.
 */
export class SpeedCameraSystem {
  private readonly scene: THREE.Scene | null;
  private readonly records: SpeedTrapRecordsMap;
  private readonly cooldowns: Float32Array;
  private readonly strobeTimers: Float32Array;
  private readonly cosYaws: Float32Array;
  private readonly sinYaws: Float32Array;
  private readonly nodes: TrapNode[] = [];

  private rootGroup: THREE.Group | null = null;
  private sharedGeometries: THREE.BufferGeometry[] = [];
  private sharedMaterials: THREE.Material[] = [];
  private strobeIdleMat: THREE.MeshBasicMaterial | null = null;
  private strobeFlashMat: THREE.MeshBasicMaterial | null = null;

  private flashTimer = 0;
  private bannerTimer = 0;
  private lastTrapLabel: string | null = null;
  private lastSpeedKmh = 0;
  private lastStars: 0 | 1 | 2 | 3 = 0;
  private lastBonusPhp = 0;
  private lastIsNewBest = false;
  private disposed = false;

  constructor(scene: THREE.Scene | null = null) {
    this.scene = scene;
    this.records = loadSpeedTrapRecords();

    const count = SPEED_TRAP_DEFINITIONS.length;
    this.cooldowns = new Float32Array(count);
    this.strobeTimers = new Float32Array(count);
    this.cosYaws = new Float32Array(count);
    this.sinYaws = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const yaw = SPEED_TRAP_DEFINITIONS[i].yaw;
      this.cosYaws[i] = Math.cos(-yaw);
      this.sinYaws[i] = Math.sin(-yaw);
    }

    if (this.scene) {
      this.buildVisuals(this.scene);
    }
  }

  private buildVisuals(scene: THREE.Scene): void {
    const root = new THREE.Group();
    root.name = 'speed-traps-root';
    this.rootGroup = root;

    // Shared lightweight geometry pool (7 primitives reused across all 6 traps)
    const plinthGeo = new THREE.BoxGeometry(0.76, 0.48, 0.76);
    const poleGeo = new THREE.CylinderGeometry(0.14, 0.19, 5.8, 8);
    const armGeo = new THREE.BoxGeometry(4.4, 0.18, 0.18);
    const boxGeo = new THREE.BoxGeometry(0.96, 0.56, 0.68);
    const stripeGeo = new THREE.BoxGeometry(0.42, 0.42, 0.42);
    const bulbGeo = new THREE.SphereGeometry(0.22, 10, 8);
    const stripGeo = new THREE.BoxGeometry(1, 0.04, 0.28);

    this.sharedGeometries.push(
      plinthGeo,
      poleGeo,
      armGeo,
      boxGeo,
      stripeGeo,
      bulbGeo,
      stripGeo,
    );

    // Shared material pool (7 materials reused across all 6 traps)
    const concreteMat = new THREE.MeshStandardMaterial({
      color: '#78756e',
      roughness: 0.9,
      metalness: 0.05,
    });
    const steelMat = new THREE.MeshStandardMaterial({
      color: '#6e7680',
      roughness: 0.45,
      metalness: 0.72,
    });
    const housingMat = new THREE.MeshStandardMaterial({
      color: '#272c35',
      roughness: 0.4,
      metalness: 0.55,
    });
    const accentMat = new THREE.MeshBasicMaterial({
      color: '#f59e0b',
    });
    const strobeIdleMat = new THREE.MeshBasicMaterial({
      color: '#fb7185',
    });
    const strobeFlashMat = new THREE.MeshBasicMaterial({
      color: '#fef3c7',
    });
    const stripMat = new THREE.MeshBasicMaterial({
      color: '#fb7185',
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });

    this.strobeIdleMat = strobeIdleMat;
    this.strobeFlashMat = strobeFlashMat;
    this.sharedMaterials.push(
      concreteMat,
      steelMat,
      housingMat,
      accentMat,
      strobeIdleMat,
      strobeFlashMat,
      stripMat,
    );

    const makeStatic = (
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      px: number,
      py: number,
      pz: number,
      sx = 1,
      sy = 1,
      sz = 1,
    ): THREE.Mesh => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(px, py, pz);
      if (sx !== 1 || sy !== 1 || sz !== 1) m.scale.set(sx, sy, sz);
      m.castShadow = false;
      m.receiveShadow = false;
      m.matrixAutoUpdate = false;
      m.updateMatrix();
      return m;
    };

    for (let i = 0; i < SPEED_TRAP_DEFINITIONS.length; i++) {
      const def = SPEED_TRAP_DEFINITIONS[i];
      const anchor = new THREE.Group();
      anchor.name = `speed-trap-${def.id}`;
      anchor.position.set(def.x, def.deckY, def.z);
      anchor.rotation.y = def.yaw;
      anchor.matrixAutoUpdate = false;
      anchor.updateMatrix();

      // Roadway radar trigger line across the entire road span
      anchor.add(makeStatic(stripGeo, stripMat, 0, 0.04, 0, def.roadWidth - 1.2, 1, 1));

      // Slim roadside steel mast positioned just outside the curb
      const mastX = def.roadWidth * 0.5 + 0.75;
      anchor.add(makeStatic(plinthGeo, concreteMat, mastX, 0.24, 0));
      anchor.add(makeStatic(poleGeo, steelMat, mastX, 3.1, 0));
      anchor.add(makeStatic(stripeGeo, accentMat, mastX, 2.2, 0));

      // Compact overhanging radar arm & camera box
      const armCenterX = mastX - 2.15;
      anchor.add(makeStatic(armGeo, steelMat, armCenterX, 5.75, 0));

      const camX = mastX - 3.65;
      anchor.add(makeStatic(boxGeo, housingMat, camX, 5.45, 0));

      // Dual-sided strobe bulbs (swap shared material on flash for zero allocs)
      const bulbFront = new THREE.Mesh(bulbGeo, strobeIdleMat);
      bulbFront.position.set(camX, 5.42, 0.42);
      bulbFront.castShadow = false;
      bulbFront.receiveShadow = false;
      anchor.add(bulbFront);

      const bulbBack = new THREE.Mesh(bulbGeo, strobeIdleMat);
      bulbBack.position.set(camX, 5.42, -0.42);
      bulbBack.castShadow = false;
      bulbBack.receiveShadow = false;
      anchor.add(bulbBack);

      root.add(anchor);
      this.nodes.push({
        def,
        cosYaw: this.cosYaws[i],
        sinYaw: this.sinYaws[i],
        bulbFront,
        bulbBack,
        strobeActive: false,
      });
    }

    scene.add(root);
  }

  getGroup(): THREE.Group | null {
    return this.rootGroup;
  }

  /**
   * Advances cooldown/flash/banner timers, updates strobe bulbs, and checks
   * vehicle speed trap triggers. Zero per-frame allocations when not triggered.
   */
  update(
    dt: number,
    playerPos: { x: number; y: number; z: number },
    speedKmh: number,
    inLandVehicle: boolean,
  ): SpeedTrapUpdateResult {
    if (this.disposed) return NO_TRIGGER_RESULT;

    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    if (this.flashTimer > 0) {
      this.flashTimer = this.flashTimer > safeDt ? this.flashTimer - safeDt : 0;
    }
    if (this.bannerTimer > 0) {
      this.bannerTimer = this.bannerTimer > safeDt ? this.bannerTimer - safeDt : 0;
    }

    const count = SPEED_TRAP_DEFINITIONS.length;
    const idleMat = this.strobeIdleMat;
    const flashMat = this.strobeFlashMat;

    for (let i = 0; i < count; i++) {
      if (this.cooldowns[i] > 0) {
        this.cooldowns[i] = this.cooldowns[i] > safeDt ? this.cooldowns[i] - safeDt : 0;
      }
      if (this.strobeTimers[i] > 0) {
        this.strobeTimers[i] =
          this.strobeTimers[i] > safeDt ? this.strobeTimers[i] - safeDt : 0;
      }
      if (i < this.nodes.length && idleMat && flashMat) {
        const node = this.nodes[i];
        const active = this.strobeTimers[i] > 0;
        if (active !== node.strobeActive) {
          node.strobeActive = active;
          const mat = active ? flashMat : idleMat;
          const scale = active ? 1.55 : 1.0;
          node.bulbFront.material = mat;
          node.bulbBack.material = mat;
          node.bulbFront.scale.set(scale, scale, scale);
          node.bulbBack.scale.set(scale, scale, scale);
        }
      }
    }

    if (!inLandVehicle) return NO_TRIGGER_RESULT;
    if (
      !Number.isFinite(speedKmh) ||
      speedKmh < SPEED_TRAP_MIN_TRIGGER_KMH ||
      !Number.isFinite(playerPos.x) ||
      !Number.isFinite(playerPos.y) ||
      !Number.isFinite(playerPos.z)
    ) {
      return NO_TRIGGER_RESULT;
    }

    const roundedSpeed = Math.min(MAX_RECORDED_KMH, Math.round(speedKmh));

    for (let i = 0; i < count; i++) {
      if (this.cooldowns[i] > 0) continue;
      const def = SPEED_TRAP_DEFINITIONS[i];

      const dy = Math.abs(playerPos.y - def.y);
      if (dy > def.maxVerticalDelta) continue;

      const dx = playerPos.x - def.x;
      const dz = playerPos.z - def.z;
      const c = this.cosYaws[i];
      const s = this.sinYaws[i];
      const localX = dx * c - dz * s;
      const localZ = dx * s + dz * c;

      const halfWidth = def.roadWidth * 0.5 + SPEED_TRAP_ROAD_MARGIN;
      if (Math.abs(localX) > halfWidth) continue;
      if (Math.abs(localZ) > SPEED_TRAP_GATE_HALF_DEPTH) continue;

      // Triggered!
      this.cooldowns[i] = SPEED_TRAP_COOLDOWN_SEC;
      this.strobeTimers[i] = STROBE_DURATION_SEC;
      if (i < this.nodes.length && flashMat) {
        const node = this.nodes[i];
        node.strobeActive = true;
        node.bulbFront.material = flashMat;
        node.bulbBack.material = flashMat;
        node.bulbFront.scale.set(1.55, 1.55, 1.55);
        node.bulbBack.scale.set(1.55, 1.55, 1.55);
      }

      const prev = this.records[def.id];
      const prevBest = prev ? prev.bestKmh : 0;
      const prevStars = prev ? prev.stars : 0;
      const stars = computeSpeedTrapStars(def, roundedSpeed);
      const isNewBest = roundedSpeed > prevBest;

      let bonusPhp = 0;
      if (stars > prevStars) {
        bonusPhp = CUMULATIVE_TIER_PHP[stars] - CUMULATIVE_TIER_PHP[prevStars];
      } else if (isNewBest && stars >= 1) {
        bonusPhp = SPEED_TRAP_PB_BONUS_PHP;
      }

      if (isNewBest || stars > prevStars) {
        this.records[def.id] = {
          bestKmh: Math.max(prevBest, roundedSpeed),
          stars: (stars > prevStars ? stars : prevStars) as 0 | 1 | 2 | 3,
        };
        saveSpeedTrapRecords(this.records);
      }

      this.flashTimer = SPEED_TRAP_FLASH_SEC;
      this.bannerTimer = SPEED_TRAP_BANNER_SEC;
      this.lastTrapLabel = def.label;
      this.lastSpeedKmh = roundedSpeed;
      this.lastStars = stars;
      this.lastBonusPhp = bonusPhp;
      this.lastIsNewBest = isNewBest;

      return {
        triggered: true,
        label: def.label,
        speedKmh: roundedSpeed,
        stars,
        bonusPhp,
        isNewBest,
      };
    }

    return NO_TRIGGER_RESULT;
  }

  getState(): SpeedTrapState {
    let earnedStars = 0;
    let bestOverallKmh = 0;
    let trapsCleared = 0;

    for (let i = 0; i < SPEED_TRAP_DEFINITIONS.length; i++) {
      const rec = this.records[SPEED_TRAP_DEFINITIONS[i].id];
      if (!rec) continue;
      earnedStars += rec.stars;
      if (rec.bestKmh > bestOverallKmh) bestOverallKmh = rec.bestKmh;
      if (rec.stars >= 1) trapsCleared++;
    }

    return {
      earnedStars,
      totalStars: SPEED_TRAP_DEFINITIONS.length * 3,
      bestOverallKmh,
      trapsCleared,
      flashTimer: this.flashTimer,
      bannerTimer: this.bannerTimer,
      lastTrapLabel: this.lastTrapLabel,
      lastSpeedKmh: this.lastSpeedKmh,
      lastStars: this.lastStars,
      lastBonusPhp: this.lastBonusPhp,
      lastIsNewBest: this.lastIsNewBest,
    };
  }

  getSummaries(): SpeedTrapSummary[] {
    return SPEED_TRAP_DEFINITIONS.map((def) => {
      const rec = this.records[def.id];
      return {
        id: def.id,
        label: def.label,
        districtLabel: def.districtLabel,
        bestKmh: rec ? rec.bestKmh : 0,
        stars: rec ? rec.stars : 0,
        tier1Kmh: def.tier1Kmh,
        tier2Kmh: def.tier2Kmh,
        tier3Kmh: def.tier3Kmh,
      };
    });
  }

  getMinimapBlips(): SpeedTrapBlip[] {
    return SPEED_TRAP_DEFINITIONS.map((def) => ({
      id: def.id,
      x: def.x,
      z: def.z,
      yaw: def.yaw,
      kind: 'speed_trap',
      color: BLIP_COLOR_RADAR,
      label: def.label,
    }));
  }

  reset(): void {
    for (const key of Object.keys(this.records)) {
      delete this.records[key];
    }
    this.cooldowns.fill(0);
    this.strobeTimers.fill(0);
    this.flashTimer = 0;
    this.bannerTimer = 0;
    this.lastTrapLabel = null;
    this.lastSpeedKmh = 0;
    this.lastStars = 0;
    this.lastBonusPhp = 0;
    this.lastIsNewBest = false;

    const idleMat = this.strobeIdleMat;
    if (idleMat) {
      for (let i = 0; i < this.nodes.length; i++) {
        const node = this.nodes[i];
        node.strobeActive = false;
        node.bulbFront.material = idleMat;
        node.bulbBack.material = idleMat;
        node.bulbFront.scale.set(1, 1, 1);
        node.bulbBack.scale.set(1, 1, 1);
      }
    }

    saveSpeedTrapRecords(this.records);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    if (this.rootGroup && this.scene) {
      this.scene.remove(this.rootGroup);
    }
    for (let i = 0; i < this.sharedGeometries.length; i++) {
      this.sharedGeometries[i].dispose();
    }
    for (let i = 0; i < this.sharedMaterials.length; i++) {
      this.sharedMaterials[i].dispose();
    }
    this.sharedGeometries = [];
    this.sharedMaterials = [];
    this.strobeIdleMat = null;
    this.strobeFlashMat = null;
    this.nodes.length = 0;
    this.rootGroup = null;
  }
}

export function getSpeedTrapDefinition(id: string): SpeedTrapDefinition | undefined {
  return TRAP_DEF_MAP.get(id);
}
