import * as THREE from 'three';
import type { MinimapBlip, WantedState } from '@/engine/types';
import type { ProceduralTexturePack } from '@/rendering/proceduralTextures';
import { createContactShadowMesh, createVehicleRig, type VehicleRig } from './VehicleFactory';

export const STAR_THRESHOLDS = [0, 20, 55, 100, 155, 220] as const;
export const EVADE_SECONDS = 14.0;

/** Pure testable mapping from Wanted heat -> 0..5 stars */
export function computeWantedStars(heat: number): 0 | 1 | 2 | 3 | 4 | 5 {
  const h = Math.max(0, heat);
  if (h >= STAR_THRESHOLDS[5]) return 5;
  if (h >= STAR_THRESHOLDS[4]) return 4;
  if (h >= STAR_THRESHOLDS[3]) return 3;
  if (h >= STAR_THRESHOLDS[2]) return 2;
  if (h >= STAR_THRESHOLDS[1]) return 1;
  return 0;
}

export function heatForStars(stars: 0 | 1 | 2 | 3 | 4 | 5): number {
  return STAR_THRESHOLDS[stars];
}

interface PursuitUnit {
  id: string;
  isSwat: boolean;
  rig: VehicleRig;
  contactShadow: THREE.Mesh;
  pos: THREE.Vector3;
  yaw: number;
  speed: number;
}

const _tmpHeliTarget = new THREE.Vector3();

interface PoliceHelicopter {
  root: THREE.Group;
  mainRotor: THREE.Group;
  tailRotor: THREE.Mesh;
  searchLight: THREE.SpotLight;
  searchTarget: THREE.Object3D;
  beaconMat: THREE.MeshStandardMaterial;
  geos: THREE.BufferGeometry[];
  mats: THREE.Material[];
  angle: number;
  pos: THREE.Vector3;
}

export class WantedSystem {
  private readonly scene: THREE.Scene;
  private readonly textures: ProceduralTexturePack;
  private readonly group = new THREE.Group();
  private readonly units: PursuitUnit[] = [];
  private readonly roadblockGroup = new THREE.Group();
  private readonly roadblockGeos: THREE.BufferGeometry[] = [];
  private readonly roadblockMats: THREE.Material[] = [];
  private readonly roadblockRigs: VehicleRig[] = [];
  private readonly strobeLight: THREE.PointLight;
  private heli: PoliceHelicopter | null = null;
  private heat = 0;
  private stars: 0 | 1 | 2 | 3 | 4 | 5 = 0;
  private status: 'clear' | 'pursuit' | 'evading' = 'clear';
  private evadeTimer = 0;
  private phase = 0;
  private contactShadowsVisible = true;
  private roadblockActive = false;

  constructor(scene: THREE.Scene, textures: ProceduralTexturePack) {
    this.scene = scene;
    this.textures = textures;
    this.roadblockGroup.visible = false;
    this.group.add(this.roadblockGroup);

    // Single shared alternating red/blue siren bounce light following nearest active cruiser
    this.strobeLight = new THREE.PointLight('#ff1a2c', 0, 22, 1.6);
    this.group.add(this.strobeLight);

    this.buildRoadblockMeshes();
    scene.add(this.group);
  }

  private buildRoadblockMeshes(): void {
    const barrierGeo = new THREE.BoxGeometry(3.2, 1.05, 0.72);
    const stripeGeo = new THREE.BoxGeometry(3.22, 0.24, 0.76);
    const barrierMat = new THREE.MeshStandardMaterial({ color: '#d97706', roughness: 0.55 });
    const stripeMat = new THREE.MeshStandardMaterial({ color: '#18181b', roughness: 0.7 });
    const coneMat = new THREE.MeshStandardMaterial({ color: '#ea580c', roughness: 0.5 });
    const coneGeo = new THREE.ConeGeometry(0.28, 0.78, 8);
    this.roadblockGeos.push(barrierGeo, stripeGeo, coneGeo);
    this.roadblockMats.push(barrierMat, stripeMat, coneMat);

    for (const sx of [-4.2, 0, 4.2]) {
      const b = new THREE.Mesh(barrierGeo, barrierMat);
      b.position.set(sx, 0.55, 0);
      b.castShadow = true;
      this.roadblockGroup.add(b);
      const top = new THREE.Mesh(stripeGeo, stripeMat);
      top.position.set(sx, 0.88, 0);
      this.roadblockGroup.add(top);
    }
    for (const sx of [-6.4, 6.4]) {
      const c = new THREE.Mesh(coneGeo, coneMat);
      c.position.set(sx, 0.39, 1.4);
      this.roadblockGroup.add(c);
    }
    // Two angled PNP cruiser silhouettes flanking the barricade
    for (const sx of [-6.2, 6.2]) {
      const cruiser = createVehicleRig('police', this.textures, 0);
      cruiser.root.position.set(sx, 0.56, -2.5);
      cruiser.root.rotation.y = sx < 0 ? 1.15 : -1.15;
      cruiser.setSirenState?.(true, sx);
      this.roadblockGroup.add(cruiser.root);
      this.roadblockRigs.push(cruiser);
    }
  }

