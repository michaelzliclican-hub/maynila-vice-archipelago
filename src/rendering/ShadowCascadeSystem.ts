import * as THREE from 'three';
import type { GraphicsSettings } from '@/engine/types';

interface CascadeSpec {
  halfExtent: number;
  resolution: number;
  weight: number;
  bias: number;
  normalBias: number;
  radius: number;
  lightDistance: number;
  near: number;
  far: number;
}

interface CascadeEntry extends CascadeSpec {
  light: THREE.DirectionalLight;
}

const WORLD_UP = new THREE.Vector3(0, 1, 0);
const FALLBACK_UP = new THREE.Vector3(0, 0, 1);

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Builds deterministic cascade frustum, resolution, bias, and lighting-weight specs.
 * Total weight across all active cascades strictly sums to 1.0 so scene exposure stays
 * identical across Low (1), Medium (2), High (3), and Ultra-Max (3) presets.
 */
function buildCascadeSpecs(settings: GraphicsSettings): CascadeSpec[] {
  const res = settings.shadowResolution;
  const dist = clamp(settings.shadowDistance, 80, 350);

  if (settings.shadowCascades === 1) {
    const lightDistance = Math.max(200, dist * 1.25);
    return [
      {
        halfExtent: dist,
        resolution: res,
        weight: 1.0,
        bias: -0.00036,
        normalBias: 0.042,
        radius: 2.0,
        lightDistance,
        near: 10,
        far: Math.max(460, lightDistance * 2.25),
      },
    ];
  }

  if (settings.shadowCascades === 2) {
    const nearExtent = Math.min(32, dist * 0.42);
    const farDist = Math.max(260, dist * 1.2);
    return [
      {
        halfExtent: nearExtent,
        resolution: res,
        weight: 0.62,
        bias: -0.0002,
        normalBias: 0.016,
        radius: 1.5,
        lightDistance: 190,
        near: 6,
        far: 400,
      },
      {
        halfExtent: dist,
        resolution: Math.min(2048, res),
        weight: 0.38,
        bias: -0.00046,
        normalBias: 0.052,
        radius: 2.4,
        lightDistance: farDist,
        near: 10,
        far: Math.max(580, farDist * 2.25),
      },
    ];
  }

  // 3 Cascades (High / Ultra-Max):
  // Near (0-25m) razor-sharp contact shadows, Mid (0-90m) boulevard/palms, Far (0-shadowDistance) skyline
  const nearExtent = Math.min(25, dist * 0.35);
  const midExtent = Math.min(90, Math.max(42, dist * 0.52));
  const farLightDist = Math.max(330, dist * 1.18);

  return [
    {
      halfExtent: nearExtent,
      resolution: res,
      weight: 0.5,
      bias: -0.00016,
      normalBias: 0.011,
      radius: 1.35,
      lightDistance: 180,
      near: 5,
      far: 380,
    },
    {
      halfExtent: midExtent,
      resolution: Math.min(2048, res),
      weight: 0.3,
      bias: -0.0003,
      normalBias: 0.03,
      radius: 1.95,
      lightDistance: 235,
      near: 8,
      far: 500,
    },
    {
      halfExtent: dist,
      resolution: Math.min(1024, res),
      weight: 0.2,
      bias: -0.00052,
      normalBias: 0.072,
      radius: 2.75,
      lightDistance: farLightDist,
      near: 10,
      far: Math.max(720, farLightDist * 2.25),
    },
  ];
}

/**
 * Tier 1 Next-Gen Cascaded Shadow Maps (CSM) with light-space texel snapping
 * and live runtime reconfiguration across Low / Medium / High / Ultra-Max presets.
 */
export class ShadowCascadeSystem {
  private readonly scene: THREE.Scene;
  private cascades: CascadeEntry[] = [];
  private structureKey = '';

  // Cached last frame lighting inputs so live applySettings() updates immediately even while paused
  private hasUpdated = false;
  private readonly lastFocusPos = new THREE.Vector3();
  private readonly lastLightDir = new THREE.Vector3(-0.85, 0.45, 0.25).normalize();
  private readonly lastSunColor = new THREE.Color('#ffb468');
  private lastSunIntensity = 2.85;

