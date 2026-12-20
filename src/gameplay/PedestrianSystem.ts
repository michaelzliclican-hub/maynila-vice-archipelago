import * as THREE from 'three';
import type { CityLayout, PedestrianRoute } from '@/world/CityLayout';
import { createContactShadowMesh } from './VehicleFactory';

interface PedestrianAgent {
  root: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  leftArm: THREE.Mesh;
  rightArm: THREE.Mesh;
  umbrella: THREE.Group;
  contactShadow: THREE.Mesh;
  route: PedestrianRoute;
  targetIdx: number;
  x: number;
  z: number;
  yaw: number;
  walkSpeed: number;
  phase: number;
  panicTimer: number;
  fleeDirX: number;
  fleeDirZ: number;
  umbrellaScale: number;
}

const SKIN_TONES = ['#b9805a', '#c9926b', '#a86f49', '#d2a17b'];
const SHIRT_COLORS = ['#3b4958', '#d4d0c6', '#6e4b3a', '#315452', '#7d3a3a', '#4d5244', '#2d3748', '#a0885c'];
const PANTS_COLORS = ['#2b313a', '#484d3f', '#3d3732', '#1f2937'];
const UMBRELLA_COLORS = ['#1d4f6e', '#7f1d1d', '#334155', '#14532d', '#78350f', '#4c1d95'];

function getPedestrianGroundY(x: number, z: number): number {
  if (x >= -175 && x <= -140 && z >= -245 && z <= 235) return 0.345;
  if (x >= -22 && x <= 62 && z >= -2 && z <= 82) return 0.14;
  return 0.08;
}

export class PedestrianSystem {
  private readonly group = new THREE.Group();
  private readonly agents: PedestrianAgent[] = [];
  private readonly sharedGeos: THREE.BufferGeometry[] = [];
  private readonly sharedMats: THREE.Material[] = [];
  private readonly scene: THREE.Scene;
  private contactShadowsVisible = true;

  constructor(scene: THREE.Scene, layout: CityLayout, count = 36) {
    this.scene = scene;

    // Shared geometries (all have valid vertex normals for WebGPU MRT)
    const torsoGeo = new THREE.BoxGeometry(0.42, 0.58, 0.24);
    const headGeo = new THREE.SphereGeometry(0.145, 10, 8);
    const hairGeo = new THREE.SphereGeometry(0.15, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.56);
    const limbGeo = new THREE.BoxGeometry(0.13, 0.78, 0.13);
    const armGeo = new THREE.BoxGeometry(0.1, 0.5, 0.1);
    const canopyGeo = new THREE.ConeGeometry(0.68, 0.24, 8, 1, true);
    const poleGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.72, 6);
    this.sharedGeos.push(torsoGeo, headGeo, hairGeo, limbGeo, armGeo, canopyGeo, poleGeo);

    const hairMat = new THREE.MeshStandardMaterial({ color: '#1b1613', roughness: 0.78 });
    const poleMat = new THREE.MeshStandardMaterial({ color: '#27272a', metalness: 0.7, roughness: 0.4 });
    this.sharedMats.push(hairMat, poleMat);

    const routes = layout.pedestrianRoutes;
    for (let i = 0; i < count; i++) {
      const route = routes[i % routes.length];
      const segIdx = i % route.points.length;
      const p0 = route.points[segIdx];
      const p1 = route.points[(segIdx + 1) % route.points.length];
      const t = ((i * 0.37) % 1);
      const x = p0.x + (p1.x - p0.x) * t + ((i % 3) - 1) * 0.9;
      const z = p0.z + (p1.z - p0.z) * t;
      const yaw = Math.atan2(p1.x - p0.x, p1.z - p0.z);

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
        umbrella,
        contactShadow,
        route,
        targetIdx: (segIdx + 1) % route.points.length,
        x,
        z,
        yaw,
        walkSpeed: 1.35 + (i % 5) * 0.18,
        phase: i * 1.1,
        panicTimer: 0,
        fleeDirX: 0,
        fleeDirZ: 1,
        umbrellaScale: 0,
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

  update(
    dt: number,
    playerPos: THREE.Vector3,
    playerSpeedKmh: number,
    rainIntensity: number,
    pursuitActive: boolean,
  ): void {
    const wantUmbrella = rainIntensity > 0.35;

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

      if (a.panicTimer > 0) {
        a.panicTimer -= dt;
        moveX = a.fleeDirX;
        moveZ = a.fleeDirZ;
        speed = a.walkSpeed * 2.4;
      } else {
        const target = a.route.points[a.targetIdx];
        const tx = target.x - a.x;
        const tz = target.z - a.z;
        const dist = Math.hypot(tx, tz);
        if (dist < 1.6) {
          a.targetIdx = (a.targetIdx + 1) % a.route.points.length;
        } else {
          moveX = tx / dist;
          moveZ = tz / dist;
        }
      }

      a.x += moveX * speed * dt;
      a.z += moveZ * speed * dt;

      if (moveX !== 0 || moveZ !== 0) {
        const desiredYaw = Math.atan2(moveX, moveZ);
        let diff = desiredYaw - a.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        a.yaw += diff * Math.min(1, dt * 8);
      }

      const gy = getPedestrianGroundY(a.x, a.z);
      a.root.position.set(a.x, gy, a.z);
      a.root.rotation.y = a.yaw;

      // Stride animation
      a.phase += dt * (a.panicTimer > 0 ? 13 : 6.2);
      const swing = Math.sin(a.phase) * (a.panicTimer > 0 ? 0.6 : 0.34);
      a.leftLeg.rotation.x = swing;
      a.rightLeg.rotation.x = -swing;
      a.leftArm.rotation.x = -swing * 0.7;
      // Hold right arm steady upward when carrying an umbrella in Monsoon rain
      a.rightArm.rotation.x = a.umbrellaScale > 0.25 ? -0.95 : swing * 0.7;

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
    for (const g of this.sharedGeos) g.dispose();
    for (const m of this.sharedMats) m.dispose();
  }
}
