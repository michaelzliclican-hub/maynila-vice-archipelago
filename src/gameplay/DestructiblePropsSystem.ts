import * as THREE from 'three';
import type { CityLayout, DestructiblePropKind, DestructiblePropSpec } from '@/world/CityLayout';

interface PropInstance {
  spec: DestructiblePropSpec;
  mesh: THREE.Group;
  broken: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  geyserTimer: number;
  geyserMesh?: THREE.Mesh;
}

export class DestructiblePropsSystem {
  private readonly group = new THREE.Group();
  private readonly props: PropInstance[] = [];
  private readonly sharedGeos: THREE.BufferGeometry[] = [];
  private readonly sharedMats: THREE.Material[] = [];
  private readonly scene: THREE.Scene;
  private brokenCount = 0;

  constructor(scene: THREE.Scene, layout: CityLayout) {
    this.scene = scene;

    const hydrantBodyGeo = new THREE.CylinderGeometry(0.18, 0.22, 0.78, 10);
    const hydrantCapGeo = new THREE.SphereGeometry(0.19, 10, 8);
    const coneGeo = new THREE.ConeGeometry(0.24, 0.68, 10);
    const coneBaseGeo = new THREE.BoxGeometry(0.46, 0.07, 0.46);
    const crateGeo = new THREE.BoxGeometry(0.82, 0.78, 0.82);
    const bollardGeo = new THREE.CylinderGeometry(0.11, 0.13, 0.86, 8);
    const binGeo = new THREE.CylinderGeometry(0.26, 0.22, 0.86, 10);
    const geyserGeo = new THREE.CylinderGeometry(0.68, 0.16, 4.6, 10, 1, true);
    this.sharedGeos.push(
      hydrantBodyGeo,
      hydrantCapGeo,
      coneGeo,
      coneBaseGeo,
      crateGeo,
      bollardGeo,
      binGeo,
      geyserGeo,
    );

    const hydrantMat = new THREE.MeshStandardMaterial({ color: '#b91c1c', roughness: 0.4, metalness: 0.42 });
    const coneMat = new THREE.MeshStandardMaterial({ color: '#ea580c', roughness: 0.55 });
    const crateMat = new THREE.MeshStandardMaterial({ color: '#8f6236', roughness: 0.88 });
    const bollardMat = new THREE.MeshStandardMaterial({ color: '#d4a33a', roughness: 0.45, metalness: 0.35 });
    const binMat = new THREE.MeshStandardMaterial({ color: '#334e52', roughness: 0.58, metalness: 0.4 });
    const geyserMat = new THREE.MeshBasicMaterial({
      color: '#bfe9ff',
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.sharedMats.push(hydrantMat, coneMat, crateMat, bollardMat, binMat, geyserMat);

    for (const spec of layout.destructibleProps) {
      const g = new THREE.Group();
      const baseY = this.getGroundY(spec.x, spec.z);
      g.position.set(spec.x, baseY, spec.z);
      g.rotation.y = spec.yaw;

      let geyserMesh: THREE.Mesh | undefined;
      if (spec.kind === 'hydrant') {
        const body = new THREE.Mesh(hydrantBodyGeo, hydrantMat);
        body.position.y = 0.39;
        body.castShadow = true;
        g.add(body);
        const cap = new THREE.Mesh(hydrantCapGeo, hydrantMat);
        cap.position.y = 0.78;
        g.add(cap);

        geyserMesh = new THREE.Mesh(geyserGeo, geyserMat);
        geyserMesh.position.set(spec.x, baseY + 2.3, spec.z);
        geyserMesh.visible = false;
        this.group.add(geyserMesh);
      } else if (spec.kind === 'cone') {
        const base = new THREE.Mesh(coneBaseGeo, bollardMat);
        base.position.y = 0.035;
        g.add(base);
        const cone = new THREE.Mesh(coneGeo, coneMat);
        cone.position.y = 0.37;
        cone.castShadow = true;
        g.add(cone);
      } else if (spec.kind === 'crate') {
        const crate = new THREE.Mesh(crateGeo, crateMat);
        crate.position.y = 0.39;
        crate.castShadow = true;
        g.add(crate);
      } else if (spec.kind === 'bollard') {
        const b = new THREE.Mesh(bollardGeo, bollardMat);
        b.position.y = 0.43;
        b.castShadow = true;
        g.add(b);
      } else {
        const bin = new THREE.Mesh(binGeo, binMat);
        bin.position.y = 0.43;
        bin.castShadow = true;
        g.add(bin);
      }

      this.group.add(g);
      this.props.push({
        spec,
        mesh: g,
        broken: false,
        pos: new THREE.Vector3(spec.x, baseY, spec.z),
        vel: new THREE.Vector3(),
        rotVel: new THREE.Vector3(),
        geyserTimer: 0,
        geyserMesh,
      });
    }

    scene.add(this.group);
  }

  private getGroundY(x: number, z: number): number {
    if (x >= -175 && x <= -140 && z >= -245 && z <= 235) return 0.345;
    if (x >= -22 && x <= 62 && z >= -2 && z <= 82) return 0.14;
    return 0.08;
  }

  getBrokenCount(): number {
    return this.brokenCount;
  }

  resetAll(): void {
    this.brokenCount = 0;
    for (const p of this.props) {
      const gy = this.getGroundY(p.spec.x, p.spec.z);
      p.broken = false;
      p.pos.set(p.spec.x, gy, p.spec.z);
      p.vel.set(0, 0, 0);
      p.rotVel.set(0, 0, 0);
      p.geyserTimer = 0;
      p.mesh.position.copy(p.pos);
      p.mesh.rotation.set(0, p.spec.yaw, 0);
      if (p.geyserMesh) p.geyserMesh.visible = false;
    }
  }

  update(
    dt: number,
    playerPos: THREE.Vector3,
    playerSpeedKmh: number,
    inVehicle: boolean,
    onPropBroken?: (kind: DestructiblePropKind, pos: THREE.Vector3) => void,
  ): void {
    const hitRadius = inVehicle ? 2.15 : 0.85;
    const minSpeed = inVehicle ? 12 : 100; // pedestrians/walking don't launch heavy street props

    for (const p of this.props) {
      if (!p.broken && playerSpeedKmh > minSpeed) {
        const dx = p.pos.x - playerPos.x;
        const dz = p.pos.z - playerPos.z;
        const dist = Math.hypot(dx, dz);
        if (dist < hitRadius && Math.abs(playerPos.y - p.pos.y) < 2.2) {
          p.broken = true;
          this.brokenCount++;
          const inv = 1 / Math.max(0.1, dist);
          const speedMs = Math.max(6, playerSpeedKmh / 3.6);
          p.vel.set(dx * inv * speedMs * 0.9, 4.2 + speedMs * 0.22, dz * inv * speedMs * 0.9);
          p.rotVel.set((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 9);
          if (p.geyserMesh) {
            p.geyserTimer = 8.5;
            p.geyserMesh.visible = true;
          }
          onPropBroken?.(p.spec.kind, p.pos.clone());
        }
      }

      if (p.broken) {
        const gy = this.getGroundY(p.pos.x, p.pos.z);
        p.vel.y -= 18 * dt;
        p.pos.addScaledVector(p.vel, dt);
        if (p.pos.y < gy) {
          p.pos.y = gy;
          p.vel.y *= -0.35;
          p.vel.x *= 0.72;
          p.vel.z *= 0.72;
          p.rotVel.multiplyScalar(0.68);
        }
        p.mesh.position.copy(p.pos);
        p.mesh.rotation.x += p.rotVel.x * dt;
        p.mesh.rotation.y += p.rotVel.y * dt;
        p.mesh.rotation.z += p.rotVel.z * dt;
      }

      if (p.geyserMesh && p.geyserTimer > 0) {
        p.geyserTimer -= dt;
        const pulse = 0.85 + Math.sin(p.geyserTimer * 18) * 0.16;
        p.geyserMesh.scale.set(pulse, Math.min(1, p.geyserTimer * 0.5) * pulse, pulse);
        if (p.geyserTimer <= 0) p.geyserMesh.visible = false;
      }
    }
  }

  dispose(): void {
    this.scene.remove(this.group);
    for (const g of this.sharedGeos) g.dispose();
    for (const m of this.sharedMats) m.dispose();
  }
}