  private createHelicopter(): PoliceHelicopter {
    const root = new THREE.Group();
    const geos: THREE.BufferGeometry[] = [];
    const mats: THREE.Material[] = [];

    const bodyMat = new THREE.MeshStandardMaterial({ color: '#14223b', metalness: 0.65, roughness: 0.28 });
    const stripeMat = new THREE.MeshStandardMaterial({ color: '#eceff4', roughness: 0.35 });
    const glassMat = new THREE.MeshStandardMaterial({ color: '#0c1826', metalness: 0.88, roughness: 0.1 });
    const rotorMat = new THREE.MeshStandardMaterial({ color: '#18181b', metalness: 0.6, roughness: 0.4 });
    const beaconMat = new THREE.MeshStandardMaterial({
      color: '#ff1a2c',
      emissive: new THREE.Color('#ff1a2c'),
      emissiveIntensity: 3.5,
    });
    mats.push(bodyMat, stripeMat, glassMat, rotorMat, beaconMat);

    // Fuselage cabin
    const hullGeo = new THREE.BoxGeometry(2.1, 1.65, 5.2);
    const noseGeo = new THREE.SphereGeometry(1.05, 12, 10);
    const stripeGeo = new THREE.BoxGeometry(2.16, 0.34, 4.4);
    const tailGeo = new THREE.BoxGeometry(0.55, 0.58, 5.6);
    const finGeo = new THREE.BoxGeometry(0.22, 1.85, 1.15);
    const skidGeo = new THREE.CylinderGeometry(0.08, 0.08, 4.4, 6);
    const mastGeo = new THREE.CylinderGeometry(0.14, 0.18, 0.6, 8);
    const bladeGeo = new THREE.BoxGeometry(10.5, 0.08, 0.38);
    const tailRotorGeo = new THREE.BoxGeometry(0.08, 2.2, 0.22);
    const beaconGeo = new THREE.SphereGeometry(0.24, 8, 8);
    geos.push(hullGeo, noseGeo, stripeGeo, tailGeo, finGeo, skidGeo, mastGeo, bladeGeo, tailRotorGeo, beaconGeo);

    const hull = new THREE.Mesh(hullGeo, bodyMat);
    hull.castShadow = true;
    root.add(hull);
    const nose = new THREE.Mesh(noseGeo, glassMat);
    nose.scale.set(0.95, 0.78, 1.25);
    nose.position.set(0, -0.05, 2.5);
    root.add(nose);
    const stripe = new THREE.Mesh(stripeGeo, stripeMat);
    stripe.position.set(0, -0.15, 0.1);
    root.add(stripe);

    // Tail boom & vertical fin
    const tail = new THREE.Mesh(tailGeo, bodyMat);
    tail.position.set(0, 0.22, -5.0);
    root.add(tail);
    const fin = new THREE.Mesh(finGeo, bodyMat);
    fin.position.set(0, 0.82, -7.4);
    root.add(fin);

    // Landing skids
    for (const sx of [-1.05, 1.05]) {
      const skid = new THREE.Mesh(skidGeo, rotorMat);
      skid.rotation.x = Math.PI * 0.5;
      skid.position.set(sx, -1.25, 0.2);
      root.add(skid);
    }

    // Spinning main rotor
    const mainRotor = new THREE.Group();
    mainRotor.position.set(0, 1.15, 0.2);
    const mast = new THREE.Mesh(mastGeo, rotorMat);
    mainRotor.add(mast);
    for (let i = 0; i < 2; i++) {
      const blade = new THREE.Mesh(bladeGeo, rotorMat);
      blade.position.y = 0.26;
      blade.rotation.y = (i * Math.PI) / 2;
      mainRotor.add(blade);
    }
    root.add(mainRotor);

    // Spinning tail rotor
    const tailRotor = new THREE.Mesh(tailRotorGeo, rotorMat);
    tailRotor.position.set(0.28, 0.9, -7.4);
    root.add(tailRotor);

    const beacon = new THREE.Mesh(beaconGeo, beaconMat);
    beacon.position.set(0, 1.78, -7.4);
    root.add(beacon);

    // Real downward searchlight SpotLight locking onto player!
    const searchTarget = new THREE.Object3D();
    this.group.add(searchTarget);
    const searchLight = new THREE.SpotLight('#e6f3ff', 240, 110, 0.28, 0.52, 1.25);
    searchLight.position.set(0, -1.1, 2.1);
    searchLight.target = searchTarget;
    root.add(searchLight);

    root.position.set(-125, 34, -40);
    this.group.add(root);

    return {
      root,
      mainRotor,
      tailRotor,
      searchLight,
      searchTarget,
      beaconMat,
      geos,
      mats,
      angle: 0,
      pos: new THREE.Vector3(-125, 34, -40),
    };
  }

