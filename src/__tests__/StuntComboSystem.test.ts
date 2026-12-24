import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SLALOM_BUOYS,
  STUNTS_STORAGE_KEY,
  StuntComboSystem,
  loadStuntStats,
  sanitizeStuntStats,
  saveStuntStats,
  type StuntUpdateContext,
} from '@/gameplay/StuntComboSystem';
import { getWaveHeight } from '@/gameplay/WaterPhysics';

function makeCtx(overrides: Partial<StuntUpdateContext> = {}): StuntUpdateContext {
  return {
    x: 0,
    y: 0.5,
    z: 0,
    speedKmh: 0,
    inVehicle: true,
    inBoat: false,
    isDrifting: false,
    isAirborne: false,
    timeSec: 0,
    rainIntensity: 0,
    ...overrides,
  };
}

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
}

describe('sanitizeStuntStats & storage helpers', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns zeroed defaults for missing or corrupted inputs', () => {
    const empty = {
      bestComboScore: 0,
      bestAirTimeSec: 0,
      totalStuntCashPhp: 0,
      buoysCleared: 0,
    };

    expect(sanitizeStuntStats(null)).toEqual(empty);
    expect(sanitizeStuntStats(undefined)).toEqual(empty);
    expect(sanitizeStuntStats('corrupted')).toEqual(empty);
    expect(sanitizeStuntStats(1234)).toEqual(empty);
    expect(sanitizeStuntStats([])).toEqual(empty);
  });

  it('sanitizes negative, NaN, and fractional values cleanly', () => {
    expect(
      sanitizeStuntStats({
        bestComboScore: 1450.9,
        bestAirTimeSec: 2.346,
        totalStuntCashPhp: -250,
        buoysCleared: Number.NaN,
      }),
    ).toEqual({
      bestComboScore: 1450,
      bestAirTimeSec: 2.35,
      totalStuntCashPhp: 0,
      buoysCleared: 0,
    });
  });

  it('round-trips stats through LocalStorage and recovers from invalid JSON', () => {
    const sample = {
      bestComboScore: 2400,
      bestAirTimeSec: 1.82,
      totalStuntCashPhp: 950,
      buoysCleared: 4,
    };
    saveStuntStats(sample);
    expect(loadStuntStats()).toEqual(sample);

    localStorage.setItem(STUNTS_STORAGE_KEY, '{not valid json');
    expect(loadStuntStats()).toEqual({
      bestComboScore: 0,
      bestAirTimeSec: 0,
      totalStuntCashPhp: 0,
      buoysCleared: 0,
    });
  });
});

