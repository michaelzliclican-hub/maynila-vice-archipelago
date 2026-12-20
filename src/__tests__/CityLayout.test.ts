import { describe, expect, it } from 'vitest';
import { generateCityLayout, getDistrictAt, getTrafficLightState } from '@/world/CityLayout';

describe('CityLayout procedural Philippine metropolis', () => {
  it('is deterministic for a given seed', () => {
    const a = generateCityLayout(2026);
    const b = generateCityLayout(2026);
    expect(a.buildings.length).toBe(b.buildings.length);
    expect(a.buildings[0]).toEqual(b.buildings[0]);
    expect(a.roadNodes.length).toBe(b.roadNodes.length);
    expect(a.palms.length).toBe(b.palms.length);
  });

  it('populates all iconic Phase 1 & Phase 2 districts', () => {
    const layout = generateCityLayout(2026);
    expect(getDistrictAt(-150, 0)).toBe('baywalk');
    expect(getDistrictAt(40, -120)).toBe('cbd');
    expect(getDistrictAt(40, 110)).toBe('oldtown');
    expect(getDistrictAt(170, 0, 9.2)).toBe('skyway');
    expect(getDistrictAt(-20, -320)).toBe('port_cove');

    expect(layout.buildings.some((b) => b.district === 'cbd')).toBe(true);
    expect(layout.buildings.some((b) => b.district === 'oldtown')).toBe(true);
    expect(layout.palms.length).toBeGreaterThan(20);
    expect(layout.marketStalls.length).toBeGreaterThanOrEqual(8);
    expect(layout.skyway.deckY).toBeGreaterThan(7);
    expect(layout.river.zMax).toBeGreaterThan(layout.river.zMin);
    expect(layout.portContainers.length).toBeGreaterThan(0);
    expect(layout.tropicalCove.radiusX).toBeGreaterThan(10);
    expect(layout.tropicalCove.radiusZ).toBeGreaterThan(10);
    expect(layout.pedestrianRoutes.length).toBeGreaterThan(0);
    expect(layout.destructibleProps.length).toBeGreaterThan(0);
  });

  it('cycles shared intersection traffic lights cleanly across 16s', () => {
    const nsGo = getTrafficLightState(1.0);
    expect(nsGo.nsGreen).toBe(true);
    expect(nsGo.ewRed).toBe(true);

    const nsAmber = getTrafficLightState(6.8);
    expect(nsAmber.nsAmber).toBe(true);

    const ewGo = getTrafficLightState(10.0);
    expect(ewGo.ewGreen).toBe(true);
    expect(ewGo.nsRed).toBe(true);

    const ewAmber = getTrafficLightState(15.0);
    expect(ewAmber.ewAmber).toBe(true);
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

  it('spawns player and hero jeepney/tricycle/sportscar/police cleanly on land', () => {
    const layout = generateCityLayout(2026);
    expect(layout.playerSpawn.position.x).toBeGreaterThan(layout.shoreX);
    const types = new Set(layout.vehicleSpawns.map((v) => v.type));
    expect(types.has('jeepney')).toBe(true);
    expect(types.has('tricycle')).toBe(true);
    expect(types.has('sportscar')).toBe(true);
    expect(types.has('police')).toBe(true);
  });
});
