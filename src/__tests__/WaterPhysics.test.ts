import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  BUOYANCY_EQUILIBRIUM_DEPTH,
  OCEAN_BASE_Y,
  PIER_BOUNDS,
  RIVER_BASE_Y,
  SHORE_X,
  computeBuoyancyAccel,
  getWaveHeight,
  getWaveNormal,
  isPointInRiver,
  isPointInWater,
} from '@/gameplay/WaterPhysics';
import { BoatController, DEFAULT_BOAT_SPECS, createWakeFoamTexture } from '@/gameplay/BoatController';
import { createBoatRig } from '@/gameplay/BoatFactory';

describe('WaterPhysics', () => {
  it('exposes verified ocean, river, and shoreline constants', () => {
    expect(OCEAN_BASE_Y).toBe(-0.25);
    expect(RIVER_BASE_Y).toBe(0.025);
    expect(SHORE_X).toBe(-175.5);
  });

  it('classifies Manila Bay, Pasig River, and dry land accurately', () => {
    // Manila Bay ocean
    expect(isPointInWater(-200, 0)).toBe(true);
    expect(isPointInRiver(-200, 0)).toBe(false);

    // Pasig River channel
    expect(isPointInRiver(0, -264)).toBe(true);
    expect(isPointInWater(0, -264)).toBe(true);
    expect(isPointInRiver(220, -236)).toBe(true);
    expect(isPointInRiver(220, -292)).toBe(true);

    // Outside river channel (east / north / south)
    expect(isPointInRiver(225, -264)).toBe(false);
    expect(isPointInRiver(0, -230)).toBe(false);
    expect(isPointInRiver(0, -300)).toBe(false);

    // Dry land (Baywalk, CBD, Old Town)
    expect(isPointInWater(-160, 20)).toBe(false);
    expect(isPointInWater(45, -135)).toBe(false);
    expect(isPointInWater(20, 40)).toBe(false);
  });

  it('scales wave height amplitude with rainIntensity and stays gentler in the river', () => {
    let minDry = Infinity;
    let maxDry = -Infinity;
    let minStorm = Infinity;
    let maxStorm = -Infinity;
    let minRiver = Infinity;
    let maxRiver = -Infinity;

    for (let t = 0; t < 20; t += 0.25) {
      const hDry = getWaveHeight(-220, 40, t, 0);
      const hStorm = getWaveHeight(-220, 40, t, 1);
      const hRiver = getWaveHeight(10, -264, t, 0);

      minDry = Math.min(minDry, hDry);
      maxDry = Math.max(maxDry, hDry);
      minStorm = Math.min(minStorm, hStorm);
      maxStorm = Math.max(maxStorm, hStorm);
      minRiver = Math.min(minRiver, hRiver);
      maxRiver = Math.max(maxRiver, hRiver);
    }

    const dryAmp = (maxDry - minDry) * 0.5;
    const stormAmp = (maxStorm - minStorm) * 0.5;
    const riverAmp = (maxRiver - minRiver) * 0.5;

    // Centered around base elevations
    expect(Math.abs((minDry + maxDry) * 0.5 - OCEAN_BASE_Y)).toBeLessThan(0.12);
    expect(Math.abs((minRiver + maxRiver) * 0.5 - RIVER_BASE_Y)).toBeLessThan(0.05);

    // Monsoon storm swells significantly larger than dry swells
    expect(stormAmp).toBeGreaterThan(dryAmp * 2.0);
    expect(dryAmp).toBeLessThanOrEqual(0.24);
    expect(stormAmp).toBeLessThanOrEqual(0.6);

    // River ripples gentler than ocean swells
    expect(riverAmp).toBeLessThan(dryAmp);
  });

  it('returns normalized upward-pointing wave normals', () => {
    const samples: Array<[number, number, number, number]> = [
      [-210, 30, 1.2, 0],
      [-240, -120, 4.7, 1],
      [25, -264, 2.3, 0.5],
      [-172, -264, 3.1, 0.2],
    ];

    for (const [x, z, t, rain] of samples) {
      const n = getWaveNormal(x, z, t, rain);
      const len = Math.hypot(n.x, n.y, n.z);
      expect(len).toBeCloseTo(1, 5);
      expect(n.y).toBeGreaterThan(0);
    }
  });

  it('computes spring-damper buoyancy acceleration with equilibrium and damping', () => {
    expect(computeBuoyancyAccel(0, 0)).toBe(0);
    expect(computeBuoyancyAccel(-0.5, -3)).toBe(0);

    // Equilibrium cancels gravity (~9.81 m/s^2)
    expect(computeBuoyancyAccel(BUOYANCY_EQUILIBRIUM_DEPTH, 0)).toBeCloseTo(9.81, 2);

    // Moving downward (splashing in) increases upward resistance
    const accelDown = computeBuoyancyAccel(0.5, -4);
    const accelStill = computeBuoyancyAccel(0.5, 0);
    const accelUp = computeBuoyancyAccel(0.5, 4);
    expect(accelDown).toBeGreaterThan(accelStill);
    expect(accelStill).toBeGreaterThan(accelUp);
  });
});

