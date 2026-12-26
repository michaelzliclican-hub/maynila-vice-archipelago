import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { Vec3, VehicleType } from '@/engine/types';
import type { ProceduralTexturePack } from '@/rendering/proceduralTextures';
import {
  createContactShadowMesh,
  createVehicleRig,
  getSharedMistTexture,
  type VehicleRig,
} from './VehicleFactory';
import { VEHICLE_SPECS, type VehicleSpec } from './VehicleSpecs';
import { applyImpactDamage, getDamageStage, type DamageStage } from './VehicleDamage';
import {
  computeTuningMultipliers,
  type TuningMultipliers,
  type VehicleCustomLook,
  type VehicleTuning,
} from './GarageSystem';
import { computeBuoyancyAccel, getWaveHeight, isPointInRiver } from './WaterPhysics';

// Syncs live atmosphere nightFactor from Engine's parked-vehicle loop to the player-driven vehicle
// even when PlayerController.update() is invoked with its original 6-argument signature.
let lastObservedNightFactor = 0.28;

const NS_AVENUES: ReadonlyArray<{ x: number; halfWidth: number }> = [
  { x: -130, halfWidth: 10 },
  { x: -30, halfWidth: 8 },
  { x: 70, halfWidth: 8 },
  { x: 170, halfWidth: 8 },
];
const EW_STREETS: ReadonlyArray<number> = [-210, -110, -10, 90, 190];

function getSurfaceGroundHeight(x: number, z: number): number {
  // Elevated Metro Skyway deck (x = 170, z = -195..135, deckY = 9.2) + south/north ramps
  if (Math.abs(x - 170) <= 7.5) {
    if (z >= -195 && z <= 135) return 9.2;
    if (z > 135 && z <= 197) return 9.2 * (1 - (z - 135) / 62);
    if (z < -195 && z >= -257) return 9.2 * (1 - (-195 - z) / 62);
  }
  if (x <= -174 && x >= -242 && z >= -16 && z <= 16) return 0.4;
  if (x >= -175 && x <= -140 && z >= -245 && z <= 235) return 0.345;
  if (Math.hypot(x - 10, z - 40) <= 12.5) return 0.2;
  if (x >= -22 && x <= 62 && z >= -2 && z <= 82) return 0.14;
  if (z >= -343 && z <= -327 && x >= -140 && x <= 186) return 0.09;
  if (x >= -140 && x <= 186) {
    for (const sz of EW_STREETS) {
      if (Math.abs(z - sz) <= 8) return 0.09;
    }
  }
  if (z >= -220 && z <= 200) {
    for (const ave of NS_AVENUES) {
      if (Math.abs(x - ave.x) <= ave.halfWidth) return 0.08;
    }
  }
  // Pasig bridges extending Ayala (x = -30) & Intramuros (x = 70) northward to North Harbor (z in [-338, -206])
  if (z >= -338 && z <= -206 && (Math.abs(x + 30) <= 8 || Math.abs(x - 70) <= 8)) {
    return 0.08;
  }
  return 0.0;
}

const FX_POOL_SIZE = 44;

interface MistParticle {
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  active: boolean;
  age: number;
  maxAge: number;
  vel: THREE.Vector3;
  baseScale: number;
  endScale: number;
  peakOpacity: number;
  rotSpeed: number;
  gravity: number;
  drag: number;
}

// Reusable scratch math objects for zero per-frame allocations in updateFx / syncVisuals
const _tmpQuat = new THREE.Quaternion();
const _tmpRollQuat = new THREE.Quaternion();
const _tmpFwd = new THREE.Vector3();
const _tmpRight = new THREE.Vector3();
const _tmpUp = new THREE.Vector3();
const _tmpEmitPos = new THREE.Vector3();
const _tmpLocal = new THREE.Vector3();
const _tmpColor = new THREE.Color();

function ensureSpriteNormalAttribute(sprite: THREE.Sprite): void {
  const geom = sprite.geometry;
  if (!geom || geom.hasAttribute('normal')) return;
  const pos = geom.getAttribute('position');
  if (!pos || pos.count <= 0) return;
  const normals = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    normals[i * 3 + 2] = 1;
  }
  geom.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
}

export interface VehicleInput {
  throttle: number; // -1..1
  steer: number; // -1..1 (positive = left)
  handbrake: boolean;
}

export class DrivableVehicle {
  public readonly id: string;
  public readonly type: VehicleType;
  public readonly label: string;
  public readonly isHero: boolean;
  public readonly colorIndex: number;
  public readonly spec: VehicleSpec;
  public readonly body: RAPIER.RigidBody;
  public readonly collider: RAPIER.Collider;
  public readonly controller: RAPIER.DynamicRayCastVehicleController;
  public readonly rig: VehicleRig;
  private currentSteer = 0;
  private wheelSpin = 0;
  private readonly world: RAPIER.World;
  private readonly scene: THREE.Scene;

  // Dynamic headlight shadow, ground contact AO & lazy Monsoon mist/exhaust particle pool
  private headlightShadowsEnabled = true;
  private contactShadowVisible = true;
  private lastIsPlayerDriven = false;
  private lastNightFactor = lastObservedNightFactor;
  private lastRainIntensity = 0;
  private lastThrottle = 0;
  private lastHandbrake = false;

  // Phase 5 garage tuning multipliers & launch/drift-exit boost state
  private tuningMults: TuningMultipliers = { engineMult: 1, gripMult: 1, boostMult: 1, maxSpeedMult: 1 };
  private boostImpulseTimer = 0;
  private prevThrottleSign = 0;
  private wasDriftingPrev = false;

