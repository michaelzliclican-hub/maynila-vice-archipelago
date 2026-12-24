import { MISSION_DEFINITIONS } from '@/gameplay/MissionDefinitions';
import {
  TELEPORT_PRESETS,
  type EngineCommand,
  type GraphicsPreset,
  type PhotoFilter,
  type PhotoModeState,
  type RadioStationId,
  type UnderglowColor,
  type Vec3,
  type VehicleFinish,
  type VehiclePaintId,
  type VehicleType,
  type WeatherPreset,
} from './types';

export const GEMINI_KEY_STORAGE = 'maynila_gemini_api_key_v1';
export const MAX_DIRECTOR_COMMANDS = 8;

export interface DirectorPreset {
  id: string;
  label: string;
  prompt: string;
}

export const AI_DIRECTOR_PRESETS: ReadonlyArray<DirectorPreset> = [
  {
    id: 'typhoon-neon',
    label: 'Typhoon Neon Festival',
    prompt: 'Turn Baywalk into a typhoon neon festival',
  },
  {
    id: 'makati-chase',
    label: '5★ Makati Pursuit',
    prompt: 'Start a 5-star police chase in BGC at night',
  },
  {
    id: 'sunset-bangka',
    label: 'Sunset Bangka Cruise',
    prompt: 'Golden sunset boat cruise on Manila Bay Bangka',
  },
  {
    id: 'coral-gt',
    label: 'Coral Matte GT',
    prompt: 'Paint my Coastal GT coral matte with cyan neon',
  },
  {
    id: 'poblacion-noon',
    label: 'Poblacion Market Noon',
    prompt: 'Sunny noon stroll at Poblacion Market with funk radio',
  },
  {
    id: 'reset-calm',
    label: 'Reset Calm',
    prompt: 'Clear wanted, repair car, sunny sky, stop radio',
  },
] as const;

export interface DirectorResult {
  commands: EngineCommand[];
  source: 'local' | 'gemini';
  explanation: string;
}

const VALID_VEHICLE_TYPES = new Set<VehicleType>(['jeepney', 'tricycle', 'sportscar', 'police']);
const VALID_WEATHERS = new Set<WeatherPreset>(['sunny', 'sunset', 'monsoon', 'night_neon']);
const VALID_PAINT_IDS = new Set<VehiclePaintId>([
  'stock',
  'pearl_cream',
  'coral_sunset',
  'coastal_teal',
  'makati_silver',
  'emerald_bay',
  'saffron_gold',
  'crimson_gt',
  'midnight_black',
]);
const VALID_FINISHES = new Set<VehicleFinish>(['gloss', 'metallic', 'matte']);
const VALID_UNDERGLOWS = new Set<UnderglowColor>(['off', 'cyan', 'coral', 'gold', 'emerald']);
const VALID_TUNING_STATS = new Set<'engineLevel' | 'gripLevel' | 'boostLevel'>([
  'engineLevel',
  'gripLevel',
  'boostLevel',
]);
const VALID_STATION_IDS = new Set<RadioStationId>([
  'off',
  'baywalk_lofi',
  'bgc_synth',
  'poblacion_funk',
  'manila_ambient',
]);
const VALID_PHOTO_FILTERS = new Set<PhotoFilter>([
  'none',
  'sunset_gold',
  'noir',
  'neon_cyber',
  'tropical_film',
]);
const VALID_GRAPHICS_PRESETS = new Set<GraphicsPreset>(['low', 'medium', 'high', 'ultra']);
const VALID_MISSION_IDS = new Set<string>(MISSION_DEFINITIONS.map((m) => m.id));

const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
const GEMINI_TIMEOUT_MS = 12_000;
const WORLD_XY_BOUND = 450;
const WORLD_Y_MIN = -5;
const WORLD_Y_MAX = 120;

const TELEPORT_BY_ID = new Map(TELEPORT_PRESETS.map((p) => [p.id, p]));

function getSafeStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null {
  try {
    if (typeof window === 'undefined') {
      const desc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
      if (!desc || typeof desc.get === 'function') {
        return null;
      }
    }
    if (typeof localStorage === 'undefined') return null;
    if (
      typeof localStorage.getItem !== 'function' ||
      typeof localStorage.setItem !== 'function' ||
      typeof localStorage.removeItem !== 'function'
    ) {
      return null;
    }
    return localStorage;
  } catch {
    return null;
  }
}

export function loadGeminiApiKey(): string {
  const storage = getSafeStorage();
  if (!storage) return '';
  try {
    const val = storage.getItem(GEMINI_KEY_STORAGE);
    return typeof val === 'string' ? val.trim() : '';
  } catch {
    return '';
  }
}

export function saveGeminiApiKey(key: string): void {
  const storage = getSafeStorage();
  if (!storage) return;
  try {
    const trimmed = typeof key === 'string' ? key.trim() : '';
    if (!trimmed) {
      storage.removeItem(GEMINI_KEY_STORAGE);
    } else {
      storage.setItem(GEMINI_KEY_STORAGE, trimmed);
    }
  } catch {
    // Ignore quota or restricted storage errors
  }
}

export function clearGeminiApiKey(): void {
  const storage = getSafeStorage();
  if (!storage) return;
  try {
    storage.removeItem(GEMINI_KEY_STORAGE);
  } catch {
    // Ignore restricted storage errors
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function clampFinite(value: unknown, min: number, max: number): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.max(min, Math.min(max, value));
}

function sanitizeString(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, maxLen);
}

