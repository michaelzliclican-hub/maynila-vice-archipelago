import { beforeEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  RACE_DEFINITIONS,
  RACES_STORAGE_KEY,
  RaceSystem,
  loadRaceRecords,
  sanitizeRaceRecords,
  saveRaceRecords,
} from '@/gameplay/RaceSystem';
import { PIER_BOUNDS } from '@/gameplay/WaterPhysics';

function segmentIntersectsRect(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
): boolean {
  // Liang-Barsky clip test
  let t0 = 0;
  let t1 = 1;
  const dx = bx - ax;
  const dz = bz - az;
  const checks: Array<[number, number]> = [
    [-dx, ax - minX],
    [dx, maxX - ax],
    [-dz, az - minZ],
    [dz, maxZ - az],
  ];
  for (const [p, q] of checks) {
    if (p === 0) {
      if (q < 0) return false;
    } else {
      const t = q / p;
      if (p < 0) {
        if (t > t1) return false;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return false;
        if (t < t1) t1 = t;
      }
    }
  }
  return t0 <= t1;
}

function clearStorage(): void {
  try {
    const desc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    if (desc && typeof desc.get !== 'function') {
      globalThis.localStorage?.removeItem?.(RACES_STORAGE_KEY);
    }
  } catch {
    // ignore restricted storage
  }
}

describe('RACE_DEFINITIONS', () => {
  it('defines 3 valid handcrafted circuits with positive prizes, laps, and gates', () => {
    expect(RACE_DEFINITIONS).toHaveLength(3);
    const ids = RACE_DEFINITIONS.map((r) => r.id);
    expect(ids).toEqual(['roxas-gp', 'bgc-circuit', 'bay-regatta']);

    for (const race of RACE_DEFINITIONS) {
      expect(race.laps).toBeGreaterThanOrEqual(2);
      expect(race.prize1stPhp).toBeGreaterThan(race.prize2ndPhp);
      expect(race.prize2ndPhp).toBeGreaterThan(race.prize3rdPhp);
      expect(race.prize3rdPhp).toBeGreaterThan(0);
      expect(race.gates.length).toBeGreaterThanOrEqual(4);
      for (const gate of race.gates) {
        expect(gate.radius).toBeGreaterThan(0);
      }
    }
  });

  it('keeps bgc-circuit completely off the elevated Skyway (x=170)', () => {
    const bgc = RACE_DEFINITIONS.find((r) => r.id === 'bgc-circuit')!;
    expect(Math.abs(bgc.startPos.x - 170)).toBeGreaterThan(50);
    for (const gate of bgc.gates) {
      expect(Math.abs(gate.x - 170)).toBeGreaterThan(50);
    }
  });

  it('keeps every bay-regatta waypoint and leg in open water and clear of Sunset Pier', () => {
    const regatta = RACE_DEFINITIONS.find((r) => r.id === 'bay-regatta')!;
    const points = [regatta.startPos, ...regatta.gates];
    const pad = 5;

    for (const pt of points) {
      expect(pt.x).toBeLessThanOrEqual(-205);
    }

    for (let i = 0; i < regatta.gates.length; i++) {
      const a = regatta.gates[i];
      const b = regatta.gates[(i + 1) % regatta.gates.length];
      const hitsPier = segmentIntersectsRect(
        a.x,
        a.z,
        b.x,
        b.z,
        PIER_BOUNDS.minX - pad,
        PIER_BOUNDS.maxX + pad,
        PIER_BOUNDS.minZ - pad,
        PIER_BOUNDS.maxZ + pad,
      );
      expect(hitsPier, `leg ${i} hits Sunset Pier`).toBe(false);
    }
  });
});

describe('sanitizeRaceRecords', () => {
  beforeEach(clearStorage);

  it('handles null, corrupted primitives, unknown ids, and invalid values safely', () => {
    expect(sanitizeRaceRecords(null)).toEqual({});
    expect(sanitizeRaceRecords(undefined)).toEqual({});
    expect(sanitizeRaceRecords('corrupt')).toEqual({});
    expect(sanitizeRaceRecords([])).toEqual({});

    const cleaned = sanitizeRaceRecords({
      'roxas-gp': { bestTimeSec: 42.345, wins: 2.9 },
      'bgc-circuit': { bestTimeSec: -5, wins: -3 },
      'bay-regatta': { bestTimeSec: Number.NaN, wins: 'bad' },
      'unknown-race': { bestTimeSec: 10, wins: 9 },
      'roxas-bad': 'not-an-object',
    });

    expect(cleaned).toEqual({
      'roxas-gp': { bestTimeSec: 42.35, wins: 2 },
      'bgc-circuit': { bestTimeSec: null, wins: 0 },
      'bay-regatta': { bestTimeSec: null, wins: 0 },
    });
  });

  it('round-trips via saveRaceRecords / loadRaceRecords without crashing', () => {
    saveRaceRecords({ 'roxas-gp': { bestTimeSec: 38.5, wins: 1 } });
    const loaded = loadRaceRecords();
    if (Object.keys(loaded).length > 0) {
      expect(loaded['roxas-gp']).toEqual({ bestTimeSec: 38.5, wins: 1 });
    }
  });
});

