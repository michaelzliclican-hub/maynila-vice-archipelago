export type DistrictId = 'baywalk' | 'cbd' | 'oldtown' | 'skyway' | 'port_cove';

export type VehicleType = 'jeepney' | 'tricycle' | 'sportscar' | 'police';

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

export interface VehicleTuning {
  engineLevel: 1 | 2 | 3;
  gripLevel: 1 | 2 | 3;
  boostLevel: 1 | 2 | 3;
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
  byType: Record<VehicleType, VehicleGarageEntry>;
}

export type StuntKind = 'drift' | 'big_air' | 'speed_run' | 'buoy_gate';

export interface StuntComboState {
  active: boolean;
  kind: StuntKind | null;
  label: string | null;
  score: number;
  multiplier: number;
  bankTimerRatio: number;
  lastBankedCash: number;
  lastBankedLabel: string | null;
  resultBannerTimer: number;
  busted: boolean;
}

export interface StuntStatsState {
  bestComboScore: number;
  bestAirTimeSec: number;
  totalStuntCashPhp: number;
  buoysCleared: number;
}

export type WantedStatus = 'clear' | 'pursuit' | 'evading';

export interface WantedState {
  stars: 0 | 1 | 2 | 3 | 4 | 5;
  heat: number;
  status: WantedStatus;
  evadeProgress: number; // 0..1 while evading
  activeUnits: number;
  hasRoadblock: boolean;
  hasHelicopter: boolean;
}

export type WeatherPreset = 'sunny' | 'sunset' | 'monsoon' | 'night_neon';

export type GameMode = 'play' | 'studio';

export type CameraPreset = 'chase' | 'far' | 'hood' | 'orbit';

export type RendererBackend = 'webgpu' | 'webgl2' | 'webgl';

export type GraphicsPreset = 'low' | 'medium' | 'high' | 'ultra';

export type AntiAliasingMode = 'traa' | 'fxaa' | 'off';

export interface GraphicsSettings {
  preset: GraphicsPreset;
  shadowResolution: 1024 | 2048 | 4096;
  shadowCascades: 1 | 2 | 3;
  shadowDistance: number;
  headlightShadows: boolean;
  streetLightPoolSize: number;
  contactShadows: boolean;
  ssrEnabled: boolean;
  gtaoEnabled: boolean;
  antiAliasing: AntiAliasingMode;
  bloomStrength: number;
  motionBlurEnabled: boolean;
  dofEnabled: boolean;
  dofFocusDistance: number;
  lensFlareEnabled: boolean;
  cloudShadowsEnabled: boolean;
  tireSprayEnabled: boolean;
  renderScale: number;
}

export const GRAPHICS_STORAGE_KEY = 'maynila_graphics_settings_v1';

export const GRAPHICS_PRESETS: Record<GraphicsPreset, GraphicsSettings> = {
  low: {
    preset: 'low',
    shadowResolution: 1024,
    shadowCascades: 1,
    shadowDistance: 120,
    headlightShadows: false,
    streetLightPoolSize: 0,
    contactShadows: true,
    ssrEnabled: false,
    gtaoEnabled: false,
    antiAliasing: 'off',
    bloomStrength: 0.2,
    motionBlurEnabled: false,
    dofEnabled: false,
    dofFocusDistance: 16,
    lensFlareEnabled: false,
    cloudShadowsEnabled: false,
    tireSprayEnabled: false,
    renderScale: 0.85,
  },
  medium: {
    preset: 'medium',
    shadowResolution: 2048,
    shadowCascades: 2,
    shadowDistance: 190,
    headlightShadows: false,
    streetLightPoolSize: 3,
    contactShadows: true,
    ssrEnabled: false,
    gtaoEnabled: true,
    antiAliasing: 'fxaa',
    bloomStrength: 0.35,
    motionBlurEnabled: false,
    dofEnabled: false,
    dofFocusDistance: 16,
    lensFlareEnabled: true,
    cloudShadowsEnabled: true,
    tireSprayEnabled: true,
    renderScale: 1.0,
  },
  high: {
    preset: 'high',
    shadowResolution: 2048,
    shadowCascades: 3,
    shadowDistance: 250,
    headlightShadows: true,
    streetLightPoolSize: 4,
    contactShadows: true,
    ssrEnabled: true,
    gtaoEnabled: true,
    antiAliasing: 'fxaa',
    bloomStrength: 0.45,
    motionBlurEnabled: true,
    dofEnabled: false,
    dofFocusDistance: 16,
    lensFlareEnabled: true,
    cloudShadowsEnabled: true,
    tireSprayEnabled: true,
    renderScale: 1.0,
  },
  ultra: {
    preset: 'ultra',
    shadowResolution: 4096,
    shadowCascades: 3,
    shadowDistance: 300,
    headlightShadows: true,
    streetLightPoolSize: 6,
    contactShadows: true,
    ssrEnabled: true,
    gtaoEnabled: true,
    antiAliasing: 'traa',
    bloomStrength: 0.52,
    motionBlurEnabled: true,
    dofEnabled: false,
    dofFocusDistance: 16,
    lensFlareEnabled: true,
    cloudShadowsEnabled: true,
    tireSprayEnabled: true,
    renderScale: 1.0,
  },
};