  // Per-cascade update throttling state:
  // - Cascade 0 (near, 0-25m): autoUpdate = true, every frame (crisp hero/vehicle shadows)
  // - Cascade 1 (mid, 0-90m): every 2nd frame (even frames), unless teleport (>8m) or sharp sun shift
  // - Cascade 2 (far, 0-shadowDistance): every 4th frame (staggered on frame%4===1), unless teleport (>20m) or sharp sun shift
  private frameCounter = 0;
  private forceFullUpdate = true;
  private readonly lastMidPos = new THREE.Vector3();
  private readonly lastFarPos = new THREE.Vector3();
  private readonly lastSunDir = new THREE.Vector3(-0.85, 0.45, 0.25).normalize();
  private readonly lastMidSunDir = new THREE.Vector3(-0.85, 0.45, 0.25).normalize();
  private readonly lastFarSunDir = new THREE.Vector3(-0.85, 0.45, 0.25).normalize();

  // Reusable scratch vectors (zero per-frame heap allocations)
  private readonly tmpLightDir = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3();
  private readonly tmpFocus = new THREE.Vector3();
  private readonly tmpSnapped = new THREE.Vector3();

  constructor(scene: THREE.Scene, settings: GraphicsSettings) {
    this.scene = scene;
    this.applySettings(settings);
  }

  applySettings(settings: GraphicsSettings): void {
    const specs = buildCascadeSpecs(settings);
    const nextKey = `${specs.length}|${specs.map((s) => s.resolution).join(',')}`;

    if (nextKey !== this.structureKey) {
      this.clearCascades();
      this.structureKey = nextKey;

      for (let i = 0; i < specs.length; i++) {
        const spec = specs[i];
        const light = new THREE.DirectionalLight(this.lastSunColor, this.lastSunIntensity * spec.weight);
        light.name = `csm-sun-cascade-${i}`;
        light.castShadow = true;
        light.shadow.mapSize.set(spec.resolution, spec.resolution);
        // Only the near cascade (index 0) auto-updates every frame; mid/far are driven by needsUpdate throttling.
        light.shadow.autoUpdate = i === 0;
        light.shadow.needsUpdate = true;
        this.applyCascadeParams(light, spec);

        this.scene.add(light);
        this.scene.add(light.target);
        this.cascades.push({ ...spec, light });
      }
    } else {
      // Fast zero-allocation live update when only shadowDistance or continuous params change
      for (let i = 0; i < specs.length; i++) {
        const spec = specs[i];
        const entry = this.cascades[i];
        entry.halfExtent = spec.halfExtent;
        entry.weight = spec.weight;
        entry.bias = spec.bias;
        entry.normalBias = spec.normalBias;
        entry.radius = spec.radius;
        entry.lightDistance = spec.lightDistance;
        entry.near = spec.near;
        entry.far = spec.far;
        this.applyCascadeParams(entry.light, spec);
      }
    }

    this.forceFullUpdate = true;

    if (this.hasUpdated) {
      this.update(this.lastFocusPos, this.lastLightDir, this.lastSunColor, this.lastSunIntensity);
    }
  }

  private applyCascadeParams(light: THREE.DirectionalLight, spec: CascadeSpec): void {
    const cam = light.shadow.camera;
    cam.left = -spec.halfExtent;
    cam.right = spec.halfExtent;
    cam.top = spec.halfExtent;
    cam.bottom = -spec.halfExtent;
    cam.near = spec.near;
    cam.far = spec.far;
    cam.updateProjectionMatrix();

    light.shadow.bias = spec.bias;
    light.shadow.normalBias = spec.normalBias;
    light.shadow.radius = spec.radius;
  }

