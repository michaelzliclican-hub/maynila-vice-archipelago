import { describe, expect, it } from 'vitest';
import {
  REPAIR_BAYS,
  REPAIR_COST_PHP,
  applyImpactDamage,
  computeImpactDamage,
  computeRepairCost,
  createCrackedGlassTexture,
  findNearbyRepairBay,
  getDamageStage,
} from '@/gameplay/VehicleDamage';
import {
  DRIFT_POOL,
  SHARD_POOL,
  SKID_POOL,
  SPARK_POOL,
  SPLASH_POOL,
  STEAM_POOL,
  SurfaceFxSystem,
} from '@/gameplay/SurfaceFxSystem';

describe('VehicleDamage', () => {
  it('maps integrity thresholds to the four damage stages', () => {
    expect(getDamageStage(100)).toBe('pristine');
    expect(getDamageStage(85)).toBe('pristine');
    expect(getDamageStage(84.9)).toBe('scratched');
    expect(getDamageStage(60)).toBe('scratched');
    expect(getDamageStage(59.9)).toBe('cracked');
    expect(getDamageStage(30)).toBe('cracked');
    expect(getDamageStage(29.9)).toBe('critical');
    expect(getDamageStage(0)).toBe('critical');
  });

  it('ignores tiny bumps under 4.5 m/s and caps severe crashes at 28 pts', () => {
    expect(computeImpactDamage(0)).toBe(0);
    expect(computeImpactDamage(4.49)).toBe(0);
    expect(computeImpactDamage(4.5)).toBe(0);

    const light = computeImpactDamage(7);
    const medium = computeImpactDamage(16);
    const severe = computeImpactDamage(40);
    const extreme = computeImpactDamage(120);

    expect(light).toBeGreaterThan(0);
    expect(medium).toBeGreaterThan(light);
    expect(severe).toBeGreaterThan(medium);
    expect(severe).toBeLessThanOrEqual(28);
    expect(extreme).toBe(28);
  });

  it('tracks cracked and critical threshold crossings and clamps integrity to [0, 100]', () => {
    const crackHit = applyImpactDamage(66, 14);
    expect(crackHit.integrity).toBeLessThan(60);
    expect(crackHit.crossedCrackThreshold).toBe(true);
    expect(crackHit.crossedCriticalThreshold).toBe(false);
    expect(crackHit.stage).toBe('cracked');
    expect(crackHit.damageDealt).toBeCloseTo(66 - crackHit.integrity, 5);

    const criticalHit = applyImpactDamage(34, 15);
    expect(criticalHit.integrity).toBeLessThan(30);
    expect(criticalHit.crossedCrackThreshold).toBe(false);
    expect(criticalHit.crossedCriticalThreshold).toBe(true);
    expect(criticalHit.stage).toBe('critical');

    const floorHit = applyImpactDamage(6, 50);
    expect(floorHit.integrity).toBe(0);
    expect(floorHit.damageDealt).toBe(6);
    expect(floorHit.stage).toBe('critical');
  });

  it('computes repair cost with free repair fallback when cash < 500 and rejects full cars', () => {
    expect(computeRepairCost(2500, 62)).toEqual({ costPhp: REPAIR_COST_PHP, canRepair: true });
    expect(computeRepairCost(500, 30)).toEqual({ costPhp: REPAIR_COST_PHP, canRepair: true });
    expect(computeRepairCost(499, 25)).toEqual({ costPhp: 0, canRepair: true });
    expect(computeRepairCost(0, 0)).toEqual({ costPhp: 0, canRepair: true });
    expect(computeRepairCost(2500, 99.5)).toEqual({ costPhp: 0, canRepair: false });
    expect(computeRepairCost(100, 100)).toEqual({ costPhp: 0, canRepair: false });
  });

  it('finds nearby repair bays accurately', () => {
    expect(REPAIR_BAYS).toHaveLength(2);
    expect(findNearbyRepairBay({ x: -124, z: 18 })?.id).toBe('baywalk-auto');
    expect(findNearbyRepairBay({ x: -120, z: 20 })?.id).toBe('baywalk-auto');
    expect(findNearbyRepairBay({ x: 26, z: 78 })?.id).toBe('oldtown-talyer');
    expect(findNearbyRepairBay({ x: 0, z: 0 })).toBeNull();
  });

  it('returns null safely from createCrackedGlassTexture when document is unavailable', () => {
    const tex = createCrackedGlassTexture();
    if (typeof document === 'undefined') {
      expect(tex).toBeNull();
    } else {
      expect(tex).not.toBeNull();
      tex?.dispose();
    }
  });
});