function sanitizeVec3(value: unknown): Vec3 | undefined {
  if (!isPlainObject(value)) return undefined;
  const x = clampFinite(value.x, -WORLD_XY_BOUND, WORLD_XY_BOUND);
  const y = clampFinite(value.y, WORLD_Y_MIN, WORLD_Y_MAX);
  const z = clampFinite(value.z, -WORLD_XY_BOUND, WORLD_XY_BOUND);
  if (x === undefined || y === undefined || z === undefined) return undefined;
  return { x, y, z };
}

function sanitizePhotoSettings(raw: unknown): Partial<PhotoModeState> | undefined {
  if (!isPlainObject(raw)) return undefined;
  const settings: Partial<PhotoModeState> = {};

  if (typeof raw.active === 'boolean') settings.active = raw.active;
  if (typeof raw.filter === 'string' && VALID_PHOTO_FILTERS.has(raw.filter as PhotoFilter)) {
    settings.filter = raw.filter as PhotoFilter;
  }
  const fov = clampFinite(raw.fov, 28, 85);
  if (fov !== undefined) settings.fov = fov;
  if (typeof raw.dofEnabled === 'boolean') settings.dofEnabled = raw.dofEnabled;
  const dofFocusDistance = clampFinite(raw.dofFocusDistance, 3, 120);
  if (dofFocusDistance !== undefined) settings.dofFocusDistance = dofFocusDistance;
  if (typeof raw.hideHud === 'boolean') settings.hideHud = raw.hideHud;
  const vignette = clampFinite(raw.vignette, 0, 0.8);
  if (vignette !== undefined) settings.vignette = vignette;

  return Object.keys(settings).length > 0 ? settings : undefined;
}

