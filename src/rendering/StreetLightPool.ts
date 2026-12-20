import * as THREE from 'three';
import type { StreetLampSpec } from '@/world/CityLayout';

interface LampAnchor {
  id: number;
  x: number;
  y: number;
  z: number;
  color: THREE.Color;
}

interface PoolSlot {
  light: THREE.PointLight;
  assignedLampId: number;
  pendingLampId: number;
  fade: number;
}

const MAX_POOL_SIZE = 6;
const MAX_RANGE = 82;
const MAX_RANGE_SQ = MAX_RANGE * MAX_RANGE;
const RETAIN_RANGE_SQ = 88 * 88;
const HYSTERESIS_BONUS_M = 4.0;
const LAMP_LIGHT_Y = 7.15;
const LAMP_ARM_OFFSET = 1.88;
const LAMP_DISTANCE = 32;
const LAMP_DECAY = 1.45;
const LAMP_PEAK_INTENSITY = 56;
const FADE_IN_SPEED = 3.6;
const FADE_OUT_SPEED = 4.8;

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

/**
 * Dynamic pooled point-light manager that tracks the nearest active Metro Manila
 * streetlamps around the player with zero-popping temporal crossfades.
 */
export class StreetLightPool {
  private readonly scene: THREE.Scene;
  private readonly anchors: LampAnchor[];
  private readonly slots: PoolSlot[] = [];
  private poolSize = 0;
  private hasSnappedInitial = false;

  // Reusable scratch collections for zero-GC updates
  private readonly desiredIds: number[] = [];
  private readonly desiredDistSq: number[] = [];
  private readonly desiredSet = new Set<number>();
  private readonly retainedSet = new Set<number>();
  private readonly unassignedDesired: number[] = [];

  constructor(scene: THREE.Scene, lamps: StreetLampSpec[], poolSize = MAX_POOL_SIZE) {
    this.scene = scene;
    this.anchors = lamps.map((lamp, idx) => {
      // Match CityBuilder.ts bulb offset: (1.88, 7.36, 0) rotated around +Y by lamp.rotationY
      const cosR = Math.cos(lamp.rotationY);
      const sinR = Math.sin(lamp.rotationY);
      const worldX = lamp.x + cosR * LAMP_ARM_OFFSET;
      const worldZ = lamp.z - sinR * LAMP_ARM_OFFSET;

      // Authentic Metro Manila fixture palette:
      // BGC/Makati CBD favors crisp warm-white urban LEDs (#ffe6c2),
      // while Roxas Baywalk & Old Town feature iconic sodium-amber vapor (#ffbe73)
      const isCbd = lamp.x >= -102 && lamp.z < -10;
      const color = new THREE.Color(
        isCbd
          ? idx % 5 === 0
            ? '#ffd39b'
            : '#ffe6c2'
          : idx % 4 === 0
            ? '#ffd7a1'
            : '#ffbe73',
      );

      return {
        id: idx,
        x: worldX,
        y: LAMP_LIGHT_Y,
        z: worldZ,
        color,
      };
    });

    this.setPoolSize(poolSize);
  }

  setPoolSize(size: number): void {
    const clamped = Math.max(0, Math.min(MAX_POOL_SIZE, Math.round(size)));
    if (clamped === this.poolSize && this.slots.length === clamped) return;
    this.poolSize = clamped;

    // Grow pool
    while (this.slots.length < clamped) {
      const light = new THREE.PointLight('#ffbe73', 0, LAMP_DISTANCE, LAMP_DECAY);
      light.castShadow = false;
      light.name = `streetlamp-pool-${this.slots.length}`;
      light.position.set(0, LAMP_LIGHT_Y, 0);
      this.scene.add(light);
      this.slots.push({
        light,
        assignedLampId: -1,
        pendingLampId: -1,
        fade: 0,
      });
    }

    // Shrink pool cleanly (frees fragment shader cost immediately on Low preset!)
    while (this.slots.length > clamped) {
      const removed = this.slots.pop();
      if (removed) {
        this.scene.remove(removed.light);
        removed.light.dispose();
      }
    }
  }

  getPoolSize(): number {
    return this.poolSize;
  }

