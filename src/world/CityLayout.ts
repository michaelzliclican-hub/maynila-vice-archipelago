import type { DistrictId, Vec3, VehicleType } from '@/engine/types';

export interface RoadSegment {
  id: string;
  axis: 'x' | 'z';
  x: number;
  z: number;
  length: number;
  width: number;
  name: string;
  isBaywalk?: boolean;
}

export interface RoadNode {
  id: string;
  x: number;
  z: number;
  nextIds: string[];
}

export interface BuildingFootprint {
  id: string;
  district: DistrictId;
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  style: 'glass_tower' | 'stepped_tower' | 'colonial' | 'market_shop';
  colorHex: string;
  accentHex: string;
  hasHelipad?: boolean;
  hasBeacon?: boolean;
  billboardIndex?: number;
}

export interface PalmSpec {
  x: number;
  z: number;
  height: number;
  leanAngle: number;
  leanDir: number;
}

export interface StreetLampSpec {
  x: number;
  z: number;
  rotationY: number;
}

export interface MarketStallSpec {
  x: number;
  z: number;
  w: number;
  d: number;
  roofColor: string;
  rotationY: number;
}

export interface RampSpec {
  id: string;
  x: number;
  z: number;
  width: number;
  length: number;
  height: number;
  rotationY: number;
}

export interface VehicleSpawnSpec {
  id: string;
  type: VehicleType;
  label: string;
  position: Vec3;
  yaw: number;
  colorIndex: number;
  isHero?: boolean;
}

export interface CityLayout {
  seed: number;
  worldBounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  shoreX: number;
  promenadeMinX: number;
  promenadeMaxX: number;
  nsAvenues: number[];
  ewStreets: number[];
  roads: RoadSegment[];
  roadNodes: RoadNode[];
  buildings: BuildingFootprint[];
  palms: PalmSpec[];
  streetLamps: StreetLampSpec[];
  marketStalls: MarketStallSpec[];
  ramps: RampSpec[];
  festoonLines: Array<{ x1: number; z1: number; x2: number; z2: number; y: number }>;
  billboards: Array<{ x: number; y: number; z: number; w: number; h: number; rotY: number; texIndex: number }>;
  archway: { x: number; z: number; spanWidth: number; height: number; depth: number; rotY: number };
  pier: { minX: number; maxX: number; minZ: number; maxZ: number; wheelX: number; wheelZ: number };
  playerSpawn: { position: Vec3; yaw: number };
  vehicleSpawns: VehicleSpawnSpec[];
}

export function getDistrictAt(x: number, z: number): DistrictId {
  if (x < -102) return 'baywalk';
  if (z < -10) return 'cbd';
  return 'oldtown';
}

