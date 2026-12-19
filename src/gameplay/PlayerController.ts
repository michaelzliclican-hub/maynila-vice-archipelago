import * as THREE from 'three';
import type { CameraPreset, GameMode } from '@/engine/types';
import type { InputManager } from '@/engine/InputManager';
import type { DrivableVehicle } from './VehicleController';

export class PlayerController {
  public readonly mesh: THREE.Group;
  public readonly position = new THREE.Vector3();
  public yaw = 0;
  public activeVehicle: DrivableVehicle | null = null;
  public nearbyVehicle: DrivableVehicle | null = null;
  public cameraPreset: CameraPreset = 'chase';

  // Camera rig state
  private orbitYaw = 0;
  private orbitPitch = 0.28;
  private orbitDist = 7.4;
  private readonly camCurrentPos = new THREE.Vector3();
  private readonly camCurrentLook = new THREE.Vector3();
  private walkCycle = 0;
  private verticalVel = 0;
  private isGrounded = true;

  // Limb references for walk animation
  private readonly leftArm: THREE.Mesh;
  private readonly rightArm: THREE.Mesh;
  private readonly leftLeg: THREE.Mesh;
  private readonly rightLeg: THREE.Mesh;

  // Studio free-fly camera state
  public readonly studioPos = new THREE.Vector3(-168, 18, 48);
  private studioYaw = 0.95;
  private studioPitch = -0.26;