  update(
    focusPos: THREE.Vector3,
    nightFactor: number,
    rainIntensity: number,
    dt: number,
  ): void {
    if (this.slots.length === 0 || this.anchors.length === 0) return;

    const activation = clamp01(nightFactor * 1.15 + rainIntensity * 0.35);
    const safeDt = Math.max(0, Math.min(0.1, dt));

    if (activation <= 0.002) {
      for (let i = 0; i < this.slots.length; i++) {
        const slot = this.slots[i];
        slot.fade = Math.max(0, slot.fade - FADE_OUT_SPEED * safeDt);
        slot.light.intensity = 0;
        if (slot.fade <= 0.001) {
          slot.assignedLampId = -1;
          slot.pendingLampId = -1;
        }
      }
      this.hasSnappedInitial = false;
      return;
    }

    // Build currently active set for distance hysteresis so equidistant lamps never flicker-swap
    this.retainedSet.clear();
    for (let i = 0; i < this.slots.length; i++) {
      const id = this.slots[i].assignedLampId;
      if (id >= 0) this.retainedSet.add(id);
    }

    // Pick up to poolSize closest streetlamps within ~75m using lightweight insertion top-K
    this.desiredIds.length = 0;
    this.desiredDistSq.length = 0;
    const fx = focusPos.x;
    const fz = focusPos.z;
    const k = this.slots.length;

    for (let i = 0; i < this.anchors.length; i++) {
      const a = this.anchors[i];
      const dx = a.x - fx;
      const dz = a.z - fz;
      const distSq = dx * dx + dz * dz;
      const isRetained = this.retainedSet.has(a.id);
      if (distSq > (isRetained ? RETAIN_RANGE_SQ : MAX_RANGE_SQ)) continue;

      // Apply hysteresis distance bonus to currently held lamps
      const effectiveScore = isRetained
        ? Math.max(0, Math.sqrt(distSq) - HYSTERESIS_BONUS_M) ** 2
        : distSq;

      const count = this.desiredIds.length;
      if (count < k || effectiveScore < this.desiredDistSq[count - 1]) {
        let insertAt = count < k ? count : k - 1;
        while (insertAt > 0 && effectiveScore < this.desiredDistSq[insertAt - 1]) {
          insertAt--;
        }
        if (count < k) {
          this.desiredIds.push(0);
          this.desiredDistSq.push(0);
        }
        for (let j = this.desiredIds.length - 1; j > insertAt; j--) {
          this.desiredIds[j] = this.desiredIds[j - 1];
          this.desiredDistSq[j] = this.desiredDistSq[j - 1];
        }
        this.desiredIds[insertAt] = a.id;
        this.desiredDistSq[insertAt] = effectiveScore;
      }
    }

    this.desiredSet.clear();
    for (let i = 0; i < this.desiredIds.length; i++) {
      this.desiredSet.add(this.desiredIds[i]);
    }

    // Step 1: Keep slots whose current lamp is still desired (sticky assignment)
    const alreadyHandled = this.retainedSet;
    alreadyHandled.clear();

    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      if (slot.assignedLampId >= 0 && this.desiredSet.has(slot.assignedLampId)) {
        slot.pendingLampId = -1;
        alreadyHandled.add(slot.assignedLampId);
      } else if (slot.pendingLampId >= 0 && this.desiredSet.has(slot.pendingLampId)) {
        alreadyHandled.add(slot.pendingLampId);
      } else {
        slot.pendingLampId = -1;
      }
    }

    // Collect newly desired lamps that need a slot
    this.unassignedDesired.length = 0;
    for (let i = 0; i < this.desiredIds.length; i++) {
      const id = this.desiredIds[i];
      if (!alreadyHandled.has(id)) {
        this.unassignedDesired.push(id);
      }
    }

    // Step 2: Assign newly desired lamps to idle slots first, then fade-swap remaining non-desired slots
    let nextNewIdx = 0;
    for (let passIdx = 0; passIdx < 2 && nextNewIdx < this.unassignedDesired.length; passIdx++) {
      for (let i = 0; i < this.slots.length && nextNewIdx < this.unassignedDesired.length; i++) {
        const slot = this.slots[i];
        const isHeld =
          (slot.assignedLampId >= 0 && this.desiredSet.has(slot.assignedLampId)) ||
          (slot.pendingLampId >= 0 && this.desiredSet.has(slot.pendingLampId));
        if (isHeld) continue;

        const isIdle = slot.assignedLampId < 0 || slot.fade <= 0.02;
        if (passIdx === 0 && !isIdle) continue;

        const targetLampId = this.unassignedDesired[nextNewIdx++];
        if (isIdle || !this.hasSnappedInitial) {
          this.bindSlotToLamp(slot, targetLampId);
          slot.pendingLampId = -1;
          slot.fade = !this.hasSnappedInitial ? 1.0 : 0.0;
        } else {
          // Smoothly fade down old lamp before moving light to new lamp (zero popping!)
          slot.pendingLampId = targetLampId;
        }
      }
    }

    // Step 3: Advance smooth temporal fade envelopes and write PointLight intensities
    const instantInit = !this.hasSnappedInitial;
    this.hasSnappedInitial = true;

    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      const keepingCurrent = slot.assignedLampId >= 0 && this.desiredSet.has(slot.assignedLampId);

      if (keepingCurrent) {
        slot.fade = instantInit ? 1.0 : Math.min(1.0, slot.fade + FADE_IN_SPEED * safeDt);
      } else {
        slot.fade = Math.max(0.0, slot.fade - FADE_OUT_SPEED * safeDt);
        if (slot.fade <= 0.01) {
          if (slot.pendingLampId >= 0) {
            this.bindSlotToLamp(slot, slot.pendingLampId);
            slot.pendingLampId = -1;
            slot.fade = Math.min(1.0, FADE_IN_SPEED * safeDt);
          } else {
            slot.assignedLampId = -1;
            slot.fade = 0;
          }
        }
      }

      if (slot.assignedLampId >= 0 && slot.fade > 0.001) {
        const a = this.anchors[slot.assignedLampId];
        const dist = Math.hypot(a.x - fx, a.z - fz);
        const distFade = clamp01((84 - dist) / 14);
        slot.light.intensity = LAMP_PEAK_INTENSITY * activation * slot.fade * distFade;
      } else {
        slot.light.intensity = 0;
      }
    }
  }

  private bindSlotToLamp(slot: PoolSlot, lampId: number): void {
    const a = this.anchors[lampId];
    slot.assignedLampId = lampId;
    slot.light.position.set(a.x, a.y, a.z);
    slot.light.color.copy(a.color);
  }

  dispose(): void {
    while (this.slots.length > 0) {
      const slot = this.slots.pop();
      if (slot) {
        this.scene.remove(slot.light);
        slot.light.dispose();
      }
    }
    this.poolSize = 0;
  }
}
