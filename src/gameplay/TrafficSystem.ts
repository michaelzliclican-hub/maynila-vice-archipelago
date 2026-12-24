import * as THREE from 'three';
import type { MinimapBlip, VehicleType } from '@/engine/types';
import { getTrafficLightState, type CityLayout, type RoadNode } from '@/world/CityLayout';
import type { ProceduralTexturePack } from '@/rendering/proceduralTextures';
import { createContactShadowMesh, createVehicleRig, type VehicleRig } from './VehicleFactory';

interface TrafficAgent {
  id: string;
  type: VehicleType;
  rig: VehicleRig;
  contactShadow: THREE.Mesh;
  currentNode: RoadNode;
  targetNode: RoadNode;
  position: THREE.Vector3;
  yaw: number;
  speed: number;
  baseSpeed: number;
  color: string;
}

export class TrafficSystem {
  private readonly agents: TrafficAgent[] = [];
  private readonly nodeMap = new Map<string, RoadNode>();
  private readonly group = new THREE.Group();
  private readonly scene: THREE.Scene;
  private contactShadowsVisible = true;

  constructor(
    scene: THREE.Scene,
    layout: CityLayout,
    textures: ProceduralTexturePack,
    count = 18,
  ) {
    this.scene = scene;
    for (const node of layout.roadNodes) {
      this.nodeMap.set(node.id, node);
    }

    const types: VehicleType[] = ['jeepney', 'sportscar', 'tricycle', 'sportscar', 'jeepney'];
    const blipColors: Record<VehicleType, string> = {
      jeepney: '#facc15',
      tricycle: '#38bdf8',
      sportscar: '#e2e8f0',
      police: '#60a5fa',
    };

    const usableNodes = layout.roadNodes.filter((n) => n.nextIds.length > 0);
    const step = Math.max(1, Math.floor(usableNodes.length / count));

    for (let i = 0; i < count && i * step < usableNodes.length; i++) {
      const startNode = usableNodes[i * step];
      const nextId = startNode.nextIds[i % startNode.nextIds.length];
      const targetNode = this.nodeMap.get(nextId) ?? startNode;
      const type = types[i % types.length];
      const rig = createVehicleRig(type, textures, i % 3);

      const pos = new THREE.Vector3(startNode.x, 0.56, startNode.z);
      const dx = targetNode.x - startNode.x;
      const dz = targetNode.z - startNode.z;
      const yaw = Math.atan2(dx, dz);

      const aoDims =
        type === 'jeepney'
          ? { w: 2.7, l: 6.05, opacity: 0.7 }
          : type === 'tricycle'
            ? { w: 2.3, l: 2.9, opacity: 0.6 }
            : { w: 2.6, l: 5.05, opacity: 0.66 };
      const contactShadow = createContactShadowMesh(aoDims.w, aoDims.l, aoDims.opacity);
      // Positioned cleanly at world y = 0.105 (right above both 0.08 N-S & 0.09 E-W roads)
      contactShadow.position.set(0, 0.105 - pos.y, 0);
      contactShadow.visible = this.contactShadowsVisible;
      rig.root.add(contactShadow);

      rig.root.position.copy(pos);
      rig.root.rotation.y = yaw;
      this.group.add(rig.root);

      const baseSpeed = type === 'tricycle' ? 8.2 : type === 'jeepney' ? 10.5 : 13.8;
      this.agents.push({
        id: `ai-${i}`,
        type,
        rig,
        contactShadow,
        currentNode: startNode,
        targetNode,
        position: pos,
        yaw,
        speed: baseSpeed * 0.7,
        baseSpeed,
        color: blipColors[type],
      });
    }

    scene.add(this.group);
  }

