import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  CELEBRATION_PALETTE,
  CelebrationFxSystem,
  MAX_PARTICLES,
} from '@/gameplay/CelebrationFxSystem';

describe('CelebrationFxSystem', () => {
  it('uses exactly 1 InstancedMesh draw call with vertex-free instance colors and valid normals', () => {
    const scene = new THREE.Scene();
    const fx = new CelebrationFxSystem(scene);

    expect(fx.getDrawCallInfo()).toEqual({
      meshCount: 1,
      maxParticles: MAX_PARTICLES,
    });
    expect(scene.children).toHaveLength(1);

    const mesh = scene.children[0];
    expect(mesh).toBeInstanceOf(THREE.InstancedMesh);
    const inst = mesh as THREE.InstancedMesh;
    expect(inst.count).toBe(MAX_PARTICLES);
    expect(inst.castShadow).toBe(false);
    expect(inst.receiveShadow).toBe(false);
    expect(inst.frustumCulled).toBe(false);
    expect(inst.material).toBeInstanceOf(THREE.MeshBasicMaterial);
    expect((inst.material as THREE.MeshBasicMaterial).vertexColors).toBe(false);
    expect(inst.instanceColor).not.toBeNull();
    expect(inst.geometry.getAttribute('normal')).toBeDefined();
    expect(CELEBRATION_PALETTE).toHaveLength(5);

    // Inactive particles start hidden at (0, -999, 0) with scale 0
    const mat = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    inst.getMatrixAt(0, mat);
    mat.decompose(pos, quat, scale);
    expect(pos.y).toBe(-999);
    expect(scale.x).toBe(0);
    expect(scale.y).toBe(0);
    expect(scale.z).toBe(0);

    fx.dispose();
  });

  it('skips instanceMatrix.needsUpdate when idle (activeCount === 0)', () => {
    const scene = new THREE.Scene();
    const fx = new CelebrationFxSystem(scene);
    const inst = scene.children[0] as THREE.InstancedMesh;

    const initialVersion = inst.instanceMatrix.version;
    const res1 = fx.update(0.016);
    const res2 = fx.update(0.1);
    expect(res1.burstCount).toBe(0);
    expect(res2.burstCount).toBe(0);
    expect(inst.instanceMatrix.version).toBe(initialVersion);

    fx.dispose();
  });

  it('clamps active particle count to MAX_PARTICLES when over-bursting confetti', () => {
    const scene = new THREE.Scene();
    const fx = new CelebrationFxSystem(scene);

    fx.burstConfetti({ x: 0, y: 2, z: 0 }, MAX_PARTICLES * 3);
    expect(fx.getActiveCount()).toBe(MAX_PARTICLES);

    fx.burstConfetti({ x: 5, y: 3, z: -2 }, 40);
    expect(fx.getActiveCount()).toBe(MAX_PARTICLES);

    fx.dispose();
  });

  it('decays confetti particles cleanly back to 0 active and hides expired instances', () => {
    const scene = new THREE.Scene();
    const fx = new CelebrationFxSystem(scene);
    const inst = scene.children[0] as THREE.InstancedMesh;

    fx.burstConfetti({ x: 10, y: 5, z: -4 }, 32);
    expect(fx.getActiveCount()).toBe(32);

    // Step forward past max confetti lifetime (~2.55s)
    for (let i = 0; i < 40; i++) {
      fx.update(0.1);
    }

    expect(fx.getActiveCount()).toBe(0);

    const versionWhenIdle = inst.instanceMatrix.version;
    fx.update(0.016);
    expect(inst.instanceMatrix.version).toBe(versionWhenIdle);

    // Confirm slot 0 is hidden again
    const mat = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    inst.getMatrixAt(0, mat);
    mat.decompose(pos, quat, scale);
    expect(pos.y).toBe(-999);
    expect(scale.lengthSq()).toBe(0);

    fx.dispose();
  });

  it('delays launchFirework explosion and returns burstCount > 0 on detonation', () => {
    const scene = new THREE.Scene();
    const fx = new CelebrationFxSystem(scene);

    fx.launchFirework({ x: -200, y: 2, z: 0 }, 35);
    expect(fx.getActiveCount()).toBe(1); // Rising comet

    let totalBursts = 0;
    let sawDelayedExplosion = false;
    const early = fx.update(0.1);
    expect(early.burstCount).toBe(0);

    for (let i = 0; i < 20; i++) {
      const { burstCount } = fx.update(0.1);
      if (burstCount > 0) {
        sawDelayedExplosion = true;
        expect(fx.getActiveCount()).toBeGreaterThan(10);
      }
      totalBursts += burstCount;
    }

    expect(sawDelayedExplosion).toBe(true);
    expect(totalBursts).toBe(1);

    // Let sparks decay completely
    for (let i = 0; i < 30; i++) {
      fx.update(0.1);
    }
    expect(fx.getActiveCount()).toBe(0);

    fx.dispose();
  });

  it('fires 3 staggered bursts over Sunset Pier on launchPierShow()', () => {
    const scene = new THREE.Scene();
    const fx = new CelebrationFxSystem(scene);
    const inst = scene.children[0] as THREE.InstancedMesh;

    fx.launchPierShow();

    const burstTicks: number[] = [];
    let totalBursts = 0;
    const burstPositionsX: number[] = [];
    const mat = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();

    for (let tick = 1; tick <= 40; tick++) {
      const { burstCount } = fx.update(0.1);
      if (burstCount > 0) {
        burstTicks.push(tick);
        totalBursts += burstCount;

        // Sample active particle x coordinate to confirm Sunset Pier vicinity (x ~ -210)
        for (let i = 0; i < MAX_PARTICLES; i++) {
          inst.getMatrixAt(i, mat);
          mat.decompose(pos, quat, scale);
          if (pos.y > 10 && scale.lengthSq() > 0) {
            burstPositionsX.push(pos.x);
            break;
          }
        }
      }
    }

    expect(totalBursts).toBe(3);
    expect(burstTicks.length).toBeGreaterThanOrEqual(2);
    expect(burstTicks[burstTicks.length - 1]).toBeGreaterThan(burstTicks[0]);
    for (const bx of burstPositionsX) {
      expect(bx).toBeGreaterThan(-240);
      expect(bx).toBeLessThan(-180);
    }

    fx.dispose();
  });

  it('clears active particles and queued shells on reset(), and cleans up safely on dispose()', () => {
    const scene = new THREE.Scene();
    const fx = new CelebrationFxSystem(scene);

    fx.burstConfetti({ x: 0, y: 1, z: 0 }, 24);
    fx.launchPierShow();
    expect(fx.getActiveCount()).toBeGreaterThan(0);

    fx.reset();
    expect(fx.getActiveCount()).toBe(0);

    // Queued pier show shells should also be cancelled
    let postResetBursts = 0;
    for (let i = 0; i < 30; i++) {
      postResetBursts += fx.update(0.1).burstCount;
    }
    expect(postResetBursts).toBe(0);

    fx.dispose();
    expect(scene.children).toHaveLength(0);

    // Idempotent & safe post-dispose calls
    expect(() => {
      fx.dispose();
      fx.reset();
      fx.burstConfetti({ x: 0, y: 0, z: 0 }, 10);
      fx.launchFirework({ x: 0, y: 0, z: 0 });
      fx.launchPierShow();
      expect(fx.update(0.016).burstCount).toBe(0);
    }).not.toThrow();
  });
});
