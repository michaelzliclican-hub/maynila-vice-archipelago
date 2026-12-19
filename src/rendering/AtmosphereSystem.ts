import * as THREE from 'three';
import type { WeatherPreset } from '@/engine/types';

export interface AtmosphereState {
  timeOfDay: number;
  sunElevation: number;
  sunDirection: { x: number; y: number; z: number };
  nightFactor: number;
  sunsetFactor: number;
  zenithColor: string;
  midSkyColor: string;
  horizonColor: string;
  fogColor: string;
  fogDensity: number;
  sunColor: string;
  sunIntensity: number;
  rimColor: string;
  rimIntensity: number;
  hemiSkyColor: string;
  hemiGroundColor: string;
  hemiIntensity: number;
  envIntensity: number;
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
 * Pure deterministic atmosphere math tuned to the MAYNILA concept palette:
 * Cream #F3EBDC, Coastal Teal #4E9A98, Coral #E98B74, Manila Gold #D8A855, Slate #32353D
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
  const sunsetFactor = clamp01(1 - Math.abs(elevNorm - 0.11) / 0.35) * (1 - nightFactor * 0.35);

  const defaultRain = weather === 'monsoon' ? 0.92 : weather === 'night_neon' ? 0.25 : 0;
  const rainIntensity = clamp01(rainOverride ?? defaultRain);

  // Tropical day → midnight ramp using rich coastal teal-blue & warm cream horizon
  let zenith = lerpHex('#2b79a8', '#0a1226', nightFactor);
  let midSky = lerpHex('#62b0bd', '#162442', nightFactor);
  let horizon = lerpHex('#f3e7d3', '#233252', nightFactor);
  let fog = lerpHex('#dce9e8', '#152038', nightFactor);
  let sunColor = lerpHex('#fff6e5', '#92b8ff', nightFactor);

  // Iconic Manila Bay golden-coral sunset matching concept sheet swatches
  zenith = lerpHex(zenith, '#38587a', sunsetFactor * 0.8);
  midSky = lerpHex(midSky, '#d68378', sunsetFactor * 0.78);
  horizon = lerpHex(horizon, '#f6b37f', sunsetFactor * 0.96);
  fog = lerpHex(fog, '#ebb392', sunsetFactor * 0.78);
  sunColor = lerpHex(sunColor, '#ffbd7a', sunsetFactor * 0.9);

  // Monsoon atmospheric overcast
  if (rainIntensity > 0) {
    zenith = lerpHex(zenith, '#273849', rainIntensity * 0.78);
    midSky = lerpHex(midSky, '#415568', rainIntensity * 0.75);
    horizon = lerpHex(horizon, '#657b8e', rainIntensity * 0.72);
    fog = lerpHex(fog, '#4a5f72', rainIntensity * 0.78);
    sunColor = lerpHex(sunColor, '#b8cfe0', rainIntensity * 0.65);
  }

  const sunIntensity =
    lerp(2.6, 0.55, nightFactor) * (1 - rainIntensity * 0.42) + sunsetFactor * 0.75;
  const rimIntensity =
    lerp(0.85, 0.52, nightFactor) * (1 - rainIntensity * 0.2) + sunsetFactor * 0.35;
  const hemiIntensity =
    lerp(1.35, 0.72, nightFactor) * (1 - rainIntensity * 0.14) + sunsetFactor * 0.32;
  const envIntensity =
    lerp(1.15, 0.55, nightFactor) * (1 - rainIntensity * 0.15) + sunsetFactor * 0.25;
  const fogDensity =
    0.00095 + rainIntensity * 0.0019 + nightFactor * 0.0005 + sunsetFactor * 0.00022;

  return {
    timeOfDay,
    sunElevation,
    sunDirection,
    nightFactor,
    sunsetFactor,
    zenithColor: zenith,
    midSkyColor: midSky,
    horizonColor: horizon,
    fogColor: fog,
    fogDensity,
    sunColor,
    sunIntensity,
    rimColor: lerpHex('#7fd1cf', '#60a5fa', nightFactor * 0.6),
    rimIntensity,
    hemiSkyColor: lerpHex(midSky, '#6b94bd', nightFactor * 0.5),
    hemiGroundColor: lerpHex('#877463', '#2a3750', nightFactor),
    hemiIntensity,
    envIntensity,
    rainIntensity,
  };
}

