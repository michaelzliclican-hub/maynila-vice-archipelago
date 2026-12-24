import * as THREE from 'three';

export const SKID_POOL = 48;
export const DRIFT_POOL = 18;
export const SPARK_POOL = 18;
export const SHARD_POOL = 12;
export const STEAM_POOL = 10;
export const SPLASH_POOL = 14;

const SKID_LIFE = 4.0;
const DRIFT_LIFE = 0.85;
const SPARK_LIFE = 0.45;
const SHARD_LIFE = 0.9;
const STEAM_LIFE = 1.6;
const SPLASH_LIFE = 0.75;

const GRAVITY = 14.5;

export interface SurfaceFxCounts {
  skids: number;
  drift: number;
  sparks: number;
  shards: number;
  steam: number;
  splash: number;
}

interface ParticleSlot {
  active: boolean;
  age: number;
  maxLife: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  scale0: number;
  scale1: number;
  baseOpacity: number;
  mesh: THREE.Mesh | null;
  mat: THREE.MeshBasicMaterial | null;
}

function createParticleSlot(): ParticleSlot {
  return {
    active: false,
    age: 0,
    maxLife: 1,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    rx: 0,
    ry: 0,
    rz: 0,
    vrx: 0,
    vry: 0,
    vrz: 0,
    scale0: 1,
    scale1: 1,
    baseOpacity: 1,
    mesh: null,
    mat: null,
  };
}