  constructor(scene: THREE.Scene, startPos: THREE.Vector3, startYaw: number) {
    this.position.copy(startPos);
    this.yaw = startYaw;
    this.orbitYaw = startYaw;

    // Stylized articulated 3rd-person character (Manila coastal street vibe)
    this.mesh = new THREE.Group();
    const skinMat = new THREE.MeshStandardMaterial({ color: '#d49a6a', roughness: 0.7 });
    const jacketMat = new THREE.MeshStandardMaterial({ color: '#0ea5e9', roughness: 0.55 });
    const shirtMat = new THREE.MeshStandardMaterial({ color: '#fff7ed', roughness: 0.75 });
    const pantsMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.85 });
    const capMat = new THREE.MeshStandardMaterial({ color: '#f43f5e', roughness: 0.5 });

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.72, 0.3), jacketMat);
    torso.position.y = 1.16;
    torso.castShadow = true;
    this.mesh.add(torso);

    const tee = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.68, 0.32), shirtMat);
    tee.position.set(0, 1.16, 0.01);
    this.mesh.add(tee);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.38, 0.36), skinMat);
    head.position.y = 1.74;
    head.castShadow = true;
    this.mesh.add(head);

    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.14, 0.44), capMat);
    cap.position.set(0, 1.94, 0.05);
    this.mesh.add(cap);

    const armGeo = new THREE.BoxGeometry(0.18, 0.62, 0.18);
    this.leftArm = new THREE.Mesh(armGeo, jacketMat);
    this.leftArm.position.set(-0.38, 1.18, 0);
    this.leftArm.castShadow = true;
    this.mesh.add(this.leftArm);

    this.rightArm = new THREE.Mesh(armGeo, jacketMat);
    this.rightArm.position.set(0.38, 1.18, 0);
    this.rightArm.castShadow = true;
    this.mesh.add(this.rightArm);

    const legGeo = new THREE.BoxGeometry(0.22, 0.74, 0.22);
    this.leftLeg = new THREE.Mesh(legGeo, pantsMat);
    this.leftLeg.position.set(-0.15, 0.42, 0);
    this.leftLeg.castShadow = true;
    this.mesh.add(this.leftLeg);

    this.rightLeg = new THREE.Mesh(legGeo, pantsMat);
    this.rightLeg.position.set(0.15, 0.42, 0);
    this.rightLeg.castShadow = true;
    this.mesh.add(this.rightLeg);

    this.mesh.position.copy(this.position);
    scene.add(this.mesh);

    this.camCurrentPos.set(startPos.x - 14, startPos.y + 6, startPos.z + 10);
    this.camCurrentLook.set(startPos.x + 12, startPos.y + 1.5, startPos.z);
  }

  cycleCamera(): CameraPreset {
    const order: CameraPreset[] = ['chase', 'far', 'hood', 'orbit'];
    const next = order[(order.indexOf(this.cameraPreset) + 1) % order.length];
    this.cameraPreset = next;
    return next;
  }

  teleport(pos: THREE.Vector3, yaw?: number): void {
    if (this.activeVehicle) {
      const q = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 1, 0),
        yaw ?? this.activeVehicle.getYaw(),
      );
      this.activeVehicle.body.setTranslation({ x: pos.x, y: pos.y + 1.2, z: pos.z }, true);
      this.activeVehicle.body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
      this.activeVehicle.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      this.activeVehicle.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    }
    this.position.copy(pos);
    this.position.y = Math.max(0.05, pos.y - 1.0);
    if (yaw !== undefined) {
      this.yaw = yaw;
      this.orbitYaw = yaw;
    }
    this.mesh.position.copy(this.position);
    this.mesh.rotation.y = this.yaw;
  }

  enterVehicle(vehicle: DrivableVehicle): void {
    this.activeVehicle = vehicle;
    this.mesh.visible = false;
    this.orbitYaw = vehicle.getYaw();
  }

  exitVehicle(): DrivableVehicle | null {
    const prev = this.activeVehicle;
    if (!prev) return null;
    const exitOffset = new THREE.Vector3(prev.spec.exitOffsetX, 0.2, 0).applyQuaternion(
      prev.getQuaternion(),
    );
    const vPos = prev.getPosition();
    this.position.set(vPos.x + exitOffset.x, 0.08, vPos.z + exitOffset.z);
    this.yaw = prev.getYaw();
    this.mesh.position.copy(this.position);
    this.mesh.rotation.y = this.yaw;
    this.mesh.visible = true;
    this.activeVehicle = null;
    return prev;
  }

  update(
    dt: number,
    input: InputManager,
    camera: THREE.PerspectiveCamera,
    vehicles: DrivableVehicle[],
    gameMode: GameMode,
    simPaused: boolean,
  ): { enteredOrExited?: 'enter' | 'exit'; drifted: boolean } {
    const mouse = input.consumeMouseDelta();
    let enteredOrExited: 'enter' | 'exit' | undefined;
    let drifted = false;

    // Studio Free-Fly Camera Mode
    if (gameMode === 'studio') {
      if (mouse.isLooking) {
        this.studioYaw -= mouse.dx * 0.0045;
        this.studioPitch = THREE.MathUtils.clamp(
          this.studioPitch - mouse.dy * 0.0045,
          -1.35,
          1.35,
        );
      }
      const rot = new THREE.Euler(this.studioPitch, this.studioYaw, 0, 'YXZ');
      camera.quaternion.setFromEuler(rot);

      const flySpeed = input.isDown('ShiftLeft') || input.isDown('ShiftRight') ? 85 : 36;
      const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);

      if (input.isDown('KeyW') || input.isDown('ArrowUp')) this.studioPos.addScaledVector(forward, flySpeed * dt);
      if (input.isDown('KeyS') || input.isDown('ArrowDown')) this.studioPos.addScaledVector(forward, -flySpeed * dt);
      if (input.isDown('KeyD') || input.isDown('ArrowRight')) this.studioPos.addScaledVector(right, flySpeed * dt);
      if (input.isDown('KeyA') || input.isDown('ArrowLeft')) this.studioPos.addScaledVector(right, -flySpeed * dt);
      if (input.isDown('KeyE') || input.isDown('Space')) this.studioPos.y += flySpeed * dt * 0.7;
      if (input.isDown('KeyQ')) this.studioPos.y -= flySpeed * dt * 0.7;

      this.studioPos.y = Math.max(2.0, Math.min(220, this.studioPos.y));
      camera.position.copy(this.studioPos);
      camera.fov = THREE.MathUtils.lerp(camera.fov, 58, dt * 6);
      camera.updateProjectionMatrix();
      return { drifted: false };
    }

    // Play Mode: mouse orbit & zoom
    if (mouse.isLooking) {
      this.orbitYaw -= mouse.dx * 0.0042;
      this.orbitPitch = THREE.MathUtils.clamp(this.orbitPitch + mouse.dy * 0.0032, 0.08, 1.05);
    }
    if (mouse.wheel !== 0) {
      this.orbitDist = THREE.MathUtils.clamp(this.orbitDist + mouse.wheel * 0.006, 4.5, 16);
    }

    // Vehicle enter / exit toggle (E or F)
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
        v.stepPhysics(dt, { throttle, steer, handbrake }, true, 0);
      }

      const vPos = v.getPosition();
      const vYaw = v.getYaw();
      this.position.set(vPos.x, vPos.y, vPos.z);
      this.yaw = vYaw;
      this.nearbyVehicle = null;

      // Sync camera target with smooth spring-arm & dynamic GTA speed FOV
      let targetPos = new THREE.Vector3();
      let targetLook = new THREE.Vector3(vPos.x, vPos.y + 1.15, vPos.z);

      if (this.cameraPreset === 'hood') {
        const hoodOff = new THREE.Vector3(
          v.spec.hoodCameraOffset.x,
          v.spec.hoodCameraOffset.y,
          v.spec.hoodCameraOffset.z,
        ).applyQuaternion(v.getQuaternion());
        targetPos.copy(vPos).add(hoodOff);
        const lookAhead = new THREE.Vector3(0, 0, 18).applyQuaternion(v.getQuaternion());
        targetLook.copy(targetPos).add(lookAhead);
        this.camCurrentPos.copy(targetPos);
        this.camCurrentLook.copy(targetLook);
      } else {
        const distScale = this.cameraPreset === 'far' ? 1.48 : 1.0;
        if (!mouse.isLooking && this.cameraPreset !== 'orbit' && Math.abs(v.getSpeedMs()) > 1.2) {
          // Gently swing camera behind driving heading
          let diff = vYaw - this.orbitYaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          this.orbitYaw += diff * Math.min(1, dt * 3.6);
        }
        const backDist = Math.abs(v.spec.cameraOffset.z) * distScale;
        const height = v.spec.cameraOffset.y * (this.cameraPreset === 'far' ? 1.35 : 1.0);
        targetPos.set(
          vPos.x - Math.sin(this.orbitYaw) * backDist,
          vPos.y + height + Math.sin(this.orbitPitch) * 2.2,
          vPos.z - Math.cos(this.orbitYaw) * backDist,
        );
        this.camCurrentPos.lerp(targetPos, Math.min(1, dt * 7.5));
        this.camCurrentLook.lerp(targetLook, Math.min(1, dt * 11));
      }

      const speedFov = 58 + Math.min(18, v.getSpeedKmh() * 0.14);
      camera.fov = THREE.MathUtils.lerp(camera.fov, speedFov, dt * 5);
      camera.updateProjectionMatrix();
      camera.position.copy(this.camCurrentPos);
      camera.lookAt(this.camCurrentLook);
      return { enteredOrExited, drifted };
    }

    // On-Foot 3rd-Person Movement
    const moveFwd =
      (input.isDown('KeyW') || input.isDown('ArrowUp') ? 1 : 0) -
      (input.isDown('KeyS') || input.isDown('ArrowDown') ? 1 : 0);
    const moveRight =
      (input.isDown('KeyD') || input.isDown('ArrowRight') ? 1 : 0) -
      (input.isDown('KeyA') || input.isDown('ArrowLeft') ? 1 : 0);

    const moving = !simPaused && (moveFwd !== 0 || moveRight !== 0);
    const sprint = input.isDown('ShiftLeft') || input.isDown('ShiftRight');
    const speed = sprint ? 11.5 : 6.4;

    if (moving) {
      const camFwd = new THREE.Vector3(Math.sin(this.orbitYaw), 0, Math.cos(this.orbitYaw));
      const camRight = new THREE.Vector3(-Math.cos(this.orbitYaw), 0, Math.sin(this.orbitYaw));
      const moveDir = camFwd.multiplyScalar(moveFwd).add(camRight.multiplyScalar(moveRight)).normalize();

      this.position.x = THREE.MathUtils.clamp(this.position.x + moveDir.x * speed * dt, -238, 200);
      this.position.z = THREE.MathUtils.clamp(this.position.z + moveDir.z * speed * dt, -230, 220);

      // Keep off open ocean unless walking onto the Sunset Pier
      const onPier = this.position.z >= -15 && this.position.z <= 15 && this.position.x >= -240;
      if (!onPier && this.position.x < -172.5) {
        this.position.x = -172.5;
      }

      const targetYaw = Math.atan2(moveDir.x, moveDir.z);
      let diff = targetYaw - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.yaw += diff * Math.min(1, dt * 12);

      this.walkCycle += dt * (sprint ? 14 : 9);
      const swing = Math.sin(this.walkCycle) * (sprint ? 0.65 : 0.42);
      this.leftArm.rotation.x = swing;
      this.rightArm.rotation.x = -swing;
      this.leftLeg.rotation.x = -swing;
      this.rightLeg.rotation.x = swing;
    } else {
      this.leftArm.rotation.x *= 0.85;
      this.rightArm.rotation.x *= 0.85;
      this.leftLeg.rotation.x *= 0.85;
      this.rightLeg.rotation.x *= 0.85;
    }

    // Simple crisp jump arc on foot
    if (!simPaused && input.consumePress('Space') && this.isGrounded) {
      this.verticalVel = 7.4;
      this.isGrounded = false;
    }
    this.verticalVel -= 20 * dt;
    this.position.y += this.verticalVel * dt;
    if (this.position.y <= 0.1) {
      this.position.y = 0.1;
      this.verticalVel = 0;
      this.isGrounded = true;
    }

    this.mesh.position.copy(this.position);
    this.mesh.rotation.y = this.yaw;

    // Nearest enterable vehicle check
    let nearest: DrivableVehicle | null = null;
    let nearestDist = 5.2;
    for (const v of vehicles) {
      const dist = v.getPosition().distanceTo(this.position);
      if (dist < nearestDist) {
        nearestDist = dist;
        nearest = v;
      }
    }
    this.nearbyVehicle = nearest;

    // Smooth GTA on-foot spring-arm camera
    const targetLook = new THREE.Vector3(this.position.x, this.position.y + 1.55, this.position.z);
    const camPos = new THREE.Vector3(
      this.position.x - Math.sin(this.orbitYaw) * Math.cos(this.orbitPitch) * this.orbitDist,
      this.position.y + 1.85 + Math.sin(this.orbitPitch) * this.orbitDist,
      this.position.z - Math.cos(this.orbitYaw) * Math.cos(this.orbitPitch) * this.orbitDist,
    );
    this.camCurrentPos.lerp(camPos, Math.min(1, dt * 8.5));
    this.camCurrentLook.lerp(targetLook, Math.min(1, dt * 12));
    camera.fov = THREE.MathUtils.lerp(camera.fov, sprint && moving ? 62 : 56, dt * 6);
    camera.updateProjectionMatrix();
    camera.position.copy(this.camCurrentPos);
    camera.lookAt(this.camCurrentLook);

    return { drifted: false };
  }

  getStudioState(): { pos: THREE.Vector3; yaw: number; pitch: number } {
    return { pos: this.studioPos, yaw: this.studioYaw, pitch: this.studioPitch };
  }

  focusPoint(point: THREE.Vector3): void {
    this.studioPos.set(point.x - 16, Math.max(8, point.y + 10), point.z + 18);
    const dx = point.x - this.studioPos.x;
    const dy = point.y - this.studioPos.y;
    const dz = point.z - this.studioPos.z;
    this.studioYaw = Math.atan2(-dx, -dz);
    this.studioPitch = Math.atan2(dy, Math.hypot(dx, dz));
  }
}
