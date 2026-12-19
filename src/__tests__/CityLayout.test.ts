import { describe, expect, it } from 'vitest';
import { generateCityLayout, getDistrictAt } from '@/world/CityLayout';

describe('CityLayout procedural Philippine metropolis', () => {
  it('is deterministic for a given seed', () => {
    const a = generateCityLayout(2026);
    const b = generateCityLayout(2026);
    expect(a.buildings.length).toBe(b.buildings.length);
    expect(a.buildings[0]).toEqual(b.buildings[0]);
    expect(a.roadNodes.length).toBe(b.roadNodes.length);
    expect(a.palms.length).toBe(b.palms.length);
  });

  it('populates all three iconic districts', () => {
    const layout = generateCityLayout(2026);
    expect(getDistrictAt(-150, 0)).toBe('baywalk');
    expect(getDistrictAt(40, -120)).toBe('cbd');
    expect(getDistrictAt(40, 110)).toBe('oldtown');

    expect(layout.buildings.some((b) => b.district === 'cbd')).toBe(true);
    expect(layout.buildings.some((b) => b.district === 'oldtown')).toBe(true);
    expect(layout.palms.length).toBeGreaterThan(20);
    expect(layout.marketStalls.length).toBeGreaterThanOrEqual(8);
  });

  it('has a fully connected road graph with zero dead-end nodes', () => {
    const layout = generateCityLayout(2026);
    const nodeIds = new Set(layout.roadNodes.map((n) => n.id));
    expect(layout.roadNodes.length).toBeGreaterThan(40);

    for (const node of layout.roadNodes) {
      expect(node.nextIds.length).toBeGreaterThan(0);
      for (const nextId of node.nextIds) {
        expect(nodeIds.has(nextId)).toBe(true);
      }
    }
  });

  it('ensures no building overlaps any primary road corridor', () => {
    const layout = generateCityLayout(2026);

    for (const b of layout.buildings) {
      for (const r of layout.roads) {
        const rw = r.axis === 'x' ? r.length : r.width;
        const rd = r.axis === 'x' ? r.width : r.length;
        const overlapsX = Math.abs(b.x - r.x) < (b.w + rw) * 0.5;
        const overlapsZ = Math.abs(b.z - r.z) < (b.d + rd) * 0.5;
        expect(overlapsX && overlapsZ).toBe(false);
      }
    }
  });

  it('spawns player and hero jeepney/tricycle/sportscar cleanly on land', () => {
    const layout = generateCityLayout(2026);
    expect(layout.playerSpawn.position.x).toBeGreaterThan(layout.shoreX);
    const types = new Set(layout.vehicleSpawns.map((v) => v.type));
    expect(types.has('jeepney')).toBe(true);
    expect(types.has('tricycle')).toBe(true);
    expect(types.has('sportscar')).toBe(true);
  });
});
