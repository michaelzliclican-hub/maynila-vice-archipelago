import * as THREE from 'three';

export const COLLECTIBLES_STORAGE_KEY = 'maynila_collectibles_v1';
export const COLLECTIBLE_REWARD_PHP = 1000;
export const COLLECTIBLE_JACKPOT_PHP = 25000;

export const COLLECTIBLE_PICKUP_RADIUS_FOOT = 4.5;
export const COLLECTIBLE_PICKUP_RADIUS_VEHICLE = 6.5;
export const COLLECTIBLE_MAX_VERTICAL_DELTA = 4.0;

export interface CollectibleDefinition {
  id: string;
  title: string;
  districtLabel: string;
  x: number;
  y: number;
  z: number;
}

export interface CollectibleSummary {
  id: string;
  title: string;
  districtLabel: string;
  collected: boolean;
}

export interface CollectibleState {
  collected: number;
  total: number;
  jackpotEarned: boolean;
  rewardEachPhp: number;
  jackpotPhp: number;
}

export interface CollectibleUpdateResult {
  pickedUp: CollectibleSummary | null;
  cashAwardedPhp: number;
  isJackpot: boolean;
}

export interface CollectibleBlip {
  id: string;
  x: number;
  z: number;
  kind: 'collectible';
  color: string;
  label: string;
}

/**
 * 15 handcrafted Golden Sampaguita / Heritage Relics anchored to verified
 * walkable, drivable, boatable, and elevated Skyway landmarks across Metro Manila.
 */
export const COLLECTIBLE_DEFINITIONS: readonly CollectibleDefinition[] = [
  // --- Roxas Baywalk & Manila Bay (4) ---
  {
    id: 'baywalk-promenade',
    title: 'Sampaguita of the Promenade',
    districtLabel: 'Roxas Baywalk',
    x: -158,
    y: 1.55,
    z: 75,
  },
  {
    id: 'sunset-pier-eye',
    title: 'Pearl of the Maynila Eye',
    districtLabel: 'Roxas Baywalk',
    x: -202,
    y: 1.75,
    z: -2,
  },
  {
    id: 'manila-bay-buoy',
    title: 'Star of Manila Bay',
    districtLabel: 'Roxas Baywalk',
    x: -222,
    y: 1.15,
    z: 58,
  },
  {
    id: 'baywalk-north-run',
    title: 'Roxas Coastal Crest',
    districtLabel: 'Roxas Baywalk',
    x: -130,
    y: 1.35,
    z: -155,
  },

  // --- Maynila CBD: BGC & Makati (3) ---
  {
    id: 'bgc-high-street',
    title: 'Crown of BGC High Street',
    districtLabel: 'Maynila CBD',
    x: 70,
    y: 1.35,
    z: -110,
  },
  {
    id: 'ayala-north-skyline',
    title: 'Ayala North Skyline Seal',
    districtLabel: 'Maynila CBD',
    x: -30,
    y: 1.35,
    z: -210,
  },
  {
    id: 'edsa-central-axis',
    title: 'Heart of Central EDSA',
    districtLabel: 'Maynila CBD',
    x: 20,
    y: 1.35,
    z: -10,
  },

  // --- Intramuros & Poblacion (3) ---
  {
    id: 'intramuros-archway',
    title: 'Seal of Intramuros Gate',
    districtLabel: 'Intramuros & Poblacion',
    x: -88,
    y: 1.35,
    z: 90,
  },
  {
    id: 'poblacion-fountain',
    title: 'Heritage Fountain Lotus',
    districtLabel: 'Intramuros & Poblacion',
    x: 22,
    y: 1.5,
    z: 32,
  },
  {
    id: 'south-heritage-corner',
    title: 'Lantern of South Heritage',
    districtLabel: 'Intramuros & Poblacion',
    x: 70,
    y: 1.35,
    z: 190,
  },

  // --- Elevated Metro Skyway (2, Y-gated deck at y=9.2) ---
  {
    id: 'skyway-toll-gantry',
    title: 'Golden Toll of the Skyway',
    districtLabel: 'Metro Skyway',
    x: 170,
    y: 10.55,
    z: -55,
  },
  {
    id: 'skyway-south-crest',
    title: 'Skyway Overpass Vista',
    districtLabel: 'Metro Skyway',
    x: 170,
    y: 10.55,
    z: 90,
  },

  // --- North Harbor, Pasig Bridge & Tropical Cove (3) ---
  {
    id: 'pasig-cable-bridge',
    title: 'Keystone of Pasig Bridge',
    districtLabel: 'North Harbor & Cove',
    x: -30,
    y: 1.45,
    z: -264,
  },
  {
    id: 'north-harbor-cranes',
    title: 'Harbor Beacon of the Cranes',
    districtLabel: 'North Harbor & Cove',
    x: 18,
    y: 1.35,
    z: -335,
  },
  {
    id: 'tropical-cove-shore',
    title: 'Sunburst of Tropical Cove',
    districtLabel: 'North Harbor & Cove',
    x: -138,
    y: 1.35,
    z: -352,
  },
];