  private disposeUnit(unit: PursuitUnit): void {
    this.group.remove(unit.rig.root);
    unit.contactShadow.geometry.dispose();
    (unit.contactShadow.material as THREE.Material).dispose();
    unit.rig.dispose();
  }

  private disposeHelicopter(): void {
    if (!this.heli) return;
    this.group.remove(this.heli.root);
    this.group.remove(this.heli.searchTarget);
    this.heli.searchLight.shadow.map?.dispose();
    this.heli.searchLight.dispose();
    for (const g of this.heli.geos) g.dispose();
    for (const m of this.heli.mats) m.dispose();
    this.heli = null;
  }

  private spawnUnit(id: string, playerPos: THREE.Vector3, index: number, isSwat: boolean): PursuitUnit {
    const rig = createVehicleRig('police', this.textures, isSwat ? 3 : 0);
    if (isSwat) {
      rig.root.scale.set(1.16, 1.18, 1.12);
    }
    const contactShadow = createContactShadowMesh(2.7, 5.2, 0.72);
    contactShadow.position.set(0, -0.45, 0);
    contactShadow.visible = this.contactShadowsVisible;
    rig.root.add(contactShadow);

    const angle = index * 1.9 + 0.7;
    const dist = 34 + index * 14;
    const spawnX = THREE.MathUtils.clamp(playerPos.x + Math.sin(angle) * dist, -140, 175);
    const spawnZ = THREE.MathUtils.clamp(playerPos.z + Math.cos(angle) * dist, -340, 195);
    const pos = new THREE.Vector3(spawnX, 0.56, spawnZ);
    rig.root.position.copy(pos);
    this.group.add(rig.root);

    return {
      id,
      isSwat,
      rig,
      contactShadow,
      pos,
      yaw: Math.atan2(playerPos.x - pos.x, playerPos.z - pos.z),
      speed: 14,
    };
  }

  private syncUnitPool(playerPos: THREE.Vector3): void {
    const desired = this.stars === 0 ? 0 : Math.min(4, this.stars);
    while (this.units.length > desired) {
      const removed = this.units.pop();
      if (removed) {
        this.disposeUnit(removed);
      }
    }
    while (this.units.length < desired) {
      const idx = this.units.length;
      const isSwat = this.stars >= 4 && idx >= 2;
      this.units.push(this.spawnUnit(`pnp-${idx + 1}`, playerPos, idx, isSwat));
    }

    // Dynamic roadblock at 3+ stars
    if (this.stars >= 3 && !this.roadblockActive) {
      this.roadblockActive = true;
      this.roadblockGroup.position.set(playerPos.x, 0.08, playerPos.z - 68);
      this.roadblockGroup.visible = true;
    } else if (this.stars < 3 && this.roadblockActive) {
      this.roadblockActive = false;
      this.roadblockGroup.visible = false;
    }

    // Police Helicopter with SpotLight searchlight at 5 stars
    if (this.stars >= 5 && !this.heli) {
      this.heli = this.createHelicopter();
    } else if (this.stars < 5 && this.heli) {
      this.disposeHelicopter();
    }
  }

