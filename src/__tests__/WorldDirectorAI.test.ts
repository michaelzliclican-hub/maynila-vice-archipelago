import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AI_DIRECTOR_PRESETS,
  GEMINI_KEY_STORAGE,
  MAX_DIRECTOR_COMMANDS,
  clearGeminiApiKey,
  loadGeminiApiKey,
  parseWorldDirective,
  runWorldDirector,
  saveGeminiApiKey,
  validateDirectorCommands,
} from '@/engine/WorldDirectorAI';

function installMockLocalStorage(initial?: Record<string, string>) {
  const store = new Map<string, string>(Object.entries(initial ?? {}));
  const mockStorage = {
    getItem: vi.fn((key: string) => store.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      store.set(key, value);
    }),
    removeItem: vi.fn((key: string) => {
      store.delete(key);
    }),
    clear: vi.fn(() => {
      store.clear();
    }),
  };
  vi.stubGlobal('window', {});
  vi.stubGlobal('localStorage', mockStorage);
  return { store, mockStorage };
}

describe('WorldDirectorAI presets & offline directive parser', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('exposes the 6 curated director presets', () => {
    expect(AI_DIRECTOR_PRESETS).toHaveLength(6);
    expect(AI_DIRECTOR_PRESETS.map((p) => p.id)).toEqual([
      'typhoon-neon',
      'makati-chase',
      'sunset-bangka',
      'coral-gt',
      'poblacion-noon',
      'reset-calm',
    ]);
    for (const preset of AI_DIRECTOR_PRESETS) {
      const res = parseWorldDirective(preset.prompt);
      expect(res.source).toBe('local');
      expect(res.commands.length).toBeGreaterThan(0);
      expect(res.commands.length).toBeLessThanOrEqual(MAX_DIRECTOR_COMMANDS);
      expect(res.explanation.length).toBeGreaterThan(0);
    }
  });

  it('parses typhoon neon festival at Baywalk', () => {
    const res = parseWorldDirective('Turn Baywalk into a typhoon neon festival');
    expect(res.source).toBe('local');
    expect(res.commands).toContainEqual(
      expect.objectContaining({ type: 'SET_WEATHER', weather: 'monsoon' }),
    );
    expect(res.commands).toContainEqual(
      expect.objectContaining({ type: 'TELEPORT_PLAYER', label: 'Roxas Baywalk' }),
    );
    expect(res.commands).toContainEqual(
      expect.objectContaining({ type: 'SET_TIME_OF_DAY', timeOfDay: 21.5 }),
    );
    expect(res.commands).toContainEqual(
      expect.objectContaining({ type: 'SET_RADIO_STATION', stationId: 'bgc_synth' }),
    );
  });

  it('parses 5-star police chase in BGC at night', () => {
    const res = parseWorldDirective('Start a 5-star police chase in BGC at night');
    expect(res.commands).toContainEqual({ type: 'SET_WANTED_LEVEL', stars: 5 });
    expect(res.commands).toContainEqual(
      expect.objectContaining({ type: 'TELEPORT_PLAYER', label: 'BGC / Makati CBD' }),
    );
    expect(res.commands).toContainEqual(
      expect.objectContaining({ type: 'SET_TIME_OF_DAY', timeOfDay: 21.5 }),
    );
  });

  it('parses golden sunset boat cruise on Manila Bay Bangka', () => {
    const res = parseWorldDirective('Golden sunset boat cruise on Manila Bay Bangka');
    expect(res.commands).toContainEqual(
      expect.objectContaining({ type: 'SET_WEATHER', weather: 'sunset' }),
    );
    expect(res.commands).toContainEqual({ type: 'BOARD_BOAT', boatId: 'boat-bangka-pier' });
  });

  it('parses Cove Outrigger speedboat cruise', () => {
    const res = parseWorldDirective('Take the Cove outrigger speedboat out');
    expect(res.commands).toContainEqual({ type: 'BOARD_BOAT', boatId: 'boat-cove-speed' });
  });

  it('parses Coastal GT coral matte paint with cyan neon underglow', () => {
    const res = parseWorldDirective('Paint my Coastal GT coral matte with cyan neon');
    expect(res.commands).toContainEqual({
      type: 'SET_VEHICLE_PAINT',
      vehicleType: 'sportscar',
      paintId: 'coral_sunset',
    });
    expect(res.commands).toContainEqual({
      type: 'SET_VEHICLE_FINISH',
      vehicleType: 'sportscar',
      finish: 'matte',
    });
    expect(res.commands).toContainEqual({
      type: 'SET_VEHICLE_UNDERGLOW',
      vehicleType: 'sportscar',
      underglow: 'cyan',
    });
  });

  it('parses sunny noon stroll at Poblacion Market with funk radio', () => {
    const res = parseWorldDirective('Sunny noon stroll at Poblacion Market with funk radio');
    expect(res.commands).toContainEqual(
      expect.objectContaining({ type: 'SET_WEATHER', weather: 'sunny' }),
    );
    expect(res.commands).toContainEqual({ type: 'SET_TIME_OF_DAY', timeOfDay: 12 });
    expect(res.commands).toContainEqual(
      expect.objectContaining({ type: 'TELEPORT_PLAYER', label: 'Old Town & Market' }),
    );
    expect(res.commands).toContainEqual({
      type: 'SET_RADIO_STATION',
      stationId: 'poblacion_funk',
    });
  });

  it('parses photo mode noir filter', () => {
    const res = parseWorldDirective('Open photo mode with noir filter');
    expect(res.commands).toContainEqual({ type: 'SET_PHOTO_MODE', active: true });
    expect(res.commands).toContainEqual({
      type: 'UPDATE_PHOTO_SETTINGS',
      settings: { filter: 'noir' },
    });
  });

  it('parses funk radio command directly', () => {
    const res = parseWorldDirective('Play funk radio');
    expect(res.commands).toContainEqual({
      type: 'SET_RADIO_STATION',
      stationId: 'poblacion_funk',
    });
  });

  it('parses reset calm directive', () => {
    const res = parseWorldDirective('Clear wanted, repair car, sunny sky, stop radio');
    expect(res.commands).toContainEqual({ type: 'CLEAR_WANTED' });
    expect(res.commands).toContainEqual({ type: 'REPAIR_VEHICLE' });
    expect(res.commands).toContainEqual(
      expect.objectContaining({ type: 'SET_WEATHER', weather: 'sunny' }),
    );
    expect(res.commands).toContainEqual({ type: 'SET_RADIO_STATION', stationId: 'off' });
  });

  it('parses spawning multiple jeepneys', () => {
    const res = parseWorldDirective('Spawn 3 jeepneys at Baywalk');
    const spawns = res.commands.filter((c) => c.type === 'SPAWN_VEHICLE');
    expect(spawns).toHaveLength(3);
    for (const cmd of spawns) {
      expect(cmd.type === 'SPAWN_VEHICLE' && cmd.vehicleType).toBe('jeepney');
    }
  });

  it('parses starting a named mission', () => {
    const res = parseWorldDirective('Start Hot Cargo mission');
    expect(res.commands).toContainEqual({ type: 'START_MISSION', missionId: 'hot-cargo' });
  });

  it('handles empty and unrecognized prompts gracefully', () => {
    const empty = parseWorldDirective('   ');
    expect(empty.commands).toEqual([]);
    expect(empty.source).toBe('local');

    const mystery = parseWorldDirective('abracadabra xyzzy');
    expect(mystery.source).toBe('local');
    expect(mystery.commands.length).toBeGreaterThan(0);
  });
});

