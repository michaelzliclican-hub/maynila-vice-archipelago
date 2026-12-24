import * as THREE from 'three';
import type { CityLayout } from '@/world/CityLayout';

export interface RepairBaySpec {
  id: string;
  label: string;
  x: number;
  z: number;
  y: number;
  radius: number;
}

export interface RepairBayBlip {
  id: string;
  x: number;
  z: number;
  yaw: number;
  kind: 'repair';
  color: string;
  label: string;
}

/**
 * Verified Auto-Repair Service Bay locations matching Phase 4 gameplay zones.
 */
export const AMBIENT_REPAIR_BAYS: ReadonlyArray<RepairBaySpec> = [
  {
    id: 'repair-baywalk',
    label: 'Roxas Baywalk Auto Service',
    x: -124,
    z: 18,
    y: 0.095,
    radius: 6.5,
  },
  {
    id: 'repair-poblacion',
    label: 'Poblacion Heritage Talyer',
    x: 26,
    z: 78,
    y: 0.155,
    radius: 6.5,
  },
];

interface BuntingLineSpec {
  x1: number;
  y1: number;
  z1: number;
  x2: number;
  y2: number;
  z2: number;
  sag: number;
  flags: number;
}

interface FlagInstanceData {
  x: number;
  y: number;
  z: number;
  lineYaw: number;
  phase: number;
}

interface SteamWispData {
  sprite: THREE.Sprite | null;
  baseX: number;
  baseY: number;
  baseZ: number;
  phase: number;
  riseSpeed: number;
  driftX: number;
  driftZ: number;
  cycle: number;
}

interface RepairBayVisual {
  chevronRing: THREE.Group;
  ringMat: THREE.MeshStandardMaterial;
  crossMat: THREE.MeshStandardMaterial;
  phase: number;
}

const FLAG_PALETTE = [
  '#e11d48', // fiesta crimson
  '#f59e0b', // golden marigold
  '#0ea5e9', // bay cyan
  '#10b981', // tropical emerald
  '#f97316', // sunset orange
  '#eab308', // sunlit yellow
];

const STEAM_WISP_COUNT = 12;

const STEAM_SOURCES: ReadonlyArray<{ x: number; y: number; z: number }> = [
  // Roxas Baywalk street-food carts (PROM_Y 0.345 + counter ~1.35)
  { x: -157.9, y: 1.72, z: -26 },
  { x: -155.1, y: 1.72, z: 36 },
  { x: -157.9, y: 1.72, z: 76 },
  // Poblacion Market stalls (plaza y 0.14 + counter ~1.5)
  { x: 6, y: 1.68, z: 20 },
  { x: 26, y: 1.68, z: 60 },
  { x: 36, y: 1.68, z: 20 },
];

function createSoftSteamTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const grad = ctx.createRadialGradient(
    size * 0.5,
    size * 0.5,
    size * 0.04,
    size * 0.5,
    size * 0.5,
    size * 0.48,
  );
  grad.addColorStop(0, 'rgba(248, 244, 236, 0.72)');
  grad.addColorStop(0.45, 'rgba(242, 238, 230, 0.34)');
  grad.addColorStop(1, 'rgba(242, 238, 230, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildBuntingLines(layout?: CityLayout): BuntingLineSpec[] {
  const lines: BuntingLineSpec[] = [
    // Poblacion Market plaza festoon bunting
    { x1: -10, y1: 6.9, z1: 20, x2: -10, y2: 6.9, z2: 60, sag: 0.9, flags: 10 },
    { x1: 20, y1: 6.9, z1: 20, x2: 20, y2: 6.9, z2: 60, sag: 0.9, flags: 10 },
    { x1: 50, y1: 6.9, z1: 20, x2: 50, y2: 6.9, z2: 60, sag: 0.9, flags: 10 },
    { x1: -8, y1: 5.4, z1: 23.5, x2: 48, y2: 5.4, z2: 23.5, sag: 0.75, flags: 12 },
    { x1: -8, y1: 5.4, z1: 56.5, x2: 48, y2: 5.4, z2: 56.5, sag: 0.75, flags: 12 },
  ];

  // Sunset Pier entrance festive fiesta bunting
  const pierMaxX = layout?.pier?.maxX ?? -174;
  const pierMinZ = layout?.pier?.minZ ?? -16;
  const pierMaxZ = layout?.pier?.maxZ ?? 16;
  lines.push(
    {
      x1: pierMaxX - 1.5,
      y1: 5.8,
      z1: pierMinZ + 2.2,
      x2: pierMaxX - 1.5,
      y2: 5.8,
      z2: pierMaxZ - 2.2,
      sag: 0.85,
      flags: 10,
    },
    {
      x1: pierMaxX - 12.5,
      y1: 5.6,
      z1: pierMinZ + 2.2,
      x2: pierMaxX - 12.5,
      y2: 5.6,
      z2: pierMaxZ - 2.2,
      sag: 0.8,
      flags: 10,
    },
  );

  return lines;
}