  setStars(stars: 0 | 1 | 2 | 3 | 4 | 5, playerPos: THREE.Vector3): void {
    this.stars = stars;
    this.heat = heatForStars(stars);
    this.status = stars === 0 ? 'clear' : 'pursuit';
    this.evadeTimer = 0;
    this.syncUnitPool(playerPos);
  }

  addHeat(amount: number, playerPos: THREE.Vector3): 0 | 1 | 2 | 3 | 4 | 5 {
    this.heat = Math.min(300, Math.max(0, this.heat + amount));
    const next = computeWantedStars(this.heat);
    if (next > this.stars) {
      this.stars = next;
    }
    if (this.stars > 0) {
      this.status = 'pursuit';
      this.evadeTimer = 0;
    }
    this.syncUnitPool(playerPos);
    return this.stars;
  }

  clear(): void {
    this.heat = 0;
    this.stars = 0;
    this.status = 'clear';
    this.evadeTimer = 0;
    this.strobeLight.intensity = 0;
    while (this.units.length > 0) {
      const u = this.units.pop();
      if (u) {
        this.disposeUnit(u);
      }
    }
    this.roadblockActive = false;
    this.roadblockGroup.visible = false;
    this.disposeHelicopter();
  }

  setContactShadowsVisible(visible: boolean): void {
    this.contactShadowsVisible = visible;
    for (const u of this.units) {
      u.contactShadow.visible = visible;
    }
  }

  getState(): WantedState {
    return {
      stars: this.stars,
      heat: Math.round(this.heat),
      status: this.status,
      evadeProgress: Math.min(1, this.evadeTimer / EVADE_SECONDS),
      activeUnits: this.units.length,
      hasRoadblock: this.roadblockActive,
      hasHelicopter: this.heli !== null,
    };
  }

  getNearestUnitDistance(playerPos: THREE.Vector3): number {
    let min = Infinity;
    for (const u of this.units) {
      const d = Math.hypot(u.pos.x - playerPos.x, u.pos.z - playerPos.z);
      if (d < min) min = d;
    }
    return min;
  }

  getPoliceBlips(): MinimapBlip[] {
    const out: MinimapBlip[] = this.units.map((u) => ({
      id: u.id,
      x: u.pos.x,
      z: u.pos.z,
      yaw: u.yaw,
      kind: 'police',
      color: Math.sin(this.phase * 14 + u.pos.x) > 0 ? '#ef4444' : '#3b82f6',
      label: u.isSwat ? 'SWAT Unit' : 'PNP Cruiser',
    }));
    if (this.heli) {
      out.push({
        id: 'pnp-heli',
        x: this.heli.pos.x,
        z: this.heli.pos.z,
        yaw: this.heli.root.rotation.y,
        kind: 'heli',
        color: '#f8fafc',
        label: 'PNP Chopper',
      });
    }
    return out;
  }

  update(dt: number, playerPos: THREE.Vector3, nightFactor: number): void {
    if (this.stars === 0) {
      this.strobeLight.intensity = 0;
      return;
    }
    this.phase += dt;

    let closestDist = Infinity;
    let closestPos: THREE.Vector3 | null = null;
    const targetSpeedBase = 14 + this.stars * 2.1;

    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      const dx = playerPos.x - u.pos.x;
      const dz = playerPos.z - u.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < closestDist) {
        closestDist = dist;
        closestPos = u.pos;
      }

      const desiredYaw = Math.atan2(dx, dz);
      let diff = desiredYaw - u.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      u.yaw += diff * Math.min(1, dt * 3.4);

      const desiredSpeed = dist > 11 ? targetSpeedBase : dist > 6 ? 7.5 : 0;
      u.speed = THREE.MathUtils.lerp(u.speed, desiredSpeed, Math.min(1, dt * 2.5));