describe('BoatFactory', () => {
  it('builds bangka and speedboat rigs with valid WebGPU MRT normals and lean tri counts', () => {
    for (const variant of ['bangka', 'speedboat'] as const) {
      const rig = createBoatRig(variant);
      let tris = 0;
      let meshCount = 0;

      rig.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          meshCount++;
          const geo = obj.geometry;
          expect(geo.attributes.normal).toBeDefined();
          expect(geo.attributes.normal.count).toBe(geo.attributes.position.count);
          tris += geo.index ? geo.index.count / 3 : geo.attributes.position.count / 3;
        }
      });

      expect(meshCount).toBeGreaterThan(8);
      expect(tris).toBeGreaterThanOrEqual(180);
      expect(tris).toBeLessThanOrEqual(750);
      expect(rig.propeller.children.length).toBeGreaterThanOrEqual(4);
      rig.dispose();
    }
  });
});

describe('BoatController (headless scene = null)', () => {
  it('spawns default boats clear of land and Sunset Pier', () => {
    const ctrl = new BoatController(null, DEFAULT_BOAT_SPECS);

    for (const spec of DEFAULT_BOAT_SPECS) {
      const snap = ctrl.getBoatById(spec.id);
      expect(snap).not.toBeNull();
      expect(isPointInWater(snap!.x, snap!.z)).toBe(true);
      const insidePier =
        snap!.x >= PIER_BOUNDS.minX &&
        snap!.x <= PIER_BOUNDS.maxX &&
        snap!.z >= PIER_BOUNDS.minZ &&
        snap!.z <= PIER_BOUNDS.maxZ;
      expect(insidePier).toBe(false);
    }

    expect(ctrl.getBlips()).toHaveLength(2);
    expect(ctrl.getBlips()[0].kind).toBe('boat');
    ctrl.dispose();
  });

  it('spawns boat-bangka-pier well clear of Sunset Pier and cruises smoothly into open water', () => {
    const ctrl = new BoatController(null, DEFAULT_BOAT_SPECS);
    const start = ctrl.getBoatById('boat-bangka-pier')!;

    expect(start.z - PIER_BOUNDS.maxZ).toBeGreaterThan(15);

    let snap = start;
    for (let i = 0; i < 60; i++) {
      snap = ctrl.stepActiveBoat('boat-bangka-pier', 0.033, { throttle: 1, steer: 0 }, i * 0.033, 0)!;
    }

    // Drives cleanly south-west away from Sunset Pier toward Manila Bay & Buoy Gate 1 without wedging
    expect(snap.z).toBeGreaterThan(start.z + 10);
    expect(snap.x).toBeLessThan(start.x);
    expect(snap.speedKmh).toBeGreaterThan(25);
    expect(snap.z - PIER_BOUNDS.maxZ).toBeGreaterThan(25);
    expect(createWakeFoamTexture()).toBeNull();

    ctrl.dispose();
  });

  it('accelerates, steers, and stays clear of Sunset Pier slab', () => {
    const ctrl = new BoatController(null, [
      {
        id: 'test-boat',
        label: 'Test Speedboat',
        variant: 'speedboat',
        x: -200,
        z: 24,
        yaw: Math.PI, // Facing north directly toward Sunset Pier (z <= 16)
      },
    ]);

    const start = ctrl.getBoatById('test-boat')!;
    let t = 0;
    let maxSpeedKmh = 0;
    let after = start;
    for (let i = 0; i < 60; i++) {
      t += 0.033;
      after = ctrl.stepActiveBoat('test-boat', 0.033, { throttle: 1, steer: 0 }, t, 0.2)!;
      maxSpeedKmh = Math.max(maxSpeedKmh, after.speedKmh);
    }

    expect(maxSpeedKmh).toBeGreaterThan(20);
    // Boat must be blocked south of Sunset Pier + clearance margin
    expect(after.z).toBeGreaterThanOrEqual(PIER_BOUNDS.maxZ + 3.0);

    // Steering left turns yaw positive
    const beforeYaw = after.yaw;
    const turned = ctrl.stepActiveBoat('test-boat', 0.033, { throttle: 1, steer: 1 }, t + 0.033, 0.2)!;
    expect(turned.yaw).toBeGreaterThan(beforeYaw);

    ctrl.reset();
    expect(ctrl.getBoatById('test-boat')!.x).toBe(-200);
    expect(ctrl.getBoatById('test-boat')!.z).toBe(24);
    expect(ctrl.getBoatById('test-boat')!.speedKmh).toBe(0);
    ctrl.dispose();
  });

  it('allows cruising east into Pasig River channel up to x <= 185', () => {
    const ctrl = new BoatController(null, [
      {
        id: 'river-boat',
        label: 'River Bangka',
        variant: 'bangka',
        x: -186,
        z: -264,
        yaw: Math.PI * 0.5, // Facing +X (east into Pasig River)
      },
    ]);

    let snap = ctrl.getBoatById('river-boat')!;
    for (let i = 0; i < 200; i++) {
      snap = ctrl.stepActiveBoat('river-boat', 0.05, { throttle: 1, steer: 0 }, i * 0.05, 0)!;
    }
    expect(snap.x).toBeGreaterThan(-170);
    expect(snap.x).toBeLessThanOrEqual(185);
    expect(snap.z).toBeGreaterThanOrEqual(-286);
    expect(snap.z).toBeLessThanOrEqual(-242);

    const exit = ctrl.getExitPosition('river-boat')!;
    expect(isPointInWater(exit.x, exit.z)).toBe(false);
    ctrl.dispose();
  });

  it('finds nearest boat and returns safe exit positions on pier, cove, and baywalk', () => {
    const ctrl = new BoatController(null, DEFAULT_BOAT_SPECS);

    const nearPier = ctrl.findNearestBoat({ x: -206, y: 0.5, z: 39 }, 12);
    expect(nearPier?.id).toBe('boat-bangka-pier');
    expect(ctrl.findNearestBoat({ x: 0, y: 0, z: 0 }, 12)).toBeNull();

    // Sunset Pier exit lands on pier deck (within pier x/z footprint)
    const pierExit = ctrl.getExitPosition('boat-bangka-pier')!;
    expect(pierExit.x).toBeGreaterThanOrEqual(PIER_BOUNDS.minX);
    expect(pierExit.x).toBeLessThanOrEqual(PIER_BOUNDS.maxX);
    expect(pierExit.z).toBeGreaterThanOrEqual(PIER_BOUNDS.minZ);
    expect(pierExit.z).toBeLessThanOrEqual(PIER_BOUNDS.maxZ);
    expect(pierExit.y).toBeCloseTo(PIER_BOUNDS.topY + 1.0, 2);

    // Tropical Cove exit lands on dry beach east of shoreline
    const coveExit = ctrl.getExitPosition('boat-cove-speed')!;
    expect(isPointInWater(coveExit.x, coveExit.z)).toBe(false);
    expect(coveExit.x).toBeGreaterThan(SHORE_X);

    // Idle update keeps boats floating near wave height
    ctrl.updateIdleBoats(0.05, 1.5, 0.4, null);
    const bobbed = ctrl.getBoatById('boat-bangka-pier')!;
    expect(Math.abs(bobbed.y - OCEAN_BASE_Y)).toBeLessThan(1.0);

    ctrl.dispose();
  });
});