  update(
    dt: number,
    playerPos: THREE.Vector3,
    nightFactor: number,
    elapsedSec = 0,
    pursuitActive = false,
  ): void {
    const tl = getTrafficLightState(elapsedSec);
    for (const a of this.agents) {
      const toTargetX = a.targetNode.x - a.position.x;
      const toTargetZ = a.targetNode.z - a.position.z;
      const dist = Math.hypot(toTargetX, toTargetZ);

      if (dist < 4.5) {
        a.currentNode = a.targetNode;
        const choices = a.currentNode.nextIds;
        if (choices.length > 0) {
          const nextId = choices[Math.floor(Math.random() * choices.length)];
          const nextNode = this.nodeMap.get(nextId);
          if (nextNode) a.targetNode = nextNode;
        }
      }

      const desiredYaw = Math.atan2(toTargetX, toTargetZ);
      let diff = desiredYaw - a.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      a.yaw += diff * Math.min(1, dt * 4.2);

      // Forward obstacle check (stop for player or other AI cars ahead)
      const fwdX = Math.sin(a.yaw);
      const fwdZ = Math.cos(a.yaw);
      let blocked = false;

      // Traffic light obedience when approaching an intersection (10m–18m ahead)
      if (!pursuitActive && dist > 10 && dist < 19) {
        const travelingNS = Math.abs(fwdZ) > Math.abs(fwdX);
        if (travelingNS && (tl.nsRed || tl.nsAmber)) {
          blocked = true;
        } else if (!travelingNS && (tl.ewRed || tl.ewAmber)) {
          blocked = true;
        }
      }

      const px = playerPos.x - a.position.x;
      const pz = playerPos.z - a.position.z;
      const pDist = Math.hypot(px, pz);
      if (pDist < (pursuitActive ? 14.5 : 10.5)) {
        const dot = (px * fwdX + pz * fwdZ) / Math.max(0.01, pDist);
        if (dot > 0.72) blocked = true;
      }

      if (!blocked) {
        for (const other of this.agents) {
          if (other === a) continue;
          const ox = other.position.x - a.position.x;
          const oz = other.position.z - a.position.z;
          const oDist = Math.hypot(ox, oz);
          if (oDist < 9.5) {
            const dot = (ox * fwdX + oz * fwdZ) / Math.max(0.01, oDist);
            if (dot > 0.8) {
              blocked = true;
              break;
            }
          }
        }
      }

      const targetSpeed = blocked ? 0 : pursuitActive ? a.baseSpeed * 0.7 : a.baseSpeed;
      a.speed = THREE.MathUtils.lerp(a.speed, targetSpeed, Math.min(1, dt * (blocked ? 6.0 : 2.2)));

      a.position.x += fwdX * a.speed * dt;
      a.position.z += fwdZ * a.speed * dt;
      a.rig.root.position.set(a.position.x, a.position.y, a.position.z);
      a.rig.root.rotation.y = a.yaw;

      // Subtle headlight/taillight glow
      a.rig.headLightsMat.emissiveIntensity = 0.5 + nightFactor * 2.5;
      a.rig.brakeLightsMat.emissiveIntensity = blocked ? 2.8 : 0.45 + nightFactor * 0.8;
    }
  }

  getAgentPositions(): Array<{ x: number; z: number }> {
    return this.agents.map((a) => ({ x: a.position.x, z: a.position.z }));
  }

  /** Toggle under-vehicle contact AO decals across all AI traffic agents. */
  setContactShadowsVisible(visible: boolean): void {
    this.contactShadowsVisible = visible;
    for (const a of this.agents) {
      a.contactShadow.visible = visible;
    }
  }

  getBlips(): MinimapBlip[] {
    return this.agents.map((a) => ({
      id: a.id,
      x: a.position.x,
      z: a.position.z,
      yaw: a.yaw,
      kind: 'traffic',
      vehicleType: a.type,
      color: a.color,
    }));
  }

  dispose(): void {
    this.scene.remove(this.group);
    for (const a of this.agents) {
      a.contactShadow.geometry.dispose();
      (a.contactShadow.material as THREE.Material).dispose();
      a.rig.dispose();
    }
  }
}