      let nextX = u.pos.x + Math.sin(u.yaw) * u.speed * dt;
      let nextZ = u.pos.z + Math.cos(u.yaw) * u.speed * dt;

      // Pairwise separation steering so pursuing cruisers never clip/stack into each other
      for (let j = 0; j < this.units.length; j++) {
        if (i === j) continue;
        const other = this.units[j];
        const sx = nextX - other.pos.x;
        const sz = nextZ - other.pos.z;
        const sDist = Math.hypot(sx, sz);
        if (sDist < 5.6 && sDist > 0.001) {
          const push = (5.6 - sDist) * 0.5;
          nextX += (sx / sDist) * push;
          nextZ += (sz / sDist) * push;
        }
      }
      // Keep minimum standoff radius from the player vehicle so cruisers surround rather than overlap
      const px = nextX - playerPos.x;
      const pz = nextZ - playerPos.z;
      const pDist = Math.hypot(px, pz);
      if (pDist < 5.4 && pDist > 0.001) {
        nextX = playerPos.x + (px / pDist) * 5.4;
        nextZ = playerPos.z + (pz / pDist) * 5.4;
      }

      u.pos.x = THREE.MathUtils.clamp(nextX, -142, 178);
      u.pos.z = THREE.MathUtils.clamp(nextZ, -342, 198);
      u.rig.root.position.copy(u.pos);
      u.rig.root.rotation.y = u.yaw;
      u.rig.setSirenState?.(true, this.phase + i * 0.7);
      u.rig.headLightsMat.emissiveIntensity = 1.0 + nightFactor * 2.6;
    }

    // Shared red/blue bounce light on wet asphalt following nearest cruiser
    if (closestPos) {
      const isRed = Math.sin(this.phase * 14) > 0;
      this.strobeLight.color.set(isRed ? '#ff1e32' : '#258cff');
      this.strobeLight.position.set(closestPos.x, closestPos.y + 2.4, closestPos.z);
      this.strobeLight.intensity = 28 + nightFactor * 36;
    }

    // Update 5-star helicopter orbiting overhead + sweeping SpotLight searchlight
    if (this.heli) {
      this.heli.angle += dt * 0.42;
      const orbitR = 26;
      const hx = playerPos.x + Math.cos(this.heli.angle) * orbitR;
      const hz = playerPos.z + Math.sin(this.heli.angle) * orbitR;
      _tmpHeliTarget.set(hx, 32, hz);
      this.heli.pos.lerp(_tmpHeliTarget, Math.min(1, dt * 2.2));
      this.heli.root.position.copy(this.heli.pos);
      this.heli.root.lookAt(playerPos.x, playerPos.y + 1, playerPos.z);
      this.heli.mainRotor.rotation.y += dt * 28;
      this.heli.tailRotor.rotation.x += dt * 36;
      this.heli.beaconMat.emissiveIntensity = Math.sin(this.phase * 10) > 0 ? 5.0 : 0.4;
      this.heli.searchTarget.position.set(
        playerPos.x + Math.sin(this.phase * 1.1) * 2.2,
        playerPos.y,
        playerPos.z + Math.cos(this.phase * 1.3) * 2.2,
      );
      this.heli.searchLight.intensity = 180 + nightFactor * 220;
    }

    // Evade cooldown mechanic
    const evadeDist = this.stars >= 5 ? 95 : 68;
    if (closestDist > evadeDist) {
      this.status = 'evading';
      this.evadeTimer += dt;
      if (this.evadeTimer >= EVADE_SECONDS) {
        this.clear();
      }
    } else {
      this.status = 'pursuit';
      this.evadeTimer = Math.max(0, this.evadeTimer - dt * 1.8);
    }
  }

  dispose(): void {
    this.clear();
    for (const rig of this.roadblockRigs) {
      this.roadblockGroup.remove(rig.root);
      rig.dispose();
    }
    this.roadblockRigs.length = 0;
    for (const g of this.roadblockGeos) g.dispose();
    this.roadblockGeos.length = 0;
    for (const m of this.roadblockMats) m.dispose();
    this.roadblockMats.length = 0;
    this.strobeLight.dispose();
    this.scene.remove(this.group);
  }
}
