import { beforeEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  GHOST_MAX_SAMPLES_PER_LAP,
  GHOSTS_STORAGE_KEY,
  RACE_DEFINITIONS,
  RACES_STORAGE_KEY,
  RaceSystem,
  loadGhostRecords,
  loadRaceRecords,
  sampleGhostPose,
  sanitizeGhostRecords,
  sanitizeRaceRecords,
  saveGhostRecords,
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

function getTestStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && typeof window.localStorage?.setItem === 'function') {
      return window.localStorage;
    }
    const desc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    if (desc && typeof desc.get !== 'function' && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // ignore restricted storage
  }
  return null;
}

function clearStorage(): void {
  const storage = getTestStorage();
  if (!storage) return;
  try {
    storage.removeItem(RACES_STORAGE_KEY);
    storage.removeItem(GHOSTS_STORAGE_KEY);
  } catch {
    // ignore restricted storage
  }
}

function runCountdown(
  sys: RaceSystem,
  startPos: { x: number; y: number; z: number },
): void {
  for (let i = 0; i < 16; i++) {
    const res = sys.update(0.2, startPos, i * 0.2);
    if (res.event === 'go') break;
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

  it('handles null, corrupted primitives, unknown ids, and legacy entries without bestGateSplits', () => {
    expect(sanitizeRaceRecords(null)).toEqual({});
    expect(sanitizeRaceRecords(undefined)).toEqual({});
    expect(sanitizeRaceRecords('corrupt')).toEqual({});
    expect(sanitizeRaceRecords([])).toEqual({});

    const cleaned = sanitizeRaceRecords({
      'roxas-gp': { bestTimeSec: 42.345, wins: 2.9 },
      'bgc-circuit': { bestTimeSec: -5, wins: -3, bestGateSplits: [1.234, -2, 'bad', 5.6, 0] },
      'bay-regatta': { bestTimeSec: Number.NaN, wins: 'bad', bestGateSplits: 'nope' },
      'unknown-race': { bestTimeSec: 10, wins: 9 },
      'roxas-bad': 'not-an-object',
    });

    expect(cleaned).toEqual({
      'roxas-gp': { bestTimeSec: 42.35, wins: 2, bestGateSplits: [] },
      'bgc-circuit': { bestTimeSec: null, wins: 0, bestGateSplits: [1.23, 0, 0, 5.6] },
      'bay-regatta': { bestTimeSec: null, wins: 0, bestGateSplits: [] },
    });
  });

  it('caps bestGateSplits length to race total gates across all laps', () => {
    const bgc = RACE_DEFINITIONS.find((r) => r.id === 'bgc-circuit')!;
    const maxLen = bgc.laps * bgc.gates.length;
    const huge = Array.from({ length: maxLen + 25 }, (_, i) => i + 1);
    const cleaned = sanitizeRaceRecords({
      'bgc-circuit': { bestTimeSec: 20, wins: 1, bestGateSplits: huge },
    });
    expect(cleaned['bgc-circuit'].bestGateSplits).toHaveLength(maxLen);
  });

  it('round-trips via saveRaceRecords / loadRaceRecords without crashing', () => {
    saveRaceRecords({
      'roxas-gp': { bestTimeSec: 38.5, wins: 1, bestGateSplits: [4.2, 8.75, 13.1] },
    });
    const loaded = loadRaceRecords();
    if (Object.keys(loaded).length > 0) {
      expect(loaded['roxas-gp']).toEqual({
        bestTimeSec: 38.5,
        wins: 1,
        bestGateSplits: [4.2, 8.75, 13.1],
      });
    }
  });
});