function validateSingleCommand(raw: unknown): EngineCommand | null {
  if (!isPlainObject(raw) || typeof raw.type !== 'string') return null;

  switch (raw.type) {
    case 'SPAWN_VEHICLE': {
      if (typeof raw.vehicleType !== 'string' || !VALID_VEHICLE_TYPES.has(raw.vehicleType as VehicleType)) {
        return null;
      }
      const cmd: EngineCommand = {
        type: 'SPAWN_VEHICLE',
        vehicleType: raw.vehicleType as VehicleType,
      };
      const pos = sanitizeVec3(raw.position);
      if (pos) cmd.position = pos;
      const yaw = clampFinite(raw.yaw, -Math.PI * 4, Math.PI * 4);
      if (yaw !== undefined) cmd.yaw = yaw;
      const label = sanitizeString(raw.label, 48);
      if (label) cmd.label = label;
      const id = sanitizeString(raw.id, 48);
      if (id) cmd.id = id;
      const colorIndex = clampFinite(raw.colorIndex, 0, 16);
      if (colorIndex !== undefined) cmd.colorIndex = Math.round(colorIndex);
      return cmd;
    }

    case 'SET_WEATHER': {
      if (typeof raw.weather !== 'string' || !VALID_WEATHERS.has(raw.weather as WeatherPreset)) {
        return null;
      }
      const cmd: EngineCommand = {
        type: 'SET_WEATHER',
        weather: raw.weather as WeatherPreset,
      };
      const rain = clampFinite(raw.rainIntensity, 0, 1);
      if (rain !== undefined) cmd.rainIntensity = rain;
      return cmd;
    }

    case 'SET_RAIN_INTENSITY': {
      const rainIntensity = clampFinite(raw.rainIntensity, 0, 1);
      if (rainIntensity === undefined) return null;
      return { type: 'SET_RAIN_INTENSITY', rainIntensity };
    }

    case 'SET_TIME_OF_DAY': {
      const timeOfDay = clampFinite(raw.timeOfDay, 0, 24);
      if (timeOfDay === undefined) return null;
      return { type: 'SET_TIME_OF_DAY', timeOfDay };
    }

    case 'TELEPORT_PLAYER': {
      const position = sanitizeVec3(raw.position);
      if (!position) return null;
      const cmd: EngineCommand = {
        type: 'TELEPORT_PLAYER',
        position,
      };
      const yaw = clampFinite(raw.yaw, -Math.PI * 4, Math.PI * 4);
      if (yaw !== undefined) cmd.yaw = yaw;
      const label = sanitizeString(raw.label, 48);
      if (label) cmd.label = label;
      return cmd;
    }

    case 'SET_WANTED_LEVEL': {
      const clamped = clampFinite(raw.stars, 0, 5);
      if (clamped === undefined) return null;
      const stars = Math.round(clamped) as 0 | 1 | 2 | 3 | 4 | 5;
      return { type: 'SET_WANTED_LEVEL', stars };
    }

    case 'ADD_WANTED_HEAT': {
      const amount = clampFinite(raw.amount, 0, 500);
      if (amount === undefined) return null;
      const cmd: EngineCommand = { type: 'ADD_WANTED_HEAT', amount };
      const reason = sanitizeString(raw.reason, 64);
      if (reason) cmd.reason = reason;
      return cmd;
    }

    case 'CLEAR_WANTED':
      return { type: 'CLEAR_WANTED' };

    case 'START_MISSION': {
      if (typeof raw.missionId !== 'string' || !VALID_MISSION_IDS.has(raw.missionId)) {
        return null;
      }
      return { type: 'START_MISSION', missionId: raw.missionId };
    }

    case 'ABANDON_MISSION':
      return { type: 'ABANDON_MISSION' };

    case 'SET_RADIO_STATION': {
      if (typeof raw.stationId !== 'string' || !VALID_STATION_IDS.has(raw.stationId as RadioStationId)) {
        return null;
      }
      return { type: 'SET_RADIO_STATION', stationId: raw.stationId as RadioStationId };
    }

    case 'CYCLE_RADIO_STATION': {
      if (raw.dir === 1 || raw.dir === -1) {
        return { type: 'CYCLE_RADIO_STATION', dir: raw.dir };
      }
      return { type: 'CYCLE_RADIO_STATION' };
    }

    case 'SET_RADIO_VOLUME': {
      const volume = clampFinite(raw.volume, 0, 1);
      if (volume === undefined) return null;
      return { type: 'SET_RADIO_VOLUME', volume };
    }

    case 'SET_PHOTO_MODE': {
      if (typeof raw.active !== 'boolean') return null;
      return { type: 'SET_PHOTO_MODE', active: raw.active };
    }

    case 'UPDATE_PHOTO_SETTINGS': {
      const settings = sanitizePhotoSettings(raw.settings);
      if (!settings) return null;
      return { type: 'UPDATE_PHOTO_SETTINGS', settings };
    }

    case 'TAKE_SCREENSHOT':
      return { type: 'TAKE_SCREENSHOT' };

    case 'REPAIR_VEHICLE':
      return { type: 'REPAIR_VEHICLE' };

    case 'FLIP_VEHICLE':
      return { type: 'FLIP_VEHICLE' };

    case 'HONK_HORN':
      return { type: 'HONK_HORN' };

    case 'TOGGLE_SUNGLASSES': {
      if (typeof raw.wearing === 'boolean') {
        return { type: 'TOGGLE_SUNGLASSES', wearing: raw.wearing };
      }
      return { type: 'TOGGLE_SUNGLASSES' };
    }

    case 'BOARD_BOAT': {
      const boatId = sanitizeString(raw.boatId, 48);
      return boatId ? { type: 'BOARD_BOAT', boatId } : { type: 'BOARD_BOAT' };
    }

    case 'SET_VEHICLE_PAINT': {
      if (
        typeof raw.vehicleType !== 'string' ||
        !VALID_VEHICLE_TYPES.has(raw.vehicleType as VehicleType) ||
        typeof raw.paintId !== 'string' ||
        !VALID_PAINT_IDS.has(raw.paintId as VehiclePaintId)
      ) {
        return null;
      }
      return {
        type: 'SET_VEHICLE_PAINT',
        vehicleType: raw.vehicleType as VehicleType,
        paintId: raw.paintId as VehiclePaintId,
      };
    }

    case 'SET_VEHICLE_FINISH': {
      if (
        typeof raw.vehicleType !== 'string' ||
        !VALID_VEHICLE_TYPES.has(raw.vehicleType as VehicleType) ||
        typeof raw.finish !== 'string' ||
        !VALID_FINISHES.has(raw.finish as VehicleFinish)
      ) {
        return null;
      }
      return {
        type: 'SET_VEHICLE_FINISH',
        vehicleType: raw.vehicleType as VehicleType,
        finish: raw.finish as VehicleFinish,
      };
    }

    case 'SET_VEHICLE_UNDERGLOW': {
      if (
        typeof raw.vehicleType !== 'string' ||
        !VALID_VEHICLE_TYPES.has(raw.vehicleType as VehicleType) ||
        typeof raw.underglow !== 'string' ||
        !VALID_UNDERGLOWS.has(raw.underglow as UnderglowColor)
      ) {
        return null;
      }
      return {
        type: 'SET_VEHICLE_UNDERGLOW',
        vehicleType: raw.vehicleType as VehicleType,
        underglow: raw.underglow as UnderglowColor,
      };
    }

    case 'UPGRADE_VEHICLE_TUNING': {
      if (
        typeof raw.vehicleType !== 'string' ||
        !VALID_VEHICLE_TYPES.has(raw.vehicleType as VehicleType) ||
        typeof raw.stat !== 'string' ||
        !VALID_TUNING_STATS.has(raw.stat as 'engineLevel' | 'gripLevel' | 'boostLevel')
      ) {
        return null;
      }
      return {
        type: 'UPGRADE_VEHICLE_TUNING',
        vehicleType: raw.vehicleType as VehicleType,
        stat: raw.stat as 'engineLevel' | 'gripLevel' | 'boostLevel',
      };
    }

    case 'RESET_VEHICLE_CUSTOM': {
      if (typeof raw.vehicleType !== 'string' || !VALID_VEHICLE_TYPES.has(raw.vehicleType as VehicleType)) {
        return null;
      }
      return { type: 'RESET_VEHICLE_CUSTOM', vehicleType: raw.vehicleType as VehicleType };
    }

    case 'SET_GRAPHICS_PRESET': {
      if (typeof raw.preset !== 'string' || !VALID_GRAPHICS_PRESETS.has(raw.preset as GraphicsPreset)) {
        return null;
      }
      return { type: 'SET_GRAPHICS_PRESET', preset: raw.preset as GraphicsPreset };
    }

    case 'SET_MUTED': {
      if (typeof raw.muted !== 'boolean') return null;
      return { type: 'SET_MUTED', muted: raw.muted };
    }

    case 'SET_SIM_PAUSED': {
      if (typeof raw.paused !== 'boolean') return null;
      return { type: 'SET_SIM_PAUSED', paused: raw.paused };
    }

    case 'CYCLE_CAMERA':
      return { type: 'CYCLE_CAMERA' };

    case 'RESET_PROPS':
      return { type: 'RESET_PROPS' };

    default:
      return null;
  }
}

