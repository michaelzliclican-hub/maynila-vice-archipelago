import * as THREE from 'three';
import type { VehicleType } from '@/engine/types';
import type { ProceduralTexturePack } from '@/rendering/proceduralTextures';
import { SPORTS_CAR_PALETTES, TRICYCLE_PALETTES, VEHICLE_SPECS } from './VehicleSpecs';

export interface VehicleRig {
  root: THREE.Group;
  wheels: THREE.Object3D[];
  brakeLightsMat: THREE.MeshStandardMaterial;
  headLightsMat: THREE.MeshStandardMaterial;
  dispose: () => void;
}

/**
 * MAYNILA concept palette accents:
 * Cream #F3EBDC, Coastal Teal #4E9A98, Coral #E98B74,
 * Manila Gold #D8A855, Charcoal #32353D, Olive #545946
 */
const JEEPNEY_SOLID_PALETTE = ['#D95843', '#4E9A98', '#545946'];
const TRICYCLE_CONCEPT_PALETTE = ['#4E9A98', '#E98B74', '#D8A855', '#545946'];
const COUPE_CONCEPT_PALETTE = ['#E25B4B', '#3E9694', '#D8A855', '#F3EBDC'];
const COUPE_CALIPER_PALETTE = ['#D8A855', '#E98B74', '#E25B4B', '#4E9A98'];

function makeSoftConeGeometry(
  nearRadius: number,
  farRadius: number,
  length: number,
  tintHex: string,
): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(farRadius, nearRadius, length, 16, 4, true);
  // Move base (nearRadius) to y=0 and far end to y=length
  geo.translate(0, length * 0.5, 0);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color(tintHex);

  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = THREE.MathUtils.clamp(y / length, 0, 1);
    // Smooth quadratic fade to pure black so additive blending has zero hard cutoff
    const falloff = (1 - t) * (1 - t);
    colors[i * 3] = c.r * falloff;
    colors[i * 3 + 1] = c.g * falloff;
    colors[i * 3 + 2] = c.b * falloff;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  // Align +Y cylinder axis forward along +Z
  geo.rotateX(Math.PI * 0.5);
  return geo;
}

function makeSoftHaloGeometry(radius: number, tintHex: string): THREE.BufferGeometry {
  const geo = new THREE.CircleGeometry(radius, 18);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color(tintHex);

  for (let i = 0; i < pos.count; i++) {
    const d = Math.hypot(pos.getX(i), pos.getY(i));
    const t = THREE.MathUtils.clamp(d / radius, 0, 1);
    const falloff = (1 - t) * (1 - t);
    colors[i * 3] = c.r * falloff;
    colors[i * 3 + 1] = c.g * falloff;
    colors[i * 3 + 2] = c.b * falloff;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

function bindHeadlightGlowController(
  headLightsMat: THREE.MeshStandardMaterial,
  glowMaterials: THREE.MeshBasicMaterial[],
): void {
  let intensity = headLightsMat.emissiveIntensity;
  const apply = (v: number): void => {
    // Daytime: 0.5..1.35 -> cones hidden; Dusk/Night: 1.5..4.15 -> soft additive cones & halos fade in
    const t = THREE.MathUtils.clamp((v - 1.38) / 1.95, 0, 1);
    const haloOpacity = t * 0.34;
    const coneOpacity = t * 0.16;
    for (const gm of glowMaterials) {
      const next = gm.userData.isCone ? coneOpacity : haloOpacity;
      gm.opacity = next;
      gm.visible = next > 0.008;
    }
  };

  apply(intensity);

  Object.defineProperty(headLightsMat, 'emissiveIntensity', {
    configurable: true,
    enumerable: true,
    get: () => intensity,
    set: (v: number) => {
      intensity = v;
      apply(v);
    },
  });
}

function attachHeadlightGlow(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  coneLength: number,
  farRadius: number,
  haloRadius: number,
  glowMaterials: THREE.MeshBasicMaterial[],
  tintHex = '#FFF2C6',
  pitchDown = 0.13,
): void {
  const haloMat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    vertexColors: true,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  haloMat.userData.isCone = false;
  glowMaterials.push(haloMat);

  const halo = new THREE.Mesh(makeSoftHaloGeometry(haloRadius, tintHex), haloMat);
  halo.position.set(x, y, z + 0.03);
  halo.renderOrder = 4;
  parent.add(halo);

  const coneMat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    vertexColors: true,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  coneMat.userData.isCone = true;
  glowMaterials.push(coneMat);

  const cone = new THREE.Mesh(makeSoftConeGeometry(haloRadius * 0.38, farRadius, coneLength, tintHex), coneMat);
  cone.position.set(x, y, z + 0.02);
  cone.rotation.x = pitchDown;
  cone.renderOrder = 3;
  parent.add(cone);
}

function makeJeepneyWheelMesh(radius: number, width: number, accentHex: string): THREE.Group {
  const pivot = new THREE.Group();

  const tireMat = new THREE.MeshStandardMaterial({ color: '#1b1f26', roughness: 0.86, metalness: 0.06 });
  const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 24);
  tireGeo.rotateZ(Math.PI * 0.5);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  pivot.add(tire);

  // Rounded tire sidewall shoulders
  const wallMat = new THREE.MeshStandardMaterial({ color: '#242933', roughness: 0.8, metalness: 0.08 });
  const wallGeo = new THREE.TorusGeometry(radius * 0.78, width * 0.22, 8, 22);
  wallGeo.rotateY(Math.PI * 0.5);
  const wall = new THREE.Mesh(wallGeo, wallMat);
  pivot.add(wall);

  const chromeRimMat = new THREE.MeshStandardMaterial({
    color: '#c4cfd9',
    metalness: 0.9,
    roughness: 0.17,
  });
  const dishAccentMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    metalness: 0.45,
    roughness: 0.3,
  });
  const beadRingMat = new THREE.MeshStandardMaterial({
    color: '#232833',
    metalness: 0.4,
    roughness: 0.55,
  });

  // Dark tire-to-rim bead ring for crisp contrast
  const beadGeo = new THREE.CylinderGeometry(radius * 0.66, radius * 0.66, width + 0.014, 20);
  beadGeo.rotateZ(Math.PI * 0.5);
  pivot.add(new THREE.Mesh(beadGeo, beadRingMat));

  // Outer chrome lip & painted steel wheel dish
  const rimGeo = new THREE.CylinderGeometry(radius * 0.6, radius * 0.6, width + 0.022, 18);
  rimGeo.rotateZ(Math.PI * 0.5);
  pivot.add(new THREE.Mesh(rimGeo, chromeRimMat));

  const accentRingGeo = new THREE.CylinderGeometry(radius * 0.5, radius * 0.5, width + 0.032, 18);
  accentRingGeo.rotateZ(Math.PI * 0.5);
  pivot.add(new THREE.Mesh(accentRingGeo, dishAccentMat));

  // Gleaming domed chrome center hubcap
  const capGeo = new THREE.SphereGeometry(radius * 0.28, 12, 8);
  capGeo.scale(0.55, 1, 1);
  for (const sx of [-1, 1]) {
    const cap = new THREE.Mesh(capGeo, chromeRimMat);
    cap.position.x = sx * (width * 0.46);
    pivot.add(cap);
  }

  // 6 chrome lug bolts
  const lugGeo = new THREE.CylinderGeometry(radius * 0.038, radius * 0.038, width + 0.05, 6);
  lugGeo.rotateZ(Math.PI * 0.5);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const lug = new THREE.Mesh(lugGeo, chromeRimMat);
    lug.position.set(0, Math.sin(a) * radius * 0.36, Math.cos(a) * radius * 0.36);
    pivot.add(lug);
  }

  return pivot;
}

