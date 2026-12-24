import { describe, expect, it } from 'vitest';
import { generateCityLayout } from '@/world/CityLayout';
import { AMBIENT_REPAIR_BAYS, AmbientPropsSystem } from '@/gameplay/AmbientPropsSystem';

describe('AmbientPropsSystem (headless)', () => {
  it('exposes the 2 verified auto-repair bay locations and blips', () => {
    expect(AMBIENT_REPAIR_BAYS).toHaveLength(2);
    expect(AMBIENT_REPAIR_BAYS[0]).toMatchObject({ x: -124, z: 18, radius: 6.5, y: 0.095 });
    expect(AMBIENT_REPAIR_BAYS[1]).toMatchObject({ x: 26, z: 78, radius: 6.5, y: 0.155 });

    const sys = new AmbientPropsSystem(null, generateCityLayout(2026));
    const blips = sys.getRepairBayBlips();
    expect(blips).toHaveLength(2);
    for (const blip of blips) {
      expect(blip.kind).toBe('repair');
      expect(blip.label).toBeTruthy();
      expect(blip.color).toMatch(/^#/);
    }
    expect(blips.map((b) => ({ x: b.x, z: b.z }))).toEqual([
      { x: -124, z: 18 },
      { x: 26, z: 78 },
    ]);
    sys.dispose();
  });

  it('initializes lean bunting flag and street-food steam counts without a scene', () => {
    const sys = new AmbientPropsSystem(null, generateCityLayout(2026));
    expect(sys.getFlagCount()).toBeGreaterThan(20);
    expect(sys.getFlagCount()).toBeLessThanOrEqual(100);
    expect(sys.getSteamCount()).toBe(12);
    sys.dispose();
  });

  it('handles repeated update() and dispose() cleanly across weather regimes', () => {
    const sys = new AmbientPropsSystem(null);
    expect(() => {
      for (let i = 0; i < 120; i++) {
        const elapsed = i * 0.05;
        const rain = i > 60 ? 0.85 : 0.0;
        sys.update(0.05, elapsed, rain);
      }
      sys.dispose();
    }).not.toThrow();
  });
});
