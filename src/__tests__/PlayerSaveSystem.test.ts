import { afterEach, describe, expect, it } from 'vitest';
import {
  PLAYER_SAVE_KEYS,
  PLAYER_SAVE_MAX_BYTES,
  PLAYER_SAVE_VERSION,
  exportPlayerSave,
  getPlayerSaveKeyCount,
  importPlayerSave,
  serializePlayerSave,
} from '@/gameplay/PlayerSaveSystem';

function createMemoryStorage(initial?: Record<string, string>): Storage {
  const store = new Map<string, string>(
    initial ? Object.entries(initial) : undefined,
  );
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

const originalLocalStorageDescriptor = Object.getOwnPropertyDescriptor(
  globalThis,
  'localStorage',
);

afterEach(() => {
  if (originalLocalStorageDescriptor) {
    Object.defineProperty(globalThis, 'localStorage', originalLocalStorageDescriptor);
  }
});

describe('PlayerSaveSystem', () => {
  it('defines the exact versioned allowlist of verified storage keys', () => {
    expect(PLAYER_SAVE_VERSION).toBe(1);
    expect(PLAYER_SAVE_KEYS).toEqual([
      'maynila_progress_v1',
      'maynila_garage_v1',
      'maynila_stunts_v1',
      'maynila_races_v1',
      'maynila_race_ghosts_v1',
      'maynila_achievements_v1',
      'maynila_collectibles_v1',
      'maynila_speed_traps_v1',
      'maynila_graphics_settings_v1',
    ]);
  });

  it('round-trips all progression keys accurately via serialize and import', () => {
    const source = createMemoryStorage({
      maynila_progress_v1: JSON.stringify({ cashPhp: 42500, completed: ['m1'] }),
      maynila_garage_v1: JSON.stringify({ owned: ['jeepney_gt'], selected: 'jeepney_gt' }),
      maynila_stunts_v1: JSON.stringify({ bestCombo: 4800, totalAirSec: 12.4 }),
      maynila_races_v1: JSON.stringify({ baywalk: { bestMs: 61200, wins: 2 } }),
      maynila_race_ghosts_v1: JSON.stringify({ baywalk: [[0, 1, 2]] }),
      maynila_achievements_v1: JSON.stringify({ unlocked: ['first_race'] }),
      maynila_collectibles_v1: JSON.stringify(['baywalk-promenade', 'bgc-high-street']),
      maynila_speed_traps_v1: JSON.stringify({ roxas: { bestKmh: 142, stars: 3 } }),
      maynila_graphics_settings_v1: JSON.stringify({ quality: 'high', bloom: true }),
      // Unrelated key and secret key must never be exported
      maynila_gemini_api_key_v1: JSON.stringify('secret-token'),
      unrelated_key: JSON.stringify({ ignore: true }),
    });

    expect(getPlayerSaveKeyCount(source)).toBe(9);

    const bundle = exportPlayerSave(source);
    expect(bundle.version).toBe(1);
    expect(bundle.app).toBe('maynila-vice-archipelago');
    expect(Number.isNaN(Date.parse(bundle.exportedAt))).toBe(false);
    expect(Object.keys(bundle.keys)).toHaveLength(9);
    expect(bundle.keys).not.toHaveProperty('maynila_gemini_api_key_v1');
    expect(bundle.keys).not.toHaveProperty('unrelated_key');

    const serialized = serializePlayerSave(source);
    const target = createMemoryStorage();
    const result = importPlayerSave(serialized, target);

    expect(result).toEqual({
      ok: true,
      restoredKeys: [...PLAYER_SAVE_KEYS],
      skippedKeys: [],
    });
    expect(getPlayerSaveKeyCount(target)).toBe(9);

    for (const key of PLAYER_SAVE_KEYS) {
      expect(JSON.parse(target.getItem(key)!)).toEqual(
        JSON.parse(source.getItem(key)!),
      );
    }
    expect(target.getItem('maynila_gemini_api_key_v1')).toBeNull();
    expect(target.getItem('unrelated_key')).toBeNull();
  });

  it('tracks selective key presence and counts only valid JSON keys', () => {
    const storage = createMemoryStorage({
      maynila_progress_v1: JSON.stringify({ cashPhp: 1500 }),
      maynila_collectibles_v1: JSON.stringify(['baywalk-promenade']),
      maynila_races_v1: '{not valid json',
      maynila_gemini_api_key_v1: JSON.stringify('do-not-count'),
    });

    expect(getPlayerSaveKeyCount(storage)).toBe(2);

    const bundle = exportPlayerSave(storage);
    expect(Object.keys(bundle.keys)).toEqual([
      'maynila_progress_v1',
      'maynila_collectibles_v1',
    ]);

    const target = createMemoryStorage({
      maynila_garage_v1: JSON.stringify({ owned: ['sedan'] }),
    });
    const result = importPlayerSave(JSON.stringify(bundle), target);
    expect(result).toEqual({
      ok: true,
      restoredKeys: ['maynila_progress_v1', 'maynila_collectibles_v1'],
      skippedKeys: [],
    });
    // Existing key not included in the imported bundle remains intact.
    expect(JSON.parse(target.getItem('maynila_garage_v1')!)).toEqual({
      owned: ['sedan'],
    });
    expect(getPlayerSaveKeyCount(target)).toBe(3);
  });

  it('supports JSON primitive, array, null, and object values while skipping corrupt entries', () => {
    const storage = createMemoryStorage();
    const raw = JSON.stringify({
      version: 1,
      app: 'maynila-vice-archipelago',
      exportedAt: '2026-12-26T12:00:00.000Z',
      keys: {
        maynila_progress_v1: { cashPhp: 500 },
        maynila_collectibles_v1: ['relic-1'],
        maynila_stunts_v1: 0,
        maynila_races_v1: false,
        maynila_achievements_v1: 'v1',
        maynila_speed_traps_v1: null,
      },
    });

    const result = importPlayerSave(raw, storage);
    expect(result.ok).toBe(true);
    expect(result.restoredKeys).toEqual([
      'maynila_progress_v1',
      'maynila_collectibles_v1',
      'maynila_stunts_v1',
      'maynila_races_v1',
      'maynila_achievements_v1',
      'maynila_speed_traps_v1',
    ]);
    expect(result.skippedKeys).toEqual([]);
    expect(getPlayerSaveKeyCount(storage)).toBe(6);
  });

  it('rejects unknown keys and prototype-pollution keys without polluting Object.prototype', () => {
    const storage = createMemoryStorage();
    const malicious =
      '{"version":1,"app":"maynila-vice-archipelago","exportedAt":"2026-12-26T00:00:00.000Z","keys":{' +
      '"maynila_progress_v1":{"cashPhp":900},' +
      '"maynila_gemini_api_key_v1":"stolen",' +
      '"unknown_custom_key":{"bad":true},' +
      '"__proto__":{"polluted":true},' +
      '"constructor":{"prototype":{"polluted":true}},' +
      '"prototype":{"polluted":true}' +
      '}}';

    const result = importPlayerSave(malicious, storage);
    expect(result.ok).toBe(true);
    expect(result.restoredKeys).toEqual(['maynila_progress_v1']);
    expect(result.skippedKeys).toEqual([
      'maynila_gemini_api_key_v1',
      'unknown_custom_key',
      '__proto__',
      'constructor',
      'prototype',
    ]);
    expect(({} as { polluted?: unknown }).polluted).toBeUndefined();
    expect(storage.getItem('maynila_gemini_api_key_v1')).toBeNull();
    expect(storage.getItem('unknown_custom_key')).toBeNull();
    expect(storage.getItem('__proto__')).toBeNull();
    expect(storage.getItem('constructor')).toBeNull();
    expect(storage.getItem('prototype')).toBeNull();
  });

  it('rejects invalid JSON, wrong version, wrong app id, and non-plain keys objects', () => {
    const storage = createMemoryStorage();

    expect(importPlayerSave('', storage).ok).toBe(false);
    expect(importPlayerSave('   ', storage).ok).toBe(false);
    expect(importPlayerSave('{corrupt json', storage).ok).toBe(false);
    expect(importPlayerSave('[]', storage).ok).toBe(false);
    expect(importPlayerSave('null', storage).ok).toBe(false);
    expect(importPlayerSave('"hello"', storage).ok).toBe(false);

    const wrongVersion = importPlayerSave(
      JSON.stringify({
        version: 2,
        app: 'maynila-vice-archipelago',
        exportedAt: new Date().toISOString(),
        keys: { maynila_progress_v1: {} },
      }),
      storage,
    );
    expect(wrongVersion.ok).toBe(false);
    expect(wrongVersion.error).toMatch(/version/i);

    const stringVersion = importPlayerSave(
      JSON.stringify({
        version: '1',
        app: 'maynila-vice-archipelago',
        exportedAt: new Date().toISOString(),
        keys: { maynila_progress_v1: {} },
      }),
      storage,
    );
    expect(stringVersion.ok).toBe(false);

    const wrongApp = importPlayerSave(
      JSON.stringify({
        version: 1,
        app: 'other-game',
        exportedAt: new Date().toISOString(),
        keys: { maynila_progress_v1: {} },
      }),
      storage,
    );
    expect(wrongApp.ok).toBe(false);
    expect(wrongApp.error).toMatch(/app/i);

    const arrayKeys = importPlayerSave(
      JSON.stringify({
        version: 1,
        app: 'maynila-vice-archipelago',
        exportedAt: new Date().toISOString(),
        keys: ['maynila_progress_v1'],
      }),
      storage,
    );
    expect(arrayKeys.ok).toBe(false);

    const missingKeys = importPlayerSave(
      JSON.stringify({
        version: 1,
        app: 'maynila-vice-archipelago',
        exportedAt: new Date().toISOString(),
      }),
      storage,
    );
    expect(missingKeys.ok).toBe(false);

    expect(storage.length).toBe(0);
  });

  it('rejects oversized payloads exceeding the 2 MB cap', () => {
    const storage = createMemoryStorage();
    const oversized = JSON.stringify({
      version: 1,
      app: 'maynila-vice-archipelago',
      exportedAt: new Date().toISOString(),
      keys: {
        maynila_progress_v1: { pad: 'x'.repeat(PLAYER_SAVE_MAX_BYTES + 64) },
      },
    });

    const result = importPlayerSave(oversized, storage);
    expect(result.ok).toBe(false);
    expect(result.restoredKeys).toEqual([]);
    expect(result.error).toMatch(/maximum size/i);
    expect(storage.length).toBe(0);

    // Multi-byte UTF-8 payload under char limit but over 2 MB byte limit
    const multiByte = '₱'.repeat(Math.floor(PLAYER_SAVE_MAX_BYTES / 2));
    expect(multiByte.length).toBeLessThan(PLAYER_SAVE_MAX_BYTES);
    const multiByteResult = importPlayerSave(multiByte, storage);
    expect(multiByteResult.ok).toBe(false);
    expect(multiByteResult.error).toMatch(/maximum size/i);
  });

  it('handles missing or throwing localStorage gracefully without throwing', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('SecurityError: storage blocked');
      },
    });

    const win = (globalThis as { window?: { localStorage?: Storage } }).window;
    const origWinDesc = win
      ? Object.getOwnPropertyDescriptor(win, 'localStorage')
      : undefined;
    if (win) {
      Object.defineProperty(win, 'localStorage', {
        configurable: true,
        get() {
          throw new Error('SecurityError: storage blocked');
        },
      });
    }

    try {
      expect(getPlayerSaveKeyCount()).toBe(0);
      const bundle = exportPlayerSave();
      expect(bundle.version).toBe(1);
      expect(bundle.app).toBe('maynila-vice-archipelago');
      expect(bundle.keys).toEqual({});

      const result = importPlayerSave(serializePlayerSave());
      expect(result.ok).toBe(false);
      expect(result.error).toMatch(/unavailable/i);
    } finally {
      if (win && origWinDesc) {
        Object.defineProperty(win, 'localStorage', origWinDesc);
      }
    }
  });

  it('handles quota/write errors in storage.setItem gracefully', () => {
    const failingStorage: Storage = {
      length: 0,
      clear() {},
      getItem() {
        return null;
      },
      key() {
        return null;
      },
      removeItem() {},
      setItem() {
        throw new Error('QuotaExceededError');
      },
    };

    const payload = JSON.stringify({
      version: 1,
      app: 'maynila-vice-archipelago',
      exportedAt: new Date().toISOString(),
      keys: {
        maynila_progress_v1: { cashPhp: 100 },
      },
    });

    const result = importPlayerSave(payload, failingStorage);
    expect(result.ok).toBe(false);
    expect(result.restoredKeys).toEqual([]);
    expect(result.skippedKeys).toEqual(['maynila_progress_v1']);
    expect(result.error).toBeDefined();
  });
});
