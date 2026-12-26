export const PLAYER_SAVE_VERSION = 1 as const;
export const PLAYER_SAVE_APP = 'maynila-vice-archipelago' as const;
export const PLAYER_SAVE_MAX_BYTES = 2 * 1024 * 1024; // 2 MB cap

export const PLAYER_SAVE_KEYS = [
  'maynila_progress_v1',
  'maynila_garage_v1',
  'maynila_stunts_v1',
  'maynila_races_v1',
  'maynila_race_ghosts_v1',
  'maynila_achievements_v1',
  'maynila_collectibles_v1',
  'maynila_speed_traps_v1',
  'maynila_graphics_settings_v1',
] as const;

export type PlayerSaveKey = (typeof PLAYER_SAVE_KEYS)[number];

export interface PlayerSaveBundle {
  version: 1;
  app: 'maynila-vice-archipelago';
  exportedAt: string;
  keys: Record<string, unknown>;
}

export interface SaveImportResult {
  ok: boolean;
  restoredKeys: string[];
  skippedKeys: string[];
  error?: string;
}

const ALLOWED_KEY_SET: ReadonlySet<string> = new Set(PLAYER_SAVE_KEYS);
const FORBIDDEN_KEYS: ReadonlySet<string> = new Set([
  '__proto__',
  'constructor',
  'prototype',
]);

function isValidStorage(candidate: unknown): candidate is Storage {
  return (
    typeof candidate === 'object' &&
    candidate !== null &&
    typeof (candidate as Storage).getItem === 'function' &&
    typeof (candidate as Storage).setItem === 'function'
  );
}

function resolveStorage(storage?: Storage): Storage | null {
  if (storage !== undefined) {
    return isValidStorage(storage) ? storage : null;
  }
  try {
    const win = (globalThis as { window?: { localStorage?: unknown } }).window;
    if (win && isValidStorage(win.localStorage)) {
      return win.localStorage;
    }
  } catch {
    // Accessing window.localStorage can throw SecurityError in restricted contexts.
  }
  try {
    const globalStorage = (globalThis as { localStorage?: unknown }).localStorage;
    if (isValidStorage(globalStorage)) {
      return globalStorage;
    }
  } catch {
    // Accessing globalThis.localStorage can throw SecurityError in restricted contexts.
  }
  return null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isValidJsonValue(value: unknown, seen = new WeakSet<object>()): boolean {
  if (value === null) return true;
  const type = typeof value;
  if (type === 'string' || type === 'boolean') return true;
  if (type === 'number') return Number.isFinite(value);
  if (type !== 'object') return false; // rejects undefined, function, symbol, bigint

  const obj = value as object;
  if (seen.has(obj)) return false;
  seen.add(obj);

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      if (!isValidJsonValue(value[i], seen)) return false;
    }
    return true;
  }

  if (!isPlainObject(value)) return false;

  const keys = Object.keys(value);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (!isValidJsonValue(value[key], seen)) return false;
  }
  return true;
}

function getUtf8ByteLength(text: string): number {
  if (typeof TextEncoder === 'function') {
    return new TextEncoder().encode(text).byteLength;
  }
  // Fallback for environments without TextEncoder.
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i += 1;
    } else bytes += 3;
  }
  return bytes;
}

export function exportPlayerSave(storage?: Storage): PlayerSaveBundle {
  const keys: Record<string, unknown> = {};
  const target = resolveStorage(storage);

  if (target) {
    for (let i = 0; i < PLAYER_SAVE_KEYS.length; i++) {
      const key = PLAYER_SAVE_KEYS[i];
      let raw: string | null = null;
      try {
        raw = target.getItem(key);
      } catch {
        continue;
      }
      if (raw === null || raw === undefined) continue;

      try {
        const parsed: unknown = JSON.parse(raw);
        if (isValidJsonValue(parsed)) {
          keys[key] = parsed;
        }
      } catch {
        // Ignore corrupt JSON entries instead of aborting the export.
      }
    }
  }

  return {
    version: PLAYER_SAVE_VERSION,
    app: PLAYER_SAVE_APP,
    exportedAt: new Date().toISOString(),
    keys,
  };
}