export class AtmosphereSystem {
  public readonly sunLight: THREE.DirectionalLight;
  public readonly rimLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly fog: THREE.FogExp2;
  private readonly scene: THREE.Scene;
  private readonly skyMesh: THREE.Mesh;
  private readonly skyCanvas: HTMLCanvasElement;
  private readonly skyCtx: CanvasRenderingContext2D;
  private readonly skyTexture: THREE.CanvasTexture;
  private readonly sunDisc: THREE.Mesh;
  private readonly sunHalo: THREE.Mesh;
  private readonly mountainsGroup: THREE.Group;
  private readonly rainPoints: THREE.LineSegments;
  private readonly rainCount = 900;
  private readonly rainPositions: Float32Array;
  private readonly rainSpeeds: Float32Array;
  private lightningTimer = 5;
  private lightningFlash = 0;
  private lastSkyKey = '';
  public thunderPulse = false;

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    // Rich 1024x512 painted equirectangular tropical sky + live PBR IBL environment
    this.skyCanvas = document.createElement('canvas');
    this.skyCanvas.width = 1024;
    this.skyCanvas.height = 512;
    const ctx = this.skyCanvas.getContext('2d');
    if (!ctx) throw new Error('Could not initialize sky canvas context');
    this.skyCtx = ctx;
    this.skyTexture = new THREE.CanvasTexture(this.skyCanvas);
    this.skyTexture.colorSpace = THREE.SRGBColorSpace;
    this.skyTexture.mapping = THREE.EquirectangularReflectionMapping;

    // Assign live sky canvas as PBR scene environment so glass/chrome/wet roads reflect sky!
    scene.environment = this.skyTexture;
    scene.environmentIntensity = 1.1;

    const skyGeo = new THREE.SphereGeometry(950, 32, 20);
    const skyMat = new THREE.MeshBasicMaterial({
      map: this.skyTexture,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.skyMesh = new THREE.Mesh(skyGeo, skyMat);
    scene.add(this.skyMesh);

    // Manila Bay sun disc + soft glowing outer halo
    const sunGeo = new THREE.SphereGeometry(26, 20, 14);
    const sunMat = new THREE.MeshBasicMaterial({
      color: '#ffe2ad',
      fog: false,
    });
    this.sunDisc = new THREE.Mesh(sunGeo, sunMat);
    scene.add(this.sunDisc);

    const haloGeo = new THREE.SphereGeometry(52, 20, 14);
    const haloMat = new THREE.MeshBasicMaterial({
      color: '#ff9d5c',
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      fog: false,
    });
    this.sunHalo = new THREE.Mesh(haloGeo, haloMat);
    scene.add(this.sunHalo);

    // Distant Bataan & Corregidor volcanic ridge silhouettes across Manila Bay (-X horizon)
    this.mountainsGroup = new THREE.Group();
    const mtnMat = new THREE.MeshBasicMaterial({
      color: '#5f6880',
      transparent: true,
      opacity: 0.72,
      fog: true,
    });
    const peaks: Array<[number, number, number, number]> = [
      [-640, -240, 150, 62],
      [-660, -100, 190, 88],
      [-650, 45, 165, 70],
      [-630, 195, 175, 58],
      [-610, 330, 130, 46],
    ];
    for (const [mx, mz, rad, h] of peaks) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(rad, h, 7), mtnMat);
      cone.position.set(mx, h * 0.42 - 3, mz);
      cone.scale.set(0.65, 1, 1.35);
      this.mountainsGroup.add(cone);
    }
    scene.add(this.mountainsGroup);

    // Primary Sun / Moon Key Light
    this.sunLight = new THREE.DirectionalLight('#ffd19c', 2.6);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 420;
    const d = 135;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.03;
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    // Secondary Cool Coastal Teal Rim/Fill Light (prevents crushed black shadow sides!)
    this.rimLight = new THREE.DirectionalLight('#7fd1cf', 0.9);
    scene.add(this.rimLight);
    scene.add(this.rimLight.target);