export function validateDirectorCommands(raw: unknown): EngineCommand[] {
  if (!Array.isArray(raw)) return [];
  const valid: EngineCommand[] = [];
  for (const item of raw) {
    if (valid.length >= MAX_DIRECTOR_COMMANDS) break;
    const cmd = validateSingleCommand(item);
    if (cmd) {
      valid.push(cmd);
    }
  }
  return valid;
}

const NUMBER_WORDS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  a: 1,
  couple: 2,
  few: 3,
};

function parseVehicleType(text: string): VehicleType | null {
  if (/\b(jeepney|jeepneys|jeep|sarao)\b/.test(text)) return 'jeepney';
  if (/\b(tricycle|tricycles|trike|trikes|toda)\b/.test(text)) return 'tricycle';
  if (/\b(police|cop|cops|patrol|cruiser|pnp)\b/.test(text)) return 'police';
  if (/\b(coastal\s*gt|sportscar|sports\s*car|supercar|coupe|gt|car|cars)\b/.test(text)) {
    return 'sportscar';
  }
  return null;
}

function parsePaintId(text: string): VehiclePaintId | null {
  if (/\b(pearl|cream|white|ivory)\b/.test(text)) return 'pearl_cream';
  if (/\b(coral|salmon|peach)\b/.test(text)) return 'coral_sunset';
  if (/\b(teal|aqua|turquoise)\b/.test(text)) return 'coastal_teal';
  if (/\b(silver|chrome|grey|gray|platinum)\b/.test(text)) return 'makati_silver';
  if (/\b(emerald|green|jade)\b/.test(text)) return 'emerald_bay';
  if (/\b(saffron|gold|golden|yellow|amber)\b/.test(text)) return 'saffron_gold';
  if (/\b(crimson|red|scarlet|ruby)\b/.test(text)) return 'crimson_gt';
  if (/\b(midnight|black|obsidian|onyx)\b/.test(text)) return 'midnight_black';
  if (/\b(stock|default\s*paint|original\s*paint)\b/.test(text)) return 'stock';
  return null;
}

function parseFinish(text: string): VehicleFinish | null {
  if (/\b(matte|satin|flat)\b/.test(text)) return 'matte';
  if (/\b(metallic|metal|flake)\b/.test(text)) return 'metallic';
  if (/\b(gloss|glossy|shiny|polished)\b/.test(text)) return 'gloss';
  return null;
}

function parseUnderglow(text: string): UnderglowColor | null {
  const hasGlowIntent = /\b(neon|underglow|underlight|glow)\b/.test(text);
  if (!hasGlowIntent) return null;
  if (/\b(no\s+neon|no\s+underglow|underglow\s+off|neon\s+off|remove\s+neon)\b/.test(text)) {
    return 'off';
  }
  if (/\b(cyan|blue|ice)\b/.test(text)) return 'cyan';
  if (/\b(coral|pink|magenta|red)\b/.test(text)) return 'coral';
  if (/\b(gold|amber|yellow)\b/.test(text)) return 'gold';
  if (/\b(emerald|green|lime)\b/.test(text)) return 'emerald';
  return null;
}

function parseTeleportTarget(text: string): { id: string; label: string; position: Vec3; yaw: number } | null {
  const match = (pattern: RegExp, presetId: string) => {
    if (!pattern.test(text)) return null;
    return TELEPORT_BY_ID.get(presetId) ?? null;
  };
  return (
    match(/\b(tropical\s*cove|cove|lagoon)\b/, 'tropical_cove') ??
    match(/\b(port\s*yard|container\s*yard|north\s*harbor|harbor|port)\b/, 'port_yard') ??
    match(/\b(pasig\s*bridge|cable\s*bridge|bridge)\b/, 'pasig_bridge') ??
    match(/\b(elevated\s*skyway|skyway\s*deck|toll\s*gantry)\b/, 'elevated_skyway') ??
    match(/\b(jump\s*ramp|ramp|skyway)\b/, 'skyway') ??
    match(/\b(sunset\s*pier|pier|ferris|eye|moa)\b/, 'pier') ??
    match(/\b(poblacion|intramuros|old\s*town|market)\b/, 'oldtown') ??
    match(/\b(bgc|makati|cbd|ayala|high\s*street)\b/, 'cbd') ??
    match(/\b(baywalk|roxas|promenade|festival)\b/, 'baywalk') ??
    null
  );
}