describe('RaceSystem lifecycle (headless)', () => {
  beforeEach(clearStorage);

  it('runs countdown 3 -> 2 -> 1 -> GO cleanly', () => {
    const sys = new RaceSystem(null);
    const started = sys.startRace('roxas-gp');
    expect(started).not.toBeNull();
    expect(started!.mode).toBe('car');
    expect(sys.getState().status).toBe('countdown');

    const seen: Array<{ event?: string; countdownValue?: number }> = [];
    // Advance in 0.2s steps so every integer tick is observed cleanly
    for (let i = 0; i < 16; i++) {
      const res = sys.update(0.2, started!.startPos, i * 0.2);
      if (res.event) {
        seen.push({ event: res.event, countdownValue: res.countdownValue });
      }
    }

    expect(seen).toEqual([
      { event: 'countdown_tick', countdownValue: 3 },
      { event: 'countdown_tick', countdownValue: 2 },
      { event: 'countdown_tick', countdownValue: 1 },
      { event: 'go', countdownValue: 0 },
    ]);
    expect(sys.getState().status).toBe('racing');
    sys.dispose();
  });

  it('progresses gates, increments laps, finishes podium with prize, and tracks blips', () => {
    const sys = new RaceSystem(null);
    const bgc = RACE_DEFINITIONS.find((r) => r.id === 'bgc-circuit')!;
    const started = sys.startRace('bgc-circuit')!;

    // Finish countdown quickly (0.2s ticks since update clamps dt <= 0.25)
    for (let i = 0; i < 16; i++) {
      sys.update(0.2, started.startPos, i * 0.2);
    }
    expect(sys.getState().status).toBe('racing');

    // Verify 1 active race_gate blip + 3 rival racer blips
    const blips = sys.getBlips();
    expect(blips).toHaveLength(4);
    expect(blips.filter((b) => b.kind === 'race_gate')).toHaveLength(1);
    expect(blips.filter((b) => b.kind === 'racer')).toHaveLength(3);

    const rivalsBefore = blips.filter((b) => b.kind === 'racer').map((b) => ({ x: b.x, z: b.z }));
    sys.update(0.2, started.startPos, 3.4);
    const rivalsAfter = sys.getBlips().filter((b) => b.kind === 'racer').map((b) => ({ x: b.x, z: b.z }));
    const movedAny = rivalsAfter.some(
      (r, i) => Math.hypot(r.x - rivalsBefore[i].x, r.z - rivalsBefore[i].z) > 0.05,
    );
    expect(movedAny).toBe(true);

    // Complete Lap 1
    let sawLap = false;
    for (let i = 0; i < bgc.gates.length; i++) {
      const g = bgc.gates[i];
      const res = sys.update(0.1, { x: g.x, y: g.y, z: g.z }, 4 + i * 0.1);
      if (i < bgc.gates.length - 1) {
        expect(res.event).toBe('gate');
      } else {
        expect(res.event).toBe('lap');
        sawLap = true;
      }
    }
    expect(sawLap).toBe(true);
    expect(sys.getState().lap).toBe(2);
    expect(sys.getState().gateIndex).toBe(0);

    // Complete Lap 2 -> finish!
    let finishRes: ReturnType<RaceSystem['update']> = {};
    for (let i = 0; i < bgc.gates.length; i++) {
      const g = bgc.gates[i];
      finishRes = sys.update(0.1, { x: g.x, y: g.y, z: g.z }, 6 + i * 0.1);
    }

    expect(finishRes.event).toBe('finished');
    expect(finishRes.finishPosition).toBe(1);
    expect(finishRes.prizePhp).toBe(bgc.prize1stPhp);
    expect(sys.getState().status).toBe('finished');
    expect(sys.getState().lastPrizePhp).toBe(bgc.prize1stPhp);
    expect(sys.getState().resultBannerTimer).toBeGreaterThan(0);

    const summary = sys.getSummaries().find((s) => s.id === 'bgc-circuit')!;
    expect(summary.wins).toBe(1);
    expect(summary.bestTimeSec).not.toBeNull();
    expect(summary.bestTimeSec!).toBeGreaterThan(0);

    // Advance banner timer to expiry
    for (let i = 0; i < 30; i++) {
      sys.update(0.25, started.startPos, 10 + i * 0.25);
    }
    expect(sys.getState().resultBannerTimer).toBe(0);
    sys.dispose();
  });

  it('abandons race cleanly and clears blips & state', () => {
    const sys = new RaceSystem(null);
    sys.startRace('roxas-gp');
    expect(sys.getBlips()).toHaveLength(4);

    sys.abandonRace();
    const state = sys.getState();
    expect(state.status).toBe('idle');
    expect(state.activeRaceId).toBeNull();
    expect(sys.getBlips()).toHaveLength(0);
    sys.dispose();
  });

  it('attaches valid normals on every scene geometry and disposes cleanly for car and boat races', () => {
    const scene = new THREE.Scene();
    const sys = new RaceSystem(scene);

    // Boat regatta spawns real BoatRig meshes with zero texture requirements
    const boatStart = sys.startRace('bay-regatta');
    expect(boatStart).not.toBeNull();
    sys.update(0.1, boatStart!.startPos, 0.5, 0.4);

    let meshCount = 0;
    scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        meshCount += 1;
        expect(obj.geometry.attributes.normal, `mesh ${obj.name} missing normal`).toBeDefined();
      }
    });
    expect(meshCount).toBeGreaterThan(10);

    // Switch to car race (fallback chassis without texture pack)
    const carStart = sys.startRace('roxas-gp');
    expect(carStart).not.toBeNull();
    sys.update(0.1, carStart!.startPos, 1.0, 0);

    scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        expect(obj.geometry.attributes.normal, `mesh ${obj.name} missing normal`).toBeDefined();
      }
    });

    sys.dispose();
    expect(scene.children).toHaveLength(0);
  });
});
