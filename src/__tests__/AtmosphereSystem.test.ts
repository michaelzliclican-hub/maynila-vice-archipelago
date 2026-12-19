import { describe, expect, it } from 'vitest';
import { computeAtmosphereState } from '@/rendering/AtmosphereSystem';

describe('AtmosphereSystem computeAtmosphereState', () => {
  it('produces low nightFactor at tropical noon and high nightFactor at midnight', () => {
    const noon = computeAtmosphereState(12.0, 'sunny');
    const midnight = computeAtmosphereState(0.5, 'night_neon');
    expect(noon.nightFactor).toBeLessThan(0.1);
    expect(midnight.nightFactor).toBeGreaterThan(0.9);
    expect(noon.sunIntensity).toBeGreaterThan(midnight.sunIntensity);
  });

  it('positions Manila Bay sunset sun to the West (-X) with warm sunset factor and PBR env intensity', () => {
    const sunset = computeAtmosphereState(17.6, 'sunset');
    expect(sunset.sunDirection.x).toBeLessThan(-0.7);
    expect(sunset.sunsetFactor).toBeGreaterThan(0.45);
    expect(sunset.envIntensity).toBeGreaterThan(0.7);
    expect(sunset.rimIntensity).toBeGreaterThan(0.5);
  });

  it('increases fog density and clamps rainIntensity during monsoon storms', () => {
    const clear = computeAtmosphereState(15.8, 'sunny', 0);
    const storm = computeAtmosphereState(15.8, 'monsoon', 1.4);
    expect(storm.rainIntensity).toBe(1);
    expect(storm.fogDensity).toBeGreaterThan(clear.fogDensity);
  });
});
