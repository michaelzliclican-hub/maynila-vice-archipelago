export type DistrictId = 'baywalk' | 'cbd' | 'oldtown';

export type VehicleType = 'jeepney' | 'tricycle' | 'sportscar';

export type WeatherPreset = 'sunny' | 'sunset' | 'monsoon' | 'night_neon';

export type GameMode = 'play' | 'studio';

export type CameraPreset = 'chase' | 'far' | 'hood' | 'orbit';

export type RendererBackend = 'webgpu' | 'webgl2' | 'webgl';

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

export interface MinimapBlip {
  id: string;
  x: number;
  z: number;
  yaw: number;
  kind: 'vehicle' | 'traffic' | 'landmark';
  vehicleType?: VehicleType;
  color?: string;
  label?: string;
}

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
    position: { x: 45, y: 1.2, z: -135 },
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
];