export function serializePlayerSave(storage?: Storage): string {
  return JSON.stringify(exportPlayerSave(storage), null, 2);
}

export function importPlayerSave(
  rawJson: string,
  storage?: Storage,
): SaveImportResult {
  if (typeof rawJson !== 'string' || rawJson.trim().length === 0) {
    return {
      ok: false,
      restoredKeys: [],
      skippedKeys: [],
      error: 'Save payload is empty or not a string.',
    };
  }

  // Fast length check avoids encoding huge payloads before rejecting.
  if (rawJson.length > PLAYER_SAVE_MAX_BYTES || getUtf8ByteLength(rawJson) > PLAYER_SAVE_MAX_BYTES) {
    return {
      ok: false,
      restoredKeys: [],
      skippedKeys: [],
      error: `Save payload exceeds maximum size of ${PLAYER_SAVE_MAX_BYTES} bytes.`,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return {
      ok: false,
      restoredKeys: [],
      skippedKeys: [],
      error: 'Invalid JSON syntax in save file.',
    };
  }

  if (!isPlainObject(parsed)) {
    return {
      ok: false,
      restoredKeys: [],
      skippedKeys: [],
      error: 'Save payload must be a JSON object.',
    };
  }

  if (parsed.version !== PLAYER_SAVE_VERSION) {
    return {
      ok: false,
      restoredKeys: [],
      skippedKeys: [],
      error: `Unsupported save version (expected ${PLAYER_SAVE_VERSION}).`,
    };
  }

  if (parsed.app !== PLAYER_SAVE_APP) {
    return {
      ok: false,
      restoredKeys: [],
      skippedKeys: [],
      error: `Unrecognized save app identifier (expected "${PLAYER_SAVE_APP}").`,
    };
  }

  if (
    !Object.prototype.hasOwnProperty.call(parsed, 'keys') ||
    !isPlainObject(parsed.keys)
  ) {
    return {
      ok: false,
      restoredKeys: [],
      skippedKeys: [],
      error: 'Save payload must include a plain "keys" object.',
    };
  }

  const target = resolveStorage(storage);
  if (!target) {
    return {
      ok: false,
      restoredKeys: [],
      skippedKeys: Object.keys(parsed.keys),
      error: 'localStorage is unavailable.',
    };
  }

  const restoredKeys: string[] = [];
  const skippedKeys: string[] = [];
  const payloadKeys = parsed.keys;
  const keyNames = Object.keys(payloadKeys);
  let writeError: string | undefined;

  for (let i = 0; i < keyNames.length; i++) {
    const key = keyNames[i];

    if (FORBIDDEN_KEYS.has(key) || !ALLOWED_KEY_SET.has(key)) {
      skippedKeys.push(key);
      continue;
    }

    const value = payloadKeys[key];
    if (!isValidJsonValue(value)) {
      skippedKeys.push(key);
      continue;
    }

    let serialized: string | undefined;
    try {
      serialized = JSON.stringify(value);
    } catch {
      skippedKeys.push(key);
      continue;
    }

    if (typeof serialized !== 'string') {
      skippedKeys.push(key);
      continue;
    }

    try {
      target.setItem(key, serialized);
      restoredKeys.push(key);
    } catch {
      skippedKeys.push(key);
      writeError = 'Failed to write one or more keys to localStorage.';
    }
  }

  if (writeError) {
    return {
      ok: false,
      restoredKeys,
      skippedKeys,
      error: writeError,
    };
  }

  return {
    ok: true,
    restoredKeys,
    skippedKeys,
  };
}

export function getPlayerSaveKeyCount(storage?: Storage): number {
  const target = resolveStorage(storage);
  if (!target) return 0;

  let count = 0;
  for (let i = 0; i < PLAYER_SAVE_KEYS.length; i++) {
    const key = PLAYER_SAVE_KEYS[i];
    let raw: string | null = null;
    try {
      raw = target.getItem(key);
    } catch {
      continue;
    }
    if (raw === null || raw === undefined) continue;

    try {
      const parsed: unknown = JSON.parse(raw);
      if (isValidJsonValue(parsed)) {
        count += 1;
      }
    } catch {
      // Corrupt entries are not counted as exportable keys.
    }
  }
  return count;
}