  update(
    focusPos: THREE.Vector3,
    lightDir: THREE.Vector3,
    sunColor: THREE.Color,
    sunIntensity: number,
  ): void {
    this.hasUpdated = true;
    this.lastFocusPos.copy(focusPos);
    this.lastSunColor.copy(sunColor);
    this.lastSunIntensity = sunIntensity;

    this.tmpLightDir.copy(lightDir);
    if (this.tmpLightDir.lengthSq() < 1e-6) {
      this.tmpLightDir.set(0.3, 0.9, 0.2).normalize();
    } else {
      this.tmpLightDir.normalize();
    }
    this.lastLightDir.copy(this.tmpLightDir);

    // Build light-space orthonormal basis matching Three.js Object3D.lookAt
    // so orthographic shadow texels stay strictly locked to world coordinates while driving.
    const upRef = Math.abs(this.tmpLightDir.y) > 0.995 ? FALLBACK_UP : WORLD_UP;
    this.tmpRight.crossVectors(upRef, this.tmpLightDir).normalize();
    this.tmpUp.crossVectors(this.tmpLightDir, this.tmpRight).normalize();

    // Anchor on the ground plane (y = 0) so suspension bounce never causes vertical shadow shimmer
    this.tmpFocus.set(focusPos.x, 0, focusPos.z);

    const projU = this.tmpFocus.dot(this.tmpRight);
    const projV = this.tmpFocus.dot(this.tmpUp);
    const projW = this.tmpFocus.dot(this.tmpLightDir);

    const safeIntensity = Math.max(0, sunIntensity);
    this.frameCounter++;
    const force = this.forceFullUpdate;
    const cascadeCount = this.cascades.length;

    // Interleave mid (even frames) and far (frame % 4 === 1) so 3-cascade mode paces 2->2->2->1
    // shadow passes per 4 frames instead of spiking 3->1->2->1.
    // Distance thresholds only break cadence on teleports/cuts (>8m mid, >20m far), NEVER during normal driving/racing.
    const shouldUpdateMid =
      force ||
      this.frameCounter % 2 === 0 ||
      this.tmpFocus.distanceToSquared(this.lastMidPos) > 64.0 ||
      this.tmpLightDir.dot(this.lastMidSunDir) < 0.9995;

    const shouldUpdateFar =
      force ||
      (cascadeCount === 3 ? this.frameCounter % 4 === 1 : this.frameCounter % 2 === 1) ||
      this.tmpFocus.distanceToSquared(this.lastFarPos) > 400.0 ||
      this.tmpLightDir.dot(this.lastFarSunDir) < 0.999;

    let updatedMid = false;
    let updatedFar = false;

    for (let i = 0; i < cascadeCount; i++) {
      const c = this.cascades[i];
      // Keep color/intensity live every frame so exposure & cloud dimming never step
      c.light.color.copy(sunColor);
      c.light.intensity = safeIntensity * c.weight;

      const isMid = cascadeCount === 3 && i === 1;
      const isFar = cascadeCount >= 2 && i === cascadeCount - 1;
      if (isMid && !shouldUpdateMid) continue;
      if (isFar && !shouldUpdateFar) continue;

      const texelSize = (c.halfExtent * 2) / c.resolution;
      const snappedU = Math.round(projU / texelSize) * texelSize;
      const snappedV = Math.round(projV / texelSize) * texelSize;

      this.tmpSnapped
        .set(0, 0, 0)
        .addScaledVector(this.tmpRight, snappedU)
        .addScaledVector(this.tmpUp, snappedV)
        .addScaledVector(this.tmpLightDir, projW);

      c.light.target.position.copy(this.tmpSnapped);
      c.light.target.updateMatrixWorld();

      c.light.position.copy(this.tmpSnapped).addScaledVector(this.tmpLightDir, c.lightDistance);
      c.light.updateMatrixWorld();

      if (i > 0) {
        c.light.shadow.needsUpdate = true;
      }
      if (isMid) updatedMid = true;
      if (isFar) updatedFar = true;
    }

    if (updatedMid) {
      this.lastMidPos.copy(this.tmpFocus);
      this.lastMidSunDir.copy(this.tmpLightDir);
    }
    if (updatedFar) {
      this.lastFarPos.copy(this.tmpFocus);
      this.lastFarSunDir.copy(this.tmpLightDir);
    }
    this.lastSunDir.copy(this.tmpLightDir);
    this.forceFullUpdate = false;
  }

  forceUpdate(): void {
    this.forceFullUpdate = true;
  }

  getActiveCascadeCount(): number {
    return this.cascades.length;
  }

  getTotalIntensityWeight(): number {
    let sum = 0;
    for (const c of this.cascades) sum += c.weight;
    return sum;
  }

  private clearCascades(): void {
    for (const c of this.cascades) {
      this.scene.remove(c.light);
      this.scene.remove(c.light.target);
      c.light.shadow.dispose();
      c.light.dispose();
    }
    this.cascades.length = 0;
    this.structureKey = '';
    this.forceFullUpdate = true;
  }

  dispose(): void {
    this.clearCascades();
  }
}
