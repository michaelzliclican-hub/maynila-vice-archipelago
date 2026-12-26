import { beforeEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  COLLECTIBLES_STORAGE_KEY,
  COLLECTIBLE_DEFINITIONS,
  COLLECTIBLE_JACKPOT_PHP,
  COLLECTIBLE_REWARD_PHP,
  CollectibleSystem,
  loadCollectedIds,
  sanitizeCollectedIds,
  saveCollectedIds,
} from '@/gameplay/CollectibleSystem';
import { generateCityLayout } from '@/world/CityLayout';
import { PIER_BOUNDS, isPointInWater } from '@/gameplay/WaterPhysics';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

function getOrInstallStorage(): Storage {
  const win = (globalThis as { window?: { localStorage?: Storage } }).window;
  if (win && win.localStorage && typeof win.localStorage.setItem === 'function') {
    return win.localStorage;
  }
  const desc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  if (desc && typeof desc.get !== 'function' && globalThis.localStorage) {
    return globalThis.localStorage;
  }
  const mem = createMemoryStorage();
  Object.defineProperty(globalThis, 'localStorage', {
    value: mem,
    configurable: true,
    writable: true,
  });
  return mem;
}

describe('COLLECTIBLE_DEFINITIONS', () => {
  it('defines exactly 15 unique, well-spaced relics across Metro Manila', () => {
    expect(COLLECTIBLE_DEFINITIONS).toHaveLength(15);
    const ids = new Set(COLLECTIBLE_DEFINITIONS.map((d) => d.id));
    expect(ids.size).toBe(15);

    const districts = new Set(COLLECTIBLE_DEFINITIONS.map((d) => d.districtLabel));
    expect(districts.size).toBeGreaterThanOrEqual(5);

    for (const def of COLLECTIBLE_DEFINITIONS) {
      expect(def.title.trim().length).toBeGreaterThan(0);
      expect(def.districtLabel.trim().length).toBeGreaterThan(0);
      expect(Number.isFinite(def.x)).toBe(true);
      expect(Number.isFinite(def.y)).toBe(true);
      expect(Number.isFinite(def.z)).toBe(true);
    }

    // No two relics share the same spot
    for (let i = 0; i < COLLECTIBLE_DEFINITIONS.length; i++) {
      for (let j = i + 1; j < COLLECTIBLE_DEFINITIONS.length; j++) {
        const a = COLLECTIBLE_DEFINITIONS[i];
        const b = COLLECTIBLE_DEFINITIONS[j];
        expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(20);
      }
    }
  });

  it('keeps every relic clear of building footprints and verifies landmark bounds', () => {
    const layout = generateCityLayout(2026);
    for (const def of COLLECTIBLE_DEFINITIONS) {
      for (const b of layout.buildings) {
        const insideX = Math.abs(def.x - b.x) < b.w * 0.5 + 1.0;
        const insideZ = Math.abs(def.z - b.z) < b.d * 0.5 + 1.0;
        expect(insideX && insideZ, `Relic ${def.id} overlaps building ${b.id}`).toBe(false);
      }
    }

    const pierRelic = COLLECTIBLE_DEFINITIONS.find((d) => d.id === 'sunset-pier-eye')!;
    expect(pierRelic.x).toBeGreaterThanOrEqual(PIER_BOUNDS.minX);
    expect(pierRelic.x).toBeLessThanOrEqual(PIER_BOUNDS.maxX);
    expect(pierRelic.z).toBeGreaterThanOrEqual(PIER_BOUNDS.minZ);
    expect(pierRelic.z).toBeLessThanOrEqual(PIER_BOUNDS.maxZ);
    expect(pierRelic.y).toBeCloseTo(PIER_BOUNDS.topY + 1.35, 1);

    const bayRelic = COLLECTIBLE_DEFINITIONS.find((d) => d.id === 'manila-bay-buoy')!;
    expect(isPointInWater(bayRelic.x, bayRelic.z)).toBe(true);

    const skywayRelics = COLLECTIBLE_DEFINITIONS.filter((d) => d.districtLabel === 'Metro Skyway');
    expect(skywayRelics.length).toBe(2);
    for (const r of skywayRelics) {
      expect(r.x).toBe(layout.skyway.x);
      expect(r.y).toBeCloseTo(layout.skyway.deckY + 1.35, 1);
      expect(r.z).toBeGreaterThanOrEqual(layout.skyway.zEnd);
      expect(r.z).toBeLessThanOrEqual(layout.skyway.zStart);
    }
  });
});

