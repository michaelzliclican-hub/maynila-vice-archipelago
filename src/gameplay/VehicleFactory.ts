import * as THREE from 'three';
import type { VehicleType } from '@/engine/types';
import type { ProceduralTexturePack } from '@/rendering/proceduralTextures';
import { createCrackedGlassTexture, type DamageStage } from '@/gameplay/VehicleDamage';
import {
  getFinishOption,
  getPaintOption,
  getUnderglowOption,
  type VehicleCustomLook,
} from '@/gameplay/GarageSystem';
import { SPORTS_CAR_PALETTES, TRICYCLE_PALETTES, VEHICLE_SPECS } from './VehicleSpecs';

export interface VehicleRigOptions {
  /** Attach real THREE.SpotLight forward beams (used by drivable vehicles, skipped on background AI traffic). */
  enableSpotLights?: boolean;
}

export interface VehicleRig {
  root: THREE.Group;
  wheels: THREE.Object3D[];
  brakeLightsMat: THREE.MeshStandardMaterial;
  headLightsMat: THREE.MeshStandardMaterial;
  headlightSpot?: THREE.SpotLight;
  headlightSpots?: THREE.SpotLight[];
  setHeadlightBeam?: (intensity: number, active: boolean, singleBeamOnly?: boolean) => void;
  setSirenState?: (active: boolean, phase: number) => void;
  setDamageStage?: (stage: DamageStage) => void;
  applyCustomLook?: (look: VehicleCustomLook) => void;
  setUnderglowNightFactor?: (nightFactor: number) => void;
  dispose: () => void;
}

/**
 * Authentic GTA 5 Metro Manila automotive metallic clearcoat palettes
 * (zero pastel concept swatches — deep photographic automotive pigments)
 */
const JEEPNEY_METALLIC_PALETTE = ['#8d1d1c', '#184e54', '#1d3048'];
const TRICYCLE_METALLIC_PALETTE = ['#1b575d', '#8c2820', '#96661c', '#2c323b'];
const COUPE_METALLIC_PALETTE = [
  '#9e141c', // 0: Rosso Corsa Crimson Metallic (Hero Coastal GT)
  '#707a87', // 1: Midnight Metallic Silver
  '#13505b', // 2: Manila Pearl Teal
  '#1b2027', // 3: Obsidian Charcoal Metallic
];
const COUPE_CALIPER_PALETTE = ['#d49c1a', '#c91d24', '#c9922c', '#c81e28'];

// ---------------------------------------------------------------------------
// Cached Procedural Automotive Micro-Textures (Node/Vitest-safe)
// ---------------------------------------------------------------------------

interface SharedVehicleTextures {
  tireBump: THREE.CanvasTexture | null;
  tireRoughness: THREE.CanvasTexture | null;
  carbonAlbedo: THREE.CanvasTexture | null;
  carbonBump: THREE.CanvasTexture | null;
  rotorAlbedo: THREE.CanvasTexture | null;
  rotorBump: THREE.CanvasTexture | null;
  lensFlare: THREE.CanvasTexture | null;
  gritAlbedo: THREE.CanvasTexture | null;
  plateTex: THREE.CanvasTexture | null;
  contactShadow: THREE.CanvasTexture | null;
  mistPuff: THREE.CanvasTexture | null;
  underglow: THREE.CanvasTexture | null;
}

let cachedTextures: SharedVehicleTextures | null = null;
let cachedCrackedGlassTex: THREE.CanvasTexture | null | undefined;

function getSharedCrackedGlassTexture(): THREE.CanvasTexture | null {
  if (cachedCrackedGlassTex === undefined) {
    cachedCrackedGlassTex = createCrackedGlassTexture();
  }
  return cachedCrackedGlassTex;
}

function createCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  return [c, ctx];
}

