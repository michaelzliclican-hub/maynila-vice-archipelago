import * as THREE from 'three';
import { getWaveHeight } from './WaterPhysics';

export interface ShipPosition {
  id: string;
  x: number;
  z: number;
}

export const HORIZON_Z_MIN = -390;
export const HORIZON_Z_MAX = 230;
const HORIZON_Z_SPAN = HORIZON_Z_MAX - HORIZON_Z_MIN;

interface BirdState {
  centerX: number;
  centerZ: number;
  baseY: number;
  minY: number;
  maxY: number;
  orbitRadius: number;
  angularSpeed: number;
  angleOffset: number;
  alongOffset: number;
  acrossOffset: number;
  vertOffset: number;
  flapSpeed: number;
  flapPhase: number;
  flapAmp: number;
  scale: number;
  bobPhase: number;
}

interface ShipState {
  id: string;
  kind: 'roro-ferry' | 'container-cargo';
  x: number;
  z: number;
  y: number;
  speed: number;
  pitch: number;
  roll: number;
  headingYaw: number;
  lengthSample: number;
  beamSample: number;
  draftOffset: number;
  beaconPhase: number;
  root: THREE.Group | null;
  mastheadMat: THREE.MeshStandardMaterial | null;
}

interface ColoredBoxPart {
  w: number;
  h: number;
  d: number;
  x: number;
  y: number;
  z: number;
  color: string;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function wrapHorizonZ(z: number): number {
  const offset = (((z - HORIZON_Z_MIN) % HORIZON_Z_SPAN) + HORIZON_Z_SPAN) % HORIZON_Z_SPAN;
  return HORIZON_Z_MIN + offset;
}

/**
 * Merges axis-aligned box parts into a single non-indexed BufferGeometry with
 * valid position, normal, and vertex color attributes (WebGPU MRT compliant).
 */
function mergeColoredBoxes(parts: ReadonlyArray<ColoredBoxPart>): THREE.BufferGeometry {
  const tempColor = new THREE.Color();
  const baseBox = new THREE.BoxGeometry(1, 1, 1);
  const nonIndexed = baseBox.toNonIndexed();
  baseBox.dispose();

  const srcPos = nonIndexed.getAttribute('position') as THREE.BufferAttribute;
  const srcNorm = nonIndexed.getAttribute('normal') as THREE.BufferAttribute;
  const vertsPerBox = srcPos.count;
  const totalVerts = vertsPerBox * parts.length;

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);

  let out = 0;
  for (const part of parts) {
    tempColor.set(part.color);
    for (let i = 0; i < vertsPerBox; i++) {
      const i3 = i * 3;
      const o3 = out * 3;
      positions[o3] = srcPos.array[i3] * part.w + part.x;
      positions[o3 + 1] = srcPos.array[i3 + 1] * part.h + part.y;
      positions[o3 + 2] = srcPos.array[i3 + 2] * part.d + part.z;

      normals[o3] = srcNorm.array[i3];
      normals[o3 + 1] = srcNorm.array[i3 + 1];
      normals[o3 + 2] = srcNorm.array[i3 + 2];

      colors[o3] = tempColor.r;
      colors[o3 + 1] = tempColor.g;
      colors[o3 + 2] = tempColor.b;
      out++;
    }
  }

