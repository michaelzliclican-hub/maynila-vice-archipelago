import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  CoastalLifeSystem,
  HORIZON_Z_MAX,
  HORIZON_Z_MIN,
} from '@/gameplay/CoastalLifeSystem';
import { SHORE_X } from '@/gameplay/WaterPhysics';

describe('CoastalLifeSystem', () => {
  it('supports headless lifecycle (scene = null) with 10 birds and 2 horizon ships', () => {
    const sys = new CoastalLifeSystem(null);

    expect(sys.getBirdCount()).toBe(10);
    expect(sys.getShipCount()).toBe(2);

    const initialShips = sys.getShipPositions();
    expect(initialShips).toHaveLength(2);
    expect(initialShips[0].x).toBe(-318);
    expect(initialShips[1].x).toBe(-352);
    for (const ship of initialShips) {
      expect(ship.x).toBeLessThan(SHORE_X);
      expect(ship.z).toBeGreaterThanOrEqual(HORIZON_Z_MIN);
      expect(ship.z).toBeLessThan(HORIZON_Z_MAX);
    }

    expect(() => {
      sys.update(0.016, 0.016, 0.0, 0.0);
      sys.update(0.5, 0.516, 0.85, 0.6);
      sys.dispose();
      sys.dispose();
    }).not.toThrow();
  });

  it('moves horizon ships smoothly north/south and wraps cleanly within Manila Bay bounds', () => {
    const sys = new CoastalLifeSystem(null);
    const start = sys.getShipPositions();

    // Advance by a small step and confirm opposing north/south motion
    sys.update(2.0, 2.0, 0.2, 0.0);
    const afterStep = sys.getShipPositions();
    expect(afterStep[0].x).toBe(-318);
    expect(afterStep[1].x).toBe(-352);
    expect(afterStep[0].z).toBeGreaterThan(start[0].z); // southbound (+Z)
    expect(afterStep[1].z).toBeLessThan(start[1].z); // northbound (-Z)

    // Advance over many steps across multiple full horizon laps and assert clean wrapping
    let elapsed = 2.0;
    for (let i = 0; i < 400; i++) {
      const dt = 3.0;
      elapsed += dt;
      sys.update(dt, elapsed, (i % 10) / 10, i > 200 ? 0.75 : 0.0);
      const pos = sys.getShipPositions();
      for (const ship of pos) {
        expect(Number.isFinite(ship.z)).toBe(true);
        expect(ship.z).toBeGreaterThanOrEqual(HORIZON_Z_MIN);
        expect(ship.z).toBeLessThan(HORIZON_Z_MAX);
        expect(ship.x).toBeLessThan(SHORE_X);
      }
    }

    sys.dispose();
  });

  it('creates WebGPU-MRT-safe geometries with valid normals and cleans up on dispose', () => {
    const scene = new THREE.Scene();
    const sys = new CoastalLifeSystem(scene);

    expect(scene.children).toHaveLength(1);
    let meshCount = 0;
    scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        meshCount++;
        const normalAttr = obj.geometry.getAttribute('normal');
        expect(normalAttr, `Missing normal attribute on ${obj.name || obj.type}`).toBeDefined();
        expect(normalAttr.count).toBeGreaterThan(0);
      }
    });

    // Lean draw call budget: 2 instanced wing meshes + 2*(hull + windows + 3 beacons) = 12
    expect(meshCount).toBe(12);

    sys.update(0.05, 1.25, 0.9, 0.3);
    sys.dispose();
    expect(scene.children).toHaveLength(0);
  });
});
