import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { Vec3, VehicleType } from '@/engine/types';
import type { ProceduralTexturePack } from '@/rendering/proceduralTextures';
import { createVehicleRig, type VehicleRig } from './VehicleFactory';
import { VEHICLE_SPECS, type VehicleSpec } from './VehicleSpecs';

// Syncs live atmosphere nightFactor from Engine's parked-vehicle loop to the player-driven vehicle
// even when PlayerController.update() is invoked with its original 6-argument signature.
let lastObservedNightFactor = 0.28;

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
    this.rig.root.position.set(params.position.x, params.position.y, params.position.z);
    this.rig.root.quaternion.copy(q);
    params.scene.add(this.rig.root);
    this.syncVisuals(0, 0);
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
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(this.getQuaternion());
    return Math.atan2(fwd.x, fwd.z);
  }

  getSpeedMs(): number {
    const v = this.body.linvel();
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(this.getQuaternion());
    return v.x * fwd.x + v.y * fwd.y + v.z * fwd.z;
  }

  getSpeedKmh(): number {
    return Math.abs(this.getSpeedMs()) * 3.6;
  }

  isFlipped(): boolean {
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.getQuaternion());
    return up.y < 0.35;
  }

  recoverUpright(): void {
    const pos = this.body.translation();
    const yaw = this.getYaw();
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    this.body.setTranslation({ x: pos.x, y: Math.max(pos.y + 1.4, 2.0), z: pos.z }, true);
    this.body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }

  stepPhysics(dt: number, input: VehicleInput, isPlayerDriven: boolean, nightFactor?: number): void {
    if (!isPlayerDriven && nightFactor !== undefined) {
      lastObservedNightFactor = nightFactor;
    } else if (nightFactor !== undefined && nightFactor > 0) {
      lastObservedNightFactor = nightFactor;
    }
    const effectiveNight = nightFactor !== undefined ? nightFactor : lastObservedNightFactor;

    const speedKmh = this.getSpeedKmh();
    const speedFactor = Math.max(0.45, 1 - speedKmh / (this.spec.maxSpeedKmh * 1.4));
    const targetSteer = input.steer * this.spec.maxSteerAngle * speedFactor;
    this.currentSteer = THREE.MathUtils.lerp(this.currentSteer, targetSteer, Math.min(1, dt * 9));

    const speedMs = this.getSpeedMs();
    let engineForce = 0;
    let brake = 0;

    if (isPlayerDriven) {
      if (input.throttle > 0) {
        if (speedMs < -1.5) brake = this.spec.brakeForce;
        else if (speedKmh < this.spec.maxSpeedKmh) engineForce = this.spec.maxEngineForce * input.throttle;
      } else if (input.throttle < 0) {
        if (speedMs > 1.5) brake = this.spec.brakeForce;
        else if (speedKmh < 38) engineForce = this.spec.reverseForce * input.throttle;
      } else {
        brake = 4; // gentle natural rolling resistance
      }
    } else {
      brake = 24; // parked brake
    }

    this.spec.wheels.forEach((w, idx) => {
      this.controller.setWheelSteering(idx, w.isFront ? this.currentSteer : 0);
      this.controller.setWheelEngineForce(idx, w.isDriven ? engineForce : 0);

      let wBrake = brake;
      if (input.handbrake && !w.isFront) {
        wBrake = this.spec.handbrakeForce;
        this.controller.setWheelFrictionSlip(idx, this.spec.frictionSlip * 0.42);
      } else {
        this.controller.setWheelFrictionSlip(idx, this.spec.frictionSlip);
      }
      this.controller.setWheelBrake(idx, wBrake);
    });

    this.controller.updateVehicle(dt);

    // Gentle stabilizing roll clamp for arcade-friendly GTA cornering
    const angVel = this.body.angvel();
    this.body.setAngvel({ x: angVel.x * 0.9, y: angVel.y, z: angVel.z * 0.88 }, true);

    // Brake/headlight emissives + controlled GTA 5 low-beam THREE.SpotLight road pools
    const isBraking = isPlayerDriven && (input.handbrake || (input.throttle < 0 && speedMs > 0.5));
    // Crisp ruby LED tail-light blades visible in Sunset (~1.85) & Neon Night (~2.45), flaring bright on brake (4.2)
    this.rig.brakeLightsMat.emissiveIntensity = isBraking ? 4.2 : 1.45 + effectiveNight * 1.0;
    this.rig.headLightsMat.emissiveIntensity = 0.65 + effectiveNight * 2.8 + (isPlayerDriven ? 0.85 : 0);

    if (this.rig.setHeadlightBeam) {
      if (isPlayerDriven) {
        // Controlled low-beam intensity: subtle ~14 at sunset, ~42 at monsoon, ~78 at Neon Night
        // Illuminates 30-40m of wet dark asphalt cleanly without blowing out overhead signs/poles
        const beamFactor = THREE.MathUtils.clamp((effectiveNight - 0.14) / 0.86, 0, 1);
        const beamIntensity = beamFactor > 0.02 ? 8 + beamFactor * 70 : 0;
        this.rig.setHeadlightBeam(beamIntensity, beamIntensity > 1, false);
      } else if (this.isHero && effectiveNight > 0.32) {
        // Subtle single curb pool on parked hero vehicles at dusk/night without GPU bloat
        const curbFactor = THREE.MathUtils.clamp((effectiveNight - 0.32) / 0.68, 0, 1);
        this.rig.setHeadlightBeam(14 + curbFactor * 26, true, true);
      } else {
        this.rig.setHeadlightBeam(0, false, true);
      }
    }

    this.syncVisuals(dt, speedMs);
  }

  private syncVisuals(dt: number, speedMs: number): void {
    const pos = this.body.translation();
    const rot = this.body.rotation();
    this.rig.root.position.set(pos.x, pos.y, pos.z);
    this.rig.root.quaternion.set(rot.x, rot.y, rot.z, rot.w);

    this.wheelSpin += (speedMs / Math.max(0.1, this.spec.wheelRadius)) * dt;

    this.spec.wheels.forEach((w, idx) => {
      const mesh = this.rig.wheels[idx];
      if (!mesh) return;
      const susp = this.controller.wheelSuspensionLength(idx) ?? this.spec.suspensionRestLength * 0.6;
      // Keep tricycle sidecar/rear wheel visually balanced cleanly
      const visualX = this.type === 'tricycle' && idx === 0 ? -0.56 : this.type === 'tricycle' && idx === 2 ? -0.56 : w.x;
      mesh.position.set(visualX, w.y - susp + this.spec.wheelRadius * 0.48, w.z);
      mesh.rotation.set(this.wheelSpin, w.isFront ? this.currentSteer : 0, 0, 'YXZ');
    });
  }

  dispose(): void {
    this.scene.remove(this.rig.root);
    this.rig.dispose();
    this.world.removeVehicleController(this.controller);
    this.world.removeRigidBody(this.body);
  }
}
