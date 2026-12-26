import * as THREE from 'three';
import type { CameraPreset, GameMode } from '@/engine/types';
import type { InputManager } from '@/engine/InputManager';
import type { DrivableVehicle } from './VehicleController';
import { createContactShadowMesh } from './VehicleFactory';
import { createProtagonistRig, type ProtagonistRig } from './ProtagonistFactory';

const NS_AVENUES: ReadonlyArray<{ x: number; halfWidth: number }> = [
  { x: -130, halfWidth: 10 }, // Roxas Baywalk Blvd (width 20)
  { x: -30, halfWidth: 8 },
  { x: 70, halfWidth: 8 },
  { x: 170, halfWidth: 8 },
];

const EW_STREETS: ReadonlyArray<number> = [-210, -110, -10, 90, 190];

// Exact CityBuilder.ts concrete block sidewalk slabs: BoxGeometry(sw, 0.14, sd) centered at y = 0.072 -> top = 0.142
const SIDEWALK_TOP_Y = 0.142;
const SIDEWALK_CURB_TOP_Y = 0.16;
const SIDEWALK_X_SPANS: ReadonlyArray<readonly [number, number]> = [
  [-119.45, -38.55],
  [-21.45, 61.45],
  [78.55, 161.45],
];
const SIDEWALK_Z_SPANS: ReadonlyArray<readonly [number, number]> = [
  [-201.45, -118.55],
  [-101.45, -18.55],
  [-1.45, 81.45],
  [98.55, 181.45],
];

const ORBIT_PITCH_MIN = -0.68;
const ORBIT_PITCH_MAX = 1.15;
const STUDIO_PITCH_LIMIT = 1.35;
const CAMERA_GROUND_CLEARANCE = 0.55;
const DEFAULT_ONFOOT_DIST = 4.0;
const DEFAULT_ONFOOT_PITCH = 0.13;
const ONFOOT_SHOULDER_OFFSET = 0.45;
const ONFOOT_CAM_HEIGHT = 1.42;
const ONFOOT_LOOK_HEIGHT = 1.34;
const EXIT_SIDE_EXTRA_CLEARANCE = 0.15;
const EXIT_PLAYER_OUTWARD_YAW = 0.16;
const EXIT_CAMERA_THREE_QUARTER_YAW = 0.28;

export class PlayerController {
  public readonly mesh: THREE.Group;
  public readonly rig: ProtagonistRig;
  public readonly position = new THREE.Vector3();
  public yaw = 0;
  public wearingSunglasses = true;
  public activeVehicle: DrivableVehicle | null = null;
  public nearbyVehicle: DrivableVehicle | null = null;
  public cameraPreset: CameraPreset = 'chase';

  // Camera rig state (GTA 5 low-slung chase & heroic over-the-shoulder distance)
  private orbitYaw = 0;
  private orbitPitch = DEFAULT_ONFOOT_PITCH;
  private orbitDist = DEFAULT_ONFOOT_DIST;
  private readonly camCurrentPos = new THREE.Vector3();
  private readonly camCurrentLook = new THREE.Vector3();
  private snapCameraNextFrame = false;
  private verticalVel = 0;
  private isGrounded = true;
  private currentSpeed = 0;
  private smoothTurnRate = 0;
  private moveDir = new THREE.Vector3(0, 0, 1);
  private readonly scene: THREE.Scene;
  private readonly contactShadow: THREE.Mesh;
  private readonly contactShadowBaseOpacity = 0.56;
  private contactShadowEnabled = true;

  // Studio free-fly camera state
  public readonly studioPos = new THREE.Vector3(-168, 18, 48);
  private studioYaw = 0.95;
  private studioPitch = -0.26;

  // Reusable scratch objects to eliminate per-frame allocations in hot camera/movement paths
  private readonly tmpTargetPos = new THREE.Vector3();
  private readonly tmpTargetLook = new THREE.Vector3();
  private readonly tmpVecA = new THREE.Vector3();
  private readonly tmpVecB = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');

