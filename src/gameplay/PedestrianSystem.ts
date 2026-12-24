import * as THREE from 'three';
import { getTrafficLightState, type CityLayout, type PedestrianRoute } from '@/world/CityLayout';
import { createContactShadowMesh } from './VehicleFactory';

type RegularPose = 'idle' | 'wave' | 'phone';

interface PedestrianAgent {
  root: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  leftArm: THREE.Mesh;
  rightArm: THREE.Mesh;
  phoneProp: THREE.Mesh;
  umbrella: THREE.Group;
  contactShadow: THREE.Mesh;
  route: PedestrianRoute;
  targetIdx: number;
  x: number;
  z: number;
  homeX: number;
  homeZ: number;
  homeYaw: number;
  yaw: number;
  walkSpeed: number;
  phase: number;
  panicTimer: number;
  fleeDirX: number;
  fleeDirZ: number;
  umbrellaScale: number;
  isRegular: boolean;
  pose: RegularPose;
  waitBlend: number;
}

const DEFAULT_NS_AVENUES = [-130, -30, 70, 170];
const DEFAULT_EW_STREETS = [-210, -110, -10, 90, 190];

const SKIN_TONES = ['#b9805a', '#c9926b', '#a86f49', '#d2a17b'];
const SHIRT_COLORS = ['#3b4958', '#d4d0c6', '#6e4b3a', '#315452', '#7d3a3a', '#4d5244', '#2d3748', '#a0885c'];
const PANTS_COLORS = ['#2b313a', '#484d3f', '#3d3732', '#1f2937'];
const UMBRELLA_COLORS = ['#1d4f6e', '#7f1d1d', '#334155', '#14532d', '#78350f', '#4c1d95'];

function getPedestrianGroundY(x: number, z: number): number {
  if (x >= -242 && x < -174 && z >= -16 && z <= 16) return 0.4;
  if (x >= -175 && x <= -140 && z >= -245 && z <= 235) return 0.345;
  if (x >= -22 && x <= 62 && z >= -2 && z <= 82) return 0.14;
  return 0.08;
}

interface RegularSpot {
  x: number;
  z: number;
  yaw: number;
  pose: RegularPose;
}

function buildRegularSpots(layout: CityLayout): RegularSpot[] {
  const spots: RegularSpot[] = [];

  // Poblacion Market stall regulars (browsing, waving, checking phone)
  const stalls = layout.marketStalls ?? [];
  for (let i = 0; i < stalls.length; i += 2) {
    const s = stalls[i];
    const facingOut = s.z < 40 ? 1 : -1;
    spots.push({
      x: s.x + (i % 4 === 0 ? -0.8 : 0.8),
      z: s.z + facingOut * 2.8,
      yaw: facingOut > 0 ? Math.PI : 0,
      pose: i % 3 === 0 ? 'phone' : i % 3 === 1 ? 'wave' : 'idle',
    });
  }

  // Roxas Baywalk promenade bench/seawall overlook regulars
  spots.push(
    { x: -170.2, z: -38, yaw: -Math.PI * 0.5, pose: 'phone' },
    { x: -169.8, z: 24, yaw: -Math.PI * 0.5, pose: 'idle' },
    { x: -164.5, z: 46, yaw: Math.PI * 0.45, pose: 'wave' },
    { x: -169.5, z: 72, yaw: -Math.PI * 0.5, pose: 'phone' },
  );

  // Sunset Pier regulars overlooking Manila Bay & Maynila Eye
  const pier = layout.pier;
  if (pier) {
    const pierCZ = (pier.minZ + pier.maxZ) * 0.5;
    spots.push(
      { x: pier.maxX - 14, z: pierCZ + 6.5, yaw: -Math.PI * 0.65, pose: 'phone' },
      { x: pier.maxX - 24, z: pierCZ - 7.5, yaw: -Math.PI * 0.35, pose: 'wave' },
      { x: pier.maxX - 32, z: pierCZ + 8.5, yaw: -Math.PI * 0.5, pose: 'idle' },
    );
  }

  return spots;
}

