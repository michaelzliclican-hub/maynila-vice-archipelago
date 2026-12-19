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

function rgbaFromHex(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${clamp01(alpha).toFixed(3)})`;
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
 * Cream #F3EBDC, Coastal Teal #4E9A98, Coral #E98B74, Manila Gold #D8A855, Charcoal #32353D, Olive #545946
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
  const sunsetFactor = clamp01(1 - Math.abs(elevNorm - 0.11) / 0.36) * (1 - nightFactor * 0.35);

  const defaultRain = weather === 'monsoon' ? 0.92 : weather === 'night_neon' ? 0.25 : 0;
  const rainIntensity = clamp01(rainOverride ?? defaultRain);

  // Tropical sunlit coastal day -> luminous tropical twilight/midnight ramp
  let zenith = lerpHex('#2476a3', '#091226', nightFactor);
  let midSky = lerpHex('#56aab2', '#142342', nightFactor);
  let horizon = lerpHex('#ebe0cc', '#223557', nightFactor);
  let fog = lerpHex('#d2e4e2', '#142138', nightFactor);
  let sunColor = lerpHex('#fff5e0', '#96beff', nightFactor);

  // Iconic Manila Bay golden-coral sunset harmonized with concept sheet swatches
  zenith = lerpHex(zenith, '#29496e', sunsetFactor * 0.86);
  midSky = lerpHex(midSky, '#dd7a68', sunsetFactor * 0.86);
  horizon = lerpHex(horizon, '#f2a261', sunsetFactor * 0.96);
  fog = lerpHex(fog, '#d99f7e', sunsetFactor * 0.76);
  sunColor = lerpHex(sunColor, '#ffba70', sunsetFactor * 0.94);

  // Monsoon moody coastal slate-teal overcast (dramatic, crisp contrast for wet road puddles)
  if (rainIntensity > 0) {
    zenith = lerpHex(zenith, '#223344', rainIntensity * 0.82);
    midSky = lerpHex(midSky, '#394f62', rainIntensity * 0.78);
    horizon = lerpHex(horizon, '#5d7487', rainIntensity * 0.74);
    fog = lerpHex(fog, '#465c6e', rainIntensity * 0.8);
    sunColor = lerpHex(sunColor, '#b5cede', rainIntensity * 0.68);
  }

  const sunIntensity =
    lerp(2.35, 0.54, nightFactor) * (1 - rainIntensity * 0.44) + sunsetFactor * 0.52;
  const rimIntensity =
    lerp(0.84, 0.56, nightFactor) * (1 - rainIntensity * 0.16) + sunsetFactor * 0.32;
  const hemiIntensity =
    lerp(1.18, 0.7, nightFactor) * (1 - rainIntensity * 0.14) + sunsetFactor * 0.22;
  const envIntensity =
    lerp(1.06, 0.58, nightFactor) * (1 - rainIntensity * 0.12) + sunsetFactor * 0.2;
  const fogDensity =
    0.00072 + rainIntensity * 0.00182 + nightFactor * 0.00042 + sunsetFactor * 0.00018;

  const rimDay = lerpHex('#52bab6', '#5ebdc2', sunsetFactor * 0.5);
  const rimColor = lerpHex(rimDay, '#5ba0ed', nightFactor * 0.62);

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
    rimColor,
    rimIntensity,
    hemiSkyColor: lerpHex(midSky, '#638db8', nightFactor * 0.48),
    hemiGroundColor: lerpHex(lerpHex('#877968', '#8d6c56', sunsetFactor * 0.58), '#263650', nightFactor),
    hemiIntensity,
    envIntensity,
    rainIntensity,
  };
}

/**
 * Generates a soft radial sun halo + subtle painterly god-ray burst texture
 */
function createSunGlowTexture(withRays: boolean): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const c = size * 0.5;
    ctx.clearRect(0, 0, size, size);

    const grad = ctx.createRadialGradient(c, c, 0, c, c, c);
    if (withRays) {
      grad.addColorStop(0.0, 'rgba(255, 245, 220, 0.72)');
      grad.addColorStop(0.18, 'rgba(255, 206, 145, 0.42)');
      grad.addColorStop(0.45, 'rgba(233, 139, 116, 0.16)');
      grad.addColorStop(0.75, 'rgba(216, 168, 85, 0.04)');
      grad.addColorStop(1.0, 'rgba(255, 190, 130, 0)');
    } else {
      grad.addColorStop(0.0, 'rgba(255, 250, 232, 0.96)');
      grad.addColorStop(0.22, 'rgba(255, 224, 168, 0.7)');
      grad.addColorStop(0.55, 'rgba(255, 168, 112, 0.22)');
      grad.addColorStop(1.0, 'rgba(255, 150, 100, 0)');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    if (withRays) {
      ctx.save();
      ctx.translate(c, c);
      const rayCount = 12;
      for (let i = 0; i < rayCount; i++) {
        const angle = (i / rayCount) * Math.PI * 2 + (i % 2) * 0.12;
        const rayLen = c * (i % 2 === 0 ? 0.96 : 0.74);
        const rayWidth = i % 2 === 0 ? 0.11 : 0.07;
        ctx.save();
        ctx.rotate(angle);
        const rg = ctx.createLinearGradient(0, 0, rayLen, 0);
        rg.addColorStop(0.0, 'rgba(255, 235, 195, 0.24)');
        rg.addColorStop(0.45, 'rgba(255, 195, 138, 0.09)');
        rg.addColorStop(1.0, 'rgba(255, 170, 120, 0)');
        ctx.fillStyle = rg;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(rayLen, -rayLen * rayWidth);
        ctx.lineTo(rayLen, rayLen * rayWidth);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds a sculpted volcanic mountain ridge ribbon facing +X across Manila Bay.
 */
function createVolcanicRidgeGeometry(
  zSpan: number,
  segments: number,
  profileFn: (t: number) => number,
  thickness: number,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const z = (t - 0.5) * zSpan;
    const h = Math.max(0, profileFn(t));
    // Subtle depth curve along -X so the bay horizon wraps naturally
    const arcX = Math.pow((t - 0.5) * 2, 2) * 75;
    // Front ridge crest & base + slight thickness for silhouette solidity
    positions.push(arcX, h, z);
    positions.push(arcX + thickness, -8, z);
  }

  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, b, c, b, d, c);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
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
  private readonly sunHalo: THREE.Sprite;
  private readonly sunGodRays: THREE.Sprite;
  private readonly sunHaloTex: THREE.CanvasTexture;
  private readonly sunRaysTex: THREE.CanvasTexture;
  private readonly mountainsGroup: THREE.Group;
  private readonly mountainLayers: Array<{ mat: THREE.MeshBasicMaterial; mistBlend: number }> = [];
  private readonly rainPoints: THREE.LineSegments;
  private readonly rainCount = 1400;
  private readonly rainPositions: Float32Array;
  private readonly rainSpeeds: Float32Array;
  private readonly rainLengths: Float32Array;
  private lightningTimer = 5.5;
  private lightningFlash = 0;
  private lightningAge = 10;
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

    // Assign live sky canvas as PBR scene environment so glass/chrome/wet roads reflect sky
    scene.environment = this.skyTexture;
    scene.environmentIntensity = 1.15;

    const skyGeo = new THREE.SphereGeometry(960, 48, 28);
    const skyMat = new THREE.MeshBasicMaterial({
      map: this.skyTexture,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.skyMesh = new THREE.Mesh(skyGeo, skyMat);
    scene.add(this.skyMesh);

    // Manila Bay sun disc + silky radial halo & subtle radial god-ray glow
    const sunGeo = new THREE.SphereGeometry(20, 20, 14);
    const sunMat = new THREE.MeshBasicMaterial({
      color: '#fff1cc',
      fog: false,
      depthWrite: false,
    });
    this.sunDisc = new THREE.Mesh(sunGeo, sunMat);
    scene.add(this.sunDisc);

    this.sunHaloTex = createSunGlowTexture(false);
    const haloMat = new THREE.SpriteMaterial({
      map: this.sunHaloTex,
      color: '#ffc67d',
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    this.sunHalo = new THREE.Sprite(haloMat);
    this.sunHalo.scale.set(165, 165, 1);
    scene.add(this.sunHalo);

    this.sunRaysTex = createSunGlowTexture(true);
    const raysMat = new THREE.SpriteMaterial({
      map: this.sunRaysTex,
      color: '#f29f74',
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    this.sunGodRays = new THREE.Sprite(raysMat);
    this.sunGodRays.scale.set(360, 360, 1);
    scene.add(this.sunGodRays);

    // Layered distant Bataan (Mt. Mariveles), coastal foothills & Corregidor Island silhouettes
    this.mountainsGroup = new THREE.Group();

    const farMat = new THREE.MeshBasicMaterial({
      color: '#7c8194',
      transparent: true,
      opacity: 0.62,
      side: THREE.DoubleSide,
      depthWrite: false,
      fog: true,
    });
    const farGeo = createVolcanicRidgeGeometry(
      1150,
      72,
      (t) => {
        const env = Math.sin(t * Math.PI);
        const mariveles = Math.exp(-Math.pow((t - 0.42) / 0.12, 2)) * 96;
        const natib = Math.exp(-Math.pow((t - 0.22) / 0.11, 2)) * 74;
        const southSpur = Math.exp(-Math.pow((t - 0.63) / 0.14, 2)) * 58;
        const undulation = Math.sin(t * 24) * 5 + Math.cos(t * 43) * 3;
        return Math.max(0, (mariveles + natib + southSpur + 14 + undulation) * Math.pow(env, 0.55));
      },
      18,
    );
    const farMesh = new THREE.Mesh(farGeo, farMat);
    farMesh.position.set(-735, -2, -30);
    this.mountainsGroup.add(farMesh);
    this.mountainLayers.push({ mat: farMat, mistBlend: 0.72 });

    const midMat = new THREE.MeshBasicMaterial({
      color: '#5a687c',
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
      fog: true,
    });
    const midGeo = createVolcanicRidgeGeometry(
      940,
      64,
      (t) => {
        const env = Math.sin(t * Math.PI);
        const p1 = Math.exp(-Math.pow((t - 0.34) / 0.13, 2)) * 56;
        const p2 = Math.exp(-Math.pow((t - 0.54) / 0.11, 2)) * 48;
        const p3 = Math.exp(-Math.pow((t - 0.16) / 0.09, 2)) * 34;
        const detail = Math.sin(t * 31 + 1.2) * 3.5 + Math.cos(t * 53) * 2;
        return Math.max(0, (p1 + p2 + p3 + 8 + detail) * Math.pow(env, 0.65));
      },
      14,
    );
    const midMesh = new THREE.Mesh(midGeo, midMat);
    midMesh.position.set(-660, -2, -55);
    this.mountainsGroup.add(midMesh);
    this.mountainLayers.push({ mat: midMat, mistBlend: 0.48 });

    // Corregidor Island low volcanic silhouette to the southwest of Manila Bay
    const corregidorMat = new THREE.MeshBasicMaterial({
      color: '#4c5f72',
      transparent: true,
      opacity: 0.74,
      side: THREE.DoubleSide,
      depthWrite: false,
      fog: true,
    });
    const corregidorGeo = createVolcanicRidgeGeometry(
      260,
      36,
      (t) => {
        const env = Math.sin(t * Math.PI);
        const topside = Math.exp(-Math.pow((t - 0.36) / 0.18, 2)) * 31;
        const tail = Math.exp(-Math.pow((t - 0.68) / 0.22, 2)) * 13;
        return Math.max(0, (topside + tail + Math.sin(t * 19) * 1.6) * env);
      },
      10,
    );
    const corregidorMesh = new THREE.Mesh(corregidorGeo, corregidorMat);
    corregidorMesh.position.set(-600, -2, 275);
    this.mountainsGroup.add(corregidorMesh);
    this.mountainLayers.push({ mat: corregidorMat, mistBlend: 0.58 });

    scene.add(this.mountainsGroup);

    // Primary Sun / Moon Key Light
    this.sunLight = new THREE.DirectionalLight('#ffd19c', 2.65);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 420;
    const d = 140;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.00035;
    this.sunLight.shadow.normalBias = 0.035;
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    // Opposing Cool Coastal Teal Rim/Fill Light (prevents crushed black shadow sides)
    this.rimLight = new THREE.DirectionalLight('#5ec2be', 0.95);
    scene.add(this.rimLight);
    scene.add(this.rimLight.target);

    this.hemiLight = new THREE.HemisphereLight('#f5c9a8', '#7a6f63', 1.4);
    scene.add(this.hemiLight);

    this.fog = new THREE.FogExp2('#eab995', 0.00105);
    scene.fog = this.fog;

    // Richer Monsoon Rain Streaks (varied length & wind-slanted sheets)
    this.rainPositions = new Float32Array(this.rainCount * 6);
    this.rainSpeeds = new Float32Array(this.rainCount);
    this.rainLengths = new Float32Array(this.rainCount);
    for (let i = 0; i < this.rainCount; i++) {
      const rx = (Math.random() - 0.5) * 104;
      const ry = Math.random() * 54;
      const rz = (Math.random() - 0.5) * 104;
      const len = 1.8 + Math.random() * 1.9;
      this.rainLengths[i] = len;
      this.rainSpeeds[i] = 34 + Math.random() * 18;
      const idx = i * 6;
      this.rainPositions[idx] = rx;
      this.rainPositions[idx + 1] = ry;
      this.rainPositions[idx + 2] = rz;
      this.rainPositions[idx + 3] = rx - len * 0.16;
      this.rainPositions[idx + 4] = ry - len;
      this.rainPositions[idx + 5] = rz + len * 0.07;
    }

    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    const rainMat = new THREE.LineBasicMaterial({
      color: '#dceefa',
      transparent: true,
      opacity: 0.46,
      depthWrite: false,
    });
    this.rainPoints = new THREE.LineSegments(rainGeo, rainMat);
    this.rainPoints.frustumCulled = false;
    this.rainPoints.visible = false;
    scene.add(this.rainPoints);
  }

  private paintEquirectangularSky(state: AtmosphereState): void {
    const key = [
      state.zenithColor,
      state.midSkyColor,
      state.horizonColor,
      Math.round(state.nightFactor * 12),
      Math.round(state.sunsetFactor * 12),
      Math.round(state.rainIntensity * 12),
      Math.round(state.sunDirection.x * 16),
      Math.round(state.sunDirection.y * 16),
    ].join('|');
    if (key === this.lastSkyKey) return;
    this.lastSkyKey = key;

    const ctx = this.skyCtx;
    const W = this.skyCanvas.width;
    const H = this.skyCanvas.height;

    // Seamless horizontal wrap helper so clouds & sun bloom never show a seam at x = 0 / W
    const drawWrapped = (cx: number, pad: number, drawAt: (x: number) => void) => {
      drawAt(cx);
      if (cx - pad < 0) drawAt(cx + W);
      if (cx + pad > W) drawAt(cx - W);
    };

    // Exact equirectangular position of the sun matching Three.js SphereGeometry UV mapping
    const sunDir = state.sunDirection;
    const sunU = (((Math.atan2(sunDir.z, -sunDir.x) / (Math.PI * 2)) % 1) + 1) % 1;
    const sunTheta = Math.acos(Math.max(-1, Math.min(1, sunDir.y)));
    const sunX = sunU * W;
    const sunY = (sunTheta / Math.PI) * H;

    // 1. Multi-stop painterly atmospheric vertical sky gradient + reflected coastal lower hemisphere
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    const upperSky = lerpHex(state.zenithColor, state.midSkyColor, 0.42);
    const lowerBand = lerpHex(state.midSkyColor, state.horizonColor, 0.58);
    const seaBounce = lerpHex(state.horizonColor, state.hemiGroundColor, 0.42);
    grad.addColorStop(0.0, state.zenithColor);
    grad.addColorStop(0.18, upperSky);
    grad.addColorStop(0.34, state.midSkyColor);
    grad.addColorStop(0.45, lowerBand);
    grad.addColorStop(0.5, state.horizonColor);
    grad.addColorStop(0.54, seaBounce);
    grad.addColorStop(1.0, state.hemiGroundColor);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // 2. Azimuthal Sun-Side Atmospheric Glow & Soft Crepuscular God-Ray Fan over Manila Bay
    const sunGlowStrength = (1 - state.nightFactor * 0.92) * (1 - state.rainIntensity * 0.68);
    if (sunGlowStrength > 0.04 && sunDir.y > -0.22) {
      const glowRadius = 210 + state.sunsetFactor * 115;
      const coreHex = state.sunsetFactor > 0.2 ? '#ffd28c' : '#fff7e0';
      const midHex = state.sunsetFactor > 0.2 ? '#e98b74' : '#f3ebdc';

      drawWrapped(sunX, glowRadius, (gx) => {
        const sg = ctx.createRadialGradient(gx, sunY, 6, gx, sunY, glowRadius);
        sg.addColorStop(0.0, rgbaFromHex(coreHex, 0.68 * sunGlowStrength));
        sg.addColorStop(0.28, rgbaFromHex(midHex, 0.36 * sunGlowStrength));
        sg.addColorStop(0.65, rgbaFromHex(state.horizonColor, 0.14 * sunGlowStrength));
        sg.addColorStop(1.0, 'rgba(255, 200, 150, 0)');
        ctx.fillStyle = sg;
        ctx.fillRect(gx - glowRadius, Math.max(0, sunY - glowRadius), glowRadius * 2, glowRadius * 2);

        // Soft painted crepuscular god-rays fanning upward into the tropical sky
        if (state.sunsetFactor > 0.12) {
          const rayAlpha = (0.14 + state.sunsetFactor * 0.18) * sunGlowStrength;
          ctx.save();
          ctx.translate(gx, sunY);
          const angles = [-2.55, -2.18, -1.86, -1.52, -1.16, -0.82, -0.45];
          for (let i = 0; i < angles.length; i++) {
            const ang = angles[i];
            const rLen = 170 + (i % 3) * 55;
            const spread = 0.075 + (i % 2) * 0.035;
            ctx.save();
            ctx.rotate(ang);
            const rg = ctx.createLinearGradient(0, 0, rLen, 0);
            rg.addColorStop(0.0, rgbaFromHex('#ffdfa3', rayAlpha));
            rg.addColorStop(0.55, rgbaFromHex('#f09d78', rayAlpha * 0.42));
            rg.addColorStop(1.0, 'rgba(240, 157, 120, 0)');
            ctx.fillStyle = rg;
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(rLen, -rLen * spread);
            ctx.lineTo(rLen, rLen * spread);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
          }
          ctx.restore();
        }
      });
    }

    // 3. Night Stars & Subtle Manila City Horizon Glow
    if (state.nightFactor > 0.38) {
      let s = 9001;
      const rand = () => {
        s = (s * 16807) % 2147483647;
        return (s - 1) / 2147483646;
      };
      const starVis = clamp01((state.nightFactor - 0.38) / 0.5) * (1 - state.rainIntensity * 0.78);
      if (starVis > 0.02) {
        for (let i = 0; i < 280; i++) {
          const x = rand() * W;
          const y = rand() * H * 0.43;
          const mag = rand();
          const sz = 0.7 + mag * 1.9;
          const tint = mag > 0.82 ? '#ffe5b8' : mag > 0.5 ? '#f5faff' : '#bdd8ff';
          ctx.fillStyle = rgbaFromHex(tint, starVis * (0.35 + mag * 0.65));
          ctx.fillRect(x, y, sz, sz);
        }
      }

      // Warm distant Manila coastal skyline glow along eastern/horizon band at night
      const cityGlow = ctx.createLinearGradient(0, H * 0.43, 0, H * 0.52);
      cityGlow.addColorStop(0, 'rgba(216, 168, 85, 0)');
      cityGlow.addColorStop(0.65, rgbaFromHex('#d89c62', 0.16 * state.nightFactor));
      cityGlow.addColorStop(1, 'rgba(216, 168, 85, 0)');
      ctx.fillStyle = cityGlow;
      ctx.fillRect(0, H * 0.43, W, H * 0.09);
    }

    // 4. Layer 1: High Wispy Tropical Cirrus Streaks (painterly brush sweeps)
    let cs = 2026;
    const crand = () => {
      cs = (cs * 16807) % 2147483647;
      return (cs - 1) / 2147483646;
    };

    const cirrusBase = lerpHex(
      lerpHex('#faf5ea', '#f7b48a', state.sunsetFactor * 0.92),
      '#465b70',
      clamp01(state.nightFactor * 0.72 + state.rainIntensity * 0.55),
    );
    const cirrusOpacity = (0.16 + state.sunsetFactor * 0.14) * (1 - state.nightFactor * 0.55) * (1 - state.rainIntensity * 0.4);
    if (cirrusOpacity > 0.02) {
      for (let i = 0; i < 24; i++) {
        const cx = crand() * W;
        const cy = H * (0.14 + crand() * 0.14);
        const rx = 55 + crand() * 115;
        const ry = 3.5 + crand() * 6.5;
        const tilt = (crand() - 0.5) * 0.14;
        drawWrapped(cx, rx * 1.2, (wx) => {
          ctx.save();
          ctx.translate(wx, cy);
          ctx.rotate(tilt);
          ctx.globalAlpha = cirrusOpacity * (0.55 + crand() * 0.45);
          ctx.fillStyle = cirrusBase;
          ctx.beginPath();
          ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
          ctx.ellipse(rx * 0.35, -ry * 0.3, rx * 0.58, ry * 0.65, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        });
      }
    }

    // 5. Layer 2: Mid-Altitude Sculpted Painterly Tropical Cumulus Banks
    const cloudShadow = lerpHex(
      lerpHex('#5e859c', '#4c4666', state.sunsetFactor * 0.9),
      '#1e2c3c',
      clamp01(state.nightFactor * 0.74 + state.rainIntensity * 0.65),
    );
    const cloudUnderlit = lerpHex(
      lerpHex('#e4d2bc', '#f0825d', state.sunsetFactor * 0.96),
      '#344659',
      clamp01(state.nightFactor * 0.75 + state.rainIntensity * 0.65),
    );
    const cloudSunlitTop = lerpHex(
      lerpHex('#fbf4e6', '#ffcb7d', state.sunsetFactor * 0.88),
      '#465a70',
      clamp01(state.nightFactor * 0.78 + state.rainIntensity * 0.58),
    );

    const bankOpacity = 0.38 + (1 - state.nightFactor * 0.48) * 0.38 + state.rainIntensity * 0.24;
    const bankCount = 44;
    for (let i = 0; i < bankCount; i++) {
      const cx = crand() * W;
      const cy = H * (0.25 + crand() * 0.17);
      const rx = 44 + crand() * 98;
      const ry = 13 + crand() * 23;

      // Clouds closer to the sun azimuth get richer glowing coral-gold rim undersides
      const dAz = Math.abs(((cx - sunX + W * 1.5) % W) - W * 0.5) / (W * 0.5);
      const sunProximity = clamp01(1 - dAz * 1.45) * (1 - state.nightFactor * 0.85) * (1 - state.rainIntensity * 0.58);
      const localUnder = lerpHex(cloudUnderlit, '#ffa65e', sunProximity * state.sunsetFactor * 0.85);
      const localTop = lerpHex(cloudSunlitTop, '#ffebc2', sunProximity * 0.52);

      drawWrapped(cx, rx * 1.35, (wx) => {
        ctx.save();
        // Deeper coastal-violet/slate shaded cumulus base for crisp depth
        ctx.globalAlpha = bankOpacity * 0.82;
        ctx.fillStyle = cloudShadow;
        ctx.beginPath();
        ctx.ellipse(wx, cy + ry * 0.34, rx * 1.06, ry * 0.74, 0, 0, Math.PI * 2);
        ctx.fill();

        // Luminous coral-gold backlit cloud underside
        ctx.globalAlpha = bankOpacity * (0.68 + sunProximity * 0.3);
        ctx.fillStyle = localUnder;
        ctx.beginPath();
        ctx.ellipse(wx - rx * 0.14, cy + ry * 0.15, rx * 0.88, ry * 0.66, 0, 0, Math.PI * 2);
        ctx.ellipse(wx + rx * 0.22, cy + ry * 0.2, rx * 0.7, ry * 0.58, 0, 0, Math.PI * 2);
        ctx.fill();

        // Billowy sunlit top puffs
        ctx.globalAlpha = bankOpacity * 0.94;
        ctx.fillStyle = localTop;
        ctx.beginPath();
        ctx.ellipse(wx - rx * 0.32, cy - ry * 0.14, rx * 0.54, ry * 0.82, 0, 0, Math.PI * 2);
        ctx.ellipse(wx + rx * 0.04, cy - ry * 0.35, rx * 0.52, ry * 0.98, 0, 0, Math.PI * 2);
        ctx.ellipse(wx + rx * 0.34, cy - ry * 0.08, rx * 0.48, ry * 0.76, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });
    }

    // 6. Layer 3: Moody Monsoon Storm Deck (only when rain builds)
    if (state.rainIntensity > 0.22) {
      const stormAlpha = clamp01((state.rainIntensity - 0.22) / 0.78) * 0.62;
      for (let i = 0; i < 26; i++) {
        const cx = crand() * W;
        const cy = H * (0.19 + crand() * 0.23);
        const rx = 80 + crand() * 130;
        const ry = 18 + crand() * 28;
        drawWrapped(cx, rx * 1.2, (wx) => {
          ctx.save();
          ctx.globalAlpha = stormAlpha * (0.55 + crand() * 0.45);
          ctx.fillStyle = i % 3 === 0 ? '#3a4e60' : '#263747';
          ctx.beginPath();
          ctx.ellipse(wx, cy, rx, ry, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        });
      }
    }

    // 7. Distant Low Horizon Cloud Shelf & Manila Bay Atmospheric Mist Strip
    const hGlow = ctx.createLinearGradient(0, H * 0.41, 0, H * 0.54);
    const mistHex =
      state.sunsetFactor > 0.25
        ? '#f5b281'
        : state.rainIntensity > 0.4
          ? '#7992a4'
          : '#f3ebdc';
    const mistAlpha = state.nightFactor > 0.6 ? 0.14 : state.sunsetFactor > 0.25 ? 0.36 : 0.24;
    hGlow.addColorStop(0, rgbaFromHex(mistHex, 0));
    hGlow.addColorStop(0.55, rgbaFromHex(mistHex, mistAlpha));
    hGlow.addColorStop(1, rgbaFromHex(mistHex, 0));
    ctx.fillStyle = hGlow;
    ctx.fillRect(0, H * 0.41, W, H * 0.13);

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

    // Realistic double-pulse tropical monsoon lightning
    if (state.rainIntensity > 0.65) {
      this.lightningTimer -= dt;
      if (this.lightningTimer <= 0) {
        this.lightningTimer = 5.5 + Math.random() * 8.5;
        this.lightningAge = 0;
        this.thunderPulse = true;
      }
    }
    this.lightningAge += dt;
    if (this.lightningAge < 0.42) {
      const p1 = Math.exp(-Math.pow((this.lightningAge - 0.04) / 0.045, 2));
      const p2 = Math.exp(-Math.pow((this.lightningAge - 0.19) / 0.065, 2)) * 0.72;
      this.lightningFlash = clamp01(Math.max(p1, p2));
    } else {
      this.lightningFlash = 0;
    }

    this.paintEquirectangularSky(state);
    this.scene.background = new THREE.Color(state.horizonColor);
    this.scene.environmentIntensity = state.envIntensity + this.lightningFlash * 0.75;
    this.skyMesh.position.copy(cameraPos);

    // Aerial-perspective tinting for layered Bataan / Corregidor mountain silhouettes
    const baseMountainDeep = lerpHex('#33475c', '#18243a', state.nightFactor);
    const sunsetMountainTint = lerpHex(baseMountainDeep, '#6b556a', state.sunsetFactor * 0.65);
    for (const layer of this.mountainLayers) {
      const blended = lerpHex(
        sunsetMountainTint,
        state.horizonColor,
        clamp01(layer.mistBlend * (0.65 + state.rainIntensity * 0.25)),
      );
      layer.mat.color.set(blended);
    }

    const sunDir = new THREE.Vector3(
      state.sunDirection.x,
      state.sunDirection.y,
      state.sunDirection.z,
    ).normalize();
    this.sunDisc.position.copy(cameraPos).addScaledVector(sunDir, 720);
    this.sunHalo.position.copy(this.sunDisc.position);
    this.sunGodRays.position.copy(this.sunDisc.position);

    const sunFade = clamp01((state.sunDirection.y + 0.12) / 0.18) * (1 - clamp01((state.rainIntensity - 0.45) / 0.45));
    const showSun = sunFade > 0.02;
    this.sunDisc.visible = showSun;
    this.sunHalo.visible = showSun;
    this.sunGodRays.visible = showSun;

    if (showSun) {
      (this.sunDisc.material as THREE.MeshBasicMaterial).color.set(
        state.sunsetFactor > 0.25 ? '#ffe09c' : '#fff9e6',
      );
      const haloMat = this.sunHalo.material as THREE.SpriteMaterial;
      haloMat.color.set(state.sunsetFactor > 0.25 ? '#ffab66' : '#ffe8a8');
      haloMat.opacity = (0.58 + state.sunsetFactor * 0.3) * sunFade;
      const haloScale = 148 + state.sunsetFactor * 54;
      this.sunHalo.scale.set(haloScale, haloScale, 1);

      const raysMat = this.sunGodRays.material as THREE.SpriteMaterial;
      raysMat.color.set(state.sunsetFactor > 0.25 ? '#f29572' : '#f7e0a8');
      raysMat.opacity = (0.22 + state.sunsetFactor * 0.42) * sunFade;
      const raysScale = 310 + state.sunsetFactor * 115;
      this.sunGodRays.scale.set(raysScale, raysScale, 1);
    }

    // Primary Key Light
    const lightDir =
      state.nightFactor > 0.8
        ? new THREE.Vector3(0.45, 0.72, -0.35).normalize()
        : new THREE.Vector3(sunDir.x, Math.max(0.28, sunDir.y), sunDir.z).normalize();

    this.sunLight.position.copy(focusPos).addScaledVector(lightDir, 150);
    this.sunLight.target.position.copy(focusPos);
    this.sunLight.color.set(state.sunColor);
    if (this.lightningFlash > 0.05) {
      this.sunLight.color.lerp(new THREE.Color('#dbeafe'), this.lightningFlash * 0.88);
    }
    this.sunLight.intensity = state.sunIntensity + this.lightningFlash * 4.4;

    // Opposing Cool Coastal Teal Rim/Fill Light for concept-art shadow clarity
    this.rimLight.position
      .copy(focusPos)
      .add(new THREE.Vector3(-lightDir.x * 115, 72, -lightDir.z * 115));
    this.rimLight.target.position.copy(focusPos);
    this.rimLight.color.set(state.rimColor);
    this.rimLight.intensity = state.rimIntensity + this.lightningFlash * 1.1;

    this.hemiLight.color.set(state.hemiSkyColor);
    this.hemiLight.groundColor.set(state.hemiGroundColor);
    this.hemiLight.intensity = state.hemiIntensity + this.lightningFlash * 1.45;

    this.fog.color.set(state.fogColor);
    if (this.lightningFlash > 0.05) {
      this.fog.color.lerp(new THREE.Color('#bfd8ee'), this.lightningFlash * 0.35);
    }
    this.fog.density = state.fogDensity;

    // Richer wind-slanted monsoon rain streaks
    this.rainPoints.visible = state.rainIntensity > 0.04;
    if (this.rainPoints.visible) {
      const mat = this.rainPoints.material as THREE.LineBasicMaterial;
      mat.opacity = Math.min(0.74, state.rainIntensity * 0.7 + this.lightningFlash * 0.2);
      mat.color
        .set(lerpHex('#d8eef8', '#f5d2b5', state.sunsetFactor * 0.45))
        .lerp(new THREE.Color('#ffffff'), this.lightningFlash * 0.7);
      this.rainPoints.position.set(cameraPos.x, cameraPos.y - 16, cameraPos.z);

      const windX = -(4.8 + state.rainIntensity * 3.4);
      const posAttr = this.rainPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < this.rainCount; i++) {
        const idx = i * 6;
        const speed = this.rainSpeeds[i] * (0.68 + state.rainIntensity * 0.56);
        this.rainPositions[idx + 1] -= speed * dt;
        this.rainPositions[idx + 4] -= speed * dt;
        this.rainPositions[idx] += windX * dt;
        this.rainPositions[idx + 3] += windX * dt;

        if (this.rainPositions[idx + 1] < -10) {
          const rx = (Math.random() - 0.5) * 104;
          const ry = 40 + Math.random() * 16;
          const rz = (Math.random() - 0.5) * 104;
          const rLen = this.rainLengths[i] * (0.85 + state.rainIntensity * 0.35);
          this.rainPositions[idx] = rx;
          this.rainPositions[idx + 1] = ry;
          this.rainPositions[idx + 2] = rz;
          this.rainPositions[idx + 3] = rx - rLen * 0.17;
          this.rainPositions[idx + 4] = ry - rLen;
          this.rainPositions[idx + 5] = rz + rLen * 0.07;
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
    this.sunHaloTex.dispose();
    (this.sunHalo.material as THREE.Material).dispose();
    this.sunRaysTex.dispose();
    (this.sunGodRays.material as THREE.Material).dispose();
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