  private getGroundHeight(x: number, z: number): number {
    // Elevated Metro Skyway deck (x = 170, z = -195..135, deckY = 9.2) + south/north ramps
    if (Math.abs(x - 170) <= 7.5) {
      if (z >= -195 && z <= 135) return 9.2;
      if (z > 135 && z <= 197) return Math.max(0, 9.2 * (1 - (z - 135) / 62));
      if (z < -195 && z >= -257) return Math.max(0, 9.2 * (1 - (-195 - z) / 62));
    }
    // Sunset Pier top sits at exact y = 0.40 (box height 0.8 centered at y = 0)
    if (x <= -174 && x >= -242 && z >= -16 && z <= 16) return 0.40;
    // Roxas Baywalk stone promenade top sits at exact y = 0.345 (box height 0.35 centered at y = 0.17)
    if (x >= -175 && x <= -140 && z >= -245 && z <= 235) return 0.345;
    // Poblacion Heritage Fountain circular stone apron top sits at exact y = 0.20
    // (CylinderGeometry top r=9.4, bottom r=9.7 around (10, 40); midpoint 9.55 prevents floating on cobbles)
    if (Math.hypot(x - 10, z - 40) <= 9.55) return 0.20;
    // Poblacion Market Plaza cobblestone slab top sits at exact y = 0.14 (x in [-22, 62], z in [-2, 82])
    if (x >= -22 && x <= 62 && z >= -2 && z <= 82) return 0.14;
    // Raised CBD & Old Town concrete city-block sidewalk slabs (CityBuilder.ts top y = 0.142)
    for (const [minZ, maxZ] of SIDEWALK_Z_SPANS) {
      if (z >= minZ && z <= maxZ) {
        for (const [minX, maxX] of SIDEWALK_X_SPANS) {
          if (x >= minX && x <= maxX) return SIDEWALK_TOP_Y;
        }
        break;
      }
    }
    // Outer perimeter sidewalk shoulders (East Ring Road, North Skyline, South Heritage Blvd)
    if (x >= 178.55 && x <= 196 && z >= -218 && z <= 198) return SIDEWALK_TOP_Y;
    if (x >= -119.45 && x <= 178) {
      if (z >= -234 && z <= -218.55) return SIDEWALK_TOP_Y;
      if (z >= 198.55 && z <= 214) return SIDEWALK_TOP_Y;
    }
    // North Harbor quay road (x in [-140, 180], z in [-343, -327], top y = 0.09)
    if (z >= -343 && z <= -327 && x >= -140 && x <= 180) return 0.09;
    // E-W asphalt streets top sits at y = 0.09 (height 0.08 centered at y = 0.05, x in [-140, 180])
    if (x >= -140 && x <= 180) {
      for (const sz of EW_STREETS) {
        if (Math.abs(z - sz) <= 8) return 0.09;
      }
    }
    // N-S asphalt avenues top sits at y = 0.08 (height 0.08 centered at y = 0.04, z in [-220, 200])
    if (z >= -220 && z <= 200) {
      for (const ave of NS_AVENUES) {
        if (Math.abs(x - ave.x) <= ave.halfWidth) return 0.08;
      }
    }
    // Pasig bridges extending Ayala (x = -30) & Intramuros (x = 70) northward (z in [-338, -206], top y = 0.08)
    if (z >= -338 && z <= -206 && (Math.abs(x + 30) <= 8 || Math.abs(x - 70) <= 8)) {
      return 0.08;
    }
    // Roadside raised concrete curb strips (width 0.65 centered at halfW + 0.3, top y = 0.16)
    if (x >= -140 && x <= 180) {
      for (const sz of EW_STREETS) {
        const dz = Math.abs(z - sz);
        if (dz > 8 && dz <= 8.625) return SIDEWALK_CURB_TOP_Y;
      }
    }
    if (z >= -220 && z <= 200) {
      for (const ave of NS_AVENUES) {
        const dx = Math.abs(x - ave.x);
        if (dx > ave.halfWidth && dx <= ave.halfWidth + 0.625) return SIDEWALK_CURB_TOP_Y;
      }
    }
    // Tropical Cove sand / landmass ground slab top sits at exact y = 0.00 (matches Rapier collider)
    return 0.0;
  }

