import { afterEach, describe, expect, it, vi } from 'vitest';
import { CommandBus } from '@/engine/CommandBus';
import { useGameStore } from '@/state/gameStore';
import {
  DEFAULT_GRAPHICS_SETTINGS,
  GRAPHICS_PRESETS,
  GRAPHICS_STORAGE_KEY,
  loadGraphicsSettings,
  sanitizeGraphicsSettings,
  saveGraphicsSettings,
  type GraphicsSettings,
} from '@/engine/types';

describe('GraphicsSettings schema, presets, persistence & CommandBus', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('defines Ultra-Max as DEFAULT_GRAPHICS_SETTINGS and exposes all 4 presets cleanly', () => {
    expect(DEFAULT_GRAPHICS_SETTINGS).toEqual(GRAPHICS_PRESETS.ultra);
    expect(GRAPHICS_STORAGE_KEY).toBe('maynila_graphics_settings_v1');

    expect(GRAPHICS_PRESETS.low).toEqual({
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
    });

    expect(GRAPHICS_PRESETS.medium).toEqual({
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
    });

    expect(GRAPHICS_PRESETS.high).toEqual({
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
      renderScale: 1.25,
    });

    expect(GRAPHICS_PRESETS.ultra).toEqual({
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
      renderScale: 1.5,
    });
  });

  it('clamps out-of-range numeric fields and falls back to Ultra-Max defaults for corrupted/missing values', () => {
    expect(sanitizeGraphicsSettings(null)).toEqual(DEFAULT_GRAPHICS_SETTINGS);
    expect(sanitizeGraphicsSettings(undefined)).toEqual(DEFAULT_GRAPHICS_SETTINGS);
    expect(sanitizeGraphicsSettings('broken')).toEqual(DEFAULT_GRAPHICS_SETTINGS);
    expect(sanitizeGraphicsSettings([1, 2, 3])).toEqual(DEFAULT_GRAPHICS_SETTINGS);

    const clampedLow = sanitizeGraphicsSettings({
      preset: 'low',
      shadowResolution: 256,
      shadowCascades: -5,
      shadowDistance: 10,
      streetLightPoolSize: -3,
      bloomStrength: -1,
      dofFocusDistance: 0.2,
      renderScale: 0.1,
      headlightShadows: false,
      contactShadows: false,
      ssrEnabled: false,
      gtaoEnabled: false,
      antiAliasing: 'off',
      motionBlurEnabled: false,
      dofEnabled: true,
      lensFlareEnabled: false,
      cloudShadowsEnabled: false,
      tireSprayEnabled: false,
    });
    expect(clampedLow.shadowResolution).toBe(1024);
    expect(clampedLow.shadowCascades).toBe(1);
    expect(clampedLow.shadowDistance).toBe(80);
    expect(clampedLow.streetLightPoolSize).toBe(0);
    expect(clampedLow.bloomStrength).toBe(0);
    expect(clampedLow.dofFocusDistance).toBe(3);
    expect(clampedLow.renderScale).toBe(0.75);
    expect(clampedLow.dofEnabled).toBe(true);

    const clampedHigh = sanitizeGraphicsSettings({
      preset: 'high',
      shadowResolution: 8192,
      shadowCascades: 9,
      shadowDistance: 999,
      streetLightPoolSize: 25,
      bloomStrength: 4.5,
      dofFocusDistance: 500,
      renderScale: 8.0,
      antiAliasing: 'fxaa',
    });
    expect(clampedHigh.shadowResolution).toBe(4096);
    expect(clampedHigh.shadowCascades).toBe(3);
    expect(clampedHigh.shadowDistance).toBe(350);
    expect(clampedHigh.streetLightPoolSize).toBe(6);
    expect(clampedHigh.bloomStrength).toBe(1.2);
    expect(clampedHigh.dofFocusDistance).toBe(120);
    expect(clampedHigh.renderScale).toBe(2.0);
    expect(clampedHigh.antiAliasing).toBe('fxaa');

    const corrupted = sanitizeGraphicsSettings({
      preset: 'extreme_invalid',
      shadowResolution: Number.NaN,
      shadowCascades: Number.POSITIVE_INFINITY,
      shadowDistance: '300m',
      headlightShadows: 'yes',
      streetLightPoolSize: null,
      contactShadows: 1,
      ssrEnabled: 'true',
      gtaoEnabled: 0,
      antiAliasing: 'msaa16x',
      bloomStrength: Number.NaN,
      motionBlurEnabled: null,
      dofEnabled: 'no',
      dofFocusDistance: undefined,
      lensFlareEnabled: 123,
      cloudShadowsEnabled: {},
      tireSprayEnabled: [],
      renderScale: Number.NEGATIVE_INFINITY,
    });
    expect(corrupted).toEqual(DEFAULT_GRAPHICS_SETTINGS);
  });

  it('handles Node/SSR environments where localStorage is undefined safely', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(loadGraphicsSettings()).toEqual(DEFAULT_GRAPHICS_SETTINGS);
    expect(() => saveGraphicsSettings(GRAPHICS_PRESETS.low)).not.toThrow();
  });

  it('persists and reloads GraphicsSettings via localStorage and falls back on malformed JSON', () => {
    const backing = new Map<string, string>();
    const mockStorage = {
      getItem: (key: string) => backing.get(key) ?? null,
      setItem: (key: string, val: string) => {
        backing.set(key, val);
      },
      removeItem: (key: string) => {
        backing.delete(key);
      },
    };
    vi.stubGlobal('localStorage', mockStorage);

    // Empty storage returns Ultra-Max default
    expect(loadGraphicsSettings()).toEqual(DEFAULT_GRAPHICS_SETTINGS);

    // Save custom High + DoF enabled
    const custom: GraphicsSettings = {
      ...GRAPHICS_PRESETS.high,
      dofEnabled: true,
      dofFocusDistance: 42,
      renderScale: 1.35,
    };
    saveGraphicsSettings(custom);
    expect(backing.has(GRAPHICS_STORAGE_KEY)).toBe(true);
    expect(loadGraphicsSettings()).toEqual(custom);

    // Corrupted JSON falls back cleanly to Ultra-Max
    backing.set(GRAPHICS_STORAGE_KEY, '{corrupted json');
    expect(loadGraphicsSettings()).toEqual(DEFAULT_GRAPHICS_SETTINGS);
  });

  it('dispatches SET_GRAPHICS_PRESET and SET_GRAPHICS_SETTINGS cleanly through CommandBus', () => {
    const bus = new CommandBus();
    const received: Array<{ type: string; payload: unknown }> = [];

    bus.setHandler((cmd) => {
      if (cmd.type === 'SET_GRAPHICS_PRESET') {
        received.push({ type: cmd.type, payload: cmd.preset });
        return { undo: { type: 'SET_GRAPHICS_PRESET', preset: 'ultra' } };
      }
      if (cmd.type === 'SET_GRAPHICS_SETTINGS') {
        received.push({ type: cmd.type, payload: cmd.settings });
      }
      return undefined;
    });

    const presetRec = bus.dispatch({ type: 'SET_GRAPHICS_PRESET', preset: 'high' });
    expect(presetRec.summary).toContain('HIGH');
    expect(received[0]).toEqual({ type: 'SET_GRAPHICS_PRESET', payload: 'high' });

    const ultraRec = bus.dispatch({ type: 'SET_GRAPHICS_PRESET', preset: 'ultra' });
    expect(ultraRec.summary).toContain('Ultra-Max');

    const settingRec = bus.dispatch({
      type: 'SET_GRAPHICS_SETTINGS',
      settings: { dofEnabled: true, dofFocusDistance: 24 },
    });
    expect(settingRec.summary).toContain('2');
    expect(received[2]).toEqual({
      type: 'SET_GRAPHICS_SETTINGS',
      payload: { dofEnabled: true, dofFocusDistance: 24 },
    });

    const singleRec = bus.dispatch({
      type: 'SET_GRAPHICS_SETTINGS',
      settings: { bloomStrength: 0.7 },
    });
    expect(singleRec.summary).toContain('bloomStrength');
  });

  it('keeps Zustand gameStore graphics state synced on preset and partial setting dispatches', () => {
    const store = useGameStore.getState();
    expect(store.graphics).toEqual(DEFAULT_GRAPHICS_SETTINGS);

    store.dispatch({ type: 'SET_GRAPHICS_PRESET', preset: 'low' });
    expect(useGameStore.getState().graphics).toEqual(GRAPHICS_PRESETS.low);

    store.dispatch({
      type: 'SET_GRAPHICS_SETTINGS',
      settings: { dofEnabled: true, dofFocusDistance: 999, renderScale: 0.2 },
    });
    const updated = useGameStore.getState().graphics;
    expect(updated.dofEnabled).toBe(true);
    expect(updated.dofFocusDistance).toBe(120);
    expect(updated.renderScale).toBe(0.75);

    // Restore default Ultra-Max state
    store.dispatch({ type: 'SET_GRAPHICS_PRESET', preset: 'ultra' });
    expect(useGameStore.getState().graphics).toEqual(DEFAULT_GRAPHICS_SETTINGS);
  });
});