describe('SurfaceFxSystem (headless pools)', () => {
  it('wraps ring-buffer pools without exceeding fixed capacities', () => {
    const fx = new SurfaceFxSystem(null);

    for (let i = 0; i < SKID_POOL + 15; i++) fx.emitSkidMark(i, 0, 0, 0.2);
    for (let i = 0; i < DRIFT_POOL + 10; i++) fx.emitDriftPuff(i, 0, 0, 1, 0);
    fx.emitSparkBurst(0, 1, 0, SPARK_POOL);
    fx.emitSparkBurst(1, 1, 0, 8);
    fx.emitGlassShards(0, 1, 0, SHARD_POOL);
    fx.emitGlassShards(1, 1, 0, 6);
    for (let i = 0; i < STEAM_POOL + 5; i++) fx.emitHoodSteam(0, 1, 0);
    fx.emitWaterSplash(0, 0, 0, 2.5);
    fx.emitWaterSplash(1, 0, 0, 2.5);

    expect(fx.getActiveCounts()).toEqual({
      skids: SKID_POOL,
      drift: DRIFT_POOL,
      sparks: SPARK_POOL,
      shards: SHARD_POOL,
      steam: STEAM_POOL,
      splash: SPLASH_POOL,
    });

    fx.dispose();
  });

  it('expires short-lived FX before long-lived skids and clears immediately', () => {
    const fx = new SurfaceFxSystem(null);

    fx.emitSkidMark(0, 0, 0, 0);
    fx.emitDriftPuff(0, 0, 0);
    fx.emitSparkBurst(0, 1, 0, 4);
    fx.emitGlassShards(0, 1, 0, 3);
    fx.emitHoodSteam(0, 1, 0);
    fx.emitWaterSplash(0, 0, 0, 1);

    // After 0.5s: sparks (0.45s) expired, others still active
    fx.update(0.5);
    let counts = fx.getActiveCounts();
    expect(counts.sparks).toBe(0);
    expect(counts.skids).toBe(1);
    expect(counts.drift).toBe(1);
    expect(counts.shards).toBe(3);
    expect(counts.steam).toBe(1);
    expect(counts.splash).toBe(4);

    // After another 0.5s (1.0s total): drift (0.85s), shards (0.9s), splash (0.75s) expired; steam (1.6s) & skids (4.0s) remain
    fx.update(0.5);
    counts = fx.getActiveCounts();
    expect(counts.drift).toBe(0);
    expect(counts.shards).toBe(0);
    expect(counts.splash).toBe(0);
    expect(counts.steam).toBe(1);
    expect(counts.skids).toBe(1);

    // Clear resets everything immediately
    fx.clear();
    expect(fx.getActiveCounts()).toEqual({
      skids: 0,
      drift: 0,
      sparks: 0,
      shards: 0,
      steam: 0,
      splash: 0,
    });

    // Full expiry check for skids/steam
    fx.emitSkidMark(0, 0, 0, 0);
    fx.emitHoodSteam(0, 1, 0);
    fx.update(4.1);
    expect(fx.getActiveCounts().skids).toBe(0);
    expect(fx.getActiveCounts().steam).toBe(0);

    fx.dispose();
  });
});