describe('validateDirectorCommands strict allowlist & clamping', () => {
  it('returns empty array for non-array inputs', () => {
    expect(validateDirectorCommands(null)).toEqual([]);
    expect(validateDirectorCommands(undefined)).toEqual([]);
    expect(validateDirectorCommands('SET_WEATHER')).toEqual([]);
    expect(validateDirectorCommands({ type: 'CLEAR_WANTED' })).toEqual([]);
  });

  it('rejects unknown, destructive, and malformed commands', () => {
    const result = validateDirectorCommands([
      { type: 'DELETE_DATABASE' },
      { type: 'RESET_WORLD' },
      { type: 'RESET_PROGRESS' },
      { type: 'IMPORT_SNAPSHOT', snapshot: {} },
      { type: 'REMOVE_ENTITY', id: 'hero' },
      { type: 'SPAWN_VEHICLE', vehicleType: 'spaceship' },
      { type: 'SET_WEATHER', weather: 'blizzard' },
      { type: 'SET_VEHICLE_PAINT', vehicleType: 'sportscar', paintId: 'invisible' },
      { type: 'SET_VEHICLE_FINISH', vehicleType: 'sportscar', finish: 'velvet' },
      { type: 'SET_VEHICLE_UNDERGLOW', vehicleType: 'sportscar', underglow: 'ultraviolet' },
      { type: 'SET_RADIO_STATION', stationId: 'pirate_fm' },
      { type: 'START_MISSION', missionId: 'fake-mission' },
      { type: 'UPDATE_PHOTO_SETTINGS', settings: { filter: 'sepia_bogus' } },
      { type: 'TELEPORT_PLAYER', position: { x: Number.NaN, y: 1, z: 2 } },
      null,
      42,
    ]);
    expect(result).toEqual([]);
  });

  it('clamps numeric fields into safe engine bounds', () => {
    const result = validateDirectorCommands([
      { type: 'SET_TIME_OF_DAY', timeOfDay: 37 },
      { type: 'SET_TIME_OF_DAY', timeOfDay: -5 },
      { type: 'SET_RAIN_INTENSITY', rainIntensity: 2.5 },
      { type: 'SET_WANTED_LEVEL', stars: 9 },
      { type: 'SET_WANTED_LEVEL', stars: -3 },
      { type: 'SET_RADIO_VOLUME', volume: 1.8 },
      { type: 'UPDATE_PHOTO_SETTINGS', settings: { filter: 'noir', fov: 140, vignette: 2 } },
    ]);
    expect(result).toEqual([
      { type: 'SET_TIME_OF_DAY', timeOfDay: 24 },
      { type: 'SET_TIME_OF_DAY', timeOfDay: 0 },
      { type: 'SET_RAIN_INTENSITY', rainIntensity: 1 },
      { type: 'SET_WANTED_LEVEL', stars: 5 },
      { type: 'SET_WANTED_LEVEL', stars: 0 },
      { type: 'SET_RADIO_VOLUME', volume: 1 },
      { type: 'UPDATE_PHOTO_SETTINGS', settings: { filter: 'noir', fov: 85, vignette: 0.8 } },
    ]);
  });

  it('enforces max 8 commands per batch', () => {
    const many = Array.from({ length: 14 }, () => ({ type: 'HONK_HORN' }));
    const result = validateDirectorCommands(many);
    expect(result).toHaveLength(8);
  });
});