export class PedestrianSystem {
  private readonly group = new THREE.Group();
  private readonly agents: PedestrianAgent[] = [];
  private readonly sharedGeos: THREE.BufferGeometry[] = [];
  private readonly sharedMats: THREE.Material[] = [];
  private readonly scene: THREE.Scene;
  private readonly nsAvenues: number[];
  private readonly ewStreets: number[];
  private contactShadowsVisible = true;

  constructor(scene: THREE.Scene, layout: CityLayout, count = 36) {
    this.scene = scene;
    this.nsAvenues = layout.nsAvenues?.length ? layout.nsAvenues : DEFAULT_NS_AVENUES;
    this.ewStreets = layout.ewStreets?.length ? layout.ewStreets : DEFAULT_EW_STREETS;

    // Shared geometries (all have valid vertex normals for WebGPU MRT)
    const torsoGeo = new THREE.BoxGeometry(0.42, 0.58, 0.24);
    const headGeo = new THREE.SphereGeometry(0.145, 10, 8);
    const hairGeo = new THREE.SphereGeometry(0.15, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.56);
    const limbGeo = new THREE.BoxGeometry(0.13, 0.78, 0.13);
    const armGeo = new THREE.BoxGeometry(0.1, 0.5, 0.1);
    const phoneGeo = new THREE.BoxGeometry(0.065, 0.13, 0.015);
    const canopyGeo = new THREE.ConeGeometry(0.68, 0.24, 8, 1, true);
    const poleGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.72, 6);
    this.sharedGeos.push(torsoGeo, headGeo, hairGeo, limbGeo, armGeo, phoneGeo, canopyGeo, poleGeo);

    const hairMat = new THREE.MeshStandardMaterial({ color: '#1b1613', roughness: 0.78 });
    const poleMat = new THREE.MeshStandardMaterial({ color: '#27272a', metalness: 0.7, roughness: 0.4 });
    const phoneMat = new THREE.MeshStandardMaterial({
      color: '#111827',
      emissive: '#38bdf8',
      emissiveIntensity: 0.75,
      roughness: 0.25,
    });
    this.sharedMats.push(hairMat, poleMat, phoneMat);

    const routes = layout.pedestrianRoutes;
    const regularSpots = buildRegularSpots(layout);
    const regularCount = regularSpots.length > 0 ? Math.round(count * 0.25) : 0;
    let regularsAssigned = 0;