  constructor(scene: THREE.Scene, startPos: THREE.Vector3, startYaw: number) {
    this.scene = scene;
    this.position.copy(startPos);
    this.position.y = this.getGroundHeight(startPos.x, startPos.z);
    this.yaw = startYaw;
    // Start with a flattering hero 3/4 view showing both the Baywalk sunset & the protagonist!
    this.orbitYaw = startYaw + 0.15;

    this.rig = createProtagonistRig();
    this.rig.setWearingSunglasses(this.wearingSunglasses);
    this.mesh = this.rig.root;
    this.mesh.position.copy(this.position);
    this.mesh.rotation.y = this.yaw;
    scene.add(this.mesh);

    // Compact soft elliptical foot contact AO oval (hidden when seated in vehicle)
    this.contactShadow = createContactShadowMesh(0.92, 0.72, this.contactShadowBaseOpacity);
    scene.add(this.contactShadow);
    this.syncContactShadow(this.position.y);

    const rightX = -Math.cos(this.orbitYaw) * ONFOOT_SHOULDER_OFFSET;
    const rightZ = Math.sin(this.orbitYaw) * ONFOOT_SHOULDER_OFFSET;
    const cosPitch = Math.cos(this.orbitPitch);
    const sinPitch = Math.sin(this.orbitPitch);
    const initCamX = this.position.x - Math.sin(this.orbitYaw) * cosPitch * this.orbitDist + rightX;
    const initCamZ = this.position.z - Math.cos(this.orbitYaw) * cosPitch * this.orbitDist + rightZ;
    const initCamY = Math.max(
      this.getGroundHeight(initCamX, initCamZ) + CAMERA_GROUND_CLEARANCE,
      this.position.y + ONFOOT_CAM_HEIGHT + sinPitch * this.orbitDist,
    );
    this.camCurrentPos.set(initCamX, initCamY, initCamZ);
    this.camCurrentLook.set(
      this.position.x + rightX,
      this.position.y + ONFOOT_LOOK_HEIGHT,
      this.position.z + rightZ,
    );
  }

  /** Toggle visibility of the on-foot protagonist's ground contact AO oval. */
  setContactShadowVisible(visible: boolean): void {
    this.contactShadowEnabled = visible;
    this.syncContactShadow();
  }

  private syncContactShadow(groundY?: number): void {
    if (!this.contactShadowEnabled || this.activeVehicle !== null) {
      this.contactShadow.visible = false;
      return;
    }
    const gy = groundY ?? this.getGroundHeight(this.position.x, this.position.z);
    const jumpHeight = Math.max(0, this.position.y - gy);
    this.contactShadow.visible = true;
    this.contactShadow.position.set(this.position.x, gy + 0.015, this.position.z);
    this.contactShadow.rotation.y = this.yaw;
    const scale = 1 + jumpHeight * 0.14;
    this.contactShadow.scale.set(scale, 1, scale);
    const mat = this.contactShadow.material as THREE.MeshBasicMaterial;
    mat.opacity = this.contactShadowBaseOpacity * Math.max(0.22, 1 - jumpHeight * 0.45);
  }

  setWearingSunglasses(wearing: boolean): void {
    this.wearingSunglasses = wearing;
    this.rig.setWearingSunglasses(wearing);
  }

  cycleCamera(): CameraPreset {
    const order: CameraPreset[] = ['chase', 'far', 'hood', 'orbit'];
    const next = order[(order.indexOf(this.cameraPreset) + 1) % order.length];
    this.cameraPreset = next;
    return next;
  }

  setOrbitAngles(yaw: number, pitch?: number, dist?: number): void {
    this.orbitYaw = yaw;
    if (pitch !== undefined) {
      this.orbitPitch = THREE.MathUtils.clamp(pitch, ORBIT_PITCH_MIN, ORBIT_PITCH_MAX);
    }
    if (dist !== undefined) this.orbitDist = THREE.MathUtils.clamp(dist, 2.2, 16);
  }

