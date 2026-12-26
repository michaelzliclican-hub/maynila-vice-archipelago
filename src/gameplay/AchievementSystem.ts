export const ACHIEVEMENTS_STORAGE_KEY = 'maynila_achievements_v1';

export const TOAST_DURATION_SEC = 4.0;

export interface AchievementSummary {
  id: string;
  title: string;
  description: string;
  rewardPhp: number;
  unlocked: boolean;
  icon: string;
}

export interface AchievementToast {
  id: string;
  title: string;
  rewardPhp: number;
  timerSec: number;
}

export interface AchievementMetrics {
  cashPhp: number;
  totalDistanceKm: number;
  missionsCompleted: number;
  bestComboScore: number;
  bestAirTimeSec: number;
  buoysCleared: number;
  maxWantedStars: number;
  propsBroken: number;
  raceWins: number;
  hasCustomGarage: boolean;
  hasTakenPhoto: boolean;
  hasBoardedBoat: boolean;
  hasDrivenNight: boolean;
}

export interface AchievementDefinition {
  id: string;
  title: string;
  description: string;
  rewardPhp: number;
  icon: string;
  check: (metrics: AchievementMetrics) => boolean;
}

export interface AchievementEvaluateResult {
  newlyUnlocked: AchievementSummary[];
  totalBonusPhp: number;
}

function isAtLeast(value: number, target: number): boolean {
  return Number.isFinite(value) && value >= target;
}

export const ACHIEVEMENT_DEFS: ReadonlyArray<AchievementDefinition> = [
  {
    id: 'first-drive',
    title: 'Roxas Cruiser',
    description: 'Drive 0.5 km across Manila streets.',
    rewardPhp: 1000,
    icon: '🚗',
    check: (m) => isAtLeast(m.totalDistanceKm, 0.5),
  },
  {
    id: 'drift-lolo',
    title: 'Drift Lolo',
    description: 'Land a stunt combo worth 500+ points.',
    rewardPhp: 2000,
    icon: '🔥',
    check: (m) => isAtLeast(m.bestComboScore, 500),
  },
  {
    id: 'skyway-flyer',
    title: 'Skyway Flyer',
    description: 'Catch 0.65 s of airtime off a jump.',
    rewardPhp: 2500,
    icon: '🛫',
    check: (m) => isAtLeast(m.bestAirTimeSec, 0.65),
  },
  {
    id: 'bangka-captain',
    title: 'Bangka Captain',
    description: 'Board a bangka on Manila Bay.',
    rewardPhp: 1500,
    icon: '⛵',
    check: (m) => Boolean(m.hasBoardedBoat),
  },
  {
    id: 'buoy-slalom',
    title: 'Bay Slalom Pro',
    description: 'Clear 2 slalom buoys in Manila Bay.',
    rewardPhp: 2000,
    icon: '🛟',
    check: (m) => isAtLeast(m.buoysCleared, 2),
  },
  {
    id: 'five-star',
    title: 'Most Wanted Manila',
    description: 'Reach a 5-star wanted level.',
    rewardPhp: 3000,
    icon: '⭐',
    check: (m) => isAtLeast(m.maxWantedStars, 5),
  },
  {
    id: 'poblacion-tycoon',
    title: 'Poblacion Tycoon',
    description: 'Hold ₱25,000 cash at once.',
    rewardPhp: 5000,
    icon: '💰',
    check: (m) => isAtLeast(m.cashPhp, 25000),
  },
  {
    id: 'mission-runner',
    title: 'Pasada Legend',
    description: 'Complete 3 handcrafted missions.',
    rewardPhp: 3500,
    icon: '🏅',
    check: (m) => isAtLeast(m.missionsCompleted, 3),
  },
  {
    id: 'garage-tuner',
    title: 'Banawe Tuner',
    description: 'Customize or tune a ride in the garage.',
    rewardPhp: 1500,
    icon: '🔧',
    check: (m) => Boolean(m.hasCustomGarage),
  },
  {
    id: 'paparazzi',
    title: 'Manila Postcard',
    description: 'Snap a shot in Photo Mode.',
    rewardPhp: 1000,
    icon: '📸',
    check: (m) => Boolean(m.hasTakenPhoto),
  },
  {
    id: 'gp-champ',
    title: 'Grand Prix Champion',
    description: 'Win a Manila circuit or regatta race.',
    rewardPhp: 4000,
    icon: '🏆',
    check: (m) => isAtLeast(m.raceWins, 1),
  },
  {
    id: 'night-owl',
    title: 'Neon Night Owl',
    description: 'Cruise the city during Neon Night.',
    rewardPhp: 1500,
    icon: '🌙',
    check: (m) => Boolean(m.hasDrivenNight),
  },
];

