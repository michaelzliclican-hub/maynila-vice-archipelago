import * as THREE from 'three';
import { createBoatRig, type BoatRig, type BoatVariant } from './BoatFactory';
import {
  BUOYANCY_EQUILIBRIUM_DEPTH,
  PIER_BOUNDS,
  RIVER_X_MAX,
  RIVER_Z_MAX,
  RIVER_Z_MIN,
  SHORE_X,
  computeBuoyancyAccel,
  getWaveHeight,
  isPointInRiver,
  isPointInWater,
} from './WaterPhysics';

export interface BoatSpec {
  id: string;
  label: string;
  variant: BoatVariant;
  x: number;
  z: number;
  yaw: number;
}

export interface BoatInput {
  throttle: number; // -1..1
  steer: number;    // -1..1 (positive = steer left / port)
}

export interface BoatSnapshot {
  id: string;
  label: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speedKmh: number;
}

export interface BoatBlip {
  id: string;
  x: number;
  z: number;
  yaw: number;
  kind: 'boat';
  color: string;
  label: string;
}

export interface NearestBoatResult {
  id: string;
  label: string;
  dist: number;
  pos: { x: number; y: number; z: number };
}

export const DEFAULT_BOAT_SPECS: BoatSpec[] = [
  {
    id: 'boat-bangka-pier',
    label: 'Manila Bay Bangka',
    variant: 'bangka',
    x: -208,
    z: 36,
    // Local +Z is bow: -0.08*PI faces south-west (+Z, -X) toward open bay & Buoy Gate 1 (-210, 58)
    yaw: -Math.PI * 0.08,
  },
  {
    id: 'boat-cove-speed',
    label: 'Cove Outrigger GT',
    variant: 'speedboat',
    x: -198,
    z: -344,
    yaw: Math.PI * 0.1,
  },
];

// Navigable water envelope
const BAY_MIN_X = -340;
const BAY_MAX_X = -180;
const BAY_MIN_Z = -410;
const BAY_MAX_Z = 240;
const RIVER_CHANNEL_MIN_Z = -286;
const RIVER_CHANNEL_MAX_Z = -242;
const RIVER_CHANNEL_MAX_X = 185;
const PIER_CLEARANCE = 3.2;

const GRAVITY = 9.81;
const MAX_WAKE_PARTICLES = 16;
const WAKE_SPAWN_INTERVAL = 0.085;
const WAKE_LIFETIME = 0.72;

interface BoatTuning {
  maxSpeed: number;
  maxReverse: number;
  accel: number;
  reverseAccel: number;
  drag: number;
  turnRate: number;
  bowDist: number;
  sternDist: number;
  beamDist: number;
  draftOffset: number;
  blipColor: string;
}

const BOAT_TUNING: Record<BoatVariant, BoatTuning> = {
  bangka: {
    maxSpeed: 16.5,
    maxReverse: 6.5,
    accel: 9.2,
    reverseAccel: 5.5,
    drag: 0.78,
    turnRate: 1.55,
    bowDist: 2.55,
    sternDist: 2.55,
    beamDist: 1.95,
    draftOffset: 0.04,
    blipColor: '#14b8a6',
  },
  speedboat: {
    maxSpeed: 26.5,
    maxReverse: 9.0,
    accel: 16.0,
    reverseAccel: 8.0,
    drag: 0.68,
    turnRate: 2.05,
    bowDist: 2.45,
    sternDist: 2.35,
    beamDist: 1.08,
    draftOffset: 0.06,
    blipColor: '#f97316',
  },
};

interface BoatRuntimeState {
  spec: BoatSpec;
  tuning: BoatTuning;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  roll: number;
  propAngle: number;
  speed: number;
  rig: BoatRig | null;
}

interface WakeParticle {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  age: number;
  maxAge: number;
  startScale: number;
  endScale: number;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

let cachedWakeFoamTexture: THREE.CanvasTexture | null | undefined;

/**
 * Generates and caches a soft radial oval foam CanvasTexture for boat wakes.
 * Headless-safe: returns null when `document` is unavailable (e.g. Node/Vitest).
 */
export function createWakeFoamTexture(): THREE.CanvasTexture | null {
  if (cachedWakeFoamTexture !== undefined) {
    return cachedWakeFoamTexture;
  }
  if (typeof document === 'undefined') {
    cachedWakeFoamTexture = null;
    return null;
  }

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    cachedWakeFoamTexture = null;
    return null;
  }