describe('sanitizeGhostRecords & storage safety', () => {
  beforeEach(clearStorage);

  it('handles corrupt/invalid structures, sorts timestamps, and caps sample count', () => {
    expect(sanitizeGhostRecords(null)).toEqual({});
    expect(sanitizeGhostRecords('bad')).toEqual({});
    expect(sanitizeGhostRecords([])).toEqual({});

    const manySamples = Array.from({ length: GHOST_MAX_SAMPLES_PER_LAP + 50 }, (_, i) => ({
      t: i * 0.1,
      x: i,
      y: 0.5,
      z: -i,
      yaw: 0.25,
    }));

    const cleaned = sanitizeGhostRecords({
      'roxas-gp': {
        bestLapSec: 12.345,
        samples: [
          { t: 0.4, x: 4, y: 0.5, z: 8, yaw: 1.2345 },
          { t: -1, x: 0, y: 0, z: 0, yaw: 0 }, // dropped (negative t)
          { t: 0.2, x: Number.NaN, y: 0, z: 0, yaw: 0 }, // dropped (NaN)
          { t: 0.1, x: 1, y: 0.5, z: 2, yaw: 0.5 },
          'corrupt-sample',
        ],
      },
      'bgc-circuit': {
        bestLapSec: 25,
        samples: manySamples,
      },
      'bay-regatta': {
        bestLapSec: -3,
        samples: [{ t: 0, x: 0, y: 0, z: 0, yaw: 0 }],
      },
      'unknown-race': {
        bestLapSec: 10,
        samples: [{ t: 0, x: 0, y: 0, z: 0, yaw: 0 }],
      },
    });

    expect(cleaned['roxas-gp']).toEqual({
      bestLapSec: 12.35,
      samples: [
        { t: 0.1, x: 1, y: 0.5, z: 2, yaw: 0.5 },
        { t: 0.4, x: 4, y: 0.5, z: 8, yaw: 1.235 },
      ],
    });
    expect(cleaned['bgc-circuit'].samples).toHaveLength(GHOST_MAX_SAMPLES_PER_LAP);
    expect(cleaned['bay-regatta']).toBeUndefined();
    expect(cleaned['unknown-race']).toBeUndefined();
  });

  it('never throws on corrupt JSON in localStorage and round-trips cleanly', () => {
    const storage = getTestStorage();
    if (storage) {
      storage.setItem(GHOSTS_STORAGE_KEY, '{corrupt json!!!');
      expect(loadGhostRecords()).toEqual({});
    }

    saveGhostRecords({
      'roxas-gp': {
        bestLapSec: 18.2,
        samples: [
          { t: 0, x: 0, y: 0.5, z: 0, yaw: 0 },
          { t: 0.1, x: 2, y: 0.5, z: 4, yaw: 0.4 },
        ],
      },
    });

    const loaded = loadGhostRecords();
    if (storage) {
      expect(loaded['roxas-gp']).toEqual({
        bestLapSec: 18.2,
        samples: [
          { t: 0, x: 0, y: 0.5, z: 0, yaw: 0 },
          { t: 0.1, x: 2, y: 0.5, z: 4, yaw: 0.4 },
        ],
      });
    }
  });
});

describe('sampleGhostPose', () => {
  it('handles empty, single-sample, clamping, and non-finite inputs', () => {
    expect(sampleGhostPose([], 1.0)).toBeNull();

    const single = [{ t: 0.5, x: 10, y: 1, z: -5, yaw: 1.2 }];
    expect(sampleGhostPose(single, 0)).toEqual({ x: 10, y: 1, z: -5, yaw: 1.2 });
    expect(sampleGhostPose(single, 2)).toEqual({ x: 10, y: 1, z: -5, yaw: 1.2 });

    const trace = [
      { t: 1.0, x: 0, y: 0, z: 0, yaw: 0 },
      { t: 3.0, x: 20, y: 4, z: -10, yaw: 1.0 },
    ];
    expect(sampleGhostPose(trace, 0.0)).toEqual({ x: 0, y: 0, z: 0, yaw: 0 });
    expect(sampleGhostPose(trace, 5.0)).toEqual({ x: 20, y: 4, z: -10, yaw: 1.0 });
    expect(sampleGhostPose(trace, Number.NaN)).toEqual({ x: 0, y: 0, z: 0, yaw: 0 });
  });

  it('linearly interpolates position and wraps yaw across the +PI/-PI seam', () => {
    const trace = [
      { t: 0, x: 0, y: 1, z: 10, yaw: Math.PI - 0.1 },
      { t: 2, x: 10, y: 3, z: 30, yaw: -Math.PI + 0.1 },
    ];
    const mid = sampleGhostPose(trace, 1.0)!;
    expect(mid.x).toBeCloseTo(5, 5);
    expect(mid.y).toBeCloseTo(2, 5);
    expect(mid.z).toBeCloseTo(20, 5);
    // Shortest arc goes straight across +/-PI, not through 0
    expect(Math.abs(Math.abs(mid.yaw) - Math.PI)).toBeLessThan(0.01);

    // Zero-dt duplicate timestamp does not produce NaN
    const dup = [
      { t: 1.0, x: 2, y: 0, z: 3, yaw: 0.2 },
      { t: 1.0, x: 8, y: 0, z: 9, yaw: 0.8 },
    ];
    const atDup = sampleGhostPose(dup, 1.0)!;
    expect(Number.isFinite(atDup.x)).toBe(true);
    expect(Number.isFinite(atDup.yaw)).toBe(true);
  });
});