describe('StuntComboSystem', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('defines 5 floating Manila Bay / River mouth slalom buoys and blips', () => {
    expect(SLALOM_BUOYS).toHaveLength(5);
    expect(SLALOM_BUOYS.map((b) => [b.x, b.z])).toEqual([
      [-210, 58],
      [-236, 102],
      [-262, -48],
      [-230, -148],
      [-208, -264],
    ]);

    const sys = new StuntComboSystem(null);
    const blips = sys.getBuoyBlips();
    expect(blips).toHaveLength(5);
    for (const blip of blips) {
      expect(blip.kind).toBe('buoy');
      expect(blip.color).toMatch(/^#/);
      expect(blip.label.length).toBeGreaterThan(0);
    }
    sys.dispose();
  });

  it('accumulates score and multiplier during sustained drift, then banks cash into stats', () => {
    const sys = new StuntComboSystem(null);

    // 2.0s sustained drift above 28 km/h
    for (let i = 0; i < 10; i++) {
      sys.update(0.2, makeCtx({ speedKmh: 72, isDrifting: true, timeSec: i * 0.2 }));
    }

    const activeState = sys.getComboState();
    expect(activeState.active).toBe(true);
    expect(activeState.kind).toBe('drift');
    expect(activeState.score).toBeGreaterThan(300);
    expect(activeState.multiplier).toBeGreaterThanOrEqual(2);
    expect(activeState.bankTimerRatio).toBeCloseTo(1, 3);

    // Coast calmly until bank timer expires (2.8s)
    sys.update(1.4, makeCtx({ speedKmh: 40, isDrifting: false, timeSec: 2.0 }));
    expect(sys.getComboState().bankTimerRatio).toBeGreaterThan(0.4);

    const bankResult = sys.update(1.5, makeCtx({ speedKmh: 40, isDrifting: false, timeSec: 3.4 }));
    expect(bankResult.bankedCashPhp).toBeGreaterThanOrEqual(50);
    expect(bankResult.bankedLabel).toBeTruthy();

    const postState = sys.getComboState();
    expect(postState.active).toBe(false);
    expect(postState.score).toBe(0);
    expect(postState.lastBankedCash).toBe(bankResult.bankedCashPhp);
    expect(postState.resultBannerTimer).toBeCloseTo(2.8, 2);

    const stats = sys.getStats();
    expect(stats.totalStuntCashPhp).toBe(bankResult.bankedCashPhp);
    expect(stats.bestComboScore).toBeGreaterThan(0);
    expect(loadStuntStats()).toEqual(stats);

    sys.dispose();
  });

  it('awards Big Air score on landing >= 0.55s and tracks bestAirTimeSec', () => {
    const sys = new StuntComboSystem(null);

    // Launch and stay airborne for 1.2s at speed > 35 km/h
    for (let i = 0; i < 6; i++) {
      sys.update(0.2, makeCtx({ speedKmh: 105, isAirborne: true, y: 4.5, timeSec: i * 0.2 }));
    }
    expect(sys.getComboState().active).toBe(false);

    // Land
    sys.update(0.05, makeCtx({ speedKmh: 95, isAirborne: false, y: 0.5, timeSec: 1.25 }));

    const landedState = sys.getComboState();
    expect(landedState.active).toBe(true);
    expect(landedState.kind).toBe('big_air');
    expect(landedState.score).toBe(Math.round(1.2 * 380));
    expect(landedState.multiplier).toBe(2);
    expect(sys.getStats().bestAirTimeSec).toBeCloseTo(1.2, 2);

    // Bank it
    const banked = sys.update(3.1, makeCtx({ speedKmh: 60, timeSec: 4.35 }));
    expect(banked.bankedCashPhp).toBeGreaterThanOrEqual(50);

    // Short hop (< 0.55s) should not trigger Big Air
    sys.update(0.3, makeCtx({ speedKmh: 90, isAirborne: true, timeSec: 5.0 }));
    sys.update(0.1, makeCtx({ speedKmh: 85, isAirborne: false, timeSec: 5.3 }));
    expect(sys.getComboState().active).toBe(false);

    sys.dispose();
  });

  it('busts an active combo >= 60 on crash without awarding cash', () => {
    const sys = new StuntComboSystem(null);

    for (let i = 0; i < 5; i++) {
      sys.update(0.2, makeCtx({ speedKmh: 75, isDrifting: true, timeSec: i * 0.2 }));
    }
    expect(sys.getComboState().score).toBeGreaterThanOrEqual(60);

    sys.registerCrash();

    const crashed = sys.getComboState();
    expect(crashed.active).toBe(false);
    expect(crashed.score).toBe(0);
    expect(crashed.multiplier).toBe(1);
    expect(crashed.busted).toBe(true);
    expect(crashed.lastBankedLabel).toBe('COMBO LOST');
    expect(crashed.resultBannerTimer).toBeCloseTo(2.2, 2);
    expect(sys.getStats().totalStuntCashPhp).toBe(0);

    sys.dispose();
  });

  it('clears marine buoy gates in boat mode with a 12s per-gate cooldown', () => {
    const sys = new StuntComboSystem(null);
    const gate = SLALOM_BUOYS[0];
    const waterY = getWaveHeight(gate.x, gate.z, 1.0, 0);

    // Passing inside radius while NOT in boat should not clear
    const carPass = sys.update(
      0.1,
      makeCtx({ x: gate.x, y: waterY + 0.5, z: gate.z, speedKmh: 60, inBoat: false, timeSec: 1.0 }),
    );
    expect(carPass.buoyCleared).toBeUndefined();
    expect(sys.getStats().buoysCleared).toBe(0);

    // Passing in boat clears the gate
    const boatPass = sys.update(
      0.1,
      makeCtx({ x: gate.x + 2, y: waterY + 0.4, z: gate.z - 1, speedKmh: 55, inBoat: true, timeSec: 1.1 }),
    );
    expect(boatPass.buoyCleared).toBe(true);
    expect(sys.getComboState().kind).toBe('buoy_gate');
    expect(sys.getComboState().score).toBe(350);
    expect(sys.getComboState().multiplier).toBe(2);
    expect(sys.getStats().buoysCleared).toBe(1);

    // Re-passing immediately is blocked by cooldown
    const blocked = sys.update(
      5.0,
      makeCtx({ x: gate.x, y: waterY + 0.4, z: gate.z, speedKmh: 55, inBoat: true, timeSec: 6.1 }),
    );
    expect(blocked.buoyCleared).toBeUndefined();
    expect(sys.getStats().buoysCleared).toBe(1);

    // After 12s total cooldown elapsed, gate can be cleared again
    const waterY2 = getWaveHeight(gate.x, gate.z, 13.5, 0);
    const clearedAgain = sys.update(
      7.4,
      makeCtx({ x: gate.x, y: waterY2 + 0.4, z: gate.z, speedKmh: 55, inBoat: true, timeSec: 13.5 }),
    );
    expect(clearedAgain.buoyCleared).toBe(true);
    expect(sys.getStats().buoysCleared).toBe(2);

    sys.dispose();
  });

  it('tracks speed run trickle points at >= 120 km/h and clears cleanly on reset()', () => {
    const sys = new StuntComboSystem(null);

    sys.update(1.0, makeCtx({ speedKmh: 140, timeSec: 1.0 }));
    const state = sys.getComboState();
    expect(state.active).toBe(true);
    expect(state.kind).toBe('speed_run');
    expect(state.score).toBe(85);

    sys.reset();
    const resetState = sys.getComboState();
    expect(resetState.active).toBe(false);
    expect(resetState.score).toBe(0);
    expect(resetState.resultBannerTimer).toBe(0);

    sys.dispose();
  });

  it('builds WebGPU-safe buoy meshes with normals and disposes cleanly', () => {
    const scene = new THREE.Scene();
    const sys = new StuntComboSystem(scene);
    expect(scene.children.length).toBe(1);

    let meshCount = 0;
    scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        meshCount += 1;
        expect(obj.geometry.getAttribute('normal')).toBeDefined();
      }
    });
    expect(meshCount).toBeGreaterThanOrEqual(SLALOM_BUOYS.length * 3);

    sys.update(0.1, makeCtx({ timeSec: 2.5, rainIntensity: 0.6 }));
    const gateObj = scene.getObjectByName(SLALOM_BUOYS[0].id);
    expect(gateObj).toBeDefined();
    expect(gateObj!.position.y).toBeCloseTo(
      getWaveHeight(SLALOM_BUOYS[0].x, SLALOM_BUOYS[0].z, 2.5, 0.6) - 0.08,
      3,
    );

    sys.dispose();
    expect(scene.children.length).toBe(0);
    // Double dispose is a safe no-op
    expect(() => sys.dispose()).not.toThrow();
  });
});