export const DEFAULT_GRAPHICS_SETTINGS: GraphicsSettings = GRAPHICS_PRESETS.ultra;

const VALID_GRAPHICS_PRESETS = new Set<GraphicsPreset>(['low', 'medium', 'high', 'ultra']);
const VALID_AA_MODES = new Set<AntiAliasingMode>(['traa', 'fxaa', 'off']);

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

function clampShadowResolution(value: unknown, fallback: 1024 | 2048 | 4096): 1024 | 2048 | 4096 {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  if (value <= 1536) return 1024;
  if (value <= 3072) return 2048;
  return 4096;
}

function clampShadowCascades(value: unknown, fallback: 1 | 2 | 3): 1 | 2 | 3 {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  const rounded = Math.max(1, Math.min(3, Math.round(value)));
  return rounded as 1 | 2 | 3;
}

function sanitizeBool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

export function sanitizeGraphicsSettings(raw: unknown): GraphicsSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_GRAPHICS_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  const preset: GraphicsPreset =
    typeof obj.preset === 'string' && VALID_GRAPHICS_PRESETS.has(obj.preset as GraphicsPreset)
      ? (obj.preset as GraphicsPreset)
      : DEFAULT_GRAPHICS_SETTINGS.preset;
  const antiAliasing: AntiAliasingMode =
    typeof obj.antiAliasing === 'string' && VALID_AA_MODES.has(obj.antiAliasing as AntiAliasingMode)
      ? (obj.antiAliasing as AntiAliasingMode)
      : DEFAULT_GRAPHICS_SETTINGS.antiAliasing;

  return {
    preset,
    shadowResolution: clampShadowResolution(
      obj.shadowResolution,
      DEFAULT_GRAPHICS_SETTINGS.shadowResolution,
    ),
    shadowCascades: clampShadowCascades(
      obj.shadowCascades,
      DEFAULT_GRAPHICS_SETTINGS.shadowCascades,
    ),
    shadowDistance: clampNumber(
      obj.shadowDistance,
      80,
      350,
      DEFAULT_GRAPHICS_SETTINGS.shadowDistance,
    ),
    headlightShadows: sanitizeBool(obj.headlightShadows, DEFAULT_GRAPHICS_SETTINGS.headlightShadows),
    streetLightPoolSize: Math.round(
      clampNumber(obj.streetLightPoolSize, 0, 6, DEFAULT_GRAPHICS_SETTINGS.streetLightPoolSize),
    ),
    contactShadows: sanitizeBool(obj.contactShadows, DEFAULT_GRAPHICS_SETTINGS.contactShadows),
    ssrEnabled: sanitizeBool(obj.ssrEnabled, DEFAULT_GRAPHICS_SETTINGS.ssrEnabled),
    gtaoEnabled: sanitizeBool(obj.gtaoEnabled, DEFAULT_GRAPHICS_SETTINGS.gtaoEnabled),
    antiAliasing,
    bloomStrength: clampNumber(obj.bloomStrength, 0, 1.2, DEFAULT_GRAPHICS_SETTINGS.bloomStrength),
    motionBlurEnabled: sanitizeBool(
      obj.motionBlurEnabled,
      DEFAULT_GRAPHICS_SETTINGS.motionBlurEnabled,
    ),
    dofEnabled: sanitizeBool(obj.dofEnabled, DEFAULT_GRAPHICS_SETTINGS.dofEnabled),
    dofFocusDistance: clampNumber(
      obj.dofFocusDistance,
      3,
      120,
      DEFAULT_GRAPHICS_SETTINGS.dofFocusDistance,
    ),
    lensFlareEnabled: sanitizeBool(obj.lensFlareEnabled, DEFAULT_GRAPHICS_SETTINGS.lensFlareEnabled),
    cloudShadowsEnabled: sanitizeBool(
      obj.cloudShadowsEnabled,
      DEFAULT_GRAPHICS_SETTINGS.cloudShadowsEnabled,
    ),
    tireSprayEnabled: sanitizeBool(obj.tireSprayEnabled, DEFAULT_GRAPHICS_SETTINGS.tireSprayEnabled),
    renderScale: clampNumber(obj.renderScale, 0.75, 2.0, DEFAULT_GRAPHICS_SETTINGS.renderScale),
  };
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