  private computeVehicleChaseTargets(
    v: DrivableVehicle,
    outPos: THREE.Vector3,
    outLook: THREE.Vector3,
  ): void {
    const vPos = v.getPosition();
    if (this.cameraPreset === 'hood') {
      this.tmpVecA
        .set(v.spec.hoodCameraOffset.x, v.spec.hoodCameraOffset.y, v.spec.hoodCameraOffset.z)
        .applyQuaternion(v.getQuaternion());
      outPos.copy(vPos).add(this.tmpVecA);
      this.tmpVecB.set(0, 0, 18).applyQuaternion(v.getQuaternion());
      outLook.copy(outPos).add(this.tmpVecB);
      return;
    }

    const isFar = this.cameraPreset === 'far';
    const distScale = isFar ? 1.24 : 0.82;
    const heightScale = isFar ? 1.02 : 0.7;
    const backDist = Math.abs(v.spec.cameraOffset.z) * distScale;
    const baseHeight = v.spec.cameraOffset.y * heightScale;
    const pitchLift = Math.sin(this.orbitPitch) * 1.65;

    const camX = vPos.x - Math.sin(this.orbitYaw) * backDist;
    const camZ = vPos.z - Math.cos(this.orbitYaw) * backDist;
    const minGroundY = this.getGroundHeight(camX, camZ) + CAMERA_GROUND_CLEARANCE;
    outPos.set(camX, Math.max(minGroundY, vPos.y + baseHeight + pitchLift), camZ);

    // Look slightly ahead of the car so the glossy rear haunches sit in the lower-third
    // while Roxas Baywalk, Manila Bay sunset, and the Makati/BGC skyline frame above;
    // negative pitch smoothly tilts upward toward skyscrapers, Ferris wheel, and gulls.
    const lookAhead = v.type === 'jeepney' ? 2.8 : 2.5;
    const lookHeight = v.type === 'jeepney' ? 1.48 : 1.06;
    const upwardTilt =
      this.orbitPitch < 0 ? -Math.sin(this.orbitPitch) * (backDist + lookAhead) * 0.85 : 0;
    outLook.set(
      vPos.x + Math.sin(this.orbitYaw) * lookAhead,
      vPos.y + lookHeight + upwardTilt,
      vPos.z + Math.cos(this.orbitYaw) * lookAhead,
    );
  }

