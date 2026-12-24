import type { VehicleType } from '@/engine/types';

export type VehiclePaintId =
  | 'stock'
  | 'pearl_cream'
  | 'coral_sunset'
  | 'coastal_teal'
  | 'makati_silver'
  | 'emerald_bay'
  | 'saffron_gold'
  | 'crimson_gt'
  | 'midnight_black';

export type VehicleFinish = 'gloss' | 'metallic' | 'matte';

export type UnderglowColor = 'off' | 'cyan' | 'coral' | 'gold' | 'emerald';

export type TuningStat = 'engineLevel' | 'gripLevel' | 'boostLevel';

export type TuningLevel = 1 | 2 | 3;

export interface VehicleTuning {
  engineLevel: TuningLevel;
  gripLevel: TuningLevel;
  boostLevel: TuningLevel;
}

export interface VehicleCustomLook {
  paintId: VehiclePaintId;
  finish: VehicleFinish;
  underglow: UnderglowColor;
}

export interface VehicleGarageEntry {
  look: VehicleCustomLook;
  tuning: VehicleTuning;
}

export interface GarageState {
  byType: Record<'jeepney' | 'tricycle' | 'sportscar' | 'police', VehicleGarageEntry>;
}

export interface TuningMultipliers {
  engineMult: number;
  gripMult: number;
  boostMult: number;
  maxSpeedMult: number;
}

export interface PaintOption {
  id: VehiclePaintId;
  label: string;
  hex: string | null;
  costPhp: number;
}

export interface FinishOption {
  id: VehicleFinish;
  label: string;
  metalness: number;
  roughness: number;
  clearcoat: number;
  costPhp: number;
}

export interface UnderglowOption {
  id: UnderglowColor;
  label: string;
  hex: string | null;
  costPhp: number;
}

export interface UpgradeTuningResult {
  nextState: GarageState;
  newLevel: TuningLevel;
  costPhp: number;
  upgraded: boolean;
}

export const GARAGE_STORAGE_KEY = 'maynila_garage_v1';

export const VEHICLE_TYPES: ReadonlyArray<VehicleType> = [
  'jeepney',
  'tricycle',
  'sportscar',
  'police',
];

export const PAINT_OPTIONS: ReadonlyArray<PaintOption> = [
  { id: 'stock', label: 'Stock', hex: null, costPhp: 0 },
  { id: 'pearl_cream', label: 'Pearl Cream', hex: '#f1ebe1', costPhp: 900 },
  { id: 'coral_sunset', label: 'Coral Sunset', hex: '#ff6e5a', costPhp: 1200 },
  { id: 'coastal_teal', label: 'Coastal Teal', hex: '#1b99a8', costPhp: 1200 },
  { id: 'makati_silver', label: 'Makati Silver', hex: '#bcc4cc', costPhp: 800 },
  { id: 'emerald_bay', label: 'Emerald Bay', hex: '#1f8a65', costPhp: 1400 },
  { id: 'saffron_gold', label: 'Saffron Gold', hex: '#f0b429', costPhp: 1600 },
  { id: 'crimson_gt', label: 'Crimson GT', hex: '#c92a37', costPhp: 1800 },
  { id: 'midnight_black', label: 'Midnight Black', hex: '#141820', costPhp: 2500 },
];

export const FINISH_OPTIONS: ReadonlyArray<FinishOption> = [
  { id: 'gloss', label: 'Gloss', metalness: 0.25, roughness: 0.22, clearcoat: 0.9, costPhp: 0 },
  { id: 'metallic', label: 'Metallic', metalness: 0.85, roughness: 0.26, clearcoat: 0.85, costPhp: 1200 },
  { id: 'matte', label: 'Matte', metalness: 0.08, roughness: 0.72, clearcoat: 0.05, costPhp: 1000 },
];

export const UNDERGLOW_OPTIONS: ReadonlyArray<UnderglowOption> = [
  { id: 'off', label: 'Off', hex: null, costPhp: 0 },
  { id: 'cyan', label: 'Cyan', hex: '#22e5ff', costPhp: 1200 },
  { id: 'coral', label: 'Coral', hex: '#ff6f61', costPhp: 1200 },
  { id: 'gold', label: 'Gold', hex: '#ffd166', costPhp: 1400 },
  { id: 'emerald', label: 'Emerald', hex: '#2ee59d', costPhp: 1400 },
];

export const TUNING_UPGRADE_COSTS: Record<2 | 3, number> = {
  2: 2500,
  3: 6000,
};