export function loadGraphicsSettings(): GraphicsSettings {
  const storage = getSafeStorage();
  if (!storage) {
    return { ...DEFAULT_GRAPHICS_SETTINGS };
  }
  try {
    const raw = storage.getItem(GRAPHICS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_GRAPHICS_SETTINGS };
    const parsed: unknown = JSON.parse(raw);
    return sanitizeGraphicsSettings(parsed);
  } catch {
    return { ...DEFAULT_GRAPHICS_SETTINGS };
  }
}

export function saveGraphicsSettings(settings: GraphicsSettings): void {
  const storage = getSafeStorage();
  if (!storage) return;
  try {
    const sanitized = sanitizeGraphicsSettings(settings);
    storage.setItem(GRAPHICS_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota or restricted-context errors
  }
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface SpawnedVehicleSnapshot {
  id: string;
  type: VehicleType;
  label: string;
  position: Vec3;
  yaw: number;
  colorIndex?: number;
}

export interface EntitySummary {
  id: string;
  kind: 'vehicle';
  type: VehicleType;
  label: string;
  position: Vec3;
  yaw: number;
  isHero?: boolean;
  isActive?: boolean;
}

export interface CollectibleSummary {
  id: string;
  title: string;
  districtLabel: string;
  collected: boolean;
}

export interface CollectibleState {
  collected: number;
  total: number;
  jackpotEarned: boolean;
  rewardEachPhp: number;
  jackpotPhp: number;
}

export interface SpeedTrapSummary {
  id: string;
  label: string;
  districtLabel: string;
  bestKmh: number;
  stars: 0 | 1 | 2 | 3;
  tier1Kmh: number;
  tier2Kmh: number;
  tier3Kmh: number;
}

export interface SpeedTrapState {
  earnedStars: number;
  totalStars: number;
  bestOverallKmh: number;
  trapsCleared: number;
  flashTimer: number;
  bannerTimer: number;
  lastTrapLabel: string | null;
  lastSpeedKmh: number;
  lastStars: 0 | 1 | 2 | 3;
  lastBonusPhp: number;
  lastIsNewBest: boolean;
}

export type MinimapBlip = {
  id: string;
  x: number;
  z: number;
  yaw: number;
  kind:
    | 'vehicle'
    | 'traffic'
    | 'landmark'
    | 'police'
    | 'heli'
    | 'checkpoint'
    | 'mission_start'
    | 'collectible'
    | 'boat'
    | 'repair'
    | 'buoy'
    | 'racer'
    | 'race_gate'
    | 'speed_trap';
  vehicleType?: VehicleType;
  color?: string;
  label?: string;
};

export type MissionStatus = 'idle' | 'active' | 'completed' | 'failed';

export interface MissionSummary {
  id: string;
  title: string;
  subtitle: string;
  district: DistrictId;
  rewardPhp: number;
  timeLimitSec: number;
  recommendedVehicle: VehicleType;
  completed: boolean;
  bestTimeSec: number | null;
}

export interface MissionState {
  status: MissionStatus;
  activeMissionId: string | null;
  activeTitle: string | null;
  checkpointIndex: number;
  checkpointTotal: number;
  checkpointLabel: string | null;
  distanceToCheckpoint: number;
  timeRemainingSec: number;
  lastRewardPhp: number;
  lastResultTitle: string | null;
  resultBannerTimer: number;
}

export interface ProgressState {
  cashPhp: number;
  completedMissionIds: string[];
  bestTimesSec: Record<string, number>;
  totalDistanceKm: number;
  totalMissionsCompleted: number;
}

export type RaceStatus = 'idle' | 'countdown' | 'racing' | 'finished';

export type RaceMode = 'car' | 'boat';

export interface RaceSummary {
  id: string;
  title: string;
  mode: RaceMode;
  laps: number;
  prize1stPhp: number;
  prize2ndPhp: number;
  prize3rdPhp: number;
  bestTimeSec: number | null;
  wins: number;
  bestLapSec: number | null;
  hasGhost: boolean;
}

export interface RaceState {
  status: RaceStatus;
  activeRaceId: string | null;
  activeTitle: string | null;
  mode: RaceMode;
  countdownSec: number;
  lastCountdownBeep: number;
  lap: number;
  totalLaps: number;
  gateIndex: number;
  totalGates: number;
  position: number;
  totalRacers: number;
  elapsedSec: number;
  distanceToGate: number;
  finishPosition: number | null;
  lastPrizePhp: number;
  resultBannerTimer: number;
  lastSplitDeltaSec: number | null;
  lastSplitDeltaTimer: number;
  ghostActive: boolean;
  bestLapSec: number | null;
}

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

export type RadioStationId =
  | 'off'
  | 'baywalk_lofi'
  | 'bgc_synth'
  | 'poblacion_funk'
  | 'manila_ambient';

export interface RadioState {
  stationId: RadioStationId;
  freq: string;
  name: string;
  trackTitle: string;
  volume: number;
  isPlaying: boolean;
}

export type PhotoFilter = 'none' | 'sunset_gold' | 'noir' | 'neon_cyber' | 'tropical_film';

export interface PhotoModeState {
  active: boolean;
  filter: PhotoFilter;
  fov: number;
  dofEnabled: boolean;
  dofFocusDistance: number;
  hideHud: boolean;
  vignette: number;
}

export const DEFAULT_PHOTO_MODE: PhotoModeState = {
  active: false,
  filter: 'none',
  fov: 50,
  dofEnabled: false,
  dofFocusDistance: 14,
  hideHud: false,
  vignette: 0.2,
};

export interface WorldSnapshot {
  version: 1;
  name: string;
  seed: number;
  savedAt: string;
  timeOfDay: number;
  weather: WeatherPreset;
  rainIntensity: number;
  playerPosition: Vec3;
  playerYaw: number;
  spawnedVehicles: SpawnedVehicleSnapshot[];
}

export type EngineCommand =
  | {
      type: 'SPAWN_VEHICLE';
      vehicleType: VehicleType;
      position?: Vec3;
      yaw?: number;
      label?: string;
      id?: string;
      colorIndex?: number;
    }
  | {
      type: 'REMOVE_ENTITY';
      id: string;
    }
  | {
      type: 'SET_WEATHER';
      weather: WeatherPreset;
      rainIntensity?: number;
    }
  | {
      type: 'SET_RAIN_INTENSITY';
      rainIntensity: number;
    }
  | {
      type: 'SET_TIME_OF_DAY';
      timeOfDay: number;
    }
  | {
      type: 'SET_GAME_MODE';
      mode: GameMode;
    }
  | {
      type: 'SET_SIM_PAUSED';
      paused: boolean;
    }
  | {
      type: 'TELEPORT_PLAYER';
      position: Vec3;
      yaw?: number;
      label?: string;
    }
  | {
      type: 'FOCUS_ENTITY';
      id: string;
    }
  | {
      type: 'CYCLE_CAMERA';
    }
  | {
      type: 'SET_MUTED';
      muted: boolean;
    }
  | {
      type: 'HONK_HORN';
    }
  | {
      type: 'FLIP_VEHICLE';
    }
  | {
      type: 'TOGGLE_SUNGLASSES';
      wearing?: boolean;
    }
  | {
      type: 'IMPORT_SNAPSHOT';
      snapshot: WorldSnapshot;
    }
  | {
      type: 'RESET_WORLD';
    }
  | {
      type: 'SET_GRAPHICS_PRESET';
      preset: GraphicsPreset;
    }
  | {
      type: 'SET_GRAPHICS_SETTINGS';
      settings: Partial<GraphicsSettings>;
    }
  | {
      type: 'SET_WANTED_LEVEL';
      stars: 0 | 1 | 2 | 3 | 4 | 5;
    }
  | {
      type: 'ADD_WANTED_HEAT';
      amount: number;
      reason?: string;
    }
  | {
      type: 'CLEAR_WANTED';
    }
  | {
      type: 'RESET_PROPS';
    }
  | {
      type: 'START_MISSION';
      missionId: string;
    }
  | {
      type: 'ABANDON_MISSION';
    }
  | {
      type: 'RESET_PROGRESS';
    }
  | {
      type: 'SET_RADIO_STATION';
      stationId: RadioStationId;
    }
  | {
      type: 'CYCLE_RADIO_STATION';
      dir?: 1 | -1;
    }
  | {
      type: 'SET_RADIO_VOLUME';
      volume: number;
    }
  | {
      type: 'SET_PHOTO_MODE';
      active: boolean;
    }
  | {
      type: 'UPDATE_PHOTO_SETTINGS';
      settings: Partial<PhotoModeState>;
    }
  | {
      type: 'TAKE_SCREENSHOT';
    }
  | {
      type: 'REPAIR_VEHICLE';
    }
  | {
      type: 'BOARD_BOAT';
      boatId?: string;
    }
  | {
      type: 'SET_VEHICLE_PAINT';
      vehicleType: VehicleType;
      paintId: VehiclePaintId;
    }
  | {
      type: 'SET_VEHICLE_FINISH';
      vehicleType: VehicleType;
      finish: VehicleFinish;
    }
  | {
      type: 'SET_VEHICLE_UNDERGLOW';
      vehicleType: VehicleType;
      underglow: UnderglowColor;
    }
  | {
      type: 'UPGRADE_VEHICLE_TUNING';
      vehicleType: VehicleType;
      stat: 'engineLevel' | 'gripLevel' | 'boostLevel';
    }
  | {
      type: 'RESET_VEHICLE_CUSTOM';
      vehicleType: VehicleType;
    }
  | {
      type: 'START_RACE';
      raceId: string;
    }
  | {
      type: 'ABANDON_RACE';
    }
  | {
      type: 'RESET_ACHIEVEMENTS';
    }
  | {
      type: 'RESET_COLLECTIBLES';
    }
  | {
      type: 'LAUNCH_FIREWORKS';
    }
  | {
      type: 'RESET_SPEED_TRAPS';
    };

export interface CommandRecord {
  seq: number;
  timestamp: number;
  command: EngineCommand;
  undoCommand?: EngineCommand;
  summary: string;
}

export const DISTRICT_LABELS: Record<DistrictId, string> = {
  baywalk: 'ROXAS BAYWALK',
  cbd: 'MAYNILA CBD',
  oldtown: 'INTRAMUROS & POBLACION',
  skyway: 'METRO SKYWAY',
  port_cove: 'NORTH HARBOR & COVE',
};

export const WEATHER_LABELS: Record<WeatherPreset, string> = {
  sunny: 'Tropical Sun',
  sunset: 'Manila Bay Sunset',
  monsoon: 'Monsoon Storm',
  night_neon: 'Neon Night',
};

export const VEHICLE_LABELS: Record<VehicleType, string> = {
  jeepney: 'Ornate Jeepney',
  tricycle: 'TODA Tricycle',
  sportscar: 'Coastal GT',
  police: 'PNP Patrol Cruiser',
};

export const TELEPORT_PRESETS: Array<{
  id: string;
  label: string;
  district: DistrictId;
  position: Vec3;
  yaw: number;
}> = [
  {
    id: 'baywalk',
    label: 'Roxas Baywalk',
    district: 'baywalk',
    position: { x: -152, y: 1.2, z: 18 },
    yaw: Math.PI * 0.48,
  },
  {
    id: 'pier',
    label: 'Sunset Pier & Eye',
    district: 'baywalk',
    position: { x: -188, y: 1.6, z: 4 },
    yaw: Math.PI * 0.5,
  },
  {
    id: 'cbd',
    label: 'BGC / Makati CBD',
    district: 'cbd',
    position: { x: 70, y: 1.2, z: -110 },
    yaw: -Math.PI * 0.25,
  },
  {
    id: 'skyway',
    label: 'Skyway Jump Ramp',
    district: 'cbd',
    position: { x: -30, y: 1.2, z: -120 },
    yaw: Math.PI * 0.5,
  },
  {
    id: 'oldtown',
    label: 'Old Town & Market',
    district: 'oldtown',
    position: { x: 20, y: 1.2, z: 24 },
    yaw: 0,
  },
  {
    id: 'elevated_skyway',
    label: 'Elevated Skyway',
    district: 'skyway',
    position: { x: 170, y: 10.8, z: -120 },
    yaw: Math.PI,
  },
  {
    id: 'pasig_bridge',
    label: 'Pasig Cable Bridge',
    district: 'port_cove',
    position: { x: -30, y: 2.0, z: -245 },
    yaw: Math.PI,
  },
  {
    id: 'port_yard',
    label: 'Port Container Yard',
    district: 'port_cove',
    position: { x: 45, y: 1.4, z: -335 },
    yaw: -Math.PI * 0.5,
  },
  {
    id: 'tropical_cove',
    label: 'Tropical Cove',
    district: 'port_cove',
    position: { x: -138, y: 1.4, z: -352 },
    yaw: -Math.PI * 0.35,
  },
];