function createRng(seed: number): () => number {
  let state = (seed >>> 0) || 1;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function rectsOverlap(
  ax: number,
  az: number,
  aw: number,
  ad: number,
  bx: number,
  bz: number,
  bw: number,
  bd: number,
  pad = 0,
): boolean {
  return (
    Math.abs(ax - bx) < (aw + bw) * 0.5 + pad &&
    Math.abs(az - bz) < (ad + bd) * 0.5 + pad
  );
}

export function generateCityLayout(seed = 2026): CityLayout {
  const rand = createRng(seed);

  const shoreX = -175;
  const promenadeMinX = -175;
  const promenadeMaxX = -140;

  const nsAvenues = [-130, -30, 70, 170];
  const ewStreets = [-210, -110, -10, 90, 190];
  const roadWidthForNS = (x: number) => (x === -130 ? 20 : 16);
  const roadWidthForEW = 16;

  const roads: RoadSegment[] = [];

  for (const x of nsAvenues) {
    roads.push({
      id: `ns-${x}`,
      axis: 'z',
      x,
      z: -10,
      length: 420,
      width: roadWidthForNS(x),
      name:
        x === -130
          ? 'Roxas Baywalk Blvd'
          : x === -30
            ? 'Ayala Avenue'
            : x === 70
              ? 'Intramuros Drive'
              : 'East Ring Road',
      isBaywalk: x === -130,
    });
  }

  for (const z of ewStreets) {
    roads.push({
      id: `ew-${z}`,
      axis: 'x',
      x: 20,
      z,
      length: 320,
      width: roadWidthForEW,
      name:
        z === -210
          ? 'North Skyline Blvd'
          : z === -110
            ? 'BGC High Street'
            : z === -10
              ? 'Central EDSA Ave'
              : z === 90
                ? 'Poblacion Market Ave'
                : 'South Heritage Blvd',
    });
  }

  // Build guaranteed-connected loop-oriented road graph (two-way right-hand lanes)
  const laneOff = 4.2;
  const nodeMap = new Map<string, RoadNode>();
  const addNode = (id: string, x: number, z: number): RoadNode => {
    const existing = nodeMap.get(id);
    if (existing) return existing;
    const node: RoadNode = { id, x, z, nextIds: [] };
    nodeMap.set(id, node);
    return node;
  };
  const connect = (a: string, b: string) => {
    const na = nodeMap.get(a);
    const nb = nodeMap.get(b);
    if (na && nb && !na.nextIds.includes(b)) {
      na.nextIds.push(b);
    }
  };

  // Outer perimeter clockwise + counter-clockwise loops + inner loops
  // Every intersection (i, j) gets 4 directional approach nodes: N, S, E, W
  const nxCount = nsAvenues.length;
  const nzCount = ewStreets.length;

  for (let i = 0; i < nxCount; i++) {
    for (let j = 0; j < nzCount; j++) {
      const ix = nsAvenues[i];
      const iz = ewStreets[j];
      addNode(`n-${i}-${j}-south`, ix - laneOff, iz); // heading +Z (south)
      addNode(`n-${i}-${j}-north`, ix + laneOff, iz); // heading -Z (north)
      addNode(`n-${i}-${j}-east`, ix, iz + laneOff); // heading +X (east)
      addNode(`n-${i}-${j}-west`, ix, iz - laneOff); // heading -X (west)
    }
  }

  // Connect straight edges + legal corner/turn transitions so no node is ever a dead end
  for (let i = 0; i < nxCount; i++) {
    for (let j = 0; j < nzCount; j++) {
      const s = `n-${i}-${j}-south`;
      const n = `n-${i}-${j}-north`;
      const e = `n-${i}-${j}-east`;
      const w = `n-${i}-${j}-west`;

      if (j < nzCount - 1) connect(s, `n-${i}-${j + 1}-south`);
      else {
        // Bottom edge: turn onto east/west loop
        if (i < nxCount - 1) connect(s, e);
        if (i > 0) connect(s, w);
      }

      if (j > 0) connect(n, `n-${i}-${j - 1}-north`);
      else {
        if (i < nxCount - 1) connect(n, e);
        if (i > 0) connect(n, w);
      }

      if (i < nxCount - 1) connect(e, `n-${i + 1}-${j}-east`);
      else {
        if (j > 0) connect(e, n);
        if (j < nzCount - 1) connect(e, s);
      }

      if (i > 0) connect(w, `n-${i - 1}-${j}-west`);
      else {
        if (j < nzCount - 1) connect(w, s);
        if (j > 0) connect(w, n);
      }

      // Allow inner intersections to turn cleanly for lively traffic flow
      if (i > 0 && j > 0 && i < nxCount - 1 && j < nzCount - 1) {
        if ((i + j) % 2 === 0) {
          connect(s, e);
          connect(n, w);
        } else {
          connect(e, n);
          connect(w, s);
        }
      }
    }
  }

  const roadNodes = Array.from(nodeMap.values());

  // Generate buildings strictly inside city blocks (never overlapping any road corridor!)
  const buildings: BuildingFootprint[] = [];
  const cbdPalette = ['#233e5c', '#1e324a', '#2c4d6b', '#193d4a'];
  const colonialPalette = ['#e8c69b', '#dfb488', '#d9a476', '#f0d7b5'];
  const colonialAccents = ['#b94e36', '#9a3412', '#a16207', '#7c2d12'];
  const marketColors = ['#ef4444', '#0ea5e9', '#f59e0b', '#ec4899', '#10b981', '#8b5cf6'];

  const isClearOfRoads = (bx: number, bz: number, bw: number, bd: number, margin = 5) => {
    for (const r of roads) {
      const rw = r.axis === 'x' ? r.length : r.width;
      const rd = r.axis === 'x' ? r.width : r.length;
      if (rectsOverlap(bx, bz, bw, bd, r.x, r.z, rw, rd, margin)) {
        return false;
      }
    }
    return true;
  };

  let bIdx = 0;
  for (let i = 0; i < nsAvenues.length - 1; i++) {
    const minX = nsAvenues[i] + roadWidthForNS(nsAvenues[i]) * 0.5 + 8;
    const maxX = nsAvenues[i + 1] - roadWidthForNS(nsAvenues[i + 1]) * 0.5 - 8;
    const blockW = maxX - minX;
    const blockCX = (minX + maxX) * 0.5;

    for (let j = 0; j < ewStreets.length - 1; j++) {
      const minZ = ewStreets[j] + roadWidthForEW * 0.5 + 8;
      const maxZ = ewStreets[j + 1] - roadWidthForEW * 0.5 - 8;
      const blockD = maxZ - minZ;
      const blockCZ = (minZ + maxZ) * 0.5;

      const district = getDistrictAt(blockCX, blockCZ);

      // Keep one plaza open in Old Town (center-south block) for colonial fountain/market vibe
      const isOldTownPlaza = i === 1 && j === 2;
      if (isOldTownPlaza) continue;

      if (district === 'cbd') {
        // 2x2 dramatic high-rise glass towers per CBD block
        const subCols = 2;
        const subRows = 2;
        const cellW = blockW / subCols;
        const cellD = blockD / subRows;
        for (let sx = 0; sx < subCols; sx++) {
          for (let sz = 0; sz < subRows; sz++) {
            const cx = minX + (sx + 0.5) * cellW;
            const cz = minZ + (sz + 0.5) * cellD;
            const w = Math.max(18, cellW * (0.66 + rand() * 0.2));
            const d = Math.max(18, cellD * (0.66 + rand() * 0.2));
            const heightBoost = i === 1 && j === 1 ? 36 : i === 2 && j === 1 ? 26 : 0;
            const h = 34 + rand() * 52 + heightBoost;

            if (!isClearOfRoads(cx, cz, w, d, 4)) continue;

            buildings.push({
              id: `bld-${bIdx++}`,
              district: 'cbd',
              x: cx,
              z: cz,
              w,
              d,
              h,
              style: rand() > 0.42 ? 'stepped_tower' : 'glass_tower',
              colorHex: cbdPalette[Math.floor(rand() * cbdPalette.length)],
              accentHex: '#38bdf8',
              hasHelipad: h > 72 && rand() > 0.35,
              hasBeacon: h > 60,
              billboardIndex: rand() > 0.45 ? Math.floor(rand() * 5) : undefined,
            });
          }
        }
      } else {
        // Intramuros Old Town & Poblacion dense colorful low-rise blocks
        const subCols = 2;
        const subRows = 2;
        const cellW = blockW / subCols;
        const cellD = blockD / subRows;
        for (let sx = 0; sx < subCols; sx++) {
          for (let sz = 0; sz < subRows; sz++) {
            const cx = minX + (sx + 0.5) * cellW;
            const cz = minZ + (sz + 0.5) * cellD;
            const w = Math.max(16, cellW * (0.68 + rand() * 0.16));
            const d = Math.max(16, cellD * (0.68 + rand() * 0.16));
            const isMarket = j >= 3 || sx === 0;
            const h = isMarket ? 8 + rand() * 7 : 12 + rand() * 10;

            if (!isClearOfRoads(cx, cz, w, d, 4)) continue;

            buildings.push({
              id: `bld-${bIdx++}`,
              district: 'oldtown',
              x: cx,
              z: cz,
              w,
              d,
              h,
              style: isMarket ? 'market_shop' : 'colonial',
              colorHex: colonialPalette[Math.floor(rand() * colonialPalette.length)],
              accentHex: isMarket
                ? marketColors[Math.floor(rand() * marketColors.length)]
                : colonialAccents[Math.floor(rand() * colonialAccents.length)],
              billboardIndex: isMarket && rand() > 0.4 ? Math.floor(rand() * 5) : undefined,
            });
          }
        }
      }
    }
  }

  // Coconut palms lining Roxas Baywalk promenade and Old Town plaza
  const palms: PalmSpec[] = [];
  for (let z = -200; z <= 190; z += 22) {
    palms.push({
      x: -146 + (rand() - 0.5) * 2.5,
      z: z + (rand() - 0.5) * 3,
      height: 10.5 + rand() * 4.5,
      leanAngle: 0.14 + rand() * 0.18,
      leanDir: -Math.PI * 0.5 + (rand() - 0.5) * 0.7, // lean gracefully toward Manila Bay!
    });
    palms.push({
      x: -168 + (rand() - 0.5) * 2,
      z: z + 11,
      height: 9.5 + rand() * 4,
      leanAngle: 0.12 + rand() * 0.16,
      leanDir: -Math.PI * 0.5 + (rand() - 0.5) * 0.9,
    });
  }
  // Plaza palms
  const plazaCoords: Array<[number, number]> = [
    [2, 22],
    [38, 22],
    [2, 58],
    [38, 58],
  ];
  for (const [px, pz] of plazaCoords) {
    palms.push({
      x: px,
      z: pz,
      height: 10,
      leanAngle: 0.14,
      leanDir: rand() * Math.PI * 2,
    });
  }

  // Streetlamps along Baywalk Blvd, CBD avenues, and Old Town
  const streetLamps: StreetLampSpec[] = [];
  for (let z = -195; z <= 185; z += 28) {
    streetLamps.push({ x: -142.5, z, rotationY: Math.PI * 0.5 });
    streetLamps.push({ x: -117.5, z, rotationY: -Math.PI * 0.5 });
  }
  for (const z of [-110, -10, 90]) {
    for (let x = -95; x <= 145; x += 38) {
      streetLamps.push({ x, z: z - 10.5, rotationY: 0 });
    }
  }

  // Poblacion Market Stalls bordering the Old Town cobblestone plaza
  const marketStalls: MarketStallSpec[] = [];
  const stallColors = ['#ef4444', '#f59e0b', '#06b6d4', '#ec4899', '#22c55e', '#f97316'];
  for (let i = 0; i < 6; i++) {
    marketStalls.push({
      x: -4 + i * 10,
      z: 18,
      w: 6.2,
      d: 4.0,
      roofColor: stallColors[i % stallColors.length],
      rotationY: 0,
    });
    marketStalls.push({
      x: -4 + i * 10,
      z: 62,
      w: 6.2,
      d: 4.0,
      roofColor: stallColors[(i + 3) % stallColors.length],
      rotationY: Math.PI,
    });
  }

  // Glowing Poblacion festoon string lights overhead
  const festoonLines: Array<{ x1: number; z1: number; x2: number; z2: number; y: number }> = [];
  for (let x = -10; x <= 50; x += 15) {
    festoonLines.push({ x1: x, z1: 20, x2: x, z2: 60, y: 7.4 });
  }
  for (let x = -90; x <= 130; x += 28) {
    festoonLines.push({ x1: x, z1: 81, x2: x, z2: 99, y: 8.6 });
  }

  // Hero billboards along Baywalk / CBD / Poblacion
  const billboards = [
    { x: -102, y: 17, z: -48, w: 18, h: 9, rotY: -Math.PI * 0.5, texIndex: 0 },
    { x: -102, y: 15, z: 36, w: 16, h: 8, rotY: -Math.PI * 0.5, texIndex: 4 },
    { x: 20, y: 20, z: -146, w: 20, h: 10, rotY: 0, texIndex: 2 },
    { x: 20, y: 12, z: 42, w: 14, h: 7, rotY: Math.PI, texIndex: 1 },
    { x: -58, y: 14, z: 122, w: 16, h: 8, rotY: -Math.PI * 0.5, texIndex: 3 },
  ];

  // Driveable Skyway Jump Ramp along BGC High Street
  const ramps: RampSpec[] = [
    {
      id: 'ramp-skyway',
      x: 20,
      z: -110,
      width: 9,
      length: 22,
      height: 4.5,
      rotationY: Math.PI * 0.5,
    },
    {
      id: 'ramp-baywalk',
      x: -130,
      z: -70,
      width: 7,
      length: 16,
      height: 3.1,
      rotationY: 0,
    },
  ];

  // Intramuros drive-through stone archway gate spanning Poblacion Market Ave entering Old Town
  const archway = {
    x: -88,
    z: 90,
    spanWidth: 22,
    height: 12.5,
    depth: 5.5,
    rotY: Math.PI * 0.5,
  };

  // Sunset Pier & Maynila Eye Ferris Wheel jutting west into Manila Bay
  const pier = {
    minX: -242,
    maxX: -174,
    minZ: -16,
    maxZ: 16,
    wheelX: -218,
    wheelZ: -2,
  };

  // Hero starting line right on Roxas Baywalk overlooking Manila Bay sunset + Jeepney, Tricycle & Sports Car
  const playerSpawn = {
    position: { x: -148, y: 1.4, z: 22 },
    yaw: Math.PI * 0.62,
  };

  const vehicleSpawns: VehicleSpawnSpec[] = [
    {
      id: 'hero-jeepney',
      type: 'jeepney',
      label: 'Maynila Pride Jeepney',
      position: { x: -134.5, y: 1.4, z: 10 },
      yaw: 0,
      colorIndex: 0,
      isHero: true,
    },
    {
      id: 'hero-tricycle',
      type: 'tricycle',
      label: 'TODA #08 Tricycle',
      position: { x: -136, y: 1.3, z: 24 },
      yaw: 0.12,
      colorIndex: 0,
      isHero: true,
    },
    {
      id: 'hero-sportscar',
      type: 'sportscar',
      label: 'Coastal GT Sunset',
      position: { x: -125.5, y: 1.2, z: 16 },
      yaw: Math.PI,
      colorIndex: 0,
      isHero: true,
    },
    {
      id: 'cbd-jeepney',
      type: 'jeepney',
      label: 'Baywalk Star Jeepney',
      position: { x: 28, y: 1.4, z: -102 },
      yaw: Math.PI * 0.5,
      colorIndex: 1,
    },
    {
      id: 'cbd-sportscar',
      type: 'sportscar',
      label: 'BGC Azure GT',
      position: { x: 64, y: 1.2, z: -138 },
      yaw: 0,
      colorIndex: 1,
    },
    {
      id: 'oldtown-jeepney',
      type: 'jeepney',
      label: 'Haring Kalsada Jeepney',
      position: { x: 18, y: 1.4, z: 86 },
      yaw: Math.PI * 0.5,
      colorIndex: 2,
    },
    {
      id: 'oldtown-tricycle',
      type: 'tricycle',
      label: 'Poblacion Tricycle',
      position: { x: 22, y: 1.3, z: 42 },
      yaw: -Math.PI * 0.4,
      colorIndex: 1,
    },
  ];

  return {
    seed,
    worldBounds: { minX: -260, maxX: 240, minZ: -260, maxZ: 250 },
    shoreX,
    promenadeMinX,
    promenadeMaxX,
    nsAvenues,
    ewStreets,
    roads,
    roadNodes,
    buildings,
    palms,
    streetLamps,
    marketStalls,
    ramps,
    festoonLines,
    billboards,
    archway,
    pier,
    playerSpawn,
    vehicleSpawns,
  };
}