    for (let i = 0; i < count; i++) {
      const route = routes[i % routes.length];
      const segIdx = i % route.points.length;
      const p0 = route.points[segIdx];
      const p1 = route.points[(segIdx + 1) % route.points.length];
      const t = (i * 0.37) % 1;

      // Designate ~25% of NPCs as local district regulars
      const isRegular = regularsAssigned < regularCount && i % 4 === 0;
      let x = p0.x + (p1.x - p0.x) * t + ((i % 3) - 1) * 0.9;
      let z = p0.z + (p1.z - p0.z) * t;
      let yaw = Math.atan2(p1.x - p0.x, p1.z - p0.z);
      let pose: RegularPose = 'idle';

      if (isRegular) {
        const spot = regularSpots[regularsAssigned % regularSpots.length];
        regularsAssigned++;
        x = spot.x;
        z = spot.z;
        yaw = spot.yaw;
        pose = spot.pose;
      }

      const skinMat = new THREE.MeshStandardMaterial({ color: SKIN_TONES[i % SKIN_TONES.length], roughness: 0.58 });
      const shirtMat = new THREE.MeshStandardMaterial({ color: SHIRT_COLORS[i % SHIRT_COLORS.length], roughness: 0.8 });
      const pantsMat = new THREE.MeshStandardMaterial({ color: PANTS_COLORS[i % PANTS_COLORS.length], roughness: 0.85 });
      const canopyMat = new THREE.MeshStandardMaterial({
        color: UMBRELLA_COLORS[i % UMBRELLA_COLORS.length],
        roughness: 0.52,
        side: THREE.DoubleSide,
      });
      this.sharedMats.push(skinMat, shirtMat, pantsMat, canopyMat);

      const root = new THREE.Group();
      const gy = getPedestrianGroundY(x, z);
      root.position.set(x, gy, z);
      root.rotation.y = yaw;

      const torso = new THREE.Mesh(torsoGeo, shirtMat);
      torso.position.y = 1.08;
      torso.castShadow = true;
      root.add(torso);

      const head = new THREE.Mesh(headGeo, skinMat);
      head.position.y = 1.54;
      head.castShadow = true;
      root.add(head);

      const hair = new THREE.Mesh(hairGeo, hairMat);
      hair.position.set(0, 1.56, -0.01);
      root.add(hair);

      const leftLeg = new THREE.Mesh(limbGeo, pantsMat);
      leftLeg.position.set(-0.11, 0.42, 0);
      leftLeg.castShadow = true;
      root.add(leftLeg);

      const rightLeg = new THREE.Mesh(limbGeo, pantsMat);
      rightLeg.position.set(0.11, 0.42, 0);
      rightLeg.castShadow = true;
      root.add(rightLeg);

      const leftArm = new THREE.Mesh(armGeo, skinMat);
      leftArm.position.set(-0.27, 1.06, 0);
      root.add(leftArm);

      const rightArm = new THREE.Mesh(armGeo, skinMat);
      rightArm.position.set(0.27, 1.06, 0);
      root.add(rightArm);

      // Tiny phone prop attached to right hand for photo/checking-phone pose
      const phoneProp = new THREE.Mesh(phoneGeo, phoneMat);
      phoneProp.position.set(0, -0.22, 0.08);
      phoneProp.visible = isRegular && pose === 'phone';
      rightArm.add(phoneProp);

      // Pop-open Monsoon umbrella (hidden/folded when dry!)
      const umbrella = new THREE.Group();
      umbrella.position.set(0.16, 1.48, 0.04);
      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.y = 0.24;
      umbrella.add(pole);
      const canopy = new THREE.Mesh(canopyGeo, canopyMat);
      canopy.position.y = 0.56;
      canopy.castShadow = true;
      umbrella.add(canopy);
      umbrella.visible = false;
      root.add(umbrella);

      // Soft foot contact AO decal
      const contactShadow = createContactShadowMesh(0.75, 0.75, 0.52);
      contactShadow.position.set(0, 0.02, 0);
      contactShadow.visible = this.contactShadowsVisible;
      root.add(contactShadow);

      this.group.add(root);

      this.agents.push({
        root,
        leftLeg,
        rightLeg,
        leftArm,
        rightArm,
        phoneProp,
        umbrella,
        contactShadow,
        route,
        targetIdx: (segIdx + 1) % route.points.length,
        x,
        z,
        homeX: x,
        homeZ: z,
        homeYaw: yaw,
        yaw,
        walkSpeed: 1.35 + (i % 5) * 0.18,
        phase: i * 1.1,
        panicTimer: 0,
        fleeDirX: 0,
        fleeDirZ: 1,
        umbrellaScale: 0,
        isRegular,
        pose,
        waitBlend: 0,
      });
    }

