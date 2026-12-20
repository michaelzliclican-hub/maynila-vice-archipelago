import * as THREE from 'three';
import { PMREMGenerator as WebGPUPMREMGenerator, WebGPURenderer } from 'three/webgpu';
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

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function ensureSpriteNormals(sprite: THREE.Sprite): void {
  const geo = sprite.geometry;
  if (!geo.hasAttribute('normal')) {
    const pos = geo.getAttribute('position');
    if (pos && pos.count > 0) {
      const normals = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        normals[i * 3 + 2] = 1;
      }
      geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    }
  }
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
 * Physically grounded deterministic atmosphere state tuned to photographic
 * Los Santos / Metro Manila lighting (blazing tropical noon, golden-amber
 * Manila Bay sunset, brooding monsoon storm, deep urban neon night).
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

  // Photographic tropical daylight Rayleigh cobalt -> deep Metro Manila night indigo
  let zenith = lerpHex('#12487e', '#081124', nightFactor);
  let midSky = lerpHex('#3d7db5', '#13233f', nightFactor);
  let horizon = lerpHex('#bdd2e2', '#263650', nightFactor);
  let fog = lerpHex('#b6cad9', '#141e30', nightFactor);
  let sunColor = lerpHex('#fff6e5', '#96baf0', nightFactor);

  // Authentic Manila Bay golden-amber / deep-indigo photographic sunset (zero pastel!)
  zenith = lerpHex(zenith, '#142544', sunsetFactor * 0.88);
  midSky = lerpHex(midSky, '#7d4d58', sunsetFactor * 0.84);
  horizon = lerpHex(horizon, '#e5924c', sunsetFactor * 0.94);
  fog = lerpHex(fog, '#b57b5b', sunsetFactor * 0.72);
  sunColor = lerpHex(sunColor, '#ffad5e', sunsetFactor * 0.95);

  // Brooding Philippine habagat monsoon overcast (dramatic dark slate storm deck)
  if (rainIntensity > 0) {
    zenith = lerpHex(zenith, '#17222d', rainIntensity * 0.86);
    midSky = lerpHex(midSky, '#2c3a48', rainIntensity * 0.82);
    horizon = lerpHex(horizon, '#546778', rainIntensity * 0.78);
    fog = lerpHex(fog, '#3f505e', rainIntensity * 0.82);
    sunColor = lerpHex(sunColor, '#a4bcd0', rainIntensity * 0.72);
  }

  // Crisp photographic key-to-fill lighting ratios (lifted night urban bounce avoids crushing dark cars)
  const sunIntensity =
    lerp(2.85, 0.68, nightFactor) * (1 - rainIntensity * 0.44) + sunsetFactor * 0.45;
  const rimIntensity =
    lerp(0.68, 0.64, nightFactor) * (1 - rainIntensity * 0.2) + sunsetFactor * 0.24;
  const hemiIntensity =
    lerp(0.96, 0.72, nightFactor) * (1 - rainIntensity * 0.14) + sunsetFactor * 0.14;
  const envIntensity =
    lerp(1.12, 0.86, nightFactor) * (1 - rainIntensity * 0.1) + sunsetFactor * 0.18;
  // Crisp low atmospheric haze in clear weather so skyline & Bataan stay sharp, thickens in monsoon
  const fogDensity =
    0.00048 + rainIntensity * 0.00168 + nightFactor * 0.00044 + sunsetFactor * 0.00014;

  const rimDay = lerpHex('#5685a8', '#527ba8', sunsetFactor * 0.65);
  const rimColor = lerpHex(rimDay, '#6e9de3', nightFactor * 0.75);

  const hemiGroundDay = lerpHex('#4c4740', '#5a4437', sunsetFactor * 0.62);
  const hemiGroundColor = lerpHex(hemiGroundDay, '#2d3444', nightFactor);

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
    hemiSkyColor: lerpHex(midSky, '#4e73a6', nightFactor * 0.52),
    hemiGroundColor,
    hemiIntensity,
    envIntensity,
    rainIntensity,
  };
}

/**
 * Generates a physically tapered Mie solar aureole & subtle diffraction flare texture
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
      grad.addColorStop(0.0, 'rgba(255, 244, 218, 0.56)');
      grad.addColorStop(0.16, 'rgba(255, 198, 130, 0.28)');
      grad.addColorStop(0.42, 'rgba(225, 134, 78, 0.10)');
      grad.addColorStop(0.75, 'rgba(180, 110, 62, 0.025)');
      grad.addColorStop(1.0, 'rgba(180, 110, 62, 0)');
    } else {
      grad.addColorStop(0.0, 'rgba(255, 252, 240, 0.96)');
      grad.addColorStop(0.18, 'rgba(255, 224, 168, 0.62)');
      grad.addColorStop(0.48, 'rgba(245, 158, 92, 0.18)');
      grad.addColorStop(0.82, 'rgba(215, 122, 68, 0.03)');
      grad.addColorStop(1.0, 'rgba(215, 122, 68, 0)');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    if (withRays) {
      ctx.save();
      ctx.translate(c, c);
      const rayCount = 10;
      for (let i = 0; i < rayCount; i++) {
        const angle = (i / rayCount) * Math.PI * 2 + (i % 2) * 0.14;
        const rayLen = c * (i % 2 === 0 ? 0.92 : 0.68);
        const rayWidth = i % 2 === 0 ? 0.08 : 0.05;
        ctx.save();
        ctx.rotate(angle);
        const rg = ctx.createLinearGradient(0, 0, rayLen, 0);
        rg.addColorStop(0.0, 'rgba(255, 232, 188, 0.18)');
        rg.addColorStop(0.45, 'rgba(242, 174, 108, 0.06)');
        rg.addColorStop(1.0, 'rgba(242, 150, 90, 0)');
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
 * Generates a slim, crisp horizontal golden anamorphic lens streak texture (zero hard edges).
 */
function createAnamorphicStreakTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    const cx = w * 0.5;
    const cy = h * 0.5;

    // Sleek feathered golden horizontal halo band
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, (h * 0.14) / (w * 0.49));
    const wide = ctx.createRadialGradient(0, 0, 0, 0, 0, w * 0.49);
    wide.addColorStop(0.0, 'rgba(255, 224, 158, 0.72)');
    wide.addColorStop(0.18, 'rgba(255, 184, 98, 0.36)');
    wide.addColorStop(0.5, 'rgba(235, 134, 62, 0.11)');
    wide.addColorStop(0.82, 'rgba(210, 110, 48, 0.02)');
    wide.addColorStop(1.0, 'rgba(210, 110, 48, 0)');
    ctx.fillStyle = wide;
    ctx.beginPath();
    ctx.arc(0, 0, w * 0.49, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Razor-crisp central golden anamorphic filament across the sun disc
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, (h * 0.042) / (w * 0.46));
    const core = ctx.createRadialGradient(0, 0, 0, 0, 0, w * 0.46);
    core.addColorStop(0.0, 'rgba(255, 242, 206, 0.94)');
    core.addColorStop(0.24, 'rgba(255, 204, 124, 0.52)');
    core.addColorStop(0.62, 'rgba(242, 152, 74, 0.14)');
    core.addColorStop(1.0, 'rgba(242, 152, 74, 0)');
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(0, 0, w * 0.46, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates soft hexagonal or circular optical lens-flare ghost textures.
 */
function createOpticalGhostTexture(kind: 'hex' | 'ring' | 'chromaHex'): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const c = size * 0.5;

    if (kind === 'ring') {
      const grad = ctx.createRadialGradient(c, c, c * 0.15, c, c, c * 0.96);
      grad.addColorStop(0.0, 'rgba(255, 218, 168, 0.04)');
      grad.addColorStop(0.55, 'rgba(255, 198, 140, 0.14)');
      grad.addColorStop(0.74, 'rgba(255, 184, 122, 0.48)');
      grad.addColorStop(0.86, 'rgba(242, 148, 92, 0.18)');
      grad.addColorStop(1.0, 'rgba(242, 148, 92, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
    } else {
      // Soft 6-blade cinema aperture polygon built with layered feathered passes
      const drawHex = (radius: number, fillStyle: CanvasGradient | string) => {
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const ang = (i / 6) * Math.PI * 2 + Math.PI / 6;
          const px = c + Math.cos(ang) * radius;
          const py = c + Math.sin(ang) * radius;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fillStyle = fillStyle;
        ctx.fill();
      };

      // Subtle outer dispersion halo
      const halo = ctx.createRadialGradient(c, c, c * 0.25, c, c, c * 0.95);
      if (kind === 'chromaHex') {
        halo.addColorStop(0.0, 'rgba(255, 234, 186, 0.16)');
        halo.addColorStop(0.62, 'rgba(255, 196, 126, 0.26)');
        halo.addColorStop(0.8, 'rgba(164, 214, 240, 0.20)');
        halo.addColorStop(1.0, 'rgba(164, 214, 240, 0)');
      } else {
        halo.addColorStop(0.0, 'rgba(255, 232, 184, 0.22)');
        halo.addColorStop(0.65, 'rgba(255, 188, 118, 0.28)');
        halo.addColorStop(0.88, 'rgba(245, 152, 86, 0.08)');
        halo.addColorStop(1.0, 'rgba(245, 152, 86, 0)');
      }
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, size, size);

      // Feathered hexagonal aperture body
      const hexGrad = ctx.createRadialGradient(c, c, 0, c, c, c * 0.78);
      hexGrad.addColorStop(0.0, 'rgba(255, 242, 208, 0.34)');
      hexGrad.addColorStop(0.62, 'rgba(255, 212, 148, 0.24)');
      hexGrad.addColorStop(0.88, 'rgba(255, 188, 122, 0.38)');
      hexGrad.addColorStop(1.0, 'rgba(255, 174, 108, 0)');
      drawHex(c * 0.78, hexGrad);
      drawHex(c * 0.66, 'rgba(255, 232, 188, 0.12)');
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
    const arcX = Math.pow((t - 0.5) * 2, 2) * 78;
    positions.push(arcX, h, z);
    positions.push(arcX + thickness, -10, z);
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

type AnyRenderer = WebGPURenderer | THREE.WebGLRenderer;

type PmremGeneratorLike = {
  fromEquirectangular?: (texture: THREE.Texture) => THREE.RenderTarget;
  dispose: () => void;
};

export class AtmosphereSystem {
  public readonly sunLight: THREE.DirectionalLight;
  public readonly rimLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly fog: THREE.FogExp2;
  private readonly scene: THREE.Scene;
  private readonly pmremGenerator: PmremGeneratorLike | null = null;
  private pmremRT: THREE.RenderTarget | null = null;
  private readonly skyMesh: THREE.Mesh;
  private readonly skyCanvas: HTMLCanvasElement;
  private readonly skyCtx: CanvasRenderingContext2D;
  private readonly skyTexture: THREE.CanvasTexture;
  private readonly sunDisc: THREE.Mesh;
  private readonly sunHalo: THREE.Sprite;
  private readonly sunGodRays: THREE.Sprite;
  private readonly sunHaloTex: THREE.CanvasTexture;
  private readonly sunRaysTex: THREE.CanvasTexture;
  private readonly flareStreakTex: THREE.CanvasTexture;
  private readonly flareStreak: THREE.Sprite;
  private readonly flareGhostTextures: THREE.CanvasTexture[] = [];
  private readonly flareGhosts: Array<{
    sprite: THREE.Sprite;
    axisT: number;
    baseScale: number;
    baseOpacity: number;
    sunsetColor: string;
    dayColor: string;
  }> = [];
  private externalShadowCascades = false;
  private lensFlareEnabled = true;
  private cloudOffsetX = 0;
  private cloudOffsetZ = 0;
  private cloudShadowStrength = 0.85;
  private readonly currentSunLightDir = new THREE.Vector3(-0.92, 0.34, 0.24).normalize();
  private readonly currentSunColor = new THREE.Color('#ffb468');
  private currentSunIntensity = 2.85;
  private readonly tmpCamForward = new THREE.Vector3(0, 0, -1);
  private readonly tmpPlaneCenter = new THREE.Vector3();
  private readonly tmpSunOnPlane = new THREE.Vector3();
  private readonly tmpGhostAxis = new THREE.Vector3();
  private readonly mountainsGroup: THREE.Group;
  private readonly mountainLayers: Array<{ mat: THREE.MeshBasicMaterial; mistBlend: number }> = [];
  private readonly rainPoints: THREE.LineSegments;
  private readonly rainCount = 1500;
  private readonly rainPositions: Float32Array;
  private readonly rainSpeeds: Float32Array;
  private readonly rainLengths: Float32Array;
  private lightningTimer = 5.5;
  private lightningFlash = 0;
  private lightningAge = 10;
  private lastSkyKey = '';
  public thunderPulse = false;

  constructor(scene: THREE.Scene, renderer?: AnyRenderer) {
    this.scene = scene;

    // Initialize live PMREM generator matching the active renderer backend so PBR cars/glass/water
    // always receive accurate prefiltered roughness IBL across all weather/time switches!
    if (renderer) {
      try {
        if (renderer instanceof WebGPURenderer) {
          this.pmremGenerator = new WebGPUPMREMGenerator(renderer) as unknown as PmremGeneratorLike;
        } else {
          const glPmrem = new THREE.PMREMGenerator(renderer);
          glPmrem.compileEquirectangularShader();
          this.pmremGenerator = glPmrem;
        }
      } catch {
        this.pmremGenerator = null;
      }
    }

    // 2048x1024 high-res Rayleigh/Mie + golden-backlit volumetric cloud equirectangular sky
    this.skyCanvas = document.createElement('canvas');
    this.skyCanvas.width = 2048;
    this.skyCanvas.height = 1024;
    const ctx = this.skyCanvas.getContext('2d');
    if (!ctx) throw new Error('Could not initialize sky canvas context');
    this.skyCtx = ctx;
    this.skyTexture = new THREE.CanvasTexture(this.skyCanvas);
    this.skyTexture.colorSpace = THREE.SRGBColorSpace;
    this.skyTexture.mapping = THREE.EquirectangularReflectionMapping;
    this.skyTexture.minFilter = THREE.LinearMipmapLinearFilter;
    this.skyTexture.magFilter = THREE.LinearFilter;

    scene.environment = this.skyTexture;
    scene.environmentIntensity = 1.1;

    const skyGeo = new THREE.SphereGeometry(960, 48, 28);
    const skyMat = new THREE.MeshBasicMaterial({
      map: this.skyTexture,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.skyMesh = new THREE.Mesh(skyGeo, skyMat);
    scene.add(this.skyMesh);

    // Manila Bay photographic solar disc + Mie aureole + subtle crepuscular glare
    const sunGeo = new THREE.SphereGeometry(18, 20, 14);
    const sunMat = new THREE.MeshBasicMaterial({
      color: '#fff4d6',
      fog: false,
      depthWrite: false,
    });
    this.sunDisc = new THREE.Mesh(sunGeo, sunMat);
    scene.add(this.sunDisc);

    this.sunHaloTex = createSunGlowTexture(false);
    const haloMat = new THREE.SpriteMaterial({
      map: this.sunHaloTex,
      color: '#ffbc72',
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    this.sunHalo = new THREE.Sprite(haloMat);
    ensureSpriteNormals(this.sunHalo);
    this.sunHalo.scale.set(150, 150, 1);
    scene.add(this.sunHalo);

    this.sunRaysTex = createSunGlowTexture(true);
    const raysMat = new THREE.SpriteMaterial({
      map: this.sunRaysTex,
      color: '#eb965c',
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    this.sunGodRays = new THREE.Sprite(raysMat);
    ensureSpriteNormals(this.sunGodRays);
    this.sunGodRays.scale.set(320, 320, 1);
    scene.add(this.sunGodRays);

    // Subtle Golden Manila Bay Sunset Lens Flare Rig (anamorphic streak + 3 soft optical ghosts)
    this.flareStreakTex = createAnamorphicStreakTexture();
    const streakMat = new THREE.SpriteMaterial({
      map: this.flareStreakTex,
      color: '#ffab4c',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthTest: false,
      depthWrite: false,
      fog: false,
    });
    this.flareStreak = new THREE.Sprite(streakMat);
    ensureSpriteNormals(this.flareStreak);
    this.flareStreak.visible = false;
    this.flareStreak.frustumCulled = false;
    this.flareStreak.renderOrder = 38;
    scene.add(this.flareStreak);

    const ghostConfigs: Array<{
      kind: 'hex' | 'ring' | 'chromaHex';
      axisT: number;
      baseScale: number;
      baseOpacity: number;
      sunsetColor: string;
      dayColor: string;
    }> = [
      {
        kind: 'hex',
        axisT: 0.42,
        baseScale: 0.16,
        baseOpacity: 0.04,
        sunsetColor: '#e88b46',
        dayColor: '#e6c89c',
      },
      {
        kind: 'ring',
        axisT: -0.32,
        baseScale: 0.26,
        baseOpacity: 0.034,
        sunsetColor: '#d97646',
        dayColor: '#ddb89c',
      },
      {
        kind: 'chromaHex',
        axisT: -0.76,
        baseScale: 0.2,
        baseOpacity: 0.03,
        sunsetColor: '#e09650',
        dayColor: '#bcd6ec',
      },
    ];

    for (const cfg of ghostConfigs) {
      const tex = createOpticalGhostTexture(cfg.kind);
      this.flareGhostTextures.push(tex);
      const mat = new THREE.SpriteMaterial({
        map: tex,
        color: cfg.sunsetColor,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthTest: false,
        depthWrite: false,
        fog: false,
      });
      const sprite = new THREE.Sprite(mat);
      ensureSpriteNormals(sprite);
      sprite.visible = false;
      sprite.frustumCulled = false;
      sprite.renderOrder = 40;
      scene.add(sprite);
      this.flareGhosts.push({
        sprite,
        axisT: cfg.axisT,
        baseScale: cfg.baseScale,
        baseOpacity: cfg.baseOpacity,
        sunsetColor: cfg.sunsetColor,
        dayColor: cfg.dayColor,
      });
    }

    // Layered distant Bataan (Mt. Mariveles / Mt. Natib), coastal foothills & Corregidor silhouettes
    this.mountainsGroup = new THREE.Group();

    const farMat = new THREE.MeshBasicMaterial({
      color: '#5c6678',
      transparent: true,
      opacity: 0.62,
      side: THREE.DoubleSide,
      depthWrite: false,
      fog: true,
    });
    const farGeo = createVolcanicRidgeGeometry(
      1180,
      80,
      (t) => {
        const env = Math.sin(t * Math.PI);
        const mariveles = Math.exp(-Math.pow((t - 0.42) / 0.11, 2)) * 98;
        const natib = Math.exp(-Math.pow((t - 0.21) / 0.1, 2)) * 76;
        const southSpur = Math.exp(-Math.pow((t - 0.64) / 0.14, 2)) * 56;
        const undulation = Math.sin(t * 27) * 5.2 + Math.cos(t * 49) * 3.1 + Math.sin(t * 89) * 1.4;
        return Math.max(0, (mariveles + natib + southSpur + 12 + undulation) * Math.pow(env, 0.55));
      },
      18,
    );
    const farMesh = new THREE.Mesh(farGeo, farMat);
    farMesh.position.set(-745, -2, -30);
    this.mountainsGroup.add(farMesh);
    this.mountainLayers.push({ mat: farMat, mistBlend: 0.74 });

    const midMat = new THREE.MeshBasicMaterial({
      color: '#414f61',
      transparent: true,
      opacity: 0.8,
      side: THREE.DoubleSide,
      depthWrite: false,
      fog: true,
    });
    const midGeo = createVolcanicRidgeGeometry(
      960,
      72,
      (t) => {
        const env = Math.sin(t * Math.PI);
        const p1 = Math.exp(-Math.pow((t - 0.34) / 0.12, 2)) * 56;
        const p2 = Math.exp(-Math.pow((t - 0.54) / 0.11, 2)) * 46;
        const p3 = Math.exp(-Math.pow((t - 0.16) / 0.09, 2)) * 34;
        const detail = Math.sin(t * 33 + 1.2) * 3.6 + Math.cos(t * 59) * 2.1;
        return Math.max(0, (p1 + p2 + p3 + 7 + detail) * Math.pow(env, 0.65));
      },
      14,
    );
    const midMesh = new THREE.Mesh(midGeo, midMat);
    midMesh.position.set(-668, -2, -55);
    this.mountainsGroup.add(midMesh);
    this.mountainLayers.push({ mat: midMat, mistBlend: 0.52 });

    // Corregidor Island volcanic silhouette to the southwest of Manila Bay
    const corregidorMat = new THREE.MeshBasicMaterial({
      color: '#374657',
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
      fog: true,
    });
    const corregidorGeo = createVolcanicRidgeGeometry(
      270,
      40,
      (t) => {
        const env = Math.sin(t * Math.PI);
        const topside = Math.exp(-Math.pow((t - 0.36) / 0.18, 2)) * 32;
        const tail = Math.exp(-Math.pow((t - 0.68) / 0.22, 2)) * 13;
        return Math.max(0, (topside + tail + Math.sin(t * 21) * 1.8) * env);
      },
      10,
    );
    const corregidorMesh = new THREE.Mesh(corregidorGeo, corregidorMat);
    corregidorMesh.position.set(-605, -2, 275);
    this.mountainsGroup.add(corregidorMesh);
    this.mountainLayers.push({ mat: corregidorMat, mistBlend: 0.6 });

    scene.add(this.mountainsGroup);

    // Primary Sun / Moon Key Light — Ultra-crisp 4096x4096 soft shadow map
    this.sunLight = new THREE.DirectionalLight('#ffb468', 2.85);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(4096, 4096);
    this.sunLight.shadow.camera.near = 12;
    this.sunLight.shadow.camera.far = 420;
    const d = 128;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.00022;
    this.sunLight.shadow.normalBias = 0.025;
    this.sunLight.shadow.radius = 2.0;
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    // Opposing Cool Atmospheric Sky-Bounce Fill Light (subtle natural skylight shadow bounce)
    this.rimLight = new THREE.DirectionalLight('#527ba8', 0.72);
    scene.add(this.rimLight);
    scene.add(this.rimLight.target);

    this.hemiLight = new THREE.HemisphereLight('#8e5147', '#4c4740', 0.96);
    scene.add(this.hemiLight);

    this.fog = new THREE.FogExp2('#b57b5b', 0.00062);
    scene.fog = this.fog;

    // Fine, soft translucent silver-blue monsoon rain mist streaks (tapered via vertex colors)
    this.rainPositions = new Float32Array(this.rainCount * 6);
    const rainNormals = new Float32Array(this.rainCount * 6);
    const rainColors = new Float32Array(this.rainCount * 6);
    this.rainSpeeds = new Float32Array(this.rainCount);
    this.rainLengths = new Float32Array(this.rainCount);

    const sampleRainOffset = (): [number, number] => {
      // Keep a 5.5m near-camera clearance radius so giant stark sticks never cross the lens
      let rx = (Math.random() - 0.5) * 96;
      let rz = (Math.random() - 0.5) * 96;
      const d2 = rx * rx + rz * rz;
      if (d2 < 30.25) {
        const ang = Math.random() * Math.PI * 2;
        const rad = 6.0 + Math.random() * 14;
        rx = Math.cos(ang) * rad;
        rz = Math.sin(ang) * rad;
      }
      return [rx, rz];
    };

    for (let i = 0; i < this.rainCount; i++) {
      const [rx, rz] = sampleRainOffset();
      const ry = Math.random() * 52;
      const len = 1.05 + Math.random() * 1.15;
      this.rainLengths[i] = len;
      this.rainSpeeds[i] = 38 + Math.random() * 20;
      const idx = i * 6;
      this.rainPositions[idx] = rx;
      this.rainPositions[idx + 1] = ry;
      this.rainPositions[idx + 2] = rz;
      this.rainPositions[idx + 3] = rx - len * 0.14;
      this.rainPositions[idx + 4] = ry - len;
      this.rainPositions[idx + 5] = rz + len * 0.06;

      // Provide valid vertex normals so WebGPU MRT normalView never emits missing-normal warnings
      rainNormals[idx] = 0;
      rainNormals[idx + 1] = 1;
      rainNormals[idx + 2] = 0;
      rainNormals[idx + 3] = 0;
      rainNormals[idx + 4] = 1;
      rainNormals[idx + 5] = 0;

      // Soft tapered silver-blue streak: dim mist tail at top -> soft sheen at falling drop tip
      const depthFade = 0.45 + Math.random() * 0.55;
      rainColors[idx] = 0.08 * depthFade;
      rainColors[idx + 1] = 0.12 * depthFade;
      rainColors[idx + 2] = 0.17 * depthFade;
      rainColors[idx + 3] = 0.48 * depthFade;
      rainColors[idx + 4] = 0.62 * depthFade;
      rainColors[idx + 5] = 0.76 * depthFade;
    }

    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    rainGeo.setAttribute('normal', new THREE.BufferAttribute(rainNormals, 3));
    rainGeo.setAttribute('color', new THREE.BufferAttribute(rainColors, 3));
    const rainMat = new THREE.LineBasicMaterial({
      color: '#b5cfe6',
      vertexColors: true,
      transparent: true,
      opacity: 0.32,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.rainPoints = new THREE.LineSegments(rainGeo, rainMat);
    this.rainPoints.frustumCulled = false;
    this.rainPoints.visible = false;
    scene.add(this.rainPoints);
  }

  private refreshEnvironmentIBL(): void {
    if (!this.pmremGenerator?.fromEquirectangular) {
      this.scene.environment = this.skyTexture;
      return;
    }
    try {
      const nextRT = this.pmremGenerator.fromEquirectangular(this.skyTexture);
      const prevRT = this.pmremRT;
      this.pmremRT = nextRT;
      this.scene.environment = nextRT.texture;
      if (prevRT) prevRT.dispose();
    } catch {
      this.scene.environment = this.skyTexture;
    }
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

    // 1. Physically grounded Rayleigh vertical optical-depth sky ramp + dark ocean/ground lower hemisphere
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    const upperRayleigh = lerpHex(state.zenithColor, state.midSkyColor, 0.36);
    const lowerScatter = lerpHex(state.midSkyColor, state.horizonColor, 0.56);
    const marineHorizonBounce = lerpHex(state.horizonColor, state.hemiGroundColor, 0.55);
    const deepNadir = lerpHex(state.hemiGroundColor, '#0d131a', 0.55);

    grad.addColorStop(0.0, state.zenithColor);
    grad.addColorStop(0.16, upperRayleigh);
    grad.addColorStop(0.32, state.midSkyColor);
    grad.addColorStop(0.44, lowerScatter);
    grad.addColorStop(0.495, state.horizonColor);
    grad.addColorStop(0.525, marineHorizonBounce);
    grad.addColorStop(0.68, state.hemiGroundColor);
    grad.addColorStop(1.0, deepNadir);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // 2. Physically Tapered Mie Forward-Scattering Solar Aureole & Horizon Extinction Band
    const sunGlowStrength = (1 - state.nightFactor * 0.94) * (1 - state.rainIntensity * 0.72);
    if (sunGlowStrength > 0.03 && sunDir.y > -0.22) {
      const glowRadius = W * (0.22 + state.sunsetFactor * 0.14);
      const coreHex = state.sunsetFactor > 0.2 ? '#ffcf80' : '#fff8e8';
      const midHex = state.sunsetFactor > 0.2 ? '#df7a3c' : '#d6e4f0';
      const outerHex = state.sunsetFactor > 0.2 ? '#9c4e3e' : state.midSkyColor;

      drawWrapped(sunX, glowRadius, (gx) => {
        // Broad horizontal sunset scatter belt along Manila Bay horizon
        if (state.sunsetFactor > 0.15) {
          const beltW = glowRadius * 1.45;
          const beltH = H * 0.18;
          ctx.save();
          ctx.translate(gx, H * 0.49);
          ctx.scale(1, beltH / beltW);
          const bg = ctx.createRadialGradient(0, 0, W * 0.012, 0, 0, beltW);
          bg.addColorStop(0.0, rgbaFromHex('#ffaa55', 0.56 * state.sunsetFactor * sunGlowStrength));
          bg.addColorStop(0.45, rgbaFromHex('#c9643c', 0.24 * state.sunsetFactor * sunGlowStrength));
          bg.addColorStop(1.0, 'rgba(180, 90, 50, 0)');
          ctx.fillStyle = bg;
          ctx.fillRect(-beltW, -beltW, beltW * 2, beltW * 2);
          ctx.restore();
        }

        const sg = ctx.createRadialGradient(gx, sunY, W * 0.004, gx, sunY, glowRadius);
        sg.addColorStop(0.0, rgbaFromHex(coreHex, 0.76 * sunGlowStrength));
        sg.addColorStop(0.18, rgbaFromHex(midHex, 0.42 * sunGlowStrength));
        sg.addColorStop(0.52, rgbaFromHex(outerHex, 0.15 * sunGlowStrength));
        sg.addColorStop(1.0, 'rgba(200, 130, 80, 0)');
        ctx.fillStyle = sg;
        ctx.fillRect(
          gx - glowRadius,
          Math.max(0, sunY - glowRadius),
          glowRadius * 2,
          glowRadius * 2,
        );
      });
    }

    // 3. Photographic Night Sky (magnitude-distributed stars + warm amber Metro Manila urban light dome)
    if (state.nightFactor > 0.35) {
      let s = 9001;
      const rand = () => {
        s = (s * 16807) % 2147483647;
        return (s - 1) / 2147483646;
      };
      const starVis = clamp01((state.nightFactor - 0.35) / 0.5) * (1 - state.rainIntensity * 0.82);
      if (starVis > 0.02) {
        for (let i = 0; i < 420; i++) {
          const x = rand() * W;
          const y = rand() * H * 0.43;
          const mag = Math.pow(rand(), 2.2);
          const sz = 1.0 + mag * 2.4;
          const tint = mag > 0.72 ? '#ffe5bd' : mag > 0.35 ? '#eef5ff' : '#a8c6f0';
          ctx.fillStyle = rgbaFromHex(tint, starVis * (0.3 + mag * 0.7));
          ctx.fillRect(x, y, sz, sz);
        }
      }

      // Warm sodium-vapor & LED urban skyglow concentrated along the Metro Manila skyline
      const cityGlow = ctx.createLinearGradient(0, H * 0.38, 0, H * 0.51);
      cityGlow.addColorStop(0, 'rgba(204, 138, 72, 0)');
      cityGlow.addColorStop(0.68, rgbaFromHex('#c78346', 0.25 * state.nightFactor));
      cityGlow.addColorStop(1, 'rgba(204, 138, 72, 0)');
      ctx.fillStyle = cityGlow;
      ctx.fillRect(0, H * 0.38, W, H * 0.13);
    }

    // Soft radial volumetric cloud puff helper (zero hard cartoon ellipses)
    const drawSoftPuff = (
      x: number,
      y: number,
      rx: number,
      ry: number,
      hex: string,
      alpha: number,
    ) => {
      if (alpha <= 0.005 || rx <= 1 || ry <= 1) return;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(1, ry / rx);
      const rg = ctx.createRadialGradient(0, 0, rx * 0.1, 0, 0, rx);
      rg.addColorStop(0.0, rgbaFromHex(hex, alpha));
      rg.addColorStop(0.52, rgbaFromHex(hex, alpha * 0.72));
      rg.addColorStop(0.82, rgbaFromHex(hex, alpha * 0.24));
      rg.addColorStop(1.0, rgbaFromHex(hex, 0));
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    let cs = 2026;
    const crand = () => {
      cs = (cs * 16807) % 2147483647;
      return (cs - 1) / 2147483646;
    };

    // 4. Layer 1: High-Altitude Wispy Tropical Cirrus Filaments (including visible horizon band)
    const cirrusBase = lerpHex(
      lerpHex('#eef3f8', '#ffba73', state.sunsetFactor * 0.94),
      '#39495c',
      clamp01(state.nightFactor * 0.74 + state.rainIntensity * 0.6),
    );
    const cirrusOpacity =
      (0.24 + state.sunsetFactor * 0.2) *
      (1 - state.nightFactor * 0.58) *
      (1 - state.rainIntensity * 0.45);
    if (cirrusOpacity > 0.02) {
      for (let i = 0; i < 42; i++) {
        const cx = crand() * W;
        const cy = H * (0.2 + crand() * 0.23);
        const rx = W * (0.045 + crand() * 0.105);
        const ry = H * (0.006 + crand() * 0.012);
        const localA = cirrusOpacity * (0.5 + crand() * 0.5);
        drawWrapped(cx, rx * 1.25, (wx) => {
          drawSoftPuff(wx, cy, rx, ry, cirrusBase, localA);
          drawSoftPuff(
            wx + rx * 0.3,
            cy - ry * 0.35,
            rx * 0.64,
            ry * 0.72,
            cirrusBase,
            localA * 0.78,
          );
        });
      }
    }

    // 5. Layer 2: Sculpted Golden-Backlit Volumetric Trade-Wind Cumulus Banks
    // Positioned cleanly across elevation 6°..30° (H*0.33..H*0.468) so Frame-1 Roxas Blvd view
    // showcases dramatic backlit volumetric Manila Bay sunset clouds above the palms & gantry!
    const cloudShadow = lerpHex(
      lerpHex('#49627a', '#2c2b44', state.sunsetFactor * 0.94),
      '#182436',
      clamp01(state.nightFactor * 0.76 + state.rainIntensity * 0.68),
    );
    const cloudMid = lerpHex(
      lerpHex('#b5c6d6', '#c9653c', state.sunsetFactor * 0.94),
      '#28384d',
      clamp01(state.nightFactor * 0.76 + state.rainIntensity * 0.68),
    );
    const cloudRim = lerpHex(
      lerpHex('#f7f9fc', '#ffc970', state.sunsetFactor * 0.95),
      '#3a4f69',
      clamp01(state.nightFactor * 0.8 + state.rainIntensity * 0.62),
    );

    const drawVolumetricCloudBank = (
      cx: number,
      cy: number,
      rx: number,
      ry: number,
      opacityScale: number,
    ) => {
      const dAz = Math.abs(((cx - sunX + W * 1.5) % W) - W * 0.5) / (W * 0.5);
      const sunProx =
        clamp01(1 - dAz * 1.25) * (1 - state.nightFactor * 0.85) * (1 - state.rainIntensity * 0.6);
      const localUnder = lerpHex(cloudMid, '#ff9842', (0.35 + sunProx * 0.65) * state.sunsetFactor);
      const localRim = lerpHex(cloudRim, '#ffe8a8', (0.25 + sunProx * 0.65) * (1 - state.nightFactor));
      const baseOp =
        (0.54 + (1 - state.nightFactor * 0.45) * 0.34 + state.rainIntensity * 0.18) * opacityScale;

      drawWrapped(cx, rx * 1.45, (wx) => {
        // Luminous golden-amber backlit outer silver-lining halo (shifted slightly toward sun-side -X)
        if (state.sunsetFactor > 0.18 && state.rainIntensity < 0.75) {
          drawSoftPuff(
            wx - rx * 0.12,
            cy + ry * 0.16,
            rx * 1.06,
            ry * 0.68,
            localRim,
            baseOp * (0.48 + sunProx * 0.38) * state.sunsetFactor,
          );
        }

        // Deep dramatic indigo-slate self-shadowed cloud belly (gives real 3D photographic relief!)
        drawSoftPuff(wx, cy + ry * 0.24, rx * 1.02, ry * 0.62, cloudShadow, baseOp * 0.9);
        drawSoftPuff(wx - rx * 0.38, cy + ry * 0.16, rx * 0.58, ry * 0.48, cloudShadow, baseOp * 0.78);
        drawSoftPuff(wx + rx * 0.36, cy + ry * 0.18, rx * 0.54, ry * 0.46, cloudShadow, baseOp * 0.76);

        // Warm amber-copper sunlit mid-deck
        drawSoftPuff(wx - rx * 0.18, cy + ry * 0.04, rx * 0.82, ry * 0.56, localUnder, baseOp * 0.76);
        drawSoftPuff(wx + rx * 0.2, cy + ry * 0.08, rx * 0.64, ry * 0.48, localUnder, baseOp * 0.68);

        // Billowing cauliflower sunlit tops
        drawSoftPuff(wx - rx * 0.32, cy - ry * 0.16, rx * 0.48, ry * 0.66, localRim, baseOp * 0.82);
        drawSoftPuff(wx + rx * 0.02, cy - ry * 0.3, rx * 0.46, ry * 0.76, localRim, baseOp * 0.88);
        drawSoftPuff(wx + rx * 0.3, cy - ry * 0.12, rx * 0.42, ry * 0.58, localRim, baseOp * 0.76);
      });
    };

    // Curated hero cloud banks framing the Frame-1 Roxas Baywalk Northern (-Z -> u=0.75) & Bay (-X -> u=0.0) views
    const heroBanks: ReadonlyArray<[number, number, number, number, number]> = [
      [0.68, 0.415, 0.075, 0.026, 1.05],
      [0.73, 0.385, 0.085, 0.032, 1.12],
      [0.79, 0.425, 0.068, 0.024, 1.0],
      [0.84, 0.375, 0.082, 0.03, 1.08],
      [0.91, 0.41, 0.09, 0.03, 1.1],
      [0.98, 0.39, 0.095, 0.034, 1.12],
      [0.06, 0.42, 0.08, 0.028, 1.05],
      [0.14, 0.38, 0.078, 0.03, 1.02],
      [0.62, 0.435, 0.065, 0.022, 0.95],
      [0.76, 0.448, 0.058, 0.018, 0.92],
    ];
    for (const [uNorm, vNorm, rxNorm, ryNorm, opScale] of heroBanks) {
      drawVolumetricCloudBank(uNorm * W, vNorm * H, rxNorm * W, ryNorm * H, opScale);
    }

    // Procedural full-360 sky cumulus deck
    const bankCount = 46;
    for (let i = 0; i < bankCount; i++) {
      const cx = crand() * W;
      const cy = H * (0.28 + crand() * 0.175);
      const rx = W * (0.042 + crand() * 0.082);
      const ry = H * (0.016 + crand() * 0.028);
      drawVolumetricCloudBank(cx, cy, rx, ry, 0.88);
    }

    // 6. Layer 3: Heavy Monsoon Storm Cumulonimbus Deck (rain > 0.2)
    if (state.rainIntensity > 0.2) {
      const stormAlpha = clamp01((state.rainIntensity - 0.2) / 0.8) * 0.76;
      for (let i = 0; i < 36; i++) {
        const cx = crand() * W;
        const cy = H * (0.16 + crand() * 0.28);
        const rx = W * (0.08 + crand() * 0.14);
        const ry = H * (0.03 + crand() * 0.055);
        const col = i % 3 === 0 ? '#2f3f4f' : '#1b2733';
        const localA = stormAlpha * (0.52 + crand() * 0.48);
        drawWrapped(cx, rx * 1.25, (wx) => {
          drawSoftPuff(wx, cy, rx, ry, col, localA);
        });
      }
    }

    // 7. Subtle Photographic Marine Horizon Mist Band (keeps skyline silhouette crisp, never washed out)
    const hGlow = ctx.createLinearGradient(0, H * 0.43, 0, H * 0.53);
    const mistHex =
      state.sunsetFactor > 0.25
        ? '#e59a5e'
        : state.rainIntensity > 0.4
          ? '#637687'
          : '#c4d5e3';
    const mistAlpha = state.nightFactor > 0.6 ? 0.14 : state.sunsetFactor > 0.25 ? 0.26 : 0.16;
    hGlow.addColorStop(0, rgbaFromHex(mistHex, 0));
    hGlow.addColorStop(0.55, rgbaFromHex(mistHex, mistAlpha));
    hGlow.addColorStop(1, rgbaFromHex(mistHex, 0));
    ctx.fillStyle = hGlow;
    ctx.fillRect(0, H * 0.43, W, H * 0.1);

    // Clean silky-smooth sky texture (pixel-exact IGN debanding runs in WebGPU PostProcessing
    // at native screen resolution so zero magnified texel cross-hatch grid can ever appear!)
    this.skyTexture.needsUpdate = true;
    this.refreshEnvironmentIBL();
  }

  setExternalShadowCascades(enabled: boolean): void {
    this.externalShadowCascades = enabled;
    if (enabled) {
      this.sunLight.castShadow = false;
      this.sunLight.intensity = 0;
      this.sunLight.visible = false;
      this.sunLight.shadow.dispose();
    } else {
      this.sunLight.visible = true;
      this.sunLight.castShadow = true;
      this.sunLight.intensity = this.currentSunIntensity;
    }
  }

  setLensFlareEnabled(enabled: boolean): void {
    this.lensFlareEnabled = enabled;
    if (!enabled) {
      this.flareStreak.visible = false;
      for (const g of this.flareGhosts) g.sprite.visible = false;
    }
  }

  getSunLightDirection(): THREE.Vector3 {
    return this.currentSunLightDir.clone();
  }

  getSunColor(): THREE.Color {
    return this.currentSunColor.clone();
  }

  getSunIntensity(): number {
    return this.currentSunIntensity;
  }

  getCloudShadowParams(): { offsetX: number; offsetZ: number; strength: number } {
    return {
      offsetX: this.cloudOffsetX,
      offsetZ: this.cloudOffsetZ,
      strength: this.cloudShadowStrength,
    };
  }

  update(
    dt: number,
    timeOfDay: number,
    weather: WeatherPreset,
    rainOverride: number,
    focusPos: THREE.Vector3,
    cameraPos: THREE.Vector3,
    camera?: THREE.Camera,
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
    this.scene.environmentIntensity = state.envIntensity + this.lightningFlash * 0.72;
    this.skyMesh.position.copy(cameraPos);

    // Authentic misty aerial-perspective tinting for distant Bataan & Corregidor volcanic silhouettes
    const baseMountainDeep = lerpHex('#253447', '#0f1826', state.nightFactor);
    const sunsetMountainTint = lerpHex(baseMountainDeep, '#4e3c4c', state.sunsetFactor * 0.62);
    for (const layer of this.mountainLayers) {
      const blended = lerpHex(
        sunsetMountainTint,
        state.horizonColor,
        clamp01(layer.mistBlend * (0.58 + state.rainIntensity * 0.28)),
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

    const sunFade =
      clamp01((state.sunDirection.y + 0.12) / 0.18) *
      (1 - clamp01((state.rainIntensity - 0.42) / 0.45));
    const showSun = sunFade > 0.02;
    this.sunDisc.visible = showSun;
    this.sunHalo.visible = showSun;
    this.sunGodRays.visible = showSun;

    if (showSun) {
      (this.sunDisc.material as THREE.MeshBasicMaterial).color.set(
        state.sunsetFactor > 0.25 ? '#ffe4a8' : '#fffaf0',
      );
      const haloMat = this.sunHalo.material as THREE.SpriteMaterial;
      haloMat.color.set(state.sunsetFactor > 0.25 ? '#ffa454' : '#ffe8b8');
      haloMat.opacity = (0.52 + state.sunsetFactor * 0.28) * sunFade;
      const haloScale = 140 + state.sunsetFactor * 52;
      this.sunHalo.scale.set(haloScale, haloScale, 1);

      const raysMat = this.sunGodRays.material as THREE.SpriteMaterial;
      raysMat.color.set(state.sunsetFactor > 0.25 ? '#eb8f56' : '#f5dfa8');
      raysMat.opacity = (0.18 + state.sunsetFactor * 0.34) * sunFade;
      const raysScale = 295 + state.sunsetFactor * 105;
      this.sunGodRays.scale.set(raysScale, raysScale, 1);
    }

    // Update drifting 3D cloud-shadow parameters (trade wind from Manila Bay toward Makati/BGC)
    const windScale = 1 + state.rainIntensity * 1.35;
    this.cloudOffsetX = (this.cloudOffsetX + dt * 3.8 * windScale) % 10000;
    this.cloudOffsetZ = (this.cloudOffsetZ - dt * 1.6 * windScale) % 10000;
    const dayCloudFactor = clamp01(1 - state.nightFactor * 1.35);
    const sunElevVis = clamp01((state.sunDirection.y + 0.05) / 0.25);
    const overcastSoften = lerp(1.0, 0.34, clamp01(state.rainIntensity));
    this.cloudShadowStrength = clamp01(
      dayCloudFactor * sunElevVis * (0.85 + state.sunsetFactor * 0.15) * overcastSoften,
    );

    // Update subtle golden Manila Bay Sunset Lens Flare Rig
    if (camera) {
      camera.getWorldDirection(this.tmpCamForward);
    } else {
      this.tmpCamForward.subVectors(focusPos, cameraPos);
      if (this.tmpCamForward.lengthSq() > 1e-4) {
        this.tmpCamForward.normalize();
      } else {
        this.tmpCamForward.set(0, 0, -1);
      }
    }

    const camSunDot = this.tmpCamForward.dot(sunDir);
    const flareAlign = smoothstep(0.56, 0.94, camSunDot);
    const streakAlign = camSunDot > 0.62 ? smoothstep(0.62, 0.9, camSunDot) : 0;
    const flareStrength = this.lensFlareEnabled && showSun ? sunFade * flareAlign : 0;
    const streakStrength = this.lensFlareEnabled && showSun ? sunFade * streakAlign : 0;

    if (streakStrength > 0.005) {
      this.flareStreak.visible = true;
      this.flareStreak.position.copy(cameraPos).addScaledVector(sunDir, 685);
      const streakMat = this.flareStreak.material as THREE.SpriteMaterial;
      streakMat.color.set(state.sunsetFactor > 0.2 ? '#ffab4c' : '#f2d9b0');
      streakMat.opacity = (0.34 + state.sunsetFactor * 0.12) * streakStrength;
      this.flareStreak.scale.set(640, 18, 1);
    } else {
      this.flareStreak.visible = false;
    }

    if (flareStrength > 0.005) {
      // Project sun onto a virtual optical plane 4m ahead of camera for crisp screen-axis ghosts
      const planeDist = 4.0;
      this.tmpPlaneCenter.copy(cameraPos).addScaledVector(this.tmpCamForward, planeDist);
      this.tmpSunOnPlane
        .copy(cameraPos)
        .addScaledVector(sunDir, planeDist / Math.max(0.35, camSunDot));
      this.tmpGhostAxis.subVectors(this.tmpSunOnPlane, this.tmpPlaneCenter);

      for (let i = 0; i < this.flareGhosts.length; i++) {
        const ghost = this.flareGhosts[i];
        ghost.sprite.visible = true;
        ghost.sprite.position
          .copy(this.tmpPlaneCenter)
          .addScaledVector(this.tmpGhostAxis, ghost.axisT);
        const sc = ghost.baseScale * (0.9 + state.sunsetFactor * 0.18);
        ghost.sprite.scale.set(sc, sc, 1);
        const gMat = ghost.sprite.material as THREE.SpriteMaterial;
        gMat.color.set(state.sunsetFactor > 0.2 ? ghost.sunsetColor : ghost.dayColor);
        gMat.opacity = ghost.baseOpacity * (0.7 + state.sunsetFactor * 0.35) * flareStrength;
      }
    } else {
      for (let i = 0; i < this.flareGhosts.length; i++) {
        this.flareGhosts[i].sprite.visible = false;
      }
    }

    // Primary Key Light with shadow-texel snapping to eliminate shadow shimmer while driving
    const lightDir =
      state.nightFactor > 0.8
        ? new THREE.Vector3(0.45, 0.72, -0.35).normalize()
        : new THREE.Vector3(sunDir.x, Math.max(0.26, sunDir.y), sunDir.z).normalize();

    this.currentSunLightDir.copy(lightDir);
    this.currentSunColor.set(state.sunColor);
    if (this.lightningFlash > 0.05) {
      this.currentSunColor.lerp(new THREE.Color('#dbeafe'), this.lightningFlash * 0.88);
    }
    this.currentSunIntensity = state.sunIntensity + this.lightningFlash * 4.5;

    if (this.externalShadowCascades) {
      this.sunLight.castShadow = false;
      this.sunLight.intensity = 0;
      this.sunLight.visible = false;
    } else {
      const texelWorldSize = (128 * 2) / 4096;
      const snapX = Math.round(focusPos.x / texelWorldSize) * texelWorldSize;
      const snapZ = Math.round(focusPos.z / texelWorldSize) * texelWorldSize;
      const snappedFocus = new THREE.Vector3(snapX, 0, snapZ);

      this.sunLight.visible = true;
      this.sunLight.castShadow = true;
      this.sunLight.position.copy(snappedFocus).addScaledVector(lightDir, 155);
      this.sunLight.target.position.copy(snappedFocus);
      this.sunLight.target.updateMatrixWorld();
      this.sunLight.color.copy(this.currentSunColor);
      this.sunLight.intensity = this.currentSunIntensity;
    }

    // Opposing Cool Atmospheric Fill Light
    this.rimLight.position
      .copy(focusPos)
      .add(new THREE.Vector3(-lightDir.x * 115, 76, -lightDir.z * 115));
    this.rimLight.target.position.copy(focusPos);
    this.rimLight.target.updateMatrixWorld();
    this.rimLight.color.set(state.rimColor);
    this.rimLight.intensity = state.rimIntensity + this.lightningFlash * 1.1;

    this.hemiLight.color.set(state.hemiSkyColor);
    this.hemiLight.groundColor.set(state.hemiGroundColor);
    this.hemiLight.intensity = state.hemiIntensity + this.lightningFlash * 1.35;

    this.fog.color.set(state.fogColor);
    if (this.lightningFlash > 0.05) {
      this.fog.color.lerp(new THREE.Color('#b6cfe8'), this.lightningFlash * 0.35);
    }
    this.fog.density = state.fogDensity;

    // Soft translucent monsoon rain streaks ONLY during real storms (rainIntensity > 0.40)
    // Neon Night (rainIntensity = 0.25) stays rain-free in the air while keeping post-rain SSR puddles!
    const activeStormRain = clamp01((state.rainIntensity - 0.4) / 0.6);
    this.rainPoints.visible = activeStormRain > 0.02;
    if (this.rainPoints.visible) {
      const mat = this.rainPoints.material as THREE.LineBasicMaterial;
      mat.opacity = Math.min(0.42, 0.14 + activeStormRain * 0.24 + this.lightningFlash * 0.14);
      mat.color
        .set(lerpHex('#9ab8d4', '#cfb6a0', state.sunsetFactor * 0.35))
        .lerp(new THREE.Color('#dceeff'), this.lightningFlash * 0.65);
      this.rainPoints.position.set(cameraPos.x, cameraPos.y - 16, cameraPos.z);

      const windX = -(4.6 + activeStormRain * 3.4);
      const posAttr = this.rainPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < this.rainCount; i++) {
        const idx = i * 6;
        const speed = this.rainSpeeds[i] * (0.72 + activeStormRain * 0.52);
        this.rainPositions[idx + 1] -= speed * dt;
        this.rainPositions[idx + 4] -= speed * dt;
        this.rainPositions[idx] += windX * dt;
        this.rainPositions[idx + 3] += windX * dt;

        if (this.rainPositions[idx + 1] < -10) {
          let rx = (Math.random() - 0.5) * 96;
          let rz = (Math.random() - 0.5) * 96;
          if (rx * rx + rz * rz < 30.25) {
            const ang = Math.random() * Math.PI * 2;
            const rad = 6.0 + Math.random() * 14;
            rx = Math.cos(ang) * rad;
            rz = Math.sin(ang) * rad;
          }
          const ry = 38 + Math.random() * 16;
          const rLen = this.rainLengths[i] * (0.85 + activeStormRain * 0.32);
          this.rainPositions[idx] = rx;
          this.rainPositions[idx + 1] = ry;
          this.rainPositions[idx + 2] = rz;
          this.rainPositions[idx + 3] = rx - rLen * 0.14;
          this.rainPositions[idx + 4] = ry - rLen;
          this.rainPositions[idx + 5] = rz + rLen * 0.06;
        }
      }
      posAttr.needsUpdate = true;
    }

    return state;
  }

  dispose(): void {
    this.scene.environment = null;
    this.pmremRT?.dispose();
    this.pmremGenerator?.dispose();
    this.skyTexture.dispose();
    this.skyMesh.geometry.dispose();
    (this.skyMesh.material as THREE.Material).dispose();
    this.sunDisc.geometry.dispose();
    (this.sunDisc.material as THREE.Material).dispose();
    this.sunHaloTex.dispose();
    (this.sunHalo.material as THREE.Material).dispose();
    this.sunRaysTex.dispose();
    (this.sunGodRays.material as THREE.Material).dispose();
    this.flareStreakTex.dispose();
    (this.flareStreak.material as THREE.Material).dispose();
    this.scene.remove(this.flareStreak);
    for (const tex of this.flareGhostTextures) {
      tex.dispose();
    }
    for (const ghost of this.flareGhosts) {
      (ghost.sprite.material as THREE.Material).dispose();
      this.scene.remove(ghost.sprite);
    }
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
