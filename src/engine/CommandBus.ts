import type {
  CommandRecord,
  EngineCommand,
  VehicleType,
  WeatherPreset,
  WorldSnapshot,
} from './types';

export type CommandHandler = (
  cmd: EngineCommand,
) => { undo?: EngineCommand; summary?: string } | void;

const VALID_VEHICLE_TYPES = new Set<VehicleType>(['jeepney', 'tricycle', 'sportscar', 'police']);
const VALID_WEATHERS = new Set<WeatherPreset>(['sunny', 'sunset', 'monsoon', 'night_neon']);
const MAX_HISTORY = 200;

function formatSummary(cmd: EngineCommand): string {
  switch (cmd.type) {
    case 'SPAWN_VEHICLE':
      return `Spawn ${cmd.label ?? cmd.vehicleType}`;
    case 'REMOVE_ENTITY':
      return `Remove entity ${cmd.id}`;
    case 'SET_WEATHER':
      return `Weather → ${cmd.weather}`;
    case 'SET_RAIN_INTENSITY':
      return `Rain → ${Math.round(cmd.rainIntensity * 100)}%`;
    case 'SET_TIME_OF_DAY':
      return `Time → ${cmd.timeOfDay.toFixed(1)}h`;
    case 'SET_GAME_MODE':
      return `Mode → ${cmd.mode}`;
    case 'SET_SIM_PAUSED':
      return cmd.paused ? 'Simulation paused' : 'Simulation resumed';
    case 'TELEPORT_PLAYER':
      return `Teleport → ${cmd.label ?? `${Math.round(cmd.position.x)}, ${Math.round(cmd.position.z)}`}`;
    case 'FOCUS_ENTITY':
      return `Focus ${cmd.id}`;
    case 'CYCLE_CAMERA':
      return 'Cycle camera';
    case 'SET_MUTED':
      return cmd.muted ? 'Audio muted' : 'Audio unmuted';
    case 'HONK_HORN':
      return 'Horn';
    case 'FLIP_VEHICLE':
      return 'Recover vehicle';
    case 'TOGGLE_SUNGLASSES':
      return 'Toggle sunglasses';
    case 'IMPORT_SNAPSHOT':
      return `Import snapshot (${cmd.snapshot.spawnedVehicles.length} vehicles)`;
    case 'RESET_WORLD':
      return 'Reset world';
    case 'SET_GRAPHICS_PRESET':
      return `Graphics → ${cmd.preset === 'ultra' ? 'Ultra-Max' : cmd.preset.toUpperCase()}`;
    case 'SET_GRAPHICS_SETTINGS': {
      const keys = Object.keys(cmd.settings);
      return keys.length === 1
        ? `Graphics → ${keys[0]}`
        : `Graphics settings (${keys.length} updated)`;
    }
    case 'SET_WANTED_LEVEL':
      return cmd.stars === 0 ? 'Wanted cleared (0★)' : `Wanted → ${cmd.stars}★`;
    case 'ADD_WANTED_HEAT':
      return `Wanted heat +${Math.round(cmd.amount)}${cmd.reason ? ` (${cmd.reason})` : ''}`;
    case 'CLEAR_WANTED':
      return 'Wanted cleared';
    case 'RESET_PROPS':
      return 'Street props restored';
    case 'START_MISSION':
      return `Start mission → ${cmd.missionId}`;
    case 'ABANDON_MISSION':
      return 'Abandon mission';
    case 'RESET_PROGRESS':
      return 'Reset progression';
    case 'SET_RADIO_STATION':
      return `Radio → ${cmd.stationId}`;
    case 'CYCLE_RADIO_STATION':
      return cmd.dir === -1 ? 'Radio prev station' : 'Radio next station';
    case 'SET_RADIO_VOLUME':
      return `Radio volume → ${Math.round(cmd.volume * 100)}%`;
    case 'SET_PHOTO_MODE':
      return cmd.active ? 'Photo Mode entered' : 'Photo Mode exited';
    case 'UPDATE_PHOTO_SETTINGS': {
      const keys = Object.keys(cmd.settings);
      return keys.length === 1
        ? `Photo → ${keys[0]}`
        : `Photo settings (${keys.length} updated)`;
    }
    case 'TAKE_SCREENSHOT':
      return 'Capture PNG screenshot';
    case 'REPAIR_VEHICLE':
      return 'Repair active vehicle';
    case 'BOARD_BOAT':
      return cmd.boatId ? `Board boat → ${cmd.boatId}` : 'Board nearest boat';
    case 'SET_VEHICLE_PAINT':
      return `Paint ${cmd.vehicleType} → ${cmd.paintId}`;
    case 'SET_VEHICLE_FINISH':
      return `Finish ${cmd.vehicleType} → ${cmd.finish}`;
    case 'SET_VEHICLE_UNDERGLOW':
      return `Underglow ${cmd.vehicleType} → ${cmd.underglow}`;
    case 'UPGRADE_VEHICLE_TUNING':
      return `Upgrade ${cmd.vehicleType} → ${cmd.stat}`;
    case 'RESET_VEHICLE_CUSTOM':
      return `Reset ${cmd.vehicleType} to stock`;
    case 'START_RACE':
      return `Start race → ${cmd.raceId}`;
    case 'ABANDON_RACE':
      return 'Abandon race';
    case 'RESET_ACHIEVEMENTS':
      return 'Reset achievements';
    case 'RESET_COLLECTIBLES':
      return 'Reset collectibles';
    case 'LAUNCH_FIREWORKS':
      return 'Launch pier fireworks';
    case 'RESET_SPEED_TRAPS':
      return 'Reset speed traps';
  }
}