const COLLECTIBLE_ID_SET: ReadonlySet<string> = new Set(
  COLLECTIBLE_DEFINITIONS.map((d) => d.id),
);

const NO_PICKUP_RESULT: CollectibleUpdateResult = Object.freeze({
  pickedUp: null,
  cashAwardedPhp: 0,
  isJackpot: false,
});

const BLIP_COLOR_GOLD = '#fbbf24';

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

/**
 * Filters arbitrary parsed storage input down to unique, valid collectible IDs
 * in canonical definition order.
 */
export function sanitizeCollectedIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (typeof item !== 'string') continue;
    if (!COLLECTIBLE_ID_SET.has(item) || seen.has(item)) continue;
    seen.add(item);
    out.push(item);
  }
  return out;
}

export function loadCollectedIds(): string[] {
  const storage = getSafeStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(COLLECTIBLES_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return sanitizeCollectedIds(parsed);
  } catch {
    return [];
  }
}

export function saveCollectedIds(ids: readonly string[]): void {
  const storage = getSafeStorage();
  if (!storage) return;
  try {
    const sanitized = sanitizeCollectedIds(ids);
    storage.setItem(COLLECTIBLES_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota or restricted-context errors
  }
}

interface CollectibleNode {
  def: CollectibleDefinition;
  phase: number;
  root: THREE.Group;
  spinner: THREE.Group;
  core: THREE.Mesh;
  outerRing: THREE.Mesh;
  innerRing: THREE.Mesh;
}

/**
 * Procedural 15-relic Golden Sampaguita / Heritage Relic collectible system.
 * Uses a single shared geometry/material pool with zero per-frame allocations.
 */
export class CollectibleSystem {
  private readonly scene: THREE.Scene | null;
  private readonly collectedSet = new Set<string>();
  private readonly nodes: CollectibleNode[] = [];

  private rootGroup: THREE.Group | null = null;
  private sharedGeometries: THREE.BufferGeometry[] = [];
  private sharedMaterials: THREE.Material[] = [];
  private disposed = false;

  constructor(scene: THREE.Scene | null = null) {
    this.scene = scene;

    const initialIds = loadCollectedIds();
    for (let i = 0; i < initialIds.length; i++) {
      this.collectedSet.add(initialIds[i]);
    }

    if (this.scene) {
      this.buildVisuals(this.scene);
    }
  }

  private buildVisuals(scene: THREE.Scene): void {
    const root = new THREE.Group();
    root.name = 'collectibles-root';
    this.rootGroup = root;

    // Shared geometry pool (5 primitives reused across all 15 beacons)
    const coreGeo = new THREE.OctahedronGeometry(0.46, 0);
    const outerRingGeo = new THREE.TorusGeometry(0.86, 0.085, 8, 28);
    const innerRingGeo = new THREE.TorusGeometry(0.64, 0.045, 6, 22);
    const beamGeo = new THREE.CylinderGeometry(0.24, 0.68, 8.5, 12, 1, true);
    const baseGeo = new THREE.RingGeometry(0.55, 1.08, 24);
    baseGeo.rotateX(-Math.PI * 0.5);

    this.sharedGeometries.push(coreGeo, outerRingGeo, innerRingGeo, beamGeo, baseGeo);

    // Shared material pool (5 materials reused across all 15 beacons)
    const coreMat = new THREE.MeshStandardMaterial({
      color: '#fbbf24',
      emissive: '#f59e0b',
      emissiveIntensity: 0.78,
      roughness: 0.2,
      metalness: 0.85,
    });
    const outerRingMat = new THREE.MeshBasicMaterial({
      color: '#2dd4bf',
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    const innerRingMat = new THREE.MeshBasicMaterial({
      color: '#fde68a',
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    const beamMat = new THREE.MeshBasicMaterial({
      color: '#fbbf24',
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const baseMat = new THREE.MeshBasicMaterial({
      color: '#14b8a6',
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });

    this.sharedMaterials.push(coreMat, outerRingMat, innerRingMat, beamMat, baseMat);

    for (let i = 0; i < COLLECTIBLE_DEFINITIONS.length; i++) {
      const def = COLLECTIBLE_DEFINITIONS[i];
      const anchor = new THREE.Group();
      anchor.name = `collectible-${def.id}`;
      anchor.position.set(def.x, def.y, def.z);
      anchor.visible = !this.collectedSet.has(def.id);

      // Static ground glow ring (positioned ~1.22m below floating emblem)
      const base = new THREE.Mesh(baseGeo, baseMat);
      base.position.set(0, -1.22, 0);
      base.castShadow = false;
      base.receiveShadow = false;
      base.matrixAutoUpdate = false;
      base.updateMatrix();
      anchor.add(base);

      // Static subtle vertical beacon shaft
      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.position.set(0, 3.05, 0);
      beam.castShadow = false;
      beam.receiveShadow = false;
      beam.matrixAutoUpdate = false;
      beam.updateMatrix();
      anchor.add(beam);

      // Animated bobbing container
      const spinner = new THREE.Group();
      anchor.add(spinner);

      const core = new THREE.Mesh(coreGeo, coreMat);
      core.scale.set(0.86, 1.25, 0.86);
      core.castShadow = false;
      core.receiveShadow = false;
      spinner.add(core);

      const outerRing = new THREE.Mesh(outerRingGeo, outerRingMat);
      outerRing.castShadow = false;
      outerRing.receiveShadow = false;
      spinner.add(outerRing);

      const innerRing = new THREE.Mesh(innerRingGeo, innerRingMat);
      innerRing.rotation.x = Math.PI * 0.5;
      innerRing.castShadow = false;
      innerRing.receiveShadow = false;
      spinner.add(innerRing);

      root.add(anchor);
      this.nodes.push({
        def,
        phase: i * 0.65,
        root: anchor,
        spinner,
        core,
        outerRing,
        innerRing,
      });
    }

    scene.add(root);
  }

  getGroup(): THREE.Group | null {
    return this.rootGroup;
  }

  /**
   * Animates uncollected beacons and checks proximity pickup against `playerPos`.
   * Zero allocations on ticks without a pickup.
   */
  update(
    _dt: number,
    elapsed: number,
    playerPos: { x: number; y: number; z: number },
    inVehicle: boolean,
  ): CollectibleUpdateResult {
    if (this.disposed) return NO_PICKUP_RESULT;

    const total = COLLECTIBLE_DEFINITIONS.length;
    if (this.collectedSet.size >= total) {
      return NO_PICKUP_RESULT;
    }

    const t = Number.isFinite(elapsed) ? elapsed : 0;
    const hasValidPlayer =
      Number.isFinite(playerPos.x) &&
      Number.isFinite(playerPos.y) &&
      Number.isFinite(playerPos.z);

    const radius = inVehicle
      ? COLLECTIBLE_PICKUP_RADIUS_VEHICLE
      : COLLECTIBLE_PICKUP_RADIUS_FOOT;
    const radiusSq = radius * radius;

    let pickedDef: CollectibleDefinition | null = null;
    let pickedNode: CollectibleNode | null = null;

    if (this.nodes.length > 0) {
      for (let i = 0; i < this.nodes.length; i++) {
        const node = this.nodes[i];
        const def = node.def;
        if (this.collectedSet.has(def.id)) {
          if (node.root.visible) node.root.visible = false;
          continue;
        }

        // Bob & counter-rotate pooled emblem meshes without allocating
        const phase = t + node.phase;
        node.spinner.position.y = Math.sin(phase * 2.4) * 0.22;
        node.core.rotation.y = phase * 1.9;
        node.outerRing.rotation.y = -phase * 1.35;
        node.outerRing.rotation.x = Math.sin(phase * 1.1) * 0.32;
        node.innerRing.rotation.z = phase * 2.1;

        if (pickedDef === null && hasValidPlayer) {
          const dy = Math.abs(playerPos.y - def.y);
          if (dy <= COLLECTIBLE_MAX_VERTICAL_DELTA) {
            const dx = playerPos.x - def.x;
            const dz = playerPos.z - def.z;
            if (dx * dx + dz * dz <= radiusSq) {
              pickedDef = def;
              pickedNode = node;
            }
          }
        }
      }
    } else if (hasValidPlayer) {
      // Headless path (when constructed with scene = null)
      for (let i = 0; i < COLLECTIBLE_DEFINITIONS.length; i++) {
        const def = COLLECTIBLE_DEFINITIONS[i];
        if (this.collectedSet.has(def.id)) continue;
        const dy = Math.abs(playerPos.y - def.y);
        if (dy > COLLECTIBLE_MAX_VERTICAL_DELTA) continue;
        const dx = playerPos.x - def.x;
        const dz = playerPos.z - def.z;
        if (dx * dx + dz * dz <= radiusSq) {
          pickedDef = def;
          break;
        }
      }
    }

    if (pickedDef === null) {
      return NO_PICKUP_RESULT;
    }

    this.collectedSet.add(pickedDef.id);
    if (pickedNode) {
      pickedNode.root.visible = false;
    }
    this.persist();

    const isJackpot = this.collectedSet.size >= total;
    const cashAwardedPhp = isJackpot
      ? COLLECTIBLE_REWARD_PHP + COLLECTIBLE_JACKPOT_PHP
      : COLLECTIBLE_REWARD_PHP;

    return {
      pickedUp: {
        id: pickedDef.id,
        title: pickedDef.title,
        districtLabel: pickedDef.districtLabel,
        collected: true,
      },
      cashAwardedPhp,
      isJackpot,
    };
  }

  getState(): CollectibleState {
    const collected = this.collectedSet.size;
    const total = COLLECTIBLE_DEFINITIONS.length;
    return {
      collected,
      total,
      jackpotEarned: collected >= total,
      rewardEachPhp: COLLECTIBLE_REWARD_PHP,
      jackpotPhp: COLLECTIBLE_JACKPOT_PHP,
    };
  }

  getSummaries(): CollectibleSummary[] {
    return COLLECTIBLE_DEFINITIONS.map((def) => ({
      id: def.id,
      title: def.title,
      districtLabel: def.districtLabel,
      collected: this.collectedSet.has(def.id),
    }));
  }

  getMinimapBlips(): CollectibleBlip[] {
    const blips: CollectibleBlip[] = [];
    for (let i = 0; i < COLLECTIBLE_DEFINITIONS.length; i++) {
      const def = COLLECTIBLE_DEFINITIONS[i];
      if (this.collectedSet.has(def.id)) continue;
      blips.push({
        id: def.id,
        x: def.x,
        z: def.z,
        kind: 'collectible',
        color: BLIP_COLOR_GOLD,
        label: def.title,
      });
    }
    return blips;
  }

  reset(): void {
    this.collectedSet.clear();
    this.persist();
    for (let i = 0; i < this.nodes.length; i++) {
      this.nodes[i].root.visible = true;
    }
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
    this.nodes.length = 0;
    this.rootGroup = null;
  }

  private persist(): void {
    saveCollectedIds(Array.from(this.collectedSet));
  }
}