describe('Gemini API key storage helpers & runWorldDirector', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('safely handles missing localStorage in Node/SSR contexts', () => {
    vi.stubGlobal('window', undefined);
    vi.stubGlobal('localStorage', undefined);
    expect(loadGeminiApiKey()).toBe('');
    expect(() => saveGeminiApiKey('test-key')).not.toThrow();
    expect(() => clearGeminiApiKey()).not.toThrow();
  });

  it('saves, loads, trims, and clears the Gemini API key', () => {
    const { store } = installMockLocalStorage();
    expect(GEMINI_KEY_STORAGE).toBe('maynila_gemini_api_key_v1');
    saveGeminiApiKey('  AIza-example-key  ');
    expect(store.get(GEMINI_KEY_STORAGE)).toBe('AIza-example-key');
    expect(loadGeminiApiKey()).toBe('AIza-example-key');
    clearGeminiApiKey();
    expect(loadGeminiApiKey()).toBe('');
  });

  it('runs local parser immediately when apiKey is empty', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const res = await runWorldDirectiveCheck();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(res.source).toBe('local');
    expect(res.commands).toContainEqual({ type: 'SET_WANTED_LEVEL', stars: 5 });
  });

  it('calls Gemini endpoint, validates JSON, and rejects invalid entries', async () => {
    const fetchSpy = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    explanation: 'Neon storm queued.',
                    commands: [
                      { type: 'SET_WEATHER', weather: 'monsoon', rainIntensity: 1.5 },
                      { type: 'EVIL_UNKNOWN_CMD' },
                      { type: 'SET_TIME_OF_DAY', timeOfDay: 22 },
                    ],
                  }),
                },
              ],
            },
          },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchSpy);

    const res = await runWorldDirector('Stormy neon night', 'my-key', 'gemini-2.5-flash');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('gemini-2.5-flash:generateContent?key=my-key');
    expect(res.source).toBe('gemini');
    expect(res.explanation).toBe('Neon storm queued.');
    expect(res.commands).toEqual([
      { type: 'SET_WEATHER', weather: 'monsoon', rainIntensity: 1 },
      { type: 'SET_TIME_OF_DAY', timeOfDay: 22 },
    ]);
  });

  it('falls back gracefully to local parser when Gemini request fails or returns invalid JSON', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 403 }));
    const httpFallback = await runWorldDirector('Play funk radio', 'bad-key');
    expect(httpFallback.source).toBe('local');
    expect(httpFallback.explanation).toContain('403');
    expect(httpFallback.commands).toContainEqual({
      type: 'SET_RADIO_STATION',
      stationId: 'poblacion_funk',
    });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: 'not-valid-json{' }] } }],
        }),
      }),
    );
    const jsonFallback = await runWorldDirector('Play funk radio', 'bad-key');
    expect(jsonFallback.source).toBe('local');
    expect(jsonFallback.commands).toContainEqual({
      type: 'SET_RADIO_STATION',
      stationId: 'poblacion_funk',
    });
  });
});

async function runWorldDirectiveCheck() {
  return runWorldDirector('Start a 5-star police chase in BGC at night', '   ');
}
