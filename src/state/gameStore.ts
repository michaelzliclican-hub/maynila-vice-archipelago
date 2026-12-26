import { create } from 'zustand';
import { CommandBus } from '@/engine/CommandBus';
import {
  DEFAULT_PHOTO_MODE,
  GRAPHICS_PRESETS,
  loadGraphicsSettings,
  sanitizeGraphicsSettings,
  type AchievementSummary,
  type AchievementToast,
  type CameraPreset,
  type CollectibleState,
  type CollectibleSummary,
  type CommandRecord,
  type DistrictId,
  type EngineCommand,
  type EntitySummary,
  type GameMode,
  type GarageState,
  type GraphicsSettings,
  type MinimapBlip,
  type MissionState,
  type MissionSummary,
  type PhotoModeState,
  type ProgressState,
  type RaceState,
  type RaceSummary,
  type RadioState,
  type RendererBackend,
  type SpeedTrapState,
  type SpeedTrapSummary,
  type StuntComboState,
  type StuntStatsState,
  type Vec3,
  type VehicleGarageEntry,
  type VehicleType,
  type WantedState,
  type WeatherPreset,
  type WorldSnapshot,
} from '@/engine/types';

function createDefaultGarageEntry(): VehicleGarageEntry {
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

function createDefaultGarageState(): GarageState {
  return {
    byType: {
      jeepney: createDefaultGarageEntry(),
      tricycle: createDefaultGarageEntry(),
      sportscar: createDefaultGarageEntry(),
      police: createDefaultGarageEntry(),
    },
  };
}

export const commandBus = new CommandBus();

export interface GameUIState {
  initialized: boolean;
  loadingStage: string;
  errorMessage: string | null;
  rendererBackend: RendererBackend;
  fps: number;
  gameMode: GameMode;
  simPaused: boolean;
  timeOfDay: number;
  weather: WeatherPreset;
  rainIntensity: number;
  district: DistrictId;
  speedKmh: number;
  inVehicle: boolean;
  activeVehicleId: string | null;
  activeVehicleType: VehicleType | null;
  activeVehicleLabel: string | null;
  nearbyVehicleLabel: string | null;
  isVehicleFlipped: boolean;
  vehicleIntegrity: number;
  damageStage: 'pristine' | 'scratched' | 'cracked' | 'critical';
  inBoat: boolean;
  activeBoatLabel: string | null;
  nearbyBoatLabel: string | null;
  nearRepairBay: boolean;
  repairCostPhp: number;
  cameraPreset: CameraPreset;
  wearingSunglasses: boolean;
  muted: boolean;
  playerPos: Vec3;
  playerYaw: number;
  trafficBlips: MinimapBlip[];
  vehicleBlips: MinimapBlip[];
  policeBlips: MinimapBlip[];
  missionBlips: MinimapBlip[];
  boatBlips: MinimapBlip[];
  repairBayBlips: MinimapBlip[];
  buoyBlips: MinimapBlip[];
  raceBlips: MinimapBlip[];
  garage: GarageState;
  stuntCombo: StuntComboState;
  stuntStats: StuntStatsState;
  mission: MissionState;
  missionSummaries: MissionSummary[];
  race: RaceState;
  raceSummaries: RaceSummary[];
  achievements: AchievementSummary[];
  achievementToast: AchievementToast | null;
  collectibles: CollectibleState;
  collectibleList: CollectibleSummary[];
  speedTraps: SpeedTrapState;
  speedTrapList: SpeedTrapSummary[];
  progress: ProgressState;
  radio: RadioState;
  photoMode: PhotoModeState;
  wanted: WantedState;
  pedestrianCount: number;
  propsBroken: number;
  entities: EntitySummary[];
  commandHistory: CommandRecord[];
  toastMessage: string | null;
  studioOpen: boolean;
  graphics: GraphicsSettings;

  dispatch: (cmd: EngineCommand) => void;
  undo: () => void;
  setStudioOpen: (open: boolean) => void;
  toggleStudioOpen: () => void;
  showToast: (msg: string) => void;
  updateFromEngine: (partial: Partial<GameUIState>) => void;
  getSnapshot: (() => WorldSnapshot) | null;
  setSnapshotGetter: (fn: (() => WorldSnapshot) | null) => void;
}

let toastTimer: ReturnType<typeof setTimeout> | null = null;

export const useGameStore = create<GameUIState>((set, get) => ({
  initialized: false,
  loadingStage: 'Initializing WebGPU & Rapier3D physics...',
  errorMessage: null,
  rendererBackend: 'webgpu',
  fps: 60,
  gameMode: 'play',
  simPaused: false,
  timeOfDay: 17.6,
  weather: 'sunset',
  rainIntensity: 0,
  district: 'baywalk',
  speedKmh: 0,
  inVehicle: false,
  activeVehicleId: null,
  activeVehicleType: null,
  activeVehicleLabel: null,
  nearbyVehicleLabel: null,
  isVehicleFlipped: false,
  vehicleIntegrity: 100,
  damageStage: 'pristine',
  inBoat: false,
  activeBoatLabel: null,
  nearbyBoatLabel: null,
  nearRepairBay: false,
  repairCostPhp: 500,
  cameraPreset: 'chase',
  wearingSunglasses: true,
  muted: false,
  playerPos: { x: -152, y: 1, z: 18 },
  playerYaw: Math.PI * 0.48,
  trafficBlips: [],
  vehicleBlips: [],
  policeBlips: [],
  missionBlips: [],
  boatBlips: [],
  repairBayBlips: [],
  buoyBlips: [],
  raceBlips: [],
  garage: createDefaultGarageState(),
  stuntCombo: {
    active: false,
    kind: null,
    label: null,
    score: 0,
    multiplier: 1,
    bankTimerRatio: 0,
    lastBankedCash: 0,
    lastBankedLabel: null,
    resultBannerTimer: 0,
    busted: false,
  },
  stuntStats: {
    bestComboScore: 0,
    bestAirTimeSec: 0,
    totalStuntCashPhp: 0,
    buoysCleared: 0,
  },
  mission: {
    status: 'idle',
    activeMissionId: null,
    activeTitle: null,
    checkpointIndex: 0,
    checkpointTotal: 0,
    checkpointLabel: null,
    distanceToCheckpoint: 0,
    timeRemainingSec: 0,
    lastRewardPhp: 0,
    lastResultTitle: null,
    resultBannerTimer: 0,
  },
  missionSummaries: [],
  race: {
    status: 'idle',
    activeRaceId: null,
    activeTitle: null,
    mode: 'car',
    countdownSec: 0,
    lastCountdownBeep: 0,
    lap: 1,
    totalLaps: 1,
    gateIndex: 0,
    totalGates: 0,
    position: 1,
    totalRacers: 4,
    elapsedSec: 0,
    distanceToGate: 0,
    finishPosition: null,
    lastPrizePhp: 0,
    resultBannerTimer: 0,
    lastSplitDeltaSec: null,
    lastSplitDeltaTimer: 0,
    ghostActive: false,
    bestLapSec: null,
  },
  raceSummaries: [],
  achievements: [],
  achievementToast: null,
  collectibles: {
    collected: 0,
    total: 15,
    jackpotEarned: false,
    rewardEachPhp: 1000,
    jackpotPhp: 25000,
  },
  collectibleList: [],
  speedTraps: {
    earnedStars: 0,
    totalStars: 18,
    bestOverallKmh: 0,
    trapsCleared: 0,
    flashTimer: 0,
    bannerTimer: 0,
    lastTrapLabel: null,
    lastSpeedKmh: 0,
    lastStars: 0,
    lastBonusPhp: 0,
    lastIsNewBest: false,
  },
  speedTrapList: [],
  progress: {
    cashPhp: 0,
    completedMissionIds: [],
    bestTimesSec: {},
    totalDistanceKm: 0,
    totalMissionsCompleted: 0,
  },
  radio: {
    stationId: 'off',
    freq: 'OFF',
    name: 'Radio Off',
    trackTitle: 'Manila Bay Live',
    volume: 0.55,
    isPlaying: false,
  },
  photoMode: { ...DEFAULT_PHOTO_MODE },
  wanted: {
    stars: 0,
    heat: 0,
    status: 'clear',
    evadeProgress: 0,
    activeUnits: 0,
    hasRoadblock: false,
    hasHelicopter: false,
  },
  pedestrianCount: 0,
  propsBroken: 0,
  entities: [],
  commandHistory: [],
  toastMessage: null,
  studioOpen: false,
  graphics: loadGraphicsSettings(),
  getSnapshot: null,

  dispatch: (cmd) => {
    if (cmd.type === 'SET_GRAPHICS_PRESET') {
      const next = GRAPHICS_PRESETS[cmd.preset] ?? GRAPHICS_PRESETS.ultra;
      set({ graphics: { ...next } });
    } else if (cmd.type === 'SET_GRAPHICS_SETTINGS') {
      const merged = sanitizeGraphicsSettings({ ...get().graphics, ...cmd.settings });
      set({ graphics: merged });
    } else if (cmd.type === 'SET_PHOTO_MODE') {
      set({ photoMode: { ...get().photoMode, active: cmd.active } });
    } else if (cmd.type === 'UPDATE_PHOTO_SETTINGS') {
      set({ photoMode: { ...get().photoMode, ...cmd.settings } });
    } else if (cmd.type === 'SET_RADIO_VOLUME') {
      const clamped = Math.max(0, Math.min(1, cmd.volume));
      set({ radio: { ...get().radio, volume: clamped } });
    }
    commandBus.dispatch(cmd);
    set({ commandHistory: commandBus.getHistory(12) });
  },

  undo: () => {
    const undone = commandBus.undoLast();
    if (undone) {
      get().showToast(`Undid: ${undone.summary}`);
      set({ commandHistory: commandBus.getHistory(12) });
    }
  },

  setStudioOpen: (open) => {
    set({ studioOpen: open });
  },

  toggleStudioOpen: () => {
    const next = !get().studioOpen;
    set({ studioOpen: next });
    if (!next && get().gameMode === 'studio') {
      commandBus.dispatch({ type: 'SET_GAME_MODE', mode: 'play' });
    }
  },

  showToast: (msg) => {
    if (toastTimer) clearTimeout(toastTimer);
    set({ toastMessage: msg });
    toastTimer = setTimeout(() => {
      set({ toastMessage: null });
      toastTimer = null;
    }, 2600);
  },

  updateFromEngine: (partial) => set(partial),

  setSnapshotGetter: (fn) => set({ getSnapshot: fn }),
}));