function getSharedVehicleTextures(): SharedVehicleTextures {
  if (cachedTextures) return cachedTextures;

  // 1. Deep-tread vulcanized rubber tire bump & roughness maps
  let tireBump: THREE.CanvasTexture | null = null;
  let tireRoughness: THREE.CanvasTexture | null = null;
  const tirePair = createCanvas(256, 256);
  if (tirePair) {
    const [c, ctx] = tirePair;
    ctx.fillStyle = '#909090';
    ctx.fillRect(0, 0, 256, 256);

    // 4 deep circumferential water-evacuation channels
    ctx.fillStyle = '#181818';
    for (const gx of [46, 98, 158, 210]) {
      ctx.fillRect(gx - 6, 0, 12, 256);
    }

    // Angled directional V-tread shoulder & center sipes
    ctx.strokeStyle = '#202020';
    ctx.lineWidth = 7;
    for (let y = -32; y < 288; y += 22) {
      // Left shoulder chevron
      ctx.beginPath();
      ctx.moveTo(0, y + 10);
      ctx.lineTo(44, y);
      ctx.stroke();
      // Right shoulder chevron
      ctx.beginPath();
      ctx.moveTo(256, y + 10);
      ctx.lineTo(212, y);
      ctx.stroke();
      // Inner angled tread blocks
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(52, y + 8);
      ctx.lineTo(92, y - 4);
      ctx.moveTo(104, y + 4);
      ctx.lineTo(152, y - 4);
      ctx.moveTo(204, y + 8);
      ctx.lineTo(164, y - 4);
      ctx.stroke();
      ctx.lineWidth = 7;
    }

    // Fine rubber vulcanized micro-grain
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    for (let i = 0; i < 900; i++) {
      const px = (i * 73) % 256;
      const py = (i * 137) % 256;
      ctx.fillRect(px, py, 2, 2);
    }

    tireBump = new THREE.CanvasTexture(c);
    tireBump.wrapS = THREE.RepeatWrapping;
    tireBump.wrapT = THREE.RepeatWrapping;
    tireBump.repeat.set(1, 5);
    tireBump.needsUpdate = true;

    const roughPair = createCanvas(128, 128);
    if (roughPair) {
      const [rc, rctx] = roughPair;
      rctx.fillStyle = '#d4d4d4';
      rctx.fillRect(0, 0, 128, 128);
      // Slightly shinier worn rubber contact crown, rougher deep grooves
      rctx.fillStyle = '#bcbcbc';
      rctx.fillRect(22, 0, 84, 128);
      rctx.fillStyle = '#f0f0f0';
      for (const gx of [23, 49, 79, 105]) {
        rctx.fillRect(gx - 3, 0, 6, 128);
      }
      tireRoughness = new THREE.CanvasTexture(rc);
      tireRoughness.wrapS = THREE.RepeatWrapping;
      tireRoughness.wrapT = THREE.RepeatWrapping;
      tireRoughness.needsUpdate = true;
    }
  }

  // 2. 2x2 Twill Carbon Fiber weave albedo & bump maps
  let carbonAlbedo: THREE.CanvasTexture | null = null;
  let carbonBump: THREE.CanvasTexture | null = null;
  const carbPair = createCanvas(128, 128);
  if (carbPair) {
    const [c, ctx] = carbPair;
    ctx.fillStyle = '#15181e';
    ctx.fillRect(0, 0, 128, 128);
    const cell = 8;
    for (let y = 0; y < 128; y += cell) {
      for (let x = 0; x < 128; x += cell) {
        const phase = ((x / cell) + (y / cell)) % 4;
        ctx.fillStyle = phase < 2 ? '#232830' : '#12151a';
        ctx.fillRect(x, y, cell - 1, cell - 1);
        if (phase === 0) {
          ctx.fillStyle = 'rgba(255,255,255,0.06)';
          ctx.fillRect(x + 1, y + 1, cell - 3, 2);
        }
      }
    }
    carbonAlbedo = new THREE.CanvasTexture(c);
    carbonAlbedo.wrapS = THREE.RepeatWrapping;
    carbonAlbedo.wrapT = THREE.RepeatWrapping;
    carbonAlbedo.repeat.set(6, 6);
    carbonAlbedo.colorSpace = THREE.SRGBColorSpace;
    carbonAlbedo.needsUpdate = true;

    carbonBump = new THREE.CanvasTexture(c);
    carbonBump.wrapS = THREE.RepeatWrapping;
    carbonBump.wrapT = THREE.RepeatWrapping;
    carbonBump.repeat.set(6, 6);
    carbonBump.needsUpdate = true;
  }

  // 3. Cross-drilled & slotted metallic brake rotor texture
  let rotorAlbedo: THREE.CanvasTexture | null = null;
  let rotorBump: THREE.CanvasTexture | null = null;
  const rotorPair = createCanvas(256, 256);
  if (rotorPair) {
    const [c, ctx] = rotorPair;
    ctx.fillStyle = '#7c8692';
    ctx.fillRect(0, 0, 256, 256);

    // Concentric machined brake pad wear grooves
    for (let r = 34; r < 124; r += 3) {
      ctx.strokeStyle = r % 6 === 0 ? 'rgba(230,238,248,0.22)' : 'rgba(30,36,44,0.24)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(128, 128, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Center hat dark anodized steel
    ctx.fillStyle = '#252a32';
    ctx.beginPath();
    ctx.arc(128, 128, 42, 0, Math.PI * 2);
    ctx.fill();

    // Cross-drilled cooling holes in curved radial arcs
    ctx.fillStyle = '#101318';
    for (let arm = 0; arm < 12; arm++) {
      const baseA = (arm / 12) * Math.PI * 2;
      for (let h = 0; h < 3; h++) {
        const rad = 58 + h * 22;
        const a = baseA + h * 0.14;
        ctx.beginPath();
        ctx.arc(128 + Math.cos(a) * rad, 128 + Math.sin(a) * rad, 3.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    rotorAlbedo = new THREE.CanvasTexture(c);
    rotorAlbedo.colorSpace = THREE.SRGBColorSpace;
    rotorAlbedo.needsUpdate = true;

    rotorBump = new THREE.CanvasTexture(c);
    rotorBump.needsUpdate = true;
  }

  // 4. Soft Gaussian automotive headlight lens flare + subtle horizontal streak (zero hard polygon edges!)
  let lensFlare: THREE.CanvasTexture | null = null;
  const flarePair = createCanvas(256, 256);
  if (flarePair) {
    const [c, ctx] = flarePair;
    ctx.clearRect(0, 0, 256, 256);

    // Primary soft radial core
    const rad = ctx.createRadialGradient(128, 128, 2, 128, 128, 124);
    rad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
    rad.addColorStop(0.14, 'rgba(255, 250, 235, 0.72)');
    rad.addColorStop(0.38, 'rgba(255, 244, 215, 0.22)');
    rad.addColorStop(0.7, 'rgba(255, 238, 198, 0.04)');
    rad.addColorStop(1.0, 'rgba(255, 238, 198, 0.0)');
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, 256, 256);

    // Subtle cinematic horizontal anamorphic lens streak
    ctx.save();
    ctx.translate(128, 128);
    ctx.scale(1.0, 0.12);
    const streak = ctx.createRadialGradient(0, 0, 2, 0, 0, 126);
    streak.addColorStop(0.0, 'rgba(255, 255, 255, 0.78)');
    streak.addColorStop(0.35, 'rgba(232, 244, 255, 0.28)');
    streak.addColorStop(1.0, 'rgba(232, 244, 255, 0.0)');
    ctx.fillStyle = streak;
    ctx.beginPath();
    ctx.arc(0, 0, 126, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    lensFlare = new THREE.CanvasTexture(c);
    lensFlare.colorSpace = THREE.SRGBColorSpace;
    lensFlare.needsUpdate = true;
  }

  // 5. Subtle weathered Metro Manila rocker-panel road grit texture
  let gritAlbedo: THREE.CanvasTexture | null = null;
  const gritPair = createCanvas(256, 64);
  if (gritPair) {
    const [c, ctx] = gritPair;
    const grad = ctx.createLinearGradient(0, 0, 0, 64);
    grad.addColorStop(0, '#2a2b2e');
    grad.addColorStop(0.55, '#3b3730');
    grad.addColorStop(1, '#4b4439');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 64);

    // Fine road dust & rain splash speckles along lower edge
    for (let i = 0; i < 420; i++) {
      const px = (i * 53) % 256;
      const py = 16 + ((i * 29) % 48);
      const r = 0.8 + ((i * 11) % 3) * 0.7;
      ctx.fillStyle = i % 3 === 0 ? 'rgba(130, 118, 98, 0.22)' : 'rgba(28, 25, 22, 0.28)';
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }
    gritAlbedo = new THREE.CanvasTexture(c);
    gritAlbedo.wrapS = THREE.RepeatWrapping;
    gritAlbedo.wrapT = THREE.ClampToEdgeWrapping;
    gritAlbedo.colorSpace = THREE.SRGBColorSpace;
    gritAlbedo.needsUpdate = true;
  }

  // 6. Philippine Metro Manila license plate texture
  let plateTex: THREE.CanvasTexture | null = null;
  const platePair = createCanvas(256, 96);
  if (platePair) {
    const [c, ctx] = platePair;
    ctx.fillStyle = '#e5e2d8';
    ctx.fillRect(0, 0, 256, 96);
    ctx.strokeStyle = '#1b1e24';
    ctx.lineWidth = 6;
    ctx.strokeRect(4, 4, 248, 88);
    // Subtle NCR top bar
    ctx.fillStyle = '#1f4b8f';
    ctx.fillRect(8, 8, 240, 14);
    ctx.fillStyle = '#15181d';
    ctx.font = 'bold 46px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('MNL 2026', 128, 56);
    ctx.fillStyle = '#47505c';
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText('NCR • METRO MANILA', 128, 82);
    plateTex = new THREE.CanvasTexture(c);
    plateTex.colorSpace = THREE.SRGBColorSpace;
    plateTex.needsUpdate = true;
  }

  // 7. Procedural soft elliptical contact AO decal texture (dark charcoal center -> 0.0 alpha edge)
  let contactShadow: THREE.CanvasTexture | null = null;
  const aoPair = createCanvas(256, 256);
  if (aoPair) {
    const [c, ctx] = aoPair;
    ctx.clearRect(0, 0, 256, 256);
    const rad = ctx.createRadialGradient(128, 128, 8, 128, 128, 122);
    rad.addColorStop(0.0, 'rgba(8, 10, 14, 0.96)');
    rad.addColorStop(0.36, 'rgba(9, 11, 15, 0.82)');
    rad.addColorStop(0.62, 'rgba(11, 13, 18, 0.44)');
    rad.addColorStop(0.84, 'rgba(13, 15, 20, 0.12)');
    rad.addColorStop(1.0, 'rgba(13, 15, 20, 0.0)');
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, 256, 256);
    contactShadow = new THREE.CanvasTexture(c);
    contactShadow.colorSpace = THREE.SRGBColorSpace;
    contactShadow.needsUpdate = true;
  }

  // 8. Procedural soft wispy mist/spray billboard particle texture (zero hard box borders)
  let mistPuff: THREE.CanvasTexture | null = null;
  const mistPair = createCanvas(128, 128);
  if (mistPair) {
    const [c, ctx] = mistPair;
    ctx.clearRect(0, 0, 128, 128);
    const lobes: Array<[number, number, number, number]> = [
      [64, 64, 52, 0.62],
      [50, 56, 36, 0.42],
      [78, 58, 34, 0.38],
      [58, 76, 35, 0.36],
      [72, 72, 30, 0.34],
    ];
    for (const [lx, ly, lr, alpha] of lobes) {
      const g = ctx.createRadialGradient(lx, ly, 2, lx, ly, lr);
      g.addColorStop(0.0, `rgba(255, 255, 255, ${alpha})`);
      g.addColorStop(0.45, `rgba(246, 250, 255, ${(alpha * 0.48).toFixed(3)})`);
      g.addColorStop(0.82, `rgba(235, 242, 250, ${(alpha * 0.1).toFixed(3)})`);
      g.addColorStop(1.0, 'rgba(235, 242, 250, 0.0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(lx, ly, lr, 0, Math.PI * 2);
      ctx.fill();
    }
    mistPuff = new THREE.CanvasTexture(c);
    mistPuff.colorSpace = THREE.SRGBColorSpace;
    mistPuff.needsUpdate = true;
  }

  // 9. Procedural soft radial Neon Underglow decal texture (tinted via material color)
  let underglow: THREE.CanvasTexture | null = null;
  const glowPair = createCanvas(256, 256);
  if (glowPair) {
    const [c, ctx] = glowPair;
    ctx.clearRect(0, 0, 256, 256);
    const rad = ctx.createRadialGradient(128, 128, 14, 128, 128, 122);
    rad.addColorStop(0.0, 'rgba(255, 255, 255, 0.92)');
    rad.addColorStop(0.32, 'rgba(255, 255, 255, 0.68)');
    rad.addColorStop(0.62, 'rgba(255, 255, 255, 0.28)');
    rad.addColorStop(0.86, 'rgba(255, 255, 255, 0.06)');
    rad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, 256, 256);
    underglow = new THREE.CanvasTexture(c);
    underglow.colorSpace = THREE.SRGBColorSpace;
    underglow.needsUpdate = true;
  }

  cachedTextures = {
    tireBump,
    tireRoughness,
    carbonAlbedo,
    carbonBump,
    rotorAlbedo,
    rotorBump,
    lensFlare,
    gritAlbedo,
    plateTex,
    contactShadow,
    mistPuff,
    underglow,
  };
  return cachedTextures;
}

/** Shared cached procedural soft elliptical contact AO texture (Node/Vitest-safe). */
export function getSharedContactShadowTexture(): THREE.CanvasTexture | null {
  return getSharedVehicleTextures().contactShadow;
}

/** Shared cached procedural soft mist/spray billboard texture (Node/Vitest-safe). */
export function getSharedMistTexture(): THREE.CanvasTexture | null {
  return getSharedVehicleTextures().mistPuff;
}

/**
 * Creates a ground-hugging soft elliptical contact AO decal quad with valid upward vertex normals,
 * depthWrite: false, and polygonOffset to eliminate z-fighting on roads/sidewalks/pier planks.
 */
export function createContactShadowMesh(
  width: number,
  length: number,
  opacity = 0.68,
): THREE.Mesh {
  const tex = getSharedContactShadowTexture();
  const geo = new THREE.PlaneGeometry(width, length);
  geo.rotateX(-Math.PI * 0.5);
  geo.computeVertexNormals();

  const mat = new THREE.MeshBasicMaterial({
    color: '#0a0d12',
    map: tex ?? undefined,
    transparent: true,
    opacity,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.renderOrder = 1;
  mesh.userData.baseOpacity = opacity;
  return mesh;
}

// ---------------------------------------------------------------------------
// Headlight Lens Flare Halos & Real THREE.SpotLight Beam Rig
// ---------------------------------------------------------------------------

function makeSoftFlarePlane(
  width: number,
  height: number,
  tintHex: string,
  flareTex: THREE.CanvasTexture | null,
): { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial } {
  const mat = new THREE.MeshBasicMaterial({
    color: tintHex,
    map: flareTex ?? undefined,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  mat.userData.isFlare = true;
  const geo = new THREE.PlaneGeometry(width, height);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 4;
  return { mesh, mat };
}

function attachHeadlightFlare(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  haloWidth: number,
  haloHeight: number,
  glowEntries: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }>,
  flareTex: THREE.CanvasTexture | null,
  tintHex = '#FFF2D0',
): void {
  const { mesh, mat } = makeSoftFlarePlane(haloWidth, haloHeight, tintHex, flareTex);
  mesh.position.set(x, y, z + 0.035);
  mesh.visible = false;
  parent.add(mesh);
  glowEntries.push({ mesh, mat });
}

function bindHeadlightGlowController(
  headLightsMat: THREE.MeshStandardMaterial,
  glowEntries: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }>,
): void {
  let intensity = headLightsMat.emissiveIntensity;
  const apply = (v: number): void => {
    // Daytime: 0.5..1.5 -> flares completely hidden; Dusk/Monsoon/Night: 1.55..4.5 -> soft anamorphic lens halos
    const t = THREE.MathUtils.clamp((v - 1.55) / 2.2, 0, 1);
    const haloOpacity = t * 0.38;
    const isVis = haloOpacity > 0.01;
    for (const g of glowEntries) {
      g.mat.opacity = haloOpacity;
      g.mesh.visible = isVis;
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

function attachVehicleSpotLights(
  root: THREE.Group,
  configs: Array<{
    pos: [number, number, number];
    target: [number, number, number];
    color: string;
    distance: number;
    angle: number;
    penumbra: number;
  }>,
): {
  spots: THREE.SpotLight[];
  setHeadlightBeam: (intensity: number, active: boolean, singleBeamOnly?: boolean) => void;
} {
  const spots: THREE.SpotLight[] = [];
  for (let i = 0; i < configs.length; i++) {
    const cfg = configs[i];
    // Realistic automotive low-beam falloff (decay 1.35) — throws crisp pools 35-55m down wet asphalt while staying clear of 7m overhead signs
    const spot = new THREE.SpotLight(cfg.color, 0, cfg.distance, cfg.angle, cfg.penumbra, 1.35);
    spot.castShadow = false;
    // Configure primary forward headlight SpotLight with crisp, low-overhead 512x512 shadow frustum
    if (i === 0) {
      spot.shadow.mapSize.set(512, 512);
      spot.shadow.camera.near = 1.2;
      spot.shadow.camera.far = 60;
      spot.shadow.bias = -0.0008;
      spot.shadow.normalBias = 0.03;
      spot.shadow.radius = 2.0;
    }
    spot.position.set(cfg.pos[0], cfg.pos[1], cfg.pos[2]);
    spot.visible = true;

    const target = new THREE.Object3D();
    target.position.set(cfg.target[0], cfg.target[1], cfg.target[2]);
    root.add(target);
    spot.target = target;
    root.add(spot);
    spots.push(spot);
  }

  const setHeadlightBeam = (intensity: number, active: boolean, singleBeamOnly = false): void => {
    for (let i = 0; i < spots.length; i++) {
      const sp = spots[i];
      const useThis = active && intensity > 0.05 && (!singleBeamOnly || i === 0);
      // Keep SpotLight visible in the scene graph and gate via intensity=0 to avoid
      // WebGPU Bindings._update crashes when exiting vehicles mid-storm/night.
      sp.visible = true;
      sp.intensity = useThis ? intensity : 0;
    }
  };

  return { spots, setHeadlightBeam };
}

// ---------------------------------------------------------------------------
// Realistic Deep-Tread Vulcanized Wheels, Machined Rims & Brake Assemblies
// ---------------------------------------------------------------------------

function makeJeepneyWheelMesh(
  radius: number,
  width: number,
  accentHex: string,
  shared: SharedVehicleTextures,
): THREE.Group {
  const pivot = new THREE.Group();

  const tireMat = new THREE.MeshStandardMaterial({
    color: '#15181d',
    roughness: 0.86,
    metalness: 0.04,
    bumpMap: shared.tireBump ?? undefined,
    bumpScale: 0.022,
    roughnessMap: shared.tireRoughness ?? undefined,
  });
  const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 28);
  tireGeo.rotateZ(Math.PI * 0.5);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  pivot.add(tire);

  // Rounded vulcanized sidewall shoulders with subtle rubber sheen
  const wallMat = new THREE.MeshStandardMaterial({ color: '#1b1f26', roughness: 0.78, metalness: 0.05 });
  const wallGeo = new THREE.TorusGeometry(radius * 0.79, width * 0.22, 10, 26);
  wallGeo.rotateY(Math.PI * 0.5);
  pivot.add(new THREE.Mesh(wallGeo, wallMat));

  const chromeRimMat = new THREE.MeshStandardMaterial({
    color: '#e2e8f0',
    metalness: 0.98,
    roughness: 0.08,
  });
  const dishAccentMat = new THREE.MeshPhysicalMaterial({
    color: accentHex,
    metalness: 0.62,
    roughness: 0.22,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });
  const beadRingMat = new THREE.MeshStandardMaterial({
    color: '#20252e',
    metalness: 0.52,
    roughness: 0.45,
  });

  const beadGeo = new THREE.CylinderGeometry(radius * 0.66, radius * 0.66, width + 0.014, 22);
  beadGeo.rotateZ(Math.PI * 0.5);
  pivot.add(new THREE.Mesh(beadGeo, beadRingMat));

  const rimGeo = new THREE.CylinderGeometry(radius * 0.6, radius * 0.6, width + 0.024, 20);
  rimGeo.rotateZ(Math.PI * 0.5);
  pivot.add(new THREE.Mesh(rimGeo, chromeRimMat));

  const accentRingGeo = new THREE.CylinderGeometry(radius * 0.48, radius * 0.48, width + 0.034, 20);
  accentRingGeo.rotateZ(Math.PI * 0.5);
  pivot.add(new THREE.Mesh(accentRingGeo, dishAccentMat));

  const capGeo = new THREE.SphereGeometry(radius * 0.27, 14, 10);
  capGeo.scale(0.55, 1, 1);
  for (const sx of [-1, 1]) {
    const cap = new THREE.Mesh(capGeo, chromeRimMat);
    cap.position.x = sx * (width * 0.47);
    pivot.add(cap);
  }

  const lugGeo = new THREE.CylinderGeometry(radius * 0.036, radius * 0.036, width + 0.052, 6);
  lugGeo.rotateZ(Math.PI * 0.5);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const lug = new THREE.Mesh(lugGeo, chromeRimMat);
    lug.position.set(0, Math.sin(a) * radius * 0.36, Math.cos(a) * radius * 0.36);
    pivot.add(lug);
  }

  return pivot;
}

function makeSpokedMotoWheelMesh(
  radius: number,
  width: number,
  shared: SharedVehicleTextures,
): THREE.Group {
  const pivot = new THREE.Group();

  const tireMat = new THREE.MeshStandardMaterial({
    color: '#15181d',
    roughness: 0.85,
    metalness: 0.04,
    bumpMap: shared.tireBump ?? undefined,
    bumpScale: 0.018,
  });
  const tireGeo = new THREE.TorusGeometry(radius - width * 0.38, width * 0.42, 14, 26);
  tireGeo.rotateY(Math.PI * 0.5);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  pivot.add(tire);

  const rimMetalMat = new THREE.MeshStandardMaterial({
    color: '#d8e0e8',
    metalness: 0.96,
    roughness: 0.1,
  });
  const spokeMetalMat = new THREE.MeshStandardMaterial({
    color: '#e2e8f0',
    metalness: 0.94,
    roughness: 0.14,
  });
  const hubMat = new THREE.MeshStandardMaterial({
    color: '#252b34',
    metalness: 0.78,
    roughness: 0.3,
  });

  const rimGeo = new THREE.TorusGeometry(radius * 0.72, width * 0.165, 10, 24);
  rimGeo.rotateY(Math.PI * 0.5);
  pivot.add(new THREE.Mesh(rimGeo, rimMetalMat));

  const flangeGeo = new THREE.TorusGeometry(radius * 0.64, width * 0.075, 8, 22);
  flangeGeo.rotateY(Math.PI * 0.5);
  pivot.add(new THREE.Mesh(flangeGeo, hubMat));

  const hubGeo = new THREE.CylinderGeometry(radius * 0.26, radius * 0.26, width * 0.96, 14);
  hubGeo.rotateZ(Math.PI * 0.5);
  pivot.add(new THREE.Mesh(hubGeo, hubMat));

  // 10 crisp crossed stainless steel spokes
  const spokeGeo = new THREE.CylinderGeometry(0.0105, 0.0105, radius * 1.38, 6);
  for (let i = 0; i < 10; i++) {
    const spoke = new THREE.Mesh(spokeGeo, spokeMetalMat);
    spoke.rotation.x = (i / 10) * Math.PI;
    spoke.position.x = i % 2 === 0 ? width * 0.1 : -width * 0.1;
    pivot.add(spoke);
  }

  return pivot;
}

function makeSportsAlloyWheelMesh(
  radius: number,
  width: number,
  hubAccentHex: string,
  shared: SharedVehicleTextures,
): THREE.Group {
  const pivot = new THREE.Group();

  // Deep-tread performance Michelin-style tire with vulcanized bump & rounded sidewalls
  const tireMat = new THREE.MeshStandardMaterial({
    color: '#13161b',
    roughness: 0.84,
    metalness: 0.05,
    bumpMap: shared.tireBump ?? undefined,
    bumpScale: 0.022,
    roughnessMap: shared.tireRoughness ?? undefined,
  });
  const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 30);
  tireGeo.rotateZ(Math.PI * 0.5);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  pivot.add(tire);

  // Rounded low-profile sidewall beads for authentic radial tire profile
  const sidewallMat = new THREE.MeshStandardMaterial({
    color: '#181c22',
    roughness: 0.72,
    metalness: 0.06,
  });
  const sidewallGeo = new THREE.TorusGeometry(radius * 0.86, radius * 0.135, 10, 28);
  sidewallGeo.rotateY(Math.PI * 0.5);
  for (const sx of [-1, 1]) {
    const sw = new THREE.Mesh(sidewallGeo, sidewallMat);
    sw.position.x = sx * (width * 0.36);
    pivot.add(sw);
  }

  const outerRimMat = new THREE.MeshStandardMaterial({
    color: '#8f9aa8',
    metalness: 0.96,
    roughness: 0.12,
  });
  const spokeMat = new THREE.MeshStandardMaterial({
    color: '#c7d1dc',
    metalness: 0.95,
    roughness: 0.14,
  });
  const barrelMat = new THREE.MeshStandardMaterial({
    color: '#14171d',
    metalness: 0.72,
    roughness: 0.36,
  });
  const rotorFaceMat = new THREE.MeshStandardMaterial({
    color: '#b8c2ce',
    map: shared.rotorAlbedo ?? undefined,
    bumpMap: shared.rotorBump ?? undefined,
    bumpScale: 0.012,
    metalness: 0.9,
    roughness: 0.28,
  });
  const rotorEdgeMat = new THREE.MeshStandardMaterial({
    color: '#7a8492',
    metalness: 0.88,
    roughness: 0.34,
  });
  const centerLockMat = new THREE.MeshPhysicalMaterial({
    color: hubAccentHex,
    metalness: 0.78,
    roughness: 0.18,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
  });
  const lugMat = new THREE.MeshStandardMaterial({
    color: '#dbe3ec',
    metalness: 0.96,
    roughness: 0.12,
  });

  // Deep-dish machined outer barrel rim lips on both faces
  const lipGeo = new THREE.TorusGeometry(radius * 0.74, radius * 0.062, 12, 28);
  lipGeo.rotateY(Math.PI * 0.5);
  for (const sx of [-1, 1]) {
    const lip = new THREE.Mesh(lipGeo, outerRimMat);
    lip.position.x = sx * (width * 0.44);
    pivot.add(lip);
  }

  // Dark recessed inner barrel
  const barrelGeo = new THREE.CylinderGeometry(radius * 0.7, radius * 0.7, width * 0.88, 22);
  barrelGeo.rotateZ(Math.PI * 0.5);
  pivot.add(new THREE.Mesh(barrelGeo, barrelMat));

  // Cross-drilled & slotted metallic brake rotor disc inside the rim
  const rotorGeo = new THREE.CylinderGeometry(radius * 0.58, radius * 0.58, width * 0.18, 24);
  rotorGeo.rotateZ(Math.PI * 0.5);
  pivot.add(new THREE.Mesh(rotorGeo, [rotorEdgeMat, rotorFaceMat, rotorFaceMat]));

  // 5 Y-split twin-spoke (10-spoke) machined forged GT alloy spokes
  const spokeGeo = new THREE.BoxGeometry(width * 0.14, radius * 0.68, radius * 0.056);
  for (let i = 0; i < 5; i++) {
    const baseAngle = (i / 5) * Math.PI * 2;
    for (const pair of [-0.15, 0.15]) {
      const a = baseAngle + pair;
      for (const sx of [-1, 1]) {
        const spoke = new THREE.Mesh(spokeGeo, spokeMat);
        spoke.position.set(
          sx * (width * 0.38),
          Math.sin(a) * radius * 0.39,
          Math.cos(a) * radius * 0.39,
        );
        spoke.rotation.x = -a + Math.PI * 0.5;
        pivot.add(spoke);
      }
    }
  }

  // Anodized center-lock hub cap + 5 recessed lug bolts
  const hubGeo = new THREE.CylinderGeometry(radius * 0.18, radius * 0.21, width + 0.04, 14);
  hubGeo.rotateZ(Math.PI * 0.5);
  pivot.add(new THREE.Mesh(hubGeo, centerLockMat));

  const lugGeo = new THREE.CylinderGeometry(radius * 0.028, radius * 0.028, width + 0.045, 6);
  lugGeo.rotateZ(Math.PI * 0.5);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.31;
    const lug = new THREE.Mesh(lugGeo, lugMat);
    lug.position.set(0, Math.sin(a) * radius * 0.25, Math.cos(a) * radius * 0.25);
    pivot.add(lug);
  }

  return pivot;
}

// ---------------------------------------------------------------------------
// Sculpted Vehicle Body Geometries
// ---------------------------------------------------------------------------

function createJeepneyCanopyRoofGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-1.05, 0.0);
  shape.lineTo(1.05, 0.0);
  shape.quadraticCurveTo(1.06, 0.09, 0.92, 0.13);
  shape.quadraticCurveTo(0.0, 0.21, -0.92, 0.13);
  shape.quadraticCurveTo(-1.06, 0.09, -1.05, 0.0);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 3.92,
    curveSegments: 24,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.04,
    bevelSegments: 4,
  });
  geo.translate(0, 0, -1.96);
  geo.computeVertexNormals();
  return geo;
}

function createTricycleArchedRoofGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.96, 0.0);
  shape.lineTo(0.92, 0.0);
  shape.lineTo(0.92, 0.055);
  shape.quadraticCurveTo(0.0, 0.22, -0.96, 0.055);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 2.06,
    curveSegments: 24,
    bevelEnabled: true,
    bevelThickness: 0.045,
    bevelSize: 0.035,
    bevelSegments: 4,
  });
  geo.translate(0, 0, -1.03);
  geo.computeVertexNormals();
  return geo;
}

function createMotorcycleTeardropTankGeometry(): THREE.LatheGeometry {
  const pts = [
    new THREE.Vector2(0.01, -0.34),
    new THREE.Vector2(0.11, -0.28),
    new THREE.Vector2(0.16, -0.1),
    new THREE.Vector2(0.195, 0.12),
    new THREE.Vector2(0.165, 0.26),
    new THREE.Vector2(0.075, 0.34),
    new THREE.Vector2(0.01, 0.36),
  ];
  const geo = new THREE.LatheGeometry(pts, 18);
  geo.scale(0.95, 1.0, 0.85);
  geo.rotateX(Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

function createCoupeLowerChassisGeometry(): THREE.ExtrudeGeometry {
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
    curveSegments: 32,
    bevelEnabled: true,
    bevelThickness: 0.075,
    bevelSize: 0.065,
    bevelSegments: 6,
  });
  geo.translate(0, -0.12, -0.86);
  geo.rotateY(-Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

function createCoupeRoofCapGeometry(): THREE.ExtrudeGeometry {
  // Smooth high-segment domed fastback roof cap with curved front/rear headers (zero faceting!)
  const shape = new THREE.Shape();
  shape.moveTo(-1.02, -0.01);
  shape.lineTo(0.24, -0.01);
  shape.quadraticCurveTo(0.26, 0.045, 0.14, 0.078);
  shape.quadraticCurveTo(-0.34, 0.135, -0.88, 0.072);
  shape.quadraticCurveTo(-1.03, 0.042, -1.02, -0.01);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 1.18,
    curveSegments: 36,
    bevelEnabled: true,
    bevelThickness: 0.055,
    bevelSize: 0.048,
    bevelSegments: 6,
  });
  geo.translate(0, 0, -0.59);
  geo.rotateY(-Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a precision-fitted sculpted fastback C-pillar sail panel that sweeps
 * flush from the roof rear edge down into the rear fender deck with ZERO floating seams.
 */
function createCoupeSailPanelGeometry(side: -1 | 1): THREE.BufferGeometry {
  // 5 cross-sections along the slope from roof shoulder (t=0) down into rear fender haunch (t=1)
  const sections: Array<{ z: number; yTop: number; yBot: number; xIn: number; xOut: number }> = [
    { z: -0.92, yTop: 0.855, yBot: 0.77, xIn: 0.555, xOut: 0.655 },
    { z: -1.16, yTop: 0.775, yBot: 0.65, xIn: 0.595, xOut: 0.725 },
    { z: -1.42, yTop: 0.665, yBot: 0.515, xIn: 0.64, xOut: 0.795 },
    { z: -1.68, yTop: 0.545, yBot: 0.425, xIn: 0.675, xOut: 0.855 },
    { z: -1.94, yTop: 0.445, yBot: 0.39, xIn: 0.7, xOut: 0.895 },
  ];

  // Closed rectangular-section loft along the 5 stations
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < sections.length; i++) {
    const s = sections[i];
    const v = i / (sections.length - 1);
    const pts: Array<[number, number, number]> = [
      [side * s.xOut, s.yTop, s.z], // 0: outer top
      [side * s.xIn, s.yTop, s.z], // 1: inner top (meets rear glass)
      [side * s.xIn, s.yBot, s.z], // 2: inner bottom
      [side * s.xOut, s.yBot, s.z], // 3: outer bottom (blends into fender)
    ];
    for (let c = 0; c < 4; c++) {
      positions.push(pts[c][0], pts[c][1], pts[c][2]);
      uvs.push(c / 4, v);
    }
  }

  for (let i = 0; i < sections.length - 1; i++) {
    const a0 = i * 4;
    const b0 = (i + 1) * 4;
    for (let c = 0; c < 4; c++) {
      const cNext = (c + 1) % 4;
      const p0 = a0 + c;
      const p1 = a0 + cNext;
      const p2 = b0 + cNext;
      const p3 = b0 + c;
      if (side > 0) {
        indices.push(p0, p2, p1, p0, p3, p2);
      } else {
        indices.push(p0, p1, p2, p0, p2, p3);
      }
    }
  }

  // Cap front & rear ends cleanly
  const last = (sections.length - 1) * 4;
  if (side > 0) {
    indices.push(0, 1, 2, 0, 2, 3);
    indices.push(last, last + 2, last + 1, last, last + 3, last + 2);
  } else {
    indices.push(0, 2, 1, 0, 3, 2);
    indices.push(last, last + 1, last + 2, last, last + 2, last + 3);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Helper to create a flush vector-aligned strut/pillar between two exact 3D endpoints.
 */
function makeAlignedPillar(
  start: THREE.Vector3,
  end: THREE.Vector3,
  widthX: number,
  depthY: number,
  mat: THREE.Material,
): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(end, start);
  const len = dir.length();
  const geo = new THREE.BoxGeometry(widthX, depthY, len);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.addVectors(start, end).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.normalize());
  return mesh;
}

// ---------------------------------------------------------------------------
// Main Vehicle Rig Factory
// ---------------------------------------------------------------------------

export function createVehicleRig(
  type: VehicleType,
  textures: ProceduralTexturePack,
  colorIndex = 0,
  options?: VehicleRigOptions,
): VehicleRig {
  const spec = VEHICLE_SPECS[type];
  const shared = getSharedVehicleTextures();
  const root = new THREE.Group();
  const enableSpotLights = options?.enableSpotLights ?? false;

  const headLightsMat = new THREE.MeshStandardMaterial({
    color: '#fffef5',
    emissive: new THREE.Color(type === 'sportscar' ? '#e8f4ff' : '#ffedb8'),
    emissiveIntensity: 1.1,
    roughness: 0.08,
    metalness: 0.2,
  });
  const brakeLightsMat = new THREE.MeshStandardMaterial({
    color: '#b91c1c',
    emissive: new THREE.Color('#ff1e32'),
    emissiveIntensity: 1.25,
    roughness: 0.12,
    metalness: 0.25,
  });
  // Mirror-polished deep automotive chrome trim
  const chromeMat = new THREE.MeshStandardMaterial({
    color: '#e2e8f0',
    metalness: 0.98,
    roughness: 0.08,
  });
  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: '#171a21',
    roughness: 0.44,
    metalness: 0.42,
  });
  const rubberMat = new THREE.MeshStandardMaterial({
    color: '#14171c',
    roughness: 0.88,
    metalness: 0.04,
  });
  const roadGritMat = new THREE.MeshStandardMaterial({
    color: shared.gritAlbedo ? '#ffffff' : '#3a352e',
    map: shared.gritAlbedo ?? undefined,
    roughness: 0.92,
    metalness: 0.04,
  });
  const amberLensMat = new THREE.MeshStandardMaterial({
    color: '#c96a08',
    emissive: new THREE.Color('#f59e0b'),
    emissiveIntensity: 0.65,
    roughness: 0.16,
  });
  // Reflective tinted automotive laminated glass (clearcoat physical sheen, zero costly transmission pass)
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#07111b',
    metalness: 0.18,
    roughness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    reflectivity: 1.0,
    transparent: true,
    opacity: 0.78,
  });
  const interiorMat = new THREE.MeshStandardMaterial({
    color: '#1e2128',
    roughness: 0.84,
    metalness: 0.08,
  });
  const leatherMat = new THREE.MeshStandardMaterial({
    color: '#5a3122',
    roughness: 0.64,
    metalness: 0.05,
  });
  const gaugeGlowMat = new THREE.MeshStandardMaterial({
    color: '#348988',
    emissive: new THREE.Color('#5eead4'),
    emissiveIntensity: 1.15,
    roughness: 0.18,
  });
  const plateMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: shared.plateTex ?? undefined,
    roughness: 0.34,
    metalness: 0.25,
  });

  const glowMaterials: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }> = [];
  const wheels: THREE.Object3D[] = [];
  let headlightSpots: THREE.SpotLight[] | undefined;
  let setHeadlightBeam: ((intensity: number, active: boolean, singleBeamOnly?: boolean) => void) | undefined;
  let setSirenState: ((active: boolean, phase: number) => void) | undefined;
  let setDamageStage: ((stage: DamageStage) => void) | undefined;
  let applyPaintAndFinish: ((look: VehicleCustomLook) => void) | undefined;
  let currentDamageStage: DamageStage = 'pristine';

  // Under-chassis Neon Underglow glow plane (valid upward normal for WebGPU MRT)
  const glowDims =
    type === 'jeepney'
      ? { w: 3.4, l: 6.8 }
      : type === 'tricycle'
        ? { w: 2.9, l: 3.6 }
        : { w: 3.2, l: 5.6 };
  const underglowGeo = new THREE.PlaneGeometry(glowDims.w, glowDims.l);
  underglowGeo.rotateX(-Math.PI * 0.5);
  underglowGeo.computeVertexNormals();
  const underglowMat = new THREE.MeshBasicMaterial({
    color: '#22e5ff',
    map: shared.underglow ?? undefined,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const underglowMesh = new THREE.Mesh(underglowGeo, underglowMat);
  underglowMesh.name = 'vehicle-underglow';
  underglowMesh.position.set(0, -0.34, 0);
  underglowMesh.visible = false;
  underglowMesh.castShadow = false;
  underglowMesh.receiveShadow = false;
  underglowMesh.renderOrder = 2;
  root.add(underglowMesh);

  let underglowActive = false;
  let lastUnderglowNightFactor = 0.28;
  const setUnderglowNightFactor = (nightFactor: number): void => {
    lastUnderglowNightFactor = THREE.MathUtils.clamp(nightFactor, 0, 1);
    if (!underglowActive) {
      underglowMesh.visible = false;
      underglowMat.opacity = 0;
      return;
    }
    underglowMesh.visible = true;
    underglowMat.opacity = 0.28 + lastUnderglowNightFactor * 0.52;
  };

  if (type === 'jeepney') {
    const liveryTex =
      textures.jeepneyLiveries.length > 0
        ? textures.jeepneyLiveries[colorIndex % textures.jeepneyLiveries.length]
        : undefined;
    const solidHex = JEEPNEY_METALLIC_PALETTE[colorIndex % JEEPNEY_METALLIC_PALETTE.length];

    const solidMat = new THREE.MeshPhysicalMaterial({
      color: solidHex,
      roughness: 0.2,
      metalness: 0.62,
      clearcoat: 1.0,
      clearcoatRoughness: 0.065,
      reflectivity: 0.92,
    });
    const bodySideMat = new THREE.MeshPhysicalMaterial({
      color: liveryTex ? '#ffffff' : solidHex,
      map: liveryTex,
      roughness: 0.22,
      metalness: 0.52,
      clearcoat: 1.0,
      clearcoatRoughness: 0.07,
      reflectivity: 0.9,
    });
    const roofMat = new THREE.MeshPhysicalMaterial({
      color: '#cbc4b6',
      roughness: 0.28,
      metalness: 0.24,
      clearcoat: 0.85,
      clearcoatRoughness: 0.12,
    });
    const goldAccentMat = new THREE.MeshStandardMaterial({
      color: '#c99738',
      metalness: 0.94,
      roughness: 0.14,
    });
    const shockAccentMat = new THREE.MeshStandardMaterial({
      color: '#235e63',
      roughness: 0.3,
      metalness: 0.55,
    });

    // --- 1. Sculpted Mirror-Stainless Front Hood & Sloped Nose ---
    const hoodMain = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.78, 1.5), chromeMat);
    hoodMain.position.set(0, 0.44, 1.88);
    hoodMain.castShadow = true;
    root.add(hoodMain);

    const hoodCrown = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.14, 1.44), chromeMat);
    hoodCrown.position.set(0, 0.87, 1.84);
    hoodCrown.rotation.x = 0.045;
    hoodCrown.castShadow = true;
    root.add(hoodCrown);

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

    const grilleBadgeBack = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.04, 14), darkTrimMat);
    grilleBadgeBack.rotation.x = Math.PI * 0.5;
    grilleBadgeBack.position.set(0, 0.46, 2.725);
    root.add(grilleBadgeBack);
    const grilleBadge = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.105, 0.05, 12), goldAccentMat);
    grilleBadge.rotation.x = Math.PI * 0.5;
    grilleBadge.position.set(0, 0.46, 2.735);
    root.add(grilleBadge);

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
    const frontPlateFace = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.13, 0.045), plateMat);
    frontPlateFace.position.set(0, 0.06, 2.935);
    root.add(frontPlateFace);

    // Sarao leaping horse chrome/brass hood ornament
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
    const ornWing = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.11, 0.24), goldAccentMat);
    ornWing.rotation.x = -0.32;
    ornWing.position.set(0, 1.17, 2.27);
    root.add(ornWing);

    // --- 3. Curved Front & Rear Fenders, Wheel-Well Arches & Suspension ---
    for (const sx of [-1, 1]) {
      const fenderBody = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.34, 1.34), solidMat);
      fenderBody.position.set(sx * 0.89, 0.34, 1.88);
      fenderBody.castShadow = true;
      root.add(fenderBody);

      const frontArch = new THREE.Mesh(
        new THREE.TorusGeometry(0.51, 0.065, 8, 16, Math.PI),
        chromeMat,
      );
      frontArch.rotation.y = Math.PI * 0.5;
      frontArch.position.set(sx * 1.04, -0.04, 1.85);
      root.add(frontArch);

      const frontLiner = new THREE.Mesh(
        new THREE.CylinderGeometry(0.49, 0.49, 0.32, 12, 1, true, 0, Math.PI),
        rubberMat,
      );
      frontLiner.rotation.z = Math.PI * 0.5;
      frontLiner.position.set(sx * 0.92, -0.05, 1.85);
      root.add(frontLiner);

      const step = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.07, 1.18), chromeMat);
      step.position.set(sx * 1.02, -0.02, 0.62);
      root.add(step);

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

      const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.015, 0.82, 6), chromeMat);
      antenna.position.set(sx * 0.98, 0.9, 2.46);
      antenna.rotation.x = -0.18;
      antenna.rotation.z = -sx * 0.14;
      root.add(antenna);
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 8), goldAccentMat);
      tip.position.set(sx * 1.04, 1.3, 2.38);
      root.add(tip);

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

    for (const az of [1.85, -1.75]) {
      const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 1.78, 8), darkTrimMat);
      axle.rotation.z = Math.PI * 0.5;
      axle.position.set(0, -0.17, az);
      root.add(axle);

      const diff = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), darkTrimMat);
      diff.position.set(0, -0.16, az);
      root.add(diff);

      for (const sx of [-0.66, 0.66]) {
        const shock = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.34, 6), shockAccentMat);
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

    // --- 4. Main Clearcoat Painted Folk-Art Flank Body + Subtle Rocker-Panel Road Grit ---
    const lowerBody = new THREE.Mesh(
      new THREE.BoxGeometry(1.96, 0.86, 3.88),
      [bodySideMat, bodySideMat, solidMat, darkTrimMat, solidMat, solidMat],
    );
    lowerBody.position.set(0, 0.4, -0.78);
    lowerBody.castShadow = true;
    lowerBody.receiveShadow = true;
    root.add(lowerBody);

    for (const sx of [-0.99, 0.99]) {
      const beltRail = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.06, 3.86), chromeMat);
      beltRail.position.set(sx, 0.84, -0.78);
      root.add(beltRail);

      // Subtle weathered Metro Manila rocker-panel road grit sill
      const rockerGrit = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.14, 3.82), roadGritMat);
      rockerGrit.position.set(sx * 0.995, 0.03, -0.78);
      root.add(rockerGrit);
    }

    // --- 5. Recessed Cab Interior ---
    const cabinFloor = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.06, 3.74), interiorMat);
    cabinFloor.position.set(0, 0.42, -0.78);
    root.add(cabinFloor);

    const dash = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.24, 0.42), interiorMat);
    dash.position.set(0, 0.92, 0.96);
    root.add(dash);
    const dashTrim = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.04, 0.06), goldAccentMat);
    dashTrim.position.set(0, 0.98, 0.74);
    root.add(dashTrim);
    const gaugeCluster = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.11, 0.04), gaugeGlowMat);
    gaugeCluster.position.set(0.45, 0.99, 0.76);
    root.add(gaugeCluster);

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

    for (const sx of [0.46, -0.46]) {
      const seatBase = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.16, 0.5), leatherMat);
      seatBase.position.set(sx, 0.64, 0.34);
      root.add(seatBase);
      const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.56, 0.14), leatherMat);
      seatBack.position.set(sx, 0.98, 0.14);
      seatBack.rotation.x = -0.14;
      root.add(seatBack);
    }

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

    // --- 6. Chrome Pillars, Tinted Glass Windshield & Backlit Route Signboard ---
    for (const sx of [-0.94, 0.94]) {
      for (const sz of [1.1, 0.08, -1.16, -2.58]) {
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.94, 0.09), chromeMat);
        pillar.position.set(sx, 1.28, sz);
        root.add(pillar);
      }
    }

    const wsFrame = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.7, 0.055), darkTrimMat);
    wsFrame.position.set(0, 1.2, 1.15);
    wsFrame.rotation.x = -0.16;
    root.add(wsFrame);

    const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.62, 0.068), glassMat);
    windshield.position.set(0, 1.2, 1.16);
    windshield.rotation.x = -0.16;
    root.add(windshield);

    const crackTex = getSharedCrackedGlassTexture();
    const crackMat = new THREE.MeshBasicMaterial({
      color: '#e8f7ff',
      map: crackTex ?? undefined,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const crackMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.76, 0.58), crackMat);
    crackMesh.position.set(0, 1.206, 1.198);
    crackMesh.rotation.x = -0.16;
    crackMesh.visible = false;
    crackMesh.renderOrder = 3;
    root.add(crackMesh);

    const stockSolidColor = new THREE.Color(solidHex);
    const stockSolidMetalness = solidMat.metalness;
    const stockSolidRoughness = solidMat.roughness;
    const stockSolidClearcoat = solidMat.clearcoat;
    const stockSolidClearcoatRough = solidMat.clearcoatRoughness;
    const stockSideColor = new THREE.Color(liveryTex ? '#ffffff' : solidHex);
    const stockSideMetalness = bodySideMat.metalness;
    const stockSideRoughness = bodySideMat.roughness;
    const stockSideClearcoat = bodySideMat.clearcoat;
    const stockSideClearcoatRough = bodySideMat.clearcoatRoughness;

    const baseSolidColor = solidMat.color.clone();
    let baseSolidRough = solidMat.roughness;
    let baseSideRough = bodySideMat.roughness;
    setDamageStage = (stage: DamageStage) => {
      currentDamageStage = stage;
      if (stage === 'pristine') {
        crackMesh.visible = false;
        crackMat.opacity = 0;
        solidMat.color.copy(baseSolidColor);
        solidMat.roughness = baseSolidRough;
        bodySideMat.roughness = baseSideRough;
      } else if (stage === 'scratched') {
        crackMesh.visible = false;
        crackMat.opacity = 0;
        solidMat.color.copy(baseSolidColor).multiplyScalar(0.95);
        solidMat.roughness = Math.min(0.6, baseSolidRough + 0.08);
        bodySideMat.roughness = Math.min(0.6, baseSideRough + 0.07);
      } else if (stage === 'cracked') {
        crackMesh.visible = true;
        crackMat.opacity = 0.62;
        solidMat.color.copy(baseSolidColor).multiplyScalar(0.86);
        solidMat.roughness = Math.min(0.75, baseSolidRough + 0.18);
        bodySideMat.roughness = Math.min(0.75, baseSideRough + 0.16);
      } else {
        crackMesh.visible = true;
        crackMat.opacity = 0.9;
        solidMat.color.copy(baseSolidColor).multiplyScalar(0.72);
        solidMat.roughness = Math.min(0.88, baseSolidRough + 0.3);
        bodySideMat.roughness = Math.min(0.88, baseSideRough + 0.28);
      }
    };
    applyPaintAndFinish = (look: VehicleCustomLook) => {
      const paintOpt = getPaintOption(look.paintId);
      const finishOpt = getFinishOption(look.finish);
      const paintHex = paintOpt.hex;
      const useStockFinish = paintHex === null && look.finish === 'gloss';

      if (paintHex === null) {
        baseSolidColor.copy(stockSolidColor);
        bodySideMat.color.copy(stockSideColor);
        const nextMap = liveryTex ?? null;
        if (bodySideMat.map !== nextMap) {
          bodySideMat.map = nextMap;
          bodySideMat.needsUpdate = true;
        }
      } else {
        baseSolidColor.set(paintHex);
        bodySideMat.color.set(paintHex);
        if (bodySideMat.map !== null) {
          bodySideMat.map = null;
          bodySideMat.needsUpdate = true;
        }
      }

      if (useStockFinish) {
        solidMat.metalness = stockSolidMetalness;
        baseSolidRough = stockSolidRoughness;
        solidMat.clearcoat = stockSolidClearcoat;
        solidMat.clearcoatRoughness = stockSolidClearcoatRough;
        bodySideMat.metalness = stockSideMetalness;
        baseSideRough = stockSideRoughness;
        bodySideMat.clearcoat = stockSideClearcoat;
        bodySideMat.clearcoatRoughness = stockSideClearcoatRough;
      } else {
        const ccRough = look.finish === 'matte' ? 0.58 : look.finish === 'metallic' ? 0.08 : 0.06;
        solidMat.metalness = finishOpt.metalness;
        baseSolidRough = finishOpt.roughness;
        solidMat.clearcoat = finishOpt.clearcoat;
        solidMat.clearcoatRoughness = ccRough;
        bodySideMat.metalness = finishOpt.metalness;
        baseSideRough = finishOpt.roughness;
        bodySideMat.clearcoat = finishOpt.clearcoat;
        bodySideMat.clearcoatRoughness = ccRough;
      }

      setDamageStage?.(currentDamageStage);
    };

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

    const signFrame = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.4, 0.13), darkTrimMat);
    signFrame.position.set(0, 1.56, 1.21);
    root.add(signFrame);

    const signVisor = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.045, 0.2), darkTrimMat);
    signVisor.position.set(0, 1.74, 1.26);
    signVisor.rotation.x = 0.18;
    root.add(signVisor);

    const signMat = new THREE.MeshStandardMaterial({
      color: textures.jeepneySignboard ? '#ffffff' : '#e5b832',
      map: textures.jeepneySignboard ?? undefined,
      emissive: new THREE.Color('#ffd366'),
      emissiveMap: textures.jeepneySignboard ?? undefined,
      emissiveIntensity: 1.25,
      roughness: 0.18,
    });
    const signBoard = new THREE.Mesh(new THREE.PlaneGeometry(1.62, 0.31), signMat);
    signBoard.position.set(0, 1.56, 1.28);
    root.add(signBoard);

    // --- 7. Canopy Roof + Chrome Luggage Rails ---
    const canopyRoof = new THREE.Mesh(createJeepneyCanopyRoofGeometry(), roofMat);
    canopyRoof.position.set(0, 1.71, -0.78);
    canopyRoof.castShadow = true;
    canopyRoof.receiveShadow = true;
    root.add(canopyRoof);

    const roofTrim = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.05, 4.02), goldAccentMat);
    roofTrim.position.set(0, 1.71, -0.78);
    root.add(roofTrim);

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

    // --- 8. Rear Step-Bumper, Chevron Warning Strip, Grab Handles & Twin Exhausts ---
    const rearStep = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.15, 0.36), chromeMat);
    rearStep.position.set(0, 0.03, -2.78);
    rearStep.castShadow = true;
    root.add(rearStep);

    const rearStripe = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.16, 0.05), goldAccentMat);
    rearStripe.position.set(0, 0.24, -2.73);
    root.add(rearStripe);
    for (let ch = -4; ch <= 4; ch++) {
      const slash = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.165, 0.06), darkTrimMat);
      slash.position.set(ch * 0.2, 0.24, -2.735);
      slash.rotation.z = 0.45;
      root.add(slash);
    }

    for (const sx of [-0.62, 0.62]) {
      const grab = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.88, 8), chromeMat);
      grab.position.set(sx, 1.24, -2.74);
      root.add(grab);
    }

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

    // Quad classic Jeepney headlights + soft anamorphic lens halos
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
    attachHeadlightFlare(root, -0.69, 0.52, 2.74, 1.05, 0.68, glowMaterials, shared.lensFlare, '#FFEEC2');
    attachHeadlightFlare(root, 0.69, 0.52, 2.74, 1.05, 0.68, glowMaterials, shared.lensFlare, '#FFEEC2');

    if (enableSpotLights) {
      // Single centered primary shadow-capable low-beam SpotLight (long forward throw & wide boulevard sweep)
      const beamRig = attachVehicleSpotLights(root, [
        { pos: [0, 0.68, 2.86], target: [0, -0.75, 29.0], color: '#ffefc4', distance: 60, angle: 0.56, penumbra: 0.66 },
      ]);
      headlightSpots = beamRig.spots;
      setHeadlightBeam = beamRig.setHeadlightBeam;
    }

    // Rear circular ruby brake lights + amber turn signals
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
      const w = makeJeepneyWheelMesh(spec.wheelRadius, spec.wheelWidth, solidHex, shared);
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
      TRICYCLE_METALLIC_PALETTE[colorIndex % TRICYCLE_METALLIC_PALETTE.length] ??
      TRICYCLE_PALETTES[colorIndex % TRICYCLE_PALETTES.length];

    const sidecarSolidMat = new THREE.MeshPhysicalMaterial({
      color: colorHex,
      roughness: 0.24,
      metalness: 0.52,
      clearcoat: 0.92,
      clearcoatRoughness: 0.09,
    });
    const sidecarLiveryTex = textures.tricycleSidecar ?? null;
    const sidecarMat = new THREE.MeshPhysicalMaterial({
      color: sidecarLiveryTex ? '#ffffff' : colorHex,
      map: sidecarLiveryTex ?? undefined,
      roughness: 0.28,
      metalness: 0.42,
      clearcoat: 0.85,
      clearcoatRoughness: 0.11,
    });
    const stockTriSolidColor = new THREE.Color(colorHex);
    const stockTriSolidMetalness = sidecarSolidMat.metalness;
    const stockTriSolidRoughness = sidecarSolidMat.roughness;
    const stockTriSolidClearcoat = sidecarSolidMat.clearcoat;
    const stockTriSolidClearcoatRough = sidecarSolidMat.clearcoatRoughness;
    const stockTriSideColor = new THREE.Color(sidecarLiveryTex ? '#ffffff' : colorHex);
    const stockTriSideMetalness = sidecarMat.metalness;
    const stockTriSideRoughness = sidecarMat.roughness;
    const stockTriSideClearcoat = sidecarMat.clearcoat;
    const stockTriSideClearcoatRough = sidecarMat.clearcoatRoughness;
    const triBaseSolidColor = sidecarSolidMat.color.clone();
    const triBaseSideColor = sidecarMat.color.clone();
    let triBaseSolidRough = sidecarSolidMat.roughness;
    let triBaseSideRough = sidecarMat.roughness;

    setDamageStage = (stage: DamageStage) => {
      currentDamageStage = stage;
      const mult =
        stage === 'pristine' ? 1.0 : stage === 'scratched' ? 0.95 : stage === 'cracked' ? 0.86 : 0.72;
      const roughAdd =
        stage === 'pristine' ? 0 : stage === 'scratched' ? 0.08 : stage === 'cracked' ? 0.18 : 0.3;
      sidecarSolidMat.color.copy(triBaseSolidColor).multiplyScalar(mult);
      sidecarMat.color.copy(triBaseSideColor).multiplyScalar(mult);
      sidecarSolidMat.roughness = Math.min(0.88, triBaseSolidRough + roughAdd);
      sidecarMat.roughness = Math.min(0.88, triBaseSideRough + roughAdd);
    };

    applyPaintAndFinish = (look: VehicleCustomLook) => {
      const paintOpt = getPaintOption(look.paintId);
      const finishOpt = getFinishOption(look.finish);
      const paintHex = paintOpt.hex;
      const useStockFinish = paintHex === null && look.finish === 'gloss';

      if (paintHex === null) {
        triBaseSolidColor.copy(stockTriSolidColor);
        triBaseSideColor.copy(stockTriSideColor);
        if (sidecarMat.map !== sidecarLiveryTex) {
          sidecarMat.map = sidecarLiveryTex;
          sidecarMat.needsUpdate = true;
        }
      } else {
        triBaseSolidColor.set(paintHex);
        triBaseSideColor.set(paintHex);
        if (sidecarMat.map !== null) {
          sidecarMat.map = null;
          sidecarMat.needsUpdate = true;
        }
      }

      if (useStockFinish) {
        sidecarSolidMat.metalness = stockTriSolidMetalness;
        triBaseSolidRough = stockTriSolidRoughness;
        sidecarSolidMat.clearcoat = stockTriSolidClearcoat;
        sidecarSolidMat.clearcoatRoughness = stockTriSolidClearcoatRough;
        sidecarMat.metalness = stockTriSideMetalness;
        triBaseSideRough = stockTriSideRoughness;
        sidecarMat.clearcoat = stockTriSideClearcoat;
        sidecarMat.clearcoatRoughness = stockTriSideClearcoatRough;
      } else {
        const ccRough = look.finish === 'matte' ? 0.58 : look.finish === 'metallic' ? 0.08 : 0.06;
        sidecarSolidMat.metalness = finishOpt.metalness;
        triBaseSolidRough = finishOpt.roughness;
        sidecarSolidMat.clearcoat = finishOpt.clearcoat;
        sidecarSolidMat.clearcoatRoughness = ccRough;
        sidecarMat.metalness = finishOpt.metalness;
        triBaseSideRough = finishOpt.roughness;
        sidecarMat.clearcoat = finishOpt.clearcoat;
        sidecarMat.clearcoatRoughness = ccRough;
      }

      setDamageStage?.(currentDamageStage);
    };
    const canopyMat = new THREE.MeshStandardMaterial({
      color: '#bab2a2',
      roughness: 0.62,
      metalness: 0.08,
    });
    const crimsonTrimMat = new THREE.MeshPhysicalMaterial({
      color: '#8f2e24',
      roughness: 0.34,
      metalness: 0.3,
      clearcoat: 0.6,
    });
    const tealTrimMat = new THREE.MeshPhysicalMaterial({
      color: '#1f5b60',
      roughness: 0.32,
      metalness: 0.32,
      clearcoat: 0.6,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: '#c28f32',
      metalness: 0.9,
      roughness: 0.16,
    });
    const motoFrameMat = new THREE.MeshStandardMaterial({
      color: '#1e222a',
      metalness: 0.72,
      roughness: 0.28,
    });
    const engineFinMat = new THREE.MeshStandardMaterial({
      color: '#b4beca',
      metalness: 0.9,
      roughness: 0.22,
    });

    // --- 1. Motorcycle Assembly (-X = -0.56) ---
    const spine = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 1.48, 8), motoFrameMat);
    spine.rotation.x = Math.PI * 0.5;
    spine.position.set(-0.56, 0.34, -0.02);
    root.add(spine);

    const cradle = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 1.15), motoFrameMat);
    cradle.position.set(-0.56, 0.06, -0.05);
    cradle.castShadow = true;
    root.add(cradle);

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

    const headerPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.42, 8), chromeMat);
    headerPipe.position.set(-0.72, 0.12, 0.26);
    headerPipe.rotation.x = 0.88;
    root.add(headerPipe);
    const muffler = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.042, 0.92, 10), chromeMat);
    muffler.rotation.x = Math.PI * 0.5;
    muffler.position.set(-0.75, 0.02, -0.34);
    root.add(muffler);

    for (const fx of [-0.67, -0.45]) {
      const fork = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.025, 0.96, 8), chromeMat);
      fork.position.set(fx, 0.33, 0.75);
      fork.rotation.x = -0.35;
      root.add(fork);
    }
    const tripleClamp = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, 0.12), darkTrimMat);
    tripleClamp.position.set(-0.56, 0.72, 0.61);
    root.add(tripleClamp);

    const frontMudguard = new THREE.Mesh(
      new THREE.CylinderGeometry(0.39, 0.39, 0.2, 14, 1, true, -0.55, 1.35),
      sidecarSolidMat,
    );
    frontMudguard.rotation.z = Math.PI * 0.5;
    frontMudguard.position.set(-0.56, -0.11, 0.92);
    root.add(frontMudguard);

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

    const motoSeat = new THREE.Mesh(new THREE.CapsuleGeometry(0.145, 0.52, 8, 12), rubberMat);
    motoSeat.rotation.x = Math.PI * 0.5;
    motoSeat.scale.set(1.12, 1, 0.64);
    motoSeat.position.set(-0.56, 0.54, -0.42);
    root.add(motoSeat);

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

    // Chrome round motorcycle headlight + soft lens halo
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
    attachHeadlightFlare(root, -0.56, 0.66, 1.01, 0.92, 0.58, glowMaterials, shared.lensFlare, '#FFF1CA');

    if (enableSpotLights) {
      const beamRig = attachVehicleSpotLights(root, [
        { pos: [-0.56, 0.68, 1.08], target: [-0.2, -0.65, 26.0], color: '#ffefc4', distance: 54, angle: 0.54, penumbra: 0.68 },
      ]);
      headlightSpots = beamRig.spots;
      setHeadlightBeam = beamRig.setHeadlightBeam;
    }

    const motoTl = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 0.07), brakeLightsMat);
    motoTl.position.set(-0.56, 0.36, -1.04);
    root.add(motoTl);

    for (const sz of [0.46, -0.18, -0.78]) {
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.64, 8), motoFrameMat);
      strut.rotation.z = Math.PI * 0.5;
      strut.position.set(-0.24, 0.1, sz);
      root.add(strut);
    }

    // --- 2. TODA Sidecar Cabin (+X = 0.34) ---
    const scFloor = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.12, 1.62), darkTrimMat);
    scFloor.position.set(0.34, -0.04, -0.14);
    root.add(scFloor);

    const outerPanel = new THREE.Mesh(
      new THREE.BoxGeometry(0.09, 0.64, 1.6),
      [sidecarMat, interiorMat, sidecarSolidMat, darkTrimMat, sidecarSolidMat, sidecarSolidMat],
    );
    outerPanel.position.set(0.82, 0.32, -0.14);
    outerPanel.castShadow = true;
    root.add(outerPanel);

    // Subtle lower-sill road grit along outer sidecar panel
    const scGrit = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.11, 1.56), roadGritMat);
    scGrit.position.set(0.86, 0.04, -0.14);
    root.add(scGrit);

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

    const noseLower = new THREE.Mesh(
      new THREE.CylinderGeometry(0.51, 0.51, 0.64, 16, 1, false, -Math.PI * 0.5, Math.PI),
      sidecarSolidMat,
    );
    noseLower.position.set(0.34, 0.3, 0.62);
    noseLower.castShadow = true;
    root.add(noseLower);

    const noseCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.51, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5),
      canopyMat,
    );
    noseCap.scale.set(1, 0.28, 1);
    noseCap.position.set(0.34, 0.61, 0.62);
    root.add(noseCap);

    const scBumper = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.032, 8, 18, Math.PI), chromeMat);
    scBumper.rotation.x = Math.PI * 0.5;
    scBumper.position.set(0.34, 0.06, 0.64);
    root.add(scBumper);

    const benchCushion = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.16, 0.54), leatherMat);
    benchCushion.position.set(0.34, 0.24, -0.5);
    root.add(benchCushion);
    const benchBackrest = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.48, 0.14), leatherMat);
    benchBackrest.position.set(0.34, 0.52, -0.78);
    benchBackrest.rotation.x = -0.14;
    root.add(benchBackrest);

    const scFender = new THREE.Mesh(
      new THREE.CylinderGeometry(0.4, 0.4, 0.24, 14, 1, true, -0.65, 1.65),
      chromeMat,
    );
    scFender.rotation.z = Math.PI * 0.5;
    scFender.position.set(0.82, -0.1, -0.86);
    root.add(scFender);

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

    // --- 3. Arched Canopy Roof & Authentic Tri-Tone Valance Trim ---
    const archedRoof = new THREE.Mesh(createTricycleArchedRoofGeometry(), canopyMat);
    archedRoof.position.set(-0.02, 1.18, -0.06);
    archedRoof.castShadow = true;
    root.add(archedRoof);

    const valanceTop = new THREE.Mesh(new THREE.BoxGeometry(1.97, 0.048, 2.15), tealTrimMat);
    valanceTop.position.set(-0.02, 1.245, -0.06);
    root.add(valanceTop);
    const valanceMid = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.042, 2.16), goldMat);
    valanceMid.position.set(-0.02, 1.2, -0.06);
    root.add(valanceMid);
    const valanceLow = new THREE.Mesh(new THREE.BoxGeometry(1.99, 0.046, 2.17), crimsonTrimMat);
    valanceLow.position.set(-0.02, 1.158, -0.06);
    root.add(valanceLow);

    for (const rz of [-0.72, -0.06, 0.6]) {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.022, 0.045), darkTrimMat);
      rib.position.set(-0.02, 1.38, rz);
      root.add(rib);
    }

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

    const scTlBezel = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.16, 0.07), chromeMat);
    scTlBezel.position.set(0.34, 0.36, -0.98);
    root.add(scTlBezel);
    const sideTl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.11, 0.09), brakeLightsMat);
    sideTl.position.set(0.34, 0.36, -0.99);
    root.add(sideTl);

    const scPlate = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.11, 0.03), plateMat);
    scPlate.position.set(0.34, 0.16, -0.985);
    root.add(scPlate);

    for (let i = 0; i < spec.wheels.length; i++) {
      const wSpec = spec.wheels[i];
      const w = makeSpokedMotoWheelMesh(spec.wheelRadius, spec.wheelWidth, shared);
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
    // --- Coastal GT Sports Car: Ultra-Max Clearcoat Metallic Fastback Coupe ---
    const colorHex =
      COUPE_METALLIC_PALETTE[colorIndex % COUPE_METALLIC_PALETTE.length] ?? SPORTS_CAR_PALETTES[0];
    const caliperHex = COUPE_CALIPER_PALETTE[colorIndex % COUPE_CALIPER_PALETTE.length];

    // Deep glossy automotive metallic clearcoat paint (MeshPhysicalMaterial)
    const paintMat = new THREE.MeshPhysicalMaterial({
      color: colorHex,
      metalness: 0.74,
      roughness: 0.15,
      clearcoat: 1.0,
      clearcoatRoughness: 0.055,
      reflectivity: 0.96,
    });
    // Woven glossy clearcoated 2x2 twill carbon fiber
    const carbonMat = new THREE.MeshPhysicalMaterial({
      color: shared.carbonAlbedo ? '#ffffff' : '#1b1f26',
      map: shared.carbonAlbedo ?? undefined,
      bumpMap: shared.carbonBump ?? undefined,
      bumpScale: 0.008,
      metalness: 0.35,
      roughness: 0.28,
      clearcoat: 0.85,
      clearcoatRoughness: 0.1,
    });
    const caliperMat = new THREE.MeshPhysicalMaterial({
      color: caliperHex,
      metalness: 0.58,
      roughness: 0.2,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
    });
    const coupeGlassMat = new THREE.MeshPhysicalMaterial({
      color: '#060d15',
      metalness: 0.16,
      roughness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.025,
      reflectivity: 1.0,
      transparent: true,
      opacity: 0.72,
    });
    const smokedFasciaMat = new THREE.MeshPhysicalMaterial({
      color: '#0d1015',
      metalness: 0.65,
      roughness: 0.12,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
    });
    const crimsonAccentMat = new THREE.MeshStandardMaterial({
      color: '#e11d2e',
      emissive: new THREE.Color('#ff1828'),
      emissiveIntensity: 2.15,
      roughness: 0.12,
    });

    // 1. Sculpted Lower Fastback Body Shell
    const lowerChassis = new THREE.Mesh(createCoupeLowerChassisGeometry(), paintMat);
    lowerChassis.castShadow = true;
    lowerChassis.receiveShadow = true;
    root.add(lowerChassis);

    // Recessed dark hood aero extractor vents & subtle center hood crease
    for (const vx of [-0.36, 0.36]) {
      const hoodVent = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.025, 0.44), carbonMat);
      hoodVent.position.set(vx, 0.4, 1.32);
      hoodVent.rotation.x = 0.09;
      root.add(hoodVent);
    }

    // Muscular sculpted front & rear fender haunches, recessed doors, calipers & carbon skirts
    for (const sx of [-1, 1]) {
      for (const wz of [1.42, -1.42]) {
        const archFlare = new THREE.Mesh(
          new THREE.TorusGeometry(0.45, 0.088, 16, 30, Math.PI),
          paintMat,
        );
        archFlare.rotation.y = Math.PI * 0.5;
        archFlare.position.set(sx * 0.94, -0.05, wz);
        archFlare.castShadow = true;
        root.add(archFlare);

        const liner = new THREE.Mesh(
          new THREE.CylinderGeometry(0.43, 0.43, 0.3, 14, 1, true, 0, Math.PI),
          rubberMat,
        );
        liner.rotation.z = Math.PI * 0.5;
        liner.position.set(sx * 0.85, -0.06, wz);
        root.add(liner);

        // Multi-piston Brembo-style GT brake caliper clearly visible behind the 10-spoke alloy rim
        const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.24, 0.15), caliperMat);
        caliper.position.set(sx * 0.93, -0.07, wz + (wz > 0 ? -0.15 : 0.15));
        root.add(caliper);
        const caliperCap = new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.06, 0.11), darkTrimMat);
        caliperCap.position.set(sx * 0.935, -0.07, wz + (wz > 0 ? -0.15 : 0.15));
        root.add(caliperCap);
      }

      const doorUpper = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.36, 1.82), paintMat);
      doorUpper.position.set(sx * 0.86, 0.32, -0.06);
      doorUpper.castShadow = true;
      root.add(doorUpper);

      // Flush metallic door handle
      const doorHandle = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.038, 0.18), chromeMat);
      doorHandle.position.set(sx * 0.945, 0.38, -0.28);
      root.add(doorHandle);

      const sideSkirt = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.095, 2.04), carbonMat);
      sideSkirt.position.set(sx * 0.92, -0.08, 0.0);
      root.add(sideSkirt);

      // Subtle lower rocker road-grit lip beneath carbon skirt
      const skirtGrit = new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.032, 1.98), roadGritMat);
      skirtGrit.position.set(sx * 0.92, -0.13, 0.0);
      root.add(skirtGrit);

      const sideVent = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.24, 0.48), carbonMat);
      sideVent.position.set(sx * 0.94, 0.24, -0.62);
      sideVent.rotation.y = sx * 0.08;
      root.add(sideVent);
      const ventBlade = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.04, 0.42), paintMat);
      ventBlade.position.set(sx * 0.95, 0.24, -0.62);
      root.add(ventBlade);

      const mirrorStalk = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.04, 0.06), carbonMat);
      mirrorStalk.position.set(sx * 0.96, 0.56, 0.56);
      root.add(mirrorStalk);
      const mirrorCap = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.1, 6, 8), paintMat);
      mirrorCap.rotation.z = Math.PI * 0.5;
      mirrorCap.position.set(sx * 1.06, 0.58, 0.54);
      root.add(mirrorCap);
    }

    // 2. Detailed Recessed Interior Cabin (visible through reflective tinted glass)
    const consoleTunnel = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.24, 1.38), interiorMat);
    consoleTunnel.position.set(0, 0.26, -0.08);
    root.add(consoleTunnel);

    // Metallic gear shifter & console trim
    const shifter = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.12, 8), chromeMat);
    shifter.position.set(0, 0.42, 0.08);
    root.add(shifter);

    const dashCowl = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.22, 0.44), interiorMat);
    dashCowl.position.set(0, 0.44, 0.56);
    root.add(dashCowl);

    const digitalCluster = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.09, 0.04), gaugeGlowMat);
    digitalCluster.position.set(0.38, 0.52, 0.36);
    root.add(digitalCluster);
    const infotainment = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.11, 0.04), gaugeGlowMat);
    infotainment.position.set(0, 0.48, 0.35);
    root.add(infotainment);

    // 3-spoke sport steering wheel with metallic hub
    const gtWheel = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.022, 8, 18), rubberMat);
    gtWheel.position.set(0.38, 0.5, 0.28);
    gtWheel.rotation.x = 0.42;
    root.add(gtWheel);
    const gtWheelHub = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.03, 10), chromeMat);
    gtWheelHub.rotation.x = Math.PI * 0.5 + 0.42;
    gtWheelHub.position.set(0.38, 0.5, 0.28);
    root.add(gtWheelHub);

    // Interior rear-view mirror
    const rearViewMirror = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.055, 0.035), darkTrimMat);
    rearViewMirror.position.set(0, 0.74, 0.28);
    root.add(rearViewMirror);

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

    // 3. Smooth Lowered Fastback Carbon Roof, Flush Swept Pillars & Reflective Tinted Glass
    const roofCap = new THREE.Mesh(createCoupeRoofCapGeometry(), carbonMat);
    roofCap.position.set(0, 0.785, 0);
    roofCap.castShadow = true;
    root.add(roofCap);

    for (const sx of [-1, 1] as const) {
      // Exact flush A-pillar connecting front windshield cowl cleanly into roof front corner
      const aPillar = makeAlignedPillar(
        new THREE.Vector3(sx * 0.81, 0.41, 0.84),
        new THREE.Vector3(sx * 0.61, 0.835, 0.16),
        0.068,
        0.058,
        paintMat,
      );
      aPillar.castShadow = true;
      root.add(aPillar);

      // Flush dark B-pillar tucked cleanly between door shoulder and roof edge
      const bPillar = makeAlignedPillar(
        new THREE.Vector3(sx * 0.78, 0.44, -0.44),
        new THREE.Vector3(sx * 0.625, 0.835, -0.44),
        0.052,
        0.062,
        carbonMat,
      );
      root.add(bPillar);

      // Sculpted flush fastback C-pillar sail panel blending seamlessly from roof into rear fender deck
      const sailPanel = new THREE.Mesh(createCoupeSailPanelGeometry(sx), paintMat);
      sailPanel.castShadow = true;
      sailPanel.receiveShadow = true;
      root.add(sailPanel);

      // Smoked side window glass angled flush with A/B/C pillars
      const sideWindow = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.36, 1.18), coupeGlassMat);
      sideWindow.position.set(sx * 0.705, 0.635, -0.24);
      sideWindow.rotation.z = sx * 0.34;
      root.add(sideWindow);
    }

    // Flush raked smoked windshield & fastback rear glass nestled cleanly between sail panels
    const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.032, 0.86), coupeGlassMat);
    windshield.position.set(0, 0.625, 0.51);
    windshield.rotation.x = 0.54;
    root.add(windshield);

    const crackTex = getSharedCrackedGlassTexture();
    const crackGeo = new THREE.PlaneGeometry(1.22, 0.82);
    crackGeo.rotateX(-Math.PI * 0.5);
    const crackMat = new THREE.MeshBasicMaterial({
      color: '#e8f7ff',
      map: crackTex ?? undefined,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const crackMesh = new THREE.Mesh(crackGeo, crackMat);
    crackMesh.position.set(0, 0.625 + Math.cos(0.54) * 0.022, 0.51 + Math.sin(0.54) * 0.022);
    crackMesh.rotation.x = 0.54;
    crackMesh.visible = false;
    crackMesh.renderOrder = 3;
    root.add(crackMesh);

    const stockPaintColor = new THREE.Color(colorHex);
    const stockPaintMetalness = paintMat.metalness;
    const stockPaintRoughness = paintMat.roughness;
    const stockPaintClearcoat = paintMat.clearcoat;
    const stockPaintClearcoatRough = paintMat.clearcoatRoughness;

    const basePaintColor = paintMat.color.clone();
    let basePaintRough = paintMat.roughness;
    let baseClearcoatRough = paintMat.clearcoatRoughness;
    setDamageStage = (stage: DamageStage) => {
      currentDamageStage = stage;
      if (stage === 'pristine') {
        crackMesh.visible = false;
        crackMat.opacity = 0;
        paintMat.color.copy(basePaintColor);
        paintMat.roughness = basePaintRough;
        paintMat.clearcoatRoughness = baseClearcoatRough;
      } else if (stage === 'scratched') {
        crackMesh.visible = false;
        crackMat.opacity = 0;
        paintMat.color.copy(basePaintColor).multiplyScalar(0.95);
        paintMat.roughness = Math.min(0.6, basePaintRough + 0.09);
        paintMat.clearcoatRoughness = Math.min(0.35, baseClearcoatRough + 0.06);
      } else if (stage === 'cracked') {
        crackMesh.visible = true;
        crackMat.opacity = 0.64;
        paintMat.color.copy(basePaintColor).multiplyScalar(0.86);
        paintMat.roughness = Math.min(0.72, basePaintRough + 0.2);
        paintMat.clearcoatRoughness = Math.min(0.5, baseClearcoatRough + 0.14);
      } else {
        crackMesh.visible = true;
        crackMat.opacity = 0.92;
        paintMat.color.copy(basePaintColor).multiplyScalar(0.72);
        paintMat.roughness = Math.min(0.85, basePaintRough + 0.34);
        paintMat.clearcoatRoughness = Math.min(0.7, baseClearcoatRough + 0.26);
      }
    };
    applyPaintAndFinish = (look: VehicleCustomLook) => {
      const paintOpt = getPaintOption(look.paintId);
      const finishOpt = getFinishOption(look.finish);
      const paintHex = paintOpt.hex;
      const useStockFinish = paintHex === null && look.finish === 'gloss';

      if (paintHex === null) {
        basePaintColor.copy(stockPaintColor);
      } else {
        basePaintColor.set(paintHex);
      }

      if (useStockFinish) {
        paintMat.metalness = stockPaintMetalness;
        basePaintRough = stockPaintRoughness;
        paintMat.clearcoat = stockPaintClearcoat;
        baseClearcoatRough = stockPaintClearcoatRough;
      } else {
        const ccRough = look.finish === 'matte' ? 0.58 : look.finish === 'metallic' ? 0.08 : 0.06;
        paintMat.metalness = finishOpt.metalness;
        basePaintRough = finishOpt.roughness;
        paintMat.clearcoat = finishOpt.clearcoat;
        baseClearcoatRough = ccRough;
      }

      setDamageStage?.(currentDamageStage);
    };

    const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.032, 1.1), coupeGlassMat);
    rearGlass.position.set(0, 0.635, -1.41);
    rearGlass.rotation.x = -0.39;
    root.add(rearGlass);

    // 4. Front Carbon Splitter, Slatted Intake Grille, Chrome GT Emblem, Rear Diffuser & Quad Chrome Exhausts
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
    // Horizontal chrome/dark grille bars & front nose badge
    for (const gy of [-0.02, 0.05]) {
      const gBar = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.018, 0.04), darkTrimMat);
      gBar.position.set(0, gy, 2.27);
      root.add(gBar);
    }
    const frontBadge = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.025, 12), chromeMat);
    frontBadge.rotation.x = Math.PI * 0.5 - 0.15;
    frontBadge.position.set(0, 0.24, 2.23);
    root.add(frontBadge);

    // Sculpted rear diffuser with vertical aero strakes
    const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.18, 0.38), carbonMat);
    diffuser.position.set(0, -0.05, -2.12);
    root.add(diffuser);
    for (const fx of [-0.32, -0.11, 0.11, 0.32]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.18, 0.32), carbonMat);
      fin.position.set(fx, -0.06, -2.18);
      root.add(fin);
    }

    // Rear license plate mounted cleanly on lower rear fascia above carbon diffuser
    const rearPlate = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.13, 0.03), plateMat);
    rearPlate.position.set(0, 0.095, -2.295);
    root.add(rearPlate);

    // Quad mirror-chrome exhaust tips
    for (const sx of [-0.66, -0.5, 0.5, 0.66]) {
      const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.28, 14), chromeMat);
      exhaust.rotation.x = Math.PI * 0.5;
      exhaust.position.set(sx, -0.05, -2.26);
      root.add(exhaust);
      const bore = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.03, 10), rubberMat);
      bore.rotation.x = Math.PI * 0.5;
      bore.position.set(sx, -0.05, -2.39);
      root.add(bore);
    }

    // 5. Sculpted Rear Carbon GT Wing with Swan-Neck Struts & Painted Endplates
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

    // 6. Sharp Xenon LED Headlights + Soft Anamorphic Lens Halos + Real Twin SpotLights
    for (const sx of [-1, 1]) {
      const hlPod = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.14, 0.24), carbonMat);
      hlPod.position.set(sx * 0.68, 0.23, 2.13);
      hlPod.rotation.y = sx * -0.22;
      root.add(hlPod);

      const drl = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.048, 0.16), headLightsMat);
      drl.position.set(sx * 0.68, 0.26, 2.19);
      drl.rotation.y = sx * -0.22;
      root.add(drl);

      const proj = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.065, 0.14), headLightsMat);
      proj.position.set(sx * 0.62, 0.21, 2.2);
      proj.rotation.y = sx * -0.22;
      root.add(proj);

      attachHeadlightFlare(
        root,
        sx * 0.68,
        0.24,
        2.28,
        1.15,
        0.64,
        glowMaterials,
        shared.lensFlare,
        '#F0F7FF',
      );
    }

    if (enableSpotLights) {
      // Single centered primary shadow-capable Xenon low-beam SpotLight aimed 28m down-road
      // Casts long dramatic headlight pools & moving vehicle/pole/palm shadows across wet asphalt without gantry blowout
      const beamRig = attachVehicleSpotLights(root, [
        { pos: [0, 0.58, 2.38], target: [0, -0.75, 28.5], color: '#f2f7ff', distance: 62, angle: 0.55, penumbra: 0.66 },
      ]);
      headlightSpots = beamRig.spots;
      setHeadlightBeam = beamRig.setHeadlightBeam;
    }

    // Sleek Recessed Smoked-Housing Twin LED Light-Blade Rear Fascia
    // Positioned cleanly proud of the beveled rear tail (-2.265) so zero body mesh occludes the optics!
    const tailHousing = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.19, 0.08), smokedFasciaMat);
    tailHousing.position.set(0, 0.275, -2.265);
    root.add(tailHousing);

    // Deep dark recessed optical channel inside the gloss-black surround
    const tailRecess = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.135, 0.03), rubberMat);
    tailRecess.position.set(0, 0.275, -2.295);
    root.add(tailRecess);

    // Razor-sharp continuous upper LED hairline signature across the smoked fascia
    const tailHairline = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.016, 0.024), crimsonAccentMat);
    tailHairline.position.set(0, 0.324, -2.312);
    root.add(tailHairline);

    // Crisp twin parallel ruby LED light blades + outer wraparound C-hooks inside left & right pods
    for (const sx of [-1, 1] as const) {
      const upperBlade = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.026, 0.028), brakeLightsMat);
      upperBlade.position.set(sx * 0.62, 0.292, -2.314);
      root.add(upperBlade);

      const lowerBlade = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.024, 0.028), brakeLightsMat);
      lowerBlade.position.set(sx * 0.65, 0.244, -2.314);
      root.add(lowerBlade);

      const outerHook = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.096, 0.03), crimsonAccentMat);
      outerHook.position.set(sx * 0.855, 0.276, -2.312);
      root.add(outerHook);
    }

    // Center metallic GT emblem & subtle chrome bar between twin tail-lamp pods
    const centerBar = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.014, 0.02), chromeMat);
    centerBar.position.set(0, 0.268, -2.308);
    root.add(centerBar);
    const rearBadge = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.044, 0.028), chromeMat);
    rearBadge.position.set(0, 0.268, -2.314);
    root.add(rearBadge);

    for (let i = 0; i < spec.wheels.length; i++) {
      const wSpec = spec.wheels[i];
      const w = makeSportsAlloyWheelMesh(spec.wheelRadius, spec.wheelWidth, caliperHex, shared);
      w.position.set(
        wSpec.x,
        wSpec.y - spec.suspensionRestLength * 0.45 + spec.wheelRadius * 0.48,
        wSpec.z,
      );
      root.add(w);
      wheels.push(w);
    }
  }

  // --- Phase 2: Authentic Philippine National Police (PNP) Patrol Cruiser overlay ---
  if (type === 'police') {
    const pnpNavyMat = new THREE.MeshPhysicalMaterial({
      color: '#11254a',
      metalness: 0.72,
      roughness: 0.22,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
    });
    const pnpWhiteMat = new THREE.MeshPhysicalMaterial({
      color: '#eceff4',
      metalness: 0.25,
      roughness: 0.2,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
    });
    const pushBarMat = new THREE.MeshStandardMaterial({
      color: '#1b1f26',
      metalness: 0.65,
      roughness: 0.42,
    });
    const sirenRedMat = new THREE.MeshStandardMaterial({
      color: '#7f1d1d',
      emissive: new THREE.Color('#ff1a2c'),
      emissiveIntensity: 0.25,
      roughness: 0.12,
    });
    const sirenBlueMat = new THREE.MeshStandardMaterial({
      color: '#1e3a8a',
      emissive: new THREE.Color('#1d8cff'),
      emissiveIntensity: 0.25,
      roughness: 0.12,
    });

    const roofPlate = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.08, 1.56), pnpWhiteMat);
    roofPlate.position.set(0, 0.96, -0.18);
    root.add(roofPlate);
    for (const sx of [-1.02, 1.02]) {
      const doorStripe = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.34, 2.05), pnpNavyMat);
      doorStripe.position.set(sx, 0.28, 0.0);
      root.add(doorStripe);
      const goldPin = new THREE.Mesh(
        new THREE.BoxGeometry(0.07, 0.06, 2.08),
        new THREE.MeshStandardMaterial({ color: '#d8a855', metalness: 0.85, roughness: 0.25 }),
      );
      goldPin.position.set(sx, 0.46, 0.0);
      root.add(goldPin);
    }

    const bullBarMain = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.12, 0.16), pushBarMat);
    bullBarMain.position.set(0, 0.38, 2.36);
    root.add(bullBarMain);
    const bullBarLow = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.12, 0.16), pushBarMat);
    bullBarLow.position.set(0, 0.12, 2.38);
    root.add(bullBarLow);
    for (const sx of [-0.52, 0.52]) {
      const upright = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.56, 0.18), pushBarMat);
      upright.position.set(sx, 0.24, 2.36);
      root.add(upright);
    }

    const barMount = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.09, 0.28), pushBarMat);
    barMount.position.set(0, 1.04, -0.05);
    root.add(barMount);
    const redPod = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.14, 0.24), sirenRedMat);
    redPod.position.set(-0.34, 1.11, -0.05);
    root.add(redPod);
    const bluePod = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.14, 0.24), sirenBlueMat);
    bluePod.position.set(0.34, 1.11, -0.05);
    root.add(bluePod);

    setSirenState = (active: boolean, phase: number) => {
      if (!active) {
        sirenRedMat.emissiveIntensity = 0.2;
        sirenBlueMat.emissiveIntensity = 0.2;
        return;
      }
      const flashRed = Math.sin(phase * 14) > 0;
      sirenRedMat.emissiveIntensity = flashRed ? 5.2 : 0.22;
      sirenBlueMat.emissiveIntensity = flashRed ? 0.22 : 5.2;
    };
  }

  bindHeadlightGlowController(headLightsMat, glowMaterials);

  const applyCustomLook = (look: VehicleCustomLook): void => {
    applyPaintAndFinish?.(look);
    const glowOpt = getUnderglowOption(look.underglow);
    if (glowOpt.hex) {
      underglowMat.color.set(glowOpt.hex);
      underglowActive = true;
      setUnderglowNightFactor(lastUnderglowNightFactor);
    } else {
      underglowActive = false;
      underglowMesh.visible = false;
      underglowMat.opacity = 0;
    }
  };

  return {
    root,
    wheels,
    brakeLightsMat,
    headLightsMat,
    headlightSpot: headlightSpots?.[0],
    headlightSpots,
    setHeadlightBeam,
    setSirenState,
    setDamageStage,
    applyCustomLook,
    setUnderglowNightFactor,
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
      if (headlightSpots) {
        for (const sp of headlightSpots) {
          sp.shadow.map?.dispose();
        }
      }
    },
  };
}
