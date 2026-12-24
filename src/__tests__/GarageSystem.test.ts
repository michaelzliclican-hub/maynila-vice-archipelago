import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FINISH_OPTIONS,
  GARAGE_STORAGE_KEY,
  PAINT_OPTIONS,
  TUNING_UPGRADE_COSTS,
  UNDERGLOW_OPTIONS,
  computeTuningMultipliers,
  createDefaultGarageState,
  getFinishOption,
  getPaintOption,
  getUnderglowOption,
  loadGarageState,
  resetVehicleCustom,
  sanitizeGarageState,
  saveGarageState,
  setVehicleFinish,
  setVehiclePaint,
  setVehicleUnderglow,
  upgradeVehicleTuning,
  type GarageState,
} from '@/gameplay/GarageSystem';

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

describe('GarageSystem catalogs, sanitization, tuning & persistence', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('exposes complete paint, finish, underglow, and tuning cost catalogs', () => {
    expect(GARAGE_STORAGE_KEY).toBe('maynila_garage_v1');
    expect(PAINT_OPTIONS).toHaveLength(9);
    expect(PAINT_OPTIONS[0]).toEqual({ id: 'stock', label: 'Stock', hex: null, costPhp: 0 });
    for (const option of PAINT_OPTIONS.slice(1)) {
      expect(option.hex).toMatch(/^#[0-9a-f]{6}$/i);
      expect(option.costPhp).toBeGreaterThanOrEqual(800);
      expect(option.costPhp).toBeLessThanOrEqual(2500);
    }

    expect(FINISH_OPTIONS.map((f) => f.id)).toEqual(['gloss', 'metallic', 'matte']);
    expect(UNDERGLOW_OPTIONS.map((u) => u.id)).toEqual(['off', 'cyan', 'coral', 'gold', 'emerald']);
    expect(TUNING_UPGRADE_COSTS).toEqual({ 2: 2500, 3: 6000 });

    expect(getPaintOption('coral_sunset').hex).toBeTruthy();
    expect(getFinishOption('metallic').metalness).toBeGreaterThan(getFinishOption('matte').metalness);
    expect(getUnderglowOption('cyan').hex).toBeTruthy();
    expect(getUnderglowOption('off').hex).toBeNull();
  });

  it('creates isolated default state for all 4 vehicle types', () => {
    const stateA = createDefaultGarageState();
    const stateB = createDefaultGarageState();

    for (const type of ['jeepney', 'tricycle', 'sportscar', 'police'] as const) {
      expect(stateA.byType[type]).toEqual({
        look: { paintId: 'stock', finish: 'gloss', underglow: 'off' },
        tuning: { engineLevel: 1, gripLevel: 1, boostLevel: 1 },
      });
    }

    stateA.byType.sportscar.look.paintId = 'crimson_gt';
    expect(stateB.byType.sportscar.look.paintId).toBe('stock');
  });

  it('sanitizes corrupted, missing, and out-of-range values safely', () => {
    const defaults = createDefaultGarageState();
    expect(sanitizeGarageState(null)).toEqual(defaults);
    expect(sanitizeGarageState(undefined)).toEqual(defaults);
    expect(sanitizeGarageState('invalid')).toEqual(defaults);
    expect(sanitizeGarageState([])).toEqual(defaults);
    expect(sanitizeGarageState({ byType: 'nope' })).toEqual(defaults);

    const sanitized = sanitizeGarageState({
      byType: {
        sportscar: {
          look: { paintId: 'coastal_teal', finish: 'matte', underglow: 'emerald' },
          tuning: { engineLevel: 99, gripLevel: -4, boostLevel: 2.2 },
        },
        jeepney: {
          look: { paintId: 'nonexistent_paint', finish: 'chrome', underglow: 'ultraviolet' },
          tuning: { engineLevel: Number.NaN, gripLevel: 'max', boostLevel: Infinity },
        },
        tricycle: 'corrupted',
      },
    });

    expect(sanitized.byType.sportscar).toEqual({
      look: { paintId: 'coastal_teal', finish: 'matte', underglow: 'emerald' },
      tuning: { engineLevel: 3, gripLevel: 1, boostLevel: 2 },
    });
    expect(sanitized.byType.jeepney).toEqual(defaults.byType.jeepney);
    expect(sanitized.byType.tricycle).toEqual(defaults.byType.tricycle);
    expect(sanitized.byType.police).toEqual(defaults.byType.police);
  });

  it('computes strictly monotonic tuning multipliers across Lv1 -> Lv2 -> Lv3', () => {
    const lv1 = computeTuningMultipliers({ engineLevel: 1, gripLevel: 1, boostLevel: 1 });
    const lv2 = computeTuningMultipliers({ engineLevel: 2, gripLevel: 2, boostLevel: 2 });
    const lv3 = computeTuningMultipliers({ engineLevel: 3, gripLevel: 3, boostLevel: 3 });

    expect(lv1).toEqual({ engineMult: 1.0, maxSpeedMult: 1.0, gripMult: 1.0, boostMult: 1.0 });
    expect(lv2).toEqual({ engineMult: 1.2, maxSpeedMult: 1.14, gripMult: 1.18, boostMult: 1.22 });
    expect(lv3).toEqual({ engineMult: 1.42, maxSpeedMult: 1.28, gripMult: 1.36, boostMult: 1.45 });

    expect(lv2.engineMult).toBeGreaterThan(lv1.engineMult);
    expect(lv3.engineMult).toBeGreaterThan(lv2.engineMult);
    expect(lv2.maxSpeedMult).toBeGreaterThan(lv1.maxSpeedMult);
    expect(lv3.maxSpeedMult).toBeGreaterThan(lv2.maxSpeedMult);
    expect(lv2.gripMult).toBeGreaterThan(lv1.gripMult);
    expect(lv3.gripMult).toBeGreaterThan(lv2.gripMult);
    expect(lv2.boostMult).toBeGreaterThan(lv1.boostMult);
    expect(lv3.boostMult).toBeGreaterThan(lv2.boostMult);
  });

  it('updates paint, finish, and underglow immutably and persists to localStorage', () => {
    const { store, mockStorage } = installMockLocalStorage();
    const initial = createDefaultGarageState();

    const afterPaint = setVehiclePaint(initial, 'sportscar', 'crimson_gt');
    expect(initial.byType.sportscar.look.paintId).toBe('stock');
    expect(afterPaint.byType.sportscar.look.paintId).toBe('crimson_gt');

    const afterFinish = setVehicleFinish(afterPaint, 'sportscar', 'metallic');
    expect(afterPaint.byType.sportscar.look.finish).toBe('gloss');
    expect(afterFinish.byType.sportscar.look.finish).toBe('metallic');

    const afterGlow = setVehicleUnderglow(afterFinish, 'sportscar', 'cyan');
    expect(afterFinish.byType.sportscar.look.underglow).toBe('off');
    expect(afterGlow.byType.sportscar.look.underglow).toBe('cyan');

    expect(mockStorage.setItem).toHaveBeenCalledTimes(3);
    const persisted = JSON.parse(store.get(GARAGE_STORAGE_KEY)!) as GarageState;
    expect(persisted.byType.sportscar.look).toEqual({
      paintId: 'crimson_gt',
      finish: 'metallic',
      underglow: 'cyan',
    });
    expect(persisted.byType.jeepney.look.paintId).toBe('stock');
  });

  it('upgrades tuning stats sequentially and caps cleanly at Lv3', () => {
    const { mockStorage } = installMockLocalStorage();
    const initial = createDefaultGarageState();

    const up1 = upgradeVehicleTuning(initial, 'jeepney', 'engineLevel');
    expect(up1.upgraded).toBe(true);
    expect(up1.newLevel).toBe(2);
    expect(up1.costPhp).toBe(2500);
    expect(initial.byType.jeepney.tuning.engineLevel).toBe(1);
    expect(up1.nextState.byType.jeepney.tuning.engineLevel).toBe(2);

    const up2 = upgradeVehicleTuning(up1.nextState, 'jeepney', 'engineLevel');
    expect(up2.upgraded).toBe(true);
    expect(up2.newLevel).toBe(3);
    expect(up2.costPhp).toBe(6000);
    expect(up2.nextState.byType.jeepney.tuning.engineLevel).toBe(3);

    const up3 = upgradeVehicleTuning(up2.nextState, 'jeepney', 'engineLevel');
    expect(up3.upgraded).toBe(false);
    expect(up3.newLevel).toBe(3);
    expect(up3.costPhp).toBe(0);
    expect(up3.nextState.byType.jeepney.tuning.engineLevel).toBe(3);
    expect(mockStorage.setItem).toHaveBeenCalledTimes(2);
  });

  it('resets only the targeted vehicle back to stock and persists', () => {
    const { store } = installMockLocalStorage();
    let state = createDefaultGarageState();
    state = setVehiclePaint(state, 'sportscar', 'saffron_gold');
    state = setVehicleFinish(state, 'sportscar', 'matte');
    state = setVehicleUnderglow(state, 'sportscar', 'gold');
    state = upgradeVehicleTuning(state, 'sportscar', 'boostLevel').nextState;
    state = setVehiclePaint(state, 'police', 'midnight_black');

    const afterReset = resetVehicleCustom(state, 'sportscar');
    expect(afterReset.byType.sportscar).toEqual(createDefaultGarageState().byType.sportscar);
    expect(afterReset.byType.police.look.paintId).toBe('midnight_black');
    expect(state.byType.sportscar.look.paintId).toBe('saffron_gold');

    const loaded = loadGarageState();
    expect(loaded).toEqual(afterReset);
    expect(store.has(GARAGE_STORAGE_KEY)).toBe(true);
  });

  it('handles missing, corrupt, and throwing localStorage without throwing', () => {
    expect(loadGarageState()).toEqual(createDefaultGarageState());
    expect(() => saveGarageState(createDefaultGarageState())).not.toThrow();

    installMockLocalStorage({ [GARAGE_STORAGE_KEY]: '{not valid json' });
    expect(loadGarageState()).toEqual(createDefaultGarageState());

    vi.stubGlobal('window', {});
    vi.stubGlobal('localStorage', {
      getItem: vi.fn(() => {
        throw new Error('SecurityError');
      }),
      setItem: vi.fn(() => {
        throw new Error('QuotaExceededError');
      }),
    });
    expect(loadGarageState()).toEqual(createDefaultGarageState());
    expect(() => saveGarageState(createDefaultGarageState())).not.toThrow();
  });
});