/** Builds a soft radial puff texture (headless-safe). */
function createSoftPuffTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const half = size * 0.5;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.45, 'rgba(255, 255, 255, 0.55)');
  grad.addColorStop(0.8, 'rgba(255, 255, 255, 0.12)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Lean 3-plane crossed puff geometry (6 triangles total) with explicit valid normals
 * so puffs look soft from all camera angles and emit zero WebGPU MRT warnings.
 */
function createCrossedPuffGeometry(): THREE.BufferGeometry {
  const h = 0.5;
  // 3 orthogonal unit quads: XY, ZY, XZ
  const positions = new Float32Array([
    // XY plane (facing +Z)
    -h, -h, 0,  h, -h, 0,  h,  h, 0,
    -h, -h, 0,  h,  h, 0, -h,  h, 0,
    // ZY plane (facing +X)
     0, -h, -h,  0, -h,  h,  0,  h,  h,
     0, -h, -h,  0,  h,  h,  0,  h, -h,
    // XZ plane (facing +Y)
    -h,  0,  h,  h,  0,  h,  h,  0, -h,
    -h,  0,  h,  h,  0, -h, -h,  0, -h,
  ]);
  const normals = new Float32Array([
    0, 0, 1,  0, 0, 1,  0, 0, 1,
    0, 0, 1,  0, 0, 1,  0, 0, 1,
    1, 0, 0,  1, 0, 0,  1, 0, 0,
    1, 0, 0,  1, 0, 0,  1, 0, 0,
    0, 1, 0,  0, 1, 0,  0, 1, 0,
    0, 1, 0,  0, 1, 0,  0, 1, 0,
  ]);
  const uvs = new Float32Array([
    0, 0, 1, 0, 1, 1,  0, 0, 1, 1, 0, 1,
    0, 0, 1, 0, 1, 1,  0, 0, 1, 1, 0, 1,
    0, 0, 1, 0, 1, 1,  0, 0, 1, 1, 0, 1,
  ]);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return geo;
}

/**
 * Minimal, lean ring-buffer surface FX system designed for high WebGPU frame rates.
 * Headless-safe when `scene === null`. Zero allocations inside `update()` and `emit*()`.
 */
export class SurfaceFxSystem {
  private readonly scene: THREE.Scene | null;
  private readonly group: THREE.Group | null;
  private readonly puffTex: THREE.CanvasTexture | null;

  private readonly skidGeo: THREE.BufferGeometry | null;
  private readonly puffGeo: THREE.BufferGeometry | null;
  private readonly sparkGeo: THREE.BufferGeometry | null;
  private readonly shardGeo: THREE.BufferGeometry | null;

  private readonly skids: ParticleSlot[] = [];
  private readonly drifts: ParticleSlot[] = [];
  private readonly sparks: ParticleSlot[] = [];
  private readonly shards: ParticleSlot[] = [];
  private readonly steams: ParticleSlot[] = [];
  private readonly splashes: ParticleSlot[] = [];

  private skidHead = 0;
  private driftHead = 0;
  private sparkHead = 0;
  private shardHead = 0;
  private steamHead = 0;
  private splashHead = 0;

  constructor(scene: THREE.Scene | null) {
    this.scene = scene;
    if (scene) {
      this.group = new THREE.Group();
      this.group.name = 'SurfaceFxSystem';
      scene.add(this.group);

      this.puffTex = createSoftPuffTexture();

      // Flat upward-normal quad for skidmarks
      this.skidGeo = new THREE.PlaneGeometry(1, 0.92);
      this.skidGeo.rotateX(-Math.PI * 0.5);

      this.puffGeo = createCrossedPuffGeometry();
      this.sparkGeo = new THREE.BoxGeometry(0.04, 0.04, 0.32);
      this.shardGeo = new THREE.PlaneGeometry(0.14, 0.11);
    } else {
      this.group = null;
      this.puffTex = null;
      this.skidGeo = null;
      this.puffGeo = null;
      this.sparkGeo = null;
      this.shardGeo = null;
    }

    this.initPool(this.skids, SKID_POOL, 'skid');
    this.initPool(this.drifts, DRIFT_POOL, 'drift');
    this.initPool(this.sparks, SPARK_POOL, 'spark');
    this.initPool(this.shards, SHARD_POOL, 'shard');
    this.initPool(this.steams, STEAM_POOL, 'steam');
    this.initPool(this.splashes, SPLASH_POOL, 'splash');
  }

  private initPool(
    pool: ParticleSlot[],
    size: number,
    kind: 'skid' | 'drift' | 'spark' | 'shard' | 'steam' | 'splash',
  ): void {
    for (let i = 0; i < size; i++) {
      const slot = createParticleSlot();
      if (this.group) {
        let geo: THREE.BufferGeometry;
        let mat: THREE.MeshBasicMaterial;
        if (kind === 'skid') {
          geo = this.skidGeo!;
          mat = new THREE.MeshBasicMaterial({
            color: 0x1a1c20,
            transparent: true,
            opacity: 0,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -2,
            polygonOffsetUnits: -2,
            side: THREE.DoubleSide,
          });
        } else if (kind === 'drift') {
          geo = this.puffGeo!;
          mat = new THREE.MeshBasicMaterial({
            color: 0xd8dce0,
            map: this.puffTex ?? undefined,
            transparent: true,
            opacity: 0,
            depthWrite: false,
            side: THREE.DoubleSide,
          });
        } else if (kind === 'spark') {
          geo = this.sparkGeo!;
          mat = new THREE.MeshBasicMaterial({
            color: 0xffb94a,
            transparent: true,
            opacity: 0,
            depthWrite: false,
          });
        } else if (kind === 'shard') {
          geo = this.shardGeo!;
          mat = new THREE.MeshBasicMaterial({
            color: 0xcdf3ff,
            transparent: true,
            opacity: 0,
            depthWrite: false,
            side: THREE.DoubleSide,
          });
        } else if (kind === 'steam') {
          geo = this.puffGeo!;
          mat = new THREE.MeshBasicMaterial({
            color: 0xe6ecee,
            map: this.puffTex ?? undefined,
            transparent: true,
            opacity: 0,
            depthWrite: false,
            side: THREE.DoubleSide,
          });
        } else {
          geo = this.puffGeo!;
          mat = new THREE.MeshBasicMaterial({
            color: 0xeef8ff,
            map: this.puffTex ?? undefined,
            transparent: true,
            opacity: 0,
            depthWrite: false,
            side: THREE.DoubleSide,
          });
        }
        const mesh = new THREE.Mesh(geo, mat);
        mesh.visible = false;
        mesh.frustumCulled = false;
        this.group.add(mesh);
        slot.mesh = mesh;
        slot.mat = mat;
      }
      pool.push(slot);
    }
  }

  private syncMesh(slot: ParticleSlot, opacity: number, scaleX: number, scaleY: number, scaleZ: number): void {
    const mesh = slot.mesh;
    const mat = slot.mat;
    if (!mesh || !mat) return;
    mesh.position.set(slot.x, slot.y, slot.z);
    mesh.rotation.set(slot.rx, slot.ry, slot.rz);
    mesh.scale.set(scaleX, scaleY, scaleZ);
    mat.opacity = opacity;
    mesh.visible = true;
  }

  /** Emits one flat fading tire skidmark quad aligned to `yaw`. */
  emitSkidMark(x: number, y: number, z: number, yaw: number, width = 0.28): void {
    const slot = this.skids[this.skidHead];
    this.skidHead = (this.skidHead + 1) % SKID_POOL;

    slot.active = true;
    slot.age = 0;
    slot.maxLife = SKID_LIFE;
    slot.x = x;
    slot.y = y + 0.035;
    slot.z = z;
    slot.vx = 0;
    slot.vy = 0;
    slot.vz = 0;
    slot.rx = 0;
    slot.ry = yaw;
    slot.rz = 0;
    slot.vrx = 0;
    slot.vry = 0;
    slot.vrz = 0;
    slot.scale0 = width;
    slot.scale1 = 1;
    slot.baseOpacity = 0.42;
    this.syncMesh(slot, slot.baseOpacity, width, 1, 1);
  }

  /** Emits one subtle short-lived tire drift puff. */
  emitDriftPuff(x: number, y: number, z: number, vx = 0, vz = 0): void {
    const slot = this.drifts[this.driftHead];
    this.driftHead = (this.driftHead + 1) % DRIFT_POOL;

    slot.active = true;
    slot.age = 0;
    slot.maxLife = DRIFT_LIFE;
    slot.x = x + (Math.random() - 0.5) * 0.2;
    slot.y = y + 0.16;
    slot.z = z + (Math.random() - 0.5) * 0.2;
    slot.vx = vx * 0.35 + (Math.random() - 0.5) * 0.8;
    slot.vy = 0.55 + Math.random() * 0.45;
    slot.vz = vz * 0.35 + (Math.random() - 0.5) * 0.8;
    slot.rx = 0;
    slot.ry = Math.random() * Math.PI * 2;
    slot.rz = 0;
    slot.vrx = 0;
    slot.vry = (Math.random() - 0.5) * 0.8;
    slot.vrz = 0;
    slot.scale0 = 0.42;
    slot.scale1 = 1.15;
    slot.baseOpacity = 0.28;
    this.syncMesh(slot, slot.baseOpacity, slot.scale0, slot.scale0, slot.scale0);
  }

  /** Emits a short amber metallic scrape/impact spark burst. */
  emitSparkBurst(x: number, y: number, z: number, count = 6): void {
    const n = Math.max(1, Math.min(SPARK_POOL, count | 0));
    for (let i = 0; i < n; i++) {
      const slot = this.sparks[this.sparkHead];
      this.sparkHead = (this.sparkHead + 1) % SPARK_POOL;

      const angle = Math.random() * Math.PI * 2;
      const speed = 2.8 + Math.random() * 5.2;
      const vx = Math.cos(angle) * speed;
      const vy = 2.2 + Math.random() * 4.2;
      const vz = Math.sin(angle) * speed;
      const hSpeed = Math.sqrt(vx * vx + vz * vz);

      slot.active = true;
      slot.age = 0;
      slot.maxLife = SPARK_LIFE * (0.7 + Math.random() * 0.35);
      slot.x = x;
      slot.y = y;
      slot.z = z;
      slot.vx = vx;
      slot.vy = vy;
      slot.vz = vz;
      slot.rx = Math.atan2(-vy, hSpeed);
      slot.ry = Math.atan2(vx, vz);
      slot.rz = 0;
      slot.vrx = 0;
      slot.vry = 0;
      slot.vrz = 0;
      slot.scale0 = 1.0;
      slot.scale1 = 0.25;
      slot.baseOpacity = 0.95;
      this.syncMesh(slot, slot.baseOpacity, 1, 1, 1);
    }
  }

  /** Emits tiny tumbling cyan-white windshield/glass shards. */
  emitGlassShards(x: number, y: number, z: number, count = 6): void {
    const n = Math.max(1, Math.min(SHARD_POOL, count | 0));
    for (let i = 0; i < n; i++) {
      const slot = this.shards[this.shardHead];
      this.shardHead = (this.shardHead + 1) % SHARD_POOL;

      const angle = Math.random() * Math.PI * 2;
      const speed = 1.6 + Math.random() * 3.8;

      slot.active = true;
      slot.age = 0;
      slot.maxLife = SHARD_LIFE * (0.75 + Math.random() * 0.3);
      slot.x = x + (Math.random() - 0.5) * 0.35;
      slot.y = y + (Math.random() - 0.5) * 0.15;
      slot.z = z + (Math.random() - 0.5) * 0.35;
      slot.vx = Math.cos(angle) * speed;
      slot.vy = 2.0 + Math.random() * 3.4;
      slot.vz = Math.sin(angle) * speed;
      slot.rx = Math.random() * Math.PI;
      slot.ry = Math.random() * Math.PI;
      slot.rz = Math.random() * Math.PI;
      slot.vrx = (Math.random() - 0.5) * 14;
      slot.vry = (Math.random() - 0.5) * 14;
      slot.vrz = (Math.random() - 0.5) * 14;
      slot.scale0 = 0.8 + Math.random() * 0.55;
      slot.scale1 = 0.35;
      slot.baseOpacity = 0.85;
      this.syncMesh(slot, slot.baseOpacity, slot.scale0, slot.scale0, slot.scale0);
    }
  }

  /** Emits one subtle rising hood steam puff (intended when vehicle integrity < 45%). */
  emitHoodSteam(x: number, y: number, z: number): void {
    const slot = this.steams[this.steamHead];
    this.steamHead = (this.steamHead + 1) % STEAM_POOL;

    slot.active = true;
    slot.age = 0;
    slot.maxLife = STEAM_LIFE;
    slot.x = x + (Math.random() - 0.5) * 0.25;
    slot.y = y + 0.08;
    slot.z = z + (Math.random() - 0.5) * 0.25;
    slot.vx = (Math.random() - 0.5) * 0.45;
    slot.vy = 1.25 + Math.random() * 0.7;
    slot.vz = (Math.random() - 0.5) * 0.45;
    slot.rx = 0;
    slot.ry = Math.random() * Math.PI * 2;
    slot.rz = 0;
    slot.vrx = 0;
    slot.vry = (Math.random() - 0.5) * 0.6;
    slot.vrz = 0;
    slot.scale0 = 0.45;
    slot.scale1 = 1.55;
    slot.baseOpacity = 0.3;
    this.syncMesh(slot, slot.baseOpacity, slot.scale0, slot.scale0, slot.scale0);
  }

  /** Emits white water-splash puffs when a vehicle enters Manila Bay or the river. */
  emitWaterSplash(x: number, y: number, z: number, intensity = 1): void {
    const clampedIntensity = Number.isFinite(intensity) ? Math.max(0.3, Math.min(2.5, intensity)) : 1;
    const count = Math.max(2, Math.min(SPLASH_POOL, Math.round(4 * clampedIntensity)));
    for (let i = 0; i < count; i++) {
      const slot = this.splashes[this.splashHead];
      this.splashHead = (this.splashHead + 1) % SPLASH_POOL;

      const angle = Math.random() * Math.PI * 2;
      const speed = (1.2 + Math.random() * 2.8) * clampedIntensity;

      slot.active = true;
      slot.age = 0;
      slot.maxLife = SPLASH_LIFE * (0.75 + Math.random() * 0.3);
      slot.x = x + (Math.random() - 0.5) * 0.8;
      slot.y = y + 0.15;
      slot.z = z + (Math.random() - 0.5) * 0.8;
      slot.vx = Math.cos(angle) * speed;
      slot.vy = (2.4 + Math.random() * 3.0) * Math.min(1.6, clampedIntensity);
      slot.vz = Math.sin(angle) * speed;
      slot.rx = 0;
      slot.ry = Math.random() * Math.PI * 2;
      slot.rz = 0;
      slot.vrx = 0;
      slot.vry = (Math.random() - 0.5) * 1.4;
      slot.vrz = 0;
      slot.scale0 = 0.55 * Math.min(1.4, clampedIntensity);
      slot.scale1 = 1.65 * Math.min(1.4, clampedIntensity);
      slot.baseOpacity = 0.48;
      this.syncMesh(slot, slot.baseOpacity, slot.scale0, slot.scale0, slot.scale0);
    }
  }

  /** Steps all active particle/decal pools with zero allocations. */
  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;

    // 1. Skidmarks (static fade)
    for (let i = 0; i < SKID_POOL; i++) {
      const s = this.skids[i];
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= s.maxLife) {
        s.active = false;
        if (s.mesh) s.mesh.visible = false;
        continue;
      }
      if (s.mat) {
        const t = s.age / s.maxLife;
        s.mat.opacity = s.baseOpacity * (1 - t);
      }
    }

    // 2. Drift smoke puffs
    for (let i = 0; i < DRIFT_POOL; i++) {
      const s = this.drifts[i];
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= s.maxLife) {
        s.active = false;
        if (s.mesh) s.mesh.visible = false;
        continue;
      }
      const t = s.age / s.maxLife;
      const damp = Math.max(0, 1 - 1.8 * dt);
      s.vx *= damp;
      s.vz *= damp;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      s.ry += s.vry * dt;
      const sc = s.scale0 + (s.scale1 - s.scale0) * t;
      this.syncMesh(s, s.baseOpacity * (1 - t) * (1 - t * 0.3), sc, sc, sc);
    }

    // 3. Sparks (ballistic + aligned to velocity)
    for (let i = 0; i < SPARK_POOL; i++) {
      const s = this.sparks[i];
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= s.maxLife) {
        s.active = false;
        if (s.mesh) s.mesh.visible = false;
        continue;
      }
      const t = s.age / s.maxLife;
      s.vy -= GRAVITY * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      const hSpeed = Math.sqrt(s.vx * s.vx + s.vz * s.vz);
      s.rx = Math.atan2(-s.vy, hSpeed);
      s.ry = Math.atan2(s.vx, s.vz);
      const sc = s.scale0 + (s.scale1 - s.scale0) * t;
      this.syncMesh(s, s.baseOpacity * (1 - t), sc, sc, 0.7 + 0.9 * (1 - t));
    }

    // 4. Glass shards (ballistic + tumble)
    for (let i = 0; i < SHARD_POOL; i++) {
      const s = this.shards[i];
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= s.maxLife) {
        s.active = false;
        if (s.mesh) s.mesh.visible = false;
        continue;
      }
      const t = s.age / s.maxLife;
      s.vy -= GRAVITY * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      s.rx += s.vrx * dt;
      s.ry += s.vry * dt;
      s.rz += s.vrz * dt;
      const sc = s.scale0 + (s.scale1 - s.scale0) * t;
      this.syncMesh(s, s.baseOpacity * (1 - t * t), sc, sc, sc);
    }

    // 5. Hood steam (rising soft puffs)
    for (let i = 0; i < STEAM_POOL; i++) {
      const s = this.steams[i];
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= s.maxLife) {
        s.active = false;
        if (s.mesh) s.mesh.visible = false;
        continue;
      }
      const t = s.age / s.maxLife;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      s.ry += s.vry * dt;
      const sc = s.scale0 + (s.scale1 - s.scale0) * t;
      this.syncMesh(s, s.baseOpacity * (1 - t), sc, sc, sc);
    }

    // 6. Water splash (upward burst + gravity)
    for (let i = 0; i < SPLASH_POOL; i++) {
      const s = this.splashes[i];
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= s.maxLife) {
        s.active = false;
        if (s.mesh) s.mesh.visible = false;
        continue;
      }
      const t = s.age / s.maxLife;
      s.vy -= GRAVITY * 0.65 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      s.ry += s.vry * dt;
      const sc = s.scale0 + (s.scale1 - s.scale0) * t;
      this.syncMesh(s, s.baseOpacity * (1 - t), sc, sc, sc);
    }
  }

  private clearPool(pool: ParticleSlot[]): void {
    for (let i = 0; i < pool.length; i++) {
      const s = pool[i];
      s.active = false;
      s.age = 0;
      if (s.mesh) s.mesh.visible = false;
      if (s.mat) s.mat.opacity = 0;
    }
  }

  /** Deactivates and hides all pooled effects immediately. */
  clear(): void {
    this.clearPool(this.skids);
    this.clearPool(this.drifts);
    this.clearPool(this.sparks);
    this.clearPool(this.shards);
    this.clearPool(this.steams);
    this.clearPool(this.splashes);
    this.skidHead = 0;
    this.driftHead = 0;
    this.sparkHead = 0;
    this.shardHead = 0;
    this.steamHead = 0;
    this.splashHead = 0;
  }

  private countActive(pool: ParticleSlot[]): number {
    let n = 0;
    for (let i = 0; i < pool.length; i++) {
      if (pool[i].active) n++;
    }
    return n;
  }

  /** Returns active counts per ring-buffer pool. */
  getActiveCounts(): SurfaceFxCounts {
    return {
      skids: this.countActive(this.skids),
      drift: this.countActive(this.drifts),
      sparks: this.countActive(this.sparks),
      shards: this.countActive(this.shards),
      steam: this.countActive(this.steams),
      splash: this.countActive(this.splashes),
    };
  }

  private disposePool(pool: ParticleSlot[]): void {
    for (let i = 0; i < pool.length; i++) {
      pool[i].mat?.dispose();
      pool[i].mat = null;
      pool[i].mesh = null;
      pool[i].active = false;
    }
  }

  /** Removes FX group from scene and disposes all GPU resources. */
  dispose(): void {
    this.disposePool(this.skids);
    this.disposePool(this.drifts);
    this.disposePool(this.sparks);
    this.disposePool(this.shards);
    this.disposePool(this.steams);
    this.disposePool(this.splashes);

    this.skidGeo?.dispose();
    this.puffGeo?.dispose();
    this.sparkGeo?.dispose();
    this.shardGeo?.dispose();
    this.puffTex?.dispose();

    if (this.group && this.scene) {
      this.scene.remove(this.group);
    }
  }
}
