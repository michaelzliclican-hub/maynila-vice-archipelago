import { create } from 'zustand';
import { CommandBus } from '@/engine/CommandBus';
import type {
  CameraPreset,
  CommandRecord,
  DistrictId,
  EngineCommand,
  EntitySummary,
  GameMode,
  MinimapBlip,
  RendererBackend,
  Vec3,
  VehicleType,
  WeatherPreset,
  WorldSnapshot,
} from '@/engine/types';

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
  cameraPreset: CameraPreset;
  wearingSunglasses: boolean;
  muted: boolean;
  playerPos: Vec3;
  playerYaw: number;
  trafficBlips: MinimapBlip[];
  vehicleBlips: MinimapBlip[];
  entities: EntitySummary[];
  commandHistory: CommandRecord[];
  toastMessage: string | null;
  studioOpen: boolean;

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
  cameraPreset: 'chase',
  wearingSunglasses: true,
  muted: false,
  playerPos: { x: -152, y: 1, z: 18 },
  playerYaw: Math.PI * 0.48,
  trafficBlips: [],
  vehicleBlips: [],
  entities: [],
  commandHistory: [],
  toastMessage: null,
  studioOpen: false,
  getSnapshot: null,

  dispatch: (cmd) => {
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
