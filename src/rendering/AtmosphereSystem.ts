import * as THREE from 'three';
import type { WeatherPreset } from '@/engine/types';

export interface AtmosphereState {
  timeOfDay: number;
  sunElevation: number; // radians
  sunDirection: { x: number; y: number; z: number };
  nightFactor: number; // 0 (day) -> 1 (night)
  sunsetFactor: number; // 0 -> 1 golden hour
  zenithColor: string;
  horizonColor: string;
  fogColor: string;
  fogDensity: number;
  sunColor: string;
  sunIntensity: number;
  hemiSkyColor: string;
  hemiGroundColor: string;
  hemiIntensity: number;
  rainIntensity: number;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp01(t);
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function lerpHex(a: string, b: string, t: number): string {
  const tt = clamp01(t);
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  const r = Math.round(lerp(ar, br, tt));
  const g = Math.round(lerp(ag, bg, tt));
  const bl = Math.round(lerp(ab, bb, tt));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${bl.toString(16).padStart(2, '0')}`;
}

/**
 * Pure deterministic atmosphere math (unit-tested without DOM/WebGL).
 * West (-X) is Manila Bay, so afternoon/sunset sun sits over -X!
 */
export function computeAtmosphereState(
  rawTimeOfDay: number,
  weather: WeatherPreset,
  rainOverride?: number,
): AtmosphereState {
  const timeOfDay = ((rawTimeOfDay % 24) + 24) % 24;
  // 6:00 sunrise (+X), 12:00 zenith (+Y), 18:00 sunset (-X over Manila Bay)
  const dayAngle = ((timeOfDay - 6) / 12) * Math.PI;
  const sunElevation = Math.sin(dayAngle) * 1.15;
  const sunHoriz = Math.cos(dayAngle);

  const sx = sunHoriz * 0.96;
  const sy = Math.max(-0.6, Math.sin(sunElevation));
  const sz = 0.24;
  const len = Math.hypot(sx, sy, sz) || 1;
  const sunDirection = { x: sx / len, y: sy / len, z: sz / len };

  const elevNorm = Math.sin(sunElevation);
  const nightFactor = clamp01(1 - (elevNorm + 0.14) / 0.36);
  const sunsetFactor = clamp01(1 - Math.abs(elevNorm - 0.11) / 0.34) * (1 - nightFactor * 0.35);

  const defaultRain = weather === 'monsoon' ? 0.92 : weather === 'night_neon' ? 0.25 : 0;
  const rainIntensity = clamp01(rainOverride ?? defaultRain);

  // Clear tropical sky ramp
  let zenith = lerpHex('#1565c0', '#070b18', nightFactor);
  let horizon = lerpHex('#7fd4f5', '#151c33', nightFactor);
  let fog = lerpHex('#a5d8ed', '#101829', nightFactor);
  let sunColor = lerpHex('#fff6df', '#7ea6ff', nightFactor);

  // Manila Bay famous orange-magenta golden hour sunset
  zenith = lerpHex(zenith, '#4c2b6b', sunsetFactor * 0.85);
  horizon = lerpHex(horizon, '#ff7847', sunsetFactor * 0.95);
  fog = lerpHex(fog, '#f29568', sunsetFactor * 0.72);
  sunColor = lerpHex(sunColor, '#ff9248', sunsetFactor * 0.92);

  // Monsoon overcast tinting
  if (rainIntensity > 0) {
    zenith = lerpHex(zenith, '#1f2b3a', rainIntensity * 0.78);
    horizon = lerpHex(horizon, '#3c4d60', rainIntensity * 0.72);
    fog = lerpHex(fog, '#2f3d4c', rainIntensity * 0.8);
    sunColor = lerpHex(sunColor, '#9cb4cc', rainIntensity * 0.65);
  }

  const sunIntensity =
    lerp(2.75, 0.52, nightFactor) * (1 - rainIntensity * 0.44) + sunsetFactor * 0.85;
  const hemiIntensity =
    lerp(1.55, 0.72, nightFactor) * (1 - rainIntensity * 0.16) + sunsetFactor * 0.35;
  const fogDensity =
    0.00115 + rainIntensity * 0.0021 + nightFactor * 0.00055 + sunsetFactor * 0.00028;

  return {
    timeOfDay,
    sunElevation,
    sunDirection,
    nightFactor,
    sunsetFactor,
    zenithColor: zenith,
    horizonColor: horizon,
    fogColor: fog,
    fogDensity,
    sunColor,
    sunIntensity,
    hemiSkyColor: lerpHex(horizon, '#6082ad', nightFactor * 0.55),
    hemiGroundColor: lerpHex('#6a584a', '#242e42', nightFactor),
    hemiIntensity,
    rainIntensity,
  };
}

export class AtmosphereSystem {
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly fog: THREE.FogExp2;
  private readonly scene: THREE.Scene;
  private readonly skyMesh: THREE.Mesh;
  private readonly skyCanvas: HTMLCanvasElement;
  private readonly skyCtx: CanvasRenderingContext2D;
  private readonly skyTexture: THREE.CanvasTexture;
  private readonly sunDisc: THREE.Mesh;
  private readonly rainPoints: THREE.LineSegments;
  private readonly rainCount = 900;
  private readonly rainPositions: Float32Array;
  private readonly rainSpeeds: Float32Array;
  private lightningTimer = 5;
  private lightningFlash = 0;
  private lastZenith = '';
  private lastHorizon = '';
  public thunderPulse = false;

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    // Gradient sky dome (works identically on WebGPU & WebGL2!)
    this.skyCanvas = document.createElement('canvas');
    this.skyCanvas.width = 4;
    this.skyCanvas.height = 256;
    const ctx = this.skyCanvas.getContext('2d');
    if (!ctx) throw new Error('Could not initialize sky canvas context');
    this.skyCtx = ctx;
    this.skyTexture = new THREE.CanvasTexture(this.skyCanvas);
    this.skyTexture.colorSpace = THREE.SRGBColorSpace;

    const skyGeo = new THREE.SphereGeometry(920, 24, 16);
    const skyMat = new THREE.MeshBasicMaterial({
      map: this.skyTexture,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.skyMesh = new THREE.Mesh(skyGeo, skyMat);
    scene.add(this.skyMesh);

    // Glowing sun disc positioned over Manila Bay at sunset
    const sunGeo = new THREE.SphereGeometry(28, 20, 14);
    const sunMat = new THREE.MeshBasicMaterial({
      color: '#ffcf86',
      fog: false,
    });
    this.sunDisc = new THREE.Mesh(sunGeo, sunMat);
    scene.add(this.sunDisc);

    // Directional Sun / Moon light with soft shadow map
    this.sunLight = new THREE.DirectionalLight('#ffba7d', 2.4);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 420;
    const d = 140;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    this.hemiLight = new THREE.HemisphereLight('#ffb88c', '#2d2930', 0.9);
    scene.add(this.hemiLight);

    this.fog = new THREE.FogExp2('#d9906c', 0.0018);
    scene.fog = this.fog;

    // Monsoon Rain Streaks (LineSegments anchored near camera)
    this.rainPositions = new Float32Array(this.rainCount * 6);
    this.rainSpeeds = new Float32Array(this.rainCount);
    for (let i = 0; i < this.rainCount; i++) {
      const rx = (Math.random() - 0.5) * 90;
      const ry = Math.random() * 48;
      const rz = (Math.random() - 0.5) * 90;
      const idx = i * 6;
      this.rainPositions[idx] = rx;
      this.rainPositions[idx + 1] = ry;
      this.rainPositions[idx + 2] = rz;
      this.rainPositions[idx + 3] = rx - 0.28;
      this.rainPositions[idx + 4] = ry - 2.3;
      this.rainPositions[idx + 5] = rz + 0.14;
      this.rainSpeeds[i] = 32 + Math.random() * 14;
    }

    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    const rainMat = new THREE.LineBasicMaterial({
      color: '#cbd5e1',
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    this.rainPoints = new THREE.LineSegments(rainGeo, rainMat);
    this.rainPoints.frustumCulled = false;
    this.rainPoints.visible = false;
    scene.add(this.rainPoints);
  }

  private redrawSkyGradient(zenith: string, horizon: string): void {
    if (zenith === this.lastZenith && horizon === this.lastHorizon) return;
    this.lastZenith = zenith;
    this.lastHorizon = horizon;

    const grad = this.skyCtx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0.0, zenith);
    grad.addColorStop(0.45, horizon);
    grad.addColorStop(0.54, horizon);
    grad.addColorStop(1.0, zenith);
    this.skyCtx.fillStyle = grad;
    this.skyCtx.fillRect(0, 0, 4, 256);
    this.skyTexture.needsUpdate = true;
  }

  update(
    dt: number,
    timeOfDay: number,
    weather: WeatherPreset,
    rainOverride: number,
    focusPos: THREE.Vector3,
    cameraPos: THREE.Vector3,
  ): AtmosphereState {
    const state = computeAtmosphereState(timeOfDay, weather, rainOverride);
    this.thunderPulse = false;

    // Periodic monsoon lightning flash
    if (state.rainIntensity > 0.65) {
      this.lightningTimer -= dt;
      if (this.lightningTimer <= 0) {
        this.lightningTimer = 6 + Math.random() * 9;
        this.lightningFlash = 1.0;
        this.thunderPulse = true;
      }
    }
    this.lightningFlash = Math.max(0, this.lightningFlash - dt * 4.5);

    this.redrawSkyGradient(state.zenithColor, state.horizonColor);
    this.scene.background = new THREE.Color(state.horizonColor);
    this.skyMesh.position.copy(cameraPos);

    // Position sun disc visibly along direction vector
    const sunDir = new THREE.Vector3(
      state.sunDirection.x,
      state.sunDirection.y,
      state.sunDirection.z,
    ).normalize();
    this.sunDisc.position.copy(cameraPos).addScaledVector(sunDir, 680);
    this.sunDisc.visible = state.sunDirection.y > -0.14 && state.rainIntensity < 0.8;
    (this.sunDisc.material as THREE.MeshBasicMaterial).color.set(
      state.sunsetFactor > 0.25 ? '#ffaa55' : '#fff5d6',
    );

    // Keep shadow map frustum locked near active player/camera
    const lightDir =
      state.nightFactor > 0.8
        ? new THREE.Vector3(0.45, 0.72, -0.35).normalize()
        : new THREE.Vector3(sunDir.x, Math.max(0.22, sunDir.y), sunDir.z).normalize();

    this.sunLight.position.copy(focusPos).addScaledVector(lightDir, 150);
    this.sunLight.target.position.copy(focusPos);
    this.sunLight.color.set(state.sunColor);
    if (this.lightningFlash > 0.1) {
      this.sunLight.color.lerp(new THREE.Color('#dbeafe'), this.lightningFlash * 0.85);
    }
    this.sunLight.intensity = state.sunIntensity + this.lightningFlash * 3.8;

    this.hemiLight.color.set(state.hemiSkyColor);
    this.hemiLight.groundColor.set(state.hemiGroundColor);
    this.hemiLight.intensity = state.hemiIntensity + this.lightningFlash * 1.4;

    this.fog.color.set(state.fogColor);
    this.fog.density = state.fogDensity;

    // Update monsoon rain streaks anchored around camera
    this.rainPoints.visible = state.rainIntensity > 0.04;
    if (this.rainPoints.visible) {
      const mat = this.rainPoints.material as THREE.LineBasicMaterial;
      mat.opacity = Math.min(0.68, state.rainIntensity * 0.68);
      this.rainPoints.position.set(cameraPos.x, cameraPos.y - 16, cameraPos.z);

      const posAttr = this.rainPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < this.rainCount; i++) {
        const idx = i * 6;
        const speed = this.rainSpeeds[i] * (0.65 + state.rainIntensity * 0.55);
        this.rainPositions[idx + 1] -= speed * dt;
        this.rainPositions[idx + 4] -= speed * dt;
        this.rainPositions[idx] -= 4.2 * dt;
        this.rainPositions[idx + 3] -= 4.2 * dt;

        if (this.rainPositions[idx + 1] < -8) {
          const rx = (Math.random() - 0.5) * 90;
          const ry = 38 + Math.random() * 14;
          const rz = (Math.random() - 0.5) * 90;
          this.rainPositions[idx] = rx;
          this.rainPositions[idx + 1] = ry;
          this.rainPositions[idx + 2] = rz;
          this.rainPositions[idx + 3] = rx - 0.34;
          this.rainPositions[idx + 4] = ry - 2.6;
          this.rainPositions[idx + 5] = rz + 0.14;
        }
      }
      posAttr.needsUpdate = true;
    }

    return state;
  }

  dispose(): void {
    this.skyTexture.dispose();
    this.skyMesh.geometry.dispose();
    (this.skyMesh.material as THREE.Material).dispose();
    this.sunDisc.geometry.dispose();
    (this.sunDisc.material as THREE.Material).dispose();
    this.rainPoints.geometry.dispose();
    (this.rainPoints.material as THREE.Material).dispose();
  }
}