const VALID_ACHIEVEMENT_IDS = new Set<string>(ACHIEVEMENT_DEFS.map((def) => def.id));

function toSummary(def: AchievementDefinition, unlocked: boolean): AchievementSummary {
  return {
    id: def.id,
    title: def.title,
    description: def.description,
    rewardPhp: def.rewardPhp,
    unlocked,
    icon: def.icon,
  };
}

export function sanitizeUnlockedIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && VALID_ACHIEVEMENT_IDS.has(item) && !seen.has(item)) {
      seen.add(item);
      result.push(item);
    }
  }
  return result;
}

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

export function loadUnlockedAchievements(): string[] {
  const storage = getSafeStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(ACHIEVEMENTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return sanitizeUnlockedIds(parsed);
  } catch {
    return [];
  }
}

export function saveUnlockedAchievements(ids: string[]): void {
  const storage = getSafeStorage();
  if (!storage) return;
  try {
    const sanitized = sanitizeUnlockedIds(ids);
    storage.setItem(ACHIEVEMENTS_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore quota or restricted-context storage errors
  }
}

export class AchievementSystem {
  private unlockedIds: Set<string>;
  private toastQueue: AchievementToast[] = [];

  constructor(initialUnlockedIds?: string[]) {
    const initial =
      initialUnlockedIds !== undefined
        ? sanitizeUnlockedIds(initialUnlockedIds)
        : loadUnlockedAchievements();
    this.unlockedIds = new Set(initial);
  }

  evaluate(metrics: AchievementMetrics, dt?: number): AchievementEvaluateResult {
    if (dt !== undefined && Number.isFinite(dt) && dt > 0) {
      this.tick(dt);
    }

    const newlyUnlocked: AchievementSummary[] = [];
    let totalBonusPhp = 0;

    for (const def of ACHIEVEMENT_DEFS) {
      if (this.unlockedIds.has(def.id)) continue;
      if (!def.check(metrics)) continue;

      this.unlockedIds.add(def.id);
      newlyUnlocked.push(toSummary(def, true));
      totalBonusPhp += def.rewardPhp;
      this.toastQueue.push({
        id: def.id,
        title: def.title,
        rewardPhp: def.rewardPhp,
        timerSec: TOAST_DURATION_SEC,
      });
    }

    if (newlyUnlocked.length > 0) {
      saveUnlockedAchievements([...this.unlockedIds]);
    }

    return { newlyUnlocked, totalBonusPhp };
  }

  tick(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0 || this.toastQueue.length === 0) {
      return;
    }

    let remaining = dt;
    while (remaining > 0 && this.toastQueue.length > 0) {
      const active = this.toastQueue[0];
      if (active.timerSec > remaining) {
        active.timerSec -= remaining;
        remaining = 0;
      } else {
        remaining -= active.timerSec;
        this.toastQueue.shift();
      }
    }
  }

  getActiveToast(): AchievementToast | null {
    const active = this.toastQueue[0];
    return active ? { ...active } : null;
  }

  getSummaries(): AchievementSummary[] {
    return ACHIEVEMENT_DEFS.map((def) => toSummary(def, this.unlockedIds.has(def.id)));
  }

  getUnlockedCount(): number {
    return this.unlockedIds.size;
  }

  reset(): void {
    this.unlockedIds.clear();
    this.toastQueue = [];
    saveUnlockedAchievements([]);
  }
}