  nonIndexed.dispose();

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Builds one tapered seagull wing quad hinged at x = 0 with warm cream inner
 * feathers blending to charcoal wingtips, and valid outward +Y normals.
 */
function buildWingGeometry(side: -1 | 1): THREE.BufferGeometry {
  const tipX = side * 1.06;
  // v0: root front, v1: root back, v2: tip back, v3: tip front
  const v0: [number, number, number] = [0, 0, 0.23];
  const v1: [number, number, number] = [0, 0, -0.21];
  const v2: [number, number, number] = [tipX, 0.05, -0.3];
  const v3: [number, number, number] = [tipX, 0.05, -0.05];

  const cream = new THREE.Color('#f6efe0');
  const charcoal = new THREE.Color('#2f3640');

  const verts = side === -1 ? [v0, v1, v2, v0, v2, v3] : [v0, v3, v2, v0, v2, v1];
  const isTip = side === -1 ? [0, 0, 1, 0, 1, 1] : [0, 1, 1, 0, 1, 0];

  const positions = new Float32Array(verts.length * 3);
  const colors = new Float32Array(verts.length * 3);
  const uvs = new Float32Array(verts.length * 2);

  for (let i = 0; i < verts.length; i++) {
    positions[i * 3] = verts[i][0];
    positions[i * 3 + 1] = verts[i][1];
    positions[i * 3 + 2] = verts[i][2];

    const c = isTip[i] ? charcoal : cream;
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;

    uvs[i * 2] = isTip[i];
    uvs[i * 2 + 1] = (verts[i][2] + 0.3) / 0.53;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

function buildFlockSpecs(): BirdState[] {
  // Curved V-formation offsets (5 birds per flock = 10 birds total)
  const vOffsets: ReadonlyArray<{ along: number; across: number; dy: number }> = [
    { along: 0.0, across: 0.0, dy: 0.4 },
    { along: -2.1, across: -2.5, dy: 0.0 },
    { along: -2.2, across: 2.6, dy: 0.9 },
    { along: -4.7, across: -5.4, dy: -0.5 },
    { along: -4.9, across: 5.5, dy: 1.2 },
  ];

  const flocks = [
    {
      // Sunset Pier flock: cx -198, cz 4, y 18..26
      centerX: -198,
      centerZ: 4,
      baseY: 22.0,
      minY: 18.0,
      maxY: 26.0,
      orbitRadius: 21.5,
      angularSpeed: 0.24,
      angleOffset: 0.3,
      phaseBase: 0.0,
    },
    {
      // Tropical Cove flock: cx -182, cz -332, y 16..24
      centerX: -182,
      centerZ: -332,
      baseY: 20.0,
      minY: 16.0,
      maxY: 24.0,
      orbitRadius: 19.0,
      angularSpeed: -0.22,
      angleOffset: 2.4,
      phaseBase: 3.1,
    },
  ];

  const birds: BirdState[] = [];
  for (const flock of flocks) {
    vOffsets.forEach((off, idx) => {
      birds.push({
        centerX: flock.centerX,
        centerZ: flock.centerZ,
        baseY: flock.baseY,
        minY: flock.minY,
        maxY: flock.maxY,
        orbitRadius: flock.orbitRadius,
        angularSpeed: flock.angularSpeed,
        angleOffset: flock.angleOffset,
        alongOffset: off.along,
        acrossOffset: off.across,
        vertOffset: off.dy,
        flapSpeed: 3.9 + (idx % 3) * 0.35,
        flapPhase: flock.phaseBase + idx * 1.15,
        flapAmp: 0.56 + (idx % 2) * 0.08,
        scale: idx === 0 ? 1.08 : 0.94 + (idx % 3) * 0.05,
        bobPhase: flock.phaseBase + idx * 0.85,
      });
    });
  }

  return birds;
}

function buildRoRoFerryParts(): { hull: ColoredBoxPart[]; windows: ColoredBoxPart[] } {
  // Local +Z is bow (forward), +X is port, -X is starboard
  const hull: ColoredBoxPart[] = [
    // Underwater & lower hull band
    { w: 10.6, h: 1.8, d: 44, x: 0, y: 0.2, z: -0.5, color: '#8f2d27' },
    // Main navy freeboard hull
    { w: 11.2, h: 3.4, d: 46, x: 0, y: 2.8, z: -0.2, color: '#1f3654' },
    // Tapered bow blocks
    { w: 8.6, h: 3.5, d: 4.5, x: 0, y: 2.9, z: 23.4, color: '#1f3654' },
    { w: 5.0, h: 3.4, d: 3.2, x: 0, y: 3.0, z: 26.2, color: '#243f61' },
    // Warm coral-red stripe along hull
    { w: 11.35, h: 0.65, d: 41, x: 0, y: 4.2, z: -0.6, color: '#d9534f' },
    // Main passenger/vehicle deck
    { w: 10.8, h: 2.9, d: 37, x: 0, y: 6.0, z: -1.8, color: '#ece7dc' },
    // Upper passenger deck
    { w: 9.8, h: 2.7, d: 29.5, x: 0, y: 8.8, z: -1.2, color: '#f3efe6' },
    // Bridge superstructure & wings
    { w: 8.8, h: 2.5, d: 9.2, x: 0, y: 11.4, z: 8.6, color: '#f7f4ee' },
    { w: 12.2, h: 1.3, d: 2.4, x: 0, y: 11.9, z: 10.6, color: '#ece7dc' },
    // Top roof trim
    { w: 9.2, h: 0.45, d: 9.8, x: 0, y: 12.85, z: 8.6, color: '#334155' },
    // Smokestack / funnel (warm Manila accent)
    { w: 3.0, h: 4.2, d: 4.6, x: 0, y: 12.2, z: -7.5, color: '#e1523d' },
    { w: 3.15, h: 0.9, d: 4.75, x: 0, y: 14.3, z: -7.5, color: '#1e293b' },
    // Radar mast
    { w: 0.42, h: 6.2, d: 0.42, x: 0, y: 16.0, z: 8.6, color: '#cbd5e1' },
    { w: 2.4, h: 0.25, d: 0.25, x: 0, y: 17.4, z: 8.6, color: '#94a3b8' },
  ];

  const windows: ColoredBoxPart[] = [
    // Lower deck cabin window strips (port & starboard)
    { w: 0.18, h: 0.65, d: 26, x: 5.44, y: 6.25, z: -1.5, color: '#ffd996' },
    { w: 0.18, h: 0.65, d: 26, x: -5.44, y: 6.25, z: -1.5, color: '#ffd996' },
    // Upper deck window strips
    { w: 0.18, h: 0.65, d: 22, x: 4.94, y: 9.0, z: -0.9, color: '#ffe4b0' },
    { w: 0.18, h: 0.65, d: 22, x: -4.94, y: 9.0, z: -0.9, color: '#ffe4b0' },
    // Forward bridge windows
    { w: 7.4, h: 0.72, d: 0.2, x: 0, y: 11.95, z: 13.25, color: '#ffe8ba' },
    { w: 0.2, h: 0.7, d: 2.1, x: 6.12, y: 11.95, z: 10.6, color: '#ffe8ba' },
    { w: 0.2, h: 0.7, d: 2.1, x: -6.12, y: 11.95, z: 10.6, color: '#ffe8ba' },
  ];

  return { hull, windows };
}

function buildContainerShipParts(): { hull: ColoredBoxPart[]; windows: ColoredBoxPart[] } {
  const hull: ColoredBoxPart[] = [
    // Anti-fouling red lower hull
    { w: 12.2, h: 2.0, d: 57, x: 0, y: 0.3, z: 0, color: '#7f2424' },
    // Dark slate cargo hull
    { w: 12.8, h: 4.2, d: 59, x: 0, y: 3.4, z: 0, color: '#26323f' },
    // Tapered bow
    { w: 9.6, h: 4.2, d: 5.5, x: 0, y: 3.6, z: 30.8, color: '#26323f' },
    { w: 5.4, h: 4.0, d: 3.6, x: 0, y: 3.8, z: 34.4, color: '#2f3d4d' },
    // Aft deckhouse / bridge superstructure
    { w: 10.4, h: 6.2, d: 8.6, x: 0, y: 8.6, z: -21.2, color: '#e6e2d8' },
    { w: 11.4, h: 2.6, d: 4.2, x: 0, y: 12.9, z: -19.8, color: '#f1ede4' },
    // Smokestack behind bridge
    { w: 2.8, h: 4.8, d: 3.4, x: 0, y: 12.2, z: -26.2, color: '#d97706' },
    { w: 2.95, h: 1.0, d: 3.55, x: 0, y: 14.5, z: -26.2, color: '#1e293b' },
    // Aft radar mast
    { w: 0.42, h: 6.4, d: 0.42, x: 0, y: 17.2, z: -20.0, color: '#cbd5e1' },
    // Forward masthead spar
    { w: 0.38, h: 7.4, d: 0.38, x: 0, y: 9.4, z: 29.5, color: '#94a3b8' },
  ];

  // Layered container stacks along cargo deck (varied maritime colors)
  const containerColors = ['#c2410c', '#0f766e', '#1d4ed8', '#b45309', '#991b1b', '#334155'];
  const bayZs = [19.5, 9.8, 0.2, -9.4];
  let cIdx = 0;
  for (let b = 0; b < bayZs.length; b++) {
    const bz = bayZs[b];
    const tiers = b === 0 ? 2 : 3;
    for (let t = 0; t < tiers; t++) {
      const y = 6.6 + t * 2.15;
      for (const side of [-1, 0, 1]) {
        const cx = side * 3.55;
        hull.push({
          w: 3.25,
          h: 2.0,
          d: 8.6,
          x: cx,
          y,
          z: bz,
          color: containerColors[cIdx++ % containerColors.length],
        });
      }
    }
  }

  const windows: ColoredBoxPart[] = [
    // Bridge front windows facing forward (+Z)
    { w: 9.2, h: 0.8, d: 0.22, x: 0, y: 13.0, z: -17.65, color: '#ffe5ad' },
    // Bridge side windows
    { w: 0.22, h: 0.72, d: 3.4, x: 5.74, y: 13.0, z: -19.8, color: '#ffe5ad' },
    { w: 0.22, h: 0.72, d: 3.4, x: -5.74, y: 13.0, z: -19.8, color: '#ffe5ad' },
    // Crew deck porthole strips
    { w: 8.0, h: 0.55, d: 0.2, x: 0, y: 9.2, z: -16.85, color: '#ffd38a' },
    { w: 8.0, h: 0.55, d: 0.2, x: 0, y: 10.7, z: -16.85, color: '#ffd38a' },
  ];

  return { hull, windows };
}

/**
 * Living Manila Bay coastal wildlife & distant maritime traffic:
 * - 10 lean soaring seagulls in 2 curved V-shaped flocks (Sunset Pier & Tropical Cove)
 * - 2 distant Manila Bay horizon ships (coastal Ro-Ro ferry & container cargo ship)
 *
 * Headless-safe when `scene === null`. Every BufferGeometry carries valid normals
 * for WebGPU MRT compatibility.
 */
export class CoastalLifeSystem {
  private readonly scene: THREE.Scene | null;
  private readonly group = new THREE.Group();
  private readonly geos: THREE.BufferGeometry[] = [];
  private readonly mats: THREE.Material[] = [];

  private readonly birds: BirdState[];
  private readonly ships: ShipState[];

  private leftWingMesh: THREE.InstancedMesh | null = null;
  private rightWingMesh: THREE.InstancedMesh | null = null;
  private shipWindowMat: THREE.MeshStandardMaterial | null = null;
  private portBeaconMat: THREE.MeshStandardMaterial | null = null;
  private starboardBeaconMat: THREE.MeshStandardMaterial | null = null;

  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpBirdMat = new THREE.Matrix4();
  private readonly tmpWingMat = new THREE.Matrix4();
  private readonly tmpOutMat = new THREE.Matrix4();
  private readonly tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly zAxis = new THREE.Vector3(0, 0, 1);
  private readonly tmpWingQuat = new THREE.Quaternion();
  private readonly zeroVec = new THREE.Vector3(0, 0, 0);
  private readonly unitScale = new THREE.Vector3(1, 1, 1);

  private disposed = false;

  constructor(scene: THREE.Scene | null) {
    this.scene = scene;
    this.birds = buildFlockSpecs();
    this.ships = [
      {
        id: 'roro-ferry',
        kind: 'roro-ferry',
        x: -318,
        z: -110,
        y: getWaveHeight(-318, -110, 0, 0),
        speed: 2.8,
        pitch: 0,
        roll: 0,
        headingYaw: 0, // +Z
        lengthSample: 13.0,
        beamSample: 5.0,
        draftOffset: -0.35,
        beaconPhase: 0.0,
        root: null,
        mastheadMat: null,
      },
      {
        id: 'container-cargo',
        kind: 'container-cargo',
        x: -352,
        z: 70,
        y: getWaveHeight(-352, 70, 0, 0),
        speed: -2.2,
        pitch: 0,
        roll: 0,
        headingYaw: Math.PI, // -Z
        lengthSample: 16.0,
        beamSample: 5.6,
        draftOffset: -0.45,
        beaconPhase: 1.9,
        root: null,
        mastheadMat: null,
      },
    ];

    if (!scene) {
      return;
    }

    this.group.name = 'coastal-life-system';
    this.initSeagulls();
    this.initShips();
    scene.add(this.group);
    this.update(0, 0, 0, 0);
  }

  private initSeagulls(): void {
    const leftGeo = buildWingGeometry(-1);
    const rightGeo = buildWingGeometry(1);
    this.geos.push(leftGeo, rightGeo);

    const wingMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.78,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    this.mats.push(wingMat);

    // 2 draw calls total for all 10 soaring seagulls (left + right hinged wings)
    const leftMesh = new THREE.InstancedMesh(leftGeo, wingMat, this.birds.length);
    const rightMesh = new THREE.InstancedMesh(rightGeo, wingMat, this.birds.length);
    leftMesh.name = 'coastal-seagulls-left-wings';
    rightMesh.name = 'coastal-seagulls-right-wings';
    leftMesh.frustumCulled = false;
    rightMesh.frustumCulled = false;
    leftMesh.castShadow = false;
    leftMesh.receiveShadow = false;
    rightMesh.castShadow = false;
    rightMesh.receiveShadow = false;

    this.leftWingMesh = leftMesh;
    this.rightWingMesh = rightMesh;
    this.group.add(leftMesh, rightMesh);
  }

  private initShips(): void {
    const hullMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.72,
      metalness: 0.12,
    });
    const windowMat = new THREE.MeshStandardMaterial({
      color: '#ffd996',
      emissive: '#ffb84d',
      emissiveIntensity: 0.3,
      roughness: 0.32,
      metalness: 0.08,
    });
    const portMat = new THREE.MeshStandardMaterial({
      color: '#ff3b30',
      emissive: '#ff2b20',
      emissiveIntensity: 0.45,
      roughness: 0.25,
      metalness: 0.05,
    });
    const starboardMat = new THREE.MeshStandardMaterial({
      color: '#22e56b',
      emissive: '#10d85e',
      emissiveIntensity: 0.45,
      roughness: 0.25,
      metalness: 0.05,
    });
    const beaconGeo = new THREE.BoxGeometry(0.95, 0.95, 0.95);
    this.geos.push(beaconGeo);
    this.mats.push(hullMat, windowMat, portMat, starboardMat);

    this.shipWindowMat = windowMat;
    this.portBeaconMat = portMat;
    this.starboardBeaconMat = starboardMat;

    for (const ship of this.ships) {
      const parts = ship.kind === 'roro-ferry' ? buildRoRoFerryParts() : buildContainerShipParts();
      const hullGeo = mergeColoredBoxes(parts.hull);
      const winGeo = mergeColoredBoxes(parts.windows);
      this.geos.push(hullGeo, winGeo);

      const mastMat = new THREE.MeshStandardMaterial({
        color: '#fff7d6',
        emissive: '#ffe7a3',
        emissiveIntensity: 0.55,
        roughness: 0.2,
        metalness: 0.05,
      });
      this.mats.push(mastMat);

      const root = new THREE.Group();
      root.name = `horizon-ship-${ship.id}`;

      const hullMesh = new THREE.Mesh(hullGeo, hullMat);
      hullMesh.castShadow = false;
      hullMesh.receiveShadow = false;
      root.add(hullMesh);

      const winMesh = new THREE.Mesh(winGeo, windowMat);
      winMesh.castShadow = false;
      winMesh.receiveShadow = false;
      root.add(winMesh);

      const masthead = new THREE.Mesh(beaconGeo, mastMat);
      const portBeacon = new THREE.Mesh(beaconGeo, portMat);
      const starboardBeacon = new THREE.Mesh(beaconGeo, starboardMat);

      if (ship.kind === 'roro-ferry') {
        masthead.position.set(0, 19.3, 8.6);
        portBeacon.position.set(6.2, 12.6, 10.8);
        starboardBeacon.position.set(-6.2, 12.6, 10.8);
      } else {
        masthead.position.set(0, 20.6, -20.0);
        portBeacon.position.set(5.9, 13.8, -19.2);
        starboardBeacon.position.set(-5.9, 13.8, -19.2);
      }

      root.add(masthead, portBeacon, starboardBeacon);
      ship.root = root;
      ship.mastheadMat = mastMat;
      this.group.add(root);
    }
  }

  public update(dt: number, elapsedSec: number, nightFactor: number, rainIntensity: number): void {
    if (this.disposed) return;

    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    const t = Number.isFinite(elapsedSec) ? elapsedSec : 0;
    const night = clamp01(nightFactor);
    const rain = clamp01(rainIntensity);

    // Advance distant horizon ships north/south and wrap cleanly within Manila Bay bounds
    for (const ship of this.ships) {
      ship.z = wrapHorizonZ(ship.z + ship.speed * safeDt);

      const centerH = getWaveHeight(ship.x, ship.z, t, rain);
      const dir = ship.speed >= 0 ? 1 : -1;
      const bowH = getWaveHeight(ship.x, ship.z + dir * ship.lengthSample, t, rain);
      const sternH = getWaveHeight(ship.x, ship.z - dir * ship.lengthSample, t, rain);
      const portH = getWaveHeight(ship.x + dir * ship.beamSample, ship.z, t, rain);
      const starboardH = getWaveHeight(ship.x - dir * ship.beamSample, ship.z, t, rain);

      // Gentle weighty heave, pitch, and roll for distant ships
      ship.y = centerH + ship.draftOffset;
      ship.pitch = ((sternH - bowH) / (ship.lengthSample * 2)) * 0.42;
      ship.roll = ((portH - starboardH) / (ship.beamSample * 2)) * 0.35;

      if (ship.root) {
        ship.root.position.set(ship.x, ship.y, ship.z);
        ship.root.rotation.order = 'YXZ';
        ship.root.rotation.set(ship.pitch, ship.headingYaw, ship.roll);
      }

      if (ship.mastheadMat) {
        const pulse = 0.8 + 0.2 * Math.sin(t * 2.1 + ship.beaconPhase);
        ship.mastheadMat.emissiveIntensity = (0.45 + night * 2.6 + rain * 0.4) * pulse;
      }
    }

    // Update dusk/night emissive glow for windows and port/starboard nav beacons
    if (this.shipWindowMat) {
      this.shipWindowMat.emissiveIntensity = 0.24 + night * 2.05 + rain * 0.18;
    }
    if (this.portBeaconMat) {
      this.portBeaconMat.emissiveIntensity = 0.35 + night * 2.5 + rain * 0.4;
    }
    if (this.starboardBeaconMat) {
      this.starboardBeaconMat.emissiveIntensity = 0.35 + night * 2.5 + rain * 0.4;
    }

    // Update soaring seagull wing instances
    if (this.leftWingMesh && this.rightWingMesh) {
      const rainFlapScale = 1.0 - rain * 0.14;
      for (let i = 0; i < this.birds.length; i++) {
        const b = this.birds[i];
        const angle = b.angleOffset + t * b.angularSpeed;
        const cosA = Math.cos(angle);
        const sinA = Math.sin(angle);

        // Tangent unit vector along circular orbit
        const sign = b.angularSpeed >= 0 ? 1 : -1;
        const tx = -sinA * sign;
        const tz = cosA * sign;
        // Outward normal vector (perp to tangent in XZ)
        const ox = cosA;
        const oz = sinA;

        const baseX = b.centerX + cosA * b.orbitRadius;
        const baseZ = b.centerZ + sinA * b.orbitRadius;

        const x = baseX + tx * b.alongOffset + ox * b.acrossOffset;
        const z = baseZ + tz * b.alongOffset + oz * b.acrossOffset;
        const bob = Math.sin(t * 0.85 + b.bobPhase) * 1.15;
        const y = Math.min(b.maxY, Math.max(b.minY, b.baseY + b.vertOffset + bob));

        const yaw = Math.atan2(tx, tz);
        // Bank inward into the circular orbit
        const bank = sign * (0.28 + 0.08 * Math.sin(t * 0.65 + b.bobPhase));
        const pitch = Math.cos(t * 0.85 + b.bobPhase) * 0.09;

        this.tmpEuler.set(pitch, yaw, bank, 'YXZ');
        this.tmpQuat.setFromEuler(this.tmpEuler);
        this.tmpPos.set(x, y, z);
        this.tmpScale.setScalar(b.scale);
        this.tmpBirdMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);

        // Graceful flapping with slight glide modulation
        const glideEnv = 0.72 + 0.28 * Math.sin(t * 0.55 + b.flapPhase * 0.7);
        const flap =
          Math.sin(t * b.flapSpeed * rainFlapScale + b.flapPhase) * b.flapAmp * glideEnv + 0.08;

        // Right wing (+X) lifts up with +Z rotation; left wing (-X) lifts up with -Z rotation
        this.tmpWingQuat.setFromAxisAngle(this.zAxis, -flap);
        this.tmpWingMat.compose(this.zeroVec, this.tmpWingQuat, this.unitScale);
        this.tmpOutMat.multiplyMatrices(this.tmpBirdMat, this.tmpWingMat);
        this.leftWingMesh.setMatrixAt(i, this.tmpOutMat);

        this.tmpWingQuat.setFromAxisAngle(this.zAxis, flap);
        this.tmpWingMat.compose(this.zeroVec, this.tmpWingQuat, this.unitScale);
        this.tmpOutMat.multiplyMatrices(this.tmpBirdMat, this.tmpWingMat);
        this.rightWingMesh.setMatrixAt(i, this.tmpOutMat);
      }

      this.leftWingMesh.instanceMatrix.needsUpdate = true;
      this.rightWingMesh.instanceMatrix.needsUpdate = true;
    }
  }

  public getBirdCount(): number {
    return this.birds.length;
  }

  public getShipCount(): number {
    return this.ships.length;
  }

  public getShipPositions(): Array<{ id: string; x: number; z: number }> {
    return this.ships.map((s) => ({ id: s.id, x: s.x, z: s.z }));
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    if (this.scene) {
      this.scene.remove(this.group);
    }

    for (const geo of this.geos) {
      geo.dispose();
    }
    for (const mat of this.mats) {
      mat.dispose();
    }
    this.geos.length = 0;
    this.mats.length = 0;
    this.leftWingMesh = null;
    this.rightWingMesh = null;
    this.shipWindowMat = null;
    this.portBeaconMat = null;
    this.starboardBeaconMat = null;
  }
}