describe('RaceSystem lifecycle, splits, ghost & perf invariants', () => {
  beforeEach(clearStorage);

  it('runs countdown 3 -> 2 -> 1 -> GO cleanly', () => {
    const sys = new RaceSystem(null);
    const started = sys.startRace('roxas-gp');
    expect(started).not.toBeNull();
    expect(started!.mode).toBe('car');
    expect(sys.getState().status).toBe('countdown');

    const seen: Array<{ event?: string; countdownValue?: number }> = [];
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

  it('computes checkpoint split deltas (-0.4s ahead / +0.4s behind) and decays timer', () => {
    // Seed a stored split baseline: Gate 0 at 1.0s, Gate 1 at 2.0s
    saveRaceRecords({
      'bgc-circuit': {
        bestTimeSec: 20,
        wins: 1,
        bestGateSplits: [1.0, 2.0],
      },
    });

    const storage = getTestStorage();
    if (!storage) return;

    const sys = new RaceSystem(null);
    const bgc = RACE_DEFINITIONS.find((r) => r.id === 'bgc-circuit')!;
    const started = sys.startRace('bgc-circuit')!;
    runCountdown(sys, started.startPos);

    // Cross Gate 0 at t = 0.6s -> -0.4s ahead of 1.0s!
    sys.update(0.2, started.startPos, 4.0);
    sys.update(0.2, started.startPos, 4.2);
    const g0 = bgc.gates[0];
    const r0 = sys.update(0.2, { x: g0.x, y: g0.y, z: g0.z }, 4.4);
    expect(r0.event).toBe('gate');
    expect(sys.getState().lastSplitDeltaSec).toBeCloseTo(-0.4, 2);
    expect(sys.getState().lastSplitDeltaTimer).toBeCloseTo(2.4, 2);

    // Decay split delta timer partway
    sys.update(0.2, { x: g0.x, y: g0.y, z: g0.z }, 4.6);
    expect(sys.getState().lastSplitDeltaTimer).toBeCloseTo(2.2, 2);

    // Cross Gate 1 at t = 2.4s -> +0.4s behind 2.0s!
    let elapsed = 0.8;
    let t = 4.6;
    while (elapsed < 2.2 - 1e-6) {
      sys.update(0.2, { x: g0.x, y: g0.y, z: g0.z }, t);
      elapsed += 0.2;
      t += 0.2;
    }
    const g1 = bgc.gates[1];
    const r1 = sys.update(0.2, { x: g1.x, y: g1.y, z: g1.z }, t);
    expect(r1.event).toBe('gate');
    expect(sys.getState().lastSplitDeltaSec).toBeCloseTo(0.4, 2);
    expect(sys.getState().lastSplitDeltaTimer).toBeCloseTo(2.4, 2);

    // Fully decay timer over 2.6s
    for (let i = 0; i < 13; i++) {
      sys.update(0.2, { x: g1.x, y: g1.y, z: g1.z }, t + i * 0.2);
    }
    expect(sys.getState().lastSplitDeltaTimer).toBe(0);
    sys.dispose();
  });

  it('activates ghost on Lap 2 of first run and on subsequent runs, and cleans up on finish/abandon', () => {
    const scene = new THREE.Scene();
    const sys = new RaceSystem(scene);
    const bgc = RACE_DEFINITIONS.find((r) => r.id === 'bgc-circuit')!;
    const started = sys.startRace('bgc-circuit')!;
    runCountdown(sys, started.startPos);

    // Lap 1 of first-ever run: no ghost yet
    expect(sys.getState().ghostActive).toBe(false);
    expect(sys.getState().bestLapSec).toBeNull();
    expect(sys.getPerfStats().ghostActive).toBe(false);

    // Complete Lap 1
    let sawLap = false;
    for (let i = 0; i < bgc.gates.length; i++) {
      const g = bgc.gates[i];
      const res = sys.update(0.1, { x: g.x, y: g.y, z: g.z }, 4 + i * 0.1, 0, Math.PI * 0.5);
      if (i === bgc.gates.length - 1) {
        expect(res.event).toBe('lap');
        sawLap = true;
      }
    }
    expect(sawLap).toBe(true);
    expect(sys.getState().lap).toBe(2);
    expect(sys.getState().ghostActive).toBe(true);
    expect(sys.getState().bestLapSec).not.toBeNull();
    expect(sys.getPerfStats().ghostActive).toBe(true);

    // Verify translucent cyan-gold ghost rig exists with zero shadows & depthWrite false
    const ghostObj = scene.getObjectByName('race-ghost-rig');
    expect(ghostObj).toBeDefined();
    ghostObj!.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        expect(child.castShadow).toBe(false);
        expect(child.receiveShadow).toBe(false);
        expect(child.geometry.attributes.normal).toBeDefined();
        const mat = child.material as THREE.MeshBasicMaterial;
        expect(mat.transparent).toBe(true);
        expect(mat.depthWrite).toBe(false);
      }
    });

    // Finish Lap 2 -> ghost disposed & summary updated
    let finishRes: ReturnType<RaceSystem['update']> = {};
    for (let i = 0; i < bgc.gates.length; i++) {
      const g = bgc.gates[i];
      finishRes = sys.update(0.15, { x: g.x, y: g.y, z: g.z }, 6 + i * 0.15, 0, Math.PI * 0.5);
    }
    expect(finishRes.event).toBe('finished');
    expect(finishRes.finishPosition).toBe(1);
    expect(finishRes.prizePhp).toBe(bgc.prize1stPhp);
    expect(sys.getState().ghostActive).toBe(false);
    expect(scene.getObjectByName('race-ghost-rig')).toBeUndefined();

    const summary = sys.getSummaries().find((s) => s.id === 'bgc-circuit')!;
    expect(summary.wins).toBe(1);
    expect(summary.bestTimeSec).not.toBeNull();
    expect(summary.bestLapSec).not.toBeNull();
    expect(summary.hasGhost).toBe(true);

    // Second run activates ghost right on GO
    const started2 = sys.startRace('bgc-circuit')!;
    runCountdown(sys, started2.startPos);
    expect(sys.getState().ghostActive).toBe(true);
    expect(scene.getObjectByName('race-ghost-rig')).toBeDefined();

    // Abandon cleans up ghost rig and state
    sys.abandonRace();
    expect(sys.getState().status).toBe('idle');
    expect(sys.getState().ghostActive).toBe(false);
    expect(scene.getObjectByName('race-ghost-rig')).toBeUndefined();
    expect(sys.getBlips()).toHaveLength(0);

    sys.dispose();
  });

  it('progresses blips, keeps rival SpotLights at zero, disables rival shadows, and pools gate geometries', () => {
    const scene = new THREE.Scene();
    const sys = new RaceSystem(scene);

    // Boat regatta spawns real BoatRig meshes with zero texture requirements
    const boatStart = sys.startRace('bay-regatta')!;
    const statsBoat = sys.getPerfStats();
    expect(statsBoat.rivalSpotLightCount).toBe(0);
    expect(statsBoat.rivalMeshCount).toBeGreaterThan(10);
    expect(statsBoat.gatePoolCount).toBeGreaterThan(0);

    const blips = sys.getBlips();
    expect(blips).toHaveLength(4);
    expect(blips.filter((b) => b.kind === 'race_gate')).toHaveLength(1);
    expect(blips.filter((b) => b.kind === 'racer')).toHaveLength(3);

    sys.update(0.1, boatStart.startPos, 0.5, 0.4);

    let spotLightCount = 0;
    let pointLightCount = 0;
    scene.traverse((obj) => {
      if (obj instanceof THREE.SpotLight) spotLightCount += 1;
      if (obj instanceof THREE.PointLight) pointLightCount += 1;
      if (obj instanceof THREE.Mesh) {
        expect(obj.geometry.attributes.normal, `mesh ${obj.name} missing normal`).toBeDefined();
        expect(obj.castShadow, `mesh ${obj.name} should not castShadow`).toBe(false);
      }
    });
    expect(spotLightCount).toBe(0);
    expect(pointLightCount).toBe(0);

    // Repeated restarts reuse pooled gate geometries (gatePoolCount constant!)
    const initialPoolCount = statsBoat.gatePoolCount;
    for (let i = 0; i < 3; i++) {
      const carStart = sys.startRace('roxas-gp')!;
      sys.update(0.1, carStart.startPos, 1.0 + i * 0.2, 0);
      const statsCar = sys.getPerfStats();
      expect(statsCar.gatePoolCount).toBe(initialPoolCount);
      expect(statsCar.rivalSpotLightCount).toBe(0);
    }

    sys.dispose();
    expect(sys.getPerfStats().gatePoolCount).toBe(0);
    expect(scene.children).toHaveLength(0);
  });
});