    this.hemiLight = new THREE.HemisphereLight('#f5c9a8', '#5e5854', 1.35);
    scene.add(this.hemiLight);

    this.fog = new THREE.FogExp2('#ebb392', 0.0011);
    scene.fog = this.fog;

    // Monsoon Rain Streaks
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
      color: '#dbeafe',
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    this.rainPoints = new THREE.LineSegments(rainGeo, rainMat);
    this.rainPoints.frustumCulled = false;
    this.rainPoints.visible = false;
    scene.add(this.rainPoints);
  }

  private paintEquirectangularSky(state: AtmosphereState): void {
    const key = `${state.zenithColor}|${state.midSkyColor}|${state.horizonColor}|${Math.round(state.nightFactor * 10)}|${Math.round(state.rainIntensity * 10)}`;
    if (key === this.lastSkyKey) return;
    this.lastSkyKey = key;

    const ctx = this.skyCtx;
    const W = this.skyCanvas.width;
    const H = this.skyCanvas.height;

    // Sky vertical gradient + warm reflected sea/ground hemisphere below horizon
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0.0, state.zenithColor);
    grad.addColorStop(0.28, state.midSkyColor);
    grad.addColorStop(0.49, state.horizonColor);
    grad.addColorStop(0.53, lerpHex(state.horizonColor, state.hemiGroundColor, 0.35));
    grad.addColorStop(1.0, state.hemiGroundColor);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Subtle stars at night
    if (state.nightFactor > 0.45) {
      let s = 9001;
      const rand = () => {
        s = (s * 16807) % 2147483647;
        return (s - 1) / 2147483646;
      };
      ctx.fillStyle = `rgba(255, 250, 235, ${(state.nightFactor - 0.4) * 1.1})`;
      for (let i = 0; i < 240; i++) {
        const x = rand() * W;
        const y = rand() * H * 0.42;
        const sz = 0.8 + rand() * 1.8;
        ctx.fillRect(x, y, sz, sz);
      }
    }

    // Painterly stylized tropical cumulus cloud bands
    const cloudTop = lerpHex('#fffaf0', '#334155', state.nightFactor * 0.78 + state.rainIntensity * 0.45);
    const cloudLit = lerpHex(
      lerpHex('#ffe8cf', '#ff9b70', state.sunsetFactor),
      '#475569',
      state.nightFactor * 0.7 + state.rainIntensity * 0.55,
    );

    let cs = 2026;
    const crand = () => {
      cs = (cs * 16807) % 2147483647;
      return (cs - 1) / 2147483646;
    };

    const cloudOpacity = 0.22 + (1 - state.nightFactor * 0.45) * 0.34 + state.rainIntensity * 0.2;
    for (let i = 0; i < 36; i++) {
      const cx = crand() * W;
      const cy = H * (0.26 + crand() * 0.19);
      const rx = 38 + crand() * 88;
      const ry = 10 + crand() * 20;

      // Warm underlit cloud belly
      ctx.save();
      ctx.globalAlpha = cloudOpacity * 0.75;
      ctx.fillStyle = cloudLit;
      ctx.beginPath();
      ctx.ellipse(cx, cy + ry * 0.25, rx * 1.04, ry * 0.8, 0, 0, Math.PI * 2);
      ctx.fill();

      // Sunlit cloud puffs
      ctx.globalAlpha = cloudOpacity;
      ctx.fillStyle = cloudTop;
      ctx.beginPath();
      ctx.ellipse(cx - rx * 0.28, cy - ry * 0.15, rx * 0.62, ry * 0.85, 0, 0, Math.PI * 2);
      ctx.ellipse(cx + rx * 0.22, cy - ry * 0.08, rx * 0.55, ry * 0.78, 0, 0, Math.PI * 2);
      ctx.ellipse(cx, cy - ry * 0.3, rx * 0.5, ry * 0.95, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Soft glowing horizon bloom strip
    const hGlow = ctx.createLinearGradient(0, H * 0.4, 0, H * 0.54);
    hGlow.addColorStop(0, 'rgba(255, 220, 180, 0)');
    hGlow.addColorStop(0.55, state.sunsetFactor > 0.25 ? 'rgba(255, 165, 108, 0.34)' : 'rgba(243, 235, 220, 0.22)');
    hGlow.addColorStop(1, 'rgba(255, 220, 180, 0)');
    ctx.fillStyle = hGlow;
    ctx.fillRect(0, H * 0.4, W, H * 0.14);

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

    if (state.rainIntensity > 0.65) {
      this.lightningTimer -= dt;
      if (this.lightningTimer <= 0) {
        this.lightningTimer = 6 + Math.random() * 9;
        this.lightningFlash = 1.0;
        this.thunderPulse = true;
      }
    }
    this.lightningFlash = Math.max(0, this.lightningFlash - dt * 4.5);

    this.paintEquirectangularSky(state);
    this.scene.background = new THREE.Color(state.horizonColor);
    this.scene.environmentIntensity = state.envIntensity + this.lightningFlash * 0.6;
    this.skyMesh.position.copy(cameraPos);

    // Update distant mountain mist color to harmonize with horizon
    const mtnColor = new THREE.Color(lerpHex(state.midSkyColor, '#2d3952', 0.45));
    this.mountainsGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        (obj.material as THREE.MeshBasicMaterial).color.copy(mtnColor);
      }
    });

    const sunDir = new THREE.Vector3(
      state.sunDirection.x,
      state.sunDirection.y,
      state.sunDirection.z,
    ).normalize();
    this.sunDisc.position.copy(cameraPos).addScaledVector(sunDir, 720);
    this.sunHalo.position.copy(this.sunDisc.position);
    const showSun = state.sunDirection.y > -0.14 && state.rainIntensity < 0.8;
    this.sunDisc.visible = showSun;
    this.sunHalo.visible = showSun;
    (this.sunDisc.material as THREE.MeshBasicMaterial).color.set(
      state.sunsetFactor > 0.25 ? '#ffd48a' : '#fff8e1',
    );
    (this.sunHalo.material as THREE.MeshBasicMaterial).color.set(
      state.sunsetFactor > 0.25 ? '#ff8b52' : '#fde68a',
    );

    // Primary Key Light
    const lightDir =
      state.nightFactor > 0.8
        ? new THREE.Vector3(0.45, 0.72, -0.35).normalize()
        : new THREE.Vector3(sunDir.x, Math.max(0.28, sunDir.y), sunDir.z).normalize();

    this.sunLight.position.copy(focusPos).addScaledVector(lightDir, 150);
    this.sunLight.target.position.copy(focusPos);
    this.sunLight.color.set(state.sunColor);
    if (this.lightningFlash > 0.1) {
      this.sunLight.color.lerp(new THREE.Color('#dbeafe'), this.lightningFlash * 0.85);
    }
    this.sunLight.intensity = state.sunIntensity + this.lightningFlash * 3.8;

    // Opposing Cool Teal Rim/Fill Light for concept-art clarity
    this.rimLight.position.copy(focusPos).add(new THREE.Vector3(-lightDir.x * 110, 68, -lightDir.z * 110));
    this.rimLight.target.position.copy(focusPos);
    this.rimLight.color.set(state.rimColor);
    this.rimLight.intensity = state.rimIntensity;

    this.hemiLight.color.set(state.hemiSkyColor);
    this.hemiLight.groundColor.set(state.hemiGroundColor);
    this.hemiLight.intensity = state.hemiIntensity + this.lightningFlash * 1.2;

    this.fog.color.set(state.fogColor);
    this.fog.density = state.fogDensity;

    // Monsoon rain streaks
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
    this.scene.environment = null;
    this.skyTexture.dispose();
    this.skyMesh.geometry.dispose();
    (this.skyMesh.material as THREE.Material).dispose();
    this.sunDisc.geometry.dispose();
    (this.sunDisc.material as THREE.Material).dispose();
    this.sunHalo.geometry.dispose();
    (this.sunHalo.material as THREE.Material).dispose();
    this.mountainsGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        (obj.material as THREE.Material).dispose();
      }
    });
    this.rainPoints.geometry.dispose();
    (this.rainPoints.material as THREE.Material).dispose();
  }
}