  teleport(pos: THREE.Vector3, yaw?: number): void {
    if (this.activeVehicle) {
      const targetYaw = yaw ?? this.activeVehicle.getYaw();
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), targetYaw);
      this.activeVehicle.body.setTranslation({ x: pos.x, y: pos.y + 1.2, z: pos.z }, true);
      this.activeVehicle.body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
      this.activeVehicle.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      this.activeVehicle.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      this.orbitYaw = targetYaw;
      this.computeVehicleChaseTargets(this.activeVehicle, this.camCurrentPos, this.camCurrentLook);
    }
    this.position.copy(pos);
    this.position.y = this.getGroundHeight(pos.x, pos.z);
    this.verticalVel = 0;
    this.isGrounded = true;
    this.currentSpeed = 0;
    this.smoothTurnRate = 0;
    if (yaw !== undefined) {
      this.yaw = yaw;
      this.orbitYaw = yaw;
    }
    this.mesh.position.copy(this.position);
    this.mesh.rotation.y = this.yaw;
    this.syncContactShadow(this.position.y);
    this.snapCameraNextFrame = true;
  }

  enterVehicle(vehicle: DrivableVehicle): void {
    if (this.activeVehicle && this.activeVehicle !== vehicle) {
      this.activeVehicle.notifyDrivenState(false);
    }
    this.activeVehicle = vehicle;
    this.mesh.visible = false;
    this.contactShadow.visible = false;
    this.currentSpeed = 0;
    this.smoothTurnRate = 0;
    const vPos = vehicle.getPosition();
    const vYaw = vehicle.getYaw();
    this.position.set(vPos.x, vPos.y, vPos.z);
    this.yaw = vYaw;
    this.orbitYaw = vYaw;
    this.orbitPitch = 0.09;
    vehicle.notifyDrivenState(true);
    this.computeVehicleChaseTargets(vehicle, this.camCurrentPos, this.camCurrentLook);
    this.snapCameraNextFrame = true;
  }

  exitVehicle(): DrivableVehicle | null {
    const prev = this.activeVehicle;
    if (!prev) return null;
    prev.notifyDrivenState(false);
    const exitSide = Math.sign(prev.spec.exitOffsetX) || -1;
    this.tmpVecA
      .set(prev.spec.exitOffsetX + exitSide * EXIT_SIDE_EXTRA_CLEARANCE, 0.2, 0)
      .applyQuaternion(prev.getQuaternion());
    const vPos = prev.getPosition();
    const vYaw = prev.getYaw();
    const ex = vPos.x + this.tmpVecA.x;
    const ez = vPos.z + this.tmpVecA.z;
    this.position.set(ex, this.getGroundHeight(ex, ez), ez);
    this.verticalVel = 0;
    this.isGrounded = true;
    this.currentSpeed = 0;
    this.smoothTurnRate = 0;
    // Angle protagonist slightly outward & orbit camera to an open 3/4 view clear of the door
    this.yaw = vYaw + exitSide * EXIT_PLAYER_OUTWARD_YAW;
    this.orbitYaw = vYaw - exitSide * EXIT_CAMERA_THREE_QUARTER_YAW;
    this.orbitPitch = DEFAULT_ONFOOT_PITCH;
    this.mesh.position.copy(this.position);
    this.mesh.rotation.y = this.yaw;
    this.mesh.visible = true;
    this.activeVehicle = null;
    this.syncContactShadow(this.position.y);
    // Smoothly glide from vehicle chase/hood camera into heroic on-foot 3/4 framing (no abrupt snap)
    this.snapCameraNextFrame = false;
    return prev;
  }

  update(
    dt: number,
    input: InputManager,
    camera: THREE.PerspectiveCamera,
    vehicles: DrivableVehicle[],
    gameMode: GameMode,
    simPaused: boolean,
    nightFactor?: number,
  ): { enteredOrExited?: 'enter' | 'exit'; drifted: boolean } {
    const mouse = input.consumeMouseDelta();
    let enteredOrExited: 'enter' | 'exit' | undefined;
    let drifted = false;

    if (gameMode === 'studio') {
      if (mouse.isLooking) {
        this.studioYaw -= mouse.dx * 0.0045;
        this.studioPitch = THREE.MathUtils.clamp(
          this.studioPitch - mouse.dy * 0.0045,
          -STUDIO_PITCH_LIMIT,
          STUDIO_PITCH_LIMIT,
        );
      }
      this.tmpEuler.set(this.studioPitch, this.studioYaw, 0, 'YXZ');
      camera.quaternion.setFromEuler(this.tmpEuler);

      const flySpeed = input.isDown('ShiftLeft') || input.isDown('ShiftRight') ? 85 : 36;
      const forward = this.tmpVecA.set(0, 0, -1).applyQuaternion(camera.quaternion);
      const right = this.tmpVecB.set(1, 0, 0).applyQuaternion(camera.quaternion);

      if (input.isDown('KeyW') || input.isDown('ArrowUp')) this.studioPos.addScaledVector(forward, flySpeed * dt);
      if (input.isDown('KeyS') || input.isDown('ArrowDown')) this.studioPos.addScaledVector(forward, -flySpeed * dt);
      if (input.isDown('KeyD') || input.isDown('ArrowRight')) this.studioPos.addScaledVector(right, flySpeed * dt);
      if (input.isDown('KeyA') || input.isDown('ArrowLeft')) this.studioPos.addScaledVector(right, -flySpeed * dt);
      if (input.isDown('KeyE') || input.isDown('Space')) this.studioPos.y += flySpeed * dt * 0.7;
      if (input.isDown('KeyQ')) this.studioPos.y -= flySpeed * dt * 0.7;

      this.studioPos.y = Math.max(1.6, Math.min(220, this.studioPos.y));
      camera.position.copy(this.studioPos);
      camera.fov = THREE.MathUtils.lerp(camera.fov, 55, dt * 6);
      camera.updateProjectionMatrix();
      return { drifted: false };
    }

    if (mouse.isLooking) {
      this.orbitYaw -= mouse.dx * 0.0042;
      this.orbitPitch = THREE.MathUtils.clamp(
        this.orbitPitch + mouse.dy * 0.0032,
        ORBIT_PITCH_MIN,
        ORBIT_PITCH_MAX,
      );
    }
    if (mouse.wheel !== 0) {
      this.orbitDist = THREE.MathUtils.clamp(this.orbitDist + mouse.wheel * 0.005, 2.2, 16);
    }

    if (!simPaused && (input.consumePress('KeyE') || input.consumePress('KeyF'))) {
      if (this.activeVehicle) {
        this.exitVehicle();
        enteredOrExited = 'exit';
      } else if (this.nearbyVehicle) {
        this.enterVehicle(this.nearbyVehicle);
        enteredOrExited = 'enter';
      }
    }

    if (this.activeVehicle) {
      const v = this.activeVehicle;
      const throttle =
        (input.isDown('KeyW') || input.isDown('ArrowUp') ? 1 : 0) -
        (input.isDown('KeyS') || input.isDown('ArrowDown') ? 1 : 0);
      const steer =
        (input.isDown('KeyA') || input.isDown('ArrowLeft') ? 1 : 0) -
        (input.isDown('KeyD') || input.isDown('ArrowRight') ? 1 : 0);
      const handbrake = input.isDown('Space');

      if (!simPaused) {
        drifted = handbrake && v.getSpeedKmh() > 22;
        v.stepPhysics(dt, { throttle, steer, handbrake }, true, nightFactor);
      }

      const vPos = v.getPosition();
      const vYaw = v.getYaw();
      this.position.set(vPos.x, vPos.y, vPos.z);
      this.yaw = vYaw;
      this.nearbyVehicle = null;

      if (
        this.cameraPreset !== 'hood' &&
        !mouse.isLooking &&
        this.cameraPreset !== 'orbit' &&
        Math.abs(v.getSpeedMs()) > 1.2
      ) {
        let diff = vYaw - this.orbitYaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.orbitYaw += diff * Math.min(1, dt * 3.8);
      }

      this.computeVehicleChaseTargets(v, this.tmpTargetPos, this.tmpTargetLook);

      const speedFov = 50 + Math.min(8, v.getSpeedKmh() * 0.065);
      if (this.snapCameraNextFrame || this.cameraPreset === 'hood') {
        this.camCurrentPos.copy(this.tmpTargetPos);
        this.camCurrentLook.copy(this.tmpTargetLook);
        camera.fov = speedFov;
        this.snapCameraNextFrame = false;
      } else {
        this.camCurrentPos.lerp(this.tmpTargetPos, Math.min(1, dt * 8.0));
        this.camCurrentLook.lerp(this.tmpTargetLook, Math.min(1, dt * 11.5));
        camera.fov = THREE.MathUtils.lerp(camera.fov, speedFov, dt * 5.5);
      }

      if (this.cameraPreset !== 'hood') {
        const minVehicleCamY =
          this.getGroundHeight(this.camCurrentPos.x, this.camCurrentPos.z) + CAMERA_GROUND_CLEARANCE;
        if (this.camCurrentPos.y < minVehicleCamY) {
          this.camCurrentPos.y = minVehicleCamY;
        }
      }

      camera.updateProjectionMatrix();
      camera.position.copy(this.camCurrentPos);
      camera.lookAt(this.camCurrentLook);
      return { enteredOrExited, drifted };
    }

    // On-Foot 3rd-Person Movement (smooth acceleration, turn-banking & landing spring)
    const safeDt = Math.min(Math.max(dt, 0), 0.05);
    const moveFwd =
      (input.isDown('KeyW') || input.isDown('ArrowUp') ? 1 : 0) -
      (input.isDown('KeyS') || input.isDown('ArrowDown') ? 1 : 0);
    const moveRight =
      (input.isDown('KeyD') || input.isDown('ArrowRight') ? 1 : 0) -
      (input.isDown('KeyA') || input.isDown('ArrowLeft') ? 1 : 0);

    const moving = !simPaused && (moveFwd !== 0 || moveRight !== 0);
    const sprintHeld = input.isDown('ShiftLeft') || input.isDown('ShiftRight');
    const isSprinting = moving && sprintHeld;
    const targetSpeed = moving ? (isSprinting ? 10.5 : 5.8) : 0;

    // Frame-rate independent smooth acceleration & crisp deceleration
    const accelRate = moving ? (isSprinting ? 11.5 : 13.5) : 16.0;
    const speedAlpha = 1 - Math.exp(-accelRate * safeDt);
    this.currentSpeed = THREE.MathUtils.lerp(this.currentSpeed, targetSpeed, speedAlpha);
    if (!moving && this.currentSpeed < 0.08) {
      this.currentSpeed = 0;
    }

    let rawTurnRate = 0;
    if (moving) {
      const camFwd = this.tmpVecA.set(Math.sin(this.orbitYaw), 0, Math.cos(this.orbitYaw));
      const camRight = this.tmpVecB.set(-Math.cos(this.orbitYaw), 0, Math.sin(this.orbitYaw));
      this.moveDir.copy(camFwd).multiplyScalar(moveFwd).addScaledVector(camRight, moveRight).normalize();

      const targetYaw = Math.atan2(this.moveDir.x, this.moveDir.z);
      let diff = targetYaw - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const yawAlpha = 1 - Math.exp(-11.5 * safeDt);
      const yawStep = diff * yawAlpha;
      this.yaw += yawStep;
      rawTurnRate = safeDt > 0.0001 ? THREE.MathUtils.clamp(yawStep / safeDt, -10, 10) : 0;
    }
    const turnAlpha = 1 - Math.exp(-14 * safeDt);
    this.smoothTurnRate = THREE.MathUtils.lerp(this.smoothTurnRate, rawTurnRate, turnAlpha);
    if (!moving && Math.abs(this.smoothTurnRate) < 0.002) {
      this.smoothTurnRate = 0;
    }

    if (!simPaused && this.currentSpeed > 0.05) {
      // Allow full Phase 2 map travel: Sunset Pier (west x >= -238), East Ring sidewalk (x <= 200),
      // North Harbor / Tropical Cove / Port Yard / Pasig Bridges (z >= -410), South Heritage Blvd (z <= 220)
      this.position.x = THREE.MathUtils.clamp(this.position.x + this.moveDir.x * this.currentSpeed * dt, -238, 200);
      this.position.z = THREE.MathUtils.clamp(this.position.z + this.moveDir.z * this.currentSpeed * dt, -410, 220);

      const onPier = this.position.z >= -15 && this.position.z <= 15 && this.position.x >= -240;
      if (!onPier && this.position.x < -172.5) {
        this.position.x = -172.5;
      }
    }

    let landImpact = 0;
    if (!simPaused && input.consumePress('Space') && this.isGrounded) {
      this.verticalVel = 7.2;
      this.isGrounded = false;
    }

    const groundY = this.getGroundHeight(this.position.x, this.position.z);
    if (this.isGrounded) {
      // Smoothly glide across curbs/steps between road, plaza, fountain apron, promenade & Sunset Pier
      const stepDelta = groundY - this.position.y;
      if (Math.abs(stepDelta) < 0.48) {
        const groundAlpha = 1 - Math.exp(-20 * safeDt);
        this.position.y = THREE.MathUtils.lerp(this.position.y, groundY, groundAlpha);
        if (Math.abs(groundY - this.position.y) < 0.0005) {
          this.position.y = groundY;
        }
      } else {
        this.isGrounded = false;
      }
    } else {
      this.verticalVel -= 20.5 * dt;
      this.position.y += this.verticalVel * dt;
      if (this.position.y <= groundY) {
        landImpact = THREE.MathUtils.clamp(Math.abs(this.verticalVel) / 10.5, 0.15, 1.0);
        this.position.y = groundY;
        this.verticalVel = 0;
        this.isGrounded = true;
      }
    }

    this.rig.updateAnimation(safeDt, this.currentSpeed, isSprinting, !this.isGrounded, {
      turnRate: this.smoothTurnRate,
      landImpact,
      verticalVel: this.verticalVel,
    });
    this.mesh.position.copy(this.position);
    this.mesh.rotation.y = this.yaw;
    this.syncContactShadow(groundY);

    let nearest: DrivableVehicle | null = null;
    let nearestDist = 5.4;
    for (const v of vehicles) {
      const dist = v.getPosition().distanceTo(this.position);
      if (dist < nearestDist) {
        nearestDist = dist;
        nearest = v;
      }
    }
    this.nearbyVehicle = nearest;

    // Classic GTA 5/6 over-the-shoulder framing with slight horizontal offset.
    // Negative orbitPitch clamps camera above surface ground/water while lifting
    // the look target smoothly so upward shots frame the Maynila Eye, CBD towers, & gulls.
    const rightVec = this.tmpRight.set(-Math.cos(this.orbitYaw), 0, Math.sin(this.orbitYaw));
    const shoulderOff = this.cameraPreset === 'orbit' ? 0 : ONFOOT_SHOULDER_OFFSET;
    const distScale = this.cameraPreset === 'far' ? 1.55 : this.cameraPreset === 'hood' ? 0.55 : 1.0;
    const dist = this.orbitDist * distScale;

    const cosPitch = Math.cos(this.orbitPitch);
    const sinPitch = Math.sin(this.orbitPitch);
    const camX =
      this.position.x - Math.sin(this.orbitYaw) * cosPitch * dist + rightVec.x * shoulderOff;
    const camZ =
      this.position.z - Math.cos(this.orbitYaw) * cosPitch * dist + rightVec.z * shoulderOff;
    const rawCamY = this.position.y + ONFOOT_CAM_HEIGHT + sinPitch * dist;
    const minCamY = this.getGroundHeight(camX, camZ) + CAMERA_GROUND_CLEARANCE;
    const camY = Math.max(minCamY, rawCamY);
    const groundClampDeficit = Math.max(0, minCamY - rawCamY);

    const targetLook = this.tmpTargetLook.set(
      this.position.x + rightVec.x * shoulderOff,
      this.position.y + ONFOOT_LOOK_HEIGHT + groundClampDeficit,
      this.position.z + rightVec.z * shoulderOff,
    );
    const camPos = this.tmpTargetPos.set(camX, camY, camZ);
    if (this.snapCameraNextFrame) {
      this.camCurrentPos.copy(camPos);
      this.camCurrentLook.copy(targetLook);
      camera.fov = 50;
      this.snapCameraNextFrame = false;
    } else {
      this.camCurrentPos.lerp(camPos, 1 - Math.exp(-9.5 * safeDt));
      this.camCurrentLook.lerp(targetLook, 1 - Math.exp(-12 * safeDt));
      camera.fov = THREE.MathUtils.lerp(camera.fov, isSprinting ? 58 : 50, 1 - Math.exp(-6 * safeDt));
    }

    const minLerpedCamY =
      this.getGroundHeight(this.camCurrentPos.x, this.camCurrentPos.z) + CAMERA_GROUND_CLEARANCE;
    if (this.camCurrentPos.y < minLerpedCamY) {
      this.camCurrentPos.y = minLerpedCamY;
    }
    camera.updateProjectionMatrix();
    camera.position.copy(this.camCurrentPos);
    camera.lookAt(this.camCurrentLook);

    return { drifted: false };
  }

  getStudioState(): { pos: THREE.Vector3; yaw: number; pitch: number } {
    return { pos: this.studioPos, yaw: this.studioYaw, pitch: this.studioPitch };
  }

  focusPoint(point: THREE.Vector3): void {
    this.studioPos.set(point.x - 14, Math.max(6, point.y + 8), point.z + 16);
    const dx = point.x - this.studioPos.x;
    const dy = point.y - this.studioPos.y;
    const dz = point.z - this.studioPos.z;
    this.studioYaw = Math.atan2(-dx, -dz);
    this.studioPitch = Math.atan2(dy, Math.hypot(dx, dz));
  }

  dispose(): void {
    this.scene.remove(this.contactShadow);
    this.contactShadow.geometry.dispose();
    (this.contactShadow.material as THREE.Material).dispose();
    this.rig.dispose();
  }
}
