import * as THREE from 'three';
import { getTrafficLightState, type CityLayout, type PedestrianRoute } from '@/world/CityLayout';
import { createContactShadowMesh } from './VehicleFactory';

type RegularPose = 'idle' | 'wave' | 'phone';

interface PedestrianAgent {
  root: THREE.Group;
  headGroup: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  phoneProp: THREE.Mesh;
  umbrella: THREE.Group;
  contactShadow: THREE.Mesh;
  route: PedestrianRoute;
  targetIdx: number;
  x: number;
  z: number;
  homeX: number;
  homeZ: number;
  homeYaw: number;
  yaw: number;
  walkSpeed: number;
  phase: number;
  panicTimer: number;
  fleeDirX: number;
  fleeDirZ: number;
  umbrellaScale: number;
  isRegular: boolean;
  pose: RegularPose;
  waitBlend: number;
}

const DEFAULT_NS_AVENUES = [-130, -30, 70, 170];
const DEFAULT_EW_STREETS = [-210, -110, -10, 90, 190];

// Authentic Metro Manila skin, hair & matte urban fabric palettes
const SKIN_TONES = ['#b8825d', '#c6936c', '#a6704c', '#d1a07a', '#9c6642', '#bd8864'];
const HAIR_COLORS = ['#191412', '#231b17', '#141212', '#2c221c'];
const SHIRT_COLORS = [
  '#e4ddd0', // linen cream
  '#46586b', // slate denim
  '#9e5440', // muted terracotta
  '#2f6b69', // coastal teal
  '#5c6852', // sage olive
  '#24344d', // navy polo
  '#b88b3a', // warm mustard
  '#35383f', // charcoal tee
  '#a8655a', // dusty coral
  '#5e7b93', // chambray blue
];
const PANTS_COLORS = ['#2a313b', '#474c3f', '#3d3630', '#1f2630', '#5a5044', '#334155'];
const SHOE_COLORS = ['#d9d3c7', '#262930', '#4a3d33', '#36414f', '#6b4338'];
const UMBRELLA_COLORS = ['#1d4f6e', '#7f2424', '#334155', '#1b5540', '#854d1e', '#433863', '#2d6368'];
const BAG_COLORS = ['#c8bc9f', '#6e4e37', '#333b45', '#555d47', '#7c483d'];
const CAP_COLORS = ['#232b36', '#3d4a3a', '#6e3830', '#d1c8b8', '#254c54'];
const TIE_COLORS = ['#7c483d', '#334155', '#854d1e', '#2f6b69'];

const ARM_REST_Z = 0.07;

function finalizeGeometry(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  geo.computeVertexNormals();
  return geo;
}

function groundGeometryToZero(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  geo.computeBoundingBox();
  if (geo.boundingBox) {
    geo.translate(0, -geo.boundingBox.min.y, 0);
  }
  geo.computeVertexNormals();
  return geo;
}

const HEAD_BASE_RADIUS = 0.118;
const HEAD_SCALE_X = 0.9;
const HEAD_SCALE_Y = 1.14;
const HEAD_SCALE_Z = 0.98;
const HEAD_RX = HEAD_BASE_RADIUS * HEAD_SCALE_X; // 0.1062
const HEAD_RY = HEAD_BASE_RADIUS * HEAD_SCALE_Y; // 0.1345
const HEAD_RZ = HEAD_BASE_RADIUS * HEAD_SCALE_Z; // 0.1156

/**
 * Builds an outward-offset hair shell strictly clear of the head ellipsoid at every vertex
 * (prevents jagged z-fighting / triangle slicing against the forehead & temples).
 */
function createHairCapGeometry(
  clearance: number,
  frontTheta: number,
  sideTheta: number,
  backTheta: number,
): THREE.BufferGeometry {
  const refMaxTheta = Math.PI * 0.65;
  const geo = new THREE.SphereGeometry(1, 16, 10, 0, Math.PI * 2, 0, refMaxTheta);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const nx = pos.getX(i);
    const ny = pos.getY(i);
    const nz = pos.getZ(i);
    const theta = Math.acos(THREE.MathUtils.clamp(ny, -1, 1));
    const v = Math.min(1, theta / refMaxTheta);
    const lenXZ = Math.hypot(nx, nz);

    let xDir = 0;
    let zDir = 0;
    let maxTheta = frontTheta;
    if (lenXZ > 1e-5) {
      const cosFront = nz / lenXZ; // +1 front (+Z), 0 side, -1 back (-Z)
      if (cosFront >= 0) {
        maxTheta = THREE.MathUtils.lerp(sideTheta, frontTheta, Math.pow(cosFront, 1.35));
      } else {
        maxTheta = THREE.MathUtils.lerp(sideTheta, backTheta, Math.pow(-cosFront, 0.85));
      }
      const sinNew = Math.sin(v * maxTheta);
      xDir = (nx / lenXZ) * sinNew;
      zDir = (nz / lenXZ) * sinNew;
    }
    const yDir = Math.cos(v * maxTheta);

    // Subtle taper on very last rim ring while keeping >= 4mm strictly outside skull
    const localClearance = v > 0.92 ? THREE.MathUtils.lerp(clearance, 0.005, (v - 0.92) / 0.08) : clearance;
    pos.setXYZ(
      i,
      xDir * (HEAD_RX + localClearance),
      yDir * (HEAD_RY + localClearance),
      zDir * (HEAD_RZ + localClearance),
    );
  }
  return finalizeGeometry(geo);
}