function makeSpokedMotoWheelMesh(radius: number, width: number): THREE.Group {
  const pivot = new THREE.Group();

  const tireMat = new THREE.MeshStandardMaterial({ color: '#1b1f26', roughness: 0.85, metalness: 0.06 });
  const tireGeo = new THREE.TorusGeometry(radius - width * 0.38, width * 0.42, 12, 24);
  tireGeo.rotateY(Math.PI * 0.5);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  pivot.add(tire);

  const rimMetalMat = new THREE.MeshStandardMaterial({
    color: '#9aa8b8',
    metalness: 0.88,
    roughness: 0.22,
  });
  const spokeMetalMat = new THREE.MeshStandardMaterial({
    color: '#cdd6e0',
    metalness: 0.92,
    roughness: 0.16,
  });
  const hubMat = new THREE.MeshStandardMaterial({
    color: '#20252f',
    metalness: 0.68,
    roughness: 0.36,
  });

  // Higher-contrast metallic gunmetal-silver outer rim ring
  const rimGeo = new THREE.TorusGeometry(radius * 0.72, width * 0.165, 10, 24);
  rimGeo.rotateY(Math.PI * 0.5);
  pivot.add(new THREE.Mesh(rimGeo, rimMetalMat));

  // Inner dark rim flange accent
  const flangeGeo = new THREE.TorusGeometry(radius * 0.64, width * 0.075, 8, 22);
  flangeGeo.rotateY(Math.PI * 0.5);
  pivot.add(new THREE.Mesh(flangeGeo, hubMat));

  // Center brake drum hub
  const hubGeo = new THREE.CylinderGeometry(radius * 0.26, radius * 0.26, width * 0.96, 12);
  hubGeo.rotateZ(Math.PI * 0.5);
  pivot.add(new THREE.Mesh(hubGeo, hubMat));

  // 8 crisp high-contrast crossed metallic spokes
  const spokeGeo = new THREE.CylinderGeometry(0.0115, 0.0115, radius * 1.38, 6);
  for (let i = 0; i < 8; i++) {
    const spoke = new THREE.Mesh(spokeGeo, spokeMetalMat);
    spoke.rotation.x = (i / 8) * Math.PI;
    spoke.position.x = i % 2 === 0 ? width * 0.1 : -width * 0.1;
    pivot.add(spoke);
  }

  return pivot;
}

function makeSportsAlloyWheelMesh(radius: number, width: number, hubAccentHex: string): THREE.Group {
  const pivot = new THREE.Group();

  const tireMat = new THREE.MeshStandardMaterial({ color: '#171b22', roughness: 0.82, metalness: 0.08 });
  const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 26);
  tireGeo.rotateZ(Math.PI * 0.5);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  pivot.add(tire);

  const outerRimMat = new THREE.MeshStandardMaterial({
    color: '#5c6775',
    metalness: 0.88,
    roughness: 0.24,
  });
  const spokeMat = new THREE.MeshStandardMaterial({
    color: '#93a0b0',
    metalness: 0.9,
    roughness: 0.2,
  });
  const barrelMat = new THREE.MeshStandardMaterial({
    color: '#171b22',
    metalness: 0.62,
    roughness: 0.42,
  });
  const rotorMat = new THREE.MeshStandardMaterial({
    color: '#738090',
    metalness: 0.84,
    roughness: 0.34,
  });
  const centerLockMat = new THREE.MeshStandardMaterial({
    color: hubAccentHex,
    metalness: 0.76,
    roughness: 0.22,
  });

  // Deep-dish satin gunmetal outer barrel rim lips on both faces
  const lipGeo = new THREE.TorusGeometry(radius * 0.73, radius * 0.068, 10, 24);
  lipGeo.rotateY(Math.PI * 0.5);
  for (const sx of [-1, 1]) {
    const lip = new THREE.Mesh(lipGeo, outerRimMat);
    lip.position.x = sx * (width * 0.43);
    pivot.add(lip);
  }

  // Dark recessed inner barrel
  const barrelGeo = new THREE.CylinderGeometry(radius * 0.69, radius * 0.69, width * 0.86, 20);
  barrelGeo.rotateZ(Math.PI * 0.5);
  pivot.add(new THREE.Mesh(barrelGeo, barrelMat));

  // Slotted metallic brake rotor disc inside the rim
  const rotorGeo = new THREE.CylinderGeometry(radius * 0.56, radius * 0.56, width * 0.2, 20);
  rotorGeo.rotateZ(Math.PI * 0.5);
  pivot.add(new THREE.Mesh(rotorGeo, rotorMat));

  // 5 twin-spoke (10-spoke) machined dark-silver GT alloy spokes
  const spokeGeo = new THREE.BoxGeometry(width * 0.18, radius * 0.67, radius * 0.064);
  for (let i = 0; i < 5; i++) {
    const baseAngle = (i / 5) * Math.PI * 2;
    for (const pair of [-0.145, 0.145]) {
      const a = baseAngle + pair;
      for (const sx of [-1, 1]) {
        const spoke = new THREE.Mesh(spokeGeo, spokeMat);
        spoke.position.set(
          sx * (width * 0.37),
          Math.sin(a) * radius * 0.38,
          Math.cos(a) * radius * 0.38,
        );
        spoke.rotation.x = -a + Math.PI * 0.5;
        pivot.add(spoke);
      }
    }
  }

  // Anodized center-lock hub cap
  const hubGeo = new THREE.CylinderGeometry(radius * 0.19, radius * 0.21, width + 0.04, 12);
  hubGeo.rotateZ(Math.PI * 0.5);
  pivot.add(new THREE.Mesh(hubGeo, centerLockMat));

  return pivot;
}

function createJeepneyCanopyRoofGeometry(): THREE.ExtrudeGeometry {
  // Low-profile sculpted beveled cream canopy roof (NO vertical fins!)
  const shape = new THREE.Shape();
  shape.moveTo(-1.05, 0.0);
  shape.lineTo(1.05, 0.0);
  shape.quadraticCurveTo(1.06, 0.09, 0.92, 0.13);
  shape.quadraticCurveTo(0.0, 0.21, -0.92, 0.13);
  shape.quadraticCurveTo(-1.06, 0.09, -1.05, 0.0);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 3.92,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.04,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -1.96);
  geo.computeVertexNormals();
  return geo;
}

function createTricycleArchedRoofGeometry(): THREE.ExtrudeGeometry {
  // Gracefully vaulted canopy roof spanning rider (-0.95) and sidecar (+0.88)
  const shape = new THREE.Shape();
  shape.moveTo(-0.96, 0.0);
  shape.lineTo(0.92, 0.0);
  shape.lineTo(0.92, 0.055);
  shape.quadraticCurveTo(0.0, 0.22, -0.96, 0.055);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 2.06,
    bevelEnabled: true,
    bevelThickness: 0.045,
    bevelSize: 0.035,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -1.03);
  geo.computeVertexNormals();
  return geo;
}

