import { describe, expect, it } from 'vitest';
import { VEHICLE_SPECS } from '@/gameplay/VehicleSpecs';

describe('VehicleSpecs', () => {
  it('defines valid positive physics and 4-wheel suspension configs for all Philippine vehicles', () => {
    for (const type of ['jeepney', 'tricycle', 'sportscar', 'police'] as const) {
      const spec = VEHICLE_SPECS[type];
      expect(spec.mass).toBeGreaterThan(300);
      expect(spec.maxEngineForce).toBeGreaterThan(1000);
      expect(spec.maxSpeedKmh).toBeGreaterThan(50);
      expect(spec.wheelRadius).toBeGreaterThan(0.2);
      expect(spec.suspensionRestLength).toBeGreaterThan(0.2);
      expect(spec.wheels.length).toBe(4);
      expect(spec.wheels.some((w) => w.isFront)).toBe(true);
      expect(spec.wheels.some((w) => w.isDriven)).toBe(true);
    }
  });

  it('gives Coastal GT higher top speed than Jeepney and Tricycle', () => {
    expect(VEHICLE_SPECS.sportscar.maxSpeedKmh).toBeGreaterThan(VEHICLE_SPECS.jeepney.maxSpeedKmh);
    expect(VEHICLE_SPECS.jeepney.maxSpeedKmh).toBeGreaterThan(VEHICLE_SPECS.tricycle.maxSpeedKmh);
  });
});