function createSharedGeometries() {
  // Smooth contoured athletic torso (chest -> waist -> hem), scaled oval
  const torsoGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.004, 0.945),
      new THREE.Vector2(0.132, 0.948),
      new THREE.Vector2(0.137, 0.978),
      new THREE.Vector2(0.129, 1.06),
      new THREE.Vector2(0.144, 1.18),
      new THREE.Vector2(0.161, 1.3),
      new THREE.Vector2(0.166, 1.365),
      new THREE.Vector2(0.118, 1.402),
      new THREE.Vector2(0.068, 1.415),
      new THREE.Vector2(0.004, 1.416),
    ],
    16,
  );
  torsoGeo.scale(1.22, 1, 0.76);
  finalizeGeometry(torsoGeo);

  // Subtle shirt collar rim around base of neck
  const collarGeo = new THREE.TorusGeometry(0.068, 0.015, 6, 14);
  collarGeo.rotateX(Math.PI * 0.5);
  collarGeo.scale(1.06, 1, 0.98);
  collarGeo.translate(0, 1.413, 0.004);
  finalizeGeometry(collarGeo);

  // Rounded pelvis / hip block bridging both legs seamlessly with zero gap
  const pelvisGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.004, 0.79),
      new THREE.Vector2(0.095, 0.795),
      new THREE.Vector2(0.132, 0.845),
      new THREE.Vector2(0.139, 0.905),
      new THREE.Vector2(0.131, 0.955),
      new THREE.Vector2(0.004, 0.958),
    ],
    14,
  );
  pelvisGeo.scale(1.22, 1, 0.77);
  finalizeGeometry(pelvisGeo);

  // Waist belt ring + tiny front buckle
  const beltGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.132, 0.934),
      new THREE.Vector2(0.139, 0.937),
      new THREE.Vector2(0.139, 0.971),
      new THREE.Vector2(0.132, 0.974),
    ],
    14,
  );
  beltGeo.scale(1.23, 1, 0.785);
  finalizeGeometry(beltGeo);

  const buckleGeo = new THREE.BoxGeometry(0.044, 0.032, 0.018);
  finalizeGeometry(buckleGeo);

  // Neck cylinder overlapping collar & skull base
  const neckGeo = new THREE.CylinderGeometry(0.052, 0.062, 0.12, 10);
  neckGeo.scale(0.96, 1, 1.02);
  finalizeGeometry(neckGeo);

  // Sculpted head with subtly tapered jaw/chin (pivoted in headGroup at y = 1.59)
  const headGeo = new THREE.SphereGeometry(HEAD_BASE_RADIUS, 16, 12);
  const headPos = headGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < headPos.count; i++) {
    let vx = headPos.getX(i);
    const vy = headPos.getY(i);
    let vz = headPos.getZ(i);
    if (vy < 0) {
      const t = Math.min(1, -vy / HEAD_BASE_RADIUS);
      const jawTaper = 1 - t * 0.24;
      vx *= jawTaper;
      // Slightly bring chin forward and flatten lower back of jaw
      if (vz > 0) {
        vz *= 1 + t * 0.05;
      } else {
        vz *= 1 - t * 0.18;
      }
      headPos.setX(i, vx);
      headPos.setZ(i, vz);
    }
  }
  headGeo.scale(HEAD_SCALE_X, HEAD_SCALE_Y, HEAD_SCALE_Z);
  finalizeGeometry(headGeo);

  // Small clean round dark-espresso dot eyes flattened lightly in Z
  const eyeGeo = new THREE.SphereGeometry(0.016, 8, 6);
  eyeGeo.scale(0.92, 0.92, 0.44);
  finalizeGeometry(eyeGeo);

  // Softened subtle nose bridge catching directional sunlight
  const noseGeo = new THREE.CapsuleGeometry(0.0095, 0.018, 4, 6);
  noseGeo.rotateX(0.22);
  finalizeGeometry(noseGeo);

  // Subtle rounded ear silhouette
  const earGeo = new THREE.SphereGeometry(0.024, 6, 5);
  earGeo.scale(0.45, 1.15, 0.78);
  finalizeGeometry(earGeo);

  // Hair style 0: Short cropped fade (+1.2cm uniform skull clearance, natural forehead)
  const hairShortGeo = createHairCapGeometry(0.012, Math.PI * 0.37, Math.PI * 0.46, Math.PI * 0.72);

  // Hair style 1: Swept-back volume (+1.5cm clearance + lifted crest mass)
  const hairSweptBaseGeo = createHairCapGeometry(0.015, Math.PI * 0.35, Math.PI * 0.49, Math.PI * 0.76);

  const hairSweptCrestGeo = new THREE.SphereGeometry(0.09, 12, 8);
  hairSweptCrestGeo.scale(0.98, 0.54, 1.32);
  hairSweptCrestGeo.rotateX(0.14);
  hairSweptCrestGeo.translate(0, 0.128, -0.002);
  finalizeGeometry(hairSweptCrestGeo);

  // Hair style 2: Pulled-back ponytail/bun (+1.4cm clearance, lowered front hairline, high back bun)
  const hairPulledGeo = createHairCapGeometry(0.014, Math.PI * 0.36, Math.PI * 0.48, Math.PI * 0.78);

  const hairBunGeo = new THREE.SphereGeometry(0.062, 12, 8);
  hairBunGeo.scale(0.94, 0.94, 1.16);
  hairBunGeo.translate(0, 0.042, -0.142);
  finalizeGeometry(hairBunGeo);

  const hairTieGeo = new THREE.TorusGeometry(0.036, 0.009, 6, 12);
  hairTieGeo.translate(0, 0.042, -0.118);
  finalizeGeometry(hairTieGeo);

  // Tapered trouser leg (pivoted at hip y = 0.86; local -0.78 sits inside shoe collar)
  const legGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.004, -0.785),
      new THREE.Vector2(0.048, -0.78),
      new THREE.Vector2(0.056, -0.768),
      new THREE.Vector2(0.058, -0.58),
      new THREE.Vector2(0.069, -0.45),
      new THREE.Vector2(0.065, -0.35),
      new THREE.Vector2(0.078, -0.18),
      new THREE.Vector2(0.086, -0.04),
      new THREE.Vector2(0.084, 0.025),
      new THREE.Vector2(0.06, 0.06),
      new THREE.Vector2(0.004, 0.075),
    ],
    12,
  );
  legGeo.scale(0.94, 1, 1.06);
  finalizeGeometry(legGeo);

  // Sculpted rounded shoe resting cleanly at local y = 0 (mounted at y = -0.86 on leg)
  const shoeShape = new THREE.Shape();
  shoeShape.moveTo(-0.078, 0.01);
  shoeShape.quadraticCurveTo(-0.09, 0.045, -0.072, 0.084);
  shoeShape.lineTo(0.004, 0.088);
  shoeShape.quadraticCurveTo(0.038, 0.064, 0.088, 0.054);
  shoeShape.quadraticCurveTo(0.146, 0.046, 0.146, 0.02);
  shoeShape.quadraticCurveTo(0.146, 0.008, 0.118, 0.008);
  shoeShape.lineTo(-0.068, 0.008);
  shoeShape.quadraticCurveTo(-0.078, 0.008, -0.078, 0.01);

  const shoeGeo = new THREE.ExtrudeGeometry(shoeShape, {
    depth: 0.072,
    bevelEnabled: true,
    bevelThickness: 0.011,
    bevelSize: 0.008,
    bevelSegments: 2,
    curveSegments: 8,
  });
  shoeGeo.translate(0, 0, -0.036);
  shoeGeo.rotateY(-Math.PI * 0.5);
  groundGeometryToZero(shoeGeo);
  shoeGeo.translate(0, 0.014, 0);

  // Contrasting slightly wider rubber sole rim grounded strictly at y = 0
  const soleShape = new THREE.Shape();
  soleShape.moveTo(-0.084, 0.004);
  soleShape.lineTo(0.152, 0.004);
  soleShape.quadraticCurveTo(0.16, 0.013, 0.152, 0.022);
  soleShape.lineTo(-0.084, 0.022);
  soleShape.quadraticCurveTo(-0.092, 0.013, -0.084, 0.004);

  const soleGeo = new THREE.ExtrudeGeometry(soleShape, {
    depth: 0.09,
    bevelEnabled: true,
    bevelThickness: 0.007,
    bevelSize: 0.006,
    bevelSegments: 1,
    curveSegments: 6,
  });
  soleGeo.translate(0, 0, -0.045);
  soleGeo.rotateY(-Math.PI * 0.5);
  groundGeometryToZero(soleGeo);

  // Fitted short-sleeve cap matching shirt material (trimmed slimmer for natural taper)
  const sleeveGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.046, -0.168),
      new THREE.Vector2(0.056, -0.164),
      new THREE.Vector2(0.059, -0.085),
      new THREE.Vector2(0.063, -0.008),
      new THREE.Vector2(0.054, 0.04),
      new THREE.Vector2(0.028, 0.058),
      new THREE.Vector2(0.004, 0.062),
    ],
    12,
  );
  sleeveGeo.scale(0.95, 1, 1.02);
  finalizeGeometry(sleeveGeo);

  // Rounded tapered arm / forearm emerging cleanly from inside sleeve cuff
  const armGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.004, -0.512),
      new THREE.Vector2(0.028, -0.508),
      new THREE.Vector2(0.033, -0.478),
      new THREE.Vector2(0.046, -0.345),
      new THREE.Vector2(0.043, -0.275),
      new THREE.Vector2(0.047, -0.205),
      new THREE.Vector2(0.05, -0.11),
      new THREE.Vector2(0.004, -0.105),
    ],
    10,
  );
  finalizeGeometry(armGeo);

  // Softly flattened rounded hand sphere
  const handGeo = new THREE.SphereGeometry(0.042, 8, 7);
  handGeo.scale(0.64, 1.24, 0.9);
  finalizeGeometry(handGeo);

  // Sleek smartphone prop for checking-phone pose
  const phoneGeo = new THREE.BoxGeometry(0.068, 0.132, 0.012);
  finalizeGeometry(phoneGeo);

  // Accessories: casual cap (crown generously clearing short hair + curved brim)
  const capDomeGeo = new THREE.SphereGeometry(0.13, 14, 9, 0, Math.PI * 2, 0, Math.PI * 0.52);
  capDomeGeo.scale(0.95, 0.89, 1.02);
  capDomeGeo.translate(0, 0.036, -0.004);
  finalizeGeometry(capDomeGeo);

  const capBrimShape = new THREE.Shape();
  capBrimShape.moveTo(-0.088, 0.02);
  capBrimShape.quadraticCurveTo(0, 0.092, 0.088, 0.02);
  capBrimShape.lineTo(0.088, -0.01);
  capBrimShape.quadraticCurveTo(0, 0.008, -0.088, -0.01);
  capBrimShape.closePath();
  const capBrimGeo = new THREE.ExtrudeGeometry(capBrimShape, {
    depth: 0.01,
    bevelEnabled: true,
    bevelThickness: 0.003,
    bevelSize: 0.003,
    bevelSegments: 1,
    curveSegments: 8,
  });
  capBrimGeo.rotateX(Math.PI * 0.5 + 0.14);
  capBrimGeo.translate(0, 0.046, 0.098);
  finalizeGeometry(capBrimGeo);

  // Accessory: sleek sunglasses (front frame bar + temples clearing cheekbones to ears)
  const glassesBarGeo = new THREE.BoxGeometry(0.204, 0.036, 0.014);
  finalizeGeometry(glassesBarGeo);
  const glassesTempleGeo = new THREE.BoxGeometry(0.009, 0.01, 0.125);
  finalizeGeometry(glassesTempleGeo);

  // Accessory: crossbody / shoulder tote bag (pouch + chest-hugging diagonal strap loop)
  const bagPouchGeo = new THREE.BoxGeometry(0.082, 0.25, 0.22);
  const bPos = bagPouchGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < bPos.count; i++) {
    const by = bPos.getY(i);
    // Slight soft taper narrower toward top opening, slightly plumper bottom
    const t = (by + 0.125) / 0.25;
    bPos.setX(i, bPos.getX(i) * (1.1 - t * 0.24));
    bPos.setZ(i, bPos.getZ(i) * (0.94 + t * 0.08));
  }
  finalizeGeometry(bagPouchGeo);

  // Full oval loop hugging chest/back cleanly (+6mm clearance over chest, zero floating gap)
  const bagStrapGeo = new THREE.TorusGeometry(0.282, 0.01, 6, 28);
  bagStrapGeo.scale(0.455, 1.0, 1.0);
  bagStrapGeo.rotateY(Math.PI * 0.5);
  finalizeGeometry(bagStrapGeo);

  // Upgraded curved Monsoon umbrella (12-segment shallow domed canopy + shaft + ferrule + J-handle)
  const canopyGeo = new THREE.SphereGeometry(0.62, 12, 7, 0, Math.PI * 2, 0, Math.PI * 0.34);
  canopyGeo.scale(1, 0.72, 1);
  finalizeGeometry(canopyGeo);

  const poleGeo = new THREE.CylinderGeometry(0.011, 0.011, 0.88, 6);
  finalizeGeometry(poleGeo);

  const ferruleGeo = new THREE.CylinderGeometry(0.004, 0.014, 0.085, 6);
  finalizeGeometry(ferruleGeo);

  const handleGeo = new THREE.TorusGeometry(0.042, 0.012, 6, 10, Math.PI);
  handleGeo.rotateZ(Math.PI);
  handleGeo.rotateY(Math.PI * 0.5);
  handleGeo.translate(0, 0, -0.042);
  finalizeGeometry(handleGeo);

  return {
    torsoGeo,
    collarGeo,
    pelvisGeo,
    beltGeo,
    buckleGeo,
    neckGeo,
    headGeo,
    eyeGeo,
    noseGeo,
    earGeo,
    hairShortGeo,
    hairSweptBaseGeo,
    hairSweptCrestGeo,
    hairPulledGeo,
    hairBunGeo,
    hairTieGeo,
    legGeo,
    shoeGeo,
    soleGeo,
    sleeveGeo,
    armGeo,
    handGeo,
    phoneGeo,
    capDomeGeo,
    capBrimGeo,
    glassesBarGeo,
    glassesTempleGeo,
    bagPouchGeo,
    bagStrapGeo,
    canopyGeo,
    poleGeo,
    ferruleGeo,
    handleGeo,
  };
}

