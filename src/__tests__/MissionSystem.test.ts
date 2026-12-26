import { describe, expect, it, beforeEach } from 'vitest';
import {
  MISSION_DEFINITIONS,
  MissionSystem,
  PROGRESS_STORAGE_KEY,
  getMissionById,
  sanitizeProgressState,
} from '@/gameplay/MissionSystem';
import { REPAIR_BAYS } from '@/gameplay/VehicleDamage';

describe('MissionDefinitions', () => {
  it('defines 6 unique handcrafted missions with positive rewards, timers, and checkpoints', () => {
    expect(MISSION_DEFINITIONS).toHaveLength(6);
    const ids = new Set(MISSION_DEFINITIONS.map((m) => m.id));
    expect(ids.size).toBe(6);

    const expectedIds = [
      'jeepney-pasada',
      'skyway-midnight',
      'hot-cargo',
      'toda-rush',
      'baywalk-sprint',
      'evade-precinct',
    ];
    for (const id of expectedIds) {
      expect(ids.has(id)).toBe(true);
    }

    for (const mission of MISSION_DEFINITIONS) {
      expect(mission.rewardPhp).toBeGreaterThan(0);
      expect(mission.timeLimitSec).toBeGreaterThan(0);
      expect(mission.checkpoints.length).toBeGreaterThanOrEqual(3);
      for (const cp of mission.checkpoints) {
        expect(cp.radius).toBeGreaterThan(0);
        expect(cp.label.length).toBeGreaterThan(0);
      }
    }

    expect(getMissionById('hot-cargo')?.checkpoints.some((c) => c.triggerWantedStars === 2)).toBe(
      true,
    );
    expect(getMissionById('evade-precinct')?.startWantedStars).toBe(3);
  });

  it('keeps every mission start beacon at least 18m clear of all repair bay rings', () => {
    for (const mission of MISSION_DEFINITIONS) {
      for (const bay of REPAIR_BAYS) {
        const dist = Math.hypot(mission.startPos.x - bay.x, mission.startPos.z - bay.z);
        expect(dist, `${mission.id} vs ${bay.id}`).toBeGreaterThanOrEqual(18);
      }
    }
  });
});

describe('sanitizeProgressState', () => {
  it('returns clean defaults for missing or corrupted inputs', () => {
    const empty = {
      cashPhp: 0,
      completedMissionIds: [],
      bestTimesSec: {},
      totalDistanceKm: 0,
      totalMissionsCompleted: 0,
    };

    expect(sanitizeProgressState(null)).toEqual(empty);
    expect(sanitizeProgressState(undefined)).toEqual(empty);
    expect(sanitizeProgressState('bad-string')).toEqual(empty);
    expect(sanitizeProgressState(42)).toEqual(empty);
    expect(sanitizeProgressState([])).toEqual(empty);
  });

  it('sanitizes negative numbers, unknown IDs, duplicates, and invalid times', () => {
    const cleaned = sanitizeProgressState({
      cashPhp: -500,
      completedMissionIds: ['toda-rush', 'bogus-id', 'toda-rush', 123, 'baywalk-sprint'],
      bestTimesSec: {
        'toda-rush': 41.256,
        'baywalk-sprint': -3,
        'hot-cargo': Number.NaN,
        'unknown-mission': 12.5,
      },
      totalDistanceKm: -10,
      totalMissionsCompleted: 1,
    });

    expect(cleaned.cashPhp).toBe(0);
    expect(cleaned.completedMissionIds).toEqual(['toda-rush', 'baywalk-sprint']);
    expect(cleaned.bestTimesSec).toEqual({ 'toda-rush': 41.26 });
    expect(cleaned.totalDistanceKm).toBe(0);
    expect(cleaned.totalMissionsCompleted).toBe(2);
  });
});

