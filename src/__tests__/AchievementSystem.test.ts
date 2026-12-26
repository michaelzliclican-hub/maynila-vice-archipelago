import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ACHIEVEMENTS_STORAGE_KEY,
  ACHIEVEMENT_DEFS,
  AchievementSystem,
  TOAST_DURATION_SEC,
  loadUnlockedAchievements,
  sanitizeUnlockedIds,
  saveUnlockedAchievements,
  type AchievementMetrics,
} from '@/gameplay/AchievementSystem';

function makeBaseMetrics(overrides?: Partial<AchievementMetrics>): AchievementMetrics {
  return {
    cashPhp: 0,
    totalDistanceKm: 0,
    missionsCompleted: 0,
    bestComboScore: 0,
    bestAirTimeSec: 0,
    buoysCleared: 0,
    maxWantedStars: 0,
    propsBroken: 0,
    raceWins: 0,
    hasCustomGarage: false,
    hasTakenPhoto: false,
    hasBoardedBoat: false,
    hasDrivenNight: false,
    ...overrides,
  };
}

function installMockLocalStorage(initial?: Record<string, string>) {
  const store = new Map<string, string>(Object.entries(initial ?? {}));
  const mockStorage = {
    getItem: vi.fn((key: string) => store.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      store.set(key, value);
    }),
    removeItem: vi.fn((key: string) => {
      store.delete(key);
    }),
    clear: vi.fn(() => {
      store.clear();
    }),
  };
  vi.stubGlobal('window', {});
  vi.stubGlobal('localStorage', mockStorage);
  return { store, mockStorage };
}

