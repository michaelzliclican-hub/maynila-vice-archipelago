import { beforeEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  SPEED_TRAPS_STORAGE_KEY,
  SPEED_TRAP_BANNER_SEC,
  SPEED_TRAP_COOLDOWN_SEC,
  SPEED_TRAP_DEFINITIONS,
  SPEED_TRAP_FLASH_SEC,
  SPEED_TRAP_MIN_TRIGGER_KMH,
  SPEED_TRAP_PB_BONUS_PHP,
  SpeedCameraSystem,
  computeSpeedTrapStars,
  loadSpeedTrapRecords,
  sanitizeSpeedTrapRecords,
  saveSpeedTrapRecords,
} from '@/gameplay/SpeedCameraSystem';
import { generateCityLayout } from '@/world/CityLayout';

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

describe('SPEED_TRAP_DEFINITIONS', () => {
  it('defines exactly 6 unique traps totaling 18 stars with ordered thresholds', () => {
    expect(SPEED_TRAP_DEFINITIONS).toHaveLength(6);
    const ids = new Set(SPEED_TRAP_DEFINITIONS.map((d) => d.id));
    expect(ids.size).toBe(6);

    for (const def of SPEED_TRAP_DEFINITIONS) {
      expect(def.label.trim().length).toBeGreaterThan(0);
      expect(def.districtLabel.trim().length).toBeGreaterThan(0);
      expect(def.tier1Kmh).toBeGreaterThanOrEqual(75);
      expect(def.tier2Kmh).toBeGreaterThan(def.tier1Kmh);
      expect(def.tier3Kmh).toBeGreaterThan(def.tier2Kmh);
      expect(def.tier3Kmh).toBeLessThanOrEqual(155);
    }
  });

  it('sits cleanly on roads/bridges/skyway with zero building or jump-ramp overlap', () => {
    const layout = generateCityLayout(2026);

    for (const def of SPEED_TRAP_DEFINITIONS) {
      // Clear of all building footprints (including roadside mast margin)
      for (const b of layout.buildings) {
        const insideX = Math.abs(def.x - b.x) < b.w * 0.5 + 1.0;
        const insideZ = Math.abs(def.z - b.z) < b.d * 0.5 + 1.0;
        expect(insideX && insideZ, `Speed trap ${def.id} overlaps building ${b.id}`).toBe(false);
      }

      // Clear of stunt jump ramps
      for (const r of layout.ramps) {
        const rw = Math.abs(Math.sin(r.rotationY)) > 0.5 ? r.length : r.width;
        const rd = Math.abs(Math.sin(r.rotationY)) > 0.5 ? r.width : r.length;
        const overlapsRamp =
          Math.abs(def.x - r.x) < rw * 0.5 + 2.0 && Math.abs(def.z - r.z) < rd * 0.5 + 2.0;
        expect(overlapsRamp, `Speed trap ${def.id} overlaps ramp ${r.id}`).toBe(false);
      }

      if (def.id === 'metro-skyway') {
        expect(def.x).toBe(layout.skyway.x);
        expect(def.deckY).toBe(layout.skyway.deckY);
        expect(def.y).toBeCloseTo(layout.skyway.deckY + 1.35, 2);
        expect(def.z).toBeGreaterThanOrEqual(layout.skyway.zEnd);
        expect(def.z).toBeLessThanOrEqual(layout.skyway.zStart);
        expect(def.maxVerticalDelta).toBeLessThanOrEqual(4.5);
      } else {
        // Must sit directly on a valid road segment
        const onRoad = layout.roads.some((road) => {
          const hw = (road.axis === 'x' ? road.length : road.width) * 0.5;
          const hd = (road.axis === 'x' ? road.width : road.length) * 0.5;
          return Math.abs(def.x - road.x) <= hw && Math.abs(def.z - road.z) <= hd;
        });
        expect(onRoad, `Speed trap ${def.id} must sit on a road segment`).toBe(true);
      }
    }

    const bridgeTrap = SPEED_TRAP_DEFINITIONS.find((d) => d.id === 'pasig-bridge')!;
    expect(bridgeTrap.x).toBe(layout.river.mainBridgeX);
    expect(bridgeTrap.z).toBeGreaterThan(layout.river.zMin);
    expect(bridgeTrap.z).toBeLessThan(layout.river.zMax);
  });

  it('computes 0..3 stars accurately from thresholds', () => {
    const roxas = SPEED_TRAP_DEFINITIONS.find((d) => d.id === 'roxas-blvd')!;
    expect(computeSpeedTrapStars(roxas, 50)).toBe(0);
    expect(computeSpeedTrapStars(roxas, roxas.tier1Kmh - 1)).toBe(0);
    expect(computeSpeedTrapStars(roxas, roxas.tier1Kmh)).toBe(1);
    expect(computeSpeedTrapStars(roxas, roxas.tier2Kmh)).toBe(2);
    expect(computeSpeedTrapStars(roxas, roxas.tier3Kmh)).toBe(3);
  });
});