function getPedestrianGroundY(x: number, z: number): number {
  if (x >= -242 && x < -174 && z >= -16 && z <= 16) return 0.4;
  if (x >= -175 && x <= -140 && z >= -245 && z <= 235) return 0.345;
  if (x >= -22 && x <= 62 && z >= -2 && z <= 82) return 0.14;
  return 0.08;
}

interface RegularSpot {
  x: number;
  z: number;
  yaw: number;
  pose: RegularPose;
}

function buildRegularSpots(layout: CityLayout): RegularSpot[] {
  const spots: RegularSpot[] = [];

  // Poblacion Market stall regulars (browsing, waving, checking phone)
  const stalls = layout.marketStalls ?? [];
  for (let i = 0; i < stalls.length; i += 2) {
    const s = stalls[i];
    const facingOut = s.z < 40 ? 1 : -1;
    spots.push({
      x: s.x + (i % 4 === 0 ? -0.8 : 0.8),
      z: s.z + facingOut * 2.8,
      yaw: facingOut > 0 ? Math.PI : 0,
      pose: i % 3 === 0 ? 'phone' : i % 3 === 1 ? 'wave' : 'idle',
    });
  }

  // Roxas Baywalk promenade bench/seawall overlook regulars
  spots.push(
    { x: -170.2, z: -38, yaw: -Math.PI * 0.5, pose: 'phone' },
    { x: -169.8, z: 24, yaw: -Math.PI * 0.5, pose: 'idle' },
    { x: -164.5, z: 46, yaw: Math.PI * 0.45, pose: 'wave' },
    { x: -169.5, z: 72, yaw: -Math.PI * 0.5, pose: 'phone' },
  );

  // Sunset Pier regulars overlooking Manila Bay & Maynila Eye
  const pier = layout.pier;
  if (pier) {
    const pierCZ = (pier.minZ + pier.maxZ) * 0.5;
    spots.push(
      { x: pier.maxX - 14, z: pierCZ + 6.5, yaw: -Math.PI * 0.65, pose: 'phone' },
      { x: pier.maxX - 24, z: pierCZ - 7.5, yaw: -Math.PI * 0.35, pose: 'wave' },
      { x: pier.maxX - 32, z: pierCZ + 8.5, yaw: -Math.PI * 0.5, pose: 'idle' },
    );
  }

  return spots;
}