const PAINT_OPTION_MAP = new Map<VehiclePaintId, PaintOption>(
  PAINT_OPTIONS.map((option) => [option.id, option])
);
const FINISH_OPTION_MAP = new Map<VehicleFinish, FinishOption>(
  FINISH_OPTIONS.map((option) => [option.id, option])
);
const UNDERGLOW_OPTION_MAP = new Map<UnderglowColor, UnderglowOption>(
  UNDERGLOW_OPTIONS.map((option) => [option.id, option])
);

const ENGINE_MULT_BY_LEVEL: Record<TuningLevel, number> = { 1: 1.0, 2: 1.2, 3: 1.42 };
const MAX_SPEED_MULT_BY_LEVEL: Record<TuningLevel, number> = { 1: 1.0, 2: 1.14, 3: 1.28 };
const GRIP_MULT_BY_LEVEL: Record<TuningLevel, number> = { 1: 1.0, 2: 1.18, 3: 1.36 };
const BOOST_MULT_BY_LEVEL: Record<TuningLevel, number> = { 1: 1.0, 2: 1.22, 3: 1.45 };

export function createDefaultVehicleEntry(): VehicleGarageEntry {
  return {
    look: {
      paintId: 'stock',
      finish: 'gloss',
      underglow: 'off',
    },
    tuning: {
      engineLevel: 1,
      gripLevel: 1,
      boostLevel: 1,
    },
  };
}

export function createDefaultGarageState(): GarageState {
  return {
    byType: {
      jeepney: createDefaultVehicleEntry(),
      tricycle: createDefaultVehicleEntry(),
      sportscar: createDefaultVehicleEntry(),
      police: createDefaultVehicleEntry(),
    },
  };
}

function cloneVehicleEntry(entry: VehicleGarageEntry): VehicleGarageEntry {
  return {
    look: {
      paintId: entry.look.paintId,
      finish: entry.look.finish,
      underglow: entry.look.underglow,
    },
    tuning: {
      engineLevel: entry.tuning.engineLevel,
      gripLevel: entry.tuning.gripLevel,
      boostLevel: entry.tuning.boostLevel,
    },
  };
}

function cloneGarageState(state: GarageState): GarageState {
  return {
    byType: {
      jeepney: cloneVehicleEntry(state.byType.jeepney),
      tricycle: cloneVehicleEntry(state.byType.tricycle),
      sportscar: cloneVehicleEntry(state.byType.sportscar),
      police: cloneVehicleEntry(state.byType.police),
    },
  };
}

function isPaintId(value: unknown): value is VehiclePaintId {
  return typeof value === 'string' && PAINT_OPTION_MAP.has(value as VehiclePaintId);
}

function isFinish(value: unknown): value is VehicleFinish {
  return typeof value === 'string' && FINISH_OPTION_MAP.has(value as VehicleFinish);
}

function isUnderglowColor(value: unknown): value is UnderglowColor {
  return typeof value === 'string' && UNDERGLOW_OPTION_MAP.has(value as UnderglowColor);
}

function sanitizeTuningLevel(value: unknown): TuningLevel {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 1;
  }
  const rounded = Math.round(value);
  if (rounded <= 1) return 1;
  if (rounded >= 3) return 3;
  return 2;
}

function sanitizeVehicleEntry(raw: unknown): VehicleGarageEntry {
  const defaults = createDefaultVehicleEntry();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return defaults;
  }

  const obj = raw as Record<string, unknown>;
  const rawLook =
    obj.look && typeof obj.look === 'object' && !Array.isArray(obj.look)
      ? (obj.look as Record<string, unknown>)
      : null;
  const rawTuning =
    obj.tuning && typeof obj.tuning === 'object' && !Array.isArray(obj.tuning)
      ? (obj.tuning as Record<string, unknown>)
      : null;

  return {
    look: {
      paintId: rawLook && isPaintId(rawLook.paintId) ? rawLook.paintId : defaults.look.paintId,
      finish: rawLook && isFinish(rawLook.finish) ? rawLook.finish : defaults.look.finish,
      underglow:
        rawLook && isUnderglowColor(rawLook.underglow)
          ? rawLook.underglow
          : defaults.look.underglow,
    },
    tuning: {
      engineLevel: rawTuning ? sanitizeTuningLevel(rawTuning.engineLevel) : defaults.tuning.engineLevel,
      gripLevel: rawTuning ? sanitizeTuningLevel(rawTuning.gripLevel) : defaults.tuning.gripLevel,
      boostLevel: rawTuning ? sanitizeTuningLevel(rawTuning.boostLevel) : defaults.tuning.boostLevel,
    },
  };
}