function parseWantedStars(text: string): (0 | 1 | 2 | 3 | 4 | 5) | null {
  if (/\b(clear|drop|remove|stop|reset)\s+(the\s+)?(wanted|police|cops|heat|stars|pursuit|chase)\b/.test(text)) {
    return 0;
  }
  if (/\bno\s+(wanted|police|cops|heat|stars)\b/.test(text)) {
    return 0;
  }
  const starMatch = text.match(/\b([0-5]|zero|one|two|three|four|five)\s*[- ]?\s*(?:★|stars?|star)\b/);
  if (starMatch) {
    const token = starMatch[1];
    const num = token in NUMBER_WORDS ? NUMBER_WORDS[token] : Number(token);
    if (Number.isFinite(num)) {
      return Math.max(0, Math.min(5, Math.round(num))) as 0 | 1 | 2 | 3 | 4 | 5;
    }
  }
  if (/\b(max|maximum|full)\s+(wanted|heat|stars|chase|pursuit)\b/.test(text)) {
    return 5;
  }
  if (/\b(police\s+chase|high[-\s]?speed\s+chase|pursuit|manhunt|wanted)\b/.test(text)) {
    return 3;
  }
  return null;
}

function parseMissionId(text: string): string | null {
  if (/\b(jeepney\s*pasada|pasada)\b/.test(text)) return 'jeepney-pasada';
  if (/\b(skyway\s*express|skyway\s*midnight)\b/.test(text)) return 'skyway-midnight';
  if (/\b(hot\s*cargo|container\s*run|harbor\s*cargo)\b/.test(text)) return 'hot-cargo';
  if (/\b(toda\s*rush|toda\s*street|street\s*rush)\b/.test(text)) return 'toda-rush';
  if (/\b(baywalk\s*sprint|coastal\s*sprint)\b/.test(text)) return 'baywalk-sprint';
  if (/\b(evade\s*(?:the\s*)?precinct|precinct\s*escape)\b/.test(text)) return 'evade-precinct';
  return null;
}

function parseRadioStation(text: string): RadioStationId | null {
  if (/\b(stop|off|mute|silence|quiet|kill)\s+(the\s+)?(radio|music|audio|fm)\b/.test(text)) {
    return 'off';
  }
  if (/\b(radio|music)\s+off\b/.test(text)) return 'off';
  if (/\b(funk|groove|disco|poblacion\s*funk|101\.3)\b/.test(text)) return 'poblacion_funk';
  if (/\b(synth|synthwave|bgc\s*synth|94\.7|cyber\s*radio|retro\s*wave)\b/.test(text)) return 'bgc_synth';
  if (/\b(lo[-\s]?fi|lofi|chill|89\.9|baywalk\s*lofi)\b/.test(text)) return 'baywalk_lofi';
  if (/\b(ambient|monsoon\s*fm|105\.1|rainy\s*radio)\b/.test(text)) return 'manila_ambient';
  if (/\bfestival\b/.test(text)) return 'bgc_synth';
  return null;
}

function parsePhotoFilter(text: string): PhotoFilter | null {
  if (/\b(noir|black\s*(?:and|&)\s*white|b&w|monochrome)\b/.test(text)) return 'noir';
  if (/\b(neon\s*cyber|cyberpunk|cyber\s*filter)\b/.test(text)) return 'neon_cyber';
  if (/\b(sunset\s*gold|golden\s*filter|warm\s*film)\b/.test(text)) return 'sunset_gold';
  if (/\b(tropical\s*film|vintage|retro\s*film|film\s*filter)\b/.test(text)) return 'tropical_film';
  if (/\b(no\s*filter|clear\s*filter)\b/.test(text)) return 'none';
  return null;
}

function parseSpawnCount(text: string): number {
  const numeric = text.match(/\bspawn\s+(\d+)\b/);
  if (numeric) return Math.max(1, Math.min(4, Number(numeric[1])));
  const worded = text.match(/\bspawn\s+(a|one|two|three|four|couple|few)\b/);
  if (worded) return Math.max(1, Math.min(4, NUMBER_WORDS[worded[1]] ?? 1));
  if (/\b(jeepneys|tricycles|trikes|cars|cruisers)\b/.test(text)) return 2;
  return 1;
}

function parseTimeOfDay(text: string): number | null {
  const clockMatch = text.match(/\b(\d{1,2})\s*(am|pm)\b/);
  if (clockMatch) {
    let hour = Number(clockMatch[1]) % 12;
    if (clockMatch[2] === 'pm') hour += 12;
    return hour;
  }
  const hour24 = text.match(/\b([01]?\d|2[0-3]):00\b/);
  if (hour24) return Number(hour24[1]);
  if (/\b(midnight)\b/.test(text)) return 0;
  if (/\b(dawn|sunrise|early\s*morning)\b/.test(text)) return 6.2;
  if (/\b(morning)\b/.test(text)) return 9;
  if (/\b(noon|midday|high\s*noon)\b/.test(text)) return 12;
  if (/\b(afternoon)\b/.test(text)) return 15.5;
  if (/\b(golden\s*hour|sunset|dusk|twilight)\b/.test(text)) return 17.8;
  if (/\b(night|nighttime|late\s*night|festival)\b/.test(text)) return 21.5;
  return null;
}