export class PedestrianSystem {
  private readonly group = new THREE.Group();
  private readonly agents: PedestrianAgent[] = [];
  private readonly sharedGeos: THREE.BufferGeometry[] = [];
  private readonly sharedMats: THREE.Material[] = [];
  private readonly scene: THREE.Scene;
  private readonly nsAvenues: number[];
  private readonly ewStreets: number[];
  private contactShadowsVisible = true;

  constructor(scene: THREE.Scene, layout: CityLayout, count = 36) {
    this.scene = scene;
    this.nsAvenues = layout.nsAvenues?.length ? layout.nsAvenues : DEFAULT_NS_AVENUES;
    this.ewStreets = layout.ewStreets?.length ? layout.ewStreets : DEFAULT_EW_STREETS;

    // Shared cached geometries (all with valid vertex normals for WebGPU MRT)
    const geos = createSharedGeometries();
    this.sharedGeos.push(
      geos.torsoGeo,
      geos.collarGeo,
      geos.pelvisGeo,
      geos.beltGeo,
      geos.buckleGeo,
      geos.neckGeo,
      geos.headGeo,
      geos.eyeGeo,
      geos.noseGeo,
      geos.earGeo,
      geos.hairShortGeo,
      geos.hairSweptBaseGeo,
      geos.hairSweptCrestGeo,
      geos.hairPulledGeo,
      geos.hairBunGeo,
      geos.hairTieGeo,
      geos.legGeo,
      geos.shoeGeo,
      geos.soleGeo,
      geos.sleeveGeo,
      geos.armGeo,
      geos.handGeo,
      geos.phoneGeo,
      geos.capDomeGeo,
      geos.capBrimGeo,
      geos.glassesBarGeo,
      geos.glassesTempleGeo,
      geos.bagPouchGeo,
      geos.bagStrapGeo,
      geos.canopyGeo,
      geos.poleGeo,
      geos.ferruleGeo,
      geos.handleGeo,
    );

    // Shared palette materials (disposed cleanly in dispose())
    const skinMats = SKIN_TONES.map(
      (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.64, metalness: 0.0 }),
    );
    const hairMats = HAIR_COLORS.map(
      (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.78, metalness: 0.04 }),
    );
    const shirtMats = SHIRT_COLORS.map(
      (color, idx) =>
        new THREE.MeshStandardMaterial({
          color,
          roughness: 0.84 + (idx % 5) * 0.02, // 0.84 - 0.92 matte cotton
          metalness: 0.0,
        }),
    );
    const pantsMats = PANTS_COLORS.map(
      (color, idx) =>
        new THREE.MeshStandardMaterial({
          color,
          roughness: 0.86 + (idx % 4) * 0.02, // 0.86 - 0.92 matte twill/denim
          metalness: 0.0,
        }),
    );
    const shoeMats = SHOE_COLORS.map(
      (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.78, metalness: 0.02 }),
    );
    const canopyMats = UMBRELLA_COLORS.map(
      (color) =>
        new THREE.MeshStandardMaterial({
          color,
          roughness: 0.56,
          metalness: 0.04,
          side: THREE.DoubleSide,
        }),
    );
    const bagMats = BAG_COLORS.map(
      (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.84, metalness: 0.02 }),
    );
    const capMats = CAP_COLORS.map(
      (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.86, metalness: 0.0 }),
    );
    const tieMats = TIE_COLORS.map(
      (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.72, metalness: 0.0 }),
    );

    const beltMat = new THREE.MeshStandardMaterial({ color: '#261e19', roughness: 0.62, metalness: 0.08 });
    const eyeMat = new THREE.MeshStandardMaterial({ color: '#1b1410', roughness: 0.24, metalness: 0.05 });
    const buckleMat = new THREE.MeshStandardMaterial({ color: '#9ca3af', roughness: 0.3, metalness: 0.88 });
    const soleMat = new THREE.MeshStandardMaterial({ color: '#23252a', roughness: 0.9, metalness: 0.0 });
    const poleMat = new THREE.MeshStandardMaterial({ color: '#4b5563', metalness: 0.82, roughness: 0.32 });
    const handleMat = new THREE.MeshStandardMaterial({ color: '#3b2b20', roughness: 0.55, metalness: 0.05 });
    const glassesMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.16, metalness: 0.78 });
    const phoneMat = new THREE.MeshStandardMaterial({
      color: '#111827',
      emissive: '#38bdf8',
      emissiveIntensity: 0.75,
      roughness: 0.25,
    });

    this.sharedMats.push(
      ...skinMats,
      ...hairMats,
      ...shirtMats,
      ...pantsMats,
      ...shoeMats,
      ...canopyMats,
      ...bagMats,
      ...capMats,
      ...tieMats,
      beltMat,
      eyeMat,
      buckleMat,
      soleMat,
      poleMat,
      handleMat,
      glassesMat,
      phoneMat,
    );

    const routes = layout.pedestrianRoutes;
    const regularSpots = buildRegularSpots(layout);
    const regularCount = regularSpots.length > 0 ? Math.round(count * 0.25) : 0;
    let regularsAssigned = 0;

    for (let i = 0; i < count; i++) {
      const route = routes[i % routes.length];
      const segIdx = i % route.points.length;
      const p0 = route.points[segIdx];
      const p1 = route.points[(segIdx + 1) % route.points.length];
      const t = (i * 0.37) % 1;

      // Designate ~25% of NPCs as local district regulars
      const isRegular = regularsAssigned < regularCount && i % 4 === 0;
      let x = p0.x + (p1.x - p0.x) * t + ((i % 3) - 1) * 0.9;
      let z = p0.z + (p1.z - p0.z) * t;
      let yaw = Math.atan2(p1.x - p0.x, p1.z - p0.z);
      let pose: RegularPose = 'idle';

      if (isRegular) {
        const spot = regularSpots[regularsAssigned % regularSpots.length];
        regularsAssigned++;
        x = spot.x;
        z = spot.z;
        yaw = spot.yaw;
        pose = spot.pose;
      }

      // Staggered color picking so neighbors look genuinely distinct
      const skinMat = skinMats[(i * 3) % skinMats.length];
      const hairMat = hairMats[(i * 5 + 1) % hairMats.length];
      const shirtMat = shirtMats[(i * 7) % shirtMats.length];
      const pantsMat = pantsMats[(i * 5 + 2) % pantsMats.length];
      const shoeMat = shoeMats[(i * 3 + 1) % shoeMats.length];
      const canopyMat = canopyMats[(i * 3 + 2) % canopyMats.length];

      const root = new THREE.Group();
      const gy = getPedestrianGroundY(x, z);
      root.position.set(x, gy, z);
      root.rotation.y = yaw;
      // Subtle human height diversity (0.94x - 1.05x) while keeping feet planted strictly at y = 0
      const heightScale = 0.94 + ((i * 7) % 12) * 0.01;
      root.scale.setScalar(heightScale);

      // Torso, collar, pelvis, belt & buckle
      const torso = new THREE.Mesh(geos.torsoGeo, shirtMat);
      torso.castShadow = true;
      root.add(torso);

      const collar = new THREE.Mesh(geos.collarGeo, shirtMat);
      root.add(collar);

      const pelvis = new THREE.Mesh(geos.pelvisGeo, pantsMat);
      pelvis.castShadow = true;
      root.add(pelvis);

      const belt = new THREE.Mesh(geos.beltGeo, beltMat);
      root.add(belt);

      const buckle = new THREE.Mesh(geos.buckleGeo, buckleMat);
      buckle.position.set(0, 0.953, 0.111);
      root.add(buckle);

      // Neck & head pivot group
      const neck = new THREE.Mesh(geos.neckGeo, skinMat);
      neck.position.set(0, 1.448, 0.004);
      root.add(neck);

      const headGroup = new THREE.Group();
      headGroup.position.set(0, 1.59, 0.008);
      root.add(headGroup);

      const head = new THREE.Mesh(geos.headGeo, skinMat);
      head.castShadow = true;
      headGroup.add(head);

      const wearsSunglasses = i % 6 === 2 || i % 11 === 4;
      if (!wearsSunglasses) {
        const leftEye = new THREE.Mesh(geos.eyeGeo, eyeMat);
        leftEye.position.set(-0.038, 0.012, 0.106);
        leftEye.rotation.y = -0.28;
        headGroup.add(leftEye);

        const rightEye = new THREE.Mesh(geos.eyeGeo, eyeMat);
        rightEye.position.set(0.038, 0.012, 0.106);
        rightEye.rotation.y = 0.28;
        headGroup.add(rightEye);
      }

      const nose = new THREE.Mesh(geos.noseGeo, skinMat);
      nose.position.set(0, -0.014, 0.112);
      headGroup.add(nose);

      const leftEar = new THREE.Mesh(geos.earGeo, skinMat);
      leftEar.position.set(-0.106, -0.004, -0.01);
      headGroup.add(leftEar);

      const rightEar = new THREE.Mesh(geos.earGeo, skinMat);
      rightEar.position.set(0.106, -0.004, -0.01);
      headGroup.add(rightEar);

      // 3 distinct shared hair styles varied across NPCs
      const hairStyle = (i * 7 + (i >> 2)) % 3;
      if (hairStyle === 0) {
        const hair = new THREE.Mesh(geos.hairShortGeo, hairMat);
        hair.castShadow = true;
        headGroup.add(hair);
      } else if (hairStyle === 1) {
        const hairBase = new THREE.Mesh(geos.hairSweptBaseGeo, hairMat);
        hairBase.castShadow = true;
        headGroup.add(hairBase);
        const hairCrest = new THREE.Mesh(geos.hairSweptCrestGeo, hairMat);
        hairCrest.castShadow = true;
        headGroup.add(hairCrest);
      } else {
        const hairBase = new THREE.Mesh(geos.hairPulledGeo, hairMat);
        hairBase.castShadow = true;
        headGroup.add(hairBase);
        const hairBun = new THREE.Mesh(geos.hairBunGeo, hairMat);
        hairBun.castShadow = true;
        headGroup.add(hairBun);
        const hairTie = new THREE.Mesh(geos.hairTieGeo, tieMats[i % tieMats.length]);
        headGroup.add(hairTie);
      }

      // Select accessories (~40% total silhouette variety without clutter)
      const wearsCap = hairStyle === 0 && i % 5 === 1;
      if (wearsCap) {
        const capMat = capMats[(i * 3) % capMats.length];
        const capDome = new THREE.Mesh(geos.capDomeGeo, capMat);
        capDome.castShadow = true;
        headGroup.add(capDome);
        const capBrim = new THREE.Mesh(geos.capBrimGeo, capMat);
        capBrim.castShadow = true;
        headGroup.add(capBrim);
      }

      if (wearsSunglasses) {
        const bar = new THREE.Mesh(geos.glassesBarGeo, glassesMat);
        bar.position.set(0, 0.012, 0.118);
        headGroup.add(bar);
        const tLeft = new THREE.Mesh(geos.glassesTempleGeo, glassesMat);
        tLeft.position.set(-0.103, 0.012, 0.056);
        headGroup.add(tLeft);
        const tRight = new THREE.Mesh(geos.glassesTempleGeo, glassesMat);
        tRight.position.set(0.103, 0.012, 0.056);
        headGroup.add(tRight);
      }

      // Crossbody / shoulder tote bag (~25% of NPCs)
      const wearsBag = i % 4 === 2;
      if (wearsBag) {
        const bagMat = bagMats[(i * 5) % bagMats.length];
        const bagSide = i % 8 === 2 ? -1 : 1;
        const pouch = new THREE.Mesh(geos.bagPouchGeo, bagMat);
        pouch.position.set(bagSide * 0.198, 0.955, 0);
        pouch.rotation.z = bagSide * 0.09;
        pouch.castShadow = true;
        root.add(pouch);

        const strap = new THREE.Mesh(geos.bagStrapGeo, bagMat);
        strap.position.set(bagSide * 0.048, 1.185, 0);
        strap.rotation.z = bagSide * 0.51;
        root.add(strap);
      }

      // Articulated legs & grounded rounded shoes (hip socket pivot at y = 0.86)
      const leftLeg = new THREE.Group();
      leftLeg.position.set(-0.096, 0.86, 0);
      const leftLegMesh = new THREE.Mesh(geos.legGeo, pantsMat);
      leftLegMesh.castShadow = true;
      leftLeg.add(leftLegMesh);
      const leftShoe = new THREE.Mesh(geos.shoeGeo, shoeMat);
      leftShoe.position.set(0, -0.86, 0);
      leftShoe.castShadow = true;
      leftLeg.add(leftShoe);
      const leftSole = new THREE.Mesh(geos.soleGeo, soleMat);
      leftSole.position.set(0, -0.86, 0);
      leftLeg.add(leftSole);
      root.add(leftLeg);

      const rightLeg = new THREE.Group();
      rightLeg.position.set(0.096, 0.86, 0);
      const rightLegMesh = new THREE.Mesh(geos.legGeo, pantsMat);
      rightLegMesh.castShadow = true;
      rightLeg.add(rightLegMesh);
      const rightShoe = new THREE.Mesh(geos.shoeGeo, shoeMat);
      rightShoe.position.set(0, -0.86, 0);
      rightShoe.castShadow = true;
      rightLeg.add(rightShoe);
      const rightSole = new THREE.Mesh(geos.soleGeo, soleMat);
      rightSole.position.set(0, -0.86, 0);
      rightLeg.add(rightSole);
      root.add(rightLeg);

      // Articulated arms with real short-sleeve caps + tapered forearm + rounded hands
      const leftArm = new THREE.Group();
      leftArm.position.set(-0.215, 1.355, 0);
      leftArm.rotation.z = -ARM_REST_Z;
      const leftSleeve = new THREE.Mesh(geos.sleeveGeo, shirtMat);
      leftSleeve.castShadow = true;
      leftArm.add(leftSleeve);
      const leftArmMesh = new THREE.Mesh(geos.armGeo, skinMat);
      leftArmMesh.castShadow = true;
      leftArm.add(leftArmMesh);
      const leftHand = new THREE.Mesh(geos.handGeo, skinMat);
      leftHand.position.set(0, -0.542, 0.008);
      leftArm.add(leftHand);
      root.add(leftArm);

      const rightArm = new THREE.Group();
      rightArm.position.set(0.215, 1.355, 0);
      rightArm.rotation.z = ARM_REST_Z;
      const rightSleeve = new THREE.Mesh(geos.sleeveGeo, shirtMat);
      rightSleeve.castShadow = true;
      rightArm.add(rightSleeve);
      const rightArmMesh = new THREE.Mesh(geos.armGeo, skinMat);
      rightArmMesh.castShadow = true;
      rightArm.add(rightArmMesh);
      const rightHand = new THREE.Mesh(geos.handGeo, skinMat);
      rightHand.position.set(0, -0.542, 0.008);
      rightArm.add(rightHand);
      root.add(rightArm);

      // Sleek phone prop tucked cleanly in right hand for checking-phone pose
      const phoneProp = new THREE.Mesh(geos.phoneGeo, phoneMat);
      phoneProp.position.set(0, -0.54, 0.056);
      phoneProp.rotation.x = -0.35;
      phoneProp.visible = isRegular && pose === 'phone';
      rightArm.add(phoneProp);

      // Upgraded curved Monsoon umbrella (hidden/folded when dry!)
      // Anchored right at the raised hand grip position, tilted cleanly over the head
      const umbrella = new THREE.Group();
      umbrella.position.set(0.17, 1.14, 0.46);
      umbrella.rotation.set(-0.28, 0, 0.12);
      const pole = new THREE.Mesh(geos.poleGeo, poleMat);
      pole.position.y = 0.44;
      umbrella.add(pole);
      const ferrule = new THREE.Mesh(geos.ferruleGeo, poleMat);
      ferrule.position.y = 0.92;
      umbrella.add(ferrule);
      const handle = new THREE.Mesh(geos.handleGeo, handleMat);
      umbrella.add(handle);
      const canopy = new THREE.Mesh(geos.canopyGeo, canopyMat);
      canopy.position.y = 0.454;
      canopy.castShadow = true;
      umbrella.add(canopy);
      umbrella.visible = false;
      root.add(umbrella);

      // Soft foot contact AO decal
      const contactShadow = createContactShadowMesh(0.75, 0.75, 0.52);
      contactShadow.position.set(0, 0.02, 0);
      contactShadow.visible = this.contactShadowsVisible;
      root.add(contactShadow);

      this.group.add(root);

      this.agents.push({
        root,
        headGroup,
        leftLeg,
        rightLeg,
        leftArm,
        rightArm,
        phoneProp,
        umbrella,
        contactShadow,
        route,
        targetIdx: (segIdx + 1) % route.points.length,
        x,
        z,
        homeX: x,
        homeZ: z,
        homeYaw: yaw,
        yaw,
        walkSpeed: 1.35 + (i % 5) * 0.18,
        phase: i * 1.1,
        panicTimer: 0,
        fleeDirX: 0,
        fleeDirZ: 1,
        umbrellaScale: 0,
        isRegular,
        pose,
        waitBlend: 0,
      });
    }

    scene.add(this.group);
  }

  getCount(): number {
    return this.agents.length;
  }

  setContactShadowsVisible(visible: boolean): void {
    this.contactShadowsVisible = visible;
    for (const a of this.agents) {
      a.contactShadow.visible = visible;
    }
  }

  private shouldWaitAtCrosswalk(
    x: number,
    z: number,
    moveX: number,
    moveZ: number,
    nsRed: boolean,
    ewRed: boolean,
  ): boolean {
    // Stay free on the raised Roxas Baywalk promenade sidewalk west of Roxas Blvd
    const onBaywalkPromenade = x >= -175 && x <= -140.5;
    if (onBaywalkPromenade) return false;

    // Crossing an N-S avenue (walking predominantly East-West): wait unless N-S traffic has red
    if (Math.abs(moveX) > 0.55 && !nsRed && z > -220 && z < 200) {
      for (const avX of this.nsAvenues) {
        const halfW = avX === -130 ? 10 : 8;
        const dx = avX - x;
        const absDx = Math.abs(dx);
        if (dx * moveX > 0 && absDx >= halfW + 0.4 && absDx <= halfW + 3.2) {
          return true;
        }
      }
    }

    // Crossing an E-W street (walking predominantly North-South): wait unless E-W traffic has red
    if (Math.abs(moveZ) > 0.55 && !ewRed && x > -140.5 && x < 181) {
      for (const stZ of this.ewStreets) {
        const halfW = 8;
        const dz = stZ - z;
        const absDz = Math.abs(dz);
        if (dz * moveZ > 0 && absDz >= halfW + 0.4 && absDz <= halfW + 3.2) {
          return true;
        }
      }
    }

    return false;
  }

  update(
    dt: number,
    playerPos: THREE.Vector3,
    playerSpeedKmh: number,
    rainIntensity: number,
    pursuitActive: boolean,
    elapsedSec = 0,
  ): void {
    const wantUmbrella = rainIntensity > 0.35;
    const light = getTrafficLightState(elapsedSec);
    const armLerp = Math.min(1, dt * 8);
    const headLerp = Math.min(1, dt * 4);
    const waitLerp = Math.min(1, dt * 6);
    const yawLerp = Math.min(1, dt * 8);
    const homeYawLerp = Math.min(1, dt * 2.5);
    const umbLerp = Math.min(1, dt * 5);

    for (const a of this.agents) {
      // Panic / flee reaction when player speeds nearby or pursuit is active
      const dxP = a.x - playerPos.x;
      const dzP = a.z - playerPos.z;
      const distP = Math.hypot(dxP, dzP);
      if ((playerSpeedKmh > 35 && distP < 11) || (pursuitActive && distP < 18)) {
        a.panicTimer = 3.2;
        const inv = 1 / Math.max(0.1, distP);
        a.fleeDirX = dxP * inv;
        a.fleeDirZ = dzP * inv;
      }

      let moveX = 0;
      let moveZ = 0;
      let speed = a.walkSpeed;
      let waiting = false;

      if (a.panicTimer > 0) {
        a.panicTimer -= dt;
        moveX = a.fleeDirX;
        moveZ = a.fleeDirZ;
        speed = a.walkSpeed * 2.4;
      } else if (a.isRegular) {
        // Local regulars return calmly to their spot if startled earlier, then idle/socialize
        const hx = a.homeX - a.x;
        const hz = a.homeZ - a.z;
        const distHome = Math.hypot(hx, hz);
        if (distHome > 1.2) {
          moveX = hx / distHome;
          moveZ = hz / distHome;
          speed = a.walkSpeed * 0.9;
        } else {
          waiting = true;
          const swayYaw = a.homeYaw + Math.sin(elapsedSec * 0.5 + a.phase) * 0.22;
          let diff = swayYaw - a.yaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          a.yaw += diff * homeYawLerp;
        }
      } else {
        const target = a.route.points[a.targetIdx];
        const tx = target.x - a.x;
        const tz = target.z - a.z;
        const dist = Math.hypot(tx, tz);
        if (dist < 1.6) {
          a.targetIdx = (a.targetIdx + 1) % a.route.points.length;
        } else {
          const dirX = tx / dist;
          const dirZ = tz / dist;
          if (this.shouldWaitAtCrosswalk(a.x, a.z, dirX, dirZ, light.nsRed, light.ewRed)) {
            waiting = true;
          } else {
            moveX = dirX;
            moveZ = dirZ;
          }
        }
      }

      const targetWait = waiting ? 1 : 0;
      a.waitBlend = THREE.MathUtils.lerp(a.waitBlend, targetWait, waitLerp);
      const moveFactor = a.panicTimer > 0 ? 1 : 1 - a.waitBlend;

      a.x += moveX * speed * moveFactor * dt;
      a.z += moveZ * speed * moveFactor * dt;

      if (moveX !== 0 || moveZ !== 0) {
        const desiredYaw = Math.atan2(moveX, moveZ);
        let diff = desiredYaw - a.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        a.yaw += diff * yawLerp;
      }

      const gy = getPedestrianGroundY(a.x, a.z);
      const isIdleStanding = a.panicTimer <= 0 && waiting;
      const breathBob = isIdleStanding ? Math.sin(elapsedSec * 2.1 + a.phase) * 0.014 : 0;
      a.root.position.set(a.x, gy + breathBob, a.z);
      a.root.rotation.y = a.yaw;

      // Subtle natural head gaze while standing idle/checking phone
      let targetHeadYaw = 0;
      let targetHeadPitch = 0;
      if (isIdleStanding && a.panicTimer <= 0) {
        if (a.isRegular && a.pose === 'phone' && a.umbrellaScale <= 0.25) {
          targetHeadPitch = 0.28;
        } else {
          targetHeadYaw = Math.sin(elapsedSec * 0.65 + a.phase) * 0.14;
        }
      }
      a.headGroup.rotation.y = THREE.MathUtils.lerp(a.headGroup.rotation.y, targetHeadYaw, headLerp);
      a.headGroup.rotation.x = THREE.MathUtils.lerp(a.headGroup.rotation.x, targetHeadPitch, headLerp);

      // Stride vs idle/social/pose animation (articulated hip/shoulder sockets)
      a.phase += dt * (a.panicTimer > 0 ? 13 : isIdleStanding ? 2.4 : 6.2);
      const strideScale = a.panicTimer > 0 ? 1 : 1 - a.waitBlend;
      const swing = Math.sin(a.phase) * (a.panicTimer > 0 ? 0.58 : 0.34) * strideScale;
      a.leftLeg.rotation.x = swing;
      a.rightLeg.rotation.x = -swing;

      let targetLeftArmX = -swing * 0.72;
      let targetRightArmX = swing * 0.72;
      let targetRightArmZ = ARM_REST_Z;

      if (isIdleStanding && a.isRegular && a.umbrellaScale <= 0.25) {
        if (a.pose === 'wave') {
          targetRightArmX = -2.35;
          targetRightArmZ = 0.25 + Math.sin(elapsedSec * 5.2 + a.phase) * 0.28;
          targetLeftArmX = Math.sin(elapsedSec * 1.4 + a.phase) * 0.06;
        } else if (a.pose === 'phone') {
          targetRightArmX = -1.25 + Math.sin(elapsedSec * 1.8 + a.phase) * 0.05;
          targetRightArmZ = -0.18;
          targetLeftArmX = -0.12;
        } else {
          targetLeftArmX = Math.sin(elapsedSec * 1.3 + a.phase) * 0.08;
          targetRightArmX = -Math.sin(elapsedSec * 1.3 + a.phase) * 0.08;
        }
      }

      // Hold right arm forward & up to grip the curved umbrella shaft in Monsoon rain
      if (a.umbrellaScale > 0.25) {
        targetRightArmX = -1.12;
        targetRightArmZ = -0.08;
      }

      a.leftArm.rotation.x = THREE.MathUtils.lerp(a.leftArm.rotation.x, targetLeftArmX, armLerp);
      a.rightArm.rotation.x = THREE.MathUtils.lerp(a.rightArm.rotation.x, targetRightArmX, armLerp);
      a.rightArm.rotation.z = THREE.MathUtils.lerp(a.rightArm.rotation.z, targetRightArmZ, armLerp);

      // Hide phone prop while holding an umbrella or fleeing
      a.phoneProp.visible = a.isRegular && a.pose === 'phone' && a.umbrellaScale <= 0.25 && a.panicTimer <= 0;

      // Smoothly pop umbrella open/closed
      const targetScale = wantUmbrella ? 1 : 0;
      a.umbrellaScale = THREE.MathUtils.lerp(a.umbrellaScale, targetScale, umbLerp);
      if (a.umbrellaScale > 0.04) {
        a.umbrella.visible = true;
        a.umbrella.scale.setScalar(a.umbrellaScale);
      } else {
        a.umbrella.visible = false;
      }
    }
  }

  dispose(): void {
    this.scene.remove(this.group);
    for (const a of this.agents) {
      a.contactShadow.geometry.dispose();
      (a.contactShadow.material as THREE.Material).dispose();
    }
    for (const g of this.sharedGeos) g.dispose();
    for (const m of this.sharedMats) m.dispose();
  }
}