    scene.add(this.group);
  }

  getCount(): number {
    return this.agents.length;
  }

  setContactShadowsVisible(visible: boolean): void {
    this.contactShadowsVisible = visible;
    for (const a of this.agents) {
      a.contactShadow.visible = visible;
    }
  }

  private shouldWaitAtCrosswalk(
    x: number,
    z: number,
    moveX: number,
    moveZ: number,
    nsRed: boolean,
    ewRed: boolean,
  ): boolean {
    // Stay free on the raised Roxas Baywalk promenade sidewalk west of Roxas Blvd
    const onBaywalkPromenade = x >= -175 && x <= -140.5;
    if (onBaywalkPromenade) return false;

    // Crossing an N-S avenue (walking predominantly East-West): wait unless N-S traffic has red
    if (Math.abs(moveX) > 0.55 && !nsRed && z > -220 && z < 200) {
      for (const avX of this.nsAvenues) {
        const halfW = avX === -130 ? 10 : 8;
        const dx = avX - x;
        const absDx = Math.abs(dx);
        if (dx * moveX > 0 && absDx >= halfW + 0.4 && absDx <= halfW + 3.2) {
          return true;
        }
      }
    }

    // Crossing an E-W street (walking predominantly North-South): wait unless E-W traffic has red
    if (Math.abs(moveZ) > 0.55 && !ewRed && x > -140.5 && x < 181) {
      for (const stZ of this.ewStreets) {
        const halfW = 8;
        const dz = stZ - z;
        const absDz = Math.abs(dz);
        if (dz * moveZ > 0 && absDz >= halfW + 0.4 && absDz <= halfW + 3.2) {
          return true;
        }
      }
    }

    return false;
  }

  update(
    dt: number,
    playerPos: THREE.Vector3,
    playerSpeedKmh: number,
    rainIntensity: number,
    pursuitActive: boolean,
    elapsedSec = 0,
  ): void {
    const wantUmbrella = rainIntensity > 0.35;
    const light = getTrafficLightState(elapsedSec);

    for (const a of this.agents) {
      // Panic / flee reaction when player speeds nearby or pursuit is active
      const dxP = a.x - playerPos.x;
      const dzP = a.z - playerPos.z;
      const distP = Math.hypot(dxP, dzP);
      if ((playerSpeedKmh > 35 && distP < 11) || (pursuitActive && distP < 18)) {
        a.panicTimer = 3.2;
        const inv = 1 / Math.max(0.1, distP);
        a.fleeDirX = dxP * inv;
        a.fleeDirZ = dzP * inv;
      }

      let moveX = 0;
      let moveZ = 0;
      let speed = a.walkSpeed;
      let waiting = false;

      if (a.panicTimer > 0) {
        a.panicTimer -= dt;
        moveX = a.fleeDirX;
        moveZ = a.fleeDirZ;
        speed = a.walkSpeed * 2.4;
      } else if (a.isRegular) {
        // Local regulars return calmly to their spot if startled earlier, then idle/socialize
        const hx = a.homeX - a.x;
        const hz = a.homeZ - a.z;
        const distHome = Math.hypot(hx, hz);
        if (distHome > 1.2) {
          moveX = hx / distHome;
          moveZ = hz / distHome;
          speed = a.walkSpeed * 0.9;
        } else {
          waiting = true;
          const swayYaw = a.homeYaw + Math.sin(elapsedSec * 0.5 + a.phase) * 0.22;
          let diff = swayYaw - a.yaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          a.yaw += diff * Math.min(1, dt * 2.5);
        }
      } else {
        const target = a.route.points[a.targetIdx];
        const tx = target.x - a.x;
        const tz = target.z - a.z;
        const dist = Math.hypot(tx, tz);
        if (dist < 1.6) {
          a.targetIdx = (a.targetIdx + 1) % a.route.points.length;
        } else {
          const dirX = tx / dist;
          const dirZ = tz / dist;
          if (this.shouldWaitAtCrosswalk(a.x, a.z, dirX, dirZ, light.nsRed, light.ewRed)) {
            waiting = true;
          } else {
            moveX = dirX;
            moveZ = dirZ;
          }
        }
      }

      const targetWait = waiting ? 1 : 0;
      a.waitBlend = THREE.MathUtils.lerp(a.waitBlend, targetWait, Math.min(1, dt * 6));
      const moveFactor = a.panicTimer > 0 ? 1 : 1 - a.waitBlend;

      a.x += moveX * speed * moveFactor * dt;
      a.z += moveZ * speed * moveFactor * dt;

      if (moveX !== 0 || moveZ !== 0) {
        const desiredYaw = Math.atan2(moveX, moveZ);
        let diff = desiredYaw - a.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        a.yaw += diff * Math.min(1, dt * 8);
      }

      const gy = getPedestrianGroundY(a.x, a.z);
      const isIdleStanding = a.panicTimer <= 0 && waiting;
      const breathBob = isIdleStanding ? Math.sin(elapsedSec * 2.1 + a.phase) * 0.015 : 0;
      a.root.position.set(a.x, gy + breathBob, a.z);
      a.root.rotation.y = a.yaw;

      // Stride vs idle/social/pose animation
      a.phase += dt * (a.panicTimer > 0 ? 13 : isIdleStanding ? 2.4 : 6.2);
      const strideScale = a.panicTimer > 0 ? 1 : 1 - a.waitBlend;
      const swing = Math.sin(a.phase) * (a.panicTimer > 0 ? 0.6 : 0.34) * strideScale;
      a.leftLeg.rotation.x = swing;
      a.rightLeg.rotation.x = -swing;

      let targetLeftArmX = -swing * 0.7;
      let targetRightArmX = swing * 0.7;
      let targetRightArmZ = 0;

      if (isIdleStanding && a.isRegular && a.umbrellaScale <= 0.25) {
        if (a.pose === 'wave') {
          targetRightArmX = -2.35;
          targetRightArmZ = 0.25 + Math.sin(elapsedSec * 5.2 + a.phase) * 0.28;
          targetLeftArmX = Math.sin(elapsedSec * 1.4 + a.phase) * 0.06;
        } else if (a.pose === 'phone') {
          targetRightArmX = -1.25 + Math.sin(elapsedSec * 1.8 + a.phase) * 0.05;
          targetRightArmZ = -0.18;
          targetLeftArmX = -0.12;
        } else {
          targetLeftArmX = Math.sin(elapsedSec * 1.3 + a.phase) * 0.08;
          targetRightArmX = -Math.sin(elapsedSec * 1.3 + a.phase) * 0.08;
        }
      }

      // Hold right arm steady upward when carrying an umbrella in Monsoon rain
      if (a.umbrellaScale > 0.25) {
        targetRightArmX = -0.95;
        targetRightArmZ = 0;
      }

      a.leftArm.rotation.x = THREE.MathUtils.lerp(a.leftArm.rotation.x, targetLeftArmX, Math.min(1, dt * 8));
      a.rightArm.rotation.x = THREE.MathUtils.lerp(a.rightArm.rotation.x, targetRightArmX, Math.min(1, dt * 8));
      a.rightArm.rotation.z = THREE.MathUtils.lerp(a.rightArm.rotation.z, targetRightArmZ, Math.min(1, dt * 8));

      // Hide phone prop while holding an umbrella or fleeing
      a.phoneProp.visible = a.isRegular && a.pose === 'phone' && a.umbrellaScale <= 0.25 && a.panicTimer <= 0;

      // Smoothly pop umbrella open/closed
      const targetScale = wantUmbrella ? 1 : 0;
      a.umbrellaScale = THREE.MathUtils.lerp(a.umbrellaScale, targetScale, Math.min(1, dt * 5));
      if (a.umbrellaScale > 0.04) {
        a.umbrella.visible = true;
        a.umbrella.scale.setScalar(a.umbrellaScale);
      } else {
        a.umbrella.visible = false;
      }
    }
  }

  dispose(): void {
    this.scene.remove(this.group);
    for (const a of this.agents) {
      a.contactShadow.geometry.dispose();
      (a.contactShadow.material as THREE.Material).dispose();
    }
    for (const g of this.sharedGeos) g.dispose();
    for (const m of this.sharedMats) m.dispose();
  }
}
