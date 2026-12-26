import * as THREE from 'three';

export const MAX_PARTICLES = 240;
const MAX_SHELLS = 16;
const HIDDEN_Y = -999;

/** Manila Bay festive color palette used via vertex-free InstancedMesh.setColorAt. */
export const CELEBRATION_PALETTE = [
  0xfbbf24, // Manila gold
  0x2dd4bf, // coastal teal
  0xfb7185, // coral
  0x38bdf8, // electric cyan
  0xfef3c7, // warm cream
] as const;

export interface CelebrationOrigin {
  x: number;
  y: number;
  z: number;
}

export interface CelebrationUpdateResult {
  burstCount: number;
}

export interface CelebrationDrawCallInfo {
  meshCount: number;
  maxParticles: number;
}

const enum ParticleKind {
  Confetti = 0,
  Comet = 1,
  FireworkSpark = 2,
}

interface PooledParticle {
  active: boolean;
  kind: ParticleKind;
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
  sx: number;
  sy: number;
  sz: number;
}

interface FireworkShell {
  active: boolean;
  delay: number;
  flightElapsed: number;
  flightDuration: number;
  startX: number;
  startY: number;
  startZ: number;
  targetY: number;
  primaryColorIdx: number;
  accentColorIdx: number;
  cometParticleIdx: number;
  sparkCount: number;
}

const CONFETTI_DEFAULT_COUNT = 36;
const CONFETTI_GRAVITY = 9.8;
const CONFETTI_DRAG_H = 1.55;
const CONFETTI_DRAG_V = 0.65;

const FIREWORK_DEFAULT_HEIGHT = 32;
const FIREWORK_FLIGHT_SECONDS = 0.68;
const FIREWORK_SPARK_COUNT = 36;
const FIREWORK_GRAVITY = 4.2;
const FIREWORK_DRAG = 2.1;

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

function createParticle(): PooledParticle {
  return {
    active: false,
    kind: ParticleKind.Confetti,
    age: 0,
    maxLife: 1,
    x: 0,
    y: HIDDEN_Y,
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
    sx: 1,
    sy: 1,
    sz: 1,
  };
}

function createShell(): FireworkShell {
  return {
    active: false,
    delay: 0,
    flightElapsed: 0,
    flightDuration: FIREWORK_FLIGHT_SECONDS,
    startX: 0,
    startY: 0,
    startZ: 0,
    targetY: FIREWORK_DEFAULT_HEIGHT,
    primaryColorIdx: 0,
    accentColorIdx: 4,
    cometParticleIdx: -1,
    sparkCount: FIREWORK_SPARK_COUNT,
  };
}

function isFiniteCoord(v: number): boolean {
  return Number.isFinite(v);
}

/**
 * Single-draw-call pooled confetti & Manila Bay firework burst system.
 * Uses one THREE.InstancedMesh with pre-allocated typed/object pools and zero
 * Three.js math allocations inside `update(dt)`.
 */
export class CelebrationFxSystem {
  private readonly scene: THREE.Scene;
  private readonly geometry: THREE.BoxGeometry;
  private readonly material: THREE.MeshBasicMaterial;
  private readonly mesh: THREE.InstancedMesh;

  private readonly particles: PooledParticle[];
  private readonly shells: FireworkShell[];

  // Pre-allocated scratch math objects (zero allocations in update)
  private readonly _pos = new THREE.Vector3();
  private readonly _quat = new THREE.Quaternion();
  private readonly _euler = new THREE.Euler();
  private readonly _scale = new THREE.Vector3();
  private readonly _mat = new THREE.Matrix4();
  private readonly _hiddenMat = new THREE.Matrix4();
  private readonly _color = new THREE.Color();