function createMotorcycleTeardropTankGeometry(): THREE.LatheGeometry {
  // Sculpted teardrop fuel tank profile revolved around Y, then rotated along Z
  const pts = [
    new THREE.Vector2(0.01, -0.34),
    new THREE.Vector2(0.11, -0.28),
    new THREE.Vector2(0.16, -0.1),
    new THREE.Vector2(0.195, 0.12),
    new THREE.Vector2(0.165, 0.26),
    new THREE.Vector2(0.075, 0.34),
    new THREE.Vector2(0.01, 0.36),
  ];
  const geo = new THREE.LatheGeometry(pts, 16);
  geo.scale(0.95, 1.0, 0.85);
  geo.rotateX(Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

function createCoupeLowerChassisGeometry(): THREE.ExtrudeGeometry {
  // Sleek low-slung fastback body up to the window beltline with subtle ducktail rear deck
  const shape = new THREE.Shape();
  shape.moveTo(-2.14, 0.0);
  shape.lineTo(2.12, 0.0);
  shape.quadraticCurveTo(2.27, 0.07, 2.24, 0.21); // Sharp front splitter & nose
  shape.quadraticCurveTo(2.04, 0.42, 1.32, 0.5); // Low sculpted hood
  shape.lineTo(0.84, 0.52); // Base of windshield cowl
  shape.lineTo(0.72, 0.24); // Recessed cockpit front footwell wall
  shape.lineTo(-0.92, 0.24); // Recessed cockpit floor/seat tub
  shape.lineTo(-1.12, 0.55); // Sleek low rear bulkhead deck
  shape.lineTo(-1.86, 0.54); // Tapered fastback rear deck
  shape.quadraticCurveTo(-2.1, 0.56, -2.18, 0.49); // Integrated GT ducktail lip
  shape.quadraticCurveTo(-2.25, 0.33, -2.2, 0.11); // Rear diffuser tail
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 1.72,
    bevelEnabled: true,
    bevelThickness: 0.07,
    bevelSize: 0.06,
    bevelSegments: 3,
  });
  geo.translate(0, -0.12, -0.86);
  geo.rotateY(-Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

function createCoupeRoofCapGeometry(): THREE.ExtrudeGeometry {
  // Sleeker, lower-profile tapered fastback roof panel crowning the smoked glass greenhouse
  const shape = new THREE.Shape();
  shape.moveTo(-1.04, 0.0);
  shape.lineTo(0.2, 0.0);
  shape.quadraticCurveTo(-0.1, 0.1, -0.62, 0.085);
  shape.quadraticCurveTo(-0.92, 0.065, -1.04, 0.0);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 1.24,
    bevelEnabled: true,
    bevelThickness: 0.045,
    bevelSize: 0.038,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -0.62);
  geo.rotateY(-Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

export function createVehicleRig(
  type: VehicleType,
  textures: ProceduralTexturePack,
  colorIndex = 0,
): VehicleRig {
  const spec = VEHICLE_SPECS[type];
  const root = new THREE.Group();

  const headLightsMat = new THREE.MeshStandardMaterial({
    color: '#fffbeb',
    emissive: new THREE.Color('#fef08a'),
    emissiveIntensity: 1.1,
    roughness: 0.12,
  });
  const brakeLightsMat = new THREE.MeshStandardMaterial({
    color: '#dc2626',
    emissive: new THREE.Color('#ff293b'),
    emissiveIntensity: 1.25,
    roughness: 0.16,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: '#cfd8e3',
    metalness: 0.91,
    roughness: 0.14,
  });
  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: '#1b1f28',
    roughness: 0.48,
    metalness: 0.35,
  });
  const rubberMat = new THREE.MeshStandardMaterial({
    color: '#171b22',
    roughness: 0.88,
    metalness: 0.05,
  });
  const amberLensMat = new THREE.MeshStandardMaterial({
    color: '#d97706',
    emissive: new THREE.Color('#f59e0b'),
    emissiveIntensity: 0.65,
    roughness: 0.2,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: '#0d1b29',
    metalness: 0.9,
    roughness: 0.06,
    transparent: true,
    opacity: 0.72,
  });
  const interiorMat = new THREE.MeshStandardMaterial({
    color: '#2a2d35',
    roughness: 0.82,
    metalness: 0.12,
  });
  const leatherMat = new THREE.MeshStandardMaterial({
    color: '#7c3f2c',
    roughness: 0.72,
    metalness: 0.06,
  });
  const gaugeGlowMat = new THREE.MeshStandardMaterial({
    color: '#4e9a98',
    emissive: new THREE.Color('#6ee7df'),
    emissiveIntensity: 1.15,
    roughness: 0.2,
  });

  const glowMaterials: THREE.MeshBasicMaterial[] = [];
  const wheels: THREE.Object3D[] = [];

  if (type === 'jeepney') {
    const liveryTex =
      textures.jeepneyLiveries.length > 0
        ? textures.jeepneyLiveries[colorIndex % textures.jeepneyLiveries.length]
        : undefined;
    const solidHex = JEEPNEY_SOLID_PALETTE[colorIndex % JEEPNEY_SOLID_PALETTE.length];
    const solidMat = new THREE.MeshStandardMaterial({
      color: solidHex,
      roughness: 0.28,
      metalness: 0.38,
    });
    const bodySideMat = new THREE.MeshStandardMaterial({
      color: liveryTex ? '#ffffff' : solidHex,
      map: liveryTex,
      roughness: 0.28,
      metalness: 0.34,
    });
    const roofMat = new THREE.MeshStandardMaterial({
      color: '#F3EBDC',
      roughness: 0.32,
      metalness: 0.18,
    });
    const goldAccentMat = new THREE.MeshStandardMaterial({
      color: '#D8A855',
      metalness: 0.88,
      roughness: 0.18,
    });
    const tealAccentMat = new THREE.MeshStandardMaterial({
      color: '#4E9A98',
      roughness: 0.34,
      metalness: 0.32,
    });

    // --- 1. Sculpted Stainless-Chrome Front Hood & Sloped Nose ---
    const hoodMain = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.78, 1.5), chromeMat);
    hoodMain.position.set(0, 0.44, 1.88);
    hoodMain.castShadow = true;
    root.add(hoodMain);

    const hoodCrown = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.14, 1.44), chromeMat);
    hoodCrown.position.set(0, 0.87, 1.84);
    hoodCrown.rotation.x = 0.045;
    hoodCrown.castShadow = true;
    root.add(hoodCrown);

    // Central chrome spine strip + side hood cooling louver slats
    const hoodRidge = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 1.4), goldAccentMat);
    hoodRidge.position.set(0, 0.95, 1.85);
    hoodRidge.rotation.x = 0.045;
    root.add(hoodRidge);

    for (const sx of [-0.7, 0.7]) {
      for (let lv = 0; lv < 5; lv++) {
        const louver = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.24, 0.05), darkTrimMat);
        louver.position.set(sx, 0.56, 1.45 + lv * 0.14);
        root.add(louver);
      }
    }

    // --- 2. Detailed Chrome Grille Slats, Hood Emblem & Front Bumper ---
    const grilleHousing = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.58, 0.11), darkTrimMat);
    grilleHousing.position.set(0, 0.45, 2.63);
    root.add(grilleHousing);

    const grilleChromeSurround = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.52, 0.07), chromeMat);
    grilleChromeSurround.position.set(0, 0.45, 2.665);
    root.add(grilleChromeSurround);

    const grilleBg = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.46, 0.06), rubberMat);
    grilleBg.position.set(0, 0.45, 2.685);
    root.add(grilleBg);

    for (let g = 0; g < 6; g++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.028, 0.055), chromeMat);
      slat.position.set(0, 0.26 + g * 0.076, 2.71);
      root.add(slat);
    }
    for (const gx of [-0.36, 0.36]) {
      const vBar = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.46, 0.06), chromeMat);
      vBar.position.set(gx, 0.45, 2.71);
      root.add(vBar);
    }

    // Philippine Sunburst grille emblem on dark medallion backing
    const grilleBadgeBack = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.04, 14), darkTrimMat);
    grilleBadgeBack.rotation.x = Math.PI * 0.5;
    grilleBadgeBack.position.set(0, 0.46, 2.725);
    root.add(grilleBadgeBack);
    const grilleBadge = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.105, 0.05, 12), goldAccentMat);
    grilleBadge.rotation.x = Math.PI * 0.5;
    grilleBadge.position.set(0, 0.46, 2.735);
    root.add(grilleBadge);

    // Heavy sculpted chrome front bumper + charcoal rub strip + rubber bumperettes + amber fog lamps
    const bumper = new THREE.Mesh(new THREE.BoxGeometry(2.16, 0.24, 0.32), chromeMat);
    bumper.position.set(0, 0.07, 2.76);
    bumper.castShadow = true;
    root.add(bumper);
    const bumperRubStrip = new THREE.Mesh(new THREE.BoxGeometry(2.12, 0.065, 0.06), darkTrimMat);
    bumperRubStrip.position.set(0, 0.07, 2.91);
    root.add(bumperRubStrip);
    for (const sx of [-0.58, 0.58]) {
      const guard = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.34, 0.15), rubberMat);
      guard.position.set(sx, 0.1, 2.92);
      root.add(guard);
      const fog = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.08, 10), amberLensMat);
      fog.rotation.x = Math.PI * 0.5;
      fog.position.set(sx * 1.48, 0.08, 2.91);
      root.add(fog);
    }
    const frontPlate = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.04), darkTrimMat);
    frontPlate.position.set(0, 0.06, 2.93);
    root.add(frontPlate);
    const frontPlateFace = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.12, 0.045), roofMat);
    frontPlateFace.position.set(0, 0.06, 2.935);
    root.add(frontPlateFace);

    // Enriched Manila Gold Sarao leaping horse hood ornament silhouette
    const ornPlinth = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.06, 0.44), darkTrimMat);
    ornPlinth.position.set(0, 0.96, 2.34);
    root.add(ornPlinth);
    const ornBase = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.05, 0.36), chromeMat);
    ornBase.position.set(0, 1.0, 2.36);
    root.add(ornBase);
    const ornTorso = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.22, 6, 8), goldAccentMat);
    ornTorso.rotation.x = 0.85;
    ornTorso.position.set(0, 1.15, 2.42);
    root.add(ornTorso);
    const ornNeck = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.16, 6, 8), goldAccentMat);
    ornNeck.rotation.x = -0.35;
    ornNeck.position.set(0, 1.29, 2.52);
    root.add(ornNeck);
    const ornHead = new THREE.Mesh(new THREE.ConeGeometry(0.048, 0.15, 6), goldAccentMat);
    ornHead.rotation.x = Math.PI * 0.48;
    ornHead.position.set(0, 1.36, 2.6);
    root.add(ornHead);
    // Swept Sarao mane/wing tail fin
    const ornWing = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.11, 0.24), goldAccentMat);
    ornWing.rotation.x = -0.32;
    ornWing.position.set(0, 1.17, 2.27);
    root.add(ornWing);

    // --- 3. Curved Front & Rear Fenders, Wheel-Well Arches & Suspension/Axle Accents ---
    for (const sx of [-1, 1]) {
      // Front sculpted fender body
      const fenderBody = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.34, 1.34), solidMat);
      fenderBody.position.set(sx * 0.89, 0.34, 1.88);
      fenderBody.castShadow = true;
      root.add(fenderBody);

      // Curved chrome front wheel-well arch flare
      const frontArch = new THREE.Mesh(
        new THREE.TorusGeometry(0.51, 0.065, 8, 16, Math.PI),
        chromeMat,
      );
      frontArch.rotation.y = Math.PI * 0.5;
      frontArch.position.set(sx * 1.04, -0.04, 1.85);
      root.add(frontArch);

      // Dark wheel-well backing liner (front)
      const frontLiner = new THREE.Mesh(
        new THREE.CylinderGeometry(0.49, 0.49, 0.32, 12, 1, true, 0, Math.PI),
        rubberMat,
      );
      frontLiner.rotation.z = Math.PI * 0.5;
      frontLiner.position.set(sx * 0.92, -0.05, 1.85);
      root.add(frontLiner);

      // Running board side step
      const step = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.07, 1.18), chromeMat);
      step.position.set(sx * 1.02, -0.02, 0.62);
      root.add(step);

      // Rear wheel-well chrome arch flare & dark wheel-well recess
      const rearArch = new THREE.Mesh(
        new THREE.TorusGeometry(0.52, 0.06, 8, 16, Math.PI),
        chromeMat,
      );
      rearArch.rotation.y = Math.PI * 0.5;
      rearArch.position.set(sx * 1.01, -0.04, -1.75);
      root.add(rearArch);

      const rearLiner = new THREE.Mesh(
        new THREE.CylinderGeometry(0.48, 0.48, 0.28, 12, 1, true, 0, Math.PI),
        rubberMat,
      );
      rearLiner.rotation.z = Math.PI * 0.5;
      rearLiner.position.set(sx * 0.88, -0.05, -1.75);
      root.add(rearLiner);

      // Slender chrome whip antenna with Manila Gold tip on front fender corners
      const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.015, 0.82, 6), chromeMat);
      antenna.position.set(sx * 0.98, 0.9, 2.46);
      antenna.rotation.x = -0.18;
      antenna.rotation.z = -sx * 0.14;
      root.add(antenna);
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 8), goldAccentMat);
      tip.position.set(sx * 1.04, 1.3, 2.38);
      root.add(tip);

      // Articulated twin chrome side-view mirrors
      const upperArm = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.34, 6), chromeMat);
      upperArm.rotation.z = Math.PI * 0.5;
      upperArm.position.set(sx * 1.14, 1.28, 1.16);
      root.add(upperArm);
      const lowerArm = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.3, 6), chromeMat);
      lowerArm.rotation.z = Math.PI * 0.5;
      lowerArm.position.set(sx * 1.12, 1.06, 1.16);
      root.add(lowerArm);
      const mirrorHousing = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.28, 0.16), chromeMat);
      mirrorHousing.position.set(sx * 1.3, 1.18, 1.16);
      root.add(mirrorHousing);
    }

    // Visible underbody axles, central differential & leaf-spring suspension accents
    for (const az of [1.85, -1.75]) {
      const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 1.78, 8), darkTrimMat);
      axle.rotation.z = Math.PI * 0.5;
      axle.position.set(0, -0.17, az);
      root.add(axle);

      const diff = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), darkTrimMat);
      diff.position.set(0, -0.16, az);
      root.add(diff);

      for (const sx of [-0.66, 0.66]) {
        const shock = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.34, 6), tealAccentMat);
        shock.position.set(sx, -0.02, az);
        shock.rotation.z = sx > 0 ? 0.16 : -0.16;
        root.add(shock);
      }
    }
    for (const sx of [-0.62, 0.62]) {
      const leafRail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 3.85), darkTrimMat);
      leafRail.position.set(sx, -0.1, 0.02);
      root.add(leafRail);
    }

    // --- 4. Main Painted Folk-Art Flank Body ---
    const lowerBody = new THREE.Mesh(
      new THREE.BoxGeometry(1.96, 0.86, 3.88),
      [bodySideMat, bodySideMat, solidMat, darkTrimMat, solidMat, solidMat],
    );
    lowerBody.position.set(0, 0.4, -0.78);
    lowerBody.castShadow = true;
    lowerBody.receiveShadow = true;
    root.add(lowerBody);

    // Chrome side rub-rail moldings above the flanks
    for (const sx of [-0.99, 0.99]) {
      const beltRail = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.06, 3.86), chromeMat);
      beltRail.position.set(sx, 0.84, -0.78);
      root.add(beltRail);
    }

    // --- 5. Recessed Cab Interior: Dashboard, Gauges, Steering Wheel, Driver & Passenger Benches ---
    const cabinFloor = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.06, 3.74), interiorMat);
    cabinFloor.position.set(0, 0.42, -0.78);
    root.add(cabinFloor);

    // Sculpted dashboard & illuminated instrument cluster
    const dash = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.24, 0.42), interiorMat);
    dash.position.set(0, 0.92, 0.96);
    root.add(dash);
    const dashTrim = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.04, 0.06), goldAccentMat);
    dashTrim.position.set(0, 0.98, 0.74);
    root.add(dashTrim);
    const gaugeCluster = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.11, 0.04), gaugeGlowMat);
    gaugeCluster.position.set(0.45, 0.99, 0.76);
    root.add(gaugeCluster);

    // Tilted steering column & classic 3-spoke steering wheel on driver left (+X)
    const steerCol = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.038, 0.42, 8), darkTrimMat);
    steerCol.rotation.x = 0.65;
    steerCol.position.set(0.46, 0.96, 0.82);
    root.add(steerCol);
    const steerWheel = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.024, 8, 18), rubberMat);
    steerWheel.position.set(0.46, 1.08, 0.69);
    steerWheel.rotation.x = 0.65;
    root.add(steerWheel);
    const steerHub = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.04, 10), chromeMat);
    steerHub.rotation.x = Math.PI * 0.5 + 0.65;
    steerHub.position.set(0.46, 1.08, 0.69);
    root.add(steerHub);

    // Driver & front co-pilot seats
    for (const sx of [0.46, -0.46]) {
      const seatBase = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.16, 0.5), leatherMat);
      seatBase.position.set(sx, 0.64, 0.34);
      root.add(seatBase);
      const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.56, 0.14), leatherMat);
      seatBack.position.set(sx, 0.98, 0.14);
      seatBack.rotation.x = -0.14;
      root.add(seatBack);
    }

    // Parallel rear passenger benches with backrests & overhead chrome grab rails
    for (const sx of [-0.72, 0.72]) {
      const benchSeat = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.2, 2.52), leatherMat);
      benchSeat.position.set(sx, 0.64, -1.32);
      root.add(benchSeat);
      const benchBack = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.34, 2.52), leatherMat);
      benchBack.position.set(sx * 1.18, 0.88, -1.32);
      root.add(benchBack);

      const ceilingGrabRail = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 2.75, 8), chromeMat);
      ceilingGrabRail.rotation.x = Math.PI * 0.5;
      ceilingGrabRail.position.set(sx * 0.68, 1.62, -1.2);
      root.add(ceilingGrabRail);
    }

    // --- 6. Cabin Chrome Pillars, Angled Windshield, Wiper Blades & Glowing Route Sign ---
    for (const sx of [-0.94, 0.94]) {
      for (const sz of [1.1, 0.08, -1.16, -2.58]) {
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.94, 0.09), chromeMat);
        pillar.position.set(sx, 1.28, sz);
        root.add(pillar);
      }
    }

    // Tinted windshield with dark rubber gasket surround & twin black wiper blades
    const wsFrame = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.7, 0.055), darkTrimMat);
    wsFrame.position.set(0, 1.2, 1.15);
    wsFrame.rotation.x = -0.16;
    root.add(wsFrame);

    const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.62, 0.068), glassMat);
    windshield.position.set(0, 1.2, 1.16);
    windshield.rotation.x = -0.16;
    root.add(windshield);

    const wsDivider = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.66, 0.08), darkTrimMat);
    wsDivider.position.set(0, 1.2, 1.16);
    wsDivider.rotation.x = -0.16;
    root.add(wsDivider);

    for (const wx of [-0.42, 0.42]) {
      const wiperArm = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.028, 0.028), rubberMat);
      wiperArm.position.set(wx, 0.96, 1.23);
      wiperArm.rotation.z = 0.22;
      root.add(wiperArm);
    }

    // High-contrast backlit route signboard framed in bold dark charcoal bezel + visor hood
    const signFrame = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.4, 0.13), darkTrimMat);
    signFrame.position.set(0, 1.56, 1.21);
    root.add(signFrame);

    const signVisor = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.045, 0.2), darkTrimMat);
    signVisor.position.set(0, 1.74, 1.26);
    signVisor.rotation.x = 0.18;
    root.add(signVisor);

    const signMat = new THREE.MeshStandardMaterial({
      color: textures.jeepneySignboard ? '#ffffff' : '#facc15',
      map: textures.jeepneySignboard ?? undefined,
      emissive: new THREE.Color('#ffd873'),
      emissiveMap: textures.jeepneySignboard ?? undefined,
      emissiveIntensity: 1.35,
      roughness: 0.18,
    });
    const signBoard = new THREE.Mesh(new THREE.PlaneGeometry(1.62, 0.31), signMat);
    signBoard.position.set(0, 1.56, 1.28);
    root.add(signBoard);

    // --- 7. Sculpted Low-Profile Beveled Canopy Roof (NO vertical fins!) + Luggage Rails ---
    const canopyRoof = new THREE.Mesh(createJeepneyCanopyRoofGeometry(), roofMat);
    canopyRoof.position.set(0, 1.71, -0.78);
    canopyRoof.castShadow = true;
    canopyRoof.receiveShadow = true;
    root.add(canopyRoof);

    // Subtle Manila Gold painted trim band around roof eave
    const roofTrim = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.05, 4.02), goldAccentMat);
    roofTrim.position.set(0, 1.71, -0.78);
    root.add(roofTrim);

    // Low-profile tubular chrome roof luggage rails
    for (const sx of [-0.88, 0.88]) {
      const railBar = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 3.52, 8), chromeMat);
      railBar.rotation.x = Math.PI * 0.5;
      railBar.position.set(sx, 1.94, -0.82);
      root.add(railBar);
      for (const rz of [0.82, -0.28, -1.38, -2.48]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.14, 6), chromeMat);
        post.position.set(sx, 1.87, rz);
        root.add(post);
      }
    }

    // --- 8. Rear Chrome Step-Bumper, Yellow Chevron Stripe, Grab Handles & Twin Exhausts ---
    const rearStep = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.15, 0.36), chromeMat);
    rearStep.position.set(0, 0.03, -2.78);
    rearStep.castShadow = true;
    root.add(rearStep);

    // Yellow & charcoal rear warning chevron stripe
    const rearStripe = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.16, 0.05), goldAccentMat);
    rearStripe.position.set(0, 0.24, -2.73);
    root.add(rearStripe);
    for (let ch = -4; ch <= 4; ch++) {
      const slash = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.165, 0.06), darkTrimMat);
      slash.position.set(ch * 0.2, 0.24, -2.735);
      slash.rotation.z = 0.45;
      root.add(slash);
    }

    // Rear passenger boarding chrome grab handles
    for (const sx of [-0.62, 0.62]) {
      const grab = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.88, 8), chromeMat);
      grab.position.set(sx, 1.24, -2.74);
      root.add(grab);
    }

    // Twin chrome exhaust pipes with dark recessed bores
    for (const sx of [-0.58, 0.58]) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.42, 10), chromeMat);
      pipe.rotation.x = Math.PI * 0.5;
      pipe.position.set(sx, -0.04, -2.84);
      root.add(pipe);
      const bore = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.04, 8), rubberMat);
      bore.rotation.x = Math.PI * 0.5;
      bore.position.set(sx, -0.04, -3.04);
      root.add(bore);
    }

    // Quad classic Jeepney headlights in chrome bezels + soft additive glow cones/halos
    for (const sx of [-0.82, -0.56, 0.56, 0.82]) {
      const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.145, 0.14, 14), chromeMat);
      bezel.rotation.x = Math.PI * 0.5;
      bezel.position.set(sx, 0.52, 2.64);
      root.add(bezel);
      const hl = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.105, 0.15, 14), headLightsMat);
      hl.rotation.x = Math.PI * 0.5;
      hl.position.set(sx, 0.52, 2.66);
      root.add(hl);
    }
    attachHeadlightGlow(root, -0.69, 0.52, 2.74, 8.8, 1.35, 0.42, glowMaterials, '#FFF0C2', 0.14);
    attachHeadlightGlow(root, 0.69, 0.52, 2.74, 8.8, 1.35, 0.42, glowMaterials, '#FFF0C2', 0.14);

    // Rear circular ruby brake lights + amber turn signals in chrome housings
    for (const sx of [-0.76, 0.76]) {
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.18, 0.08), chromeMat);
      housing.position.set(sx, 0.48, -2.73);
      root.add(housing);
      const tl = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.09, 10), brakeLightsMat);
      tl.rotation.x = Math.PI * 0.5;
      tl.position.set(sx - Math.sign(sx) * 0.07, 0.48, -2.75);
      root.add(tl);
      const amber = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.09, 10), amberLensMat);
      amber.rotation.x = Math.PI * 0.5;
      amber.position.set(sx + Math.sign(sx) * 0.09, 0.48, -2.75);
      root.add(amber);
    }

    for (let i = 0; i < spec.wheels.length; i++) {
      const wSpec = spec.wheels[i];
      const w = makeJeepneyWheelMesh(spec.wheelRadius, spec.wheelWidth, solidHex);
      w.position.set(
        wSpec.x,
        wSpec.y - spec.suspensionRestLength * 0.45 + spec.wheelRadius * 0.48,
        wSpec.z,
      );
      root.add(w);
      wheels.push(w);
    }
  } else if (type === 'tricycle') {
    const colorHex =
      TRICYCLE_CONCEPT_PALETTE[colorIndex % TRICYCLE_CONCEPT_PALETTE.length] ??
      TRICYCLE_PALETTES[colorIndex % TRICYCLE_PALETTES.length];
    const sidecarSolidMat = new THREE.MeshStandardMaterial({
      color: colorHex,
      roughness: 0.3,
      metalness: 0.3,
    });
    const sidecarMat = new THREE.MeshStandardMaterial({
      color: textures.tricycleSidecar ? '#ffffff' : colorHex,
      map: textures.tricycleSidecar ?? undefined,
      roughness: 0.32,
      metalness: 0.25,
    });
    const creamTrimMat = new THREE.MeshStandardMaterial({
      color: '#EAE0CC',
      roughness: 0.52,
      metalness: 0.08,
    });
    const coralTrimMat = new THREE.MeshStandardMaterial({
      color: '#E98B74',
      roughness: 0.38,
      metalness: 0.2,
    });
    const tealTrimMat = new THREE.MeshStandardMaterial({
      color: '#4E9A98',
      roughness: 0.36,
      metalness: 0.22,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: '#D8A855',
      metalness: 0.85,
      roughness: 0.2,
    });
    const motoFrameMat = new THREE.MeshStandardMaterial({
      color: '#262B35',
      metalness: 0.65,
      roughness: 0.32,
    });
    const engineFinMat = new THREE.MeshStandardMaterial({
      color: '#adb6c4',
      metalness: 0.86,
      roughness: 0.26,
    });

    // --- 1. Detailed Motorcycle Assembly on -X (-0.56) ---
    // Tubular steel frame spine & lower cradle
    const spine = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 1.48, 8), motoFrameMat);
    spine.rotation.x = Math.PI * 0.5;
    spine.position.set(-0.56, 0.34, -0.02);
    root.add(spine);

    const cradle = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 1.15), motoFrameMat);
    cradle.position.set(-0.56, 0.06, -0.05);
    cradle.castShadow = true;
    root.add(cradle);

    // Air-cooled engine block with stacked brushed-aluminum cooling fins
    const crankCase = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.26, 0.38), motoFrameMat);
    crankCase.position.set(-0.56, 0.12, 0.08);
    root.add(crankCase);
    const cylinderCore = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.24, 10), engineFinMat);
    cylinderCore.position.set(-0.56, 0.31, 0.14);
    cylinderCore.rotation.x = 0.22;
    root.add(cylinderCore);
    for (let f = 0; f < 5; f++) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.018, 0.26), engineFinMat);
      fin.position.set(-0.56, 0.23 + f * 0.042, 0.14 + f * 0.01);
      fin.rotation.x = 0.22;
      root.add(fin);
    }

    // Sweeping chrome motorcycle exhaust muffler on outer (-X) flank
    const headerPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.42, 8), chromeMat);
    headerPipe.position.set(-0.72, 0.12, 0.26);
    headerPipe.rotation.x = 0.88;
    root.add(headerPipe);
    const muffler = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.042, 0.92, 10), chromeMat);
    muffler.rotation.x = Math.PI * 0.5;
    muffler.position.set(-0.75, 0.02, -0.34);
    root.add(muffler);

    // Telescopic chrome front forks aligned directly to front wheel axle (-0.56, -0.14, 0.92)
    for (const fx of [-0.67, -0.45]) {
      const fork = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.025, 0.96, 8), chromeMat);
      fork.position.set(fx, 0.33, 0.75);
      fork.rotation.x = -0.35;
      root.add(fork);
    }
    const tripleClamp = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, 0.12), darkTrimMat);
    tripleClamp.position.set(-0.56, 0.72, 0.61);
    root.add(tripleClamp);

    // Curved painted front mudguard hugging front wheel
    const frontMudguard = new THREE.Mesh(
      new THREE.CylinderGeometry(0.39, 0.39, 0.2, 14, 1, true, -0.55, 1.35),
      sidecarSolidMat,
    );
    frontMudguard.rotation.z = Math.PI * 0.5;
    frontMudguard.position.set(-0.56, -0.11, 0.92);
    root.add(frontMudguard);

    // Rear swingarm, mudguard & twin chrome rear shock absorbers
    const rearMudguard = new THREE.Mesh(
      new THREE.CylinderGeometry(0.39, 0.39, 0.22, 12, 1, true, -0.95, 1.5),
      sidecarSolidMat,
    );
    rearMudguard.rotation.z = Math.PI * 0.5;
    rearMudguard.position.set(-0.56, -0.1, -0.86);
    root.add(rearMudguard);
    for (const sx of [-0.68, -0.44]) {
      const rearShock = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.44, 8), chromeMat);
      rearShock.position.set(sx, 0.18, -0.74);
      rearShock.rotation.x = 0.28;
      root.add(rearShock);
    }

    // Sculpted teardrop fuel tank with chrome cap & gold knee badge
    const fuelTank = new THREE.Mesh(createMotorcycleTeardropTankGeometry(), sidecarSolidMat);
    fuelTank.position.set(-0.56, 0.57, 0.24);
    fuelTank.castShadow = true;
    root.add(fuelTank);
    const gasCap = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.03, 10), chromeMat);
    gasCap.position.set(-0.56, 0.74, 0.28);
    root.add(gasCap);
    const tankBadge = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.05, 0.22), goldMat);
    tankBadge.position.set(-0.56, 0.58, 0.24);
    root.add(tankBadge);

    // Contoured motorcycle saddle seat + rear passenger grab bar
    const motoSeat = new THREE.Mesh(new THREE.CapsuleGeometry(0.145, 0.52, 8, 12), rubberMat);
    motoSeat.rotation.x = Math.PI * 0.5;
    motoSeat.scale.set(1.12, 1, 0.64);
    motoSeat.position.set(-0.56, 0.54, -0.42);
    root.add(motoSeat);

    // Handlebars with rubber grips, speedometer pod & twin round chrome mirrors
    const handleBar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.78, 8), chromeMat);
    handleBar.rotation.z = Math.PI * 0.5;
    handleBar.position.set(-0.56, 0.86, 0.58);
    root.add(handleBar);
    for (const gx of [-0.88, -0.24]) {
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.16, 8), rubberMat);
      grip.rotation.z = Math.PI * 0.5;
      grip.position.set(gx, 0.86, 0.58);
      root.add(grip);

      const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.22, 6), chromeMat);
      stalk.position.set(gx * 0.98, 0.98, 0.6);
      stalk.rotation.z = gx < -0.56 ? 0.32 : -0.32;
      root.add(stalk);

      const mirror = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.024, 12), chromeMat);
      mirror.rotation.x = Math.PI * 0.5;
      mirror.position.set(gx < -0.56 ? -0.94 : -0.18, 1.07, 0.6);
      root.add(mirror);
    }
    const speedo = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.062, 0.06, 12), chromeMat);
    speedo.rotation.x = 0.65;
    speedo.position.set(-0.56, 0.84, 0.7);
    root.add(speedo);
    const speedoFace = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.064, 12), gaugeGlowMat);
    speedoFace.rotation.x = 0.65;
    speedoFace.position.set(-0.56, 0.84, 0.7);
    root.add(speedoFace);

    // Iconic round chrome motorcycle headlight + halo & dusk/night beam cone
    const hlShell = new THREE.Mesh(new THREE.SphereGeometry(0.135, 14, 10), chromeMat);
    hlShell.scale.set(1, 1, 1.2);
    hlShell.position.set(-0.56, 0.66, 0.86);
    root.add(hlShell);
    const hlBezel = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.14, 0.08, 14), chromeMat);
    hlBezel.rotation.x = Math.PI * 0.5;
    hlBezel.position.set(-0.56, 0.66, 0.95);
    root.add(hlBezel);
    const hlLens = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.06, 14), headLightsMat);
    hlLens.rotation.x = Math.PI * 0.5;
    hlLens.position.set(-0.56, 0.66, 0.98);
    root.add(hlLens);
    attachHeadlightGlow(root, -0.56, 0.66, 1.01, 7.2, 1.15, 0.38, glowMaterials, '#FFF2C6', 0.14);

    // Motorcycle rear taillight
    const motoTl = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 0.07), brakeLightsMat);
    motoTl.position.set(-0.56, 0.36, -1.04);
    root.add(motoTl);

    // Tubular steel struts joining motorcycle to TODA sidecar
    for (const sz of [0.46, -0.18, -0.78]) {
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.64, 8), motoFrameMat);
      strut.rotation.z = Math.PI * 0.5;
      strut.position.set(-0.24, 0.1, sz);
      root.add(strut);
    }

    // --- 2. Sculpted Rounded Philippine TODA Sidecar Cabin (+X = 0.34) ---
    // Lower sidecar tub floor & sculpted side/rear walls with recessed passenger interior
    const scFloor = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.12, 1.62), darkTrimMat);
    scFloor.position.set(0.34, -0.04, -0.14);
    root.add(scFloor);

    // Outer (+X) and inner (-X) painted TODA flank panels + rear wall
    const outerPanel = new THREE.Mesh(
      new THREE.BoxGeometry(0.09, 0.64, 1.6),
      [sidecarMat, interiorMat, sidecarSolidMat, darkTrimMat, sidecarSolidMat, sidecarSolidMat],
    );
    outerPanel.position.set(0.82, 0.32, -0.14);
    outerPanel.castShadow = true;
    root.add(outerPanel);

    const innerPanel = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.36, 1.54),
      [interiorMat, sidecarMat, sidecarSolidMat, darkTrimMat, sidecarSolidMat, sidecarSolidMat],
    );
    innerPanel.position.set(-0.14, 0.18, -0.14);
    root.add(innerPanel);

    const rearWall = new THREE.Mesh(
      new THREE.BoxGeometry(1.02, 0.72, 0.1),
      [sidecarSolidMat, sidecarSolidMat, sidecarSolidMat, darkTrimMat, interiorMat, sidecarMat],
    );
    rearWall.position.set(0.34, 0.34, -0.92);
    rearWall.castShadow = true;
    root.add(rearWall);

    // Sculpted rounded front nose dome & chrome front bumper guard
    const noseLower = new THREE.Mesh(
      new THREE.CylinderGeometry(0.51, 0.51, 0.64, 16, 1, false, -Math.PI * 0.5, Math.PI),
      sidecarSolidMat,
    );
    noseLower.position.set(0.34, 0.3, 0.62);
    noseLower.castShadow = true;
    root.add(noseLower);

    const noseCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.51, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5),
      creamTrimMat,
    );
    noseCap.scale.set(1, 0.28, 1);
    noseCap.position.set(0.34, 0.61, 0.62);
    root.add(noseCap);

    const scBumper = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.032, 8, 18, Math.PI), chromeMat);
    scBumper.rotation.x = Math.PI * 0.5;
    scBumper.position.set(0.34, 0.06, 0.64);
    root.add(scBumper);

    // Interior cushioned bench seat & backrest inside the sidecar cabin
    const benchCushion = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.16, 0.54), leatherMat);
    benchCushion.position.set(0.34, 0.24, -0.5);
    root.add(benchCushion);
    const benchBackrest = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.48, 0.14), leatherMat);
    benchBackrest.position.set(0.34, 0.52, -0.78);
    benchBackrest.rotation.x = -0.14;
    root.add(benchBackrest);

    // Curved chrome sidecar wheel fender over right-side wheel (x = 0.82, z = -0.86)
    const scFender = new THREE.Mesh(
      new THREE.CylinderGeometry(0.4, 0.4, 0.24, 14, 1, true, -0.65, 1.65),
      chromeMat,
    );
    scFender.rotation.z = Math.PI * 0.5;
    scFender.position.set(0.82, -0.1, -0.86);
    root.add(scFender);

    // Sidecar windshield: crisp chrome outer bezel + dark rubber gasket + deep tinted glass
    const wsOuterFrame = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.56, 0.055), chromeMat);
    wsOuterFrame.position.set(0.34, 0.9, 0.715);
    wsOuterFrame.rotation.x = -0.16;
    root.add(wsOuterFrame);
    const wsGasket = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.49, 0.066), darkTrimMat);
    wsGasket.position.set(0.34, 0.9, 0.72);
    wsGasket.rotation.x = -0.16;
    root.add(wsGasket);
    const sideWindshield = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.42, 0.078), glassMat);
    sideWindshield.position.set(0.34, 0.9, 0.724);
    sideWindshield.rotation.x = -0.16;
    root.add(sideWindshield);

    const grabRail = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.32, 8), chromeMat);
    grabRail.rotation.x = Math.PI * 0.5;
    grabRail.position.set(0.84, 0.68, -0.14);
    root.add(grabRail);

    // --- 3. Arched Canopy Roof with Coral / Manila Gold / Coastal Teal Valance Trim ---
    const archedRoof = new THREE.Mesh(createTricycleArchedRoofGeometry(), creamTrimMat);
    archedRoof.position.set(-0.02, 1.18, -0.06);
    archedRoof.castShadow = true;
    root.add(archedRoof);

    // Tri-color Filipino canopy valance bands wrapping all 4 eaves (eliminates stark white slab!)
    const valanceTop = new THREE.Mesh(new THREE.BoxGeometry(1.97, 0.048, 2.15), tealTrimMat);
    valanceTop.position.set(-0.02, 1.245, -0.06);
    root.add(valanceTop);
    const valanceMid = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.042, 2.16), goldMat);
    valanceMid.position.set(-0.02, 1.2, -0.06);
    root.add(valanceMid);
    const valanceLow = new THREE.Mesh(new THREE.BoxGeometry(1.99, 0.046, 2.17), coralTrimMat);
    valanceLow.position.set(-0.02, 1.158, -0.06);
    root.add(valanceLow);

    // Subtle transverse canopy roof ribs for hand-crafted silhouette detail
    for (const rz of [-0.72, -0.06, 0.6]) {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.022, 0.045), darkTrimMat);
      rib.position.set(-0.02, 1.38, rz);
      root.add(rib);
    }

    // Dark-framed front TODA canopy header badge
    const todaSignBacking = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.16, 0.07), darkTrimMat);
    todaSignBacking.position.set(0.34, 1.29, 1.01);
    root.add(todaSignBacking);
    const miniTodaSign = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.1, 0.08), goldMat);
    miniTodaSign.position.set(0.34, 1.29, 1.018);
    root.add(miniTodaSign);

    for (const sx of [-0.88, 0.84]) {
      for (const sz of [0.84, -0.92]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.88, 8), chromeMat);
        post.position.set(sx, 0.78, sz);
        root.add(post);
      }
    }

    // Sidecar rear brake light & chrome trim
    const scTlBezel = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.16, 0.07), chromeMat);
    scTlBezel.position.set(0.34, 0.36, -0.98);
    root.add(scTlBezel);
    const sideTl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.11, 0.09), brakeLightsMat);
    sideTl.position.set(0.34, 0.36, -0.99);
    root.add(sideTl);

    for (let i = 0; i < spec.wheels.length; i++) {
      const wSpec = spec.wheels[i];
      const w = makeSpokedMotoWheelMesh(spec.wheelRadius, spec.wheelWidth);
      const visualX = i === 0 || i === 2 ? -0.56 : wSpec.x;
      w.position.set(
        visualX,
        wSpec.y - spec.suspensionRestLength * 0.45 + spec.wheelRadius * 0.48,
        wSpec.z,
      );
      if (i === 1) w.visible = false;
      root.add(w);
      wheels.push(w);
    }
  } else {
    // --- Coastal GT Sports Car: Sculpted Fastback Coupe with Recessed Cabin & Deep-Dish Alloys ---
    const colorHex =
      COUPE_CONCEPT_PALETTE[colorIndex % COUPE_CONCEPT_PALETTE.length] ?? SPORTS_CAR_PALETTES[0];
    const caliperHex = COUPE_CALIPER_PALETTE[colorIndex % COUPE_CALIPER_PALETTE.length];

    const paintMat = new THREE.MeshStandardMaterial({
      color: colorHex,
      metalness: 0.78,
      roughness: 0.14,
    });
    const carbonMat = new THREE.MeshStandardMaterial({
      color: '#20242c',
      metalness: 0.42,
      roughness: 0.34,
    });
    const caliperMat = new THREE.MeshStandardMaterial({
      color: caliperHex,
      metalness: 0.55,
      roughness: 0.24,
    });
    const coupeGlassMat = new THREE.MeshStandardMaterial({
      color: '#0c1824',
      metalness: 0.92,
      roughness: 0.05,
      transparent: true,
      opacity: 0.66,
    });
    const smokedFasciaMat = new THREE.MeshStandardMaterial({
      color: '#101319',
      metalness: 0.72,
      roughness: 0.18,
    });
    const crimsonAccentMat = new THREE.MeshStandardMaterial({
      color: '#ef4444',
      emissive: new THREE.Color('#ff2438'),
      emissiveIntensity: 1.9,
      roughness: 0.15,
    });

    // 1. Sculpted Lower Fastback Body Shell
    const lowerChassis = new THREE.Mesh(createCoupeLowerChassisGeometry(), paintMat);
    lowerChassis.castShadow = true;
    lowerChassis.receiveShadow = true;
    root.add(lowerChassis);

    // Muscular sculpted front & rear fender haunches + recessed side doors + carbon side vents
    for (const sx of [-1, 1]) {
      // Front & rear sculpted fender flare arches over wheel openings
      for (const wz of [1.42, -1.42]) {
        const archFlare = new THREE.Mesh(
          new THREE.TorusGeometry(0.45, 0.085, 10, 18, Math.PI),
          paintMat,
        );
        archFlare.rotation.y = Math.PI * 0.5;
        archFlare.position.set(sx * 0.94, -0.05, wz);
        archFlare.castShadow = true;
        root.add(archFlare);

        // Dark recessed wheel-well liner
        const liner = new THREE.Mesh(
          new THREE.CylinderGeometry(0.43, 0.43, 0.3, 14, 1, true, 0, Math.PI),
          rubberMat,
        );
        liner.rotation.z = Math.PI * 0.5;
        liner.position.set(sx * 0.85, -0.06, wz);
        root.add(liner);

        // Prominent stationary colored GT brake caliper clearly visible behind the 10-spoke alloy wheel!
        const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.25, 0.16), caliperMat);
        caliper.position.set(sx * 0.94, -0.08, wz + (wz > 0 ? -0.15 : 0.15));
        root.add(caliper);
      }

      // Sculpted door shoulder sills & carbon side skirts
      const doorUpper = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.36, 1.82), paintMat);
      doorUpper.position.set(sx * 0.86, 0.32, -0.06);
      doorUpper.castShadow = true;
      root.add(doorUpper);

      const sideSkirt = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.1, 2.02), carbonMat);
      sideSkirt.position.set(sx * 0.92, -0.08, 0.0);
      root.add(sideSkirt);

      // Recessed sculpted carbon side intake scoop behind front wheel & ahead of rear wheel
      const sideVent = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.24, 0.48), carbonMat);
      sideVent.position.set(sx * 0.94, 0.24, -0.62);
      sideVent.rotation.y = sx * 0.08;
      root.add(sideVent);
      const ventBlade = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.04, 0.42), paintMat);
      ventBlade.position.set(sx * 0.95, 0.24, -0.62);
      root.add(ventBlade);

      // Sleek aerodynamic teardrop side mirror
      const mirrorStalk = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.04, 0.06), carbonMat);
      mirrorStalk.position.set(sx * 0.96, 0.56, 0.56);
      root.add(mirrorStalk);
      const mirrorCap = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.1, 6, 8), paintMat);
      mirrorCap.rotation.z = Math.PI * 0.5;
      mirrorCap.position.set(sx * 1.06, 0.58, 0.54);
      root.add(mirrorCap);
    }

    // 2. Recessed Interior Cabin (visible through tinted panoramic windshield & side windows!)
    const consoleTunnel = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.24, 1.38), interiorMat);
    consoleTunnel.position.set(0, 0.26, -0.08);
    root.add(consoleTunnel);

    const dashCowl = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.22, 0.44), interiorMat);
    dashCowl.position.set(0, 0.44, 0.56);
    root.add(dashCowl);

    // Illuminated digital GT instrument cluster & center infotainment strip
    const digitalCluster = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.09, 0.04), gaugeGlowMat);
    digitalCluster.position.set(0.38, 0.52, 0.36);
    root.add(digitalCluster);
    const infotainment = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.11, 0.04), gaugeGlowMat);
    infotainment.position.set(0, 0.48, 0.35);
    root.add(infotainment);

    // Sport steering wheel on driver left (+X)
    const gtWheel = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.022, 8, 16), rubberMat);
    gtWheel.position.set(0.38, 0.5, 0.28);
    gtWheel.rotation.x = 0.42;
    root.add(gtWheel);

    // Twin bolstered GT sport bucket seats with caliper-matched accent stripes
    for (const sx of [0.38, -0.38]) {
      const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.14, 0.5), interiorMat);
      cushion.position.set(sx, 0.24, -0.14);
      root.add(cushion);
      const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.52, 0.12), interiorMat);
      seatBack.position.set(sx, 0.52, -0.38);
      seatBack.rotation.x = -0.22;
      root.add(seatBack);
      const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.1), caliperMat);
      headrest.position.set(sx, 0.78, -0.45);
      root.add(headrest);
    }

    // 3. Sleek Lowered Fastback Roof Canopy, Slim A/B/C Pillars & Smoked Tinted Glass
    const roofCap = new THREE.Mesh(createCoupeRoofCapGeometry(), carbonMat);
    roofCap.position.set(0, 0.8, 0);
    roofCap.castShadow = true;
    root.add(roofCap);

    for (const sx of [-1, 1]) {
      // Sleek low-raked A-pillars
      const aPillar = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.055, 0.9), paintMat);
      aPillar.position.set(sx * 0.71, 0.64, 0.54);
      aPillar.rotation.x = 0.41;
      aPillar.rotation.y = -sx * 0.18;
      root.add(aPillar);

      // Slim dark B-pillars
      const bPillar = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.36, 0.065), carbonMat);
      bPillar.position.set(sx * 0.71, 0.63, -0.44);
      bPillar.rotation.z = sx * 0.25;
      root.add(bPillar);

      // Long sweeping fastback C-pillars blending smoothly into the rear deck
      const cPillar = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.075, 1.16), paintMat);
      cPillar.position.set(sx * 0.72, 0.63, -1.4);
      cPillar.rotation.x = -0.3;
      cPillar.rotation.y = sx * 0.15;
      cPillar.castShadow = true;
      root.add(cPillar);

      // Smoked side window glass
      const sideWindow = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.32, 1.24), coupeGlassMat);
      sideWindow.position.set(sx * 0.71, 0.63, -0.26);
      sideWindow.rotation.z = sx * 0.26;
      root.add(sideWindow);
    }

    // Raked smoked windshield & long sloped fastback rear glass
    const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.34, 0.04, 0.96), coupeGlassMat);
    windshield.position.set(0, 0.64, 0.54);
    windshield.rotation.x = 0.41;
    root.add(windshield);

    const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.04, 1.18), coupeGlassMat);
    rearGlass.position.set(0, 0.63, -1.42);
    rearGlass.rotation.x = -0.3;
    root.add(rearGlass);

    // 4. Front Carbon Splitter, Intake Grille, Rear Diffuser & Quad Chrome Exhausts
    const splitter = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.07, 0.44), carbonMat);
    splitter.position.set(0, -0.1, 2.08);
    root.add(splitter);
    for (const sx of [-1.02, 1.02]) {
      const endplate = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.38), carbonMat);
      endplate.position.set(sx, -0.04, 2.06);
      root.add(endplate);
    }
    const frontIntake = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.18, 0.08), rubberMat);
    frontIntake.position.set(0, 0.02, 2.24);
    root.add(frontIntake);

    // Sculpted rear diffuser with vertical aero strakes
    const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.18, 0.38), carbonMat);
    diffuser.position.set(0, -0.05, -2.12);
    root.add(diffuser);
    for (const fx of [-0.32, -0.11, 0.11, 0.32]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.18, 0.32), carbonMat);
      fin.position.set(fx, -0.06, -2.18);
      root.add(fin);
    }

    // Quad chrome exhaust tips (two twin-tip pairs)
    for (const sx of [-0.66, -0.5, 0.5, 0.66]) {
      const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.28, 12), chromeMat);
      exhaust.rotation.x = Math.PI * 0.5;
      exhaust.position.set(sx, -0.05, -2.26);
      root.add(exhaust);
      const bore = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.03, 10), rubberMat);
      bore.rotation.x = Math.PI * 0.5;
      bore.position.set(sx, -0.05, -2.39);
      root.add(bore);
    }

    // 5. Sculpted Rear Carbon GT Wing with Swan-Neck Struts & Side Endplates
    const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.06, 0.32), carbonMat);
    wingBlade.position.set(0, 0.64, -2.04);
    wingBlade.rotation.x = 0.08;
    wingBlade.castShadow = true;
    root.add(wingBlade);
    for (const sx of [-0.97, 0.97]) {
      const wingEnd = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.19, 0.38), paintMat);
      wingEnd.position.set(sx, 0.64, -2.04);
      root.add(wingEnd);
    }
    for (const sx of [-0.52, 0.52]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.26, 0.15), carbonMat);
      strut.position.set(sx, 0.51, -2.0);
      strut.rotation.x = -0.14;
      root.add(strut);
    }

    // 6. Sharp LED DRL Headlights with Subtle Glow Cones + Rich Full-Width Crimson Taillight Bar
    for (const sx of [-1, 1]) {
      const hlPod = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.14, 0.24), carbonMat);
      hlPod.position.set(sx * 0.68, 0.23, 2.13);
      hlPod.rotation.y = sx * -0.22;
      root.add(hlPod);

      // Sharp LED DRL blade
      const drl = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.048, 0.16), headLightsMat);
      drl.position.set(sx * 0.68, 0.26, 2.19);
      drl.rotation.y = sx * -0.22;
      root.add(drl);

      // Inner LED projector optic
      const proj = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.065, 0.14), headLightsMat);
      proj.position.set(sx * 0.62, 0.21, 2.2);
      proj.rotation.y = sx * -0.22;
      root.add(proj);

      attachHeadlightGlow(
        root,
        sx * 0.68,
        0.24,
        2.28,
        9.4,
        1.45,
        0.38,
        glowMaterials,
        '#F2FAFF',
        0.11,
      );
    }

    // Gloss-black smoked rear light-bar fascia panel + glowing full-width crimson LED taillight bar
    const tailHousing = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.22, 0.11), smokedFasciaMat);
    tailHousing.position.set(0, 0.31, -2.2);
    root.add(tailHousing);

    // Primary full-width brake light blade (dynamically flares bright when braking)
    const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.84, 0.075, 0.12), brakeLightsMat);
    tailBar.position.set(0, 0.32, -2.23);
    root.add(tailBar);

    // Always-rich crimson DRL signature outer light blades framing the dark fascia
    for (const sx of [-0.7, 0.7]) {
      const tailSig = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.055, 0.125), crimsonAccentMat);
      tailSig.position.set(sx, 0.27, -2.235);
      root.add(tailSig);
      const tailWing = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.12, 0.12), brakeLightsMat);
      tailWing.position.set(sx * 1.04, 0.33, -2.23);
      root.add(tailWing);
    }

    // Center metallic GT badge on smoked rear fascia
    const rearBadge = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.05, 0.13), chromeMat);
    rearBadge.position.set(0, 0.25, -2.22);
    root.add(rearBadge);

    for (let i = 0; i < spec.wheels.length; i++) {
      const wSpec = spec.wheels[i];
      const w = makeSportsAlloyWheelMesh(spec.wheelRadius, spec.wheelWidth, caliperHex);
      w.position.set(
        wSpec.x,
        wSpec.y - spec.suspensionRestLength * 0.45 + spec.wheelRadius * 0.48,
        wSpec.z,
      );
      root.add(w);
      wheels.push(w);
    }
  }

  bindHeadlightGlowController(headLightsMat, glowMaterials);

  return {
    root,
    wheels,
    brakeLightsMat,
    headLightsMat,
    dispose: () => {
      const geos = new Set<THREE.BufferGeometry>();
      const mats = new Set<THREE.Material>();
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          geos.add(obj.geometry);
          const m = obj.material;
          if (Array.isArray(m)) {
            for (const item of m) mats.add(item);
          } else {
            mats.add(m);
          }
        }
      });
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
    },
  };
}