function parseWeather(text: string): { weather: WeatherPreset; rainIntensity?: number } | null {
  const isStorm = /\b(typhoon|storm|monsoon|thunder|downpour|heavy\s*rain|flood)\b/.test(text);
  const isRain = /\b(rain|rainy|drizzle|shower|wet)\b/.test(text);
  const isNeon = /\b(neon|cyber|festival|night\s*neon)\b/.test(text);
  const isSunset = /\b(sunset|golden|dusk|golden\s*hour)\b/.test(text);
  const isSunny = /\b(sunny|clear\s*sky|bright|sun|tropical\s*sun|calm\s*sky|blue\s*sky|noon)\b/.test(text);

  if (isStorm) return { weather: 'monsoon', rainIntensity: 0.92 };
  if (isNeon) return { weather: 'night_neon', rainIntensity: isRain ? 0.55 : 0.15 };
  if (isRain) return { weather: 'monsoon', rainIntensity: 0.6 };
  if (isSunset) return { weather: 'sunset', rainIntensity: 0 };
  if (isSunny) return { weather: 'sunny', rainIntensity: 0 };
  return null;
}

export function parseWorldDirective(prompt: string): DirectorResult {
  const rawPrompt = typeof prompt === 'string' ? prompt.trim() : '';
  const text = rawPrompt.toLowerCase();

  if (!text) {
    return {
      commands: [],
      source: 'local',
      explanation: 'Enter a scene directive such as "Turn Baywalk into a typhoon neon festival".',
    };
  }

  const commands: EngineCommand[] = [];
  const notes: string[] = [];

  const isResetCalm = /\b(reset\s*calm|calm\s*down|back\s*to\s*normal)\b/.test(text);

  // 1. Weather & Atmosphere (emit SET_WEATHER before explicit time/rain overrides)
  const weather = parseWeather(text);
  const timeOfDay = parseTimeOfDay(text);
  const hasNeon = /\b(neon|cyber|festival)\b/.test(text);
  const isStorm = /\b(typhoon|storm|monsoon|heavy\s*rain|downpour)\b/.test(text);

  if (isResetCalm && !weather) {
    commands.push({ type: 'SET_WEATHER', weather: 'sunny', rainIntensity: 0 });
    notes.push('sunny sky');
  } else if (weather) {
    commands.push({
      type: 'SET_WEATHER',
      weather: weather.weather,
      ...(weather.rainIntensity !== undefined ? { rainIntensity: weather.rainIntensity } : {}),
    });
    notes.push(
      weather.weather === 'monsoon'
        ? isStorm
          ? 'monsoon storm'
          : 'rainy monsoon'
        : weather.weather.replace('_', ' '),
    );
  } else if (timeOfDay !== null) {
    if (timeOfDay >= 19 || timeOfDay < 5) {
      commands.push({ type: 'SET_WEATHER', weather: 'night_neon', rainIntensity: 0.1 });
      notes.push('night neon lighting');
    } else if (timeOfDay >= 17 && timeOfDay < 19) {
      commands.push({ type: 'SET_WEATHER', weather: 'sunset', rainIntensity: 0 });
      notes.push('golden sunset');
    }
  }

  if (timeOfDay !== null) {
    commands.push({ type: 'SET_TIME_OF_DAY', timeOfDay });
    notes.push(`${Math.floor(timeOfDay).toString().padStart(2, '0')}:${timeOfDay % 1 >= 0.5 ? '30' : '00'}`);
  } else if (isStorm && hasNeon) {
    commands.push({ type: 'SET_TIME_OF_DAY', timeOfDay: 22 });
    notes.push('22:00 neon night');
  }

  // 2. Boat cruise OR Teleport (avoid conflicting teleport when boarding specific boat)
  const wantsBoat = /\b(boat|bangka|cruise|sail|outrigger|speedboat)\b/.test(text);
  const teleport = parseTeleportTarget(text);
  if (wantsBoat) {
    const boatId = /\b(cove|outrigger|speedboat)\b/.test(text)
      ? 'boat-cove-speed'
      : 'boat-bangka-pier';
    commands.push({ type: 'BOARD_BOAT', boatId });
    notes.push(boatId === 'boat-cove-speed' ? 'board Cove Outrigger GT' : 'board Manila Bay Bangka');
  } else if (teleport) {
    commands.push({
      type: 'TELEPORT_PLAYER',
      position: { ...teleport.position },
      yaw: teleport.yaw,
      label: teleport.label,
    });
    notes.push(`teleport to ${teleport.label}`);
  }

  // 3. Garage Customization (paint / finish / underglow / reset custom)
  const paintId = parsePaintId(text);
  const finish = parseFinish(text);
  const underglow = parseUnderglow(text);
  const wantsCustom =
    paintId !== null ||
    finish !== null ||
    underglow !== null ||
    /\b(paint|respray|wrap|recolor|customize|custom|underglow)\b/.test(text);
  const vehicleType = parseVehicleType(text);
  const wantsSpawn = /\b(spawn|summon|drop\s+a|add\s+a|bring\s+a|create\s+a)\b/.test(text);

  if (wantsCustom && !wantsSpawn) {
    const targetType: VehicleType = vehicleType ?? 'sportscar';
    if (paintId) {
      commands.push({ type: 'SET_VEHICLE_PAINT', vehicleType: targetType, paintId });
      notes.push(`paint ${targetType} ${paintId.replace('_', ' ')}`);
    }
    if (finish) {
      commands.push({ type: 'SET_VEHICLE_FINISH', vehicleType: targetType, finish });
      notes.push(`${finish} finish`);
    }
    if (underglow) {
      commands.push({ type: 'SET_VEHICLE_UNDERGLOW', vehicleType: targetType, underglow });
      notes.push(`${underglow} underglow`);
    }
  } else if (wantsSpawn && vehicleType) {
    const count = parseSpawnCount(text);
    for (let i = 0; i < count; i++) {
      commands.push({
        type: 'SPAWN_VEHICLE',
        vehicleType,
        ...(teleport
          ? {
              position: {
                x: teleport.position.x + (i - (count - 1) / 2) * 5.5,
                y: teleport.position.y,
                z: teleport.position.z + 6 + i * 2,
              },
              yaw: teleport.yaw,
            }
          : {}),
      });
    }
    notes.push(`spawn ${count} ${vehicleType}${count > 1 ? 's' : ''}`);
  }

  // 4. Wanted level / Clear wanted
  const wanted = parseWantedStars(text);
  if (wanted === 0 || (isResetCalm && wanted === null)) {
    commands.push({ type: 'CLEAR_WANTED' });
    notes.push('clear wanted');
  } else if (wanted !== null) {
    commands.push({ type: 'SET_WANTED_LEVEL', stars: wanted });
    notes.push(`${wanted}★ pursuit`);
  }

  // 5. Mission launch
  const missionId = parseMissionId(text);
  if (missionId) {
    commands.push({ type: 'START_MISSION', missionId });
    notes.push(`start ${missionId}`);
  }

  // 6. Vehicle repair / flip / horn
  if (/\b(repair|fix|restore|heal|patch)\b/.test(text) || isResetCalm) {
    commands.push({ type: 'REPAIR_VEHICLE' });
    notes.push('repair vehicle');
  }
  if (/\b(flip|unflip|upright)\b/.test(text)) {
    commands.push({ type: 'FLIP_VEHICLE' });
    notes.push('flip vehicle');
  }
  if (/\b(honk|horn)\b/.test(text)) {
    commands.push({ type: 'HONK_HORN' });
    notes.push('honk horn');
  }

  // 7. Radio station & volume
  const station = parseRadioStation(text);
  if (station) {
    commands.push({ type: 'SET_RADIO_STATION', stationId: station });
    notes.push(station === 'off' ? 'radio off' : `radio ${station.replace('_', ' ')}`);
  } else if (isResetCalm) {
    commands.push({ type: 'SET_RADIO_STATION', stationId: 'off' });
    notes.push('radio off');
  }

  // 8. Photo Mode & filters
  const photoFilter = parsePhotoFilter(text);
  const wantsPhotoExit = /\b(exit|close|leave|stop|off)\s+(photo\s*mode|camera\s*mode)\b/.test(text);
  const wantsPhoto =
    /\b(photo\s*mode|snapshot|photograph|cinematic\s*photo|screenshot)\b/.test(text) ||
    photoFilter !== null;
  if (wantsPhotoExit) {
    commands.push({ type: 'SET_PHOTO_MODE', active: false });
    notes.push('exit photo mode');
  } else if (wantsPhoto) {
    commands.push({ type: 'SET_PHOTO_MODE', active: true });
    if (photoFilter) {
      commands.push({ type: 'UPDATE_PHOTO_SETTINGS', settings: { filter: photoFilter } });
      notes.push(`photo mode (${photoFilter.replace('_', ' ')})`);
    } else {
      notes.push('photo mode');
    }
  } else if (hasNeon && isStorm && commands.length < MAX_DIRECTOR_COMMANDS) {
    commands.push({ type: 'SET_VEHICLE_UNDERGLOW', vehicleType: 'sportscar', underglow: 'cyan' });
    notes.push('cyan festival underglow');
  }

  // 9. Reset props / sunglasses
  if (/\b(reset\s*props|restore\s*props)\b/.test(text)) {
    commands.push({ type: 'RESET_PROPS' });
    notes.push('reset props');
  }
  if (/\b(sunglasses|shades)\b/.test(text)) {
    const off = /\b(off|remove|take\s+off)\b/.test(text);
    commands.push({ type: 'TOGGLE_SUNGLASSES', wearing: !off });
    notes.push(off ? 'remove sunglasses' : 'wear sunglasses');
  }

  // Fallback when prompt wasn't recognized cleanly
  if (commands.length === 0) {
    return {
      commands: [
        { type: 'SET_WEATHER', weather: 'sunset', rainIntensity: 0 },
        { type: 'SET_TIME_OF_DAY', timeOfDay: 17.8 },
        { type: 'SET_RADIO_STATION', stationId: 'baywalk_lofi' },
      ],
      source: 'local',
      explanation: `No exact keyword match for "${rawPrompt}" — set a golden Manila Bay sunset mood with Baywalk Lo-Fi.`,
    };
  }

  const validated = validateDirectorCommands(commands);
  return {
    commands: validated,
    source: 'local',
    explanation: `Local director applied: ${notes.slice(0, validated.length).join(', ')}.`,
  };
}