describe('Collectible persistence helpers', () => {
  let storage: Storage;

  beforeEach(() => {
    storage = getOrInstallStorage();
    storage.removeItem(COLLECTIBLES_STORAGE_KEY);
  });

  it('sanitizes malformed, duplicate, and unknown IDs', () => {
    expect(sanitizeCollectedIds(null)).toEqual([]);
    expect(sanitizeCollectedIds('baywalk-promenade')).toEqual([]);
    expect(sanitizeCollectedIds({})).toEqual([]);
    expect(
      sanitizeCollectedIds([
        'baywalk-promenade',
        'unknown-relic',
        123,
        'baywalk-promenade',
        'skyway-toll-gantry',
        null,
      ]),
    ).toEqual(['baywalk-promenade', 'skyway-toll-gantry']);
  });

  it('saves and reloads collected IDs cleanly', () => {
    saveCollectedIds(['sunset-pier-eye', 'bad-id', 'sunset-pier-eye', 'tropical-cove-shore']);
    expect(loadCollectedIds()).toEqual(['sunset-pier-eye', 'tropical-cove-shore']);

    // Corrupt JSON returns empty array safely
    storage.setItem(COLLECTIBLES_STORAGE_KEY, '{not-json');
    expect(loadCollectedIds()).toEqual([]);
  });
});

