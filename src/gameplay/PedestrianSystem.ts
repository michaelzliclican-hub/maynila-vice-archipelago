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
  leftArmRestZ: number;
  rightArmRestZ: number;
  phoneProp: THREE.Group;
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
const BACKPACK_COLORS = ['#2e3744', '#4a5542', '#6b4238', '#3c4552', '#5c5346'];
const TOTE_COLORS = ['#d8ceb8', '#b8aa90', '#69786a', '#8c6954', '#495a6a'];
const CAP_COLORS = ['#232b36', '#3d4a3a', '#6e3830', '#d1c8b8', '#254c54'];
const BUCKET_HAT_COLORS = ['#c9bca2', '#475548'];
const TIE_COLORS = ['#7c483d', '#334155', '#854d1e', '#2f6b69'];
const CUFF_COLORS = ['#5c3c28', '#2a2d33', '#7a5438', '#384b4e'];

const ARM_REST_Z = 0.07;

function createRoundedRectShape(width: number, height: number, radius: number): THREE.Shape {
  const hw = width * 0.5;
  const hh = height * 0.5;
  const r = Math.min(radius, hw * 0.85, hh * 0.85);
  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  return shape;
}

/**
 * Generates a subtle dark-UI smartphone screen CanvasTexture (chat bubbles, card preview, muted status bar).
 * Returns null gracefully when running in headless environments without a 2D canvas context.
 */
function createPhoneScreenTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Dark slate OLED base
  ctx.fillStyle = '#11161f';
  ctx.fillRect(0, 0, 128, 256);

  // Subtle status bar & notch
  ctx.fillStyle = '#080b10';
  ctx.fillRect(46, 6, 36, 9);
  ctx.fillStyle = '#7e8fa6';
  ctx.fillRect(12, 8, 22, 4);
  ctx.fillRect(96, 8, 18, 4);
  ctx.fillStyle = '#9aaec7';
  ctx.fillRect(98, 9, 10, 2);

  // App top bar
  ctx.fillStyle = '#1a2230';
  ctx.fillRect(0, 22, 128, 24);
  ctx.fillStyle = '#b9825c';
  ctx.beginPath();
  ctx.arc(20, 34, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#b5c2d1';
  ctx.fillRect(34, 29, 44, 4);
  ctx.fillStyle = '#68798e';
  ctx.fillRect(34, 36, 26, 3);

  // Incoming chat card (muted slate-blue)
  ctx.fillStyle = '#202b3c';
  ctx.fillRect(10, 58, 82, 28);
  ctx.fillStyle = '#8fa3bc';
  ctx.fillRect(18, 65, 58, 3);
  ctx.fillStyle = '#6e8199';
  ctx.fillRect(18, 72, 40, 3);

  // Outgoing chat bubble (warm muted teal-slate, no neon cyan)
  ctx.fillStyle = '#2d4752';
  ctx.fillRect(40, 96, 78, 26);
  ctx.fillStyle = '#c4d5de';
  ctx.fillRect(48, 103, 54, 3);
  ctx.fillStyle = '#96aeb9';
  ctx.fillRect(48, 110, 36, 3);

  // Warm sunset / bay photo preview card
  ctx.fillStyle = '#1b2432';
  ctx.fillRect(10, 134, 108, 64);
  const grad = ctx.createLinearGradient(14, 138, 14, 178);
  grad.addColorStop(0, '#364d68');
  grad.addColorStop(0.58, '#8d644f');
  grad.addColorStop(1, '#263344');
  ctx.fillStyle = grad;
  ctx.fillRect(14, 138, 100, 40);
  ctx.fillStyle = '#d1a478';
  ctx.beginPath();
  ctx.arc(88, 154, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#8da0b6';
  ctx.fillRect(16, 184, 62, 3);
  ctx.fillStyle = '#5c6e82';
  ctx.fillRect(16, 190, 40, 3);

  // Bottom reply pill + home bar
  ctx.fillStyle = '#1a2330';
  ctx.fillRect(10, 212, 86, 18);
  ctx.fillStyle = '#5c6e82';
  ctx.fillRect(18, 220, 42, 3);
  ctx.fillStyle = '#476878';
  ctx.beginPath();
  ctx.arc(109, 221, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#6c7c8e';
  ctx.fillRect(44, 243, 40, 3);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 2;
  tex.needsUpdate = true;
  return tex;
}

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

  // Sleek pocket smartphone prop (slim rounded chassis + recessed camera bump + OLED screen plane)
  const phoneBodyShape = createRoundedRectShape(0.064, 0.128, 0.01);
  const phoneBodyGeo = new THREE.ExtrudeGeometry(phoneBodyShape, {
    depth: 0.005,
    bevelEnabled: true,
    bevelThickness: 0.002,
    bevelSize: 0.002,
    bevelSegments: 2,
    curveSegments: 4,
  });
  phoneBodyGeo.translate(0, 0, -0.0025);
  finalizeGeometry(phoneBodyGeo);

  const phoneScreenGeo = new THREE.PlaneGeometry(0.058, 0.12);
  finalizeGeometry(phoneScreenGeo);

  const phoneCamBumpShape = createRoundedRectShape(0.022, 0.024, 0.005);
  const phoneCamBumpGeo = new THREE.ExtrudeGeometry(phoneCamBumpShape, {
    depth: 0.0022,
    bevelEnabled: true,
    bevelThickness: 0.0006,
    bevelSize: 0.0006,
    bevelSegments: 1,
    curveSegments: 3,
  });
  finalizeGeometry(phoneCamBumpGeo);

  const phoneCamLensGeo = new THREE.CylinderGeometry(0.0046, 0.0046, 0.0018, 8);
  phoneCamLensGeo.rotateX(Math.PI * 0.5);
  finalizeGeometry(phoneCamLensGeo);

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

  // Accessory: closed-thickness Baywalk bucket/sun hat clearing short & swept hair caps
  const bucketHatGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.004, 0.156),
      new THREE.Vector2(0.106, 0.154),
      new THREE.Vector2(0.118, 0.132),
      new THREE.Vector2(0.128, 0.072),
      new THREE.Vector2(0.133, 0.062),
      new THREE.Vector2(0.194, 0.032),
      new THREE.Vector2(0.196, 0.026),
      new THREE.Vector2(0.188, 0.024),
      new THREE.Vector2(0.126, 0.056),
      new THREE.Vector2(0.118, 0.07),
      new THREE.Vector2(0.004, 0.07),
    ],
    18,
  );
  bucketHatGeo.scale(0.96, 1, 1.07);
  finalizeGeometry(bucketHatGeo);

  const bucketBandGeo = new THREE.CylinderGeometry(0.128, 0.132, 0.019, 18);
  bucketBandGeo.scale(0.96, 1, 1.07);
  bucketBandGeo.translate(0, 0.076, 0);
  finalizeGeometry(bucketBandGeo);

  // Accessory: sleek sunglasses (front frame bar + temples clearing cheekbones to ears)
  const glassesBarGeo = new THREE.BoxGeometry(0.204, 0.036, 0.014);
  finalizeGeometry(glassesBarGeo);
  const glassesTempleGeo = new THREE.BoxGeometry(0.009, 0.01, 0.125);
  finalizeGeometry(glassesTempleGeo);

  // Accessory: sleek fitted crossbody sling pouch + chest-hugging diagonal strap + slider buckle
  const bagPouchGeo = new THREE.BoxGeometry(0.072, 0.22, 0.2);
  const bPos = bagPouchGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < bPos.count; i++) {
    const by = bPos.getY(i);
    const t = (by + 0.11) / 0.22;
    bPos.setX(i, bPos.getX(i) * (1.06 - t * 0.22));
    bPos.setZ(i, bPos.getZ(i) * (0.94 + t * 0.08));
  }
  finalizeGeometry(bagPouchGeo);

  const bagStrapGeo = new THREE.TorusGeometry(0.28, 0.0095, 6, 28);
  bagStrapGeo.scale(0.452, 1.0, 1.0);
  bagStrapGeo.rotateY(Math.PI * 0.5);
  finalizeGeometry(bagStrapGeo);

  const strapBuckleGeo = new THREE.BoxGeometry(0.026, 0.02, 0.014);
  finalizeGeometry(strapBuckleGeo);

  // Accessory: compact urban backpack (rounded main pack + front pocket + zipper + top loop + twin straps)
  const backpackBodyShape = createRoundedRectShape(0.236, 0.31, 0.044);
  const backpackBodyGeo = new THREE.ExtrudeGeometry(backpackBodyShape, {
    depth: 0.095,
    bevelEnabled: true,
    bevelThickness: 0.018,
    bevelSize: 0.014,
    bevelSegments: 2,
    curveSegments: 5,
  });
  backpackBodyGeo.translate(0, 0, -0.0475);
  finalizeGeometry(backpackBodyGeo);

  const backpackPocketShape = createRoundedRectShape(0.172, 0.125, 0.024);
  const backpackPocketGeo = new THREE.ExtrudeGeometry(backpackPocketShape, {
    depth: 0.028,
    bevelEnabled: true,
    bevelThickness: 0.01,
    bevelSize: 0.008,
    bevelSegments: 2,
    curveSegments: 4,
  });
  backpackPocketGeo.translate(0, 0, -0.014);
  finalizeGeometry(backpackPocketGeo);

  const backpackZipGeo = new THREE.BoxGeometry(0.145, 0.008, 0.008);
  finalizeGeometry(backpackZipGeo);

  const backpackLoopGeo = new THREE.TorusGeometry(0.029, 0.0065, 6, 10, Math.PI);
  finalizeGeometry(backpackLoopGeo);

  const buildBackpackStrapGeo = (side: -1 | 1): THREE.BufferGeometry => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.092, 1.03, -0.128),
      new THREE.Vector3(side * 0.098, 1.24, -0.122),
      new THREE.Vector3(side * 0.102, 1.365, -0.116),
      new THREE.Vector3(side * 0.1, 1.416, -0.004),
      new THREE.Vector3(side * 0.104, 1.355, 0.118),
      new THREE.Vector3(side * 0.108, 1.22, 0.106),
      new THREE.Vector3(side * 0.158, 1.09, 0.062),
      new THREE.Vector3(side * 0.164, 1.036, -0.044),
      new THREE.Vector3(side * 0.114, 1.028, -0.132),
    ]);
    return finalizeGeometry(new THREE.TubeGeometry(curve, 24, 0.0115, 6, false));
  };
  const backpackStrapLeftGeo = buildBackpackStrapGeo(-1);
  const backpackStrapRightGeo = buildBackpackStrapGeo(1);

  // Accessory: structured canvas shoulder tote (wider flat trapezoid + inner rim + arched shoulder handles)
  const toteShape = new THREE.Shape();
  toteShape.moveTo(-0.124, -0.145);
  toteShape.lineTo(0.124, -0.145);
  toteShape.quadraticCurveTo(0.138, -0.145, 0.14, -0.122);
  toteShape.lineTo(0.15, 0.135);
  toteShape.quadraticCurveTo(0.15, 0.145, 0.138, 0.145);
  toteShape.lineTo(-0.138, 0.145);
  toteShape.quadraticCurveTo(-0.15, 0.145, -0.15, 0.135);
  toteShape.lineTo(-0.14, -0.122);
  toteShape.quadraticCurveTo(-0.138, -0.145, -0.124, -0.145);

  const toteBodyGeo = new THREE.ExtrudeGeometry(toteShape, {
    depth: 0.056,
    bevelEnabled: true,
    bevelThickness: 0.009,
    bevelSize: 0.008,
    bevelSegments: 2,
    curveSegments: 4,
  });
  toteBodyGeo.translate(0, 0, -0.028);
  toteBodyGeo.rotateY(Math.PI * 0.5);
  finalizeGeometry(toteBodyGeo);

  const toteOpeningGeo = new THREE.BoxGeometry(0.05, 0.012, 0.258);
  finalizeGeometry(toteOpeningGeo);

  const buildToteHandlesGeo = (side: -1 | 1, outerOffset: number): THREE.BufferGeometry => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * (0.204 + outerOffset), 1.09, -0.088),
      new THREE.Vector3(side * (0.195 + outerOffset * 0.6), 1.24, -0.082),
      new THREE.Vector3(side * (0.165 + outerOffset * 0.3), 1.375, -0.058),
      new THREE.Vector3(side * (0.144 + outerOffset * 0.2), 1.414, 0.0),
      new THREE.Vector3(side * (0.165 + outerOffset * 0.3), 1.375, 0.058),
      new THREE.Vector3(side * (0.195 + outerOffset * 0.6), 1.24, 0.082),
      new THREE.Vector3(side * (0.204 + outerOffset), 1.09, 0.088),
    ]);
    return finalizeGeometry(new THREE.TubeGeometry(curve, 18, 0.0075, 6, false));
  };
  const toteHandleLeftInnerGeo = buildToteHandlesGeo(-1, -0.024);
  const toteHandleLeftOuterGeo = buildToteHandlesGeo(-1, 0.024);
  const toteHandleRightInnerGeo = buildToteHandlesGeo(1, -0.024);
  const toteHandleRightOuterGeo = buildToteHandlesGeo(1, 0.024);

  // Accessories: subtle wristwatch & leather/woven bracelet cuff
  const watchBandGeo = new THREE.TorusGeometry(0.0335, 0.0052, 6, 14);
  watchBandGeo.rotateX(Math.PI * 0.5);
  watchBandGeo.scale(1.02, 1, 1.06);
  finalizeGeometry(watchBandGeo);

  const watchCaseGeo = new THREE.CylinderGeometry(0.0125, 0.0125, 0.006, 10);
  watchCaseGeo.rotateZ(Math.PI * 0.5);
  finalizeGeometry(watchCaseGeo);

  const watchDialGeo = new THREE.CylinderGeometry(0.0095, 0.0095, 0.0068, 10);
  watchDialGeo.rotateZ(Math.PI * 0.5);
  finalizeGeometry(watchDialGeo);

  const wristCuffGeo = new THREE.CylinderGeometry(0.035, 0.034, 0.02, 12);
  finalizeGeometry(wristCuffGeo);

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
    phoneBodyGeo,
    phoneScreenGeo,
    phoneCamBumpGeo,
    phoneCamLensGeo,
    capDomeGeo,
    capBrimGeo,
    bucketHatGeo,
    bucketBandGeo,
    glassesBarGeo,
    glassesTempleGeo,
    bagPouchGeo,
    bagStrapGeo,
    strapBuckleGeo,
    backpackBodyGeo,
    backpackPocketGeo,
    backpackZipGeo,
    backpackLoopGeo,
    backpackStrapLeftGeo,
    backpackStrapRightGeo,
    toteBodyGeo,
    toteOpeningGeo,
    toteHandleLeftInnerGeo,
    toteHandleLeftOuterGeo,
    toteHandleRightInnerGeo,
    toteHandleRightOuterGeo,
    watchBandGeo,
    watchCaseGeo,
    watchDialGeo,
    wristCuffGeo,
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
  private readonly sharedTextures: THREE.Texture[] = [];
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
      geos.phoneBodyGeo,
      geos.phoneScreenGeo,
      geos.phoneCamBumpGeo,
      geos.phoneCamLensGeo,
      geos.capDomeGeo,
      geos.capBrimGeo,
      geos.bucketHatGeo,
      geos.bucketBandGeo,
      geos.glassesBarGeo,
      geos.glassesTempleGeo,
      geos.bagPouchGeo,
      geos.bagStrapGeo,
      geos.strapBuckleGeo,
      geos.backpackBodyGeo,
      geos.backpackPocketGeo,
      geos.backpackZipGeo,
      geos.backpackLoopGeo,
      geos.backpackStrapLeftGeo,
      geos.backpackStrapRightGeo,
      geos.toteBodyGeo,
      geos.toteOpeningGeo,
      geos.toteHandleLeftInnerGeo,
      geos.toteHandleLeftOuterGeo,
      geos.toteHandleRightInnerGeo,
      geos.toteHandleRightOuterGeo,
      geos.watchBandGeo,
      geos.watchCaseGeo,
      geos.watchDialGeo,
      geos.wristCuffGeo,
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
    const backpackMats = BACKPACK_COLORS.map(
      (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.82, metalness: 0.03 }),
    );
    const toteMats = TOTE_COLORS.map(
      (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0.0 }),
    );
    const capMats = CAP_COLORS.map(
      (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.86, metalness: 0.0 }),
    );
    const bucketHatMats = BUCKET_HAT_COLORS.map(
      (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0.0 }),
    );
    const tieMats = TIE_COLORS.map(
      (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.72, metalness: 0.0 }),
    );
    const cuffMats = CUFF_COLORS.map(
      (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.68, metalness: 0.06 }),
    );

    const beltMat = new THREE.MeshStandardMaterial({ color: '#261e19', roughness: 0.62, metalness: 0.08 });
    const eyeMat = new THREE.MeshStandardMaterial({ color: '#1b1410', roughness: 0.24, metalness: 0.05 });
    const buckleMat = new THREE.MeshStandardMaterial({ color: '#9ca3af', roughness: 0.3, metalness: 0.88 });
    const soleMat = new THREE.MeshStandardMaterial({ color: '#23252a', roughness: 0.9, metalness: 0.0 });
    const poleMat = new THREE.MeshStandardMaterial({ color: '#4b5563', metalness: 0.82, roughness: 0.32 });
    const handleMat = new THREE.MeshStandardMaterial({ color: '#3b2b20', roughness: 0.55, metalness: 0.05 });
    const glassesMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.16, metalness: 0.78 });
    const strapWebbingMat = new THREE.MeshStandardMaterial({ color: '#23272e', roughness: 0.85, metalness: 0.02 });
    const toteInteriorMat = new THREE.MeshStandardMaterial({ color: '#221f1c', roughness: 0.96, metalness: 0.0 });
    const phoneChassisMat = new THREE.MeshStandardMaterial({ color: '#2a2f39', roughness: 0.34, metalness: 0.74 });
    const phoneBumpMat = new THREE.MeshStandardMaterial({ color: '#1b2028', roughness: 0.28, metalness: 0.82 });
    const phoneScreenTex = createPhoneScreenTexture();
    if (phoneScreenTex) {
      this.sharedTextures.push(phoneScreenTex);
    }
    const phoneScreenMat = new THREE.MeshStandardMaterial({
      color: phoneScreenTex ? '#d9e0ea' : '#1b2432',
      map: phoneScreenTex ?? undefined,
      emissive: phoneScreenTex ? '#d4e2f0' : '#263447',
      emissiveMap: phoneScreenTex ?? undefined,
      emissiveIntensity: phoneScreenTex ? 0.28 : 0.18,
      roughness: 0.18,
      metalness: 0.06,
    });

    this.sharedMats.push(
      ...skinMats,
      ...hairMats,
      ...shirtMats,
      ...pantsMats,
      ...shoeMats,
      ...canopyMats,
      ...bagMats,
      ...backpackMats,
      ...toteMats,
      ...capMats,
      ...bucketHatMats,
      ...tieMats,
      ...cuffMats,
      beltMat,
      eyeMat,
      buckleMat,
      soleMat,
      poleMat,
      handleMat,
      glassesMat,
      strapWebbingMat,
      toteInteriorMat,
      phoneChassisMat,
      phoneBumpMat,
      phoneScreenMat,
    );

    const routes = layout.pedestrianRoutes;
    const regularSpots = buildRegularSpots(layout);
    const regularCount = regularSpots.length > 0 ? Math.round(count * 0.25) : 0;
    let regularsAssigned = 0;
    let bucketHatsAssigned = 0;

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
      const isBaywalkStroller = x < -148;
      const hairStyle = (i * 7 + (i >> 2)) % 3;
      const wearsCap = hairStyle === 0 && i % 5 === 1;
      const wearsBucketHat = !wearsCap && isBaywalkStroller && hairStyle !== 2 && bucketHatsAssigned < 2;

      if (hairStyle === 0) {
        const hair = new THREE.Mesh(geos.hairShortGeo, hairMat);
        hair.castShadow = true;
        headGroup.add(hair);
      } else if (hairStyle === 1) {
        const hairBase = new THREE.Mesh(geos.hairSweptBaseGeo, hairMat);
        hairBase.castShadow = true;
        headGroup.add(hairBase);
        if (!wearsBucketHat) {
          const hairCrest = new THREE.Mesh(geos.hairSweptCrestGeo, hairMat);
          hairCrest.castShadow = true;
          headGroup.add(hairCrest);
        }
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

      // Select accessories (~45% silhouette variety without clutter)
      if (wearsCap) {
        const capMat = capMats[(i * 3) % capMats.length];
        const capDome = new THREE.Mesh(geos.capDomeGeo, capMat);
        capDome.castShadow = true;
        headGroup.add(capDome);
        const capBrim = new THREE.Mesh(geos.capBrimGeo, capMat);
        capBrim.castShadow = true;
        headGroup.add(capBrim);
      } else if (wearsBucketHat) {
        const hatMat = bucketHatMats[bucketHatsAssigned % bucketHatMats.length];
        const hatMesh = new THREE.Mesh(geos.bucketHatGeo, hatMat);
        hatMesh.castShadow = true;
        headGroup.add(hatMesh);
        const bandMesh = new THREE.Mesh(geos.bucketBandGeo, tieMats[(i + 1) % tieMats.length]);
        headGroup.add(bandMesh);
        bucketHatsAssigned++;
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

      // Mutually exclusive bag fits (20% backpack, 20% canvas tote, 20% crossbody sling, 40% none)
      const bagRoll = i % 5;
      let leftArmRestZ = ARM_REST_Z;
      let rightArmRestZ = ARM_REST_Z;
      if (bagRoll === 0) {
        // Compact urban backpack hugging back torso cleanly with twin shoulder straps
        const packMat = backpackMats[(i * 3) % backpackMats.length];
        const body = new THREE.Mesh(geos.backpackBodyGeo, packMat);
        body.position.set(0, 1.158, -0.172);
        body.castShadow = true;
        root.add(body);

        const pocket = new THREE.Mesh(geos.backpackPocketGeo, strapWebbingMat);
        pocket.position.set(0, 1.08, -0.236);
        pocket.castShadow = true;
        root.add(pocket);

        const zip = new THREE.Mesh(geos.backpackZipGeo, buckleMat);
        zip.position.set(0, 1.116, -0.258);
        root.add(zip);

        const topLoop = new THREE.Mesh(geos.backpackLoopGeo, strapWebbingMat);
        topLoop.position.set(0, 1.326, -0.158);
        root.add(topLoop);

        const strapL = new THREE.Mesh(geos.backpackStrapLeftGeo, strapWebbingMat);
        root.add(strapL);
        const strapR = new THREE.Mesh(geos.backpackStrapRightGeo, strapWebbingMat);
        root.add(strapR);
      } else if (bagRoll === 1) {
        // Structured canvas shoulder tote hanging cleanly at hip/side with twin arched handles
        const toteMat = toteMats[(i * 3 + 1) % toteMats.length];
        const toteSide: -1 | 1 = i % 10 === 1 ? -1 : 1;
        const toteBody = new THREE.Mesh(geos.toteBodyGeo, toteMat);
        toteBody.position.set(toteSide * 0.204, 0.955, -0.025);
        toteBody.rotation.z = toteSide * 0.06;
        toteBody.castShadow = true;
        root.add(toteBody);

        const toteOpening = new THREE.Mesh(geos.toteOpeningGeo, toteInteriorMat);
        toteOpening.position.set(toteSide * 0.195, 1.105, -0.025);
        toteOpening.rotation.z = toteSide * 0.06;
        root.add(toteOpening);

        const hInner = new THREE.Mesh(
          toteSide < 0 ? geos.toteHandleLeftInnerGeo : geos.toteHandleRightInnerGeo,
          strapWebbingMat,
        );
        const hOuter = new THREE.Mesh(
          toteSide < 0 ? geos.toteHandleLeftOuterGeo : geos.toteHandleRightOuterGeo,
          strapWebbingMat,
        );
        root.add(hInner, hOuter);

        // Give the carrying arm a subtle natural outward clearance around the tote
        if (toteSide < 0) leftArmRestZ = ARM_REST_Z + 0.08;
        else rightArmRestZ = ARM_REST_Z + 0.08;
      } else if (bagRoll === 2) {
        // Sleeker fitted crossbody sling with diagonal chest strap + metallic slider buckle
        const bagMat = bagMats[(i * 5) % bagMats.length];
        const bagSide: -1 | 1 = i % 10 === 2 ? -1 : 1;
        const pouch = new THREE.Mesh(geos.bagPouchGeo, bagMat);
        pouch.position.set(bagSide * 0.192, 0.952, 0);
        pouch.rotation.z = bagSide * 0.09;
        pouch.castShadow = true;
        root.add(pouch);

        const strap = new THREE.Mesh(geos.bagStrapGeo, strapWebbingMat);
        strap.position.set(bagSide * 0.048, 1.185, 0);
        strap.rotation.z = bagSide * 0.51;
        root.add(strap);

        const sBuckle = new THREE.Mesh(geos.strapBuckleGeo, buckleMat);
        sBuckle.position.set(bagSide * 0.048, 1.185, 0.127);
        sBuckle.rotation.z = bagSide * 0.51;
        root.add(sBuckle);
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
      leftArm.rotation.z = -leftArmRestZ;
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
      rightArm.rotation.z = rightArmRestZ;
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

      // Subtle wrist watch / leather cuff accessories on select NPCs
      const wearsWatch = i % 3 === 0 || (isRegular && pose === 'phone');
      if (wearsWatch) {
        const onRightWrist = i % 9 === 0 && !(isRegular && pose === 'phone');
        const wristArm = onRightWrist ? rightArm : leftArm;
        const wristSide = onRightWrist ? 1 : -1;
        const wBand = new THREE.Mesh(geos.watchBandGeo, i % 2 === 0 ? beltMat : strapWebbingMat);
        wBand.position.set(0, -0.482, 0);
        wristArm.add(wBand);
        const wCase = new THREE.Mesh(geos.watchCaseGeo, buckleMat);
        wCase.position.set(wristSide * 0.036, -0.482, 0.004);
        wristArm.add(wCase);
        const wDial = new THREE.Mesh(geos.watchDialGeo, glassesMat);
        wDial.position.set(wristSide * 0.0375, -0.482, 0.004);
        wristArm.add(wDial);
      }
      if (i % 5 === 3 || (wearsWatch && i % 4 === 0)) {
        const cuffArm = wearsWatch ? rightArm : i % 2 === 0 ? leftArm : rightArm;
        const cuff = new THREE.Mesh(geos.wristCuffGeo, cuffMats[i % cuffMats.length]);
        cuff.position.set(0, -0.48, 0);
        cuffArm.add(cuff);
      }

      // Refined pocket smartphone prop (dark slate chassis + muted OLED UI screen + dual-camera bump)
      // Oriented cleanly toward the NPC's eyes during the checking-phone pose
      const phoneProp = new THREE.Group();
      const phoneBody = new THREE.Mesh(geos.phoneBodyGeo, phoneChassisMat);
      phoneProp.add(phoneBody);
      const phoneScreen = new THREE.Mesh(geos.phoneScreenGeo, phoneScreenMat);
      phoneScreen.position.z = 0.0048;
      phoneProp.add(phoneScreen);
      const camBump = new THREE.Mesh(geos.phoneCamBumpGeo, phoneBumpMat);
      camBump.position.set(-0.015, 0.044, -0.0068);
      phoneProp.add(camBump);
      const camLensTop = new THREE.Mesh(geos.phoneCamLensGeo, glassesMat);
      camLensTop.position.set(-0.015, 0.05, -0.0074);
      phoneProp.add(camLensTop);
      const camLensBot = new THREE.Mesh(geos.phoneCamLensGeo, glassesMat);
      camLensBot.position.set(-0.015, 0.038, -0.0074);
      phoneProp.add(camLensBot);
      phoneProp.position.set(0, -0.528, 0.044);
      phoneProp.rotation.set(1.88, Math.PI + 0.36, 0);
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
        leftArmRestZ,
        rightArmRestZ,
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
      let targetLeftArmZ = -a.leftArmRestZ;
      let targetRightArmZ = a.rightArmRestZ;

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
      a.leftArm.rotation.z = THREE.MathUtils.lerp(a.leftArm.rotation.z, targetLeftArmZ, armLerp);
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
    for (const t of this.sharedTextures) t.dispose();
  }
}