export function sanitizeGarageState(raw: unknown): GarageState {
  const defaults = createDefaultGarageState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return defaults;
  }

  const obj = raw as Record<string, unknown>;
  const rawByType =
    obj.byType && typeof obj.byType === 'object' && !Array.isArray(obj.byType)
      ? (obj.byType as Record<string, unknown>)
      : null;

  if (!rawByType) {
    return defaults;
  }

  for (const type of VEHICLE_TYPES) {
    defaults.byType[type] = sanitizeVehicleEntry(rawByType[type]);
  }

  return defaults;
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

export function loadGarageState(): GarageState {
  const storage = getSafeStorage();
  if (!storage) return createDefaultGarageState();
  try {
    const raw = storage.getItem(GARAGE_STORAGE_KEY);
    if (!raw) return createDefaultGarageState();
    const parsed: unknown = JSON.parse(raw);
    return sanitizeGarageState(parsed);
  } catch {
    return createDefaultGarageState();
  }
}

export function saveGarageState(state: GarageState): void {
  const storage = getSafeStorage();
  if (!storage) return;
  try {
    const sanitized = sanitizeGarageState(state);
    storage.setItem(GARAGE_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore quota or restricted-context storage errors
  }
}

export function getPaintOption(id: VehiclePaintId): PaintOption {
  return PAINT_OPTION_MAP.get(id) ?? PAINT_OPTIONS[0];
}

export function getFinishOption(id: VehicleFinish): FinishOption {
  return FINISH_OPTION_MAP.get(id) ?? FINISH_OPTIONS[0];
}

export function getUnderglowOption(id: UnderglowColor): UnderglowOption {
  return UNDERGLOW_OPTION_MAP.get(id) ?? UNDERGLOW_OPTIONS[0];
}

export function computeTuningMultipliers(tuning: VehicleTuning): TuningMultipliers {
  const engineLevel = sanitizeTuningLevel(tuning.engineLevel);
  const gripLevel = sanitizeTuningLevel(tuning.gripLevel);
  const boostLevel = sanitizeTuningLevel(tuning.boostLevel);

  return {
    engineMult: ENGINE_MULT_BY_LEVEL[engineLevel],
    maxSpeedMult: MAX_SPEED_MULT_BY_LEVEL[engineLevel],
    gripMult: GRIP_MULT_BY_LEVEL[gripLevel],
    boostMult: BOOST_MULT_BY_LEVEL[boostLevel],
  };
}

export function setVehiclePaint(
  state: GarageState,
  vehicleType: VehicleType,
  paintId: VehiclePaintId
): GarageState {
  const nextState = cloneGarageState(sanitizeGarageState(state));
  nextState.byType[vehicleType].look.paintId = isPaintId(paintId) ? paintId : 'stock';
  saveGarageState(nextState);
  return nextState;
}

export function setVehicleFinish(
  state: GarageState,
  vehicleType: VehicleType,
  finish: VehicleFinish
): GarageState {
  const nextState = cloneGarageState(sanitizeGarageState(state));
  nextState.byType[vehicleType].look.finish = isFinish(finish) ? finish : 'gloss';
  saveGarageState(nextState);
  return nextState;
}

export function setVehicleUnderglow(
  state: GarageState,
  vehicleType: VehicleType,
  underglow: UnderglowColor
): GarageState {
  const nextState = cloneGarageState(sanitizeGarageState(state));
  nextState.byType[vehicleType].look.underglow = isUnderglowColor(underglow) ? underglow : 'off';
  saveGarageState(nextState);
  return nextState;
}

export function upgradeVehicleTuning(
  state: GarageState,
  vehicleType: VehicleType,
  stat: TuningStat
): UpgradeTuningResult {
  const nextState = cloneGarageState(sanitizeGarageState(state));
  const currentLevel = nextState.byType[vehicleType].tuning[stat];

  if (currentLevel >= 3) {
    return {
      nextState,
      newLevel: 3,
      costPhp: 0,
      upgraded: false,
    };
  }

  const newLevel = (currentLevel + 1) as 2 | 3;
  const costPhp = TUNING_UPGRADE_COSTS[newLevel];
  nextState.byType[vehicleType].tuning[stat] = newLevel;
  saveGarageState(nextState);

  return {
    nextState,
    newLevel,
    costPhp,
    upgraded: true,
  };
}

export function resetVehicleCustom(
  state: GarageState,
  vehicleType: VehicleType
): GarageState {
  const nextState = cloneGarageState(sanitizeGarageState(state));
  nextState.byType[vehicleType] = createDefaultVehicleEntry();
  saveGarageState(nextState);
  return nextState;
}