export class CommandBus {
  private handler: CommandHandler | null = null;
  private listeners = new Set<(record: CommandRecord) => void>();
  private history: CommandRecord[] = [];
  private seq = 0;

  setHandler(handler: CommandHandler | null): void {
    this.handler = handler;
  }

  subscribe(listener: (record: CommandRecord) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  dispatch(command: EngineCommand, options?: { recordHistory?: boolean }): CommandRecord {
    const recordHistory = options?.recordHistory ?? true;
    const result = this.handler ? this.handler(command) : undefined;

    const record: CommandRecord = {
      seq: ++this.seq,
      timestamp: Date.now(),
      command,
      undoCommand: result?.undo,
      summary: result?.summary ?? formatSummary(command),
    };

    if (recordHistory) {
      this.history.push(record);
      if (this.history.length > MAX_HISTORY) {
        this.history.shift();
      }
    }

    for (const listener of this.listeners) {
      listener(record);
    }

    return record;
  }

  undoLast(): CommandRecord | null {
    for (let i = this.history.length - 1; i >= 0; i--) {
      const candidate = this.history[i];
      if (candidate.undoCommand) {
        this.history.splice(i, 1);
        return this.dispatch(candidate.undoCommand, { recordHistory: false });
      }
    }
    return null;
  }

  getHistory(limit = 20): CommandRecord[] {
    return this.history.slice(-limit).reverse();
  }

  clearHistory(): void {
    this.history = [];
  }
}

export function serializeSnapshot(snapshot: WorldSnapshot): string {
  return JSON.stringify(snapshot, null, 2);
}

function isFiniteVec3(value: unknown): value is { x: number; y: number; z: number } {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.x === 'number' &&
    Number.isFinite(v.x) &&
    typeof v.y === 'number' &&
    Number.isFinite(v.y) &&
    typeof v.z === 'number' &&
    Number.isFinite(v.z)
  );
}

export function parseSnapshot(raw: string): WorldSnapshot {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (err) {
    throw new Error(`Invalid JSON snapshot: ${(err as Error).message}`);
  }

  if (!data || typeof data !== 'object') {
    throw new Error('Snapshot must be a JSON object.');
  }

  const obj = data as Record<string, unknown>;
  if (obj.version !== 1) {
    throw new Error(`Unsupported snapshot version: ${String(obj.version)}`);
  }

  const weather = obj.weather as WeatherPreset;
  if (!VALID_WEATHERS.has(weather)) {
    throw new Error(`Invalid weather preset: ${String(obj.weather)}`);
  }

  const timeOfDay =
    typeof obj.timeOfDay === 'number' && Number.isFinite(obj.timeOfDay)
      ? ((obj.timeOfDay % 24) + 24) % 24
      : 17.6;

  const rainIntensity =
    typeof obj.rainIntensity === 'number' && Number.isFinite(obj.rainIntensity)
      ? Math.max(0, Math.min(1, obj.rainIntensity))
      : 0;

  if (!isFiniteVec3(obj.playerPosition)) {
    throw new Error('Snapshot missing valid playerPosition.');
  }

  const vehiclesRaw = Array.isArray(obj.spawnedVehicles) ? obj.spawnedVehicles : [];
  const spawnedVehicles = vehiclesRaw.map((item, index) => {
    if (!item || typeof item !== 'object') {
      throw new Error(`Vehicle entry ${index} must be an object.`);
    }
    const v = item as Record<string, unknown>;
    const type = v.type as VehicleType;
    if (!VALID_VEHICLE_TYPES.has(type)) {
      throw new Error(`Invalid vehicle type at index ${index}: ${String(v.type)}`);
    }
    if (!isFiniteVec3(v.position)) {
      throw new Error(`Invalid vehicle position at index ${index}.`);
    }
    return {
      id: typeof v.id === 'string' && v.id.length > 0 ? v.id : `veh-${index}`,
      type,
      label: typeof v.label === 'string' && v.label.length > 0 ? v.label : type,
      position: v.position,
      yaw: typeof v.yaw === 'number' && Number.isFinite(v.yaw) ? v.yaw : 0,
      colorIndex: typeof v.colorIndex === 'number' ? v.colorIndex : undefined,
    };
  });

  return {
    version: 1,
    name: typeof obj.name === 'string' ? obj.name : 'Maynila Snapshot',
    seed: typeof obj.seed === 'number' && Number.isFinite(obj.seed) ? obj.seed : 2026,
    savedAt: typeof obj.savedAt === 'string' ? obj.savedAt : new Date().toISOString(),
    timeOfDay,
    weather,
    rainIntensity,
    playerPosition: obj.playerPosition,
    playerYaw: typeof obj.playerYaw === 'number' && Number.isFinite(obj.playerYaw) ? obj.playerYaw : 0,
    spawnedVehicles,
  };
}