describe('MissionSystem (headless scene = null)', () => {
  beforeEach(() => {
    // Ensure clean storage in case a browser-like localStorage is present
    try {
      const desc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
      if (desc && typeof desc.get !== 'function') {
        globalThis.localStorage?.removeItem?.(PROGRESS_STORAGE_KEY);
      }
    } catch {
      // ignore restricted storage
    }
  });

  it('progresses through all checkpoints to completion and tracks reward and best time', () => {
    const sys = new MissionSystem(null);
    sys.resetProgress();

    const mission = sys.startMission('hot-cargo');
    expect(mission).not.toBeNull();
    expect(sys.getState().status).toBe('active');
    expect(sys.getState().checkpointIndex).toBe(0);
    expect(sys.getState().checkpointTotal).toBe(mission!.checkpoints.length);

    let sawWantedTrigger = false;
    let completionEvent: ReturnType<MissionSystem['update']> = {};

    for (let i = 0; i < mission!.checkpoints.length; i++) {
      const cp = mission!.checkpoints[i];
      const activePos = sys.getActiveCheckpointPosition();
      expect(activePos).toEqual({ x: cp.x, y: cp.y, z: cp.z });

      const res = sys.update(2.5, { x: cp.x, y: cp.y + 1.0, z: cp.z }, i * 2.5);
      if (res.triggerWantedStars === 2) {
        sawWantedTrigger = true;
      }
      if (i < mission!.checkpoints.length - 1) {
        expect(res.event).toBe('checkpoint');
        expect(sys.getState().checkpointIndex).toBe(i + 1);
      } else {
        completionEvent = res;
      }
    }

    expect(sawWantedTrigger).toBe(true);
    expect(completionEvent.event).toBe('completed');
    expect(completionEvent.rewardPhp).toBe(18500);
    expect(sys.getState().status).toBe('completed');
    expect(sys.getState().lastRewardPhp).toBe(18500);
    expect(sys.getState().resultBannerTimer).toBeGreaterThan(0);

    const progress = sys.getProgress();
    expect(progress.cashPhp).toBe(18500);
    expect(progress.completedMissionIds).toContain('hot-cargo');
    expect(progress.totalMissionsCompleted).toBe(1);
    const firstBest = progress.bestTimesSec['hot-cargo'];
    expect(firstBest).toBeCloseTo(mission!.checkpoints.length * 2.5, 2);

    // Completing faster updates bestTime and adds cash again
    sys.startMission('hot-cargo');
    for (const cp of mission!.checkpoints) {
      sys.update(1.2, { x: cp.x, y: cp.y, z: cp.z }, 20);
    }
    const updatedProgress = sys.getProgress();
    expect(updatedProgress.cashPhp).toBe(37000);
    expect(updatedProgress.totalMissionsCompleted).toBe(2);
    expect(updatedProgress.bestTimesSec['hot-cargo']).toBeLessThan(firstBest);

    const summary = sys.getSummaries().find((s) => s.id === 'hot-cargo');
    expect(summary?.completed).toBe(true);
    expect(summary?.bestTimeSec).toBe(updatedProgress.bestTimesSec['hot-cargo']);

    sys.dispose();
  });

  it('respects vertical elevation so ground driving does not trigger elevated Skyway checkpoints', () => {
    const sys = new MissionSystem(null);
    sys.resetProgress();
    const mission = sys.startMission('skyway-midnight')!;

    // Clear approach & ramp checkpoints
    sys.update(1, { x: mission.checkpoints[0].x, y: mission.checkpoints[0].y, z: mission.checkpoints[0].z }, 1);
    sys.update(1, { x: mission.checkpoints[1].x, y: mission.checkpoints[1].y, z: mission.checkpoints[1].z }, 2);
    expect(sys.getState().checkpointIndex).toBe(2);

    // Underneath the elevated deck (y=1.2 vs cp.y=9.25) should NOT trigger
    const underRes = sys.update(1, { x: 170, y: 1.2, z: 60 }, 3);
    expect(underRes.event).toBeUndefined();
    expect(sys.getState().checkpointIndex).toBe(2);

    // On the elevated deck should trigger
    const deckRes = sys.update(1, { x: 170, y: 10.4, z: 60 }, 4);
    expect(deckRes.event).toBe('checkpoint');
    expect(sys.getState().checkpointIndex).toBe(3);

    sys.dispose();
  });

  it('fails when the mission timer expires and returns idle after banner', () => {
    const sys = new MissionSystem(null);
    sys.resetProgress();
    const mission = sys.startMission('toda-rush')!;

    const failRes = sys.update(mission.timeLimitSec + 1, { x: 999, y: 0, z: 999 }, 10);
    expect(failRes.event).toBe('failed');
    expect(failRes.missionTitle).toBe(mission.title);
    expect(sys.getState().status).toBe('failed');
    expect(sys.getProgress().cashPhp).toBe(0);
    expect(sys.getActiveCheckpointPosition()).toBeNull();

    // Advance past banner timer to return cleanly to idle
    sys.update(10, { x: 0, y: 0, z: 0 }, 20);
    expect(sys.getState().status).toBe('idle');

    sys.dispose();
  });

  it('handles abandonMission, unknown mission IDs, distance tracking, and blips', () => {
    const sys = new MissionSystem(null);
    sys.resetProgress();

    expect(sys.startMission('non-existent')).toBeNull();
    expect(sys.getState().status).toBe('idle');

    // All 6 uncompleted missions show as mission_start blips when idle
    const idleBlips = sys.getBlips();
    expect(idleBlips).toHaveLength(6);
    expect(idleBlips.every((b) => b.kind === 'mission_start')).toBe(true);

    // Driving near a mission start without calling startMission does NOT auto-start
    const firstStart = MISSION_DEFINITIONS[0].startPos;
    const idleUpdate = sys.update(0.5, firstStart, 1);
    expect(idleUpdate.event).toBeUndefined();
    expect(sys.getState().status).toBe('idle');

    // Abandon returns null when idle
    expect(sys.abandonMission()).toBeNull();

    // Start mission -> single checkpoint blip
    const mission = sys.startMission('baywalk-sprint')!;
    const activeBlips = sys.getBlips();
    expect(activeBlips).toHaveLength(1);
    expect(activeBlips[0].kind).toBe('checkpoint');
    expect(activeBlips[0].x).toBe(mission.checkpoints[0].x);
    expect(activeBlips[0].z).toBe(mission.checkpoints[0].z);

    // Abandon returns the abandoned mission, resets cleanly, and restores start blips
    const abandoned = sys.abandonMission();
    expect(abandoned?.id).toBe('baywalk-sprint');
    expect(sys.getState().status).toBe('idle');
    expect(sys.getState().activeMissionId).toBeNull();
    expect(sys.getBlips()).toHaveLength(6);

    // Abandoning pursuit mission returns its definition with startWantedStars: 3
    sys.startMission('evade-precinct');
    const abandonedPursuit = sys.abandonMission();
    expect(abandonedPursuit?.id).toBe('evade-precinct');
    expect(abandonedPursuit?.startWantedStars).toBe(3);
    expect(sys.getState().status).toBe('idle');

    // Distance tracking ignores invalid/negative values
    sys.addDistanceMeters(1500);
    sys.addDistanceMeters(-200);
    sys.addDistanceMeters(Number.NaN);
    expect(sys.getProgress().totalDistanceKm).toBeCloseTo(1.5, 5);

    sys.dispose();
  });
});