const GEMINI_SYSTEM_SCHEMA = `You are the AI World Director for MAYNILA: Vice Archipelago (3D open-world Manila sandbox).
Convert the user's request into a JSON object: {"commands": [...], "explanation": "short summary"}.
Return ONLY valid JSON with at most 8 commands from this strict allowlist:
- {"type":"SET_WEATHER","weather":"sunny"|"sunset"|"monsoon"|"night_neon","rainIntensity":0..1}
- {"type":"SET_RAIN_INTENSITY","rainIntensity":0..1}
- {"type":"SET_TIME_OF_DAY","timeOfDay":0..24}
- {"type":"TELEPORT_PLAYER","position":{"x":num,"y":num,"z":num},"yaw":num,"label":str}
  Presets: Baywalk(-152,1.2,18), Sunset Pier(-188,1.6,4), BGC/Makati CBD(45,1.2,-135), Skyway Ramp(-30,1.2,-120), Old Town/Poblacion(20,1.2,24), Elevated Skyway(170,10.8,-120), Pasig Bridge(-30,2,-245), Port Yard(45,1.4,-335), Tropical Cove(-135,1.4,-330)
- {"type":"SPAWN_VEHICLE","vehicleType":"jeepney"|"tricycle"|"sportscar"|"police"}
- {"type":"BOARD_BOAT","boatId":"boat-bangka-pier"|"boat-cove-speed"}
- {"type":"SET_WANTED_LEVEL","stars":0|1|2|3|4|5}
- {"type":"CLEAR_WANTED"}
- {"type":"START_MISSION","missionId":"jeepney-pasada"|"skyway-midnight"|"hot-cargo"|"toda-rush"|"baywalk-sprint"|"evade-precinct"}
- {"type":"SET_RADIO_STATION","stationId":"off"|"baywalk_lofi"|"bgc_synth"|"poblacion_funk"|"manila_ambient"}
- {"type":"SET_PHOTO_MODE","active":bool}
- {"type":"UPDATE_PHOTO_SETTINGS","settings":{"filter":"none"|"sunset_gold"|"noir"|"neon_cyber"|"tropical_film","fov":28..85,"vignette":0..0.8}}
- {"type":"SET_VEHICLE_PAINT","vehicleType":"jeepney"|"tricycle"|"sportscar"|"police","paintId":"stock"|"pearl_cream"|"coral_sunset"|"coastal_teal"|"makati_silver"|"emerald_bay"|"saffron_gold"|"crimson_gt"|"midnight_black"}
- {"type":"SET_VEHICLE_FINISH","vehicleType":...,"finish":"gloss"|"metallic"|"matte"}
- {"type":"SET_VEHICLE_UNDERGLOW","vehicleType":...,"underglow":"off"|"cyan"|"coral"|"gold"|"emerald"}
- {"type":"REPAIR_VEHICLE"}
- {"type":"FLIP_VEHICLE"}
- {"type":"RESET_PROPS"}`;