  private activeCount = 0;
  private particleCursor = 0;
  private shellCursor = 0;
  private paletteCursor = 0;
  private matrixDirty = false;
  private colorDirty = false;
  private disposed = false;

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    // Small crisp shard/box geometry with valid normals for WebGL & WebGPU MRT safety
    this.geometry = new THREE.BoxGeometry(0.32, 0.1, 0.44);
    this.material = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      toneMapped: false,
    });

    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, MAX_PARTICLES);
    this.mesh.name = 'CelebrationFxSystem';
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    this._pos.set(0, HIDDEN_Y, 0);
    this._quat.identity();
    this._scale.set(0, 0, 0);
    this._hiddenMat.compose(this._pos, this._quat, this._scale);

    this.particles = new Array<PooledParticle>(MAX_PARTICLES);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles[i] = createParticle();
      this.mesh.setMatrixAt(i, this._hiddenMat);
      this._color.setHex(CELEBRATION_PALETTE[i % CELEBRATION_PALETTE.length]);
      this.mesh.setColorAt(i, this._color);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) {
      this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      this.mesh.instanceColor.needsUpdate = true;
    }

    this.shells = new Array<FireworkShell>(MAX_SHELLS);
    for (let i = 0; i < MAX_SHELLS; i++) {
      this.shells[i] = createShell();
    }

    this.scene.add(this.mesh);
  }

  /**
   * Emits an upward festive confetti fan with gentle air drag, gravity, and
   * tumbling spin (used for Mission Complete, Trophy Unlock, Relic Pickup/Jackpot).
   */
  burstConfetti(origin: CelebrationOrigin, count = CONFETTI_DEFAULT_COUNT): void {
    if (this.disposed) return;
    if (!isFiniteCoord(origin.x) || !isFiniteCoord(origin.y) || !isFiniteCoord(origin.z)) return;
    if (!Number.isFinite(count)) return;

    const clampedCount = Math.max(0, Math.min(MAX_PARTICLES, Math.floor(count)));
    if (clampedCount === 0) return;

    for (let i = 0; i < clampedCount; i++) {
      const idx = this.acquireParticleSlot();
      const p = this.particles[idx];

      const angle = Math.random() * Math.PI * 2;
      const hSpeed = 2.6 + Math.random() * 5.2;

      p.active = true;
      p.kind = ParticleKind.Confetti;
      p.age = 0;
      p.maxLife = 1.45 + Math.random() * 1.1;
      p.x = origin.x + (Math.random() - 0.5) * 0.6;
      p.y = origin.y + 0.3 + Math.random() * 0.35;
      p.z = origin.z + (Math.random() - 0.5) * 0.6;
      p.vx = Math.cos(angle) * hSpeed;
      p.vy = 6.5 + Math.random() * 6.0;
      p.vz = Math.sin(angle) * hSpeed;
      p.rx = Math.random() * Math.PI * 2;
      p.ry = Math.random() * Math.PI * 2;
      p.rz = Math.random() * Math.PI * 2;
      p.vrx = (Math.random() - 0.5) * 16;
      p.vry = (Math.random() - 0.5) * 14;
      p.vrz = (Math.random() - 0.5) * 16;
      p.sx = 0.85 + Math.random() * 0.45;
      p.sy = 0.45;
      p.sz = 1.15 + Math.random() * 0.55;

      const colorHex = CELEBRATION_PALETTE[this.paletteCursor % CELEBRATION_PALETTE.length];
      this.paletteCursor = (this.paletteCursor + 1) % CELEBRATION_PALETTE.length;
      this.setSlotColor(idx, colorHex);
      this.writeParticleMatrix(idx, p, 1);
    }

    this.matrixDirty = true;
    this.colorDirty = true;
  }

  /**
   * Launches a firework shell from `origin` that climbs to `origin.y + burstHeight`
   * and detonates into a radial spherical chrysanthemum burst.
   */
  launchFirework(origin: CelebrationOrigin, burstHeight = FIREWORK_DEFAULT_HEIGHT): void {
    if (this.disposed) return;
    if (!isFiniteCoord(origin.x) || !isFiniteCoord(origin.y) || !isFiniteCoord(origin.z)) return;

    const safeHeight =
      Number.isFinite(burstHeight) && burstHeight > 1 ? Math.min(140, burstHeight) : FIREWORK_DEFAULT_HEIGHT;
    const primaryIdx = this.paletteCursor % CELEBRATION_PALETTE.length;
    const accentIdx = primaryIdx === 4 ? 0 : 4; // Pair warm cream sparkle core with main hue
    this.paletteCursor = (this.paletteCursor + 1) % CELEBRATION_PALETTE.length;

    this.queueShell(
      origin.x,
      origin.y,
      origin.z,
      safeHeight,
      0,
      FIREWORK_FLIGHT_SECONDS,
      primaryIdx,
      accentIdx,
      FIREWORK_SPARK_COUNT,
    );
  }

  /**
   * Queues 3 staggered golden, teal, and coral firework bursts over Sunset Pier
   * around `x = -210, z = 0`.
   */
  launchPierShow(): void {
    if (this.disposed) return;

    // 1. Manila gold + warm cream
    this.queueShell(-210, 2, -18, 34, 0.0, 0.62, 0, 4, 38);
    // 2. Coastal teal + electric cyan
    this.queueShell(-204, 2, 0, 40, 0.45, 0.68, 1, 3, 40);
    // 3. Coral + Manila gold
    this.queueShell(-214, 2, 18, 36, 0.9, 0.66, 2, 0, 38);
  }

  /**
   * Steps active particles and firework shells with zero Three.js allocations.
   * Returns `{ burstCount }` indicating how many firework explosions fired this tick.
   */
  update(dt: number): CelebrationUpdateResult {
    if (this.disposed || !Number.isFinite(dt) || dt <= 0) {
      return { burstCount: 0 };
    }

    let burstCount = 0;

    // 1. Step queued & ascending firework shells
    for (let i = 0; i < MAX_SHELLS; i++) {
      const shell = this.shells[i];
      if (!shell.active) continue;

      if (shell.delay > 0) {
        shell.delay -= dt;
        if (shell.delay > 0) continue;

        // Delay just elapsed: carry over remainder into flight time
        const overshoot = -shell.delay;
        shell.delay = 0;
        shell.flightElapsed += overshoot;
        this.spawnCometForShell(shell);
      } else {
        shell.flightElapsed += dt;
      }

      if (shell.flightElapsed >= shell.flightDuration) {
        this.detonateShell(shell);
        burstCount++;
        continue;
      }

      // Update ascending comet position along eased vertical climb
      if (shell.cometParticleIdx >= 0) {
        const p = this.particles[shell.cometParticleIdx];
        if (p.active && p.kind === ParticleKind.Comet) {
          const u = Math.max(0, Math.min(1, shell.flightElapsed / shell.flightDuration));
          const easeOut = 1 - (1 - u) * (1 - u);
          p.x = shell.startX;
          p.y = shell.startY + (shell.targetY - shell.startY) * easeOut;
          p.z = shell.startZ;
          this.writeParticleMatrix(shell.cometParticleIdx, p, 1);
          this.matrixDirty = true;
        }
      }
    }

    // 2. Skip matrix work & GPU upload completely when idle
    if (this.activeCount === 0 && !this.matrixDirty && !this.colorDirty) {
      return { burstCount };
    }

    const confettiDragH = Math.exp(-CONFETTI_DRAG_H * dt);
    const confettiDragV = Math.exp(-CONFETTI_DRAG_V * dt);
    const sparkDrag = Math.exp(-FIREWORK_DRAG * dt);

    let anyUpdated = false;

    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;

      // Comets are driven directly by their owning FireworkShell above
      if (p.kind === ParticleKind.Comet) {
        continue;
      }

      p.age += dt;
      if (p.age >= p.maxLife) {
        p.active = false;
        p.y = HIDDEN_Y;
        this.activeCount--;
        this.mesh.setMatrixAt(i, this._hiddenMat);
        anyUpdated = true;
        continue;
      }

      const lifeT = p.age / p.maxLife;
      let scaleMul = 1;

      if (p.kind === ParticleKind.Confetti) {
        p.vx *= confettiDragH;
        p.vz *= confettiDragH;
        p.vy = (p.vy - CONFETTI_GRAVITY * dt) * confettiDragV;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.rx += p.vrx * dt;
        p.ry += p.vry * dt;
        p.rz += p.vrz * dt;
        if (lifeT > 0.65) {
          scaleMul = Math.max(0, 1 - (lifeT - 0.65) / 0.35);
        }
      } else {
        // ParticleKind.FireworkSpark
        p.vx *= sparkDrag;
        p.vy = p.vy * sparkDrag - FIREWORK_GRAVITY * dt;
        p.vz *= sparkDrag;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.rx += p.vrx * dt;
        p.ry += p.vry * dt;
        p.rz += p.vrz * dt;
        if (lifeT > 0.55) {
          scaleMul = Math.max(0, 1 - (lifeT - 0.55) / 0.45);
        }
      }

      this.writeParticleMatrix(i, p, scaleMul);
      anyUpdated = true;
    }

    if (anyUpdated || this.matrixDirty) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.matrixDirty = false;
    }
    if (this.colorDirty && this.mesh.instanceColor) {
      this.mesh.instanceColor.needsUpdate = true;
      this.colorDirty = false;
    }

    return { burstCount };
  }

  getActiveCount(): number {
    return this.activeCount;
  }

  getDrawCallInfo(): CelebrationDrawCallInfo {
    return {
      meshCount: 1,
      maxParticles: MAX_PARTICLES,
    };
  }

  /** Clears all active particles and queued firework shells immediately. */
  reset(): void {
    if (this.disposed) return;

    for (let i = 0; i < MAX_SHELLS; i++) {
      this.shells[i].active = false;
      this.shells[i].cometParticleIdx = -1;
    }

    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      p.active = false;
      p.age = 0;
      p.y = HIDDEN_Y;
      this.mesh.setMatrixAt(i, this._hiddenMat);
    }

    this.activeCount = 0;
    this.particleCursor = 0;
    this.shellCursor = 0;
    this.matrixDirty = false;
    this.colorDirty = false;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** Removes the pooled mesh from the scene and releases GPU resources. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    for (let i = 0; i < MAX_SHELLS; i++) {
      this.shells[i].active = false;
      this.shells[i].cometParticleIdx = -1;
    }
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles[i].active = false;
    }
    this.activeCount = 0;

    this.scene.remove(this.mesh);
    this.geometry.dispose();
    this.material.dispose();
  }

  private queueShell(
    x: number,
    y: number,
    z: number,
    burstHeight: number,
    delay: number,
    flightDuration: number,
    primaryColorIdx: number,
    accentColorIdx: number,
    sparkCount: number,
  ): void {
    const shell = this.shells[this.shellCursor];
    this.shellCursor = (this.shellCursor + 1) % MAX_SHELLS;

    // If overwriting an active ascending shell, release its comet cleanly
    if (shell.active && shell.cometParticleIdx >= 0) {
      this.deactivateParticle(shell.cometParticleIdx);
    }

    shell.active = true;
    shell.delay = Math.max(0, delay);
    shell.flightElapsed = 0;
    shell.flightDuration = Math.max(0.05, flightDuration);
    shell.startX = x;
    shell.startY = y;
    shell.startZ = z;
    shell.targetY = y + burstHeight;
    shell.primaryColorIdx = primaryColorIdx;
    shell.accentColorIdx = accentIdxOrFallback(accentColorIdx);
    shell.cometParticleIdx = -1;
    shell.sparkCount = Math.max(8, Math.min(64, sparkCount));

    if (shell.delay === 0) {
      this.spawnCometForShell(shell);
    }
  }

  private spawnCometForShell(shell: FireworkShell): void {
    const idx = this.acquireParticleSlot();
    const p = this.particles[idx];

    p.active = true;
    p.kind = ParticleKind.Comet;
    p.age = 0;
    p.maxLife = shell.flightDuration + 0.5;
    p.x = shell.startX;
    p.y = shell.startY;
    p.z = shell.startZ;
    p.vx = 0;
    p.vy = 0;
    p.vz = 0;
    p.rx = 0;
    p.ry = 0;
    p.rz = 0;
    p.vrx = 0;
    p.vry = 0;
    p.vrz = 0;
    p.sx = 0.9;
    p.sy = 2.6;
    p.sz = 0.9;

    this.setSlotColor(idx, CELEBRATION_PALETTE[4]); // warm cream glowing rocket
    this.writeParticleMatrix(idx, p, 1);
    shell.cometParticleIdx = idx;
    this.matrixDirty = true;
    this.colorDirty = true;
  }

  private detonateShell(shell: FireworkShell): void {
    if (shell.cometParticleIdx >= 0) {
      this.deactivateParticle(shell.cometParticleIdx);
      shell.cometParticleIdx = -1;
    }

    const bx = shell.startX;
    const by = shell.targetY;
    const bz = shell.startZ;
    const count = shell.sparkCount;
    const primaryHex = CELEBRATION_PALETTE[shell.primaryColorIdx % CELEBRATION_PALETTE.length];
    const accentHex = CELEBRATION_PALETTE[shell.accentColorIdx % CELEBRATION_PALETTE.length];
    const phaseOffset = Math.random() * Math.PI * 2;

    for (let i = 0; i < count; i++) {
      const idx = this.acquireParticleSlot();
      const p = this.particles[idx];

      // Balanced spherical Fibonacci chrysanthemum distribution with slight jitter
      const yDir = 1 - (2 * (i + 0.5)) / count;
      const radiusAtY = Math.sqrt(Math.max(0, 1 - yDir * yDir));
      const theta = GOLDEN_ANGLE * i + phaseOffset;

      const isInnerCore = i % 4 === 0;
      const speed = isInnerCore
        ? 8.5 + Math.random() * 4.5
        : 14.5 + Math.random() * 6.5;

      const dx = Math.cos(theta) * radiusAtY;
      const dz = Math.sin(theta) * radiusAtY;
      const vx = dx * speed;
      const vy = yDir * speed;
      const vz = dz * speed;

      p.active = true;
      p.kind = ParticleKind.FireworkSpark;
      p.age = 0;
      p.maxLife = isInnerCore ? 1.05 + Math.random() * 0.4 : 1.35 + Math.random() * 0.5;
      p.x = bx;
      p.y = by;
      p.z = bz;
      p.vx = vx;
      p.vy = vy;
      p.vz = vz;
      p.rx = Math.atan2(vy, Math.sqrt(vx * vx + vz * vz));
      p.ry = Math.atan2(vx, vz);
      p.rz = 0;
      p.vrx = (Math.random() - 0.5) * 4;
      p.vry = (Math.random() - 0.5) * 4;
      p.vrz = (Math.random() - 0.5) * 4;
      p.sx = isInnerCore ? 1.05 : 0.85;
      p.sy = isInnerCore ? 1.05 : 0.85;
      p.sz = isInnerCore ? 1.25 : 2.1;

      this.setSlotColor(idx, isInnerCore ? accentHex : primaryHex);
      this.writeParticleMatrix(idx, p, 1);
    }

    shell.active = false;
    this.matrixDirty = true;
    this.colorDirty = true;
  }

  private acquireParticleSlot(): number {
    // Prefer an inactive slot before wrapping over an active one
    for (let offset = 0; offset < MAX_PARTICLES; offset++) {
      const idx = (this.particleCursor + offset) % MAX_PARTICLES;
      if (!this.particles[idx].active) {
        this.particleCursor = (idx + 1) % MAX_PARTICLES;
        this.activeCount++;
        return idx;
      }
    }

    // Pool full: recycle oldest slot cleanly without exceeding MAX_PARTICLES
    const idx = this.particleCursor;
    this.particleCursor = (idx + 1) % MAX_PARTICLES;
    // Slot was already active, so activeCount stays clamped at MAX_PARTICLES
    return idx;
  }

  private deactivateParticle(idx: number): void {
    const p = this.particles[idx];
    if (!p.active) return;
    p.active = false;
    p.y = HIDDEN_Y;
    this.activeCount--;
    this.mesh.setMatrixAt(idx, this._hiddenMat);
    this.matrixDirty = true;
  }

  private setSlotColor(idx: number, hex: number): void {
    this._color.setHex(hex);
    this.mesh.setColorAt(idx, this._color);
  }

  private writeParticleMatrix(idx: number, p: PooledParticle, scaleMul: number): void {
    this._pos.set(p.x, p.y, p.z);
    this._euler.set(p.rx, p.ry, p.rz);
    this._quat.setFromEuler(this._euler);
    this._scale.set(p.sx * scaleMul, p.sy * scaleMul, p.sz * scaleMul);
    this._mat.compose(this._pos, this._quat, this._scale);
    this.mesh.setMatrixAt(idx, this._mat);
  }
}

function accentIdxOrFallback(idx: number): number {
  return idx >= 0 && idx < CELEBRATION_PALETTE.length ? idx : 4;
}