describe('Speed trap persistence helpers', () => {
  let storage: Storage;

  beforeEach(() => {
    storage = getOrInstallStorage();
    storage.removeItem(SPEED_TRAPS_STORAGE_KEY);
  });

  it('sanitizes invalid, unknown, and tampered records safely', () => {
    expect(sanitizeSpeedTrapRecords(null)).toEqual({});
    expect(sanitizeSpeedTrapRecords([])).toEqual({});
    expect(sanitizeSpeedTrapRecords('bad')).toEqual({});

    const cleaned = sanitizeSpeedTrapRecords({
      'roxas-blvd': { bestKmh: 108.4, stars: 3 }, // stars recomputed from 108 -> 2
      'unknown-trap': { bestKmh: 200, stars: 3 },
      __proto__: { bestKmh: 200, stars: 3 },
      'ayala-ave': { bestKmh: -10, stars: 1 },
      'central-edsa': 'corrupt',
      'metro-skyway': { bestKmh: 162, stars: 0 }, // stars recomputed from 162 -> 3
    });

    expect(cleaned).toEqual({
      'roxas-blvd': { bestKmh: 108, stars: 2 },
      'metro-skyway': { bestKmh: 162, stars: 3 },
    });
    expect(Object.prototype.hasOwnProperty.call(cleaned, 'unknown-trap')).toBe(false);
  });

  it('saves, reloads, and handles corrupt JSON gracefully', () => {
    saveSpeedTrapRecords({
      'roxas-blvd': { bestKmh: 140, stars: 3 },
      'fake-id': { bestKmh: 150, stars: 3 },
    });
    expect(loadSpeedTrapRecords()).toEqual({
      'roxas-blvd': { bestKmh: 140, stars: 3 },
    });

    storage.setItem(SPEED_TRAPS_STORAGE_KEY, '{broken-json');
    expect(loadSpeedTrapRecords()).toEqual({});
  });
});