function stripMarkdownFences(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1].trim() : trimmed;
}

function sanitizeModelName(model?: string): string {
  const trimmed = typeof model === 'string' ? model.trim() : '';
  if (!trimmed || !/^[a-zA-Z0-9._-]+$/.test(trimmed)) {
    return DEFAULT_GEMINI_MODEL;
  }
  return trimmed;
}

export async function runWorldDirector(
  prompt: string,
  apiKey?: string,
  model?: string,
): Promise<DirectorResult> {
  const trimmedKey = typeof apiKey === 'string' ? apiKey.trim() : '';
  if (!trimmedKey) {
    return parseWorldDirective(prompt);
  }

  const safeModel = sanitizeModelName(model);
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${safeModel}:generateContent?key=${encodeURIComponent(trimmedKey)}`;

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId =
    controller !== null ? setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS) : null;

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [{ text: `${GEMINI_SYSTEM_SCHEMA}\n\nUser directive: ${prompt}` }],
          },
        ],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.2,
        },
      }),
      ...(controller ? { signal: controller.signal } : {}),
    });

    if (!response.ok) {
      const fallback = parseWorldDirective(prompt);
      return {
        ...fallback,
        explanation: `Gemini request failed (HTTP ${response.status}) — fell back to local parser. ${fallback.explanation}`,
      };
    }

    const payload: unknown = await response.json();
    const text = (payload as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> })
      ?.candidates?.[0]?.content?.parts?.[0]?.text;

    if (typeof text !== 'string' || !text.trim()) {
      const fallback = parseWorldDirective(prompt);
      return {
        ...fallback,
        explanation: `Gemini returned an empty response — fell back to local parser. ${fallback.explanation}`,
      };
    }

    const parsed: unknown = JSON.parse(stripMarkdownFences(text));
    const rawCommands = Array.isArray(parsed)
      ? parsed
      : isPlainObject(parsed) && Array.isArray(parsed.commands)
        ? parsed.commands
        : [];
    const commands = validateDirectorCommands(rawCommands);

    if (commands.length === 0) {
      const fallback = parseWorldDirective(prompt);
      return {
        ...fallback,
        explanation: `Gemini returned no valid commands — fell back to local parser. ${fallback.explanation}`,
      };
    }

    const explanation =
      isPlainObject(parsed) && typeof parsed.explanation === 'string' && parsed.explanation.trim()
        ? parsed.explanation.trim()
        : `Gemini (${safeModel}) queued ${commands.length} world command${commands.length === 1 ? '' : 's'}.`;

    return {
      commands,
      source: 'gemini',
      explanation,
    };
  } catch (err) {
    const fallback = parseWorldDirective(prompt);
    const reason = err instanceof Error && err.message ? err.message : 'network error';
    return {
      ...fallback,
      explanation: `Gemini unavailable (${reason}) — fell back to local parser. ${fallback.explanation}`,
    };
  } finally {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
    }
  }
}