/**
 * Lightweight ambient environmental props & service bay visuals.
 * Fully headless-safe when `scene === null` (for Node/Vitest tests).
 */
export class AmbientPropsSystem {
  private readonly scene: THREE.Scene | null;
  private readonly group = new THREE.Group();
  private readonly geos: THREE.BufferGeometry[] = [];
  private readonly mats: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];

  private readonly flags: FlagInstanceData[] = [];
  private flagMesh: THREE.InstancedMesh | null = null;
  private readonly steamWisps: SteamWispData[] = [];
  private readonly repairVisuals: RepairBayVisual[] = [];

  // Reusable scratch objects to keep update() strictly allocation-free
  private readonly dummyMat = new THREE.Matrix4();
  private readonly dummyPos = new THREE.Vector3();
  private readonly dummyQuat = new THREE.Quaternion();
  private readonly dummyEuler = new THREE.Euler();
  private readonly dummyScale = new THREE.Vector3(1, 1, 1);

  constructor(scene: THREE.Scene | null, layout?: CityLayout) {
    this.scene = scene;

    // 1. Precompute bunting flag transforms & counts (headless-safe)
    const buntingLines = buildBuntingLines(layout);
    for (let li = 0; li < buntingLines.length; li++) {
      const line = buntingLines[li];
      const dx = line.x2 - line.x1;
      const dz = line.z2 - line.z1;
      const lineYaw = Math.atan2(dx, dz) + Math.PI * 0.5;
      for (let fi = 0; fi < line.flags; fi++) {
        const t = (fi + 0.5) / line.flags;
        const x = line.x1 + dx * t;
        const z = line.z1 + dz * t;
        const sagOffset = 4 * line.sag * t * (1 - t);
        const y = line.y1 + (line.y2 - line.y1) * t - sagOffset;
        this.flags.push({
          x,
          y,
          z,
          lineYaw,
          phase: li * 1.13 + fi * 0.47,
        });
      }
    }

    // 2. Precompute ultra-lean steam wisp descriptors (~12 total)
    for (let i = 0; i < STEAM_WISP_COUNT; i++) {
      const src = STEAM_SOURCES[i % STEAM_SOURCES.length];
      const pairIdx = Math.floor(i / STEAM_SOURCES.length);
      this.steamWisps.push({
        sprite: null,
        baseX: src.x,
        baseY: src.y,
        baseZ: src.z,
        phase: pairIdx * 0.5 + (i % STEAM_SOURCES.length) * 0.17,
        riseSpeed: 0.42 + (i % 3) * 0.08,
        driftX: -0.18 + (i % 4) * 0.05,
        driftZ: 0.08 - (i % 3) * 0.07,
        cycle: 3.1 + (i % 3) * 0.45,
      });
    }

    if (!scene) {
      return;
    }

    this.group.name = 'ambient-props-system';

    // Build bunting pennant geometry (ShapeGeometry triangle with valid normals for WebGPU MRT)
    const pennantShape = new THREE.Shape();
    pennantShape.moveTo(-0.24, 0);
    pennantShape.lineTo(0.24, 0);
    pennantShape.lineTo(0, -0.56);
    pennantShape.closePath();
    const pennantGeo = new THREE.ShapeGeometry(pennantShape);
    pennantGeo.computeVertexNormals();
    this.geos.push(pennantGeo);

    const pennantMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.72,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    this.mats.push(pennantMat);

    const flagMesh = new THREE.InstancedMesh(pennantGeo, pennantMat, this.flags.length);
    flagMesh.frustumCulled = false;
    const color = new THREE.Color();
    for (let i = 0; i < this.flags.length; i++) {
      color.set(FLAG_PALETTE[i % FLAG_PALETTE.length]);
      flagMesh.setColorAt(i, color);
    }
    if (flagMesh.instanceColor) flagMesh.instanceColor.needsUpdate = true;
    this.flagMesh = flagMesh;
    this.group.add(flagMesh);

    // Thin overhead cords (CylinderGeometry with valid vertex normals instead of THREE.Line)
    const cordSegGeo = new THREE.CylinderGeometry(0.022, 0.022, 1, 5);
    cordSegGeo.rotateX(Math.PI * 0.5);
    const cordMat = new THREE.MeshStandardMaterial({ color: '#27272a', roughness: 0.85, metalness: 0.25 });
    this.geos.push(cordSegGeo);
    this.mats.push(cordMat);

    const segsPerLine = 6;
    const cordMesh = new THREE.InstancedMesh(cordSegGeo, cordMat, buntingLines.length * segsPerLine);
    const pA = new THREE.Vector3();
    const pB = new THREE.Vector3();
    const mid = new THREE.Vector3();
    const dir = new THREE.Vector3();
    const zAxis = new THREE.Vector3(0, 0, 1);
    let cordIdx = 0;
    for (const line of buntingLines) {
      for (let s = 0; s < segsPerLine; s++) {
        const t0 = s / segsPerLine;
        const t1 = (s + 1) / segsPerLine;
        pA.set(
          line.x1 + (line.x2 - line.x1) * t0,
          line.y1 + (line.y2 - line.y1) * t0 - 4 * line.sag * t0 * (1 - t0),
          line.z1 + (line.z2 - line.z1) * t0,
        );
        pB.set(
          line.x1 + (line.x2 - line.x1) * t1,
          line.y1 + (line.y2 - line.y1) * t1 - 4 * line.sag * t1 * (1 - t1),
          line.z1 + (line.z2 - line.z1) * t1,
        );
        const len = pA.distanceTo(pB);
        mid.addVectors(pA, pB).multiplyScalar(0.5);
        dir.subVectors(pB, pA).normalize();
        this.dummyQuat.setFromUnitVectors(zAxis, dir);
        this.dummyScale.set(1, 1, Math.max(0.01, len));
        this.dummyMat.compose(mid, this.dummyQuat, this.dummyScale);
        cordMesh.setMatrixAt(cordIdx++, this.dummyMat);
      }
    }
    cordMesh.instanceMatrix.needsUpdate = true;
    this.group.add(cordMesh);

    // 2. Street-food cart steam sprites
    const steamTex = createSoftSteamTexture();
    if (steamTex) {
      this.textures.push(steamTex);
      for (const wisp of this.steamWisps) {
        const mat = new THREE.SpriteMaterial({
          map: steamTex,
          color: '#f5f0e6',
          transparent: true,
          opacity: 0.32,
          depthWrite: false,
        });
        this.mats.push(mat);
        const sprite = new THREE.Sprite(mat);
        sprite.position.set(wisp.baseX, wisp.baseY, wisp.baseZ);
        sprite.scale.set(0.9, 0.9, 1);
        wisp.sprite = sprite;
        this.group.add(sprite);
      }
    }

    // 3. Auto-Repair Service Bay ground markers (emerald glowing ring + rotating chevrons)
    const chevronBarGeo = new THREE.BoxGeometry(1.15, 0.06, 0.22);
    const crossBarGeo = new THREE.BoxGeometry(2.1, 0.035, 0.56);
    this.geos.push(chevronBarGeo, crossBarGeo);

    for (let bi = 0; bi < AMBIENT_REPAIR_BAYS.length; bi++) {
      const bay = AMBIENT_REPAIR_BAYS[bi];
      const bayGroup = new THREE.Group();
      bayGroup.position.set(bay.x, bay.y, bay.z);

      const torusGeo = new THREE.TorusGeometry(bay.radius, 0.19, 8, 44);
      torusGeo.rotateX(Math.PI * 0.5);
      this.geos.push(torusGeo);

      const ringMat = new THREE.MeshStandardMaterial({
        color: '#10b981',
        emissive: '#059669',
        emissiveIntensity: 1.8,
        roughness: 0.3,
        metalness: 0.1,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
      });
      this.mats.push(ringMat);

      const ringMesh = new THREE.Mesh(torusGeo, ringMat);
      bayGroup.add(ringMesh);

      const innerRingGeo = new THREE.RingGeometry(bay.radius - 0.95, bay.radius - 0.28, 44);
      innerRingGeo.rotateX(-Math.PI * 0.5);
      this.geos.push(innerRingGeo);
      const innerMat = new THREE.MeshStandardMaterial({
        color: '#34d399',
        emissive: '#10b981',
        emissiveIntensity: 0.9,
        roughness: 0.4,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      this.mats.push(innerMat);
      const innerMesh = new THREE.Mesh(innerRingGeo, innerMat);
      innerMesh.position.y = -0.008;
      bayGroup.add(innerMesh);

      // Rotating 4-corner chevrons
      const chevronRing = new THREE.Group();
      chevronRing.position.y = 0.04;
      for (let c = 0; c < 4; c++) {
        const angle = (c * Math.PI) / 2 + Math.PI * 0.25;
        const corner = new THREE.Group();
        corner.position.set(
          Math.cos(angle) * (bay.radius - 0.42),
          0,
          Math.sin(angle) * (bay.radius - 0.42),
        );
        corner.rotation.y = -angle;
        const barA = new THREE.Mesh(chevronBarGeo, ringMat);
        barA.position.set(-0.38, 0, -0.32);
        barA.rotation.y = Math.PI * 0.25;
        const barB = new THREE.Mesh(chevronBarGeo, ringMat);
        barB.position.set(-0.38, 0, 0.32);
        barB.rotation.y = -Math.PI * 0.25;
        corner.add(barA, barB);
        chevronRing.add(corner);
      }
      bayGroup.add(chevronRing);

      // Central emerald repair '+' emblem
      const crossMat = new THREE.MeshStandardMaterial({
        color: '#6ee7b7',
        emissive: '#10b981',
        emissiveIntensity: 1.5,
        roughness: 0.35,
        transparent: true,
        opacity: 0.56,
        depthWrite: false,
      });
      this.mats.push(crossMat);
      const barH = new THREE.Mesh(crossBarGeo, crossMat);
      barH.position.y = 0.015;
      const barV = new THREE.Mesh(crossBarGeo, crossMat);
      barV.position.y = 0.015;
      barV.rotation.y = Math.PI * 0.5;
      bayGroup.add(barH, barV);

      this.repairVisuals.push({
        chevronRing,
        ringMat,
        crossMat,
        phase: bi * 1.4,
      });
      this.group.add(bayGroup);
    }

    // Apply initial pose so frame 0 looks lively immediately
    this.update(0, 0, 0);
    scene.add(this.group);
  }

  getFlagCount(): number {
    return this.flags.length;
  }

  getSteamCount(): number {
    return this.steamWisps.length;
  }

  getRepairBayBlips(): RepairBayBlip[] {
    return AMBIENT_REPAIR_BAYS.map((bay) => ({
      id: bay.id,
      x: bay.x,
      z: bay.z,
      yaw: 0,
      kind: 'repair',
      color: '#10b981',
      label: bay.label,
    }));
  }

  update(_dt: number, elapsedSec: number, rainIntensity = 0): void {
    const breezeBoost = 1 + Math.max(0, Math.min(1, rainIntensity)) * 1.6;

    // 1. Swaying pennant bunting flags (allocation-free)
    if (this.flagMesh) {
      this.dummyScale.set(1, 1, 1);
      for (let i = 0; i < this.flags.length; i++) {
        const f = this.flags[i];
        const swayX =
          Math.sin(elapsedSec * 2.2 * breezeBoost + f.phase) * 0.24 * breezeBoost +
          0.12 * breezeBoost;
        const swayZ = Math.cos(elapsedSec * 1.7 + f.phase * 1.3) * 0.08 * breezeBoost;
        this.dummyPos.set(f.x, f.y, f.z);
        this.dummyEuler.set(swayX, f.lineYaw, swayZ, 'YXZ');
        this.dummyQuat.setFromEuler(this.dummyEuler);
        this.dummyMat.compose(this.dummyPos, this.dummyQuat, this.dummyScale);
        this.flagMesh.setMatrixAt(i, this.dummyMat);
      }
      this.flagMesh.instanceMatrix.needsUpdate = true;
    }

    // 2. Rising & fading street-food cart steam wisps
    const rainFade = Math.max(0.25, 1 - Math.max(0, Math.min(1, rainIntensity)) * 0.72);
    for (const w of this.steamWisps) {
      if (!w.sprite) continue;
      const age = ((elapsedSec / w.cycle) + w.phase) % 1;
      const life = age < 0 ? age + 1 : age;
      const height = life * w.cycle * w.riseSpeed;
      w.sprite.position.set(
        w.baseX + w.driftX * height + Math.sin(elapsedSec * 1.6 + w.phase * 6) * 0.09,
        w.baseY + height,
        w.baseZ + w.driftZ * height + Math.cos(elapsedSec * 1.3 + w.phase * 5) * 0.06,
      );
      const scale = 0.52 + life * 1.35;
      w.sprite.scale.set(scale, scale * 1.12, 1);
      const mat = w.sprite.material as THREE.SpriteMaterial;
      mat.opacity = Math.sin(life * Math.PI) * 0.34 * rainFade;
    }

    // 3. Rotating & pulsing Auto-Repair Service Bay markers
    for (const rv of this.repairVisuals) {
      rv.chevronRing.rotation.y = elapsedSec * 0.42 + rv.phase;
      const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 2.8 + rv.phase);
      rv.ringMat.emissiveIntensity = 1.35 + pulse * 0.9;
      rv.ringMat.opacity = 0.62 + pulse * 0.24;
      rv.crossMat.emissiveIntensity = 1.1 + pulse * 0.85;
      rv.crossMat.opacity = 0.42 + pulse * 0.28;
    }
  }

  dispose(): void {
    if (this.scene) {
      this.scene.remove(this.group);
    }
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
    for (const t of this.textures) t.dispose();
  }
}