describe('AchievementSystem definitions, unlocks, toast queue & persistence', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('defines all 12 unique Philippine-themed achievements totaling ₱28,500', () => {
    expect(ACHIEVEMENTS_STORAGE_KEY).toBe('maynila_achievements_v1');
    expect(ACHIEVEMENT_DEFS).toHaveLength(12);

    const expectedIds = [
      'first-drive',
      'drift-lolo',
      'skyway-flyer',
      'bangka-captain',
      'buoy-slalom',
      'five-star',
      'poblacion-tycoon',
      'mission-runner',
      'garage-tuner',
      'paparazzi',
      'gp-champ',
      'night-owl',
    ];
    expect(ACHIEVEMENT_DEFS.map((d) => d.id)).toEqual(expectedIds);
    expect(new Set(ACHIEVEMENT_DEFS.map((d) => d.id)).size).toBe(12);

    const totalReward = ACHIEVEMENT_DEFS.reduce((sum, def) => sum + def.rewardPhp, 0);
    expect(totalReward).toBe(28500);

    for (const def of ACHIEVEMENT_DEFS) {
      expect(def.title.length).toBeGreaterThan(0);
      expect(def.description.length).toBeGreaterThan(0);
      expect(def.icon.length).toBeGreaterThan(0);
      expect(def.rewardPhp).toBeGreaterThan(0);
    }
  });

  it('unlocks each of the 12 achievements at its exact threshold and ignores sub-thresholds', () => {
    const cases: Array<{
      id: string;
      rewardPhp: number;
      below: Partial<AchievementMetrics>;
      at: Partial<AchievementMetrics>;
    }> = [
      { id: 'first-drive', rewardPhp: 1000, below: { totalDistanceKm: 0.49 }, at: { totalDistanceKm: 0.5 } },
      { id: 'drift-lolo', rewardPhp: 2000, below: { bestComboScore: 499 }, at: { bestComboScore: 500 } },
      { id: 'skyway-flyer', rewardPhp: 2500, below: { bestAirTimeSec: 0.64 }, at: { bestAirTimeSec: 0.65 } },
      { id: 'bangka-captain', rewardPhp: 1500, below: { hasBoardedBoat: false }, at: { hasBoardedBoat: true } },
      { id: 'buoy-slalom', rewardPhp: 2000, below: { buoysCleared: 1 }, at: { buoysCleared: 2 } },
      { id: 'five-star', rewardPhp: 3000, below: { maxWantedStars: 4 }, at: { maxWantedStars: 5 } },
      { id: 'poblacion-tycoon', rewardPhp: 5000, below: { cashPhp: 24999 }, at: { cashPhp: 25000 } },
      { id: 'mission-runner', rewardPhp: 3500, below: { missionsCompleted: 2 }, at: { missionsCompleted: 3 } },
      { id: 'garage-tuner', rewardPhp: 1500, below: { hasCustomGarage: false }, at: { hasCustomGarage: true } },
      { id: 'paparazzi', rewardPhp: 1000, below: { hasTakenPhoto: false }, at: { hasTakenPhoto: true } },
      { id: 'gp-champ', rewardPhp: 4000, below: { raceWins: 0 }, at: { raceWins: 1 } },
      { id: 'night-owl', rewardPhp: 1500, below: { hasDrivenNight: false }, at: { hasDrivenNight: true } },
    ];

    for (const testCase of cases) {
      const system = new AchievementSystem([]);
      const belowRes = system.evaluate(makeBaseMetrics(testCase.below));
      expect(belowRes.newlyUnlocked).toEqual([]);
      expect(belowRes.totalBonusPhp).toBe(0);
      expect(system.getUnlockedCount()).toBe(0);

      const atRes = system.evaluate(makeBaseMetrics(testCase.at));
      expect(atRes.newlyUnlocked.map((a) => a.id)).toEqual([testCase.id]);
      expect(atRes.newlyUnlocked[0].unlocked).toBe(true);
      expect(atRes.totalBonusPhp).toBe(testCase.rewardPhp);
      expect(system.getUnlockedCount()).toBe(1);
    }
  });

  it('prevents duplicate unlocks and bonus payouts on repeated evaluate() calls', () => {
    const { store, mockStorage } = installMockLocalStorage();
    const system = new AchievementSystem();

    const richMetrics = makeBaseMetrics({
      totalDistanceKm: 1.2,
      bestComboScore: 900,
      cashPhp: 30000,
      hasDrivenNight: true,
    });

    const first = system.evaluate(richMetrics);
    expect(first.newlyUnlocked.map((a) => a.id)).toEqual([
      'first-drive',
      'drift-lolo',
      'poblacion-tycoon',
      'night-owl',
    ]);
    expect(first.totalBonusPhp).toBe(1000 + 2000 + 5000 + 1500);
    expect(system.getUnlockedCount()).toBe(4);
    expect(mockStorage.setItem).toHaveBeenCalledTimes(1);

    const second = system.evaluate(richMetrics);
    expect(second.newlyUnlocked).toEqual([]);
    expect(second.totalBonusPhp).toBe(0);
    expect(system.getUnlockedCount()).toBe(4);
    expect(mockStorage.setItem).toHaveBeenCalledTimes(1);

    const persisted = JSON.parse(store.get(ACHIEVEMENTS_STORAGE_KEY)!) as string[];
    expect(persisted).toEqual(['first-drive', 'drift-lolo', 'poblacion-tycoon', 'night-owl']);

    const reloaded = new AchievementSystem();
    expect(reloaded.getUnlockedCount()).toBe(4);
    expect(reloaded.evaluate(richMetrics).totalBonusPhp).toBe(0);
  });

  it('ignores non-finite numeric values when checking thresholds', () => {
    const system = new AchievementSystem([]);
    const res = system.evaluate(
      makeBaseMetrics({
        totalDistanceKm: Number.NaN,
        bestComboScore: Number.POSITIVE_INFINITY,
        cashPhp: Number.POSITIVE_INFINITY,
        raceWins: Number.NaN,
      })
    );
    expect(res.newlyUnlocked).toEqual([]);
    expect(res.totalBonusPhp).toBe(0);
  });

  it('advances toast queue cleanly across multiple simultaneous unlocks and expires them', () => {
    const system = new AchievementSystem([]);
    expect(system.getActiveToast()).toBeNull();

    system.evaluate(
      makeBaseMetrics({
        hasBoardedBoat: true,
        hasTakenPhoto: true,
        hasDrivenNight: true,
      })
    );

    const first = system.getActiveToast();
    expect(first).toEqual({
      id: 'bangka-captain',
      title: 'Bangka Captain',
      rewardPhp: 1500,
      timerSec: TOAST_DURATION_SEC,
    });

    // Mutating returned snapshot must not affect internal queue
    first!.timerSec = 0;
    expect(system.getActiveToast()?.timerSec).toBe(TOAST_DURATION_SEC);

    // Partial tick leaves first toast active
    system.tick(1.5);
    expect(system.getActiveToast()?.id).toBe('bangka-captain');
    expect(system.getActiveToast()?.timerSec).toBeCloseTo(TOAST_DURATION_SEC - 1.5, 5);

    // Invalid dt values are safely ignored
    system.tick(0);
    system.tick(-2);
    system.tick(Number.NaN);
    expect(system.getActiveToast()?.timerSec).toBeCloseTo(TOAST_DURATION_SEC - 1.5, 5);

    // Advance past first toast (carry-over moves into second toast)
    system.tick(3.0);
    expect(system.getActiveToast()?.id).toBe('paparazzi');
    expect(system.getActiveToast()?.timerSec).toBeCloseTo(TOAST_DURATION_SEC - 0.5, 5);

    // Evaluate with dt advances active toast while keeping any newly unlocked toast at full duration
    system.evaluate(makeBaseMetrics({ hasCustomGarage: true }), 1.0);
    expect(system.getActiveToast()?.id).toBe('paparazzi');
    expect(system.getActiveToast()?.timerSec).toBeCloseTo(TOAST_DURATION_SEC - 1.5, 5);

    // Advance through remaining paparazzi + night-owl toasts into newly unlocked garage-tuner
    system.tick(TOAST_DURATION_SEC - 1.5 + TOAST_DURATION_SEC);
    expect(system.getActiveToast()?.id).toBe('garage-tuner');
    expect(system.getActiveToast()?.timerSec).toBeCloseTo(TOAST_DURATION_SEC, 5);

    // Advance past last toast
    system.tick(TOAST_DURATION_SEC + 1);
    expect(system.getActiveToast()).toBeNull();
  });

  it('sanitizes corrupted persistence payloads and handles missing/throwing storage', () => {
    expect(sanitizeUnlockedIds(null)).toEqual([]);
    expect(sanitizeUnlockedIds(undefined)).toEqual([]);
    expect(sanitizeUnlockedIds('first-drive')).toEqual([]);
    expect(sanitizeUnlockedIds({ id: 'first-drive' })).toEqual([]);
    expect(
      sanitizeUnlockedIds([
        'first-drive',
        'unknown-id',
        123,
        null,
        'first-drive',
        'gp-champ',
        'gp-champ',
        { bad: true },
      ])
    ).toEqual(['first-drive', 'gp-champ']);

    // Missing storage in Node headless mode
    expect(loadUnlockedAchievements()).toEqual([]);
    expect(() => saveUnlockedAchievements(['first-drive'])).not.toThrow();

    // Corrupt JSON
    installMockLocalStorage({ [ACHIEVEMENTS_STORAGE_KEY]: '{broken-json' });
    expect(loadUnlockedAchievements()).toEqual([]);

    // Mixed valid/invalid stored array
    installMockLocalStorage({
      [ACHIEVEMENTS_STORAGE_KEY]: JSON.stringify(['fake', 'five-star', 'five-star', 'night-owl']),
    });
    expect(loadUnlockedAchievements()).toEqual(['five-star', 'night-owl']);

    // Throwing storage
    vi.stubGlobal('window', {});
    vi.stubGlobal('localStorage', {
      getItem: vi.fn(() => {
        throw new Error('SecurityError');
      }),
      setItem: vi.fn(() => {
        throw new Error('QuotaExceededError');
      }),
    });
    expect(loadUnlockedAchievements()).toEqual([]);
    expect(() => saveUnlockedAchievements(['first-drive'])).not.toThrow();
  });

  it('resets unlocked state, toast queue, and persisted storage cleanly', () => {
    const { store } = installMockLocalStorage();
    const system = new AchievementSystem();

    system.evaluate(
      makeBaseMetrics({
        hasBoardedBoat: true,
        hasTakenPhoto: true,
      })
    );
    expect(system.getUnlockedCount()).toBe(2);
    expect(system.getActiveToast()).not.toBeNull();
    expect(system.getSummaries().filter((s) => s.unlocked)).toHaveLength(2);

    system.reset();
    expect(system.getUnlockedCount()).toBe(0);
    expect(system.getActiveToast()).toBeNull();
    expect(system.getSummaries().every((s) => !s.unlocked)).toBe(true);
    expect(JSON.parse(store.get(ACHIEVEMENTS_STORAGE_KEY)!)).toEqual([]);

    // Can re-unlock after reset
    const replay = system.evaluate(makeBaseMetrics({ hasBoardedBoat: true }));
    expect(replay.newlyUnlocked.map((a) => a.id)).toEqual(['bangka-captain']);
    expect(replay.totalBonusPhp).toBe(1500);
  });
});