describe('CollectibleSystem', () => {
  let storage: Storage;

  beforeEach(() => {
    storage = getOrInstallStorage();
    storage.removeItem(COLLECTIBLES_STORAGE_KEY);
  });

  it('uses a shared geometry/material pool and hides collected beacons', () => {
    const scene = new THREE.Scene();
    const sys = new CollectibleSystem(scene);
    const group = sys.getGroup();
    expect(group).not.toBeNull();
    expect(scene.children).toContain(group);

    const uniqueGeos = new Set<THREE.BufferGeometry>();
    const uniqueMats = new Set<THREE.Material>();
    group!.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        expect(obj.castShadow).toBe(false);
        expect(obj.receiveShadow).toBe(false);
        uniqueGeos.add(obj.geometry);
        uniqueMats.add(obj.material as THREE.Material);
      }
    });
    expect(uniqueGeos.size).toBe(5);
    expect(uniqueMats.size).toBe(5);

    const first = COLLECTIBLE_DEFINITIONS[0];
    const beacon = group!.getObjectByName(`collectible-${first.id}`)!;
    expect(beacon.visible).toBe(true);

    const res = sys.update(0.016, 1.0, { x: first.x, y: first.y - 0.5, z: first.z }, false);
    expect(res.pickedUp?.id).toBe(first.id);
    expect(res.cashAwardedPhp).toBe(COLLECTIBLE_REWARD_PHP);
    expect(res.isJackpot).toBe(false);
    expect(beacon.visible).toBe(false);

    sys.dispose();
    expect(scene.children).not.toContain(group);
  });

  it('respects on-foot (4.5m) vs vehicle (6.5m) pickup radii', () => {
    const sys = new CollectibleSystem(new THREE.Scene());
    const target = COLLECTIBLE_DEFINITIONS[0];

    // 5.5m away: too far on foot, valid in vehicle
    const onFootMiss = sys.update(0.016, 0.5, { x: target.x + 5.5, y: target.y, z: target.z }, false);
    expect(onFootMiss.pickedUp).toBeNull();
    expect(onFootMiss.cashAwardedPhp).toBe(0);

    const inVehicleHit = sys.update(0.016, 0.6, { x: target.x + 5.5, y: target.y, z: target.z }, true);
    expect(inVehicleHit.pickedUp?.id).toBe(target.id);
    expect(inVehicleHit.cashAwardedPhp).toBe(COLLECTIBLE_REWARD_PHP);

    sys.dispose();
  });

  it('gates elevated Skyway relics by Y coordinate so ground driving cannot steal them', () => {
    const sys = new CollectibleSystem(new THREE.Scene());
    const skyway = COLLECTIBLE_DEFINITIONS.find((d) => d.id === 'skyway-toll-gantry')!;

    // Driving directly underneath on East Ring Road at y=1.2
    const underMiss = sys.update(0.016, 1.0, { x: skyway.x, y: 1.2, z: skyway.z }, true);
    expect(underMiss.pickedUp).toBeNull();
    expect(sys.getState().collected).toBe(0);

    // Driving up on the Skyway deck at y=9.7
    const deckHit = sys.update(0.016, 1.2, { x: skyway.x, y: 9.7, z: skyway.z }, true);
    expect(deckHit.pickedUp?.id).toBe(skyway.id);
    expect(deckHit.cashAwardedPhp).toBe(COLLECTIBLE_REWARD_PHP);
    expect(sys.getState().collected).toBe(1);

    sys.dispose();
  });

  it('awards jackpot bonus on the 15th relic, filters minimap blips, persists, and resets', () => {
    const sys = new CollectibleSystem(new THREE.Scene());
    expect(sys.getMinimapBlips()).toHaveLength(15);
    expect(sys.getState()).toEqual({
      collected: 0,
      total: 15,
      jackpotEarned: false,
      rewardEachPhp: COLLECTIBLE_REWARD_PHP,
      jackpotPhp: COLLECTIBLE_JACKPOT_PHP,
    });

    let totalCash = 0;
    for (let i = 0; i < 14; i++) {
      const def = COLLECTIBLE_DEFINITIONS[i];
      const res = sys.update(0.016, i * 0.2, { x: def.x, y: def.y, z: def.z }, false);
      expect(res.pickedUp?.id).toBe(def.id);
      expect(res.cashAwardedPhp).toBe(COLLECTIBLE_REWARD_PHP);
      expect(res.isJackpot).toBe(false);
      totalCash += res.cashAwardedPhp;
    }

    expect(sys.getMinimapBlips()).toHaveLength(1);
    const last = COLLECTIBLE_DEFINITIONS[14];
    expect(sys.getMinimapBlips()[0]).toEqual({
      id: last.id,
      x: last.x,
      z: last.z,
      kind: 'collectible',
      color: '#fbbf24',
      label: last.title,
    });

    // Reloading in a fresh instance restores all 14 collected relics
    const reloaded = new CollectibleSystem(new THREE.Scene());
    expect(reloaded.getState().collected).toBe(14);
    expect(reloaded.getState().jackpotEarned).toBe(false);
    expect(reloaded.getMinimapBlips()).toHaveLength(1);

    // Collecting the 15th relic triggers jackpot payout (₱1,000 + ₱25,000)
    const finalRes = reloaded.update(0.016, 4.0, { x: last.x, y: last.y, z: last.z }, true);
    expect(finalRes.pickedUp?.id).toBe(last.id);
    expect(finalRes.isJackpot).toBe(true);
    expect(finalRes.cashAwardedPhp).toBe(COLLECTIBLE_REWARD_PHP + COLLECTIBLE_JACKPOT_PHP);
    totalCash += finalRes.cashAwardedPhp;
    expect(totalCash).toBe(15 * COLLECTIBLE_REWARD_PHP + COLLECTIBLE_JACKPOT_PHP);

    expect(reloaded.getState().collected).toBe(15);
    expect(reloaded.getState().jackpotEarned).toBe(true);
    expect(reloaded.getMinimapBlips()).toHaveLength(0);
    expect(reloaded.getSummaries().every((s) => s.collected)).toBe(true);

    // Reset restores all 15 beacons and clears storage
    reloaded.reset();
    expect(reloaded.getState().collected).toBe(0);
    expect(reloaded.getState().jackpotEarned).toBe(false);
    expect(reloaded.getMinimapBlips()).toHaveLength(15);
    expect(reloaded.getSummaries().every((s) => !s.collected)).toBe(true);
    expect(loadCollectedIds()).toEqual([]);

    const firstBeacon = reloaded.getGroup()!.getObjectByName(`collectible-${COLLECTIBLE_DEFINITIONS[0].id}`)!;
    expect(firstBeacon.visible).toBe(true);

    sys.dispose();
    reloaded.dispose();
  });
});
