import { describe, expect, it } from 'vitest';
import { computeMastery, type MasteryInput } from '../gameplay/MasterySystem';

function makeUniformInput(value: number, total = 100): MasteryInput {
  return {
    missionsCompleted: value,
    missionsTotal: total,
    raceCircuitsWon: value,
    raceCircuitsTotal: total,
    trophiesUnlocked: value,
    trophiesTotal: total,
    relicsCollected: value,
    relicsTotal: total,
    speedTrapStars: value,
    speedTrapStarsTotal: total,
  };
}

describe('MasterySystem', () => {
  it('computes 0% mastery for a fresh save', () => {
    const snapshot = computeMastery({
      missionsCompleted: 0,
      missionsTotal: 8,
      raceCircuitsWon: 0,
      raceCircuitsTotal: 4,
      trophiesUnlocked: 0,
      trophiesTotal: 12,
      relicsCollected: 0,
      relicsTotal: 10,
      speedTrapStars: 0,
      speedTrapStarsTotal: 15,
    });

    expect(snapshot.percent).toBe(0);
    expect(snapshot.rank).toBe('Baguhan');
    expect(snapshot.nextRank).toBe('Baywalk Driver');
    expect(snapshot.nextRankAt).toBe(20);
    expect(snapshot.isComplete).toBe(false);
    expect(snapshot.pillars.every((p) => p.ratio === 0 && p.done === 0)).toBe(true);
  });

  it('computes 100% mastery when every pillar is complete', () => {
    const snapshot = computeMastery({
      missionsCompleted: 8,
      missionsTotal: 8,
      raceCircuitsWon: 4,
      raceCircuitsTotal: 4,
      trophiesUnlocked: 12,
      trophiesTotal: 12,
      relicsCollected: 10,
      relicsTotal: 10,
      speedTrapStars: 15,
      speedTrapStarsTotal: 15,
    });

    expect(snapshot.percent).toBe(100);
    expect(snapshot.rank).toBe('Vice Archipelago King');
    expect(snapshot.nextRank).toBeNull();
    expect(snapshot.nextRankAt).toBeNull();
    expect(snapshot.isComplete).toBe(true);
    expect(snapshot.pillars.every((p) => p.ratio === 1 && p.done === p.total)).toBe(true);
  });

  it('assigns the right rank across every ladder boundary', () => {
    const cases: Array<[number, string, string | null, number | null, boolean]> = [
      [0, 'Baguhan', 'Baywalk Driver', 20, false],
      [19, 'Baguhan', 'Baywalk Driver', 20, false],
      [20, 'Baywalk Driver', 'Makati Insider', 40, false],
      [39, 'Baywalk Driver', 'Makati Insider', 40, false],
      [40, 'Makati Insider', 'Intramuros Legend', 65, false],
      [64, 'Makati Insider', 'Intramuros Legend', 65, false],
      [65, 'Intramuros Legend', 'Manila Boss', 85, false],
      [84, 'Intramuros Legend', 'Manila Boss', 85, false],
      [85, 'Manila Boss', 'Vice Archipelago King', 100, false],
      [99, 'Manila Boss', 'Vice Archipelago King', 100, false],
      [100, 'Vice Archipelago King', null, null, true],
    ];

    for (const [pct, rank, nextRank, nextRankAt, isComplete] of cases) {
      const s = computeMastery(makeUniformInput(pct, 100));
      expect(s.percent).toBe(pct);
      expect(s.rank).toBe(rank);
      expect(s.nextRank).toBe(nextRank);
      expect(s.nextRankAt).toBe(nextRankAt);
      expect(s.isComplete).toBe(isComplete);
    }
  });

  it('calculates partial weighted mastery and rounds to an integer percent', () => {
    // 2/4 * 25 = 12.5
    // 1/2 * 20 = 10
    // 3/10 * 20 = 6
    // 1/4 * 20 = 5
    // 2/3 * 15 = 10
    // total = 43.5 -> rounded 44
    const snapshot = computeMastery({
      missionsCompleted: 2,
      missionsTotal: 4,
      raceCircuitsWon: 1,
      raceCircuitsTotal: 2,
      trophiesUnlocked: 3,
      trophiesTotal: 10,
      relicsCollected: 1,
      relicsTotal: 4,
      speedTrapStars: 2,
      speedTrapStarsTotal: 3,
    });

    expect(snapshot.percent).toBe(44);
    expect(snapshot.rank).toBe('Makati Insider');
    expect(snapshot.nextRank).toBe('Intramuros Legend');
    expect(snapshot.nextRankAt).toBe(65);
    expect(snapshot.pillars[0].ratio).toBeCloseTo(0.5);
    expect(snapshot.pillars[1].ratio).toBeCloseTo(0.5);
    expect(snapshot.pillars[2].ratio).toBeCloseTo(0.3);
    expect(snapshot.pillars[3].ratio).toBeCloseTo(0.25);
    expect(snapshot.pillars[4].ratio).toBeCloseTo(2 / 3);
  });

  it('clamps over-max completion values to each pillar total', () => {
    const snapshot = computeMastery({
      missionsCompleted: 99,
      missionsTotal: 8,
      raceCircuitsWon: 20,
      raceCircuitsTotal: 4,
      trophiesUnlocked: 50,
      trophiesTotal: 12,
      relicsCollected: 15,
      relicsTotal: 10,
      speedTrapStars: Number.POSITIVE_INFINITY,
      speedTrapStarsTotal: 15,
    });

    expect(snapshot.percent).toBe(100);
    expect(snapshot.isComplete).toBe(true);
    expect(snapshot.pillars.map((p) => [p.done, p.total, p.ratio])).toEqual([
      [8, 8, 1],
      [4, 4, 1],
      [12, 12, 1],
      [10, 10, 1],
      [15, 15, 1],
    ]);
  });

  it('safely handles zero totals without NaN or Infinity', () => {
    const allZero = computeMastery({
      missionsCompleted: 3,
      missionsTotal: 0,
      raceCircuitsWon: 0,
      raceCircuitsTotal: 0,
      trophiesUnlocked: 5,
      trophiesTotal: 0,
      relicsCollected: 1,
      relicsTotal: 0,
      speedTrapStars: 2,
      speedTrapStarsTotal: 0,
    });

    expect(allZero.percent).toBe(0);
    expect(Number.isFinite(allZero.percent)).toBe(true);
    expect(allZero.pillars.every((p) => p.total === 0 && p.done === 0 && p.ratio === 0)).toBe(true);

    const mixed = computeMastery({
      missionsCompleted: 4,
      missionsTotal: 4,
      raceCircuitsWon: 2,
      raceCircuitsTotal: 0,
      trophiesUnlocked: 0,
      trophiesTotal: 0,
      relicsCollected: 0,
      relicsTotal: 10,
      speedTrapStars: 0,
      speedTrapStarsTotal: 0,
    });

    expect(mixed.percent).toBe(25);
    expect(mixed.rank).toBe('Baywalk Driver');
  });

  it('defines five pillars whose weights sum to 100 with valid accents', () => {
    const snapshot = computeMastery(makeUniformInput(0, 10));

    expect(snapshot.pillars.map((p) => p.id)).toEqual([
      'missions',
      'races',
      'trophies',
      'relics',
      'speed_traps',
    ]);
    expect(snapshot.pillars.map((p) => p.weight)).toEqual([25, 20, 20, 20, 15]);
    const weightSum = snapshot.pillars.reduce((acc, p) => acc + p.weight, 0);
    expect(weightSum).toBe(100);
    expect(snapshot.pillars.every((p) => p.label.length > 0 && /^#[0-9a-f]{6}$/i.test(p.color))).toBe(true);
  });

  it('clamps negative and non-finite inputs safely to zero', () => {
    const snapshot = computeMastery({
      missionsCompleted: -5,
      missionsTotal: 10,
      raceCircuitsWon: Number.NaN,
      raceCircuitsTotal: 4,
      trophiesUnlocked: 3,
      trophiesTotal: -12,
      relicsCollected: Number.NEGATIVE_INFINITY,
      relicsTotal: 10,
      speedTrapStars: -2,
      speedTrapStarsTotal: Number.NaN,
    });

    expect(snapshot.percent).toBe(0);
    expect(snapshot.rank).toBe('Baguhan');
    expect(snapshot.isComplete).toBe(false);
    expect(snapshot.pillars.every((p) => p.done === 0 && p.ratio === 0 && p.total >= 0)).toBe(true);
  });
});