  ctx.clearRect(0, 0, size, size);

  ctx.save();
  ctx.translate(size * 0.5, size * 0.5);
  ctx.scale(0.86, 1.0);
  const outerGrad = ctx.createRadialGradient(0, 0, size * 0.04, 0, 0, size * 0.48);
  outerGrad.addColorStop(0.0, 'rgba(248, 252, 255, 0.88)');
  outerGrad.addColorStop(0.32, 'rgba(232, 244, 252, 0.62)');
  outerGrad.addColorStop(0.64, 'rgba(210, 234, 248, 0.24)');
  outerGrad.addColorStop(0.86, 'rgba(198, 226, 244, 0.06)');
  outerGrad.addColorStop(1.0, 'rgba(190, 220, 240, 0.0)');
  ctx.fillStyle = outerGrad;
  ctx.beginPath();
  ctx.arc(0, 0, size * 0.48, 0, Math.PI * 2);
  ctx.fill();

  const fleckSeeds: ReadonlyArray<readonly [number, number, number, number]> = [
    [-16, -24, 14, 0.34],
    [18, -18, 12, 0.3],
    [-22, 6, 11, 0.26],
    [20, 12, 13, 0.28],
    [-8, 22, 10, 0.22],
    [9, -30, 10, 0.24],
    [0, -4, 18, 0.28],
    [-12, -8, 12, 0.2],
  ];
  for (const [fx, fy, fr, fa] of fleckSeeds) {
    const g = ctx.createRadialGradient(fx, fy, 0, fx, fy, fr);
    g.addColorStop(0, `rgba(255, 255, 255, ${fa})`);
    g.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(fx, fy, fr, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  cachedWakeFoamTexture = tex;
  return tex;
}

export class BoatController {
  private readonly scene: THREE.Scene | null;
  private readonly boats: BoatRuntimeState[] = [];
  private readonly boatMap = new Map<string, BoatRuntimeState>();

  // Fixed zero-allocation wake foam pool (max 16 flat quads with valid normals)
  private readonly wakePool: WakeParticle[] = [];
  private wakeGeo: THREE.PlaneGeometry | null = null;
  private wakeTimer = 0;
  private wakeCursor = 0;

  constructor(scene: THREE.Scene | null, specs: BoatSpec[] = DEFAULT_BOAT_SPECS) {
    this.scene = scene;

    for (const spec of specs) {
      const tuning = BOAT_TUNING[spec.variant];
      const startY = getWaveHeight(spec.x, spec.z, 0, 0) + tuning.draftOffset;
      const rig = scene ? createBoatRig(spec.variant) : null;
      if (rig && scene) {
        rig.root.position.set(spec.x, startY, spec.z);
        rig.root.rotation.set(0, spec.yaw, 0);
        scene.add(rig.root);
      }
      const state: BoatRuntimeState = {
        spec: { ...spec },
        tuning,
        x: spec.x,
        y: startY,
        z: spec.z,
        vx: 0,
        vy: 0,
        vz: 0,
        yaw: spec.yaw,
        pitch: 0,
        roll: 0,
        propAngle: 0,
        speed: 0,
        rig,
      };
      this.boats.push(state);
      this.boatMap.set(spec.id, state);
    }

    if (scene) {
      this.initWakePool(scene);
    }
  }

  private initWakePool(scene: THREE.Scene): void {
    // Horizontal quad with upward +Y normal (WebGPU MRT compliant)
    const geo = new THREE.PlaneGeometry(1.75, 2.5);
    geo.rotateX(-Math.PI * 0.5);
    geo.computeVertexNormals();
    this.wakeGeo = geo;

    const foamMap = createWakeFoamTexture();
    for (let i = 0; i < MAX_WAKE_PARTICLES; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#f1f7fb',
        map: foamMap ?? undefined,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      scene.add(mesh);
      this.wakePool.push({
        mesh,
        mat,
        active: false,
        age: 0,
        maxAge: WAKE_LIFETIME,
        startScale: 0.7,
        endScale: 2.3,
      });
    }
  }

  private spawnWakeFoam(boat: BoatRuntimeState, speedAbs: number, timeSec: number, rain: number): void {
    if (!this.scene || this.wakePool.length === 0) return;

    const p = this.wakePool[this.wakeCursor];
    this.wakeCursor = (this.wakeCursor + 1) % this.wakePool.length;

    const sinY = Math.sin(boat.yaw);
    const cosY = Math.cos(boat.yaw);
    const sternOffset = boat.tuning.sternDist + 0.65;
    const wx = boat.x - sinY * sternOffset;
    const wz = boat.z - cosY * sternOffset;
    const wy = getWaveHeight(wx, wz, timeSec, rain) + 0.08;

    const speedFactor = clamp(speedAbs / boat.tuning.maxSpeed, 0.25, 1.0);
    p.active = true;
    p.age = 0;
    p.maxAge = WAKE_LIFETIME * (0.75 + speedFactor * 0.45);
    p.startScale = 0.65 + speedFactor * 0.4;
    p.endScale = 1.9 + speedFactor * 1.25;

    p.mesh.position.set(wx, wy, wz);
    p.mesh.rotation.set(0, boat.yaw, 0);
    p.mesh.scale.set(p.startScale, 1, p.startScale);
    p.mat.opacity = 0.42 * speedFactor;
    p.mesh.visible = true;
  }

  private updateWakePool(dt: number): void {
    if (this.wakePool.length === 0) return;
    for (let i = 0; i < this.wakePool.length; i++) {
      const p = this.wakePool[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        p.mesh.visible = false;
        p.mat.opacity = 0;
        continue;
      }
      const t = p.age / p.maxAge;
      const scale = p.startScale + (p.endScale - p.startScale) * t;
      p.mesh.scale.set(scale, 1, scale * 1.15);
      p.mat.opacity = (1 - t) * (1 - t) * 0.42;
    }
  }

  private resolveBoundaries(boat: BoatRuntimeState): void {
    // Outer world bounds
    if (boat.x < BAY_MIN_X) {
      boat.x = BAY_MIN_X;
      if (boat.vx < 0) boat.vx = 0;
    }
    if (boat.z < BAY_MIN_Z) {
      boat.z = BAY_MIN_Z;
      if (boat.vz < 0) boat.vz = 0;
    }
    if (boat.z > BAY_MAX_Z) {
      boat.z = BAY_MAX_Z;
      if (boat.vz > 0) boat.vz = 0;
    }

    // Manila Bay eastern shoreline vs Pasig River channel
    const inRiverLatitude = boat.z >= RIVER_CHANNEL_MIN_Z && boat.z <= RIVER_CHANNEL_MAX_Z;
    if (boat.x > BAY_MAX_X) {
      if (inRiverLatitude || (boat.x > BAY_MAX_X + 0.5 && boat.z >= RIVER_Z_MIN && boat.z <= RIVER_Z_MAX)) {
        // Inside Pasig River channel
        if (boat.x > RIVER_CHANNEL_MAX_X) {
          boat.x = RIVER_CHANNEL_MAX_X;
          if (boat.vx > 0) boat.vx = 0;
        }
        if (boat.z < RIVER_CHANNEL_MIN_Z) {
          boat.z = RIVER_CHANNEL_MIN_Z;
          if (boat.vz < 0) boat.vz = 0;
        }
        if (boat.z > RIVER_CHANNEL_MAX_Z) {
          boat.z = RIVER_CHANNEL_MAX_Z;
          if (boat.vz > 0) boat.vz = 0;
        }
      } else {
        // Clamp west of Baywalk shoreline
        boat.x = BAY_MAX_X;
        if (boat.vx > 0) boat.vx = 0;
      }
    }

    // Sunset Pier slab avoidance (push out along shallowest axis)
    const pMinX = PIER_BOUNDS.minX - PIER_CLEARANCE;
    const pMaxX = PIER_BOUNDS.maxX + PIER_CLEARANCE;
    const pMinZ = PIER_BOUNDS.minZ - PIER_CLEARANCE;
    const pMaxZ = PIER_BOUNDS.maxZ + PIER_CLEARANCE;

    if (boat.x > pMinX && boat.x < pMaxX && boat.z > pMinZ && boat.z < pMaxZ) {
      const penWest = boat.x - pMinX;
      const penNorth = boat.z - pMinZ;
      const penSouth = pMaxZ - boat.z;

      if (penWest <= penNorth && penWest <= penSouth) {
        boat.x = pMinX;
        if (boat.vx > 0) boat.vx = 0;
      } else if (penNorth <= penSouth) {
        boat.z = pMinZ;
        if (boat.vz > 0) boat.vz = 0;
      } else {
        boat.z = pMaxZ;
        if (boat.vz < 0) boat.vz = 0;
      }
    }
  }

  private stepBuoyancy(
    boat: BoatRuntimeState,
    dt: number,
    timeSec: number,
    rainIntensity: number,
    throttleBias: number,
    steerBias: number,
  ): void {
    const t = boat.tuning;
    const sinY = Math.sin(boat.yaw);
    const cosY = Math.cos(boat.yaw);

    // 4-point wave sampling in world space:
    // local +Z = bow, -Z = stern, +X = port, -X = starboard
    const bowX = boat.x + sinY * t.bowDist;
    const bowZ = boat.z + cosY * t.bowDist;
    const sternX = boat.x - sinY * t.sternDist;
    const sternZ = boat.z - cosY * t.sternDist;
    const portX = boat.x + cosY * t.beamDist;
    const portZ = boat.z - sinY * t.beamDist;
    const stbdX = boat.x - cosY * t.beamDist;
    const stbdZ = boat.z + sinY * t.beamDist;

    const hBow = getWaveHeight(bowX, bowZ, timeSec, rainIntensity);
    const hStern = getWaveHeight(sternX, sternZ, timeSec, rainIntensity);
    const hPort = getWaveHeight(portX, portZ, timeSec, rainIntensity);
    const hStbd = getWaveHeight(stbdX, stbdZ, timeSec, rainIntensity);

    const targetWaterY = (hBow + hStern + hPort + hStbd) * 0.25 + t.draftOffset;
    const submersionDepth = (targetWaterY - boat.y) + BUOYANCY_EQUILIBRIUM_DEPTH;
    const accelY = computeBuoyancyAccel(submersionDepth, boat.vy) - GRAVITY;
    boat.vy += accelY * dt;
    boat.y += boat.vy * dt;

    // Right-handed Y-up X-pitch: negative rotation.x pitches bow (+Z) upward (+Y)
    const speedRatio = clamp(Math.abs(boat.speed) / t.maxSpeed, 0, 1);
    const bowTrimLift = throttleBias * 0.08 * (0.35 + speedRatio * 0.65);
    const targetPitch = clamp(
      -Math.atan2(hBow - hStern, t.bowDist + t.sternDist) - bowTrimLift,
      -0.38,
      0.38,
    );

    // Positive rotation.z lifts port (+X) upward (+Y)
    const turnBank = steerBias * speedRatio * 0.12;
    const targetRoll = clamp(
      Math.atan2(hPort - hStbd, t.beamDist * 2) - turnBank,
      -0.38,
      0.38,
    );

    boat.pitch = damp(boat.pitch, targetPitch, 7.5, dt);
    boat.roll = damp(boat.roll, targetRoll, 7.5, dt);

    if (boat.rig) {
      boat.rig.root.position.set(boat.x, boat.y, boat.z);
      boat.rig.root.rotation.set(boat.pitch, boat.yaw, boat.roll);
      boat.rig.propeller.rotation.z = boat.propAngle;
    }
  }

  private toSnapshot(boat: BoatRuntimeState): BoatSnapshot {
    return {
      id: boat.spec.id,
      label: boat.spec.label,
      x: boat.x,
      y: boat.y,
      z: boat.z,
      yaw: boat.yaw,
      speedKmh: Math.round(Math.abs(boat.speed) * 3.6 * 10) / 10,
    };
  }

  findNearestBoat(
    pos: { x: number; y: number; z: number },
    maxDist = 12,
  ): NearestBoatResult | null {
    let best: BoatRuntimeState | null = null;
    let bestDist = maxDist;

    for (let i = 0; i < this.boats.length; i++) {
      const b = this.boats[i];
      const dx = b.x - pos.x;
      const dy = b.y - pos.y;
      const dz = b.z - pos.z;
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (dist <= bestDist) {
        bestDist = dist;
        best = b;
      }
    }

    if (!best) return null;
    return {
      id: best.spec.id,
      label: best.spec.label,
      dist: bestDist,
      pos: { x: best.x, y: best.y, z: best.z },
    };
  }

  getBoatById(id: string): BoatSnapshot | null {
    const boat = this.boatMap.get(id);
    return boat ? this.toSnapshot(boat) : null;
  }

  stepActiveBoat(
    id: string,
    dt: number,
    input: BoatInput,
    timeSec: number,
    rainIntensity: number,
  ): BoatSnapshot | null {
    const boat = this.boatMap.get(id);
    if (!boat) return null;

    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    const throttle = clamp(input.throttle, -1, 1);
    const steer = clamp(input.steer, -1, 1);
    const t = boat.tuning;

    // Decompose velocity along heading
    const sinY = Math.sin(boat.yaw);
    const cosY = Math.cos(boat.yaw);
    let forwardSpeed = boat.vx * sinY + boat.vz * cosY;
    let lateralSpeed = boat.vx * cosY - boat.vz * sinY;

    // Rudder turning scales with speed, with gentle low-speed bow-thruster authority
    const speedNorm = clamp(Math.abs(forwardSpeed) / 7.5, 0, 1);
    const steerSign = forwardSpeed < -0.6 ? -1 : 1;
    const yawRate = steer * t.turnRate * (0.28 + speedNorm * 0.72) * steerSign;
    boat.yaw += yawRate * safeDt;

    // Apply throttle or reverse thrust
    if (throttle > 0.01) {
      forwardSpeed += throttle * t.accel * safeDt;
    } else if (throttle < -0.01) {
      forwardSpeed += throttle * t.reverseAccel * safeDt;
    }

    // Hydrodynamic drag (higher lateral keel resistance than longitudinal)
    const fwdDrag = Math.exp(-t.drag * safeDt);
    const latDrag = Math.exp(-4.2 * safeDt);
    forwardSpeed *= fwdDrag;
    lateralSpeed *= latDrag;

    forwardSpeed = clamp(forwardSpeed, -t.maxReverse, t.maxSpeed);

    // Recompose world velocity along updated heading
    const newSin = Math.sin(boat.yaw);
    const newCos = Math.cos(boat.yaw);
    boat.vx = newSin * forwardSpeed + newCos * lateralSpeed;
    boat.vz = newCos * forwardSpeed - newSin * lateralSpeed;

    boat.x += boat.vx * safeDt;
    boat.z += boat.vz * safeDt;
    this.resolveBoundaries(boat);

    boat.speed = Math.hypot(boat.vx, boat.vz) * (forwardSpeed < -0.1 ? -1 : 1);
    boat.propAngle += (forwardSpeed * 1.45 + throttle * 16.0) * safeDt;

    this.stepBuoyancy(boat, safeDt, timeSec, rainIntensity, throttle, steer);

    // Wake foam pool update & emission
    this.updateWakePool(safeDt);
    const absSpeed = Math.abs(forwardSpeed);
    if (absSpeed > 1.2) {
      this.wakeTimer += safeDt;
      if (this.wakeTimer >= WAKE_SPAWN_INTERVAL) {
        this.wakeTimer = 0;
        this.spawnWakeFoam(boat, absSpeed, timeSec, rainIntensity);
      }
    } else {
      this.wakeTimer = 0;
    }

    return this.toSnapshot(boat);
  }

  updateIdleBoats(
    dt: number,
    timeSec: number,
    rainIntensity: number,
    activeId: string | null,
  ): void {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));

    // Only advance wake fade here when no active boat is running stepActiveBoat
    if (activeId === null) {
      this.updateWakePool(safeDt);
    }

    const damping = Math.exp(-1.9 * safeDt);
    for (let i = 0; i < this.boats.length; i++) {
      const boat = this.boats[i];
      if (boat.spec.id === activeId) continue;

      boat.vx *= damping;
      boat.vz *= damping;
      if (Math.abs(boat.vx) < 0.02) boat.vx = 0;
      if (Math.abs(boat.vz) < 0.02) boat.vz = 0;

      boat.x += boat.vx * safeDt;
      boat.z += boat.vz * safeDt;
      this.resolveBoundaries(boat);

      boat.speed = Math.hypot(boat.vx, boat.vz);
      boat.propAngle += boat.speed * 0.9 * safeDt;
      this.stepBuoyancy(boat, safeDt, timeSec, rainIntensity, 0, 0);
    }
  }