  // Phase 4 progressive vehicle damage & water buoyancy state
  private integrity = 100;
  private prevLinVel = new THREE.Vector3();
  private prevStepPos = new THREE.Vector3();
  private hasPrevStepState = false;
  private impactCooldown = 0;
  private pendingImpact: {
    speedDeltaMs: number;
    damageDealt: number;
    crossedCrack: boolean;
    crossedCritical: boolean;
    pos: THREE.Vector3;
  } | null = null;
  private waterTimeSec = 0;
  private wasInWater = false;
  private justSplashedWater = false;
  private readonly contactShadow: THREE.Mesh;
  private readonly contactShadowBaseOpacity: number;
  private readonly rearWheels: ReadonlyArray<{ x: number; y: number; z: number }>;
  private readonly exhaustTips: ReadonlyArray<readonly [number, number, number]>;
  private fxGroup: THREE.Group | null = null;
  private fxParticles: MistParticle[] | null = null;
  private fxCursor = 0;
  private sprayEmitAccum = 0;
  private exhaustEmitAccum = 0;
  private fxWheelToggle = 0;
  private fxExhaustToggle = 0;
  private fxRandSeed = 1337;

  constructor(params: {
    id: string;
    type: VehicleType;
    label: string;
    position: Vec3;
    yaw: number;
    colorIndex?: number;
    isHero?: boolean;
    world: RAPIER.World;
    scene: THREE.Scene;
    textures: ProceduralTexturePack;
  }) {
    this.id = params.id;
    this.type = params.type;
    this.label = params.label;
    this.isHero = params.isHero ?? false;
    this.colorIndex = params.colorIndex ?? 0;
    this.spec = VEHICLE_SPECS[params.type];
    this.world = params.world;
    this.scene = params.scene;

    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), params.yaw);
    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(params.position.x, params.position.y, params.position.z)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
      .setLinearDamping(0.28)
      .setAngularDamping(2.1)
      .setCanSleep(false);

    this.body = params.world.createRigidBody(bodyDesc);
    const colliderDesc = RAPIER.ColliderDesc.cuboid(
      this.spec.chassisSize.x * 0.5,
      this.spec.chassisSize.y * 0.5,
      this.spec.chassisSize.z * 0.5,
    )
      .setTranslation(0, this.spec.chassisColliderOffsetY, 0)
      .setMass(this.spec.mass)
      .setFriction(0.65);

    this.collider = params.world.createCollider(colliderDesc, this.body);
    this.controller = params.world.createVehicleController(this.body);

    const wheelDir = { x: 0, y: -1, z: 0 };
    const wheelAxle = { x: -1, y: 0, z: 0 };

    this.spec.wheels.forEach((w, idx) => {
      this.controller.addWheel(
        { x: w.x, y: w.y, z: w.z },
        wheelDir,
        wheelAxle,
        this.spec.suspensionRestLength,
        this.spec.wheelRadius,
      );
      this.controller.setWheelSuspensionStiffness(idx, this.spec.suspensionStiffness);
      this.controller.setWheelSuspensionCompression(idx, this.spec.suspensionCompression);
      this.controller.setWheelSuspensionRelaxation(idx, this.spec.suspensionRelaxation);
      this.controller.setWheelMaxSuspensionTravel(idx, 0.35);
      this.controller.setWheelFrictionSlip(idx, this.spec.frictionSlip);
      this.controller.setWheelSideFrictionStiffness(idx, w.isFront ? 1.1 : 1.0);
    });

    this.rig = createVehicleRig(params.type, params.textures, this.colorIndex, {
      enableSpotLights: true,
    });
    this.updateHeadlightShadowState();
    this.rig.root.position.set(params.position.x, params.position.y, params.position.z);
    this.rig.root.quaternion.copy(q);
    params.scene.add(this.rig.root);

    // Ground-hugging soft elliptical contact AO decal (aligned horizontally right above road surface)
    const aoDims =
      params.type === 'jeepney'
        ? { w: 2.75, l: 6.15, opacity: 0.72 }
        : params.type === 'tricycle'
          ? { w: 2.35, l: 2.95, opacity: 0.62 }
          : { w: 2.65, l: 5.15, opacity: 0.68 };
    this.contactShadowBaseOpacity = aoDims.opacity;
    this.contactShadow = createContactShadowMesh(aoDims.w, aoDims.l, aoDims.opacity);
    this.contactShadow.visible = this.contactShadowVisible;
    params.scene.add(this.contactShadow);

    this.rearWheels = this.spec.wheels.filter((w) => !w.isFront);
    this.exhaustTips =
      params.type === 'jeepney'
        ? [
            [-0.58, -0.04, -3.06],
            [0.58, -0.04, -3.06],
          ]
        : params.type === 'tricycle'
          ? [[-0.75, 0.02, -0.82]]
          : [
              [-0.58, -0.05, -2.42],
              [0.58, -0.05, -2.42],
            ];

    this.syncVisuals(0, 0);
  }

  public setSirenActive(active: boolean, phase: number): void {
    this.rig.setSirenState?.(active, phase);
  }

  public applyCustomLook(look: VehicleCustomLook): void {
    this.rig.applyCustomLook?.(look);
  }

  public applyTuning(tuning: VehicleTuning): void {
    this.tuningMults = computeTuningMultipliers(tuning);
    this.spec.wheels.forEach((w, idx) => {
      this.controller.setWheelFrictionSlip(idx, this.spec.frictionSlip * this.tuningMults.gripMult);
      this.controller.setWheelSideFrictionStiffness(
        idx,
        (w.isFront ? 1.1 : 1.0) * this.tuningMults.gripMult,
      );
    });
  }

  public isAirborne(): boolean {
    for (let i = 0; i < this.spec.wheels.length; i++) {
      if (this.controller.wheelIsInContact(i)) {
        return false;
      }
    }
    const pos = this.body.translation();
    const groundY = getSurfaceGroundHeight(pos.x, pos.z);
    const clearance = pos.y - groundY;
    // Allow jump apex (vy ~ 0) when well above ground so Big Air doesn't split mid-flight
    if (clearance > 1.05) return true;
    if (clearance > 0.72) {
      const vel = this.body.linvel();
      return Math.abs(vel.y) > 0.35;
    }
    return false;
  }

  public getIntegrity(): number {
    return this.integrity;
  }

  public getDamageStage(): DamageStage {
    return getDamageStage(this.integrity);
  }

  public repair(): void {
    this.integrity = 100;
    this.impactCooldown = 0;
    this.pendingImpact = null;
    this.hasPrevStepState = false;
    this.rig.setDamageStage?.('pristine');
  }

  public consumeImpactEvent(): {
    speedDeltaMs: number;
    damageDealt: number;
    crossedCrack: boolean;
    crossedCritical: boolean;
    pos: THREE.Vector3;
  } | null {
    const evt = this.pendingImpact;
    this.pendingImpact = null;
    return evt;
  }

  public consumeWaterSplash(): boolean {
    if (!this.justSplashedWater) return false;
    this.justSplashedWater = false;
    return true;
  }

  public applyExternalBump(speedDeltaMs: number): {
    damageDealt: number;
    crossedCrack: boolean;
    crossedCritical: boolean;
  } {
    const res = applyImpactDamage(this.integrity, speedDeltaMs);
    this.integrity = res.integrity;
    if (res.damageDealt > 0) {
      this.rig.setDamageStage?.(res.stage);
    }
    return {
      damageDealt: res.damageDealt,
      crossedCrack: res.crossedCrackThreshold,
      crossedCritical: res.crossedCriticalThreshold,
    };
  }

  public getRearWheelWorldPositions(): THREE.Vector3[] {
    const pos = this.body.translation();
    const rot = this.body.rotation();
    _tmpQuat.set(rot.x, rot.y, rot.z, rot.w);
    const out: THREE.Vector3[] = [];
    const groundY = Math.max(getSurfaceGroundHeight(pos.x, pos.z), 0.08);
    for (let i = 0; i < this.rearWheels.length; i++) {
      const w = this.rearWheels[i];
      const visualX = this.type === 'tricycle' && i === 0 ? -0.56 : w.x;
      _tmpLocal.set(visualX, -this.spec.wheelRadius * 0.5, w.z).applyQuaternion(_tmpQuat);
      out.push(new THREE.Vector3(pos.x + _tmpLocal.x, groundY, pos.z + _tmpLocal.z));
    }
    return out;
  }

  public getHoodWorldPosition(): THREE.Vector3 {
    const pos = this.body.translation();
    const rot = this.body.rotation();
    _tmpQuat.set(rot.x, rot.y, rot.z, rot.w);
    const hoodZ = this.type === 'jeepney' ? 1.95 : this.type === 'tricycle' ? 0.55 : 1.55;
    _tmpLocal.set(0, 0.55, hoodZ).applyQuaternion(_tmpQuat);
    return new THREE.Vector3(pos.x + _tmpLocal.x, pos.y + _tmpLocal.y, pos.z + _tmpLocal.z);
  }

  public isDrifting(): boolean {
    if (!this.lastIsPlayerDriven) return false;
    const speedKmh = this.getSpeedKmh();
    if (speedKmh <= 26) return false;
    if (this.lastHandbrake) return true;
    const v = this.body.linvel();
    const rot = this.body.rotation();
    _tmpQuat.set(rot.x, rot.y, rot.z, rot.w);
    _tmpRight.set(1, 0, 0).applyQuaternion(_tmpQuat);
    const latSpeed = Math.abs(v.x * _tmpRight.x + v.y * _tmpRight.y + v.z * _tmpRight.z);
    return latSpeed > 4.2;
  }

  /** Enable or disable dynamic shadow casting on this vehicle's active primary headlight SpotLight. */
  setHeadlightShadowsEnabled(enabled: boolean): void {
    this.headlightShadowsEnabled = enabled;
    this.updateHeadlightShadowState();
  }

  /** Toggle visibility of this vehicle's under-chassis contact AO decal. */
  setContactShadowVisible(visible: boolean): void {
    this.contactShadowVisible = visible;
    this.contactShadow.visible = visible;
  }

  /** Syncs immediate player-driven state when entering/exiting vehicles (even while paused). */
  notifyDrivenState(isPlayerDriven: boolean): void {
    this.lastIsPlayerDriven = isPlayerDriven;
    if (!isPlayerDriven) {
      this.lastThrottle = 0;
      this.clearFxParticles();
    }
    this.applyHeadlightBeam(isPlayerDriven, this.lastNightFactor, this.lastRainIntensity);
  }

  private clearFxParticles(): void {
    this.sprayEmitAccum = 0;
    this.exhaustEmitAccum = 0;
    if (!this.fxParticles) return;
    for (let i = 0; i < this.fxParticles.length; i++) {
      const p = this.fxParticles[i];
      p.active = false;
      p.age = 0;
      p.sprite.visible = false;
      p.mat.opacity = 0;
    }
  }

  private applyHeadlightBeam(isPlayerDriven: boolean, nightFactor: number, rainIntensity: number): void {
    if (!this.rig.setHeadlightBeam) return;
    // Zero out headlights during bright Sunny & dry Sunset (where Engine passes sunsetFactor*0.35 <= 0.35)
    // Activate strongly for Monsoon rain (rainIntensity >= 0.35) and Dusk / Neon Night (nightFactor > 0.38)
    const isNightOrRain = nightFactor > 0.38 || rainIntensity >= 0.35;
    const nightDrive = THREE.MathUtils.clamp((nightFactor - 0.38) / 0.62, 0, 1);
    const rainDrive = rainIntensity >= 0.35 ? 0.38 + ((rainIntensity - 0.35) / 0.65) * 0.32 : 0;
    const beamFactor = Math.max(nightDrive, rainDrive);

    if (isPlayerDriven && isNightOrRain && beamFactor > 0.01) {
      // Strong dramatic Neon Night (~285) & Monsoon (~125-185) Xenon/halogen low-beam throw across wet asphalt
      const beamIntensity = 48 + beamFactor * 238;
      this.rig.setHeadlightBeam(beamIntensity, true, false);
    } else if (!isPlayerDriven && this.isHero && nightFactor > 0.45) {
      // Subtle single curb pool on parked hero vehicles at true dusk/night without GPU bloat
      const curbFactor = THREE.MathUtils.clamp((nightFactor - 0.45) / 0.55, 0, 1);
      this.rig.setHeadlightBeam(22 + curbFactor * 42, true, true);
    } else {
      this.rig.setHeadlightBeam(0, false, true);
    }
    this.updateHeadlightShadowState();
  }

  private updateHeadlightShadowState(): void {
    const spots = this.rig.headlightSpots;
    if (!spots || spots.length === 0) return;

    // Keep SpotLight.castShadow stable across vehicle enter/exit & weather transitions so
    // three@0.176.0 WebGPURenderer cached shadow bindings never invalidate mid-frame.
    // sp.intensity cleanly gates the beam to 0 when parked/exited/daytime; sp.visible stays true.
    for (let i = 0; i < spots.length; i++) {
      const sp = spots[i];
      sp.castShadow = i === 0 && this.headlightShadowsEnabled && this.id === 'hero-sportscar';
    }
  }

  getPosition(): THREE.Vector3 {
    const t = this.body.translation();
    return new THREE.Vector3(t.x, t.y, t.z);
  }

  getQuaternion(): THREE.Quaternion {
    const r = this.body.rotation();
    return new THREE.Quaternion(r.x, r.y, r.z, r.w);
  }

  getYaw(): number {
    const r = this.body.rotation();
    _tmpQuat.set(r.x, r.y, r.z, r.w);
    _tmpFwd.set(0, 0, 1).applyQuaternion(_tmpQuat);
    return Math.atan2(_tmpFwd.x, _tmpFwd.z);
  }

  getSpeedMs(): number {
    const v = this.body.linvel();
    const r = this.body.rotation();
    _tmpQuat.set(r.x, r.y, r.z, r.w);
    _tmpFwd.set(0, 0, 1).applyQuaternion(_tmpQuat);
    return v.x * _tmpFwd.x + v.y * _tmpFwd.y + v.z * _tmpFwd.z;
  }

  getSpeedKmh(): number {
    return Math.abs(this.getSpeedMs()) * 3.6;
  }

  isFlipped(): boolean {
    const r = this.body.rotation();
    _tmpQuat.set(r.x, r.y, r.z, r.w);
    _tmpUp.set(0, 1, 0).applyQuaternion(_tmpQuat);
    return _tmpUp.y < 0.35;
  }

  recoverUpright(): void {
    const pos = this.body.translation();
    const yaw = this.getYaw();
    _tmpQuat.setFromAxisAngle(_tmpUp.set(0, 1, 0), yaw);
    this.body.setTranslation({ x: pos.x, y: Math.max(pos.y + 1.4, 2.0), z: pos.z }, true);
    this.body.setRotation({ x: _tmpQuat.x, y: _tmpQuat.y, z: _tmpQuat.z, w: _tmpQuat.w }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.hasPrevStepState = false;
  }

  stepPhysics(dt: number, input: VehicleInput, isPlayerDriven: boolean, nightFactor?: number): void {
    if (!isPlayerDriven && nightFactor !== undefined) {
      lastObservedNightFactor = nightFactor;
    } else if (nightFactor !== undefined && nightFactor > 0) {
      lastObservedNightFactor = nightFactor;
    }
    const effectiveNight = nightFactor !== undefined ? nightFactor : lastObservedNightFactor;

    const speedKmh = this.getSpeedKmh();
    const effectiveMaxSpeed = this.spec.maxSpeedKmh * this.tuningMults.maxSpeedMult;
    const speedFactor = Math.max(0.45, 1 - speedKmh / (effectiveMaxSpeed * 1.4));
    const targetSteer = input.steer * this.spec.maxSteerAngle * speedFactor;
    this.currentSteer = THREE.MathUtils.lerp(this.currentSteer, targetSteer, Math.min(1, dt * 9));

    const speedMs = this.getSpeedMs();
    const throttleSign = input.throttle > 0.2 ? 1 : input.throttle < -0.2 ? -1 : 0;
    const driftingNow = this.isDrifting();
    if (
      isPlayerDriven &&
      throttleSign > 0 &&
      ((this.prevThrottleSign <= 0 && speedKmh < 28) || (this.wasDriftingPrev && !driftingNow))
    ) {
      this.boostImpulseTimer = 0.65;
    }
    this.prevThrottleSign = isPlayerDriven ? throttleSign : 0;
    this.wasDriftingPrev = isPlayerDriven && driftingNow;
    this.boostImpulseTimer = Math.max(0, this.boostImpulseTimer - dt);

    const activeBoostMult =
      this.boostImpulseTimer > 0 && input.throttle > 0 ? this.tuningMults.boostMult : 1.0;

    let engineForce = 0;
    let brake = 0;

    if (isPlayerDriven) {
      if (input.throttle > 0) {
        if (speedMs < -1.5) brake = this.spec.brakeForce;
        else if (speedKmh < effectiveMaxSpeed) {
          engineForce =
            this.spec.maxEngineForce *
            this.tuningMults.engineMult *
            activeBoostMult *
            input.throttle;
        }
      } else if (input.throttle < 0) {
        if (speedMs > 1.5) brake = this.spec.brakeForce;
        else if (speedKmh < 38 * this.tuningMults.maxSpeedMult) {
          engineForce = this.spec.reverseForce * this.tuningMults.engineMult * input.throttle;
        }
      } else {
        brake = 4; // gentle natural rolling resistance
      }
    } else {
      brake = 24; // parked brake
    }

    const baseGripFriction = this.spec.frictionSlip * this.tuningMults.gripMult;
    for (let idx = 0; idx < this.spec.wheels.length; idx++) {
      const w = this.spec.wheels[idx];
      this.controller.setWheelSteering(idx, w.isFront ? this.currentSteer : 0);
      this.controller.setWheelEngineForce(idx, w.isDriven ? engineForce : 0);

      let wBrake = brake;
      if (input.handbrake && !w.isFront) {
        wBrake = this.spec.handbrakeForce;
        this.controller.setWheelFrictionSlip(idx, baseGripFriction * 0.42);
      } else {
        this.controller.setWheelFrictionSlip(idx, baseGripFriction);
      }
      this.controller.setWheelBrake(idx, wBrake);
    }

    this.controller.updateVehicle(dt);

    // Gentle stabilizing roll clamp for arcade-friendly GTA cornering
    const angVel = this.body.angvel();
    this.body.setAngvel({ x: angVel.x * 0.9, y: angVel.y, z: angVel.z * 0.88 }, true);

    this.lastIsPlayerDriven = isPlayerDriven;
    this.lastNightFactor = effectiveNight;
    this.lastThrottle = isPlayerDriven ? input.throttle : 0;
    this.lastHandbrake = isPlayerDriven && input.handbrake;
    this.waterTimeSec += dt;
    this.impactCooldown = Math.max(0, this.impactCooldown - dt);

    // Progressive collision impact detection (ignore spawn/teleport jumps > 8m or > 80 m/s spikes)
    const stepPos = this.body.translation();
    const stepVel = this.body.linvel();
    if (this.hasPrevStepState) {
      const posJump = Math.hypot(
        stepPos.x - this.prevStepPos.x,
        stepPos.y - this.prevStepPos.y,
        stepPos.z - this.prevStepPos.z,
      );
      if (isPlayerDriven && this.impactCooldown <= 0 && posJump < 8.0) {
        const dv = Math.hypot(
          stepVel.x - this.prevLinVel.x,
          stepVel.y - this.prevLinVel.y,
          stepVel.z - this.prevLinVel.z,
        );
        if (dv >= 4.5 && dv <= 80) {
          const res = applyImpactDamage(this.integrity, dv);
          if (res.damageDealt > 0) {
            this.integrity = res.integrity;
            this.rig.setDamageStage?.(res.stage);
            this.impactCooldown = 0.28;
            this.pendingImpact = {
              speedDeltaMs: dv,
              damageDealt: res.damageDealt,
              crossedCrack: res.crossedCrackThreshold,
              crossedCritical: res.crossedCriticalThreshold,
              pos: new THREE.Vector3(stepPos.x, stepPos.y + 0.5, stepPos.z),
            };
          }
        }
      }
    }
    this.prevStepPos.set(stepPos.x, stepPos.y, stepPos.z);
    this.prevLinVel.set(stepVel.x, stepVel.y, stepVel.z);
    this.hasPrevStepState = true;

    // Gentle water buoyancy if chassis enters Manila Bay or Pasig River (not on Sunset Pier or elevated bridge!)
    const onPier =
      stepPos.x >= -242 &&
      stepPos.x <= -174 &&
      stepPos.z >= -16 &&
      stepPos.z <= 16 &&
      stepPos.y >= 0.2;
    const inBay = !onPier && stepPos.x < -176.5;
    const inRiverLow = isPointInRiver(stepPos.x, stepPos.z) && stepPos.y < 0.9;
    if (inBay || inRiverLow) {
      const waveY = getWaveHeight(stepPos.x, stepPos.z, this.waterTimeSec, this.lastRainIntensity);
      const surfaceTarget = waveY + 0.55;
      if (stepPos.y < surfaceTarget) {
        const submersion = Math.max(0, surfaceTarget - stepPos.y);
        const buoyAccel = computeBuoyancyAccel(submersion, stepVel.y);
        const nextVy = THREE.MathUtils.clamp(
          stepVel.y + (buoyAccel - 2.45) * dt,
          -6.0,
          7.5,
        );
        const drag = Math.exp(-1.8 * dt);
        this.body.setLinvel(
          { x: stepVel.x * drag, y: nextVy, z: stepVel.z * drag },
          true,
        );
        if (!this.wasInWater) {
          this.justSplashedWater = true;
        }
        this.wasInWater = true;
      } else {
        this.wasInWater = false;
      }
    } else {
      this.wasInWater = false;
    }

    // Brake/headlight emissives + controlled GTA 5 low-beam THREE.SpotLight road pools
    const isBraking = isPlayerDriven && (input.handbrake || (input.throttle < 0 && speedMs > 0.5));
    // Crisp ruby LED tail-light blades visible in Sunset (~1.85) & Neon Night (~2.45), flaring bright on brake (4.2)
    this.rig.brakeLightsMat.emissiveIntensity = isBraking ? 4.2 : 1.45 + effectiveNight * 1.0;
    // Modulate headlight emissive & additive flare halos strictly by darkness/rain (never flare in bright noon!)
    this.rig.headLightsMat.emissiveIntensity =
      0.65 + effectiveNight * 2.8 + (isPlayerDriven && effectiveNight > 0.25 ? 0.65 : 0);
    this.rig.setUnderglowNightFactor?.(effectiveNight);

    this.applyHeadlightBeam(isPlayerDriven, effectiveNight, this.lastRainIntensity);

    this.syncVisuals(dt, speedMs);
  }

  private nextFxRand(): number {
    this.fxRandSeed = (this.fxRandSeed * 1664525 + 1013904223) >>> 0;
    return this.fxRandSeed / 4294967296;
  }

  private ensureFxPool(): MistParticle[] {
    if (this.fxParticles) return this.fxParticles;
    const tex = getSharedMistTexture();
    const group = new THREE.Group();
    group.name = `${this.id}-fx`;
    const pool: MistParticle[] = [];

    for (let i = 0; i < FX_POOL_SIZE; i++) {
      const mat = new THREE.SpriteMaterial({
        color: '#cbd7e4',
        map: tex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        fog: true,
      });
      const sprite = new THREE.Sprite(mat);
      ensureSpriteNormalAttribute(sprite);
      sprite.visible = false;
      sprite.renderOrder = 3;
      group.add(sprite);
      pool.push({
        sprite,
        mat,
        active: false,
        age: 0,
        maxAge: 0.6,
        vel: new THREE.Vector3(),
        baseScale: 0.45,
        endScale: 1.6,
        peakOpacity: 0.25,
        rotSpeed: 0,
        gravity: 2.8,
        drag: 2.6,
      });
    }

    this.scene.add(group);
    this.fxGroup = group;
    this.fxParticles = pool;
    return pool;
  }

  private spawnMistParticle(
    pool: MistParticle[],
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    baseScale: number,
    endScale: number,
    peakOpacity: number,
    maxAge: number,
    color: THREE.Color,
    gravity: number,
    drag: number,
  ): void {
    // Prefer an inactive slot; otherwise recycle oldest slot in ring order
    let chosen: MistParticle | null = null;
    for (let i = 0; i < pool.length; i++) {
      const idx = (this.fxCursor + i) % pool.length;
      if (!pool[idx].active) {
        chosen = pool[idx];
        this.fxCursor = (idx + 1) % pool.length;
        break;
      }
    }
    if (!chosen) {
      chosen = pool[this.fxCursor];
      this.fxCursor = (this.fxCursor + 1) % pool.length;
    }

    chosen.active = true;
    chosen.age = 0;
    chosen.maxAge = maxAge;
    chosen.vel.copy(vel);
    chosen.baseScale = baseScale;
    chosen.endScale = endScale;
    chosen.peakOpacity = peakOpacity;
    chosen.rotSpeed = (this.nextFxRand() - 0.5) * 1.9;
    chosen.gravity = gravity;
    chosen.drag = drag;

    chosen.mat.color.copy(color);
    chosen.mat.opacity = 0;
    chosen.mat.rotation = this.nextFxRand() * Math.PI * 2;
    chosen.sprite.position.copy(pos);
    chosen.sprite.scale.set(baseScale, baseScale, 1);
    chosen.sprite.visible = true;
  }

  /**
   * Updates Monsoon rear-tire water-spray rooster tails, subtle rear exhaust vapor wisps,
   * and rain-responsive shadow-casting headlight state. Lazily allocates zero-GC sprite pool
   * only when active so parked cars incur zero GPU/CPU overhead.
   */
  updateFx(
    dt: number,
    rainIntensity: number,
    tireSprayEnabled: boolean,
    isPlayerDriven: boolean,
    throttle = 0,
  ): void {
    this.lastRainIntensity = rainIntensity;
    if (isPlayerDriven !== this.lastIsPlayerDriven) {
      this.lastIsPlayerDriven = isPlayerDriven;
      if (!isPlayerDriven) {
        this.clearFxParticles();
      }
    }
    this.applyHeadlightBeam(isPlayerDriven, this.lastNightFactor, rainIntensity);

    if (dt <= 0) return;
    const clampedDt = Math.min(dt, 0.05);
    const speedKmh = this.getSpeedKmh();
    const effectiveThrottle = Math.abs(throttle) > 0.01 ? throttle : this.lastThrottle;

    // Monsoon storms only (rainIntensity > 0.38) so dry/post-rain Neon Night (0.25) never emits bright wheel puffs
    const shouldSpray = tireSprayEnabled && isPlayerDriven && rainIntensity > 0.38 && speedKmh > 20;
    const shouldExhaust =
      isPlayerDriven && (effectiveThrottle > 0.5 || rainIntensity > 0.38);

    if (!shouldSpray && !shouldExhaust && !this.fxParticles) {
      return;
    }

    const pool = this.ensureFxPool();
    const pos = this.body.translation();
    const rot = this.body.rotation();
    const linVel = this.body.linvel();
    _tmpQuat.set(rot.x, rot.y, rot.z, rot.w);
    _tmpFwd.set(0, 0, 1).applyQuaternion(_tmpQuat);
    _tmpRight.set(1, 0, 0).applyQuaternion(_tmpQuat);

    const groundY = Math.max(getSurfaceGroundHeight(pos.x, pos.z), 0.09);

    // 1. Rear-Tire Monsoon Water-Spray Rooster Tails
    if (shouldSpray) {
      const speedNorm = THREE.MathUtils.clamp((speedKmh - 20) / 85, 0.12, 1.0);
      const rainNorm = THREE.MathUtils.clamp((rainIntensity - 0.38) / 0.62, 0.18, 1.0);
      const emitRate = (14 + speedNorm * 26) * (0.45 + rainNorm * 0.55);
      this.sprayEmitAccum += clampedDt * emitRate;

      // Subtly dim mist tint at night so it stays photographic under headlights/streetlamps
      const nightDim = 1 - this.lastNightFactor * 0.3;
      _tmpColor.setRGB(0.79 * nightDim, 0.84 * nightDim, 0.9 * nightDim);

      const rearWheels = this.rearWheels;
      let emitted = 0;
      while (this.sprayEmitAccum >= 1 && emitted < 4 && rearWheels.length > 0) {
        this.sprayEmitAccum -= 1;
        emitted++;
        const sideIdx = this.fxWheelToggle % rearWheels.length;
        const w = rearWheels[sideIdx];
        this.fxWheelToggle++;

        const visualX = this.type === 'tricycle' && sideIdx === 0 ? -0.56 : w.x;
        const sideSign = visualX < 0 ? -1 : 1;

        _tmpLocal.set(visualX, 0, w.z - 0.22).applyQuaternion(_tmpQuat);
        _tmpEmitPos.set(pos.x + _tmpLocal.x, groundY + 0.16, pos.z + _tmpLocal.z);

        const backKick = 2.4 + speedNorm * 4.6 + this.nextFxRand() * 1.4;
        const upKick = 1.15 + speedNorm * 2.1 + this.nextFxRand() * 0.65;
        const outKick = sideSign * (0.28 + this.nextFxRand() * 0.45) + (this.nextFxRand() - 0.5) * 0.4;

        _tmpLocal.set(
          linVel.x * 0.34 - _tmpFwd.x * backKick + _tmpRight.x * outKick,
          upKick,
          linVel.z * 0.34 - _tmpFwd.z * backKick + _tmpRight.z * outKick,
        );

        const baseScale = 0.44 + speedNorm * 0.26 + this.nextFxRand() * 0.14;
        const endScale = baseScale * (2.6 + speedNorm * 0.9);
        const peakOpacity = 0.22 + 0.16 * speedNorm * rainNorm;
        const maxAge = 0.52 + this.nextFxRand() * 0.32;

        this.spawnMistParticle(
          pool,
          _tmpEmitPos,
          _tmpLocal,
          baseScale,
          endScale,
          peakOpacity,
          maxAge,
          _tmpColor,
          3.1,
          2.7,
        );
      }
      if (this.sprayEmitAccum > 2) this.sprayEmitAccum = 2;
    } else {
      this.sprayEmitAccum = 0;
    }

    // 2. Subtle Rear Exhaust Vapor Wisps (hard acceleration or cool/wet weather)
    if (shouldExhaust) {
      const hardAccel = effectiveThrottle > 0.5;
      const emitRate = hardAccel
        ? 9 + THREE.MathUtils.clamp(effectiveThrottle, 0.5, 1) * 7
        : 3.2 + rainIntensity * 2.8;
      this.exhaustEmitAccum += clampedDt * emitRate;

      const exhaustTips = this.exhaustTips;

      const nightDim = 1 - this.lastNightFactor * 0.26;
      _tmpColor.setRGB(0.76 * nightDim, 0.74 * nightDim, 0.71 * nightDim);

      let emitted = 0;
      while (this.exhaustEmitAccum >= 1 && emitted < 2) {
        this.exhaustEmitAccum -= 1;
        emitted++;
        const tip = exhaustTips[this.fxExhaustToggle % exhaustTips.length];
        this.fxExhaustToggle++;

        _tmpLocal.set(tip[0], tip[1], tip[2]).applyQuaternion(_tmpQuat);
        _tmpEmitPos.set(pos.x + _tmpLocal.x, Math.max(groundY + 0.14, pos.y + _tmpLocal.y), pos.z + _tmpLocal.z);

        const pushBack = (hardAccel ? 2.8 : 1.35) + this.nextFxRand() * 0.75;
        const rise = (hardAccel ? 0.65 : 0.85) + this.nextFxRand() * 0.35;
        const jitter = (this.nextFxRand() - 0.5) * 0.45;

        _tmpLocal.set(
          linVel.x * 0.42 - _tmpFwd.x * pushBack + _tmpRight.x * jitter,
          rise,
          linVel.z * 0.42 - _tmpFwd.z * pushBack + _tmpRight.z * jitter,
        );

        const baseScale = hardAccel ? 0.12 + this.nextFxRand() * 0.04 : 0.1 + this.nextFxRand() * 0.035;
        const endScale = hardAccel ? 0.42 + this.nextFxRand() * 0.14 : 0.32 + this.nextFxRand() * 0.1;
        const peakOpacity = hardAccel
          ? 0.1 + Math.min(0.04, effectiveThrottle * 0.04)
          : 0.08 + Math.min(0.04, rainIntensity * 0.04);
        const maxAge = 0.36 + this.nextFxRand() * 0.22;

        this.spawnMistParticle(
          pool,
          _tmpEmitPos,
          _tmpLocal,
          baseScale,
          endScale,
          peakOpacity,
          maxAge,
          _tmpColor,
          -0.35, // slight warm buoyancy
          3.4,
        );
      }
      if (this.exhaustEmitAccum > 2) this.exhaustEmitAccum = 2;
    } else {
      this.exhaustEmitAccum = 0;
    }

    // 3. Integrate & fade all active mist particles
    for (let i = 0; i < pool.length; i++) {
      const p = pool[i];
      if (!p.active) continue;

      p.age += clampedDt;
      if (p.age >= p.maxAge) {
        p.active = false;
        p.sprite.visible = false;
        p.mat.opacity = 0;
        continue;
      }

      const dragFactor = Math.exp(-clampedDt * p.drag);
      p.vel.x *= dragFactor;
      p.vel.z *= dragFactor;
      p.vel.y -= p.gravity * clampedDt;

      p.sprite.position.x += p.vel.x * clampedDt;
      p.sprite.position.y = Math.max(groundY + 0.08, p.sprite.position.y + p.vel.y * clampedDt);
      p.sprite.position.z += p.vel.z * clampedDt;

      const t = p.age / p.maxAge;
      const scale = THREE.MathUtils.lerp(p.baseScale, p.endScale, Math.pow(t, 0.75));
      p.sprite.scale.set(scale, scale, 1);

      // Smooth rapid fade-in (0..14%) followed by soft quadratic fade-out (14%..100%)
      const fadeIn = Math.min(1, t / 0.14);
      const fadeOut = 1 - Math.max(0, (t - 0.14) / 0.86);
      p.mat.opacity = p.peakOpacity * fadeIn * fadeOut * fadeOut;
      p.mat.rotation += p.rotSpeed * clampedDt;
    }
  }

  private syncVisuals(dt: number, speedMs: number): void {
    const pos = this.body.translation();
    const rot = this.body.rotation();
    this.rig.root.position.set(pos.x, pos.y, pos.z);
    if (this.integrity < 30) {
      const tilt = (1 - this.integrity / 30) * 0.045;
      _tmpQuat.set(rot.x, rot.y, rot.z, rot.w);
      _tmpRollQuat.setFromAxisAngle(_tmpFwd.set(0, 0, 1), tilt);
      _tmpQuat.multiply(_tmpRollQuat);
      this.rig.root.quaternion.copy(_tmpQuat);
    } else {
      this.rig.root.quaternion.set(rot.x, rot.y, rot.z, rot.w);
    }

    this.wheelSpin += (speedMs / Math.max(0.1, this.spec.wheelRadius)) * dt;

    for (let idx = 0; idx < this.spec.wheels.length; idx++) {
      const w = this.spec.wheels[idx];
      const mesh = this.rig.wheels[idx];
      if (!mesh) continue;
      const susp = this.controller.wheelSuspensionLength(idx) ?? this.spec.suspensionRestLength * 0.6;
      // Keep tricycle sidecar/rear wheel visually balanced cleanly
      const visualX = this.type === 'tricycle' && idx === 0 ? -0.56 : this.type === 'tricycle' && idx === 2 ? -0.56 : w.x;
      mesh.position.set(visualX, w.y - susp + this.spec.wheelRadius * 0.48, w.z);
      mesh.rotation.set(this.wheelSpin, w.isFront ? this.currentSteer : 0, 0, 'YXZ');
    }

    // Keep horizontal ground-hugging contact AO decal flush right above road surface (~0.105)
    let rampContactY = -Infinity;
    for (let i = 0; i < this.spec.wheels.length; i++) {
      if (this.controller.wheelIsInContact(i)) {
        const cp = this.controller.wheelContactPoint(i);
        if (cp && cp.y > rampContactY) {
          rampContactY = cp.y;
        }
      }
    }
    const surfaceY = getSurfaceGroundHeight(pos.x, pos.z);
    const groundY = Math.max(surfaceY, 0.0, rampContactY);
    const shadowY = groundY + 0.015;
    _tmpQuat.set(rot.x, rot.y, rot.z, rot.w);
    _tmpFwd.set(0, 0, 1).applyQuaternion(_tmpQuat);
    const yaw = Math.atan2(_tmpFwd.x, _tmpFwd.z);

    this.contactShadow.position.set(pos.x, shadowY, pos.z);
    this.contactShadow.rotation.y = yaw;
    this.contactShadow.visible = this.contactShadowVisible;

    const liftAboveRoad = Math.max(0, pos.y - shadowY - 0.85);
    const aoMat = this.contactShadow.material as THREE.MeshBasicMaterial;
    aoMat.opacity = this.contactShadowBaseOpacity * Math.max(0.18, 1 - liftAboveRoad * 0.42);
  }

  dispose(): void {
    this.scene.remove(this.contactShadow);
    this.contactShadow.geometry.dispose();
    (this.contactShadow.material as THREE.Material).dispose();
    if (this.fxGroup) {
      this.scene.remove(this.fxGroup);
      if (this.fxParticles) {
        for (const p of this.fxParticles) {
          p.mat.dispose();
        }
      }
      this.fxGroup = null;
      this.fxParticles = null;
    }
    this.scene.remove(this.rig.root);
    this.rig.dispose();
    this.world.removeVehicleController(this.controller);
    this.world.removeRigidBody(this.body);
  }
}
