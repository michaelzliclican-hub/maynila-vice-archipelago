export type MasteryPillarId =
  | 'missions'
  | 'races'
  | 'trophies'
  | 'relics'
  | 'speed_traps';

export interface MasteryInput {
  missionsCompleted: number;
  missionsTotal: number;
  raceCircuitsWon: number;
  raceCircuitsTotal: number;
  trophiesUnlocked: number;
  trophiesTotal: number;
  relicsCollected: number;
  relicsTotal: number;
  speedTrapStars: number;
  speedTrapStarsTotal: number;
}

export interface MasteryPillar {
  id: MasteryPillarId;
  label: string;
  done: number;
  total: number;
  weight: number; // sums to 100
  ratio: number;  // 0..1
  color: string;  // hex/tailwind-friendly accent
}

export interface MasterySnapshot {
  percent: number; // rounded 0..100 integer
  rank: string;
  nextRank: string | null;
  nextRankAt: number | null;
  isComplete: boolean;
  pillars: MasteryPillar[];
}

export const WEIGHT_MISSIONS = 25;
export const WEIGHT_RACES = 20;
export const WEIGHT_TROPHIES = 20;
export const WEIGHT_RELICS = 20;
export const WEIGHT_SPEED_TRAPS = 15;

const RANK_BAGUHAN = 'Baguhan';
const RANK_BAYWALK_DRIVER = 'Baywalk Driver';
const RANK_MAKATI_INSIDER = 'Makati Insider';
const RANK_INTRAMUROS_LEGEND = 'Intramuros Legend';
const RANK_MANILA_BOSS = 'Manila Boss';
const RANK_VICE_ARCHIPELAGO_KING = 'Vice Archipelago King';

function sanitizeTotal(rawTotal: number): number {
  return Number.isFinite(rawTotal) && rawTotal > 0 ? rawTotal : 0;
}

function clampDone(rawDone: number, total: number): number {
  if (total <= 0 || Number.isNaN(rawDone) || rawDone <= 0) {
    return 0;
  }
  if (rawDone >= total) {
    return total;
  }
  return rawDone;
}

function computeRatio(done: number, total: number): number {
  return total > 0 ? done / total : 0;
}

export function computeMastery(input: MasteryInput): MasterySnapshot {
  const missionsTotal = sanitizeTotal(input.missionsTotal);
  const missionsDone = clampDone(input.missionsCompleted, missionsTotal);
  const missionsRatio = computeRatio(missionsDone, missionsTotal);

  const racesTotal = sanitizeTotal(input.raceCircuitsTotal);
  const racesDone = clampDone(input.raceCircuitsWon, racesTotal);
  const racesRatio = computeRatio(racesDone, racesTotal);

  const trophiesTotal = sanitizeTotal(input.trophiesTotal);
  const trophiesDone = clampDone(input.trophiesUnlocked, trophiesTotal);
  const trophiesRatio = computeRatio(trophiesDone, trophiesTotal);

  const relicsTotal = sanitizeTotal(input.relicsTotal);
  const relicsDone = clampDone(input.relicsCollected, relicsTotal);
  const relicsRatio = computeRatio(relicsDone, relicsTotal);

  const speedTrapsTotal = sanitizeTotal(input.speedTrapStarsTotal);
  const speedTrapsDone = clampDone(input.speedTrapStars, speedTrapsTotal);
  const speedTrapsRatio = computeRatio(speedTrapsDone, speedTrapsTotal);

  const weighted =
    missionsRatio * WEIGHT_MISSIONS +
    racesRatio * WEIGHT_RACES +
    trophiesRatio * WEIGHT_TROPHIES +
    relicsRatio * WEIGHT_RELICS +
    speedTrapsRatio * WEIGHT_SPEED_TRAPS;

  const rounded = Math.round(weighted);
  const percent = rounded < 0 ? 0 : rounded > 100 ? 100 : rounded;

  let rank: string;
  let nextRank: string | null;
  let nextRankAt: number | null;
  let isComplete = false;

  if (percent >= 100) {
    rank = RANK_VICE_ARCHIPELAGO_KING;
    nextRank = null;
    nextRankAt = null;
    isComplete = true;
  } else if (percent >= 85) {
    rank = RANK_MANILA_BOSS;
    nextRank = RANK_VICE_ARCHIPELAGO_KING;
    nextRankAt = 100;
  } else if (percent >= 65) {
    rank = RANK_INTRAMUROS_LEGEND;
    nextRank = RANK_MANILA_BOSS;
    nextRankAt = 85;
  } else if (percent >= 40) {
    rank = RANK_MAKATI_INSIDER;
    nextRank = RANK_INTRAMUROS_LEGEND;
    nextRankAt = 65;
  } else if (percent >= 20) {
    rank = RANK_BAYWALK_DRIVER;
    nextRank = RANK_MAKATI_INSIDER;
    nextRankAt = 40;
  } else {
    rank = RANK_BAGUHAN;
    nextRank = RANK_BAYWALK_DRIVER;
    nextRankAt = 20;
  }

  return {
    percent,
    rank,
    nextRank,
    nextRankAt,
    isComplete,
    pillars: [
      {
        id: 'missions',
        label: 'Missions',
        done: missionsDone,
        total: missionsTotal,
        weight: WEIGHT_MISSIONS,
        ratio: missionsRatio,
        color: '#f97316',
      },
      {
        id: 'races',
        label: 'Race Circuits',
        done: racesDone,
        total: racesTotal,
        weight: WEIGHT_RACES,
        ratio: racesRatio,
        color: '#06b6d4',
      },
      {
        id: 'trophies',
        label: 'Trophies',
        done: trophiesDone,
        total: trophiesTotal,
        weight: WEIGHT_TROPHIES,
        ratio: trophiesRatio,
        color: '#facc15',
      },
      {
        id: 'relics',
        label: 'Relics',
        done: relicsDone,
        total: relicsTotal,
        weight: WEIGHT_RELICS,
        ratio: relicsRatio,
        color: '#10b981',
      },
      {
        id: 'speed_traps',
        label: 'Speed Traps',
        done: speedTrapsDone,
        total: speedTrapsTotal,
        weight: WEIGHT_SPEED_TRAPS,
        ratio: speedTrapsRatio,
        color: '#f43f5e',
      },
    ],
  };
}