  getBlips(): BoatBlip[] {
    return this.boats.map((b) => ({
      id: b.spec.id,
      x: b.x,
      z: b.z,
      yaw: b.yaw,
      kind: 'boat',
      color: b.tuning.blipColor,
      label: b.spec.label,
    }));
  }

  /**
   * Computes a safe disembark point onto Sunset Pier, Tropical Cove beach,
   * the nearest Pasig River bank, or Roxas Baywalk promenade.
   */
  getExitPosition(id: string): { x: number; y: number; z: number } | null {
    const boat = this.boatMap.get(id);
    if (!boat) return null;

    // 1. Near Sunset Pier -> step safely onto the pier timber deck (top y = 0.40)
    if (boat.x >= -260 && boat.x <= -168 && boat.z >= -48 && boat.z <= 48) {
      const pierX = clamp(boat.x, -236, -180);
      const pierZ = boat.z < 0 ? -12 : 12;
      return { x: pierX, y: PIER_BOUNDS.topY + 1.0, z: pierZ };
    }

    // 2. Near Tropical Cove beach -> dry sand east of shoreline
    if (boat.x < SHORE_X + 10 && boat.z >= -395 && boat.z <= -298) {
      return { x: -162, y: 1.25, z: clamp(boat.z, -372, -318) };
    }

    // 3. Inside Pasig River channel -> nearest dry bank north or south of river walls
    if (isPointInRiver(boat.x, boat.z) && boat.x >= SHORE_X) {
      const distNorth = Math.abs(boat.z - RIVER_Z_MIN);
      const distSouth = Math.abs(RIVER_Z_MAX - boat.z);
      const exitZ = distNorth <= distSouth ? RIVER_Z_MIN - 6 : RIVER_Z_MAX + 6;
      return {
        x: clamp(boat.x, SHORE_X + 8, RIVER_X_MAX - 10),
        y: 1.25,
        z: exitZ,
      };
    }

    // 4. Default Manila Bay -> dry Roxas Baywalk promenade east of seawall
    const safeZ = clamp(boat.z, -210, 210);
    const candidate = { x: -166, y: 1.25, z: safeZ };
    if (isPointInWater(candidate.x, candidate.z)) {
      candidate.z = RIVER_Z_MAX + 8;
    }
    return candidate;
  }