describe('SpeedCameraSystem', () => {
  let storage: Storage;

  beforeEach(() => {
    storage = getOrInstallStorage();
    storage.removeItem(SPEED_TRAPS_STORAGE_KEY);
  });

  it('uses shared pooled geometry/materials with castShadow/receiveShadow disabled', () => {
    const scene = new THREE.Scene();
    const sys = new SpeedCameraSystem(scene);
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
    expect(uniqueGeos.size).toBe(7);
    expect(uniqueMats.size).toBe(6); // idle strobe active across all 6 traps initially

    expect(sys.getState().totalStars).toBe(18);
    expect(sys.getMinimapBlips()).toHaveLength(6);
    expect(sys.getMinimapBlips()[0].kind).toBe('speed_trap');

    // Triggering swaps the triggered trap's strobe bulb material to flash material
    const roxas = SPEED_TRAP_DEFINITIONS[0];
    const hit = sys.update(0.016, { x: roxas.x, y: roxas.y, z: roxas.z }, 110, true);
    expect(hit.triggered).toBe(true);

    sys.dispose();
    expect(scene.children).not.toContain(group);
  });

  it('pays incremental star tier deltas, cumulative jump rewards, and ₱300 PB bonuses', () => {
    const sys = new SpeedCameraSystem(null);
    const roxas = SPEED_TRAP_DEFINITIONS.find((d) => d.id === 'roxas-blvd')!;
    const ayala = SPEED_TRAP_DEFINITIONS.find((d) => d.id === 'ayala-ave')!;

    // Below minimum trigger speed or on foot -> ignored
    expect(sys.update(0.016, { x: roxas.x, y: roxas.y, z: roxas.z }, 120, false).triggered).toBe(
      false,
    );
    expect(
      sys.update(
        0.016,
        { x: roxas.x, y: roxas.y, z: roxas.z },
        SPEED_TRAP_MIN_TRIGGER_KMH - 5,
        true,
      ).triggered,
    ).toBe(false);

    // 1★ first time on Roxas -> ₱750
    const r1 = sys.update(0.016, { x: roxas.x, y: roxas.y, z: roxas.z }, 80, true);
    expect(r1).toEqual({
      triggered: true,
      label: roxas.label,
      speedKmh: 80,
      stars: 1,
      bonusPhp: 750,
      isNewBest: true,
    });

    // Wait out cooldown -> beat PB while staying 1★ -> ₱300
    sys.update(SPEED_TRAP_COOLDOWN_SEC + 0.1, { x: 0, y: 1, z: 0 }, 0, false);
    const r2 = sys.update(0.016, { x: roxas.x, y: roxas.y, z: roxas.z }, 95, true);
    expect(r2.stars).toBe(1);
    expect(r2.isNewBest).toBe(true);
    expect(r2.bonusPhp).toBe(SPEED_TRAP_PB_BONUS_PHP);

    // Wait out cooldown -> slower than PB -> ₱0
    sys.update(SPEED_TRAP_COOLDOWN_SEC + 0.1, { x: 0, y: 1, z: 0 }, 0, false);
    const r3 = sys.update(0.016, { x: roxas.x, y: roxas.y, z: roxas.z }, 85, true);
    expect(r3.triggered).toBe(true);
    expect(r3.isNewBest).toBe(false);
    expect(r3.bonusPhp).toBe(0);

    // Wait out cooldown -> jump from 1★ straight to 3★ -> ₱1,500 + ₱2,500 = ₱4,000
    sys.update(SPEED_TRAP_COOLDOWN_SEC + 0.1, { x: 0, y: 1, z: 0 }, 0, false);
    const r4 = sys.update(0.016, { x: roxas.x, y: roxas.y, z: roxas.z }, 140, true);
    expect(r4.stars).toBe(3);
    expect(r4.bonusPhp).toBe(4000);

    // Fresh trap jumping straight to 3★ -> ₱750 + ₱1,500 + ₱2,500 = ₱4,750
    const a1 = sys.update(0.016, { x: ayala.x, y: ayala.y, z: ayala.z }, 150, true);
    expect(a1.stars).toBe(3);
    expect(a1.bonusPhp).toBe(4750);

    const state = sys.getState();
    expect(state.earnedStars).toBe(6);
    expect(state.totalStars).toBe(18);
    expect(state.trapsCleared).toBe(2);
    expect(state.bestOverallKmh).toBe(150);

    sys.dispose();
  });

  it('enforces per-trap 5s cooldown and gates elevated Skyway by Y coordinate', () => {
    const sys = new SpeedCameraSystem(null);
    const skyway = SPEED_TRAP_DEFINITIONS.find((d) => d.id === 'metro-skyway')!;

    // Driving directly underneath on East Ring Road at y=1.2 must NOT trigger Skyway trap
    const underMiss = sys.update(0.016, { x: skyway.x, y: 1.2, z: skyway.z }, 145, true);
    expect(underMiss.triggered).toBe(false);
    expect(sys.getState().earnedStars).toBe(0);

    // Driving on the Skyway deck triggers cleanly
    const hit1 = sys.update(0.016, { x: skyway.x, y: 9.7, z: skyway.z }, 125, true);
    expect(hit1.triggered).toBe(true);
    expect(hit1.stars).toBe(2);

    // Double-fire inside cooldown window is blocked
    const blocked = sys.update(2.5, { x: skyway.x, y: 9.7, z: skyway.z }, 160, true);
    expect(blocked.triggered).toBe(false);

    // After cooldown expires, re-trigger succeeds
    const hit2 = sys.update(2.6, { x: skyway.x, y: 9.7, z: skyway.z }, 160, true);
    expect(hit2.triggered).toBe(true);
    expect(hit2.stars).toBe(3);
    expect(hit2.bonusPhp).toBe(2500);

    sys.dispose();
  });

  it('decays flash and banner timers, persists across reload, and resets cleanly', () => {
    const sys = new SpeedCameraSystem(new THREE.Scene());
    const edsa = SPEED_TRAP_DEFINITIONS.find((d) => d.id === 'central-edsa')!;

    const hit = sys.update(0.016, { x: edsa.x, y: edsa.y, z: edsa.z }, 145, true);
    expect(hit.triggered).toBe(true);
    expect(sys.getState().flashTimer).toBeCloseTo(SPEED_TRAP_FLASH_SEC, 4);
    expect(sys.getState().bannerTimer).toBeCloseTo(SPEED_TRAP_BANNER_SEC, 4);
    expect(sys.getState().lastTrapLabel).toBe(edsa.label);

    // Decay flash while banner stays active
    sys.update(0.4, { x: 0, y: 1, z: 0 }, 0, false);
    expect(sys.getState().flashTimer).toBe(0);
    expect(sys.getState().bannerTimer).toBeCloseTo(SPEED_TRAP_BANNER_SEC - 0.4, 3);

    // Decay banner completely
    sys.update(3.0, { x: 0, y: 1, z: 0 }, 0, false);
    expect(sys.getState().bannerTimer).toBe(0);

    // Reloading in a fresh instance preserves records
    const reloaded = new SpeedCameraSystem(null);
    expect(reloaded.getState().earnedStars).toBe(3);
    expect(reloaded.getState().bestOverallKmh).toBe(145);
    expect(reloaded.getState().trapsCleared).toBe(1);
    expect(reloaded.getSummaries().find((s) => s.id === 'central-edsa')?.bestKmh).toBe(145);

    // Reset clears in-memory state and persisted storage
    reloaded.reset();
    expect(reloaded.getState().earnedStars).toBe(0);
    expect(reloaded.getState().bestOverallKmh).toBe(0);
    expect(reloaded.getState().trapsCleared).toBe(0);
    expect(reloaded.getState().lastTrapLabel).toBeNull();
    expect(loadSpeedTrapRecords()).toEqual({});

    sys.dispose();
    reloaded.dispose();
  });
});