  reset(): void {
    for (let i = 0; i < this.boats.length; i++) {
      const b = this.boats[i];
      b.x = b.spec.x;
      b.z = b.spec.z;
      b.y = getWaveHeight(b.x, b.z, 0, 0) + b.tuning.draftOffset;
      b.vx = 0;
      b.vy = 0;
      b.vz = 0;
      b.yaw = b.spec.yaw;
      b.pitch = 0;
      b.roll = 0;
      b.speed = 0;
      b.propAngle = 0;
      if (b.rig) {
        b.rig.root.position.set(b.x, b.y, b.z);
        b.rig.root.rotation.set(0, b.yaw, 0);
        b.rig.propeller.rotation.z = 0;
      }
    }

    for (let i = 0; i < this.wakePool.length; i++) {
      this.wakePool[i].active = false;
      this.wakePool[i].mesh.visible = false;
      this.wakePool[i].mat.opacity = 0;
    }
    this.wakeTimer = 0;
    this.wakeCursor = 0;
  }

  dispose(): void {
    for (let i = 0; i < this.boats.length; i++) {
      const rig = this.boats[i].rig;
      if (rig) {
        this.scene?.remove(rig.root);
        rig.dispose();
        this.boats[i].rig = null;
      }
    }
    for (let i = 0; i < this.wakePool.length; i++) {
      const p = this.wakePool[i];
      this.scene?.remove(p.mesh);
      p.mat.dispose();
    }
    this.wakePool.length = 0;
    this.wakeGeo?.dispose();
    this.wakeGeo = null;
  }
}
