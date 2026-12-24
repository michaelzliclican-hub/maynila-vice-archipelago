import * as THREE from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import {
  abs,
  cameraPosition,
  cameraViewMatrix,
  clamp,
  color,
  cos,
  cross,
  dot,
  float,
  floor,
  fract,
  length,
  max,
  min,
  mix,
  normalMap,
  normalize,
  normalWorld,
  positionLocal,
  positionWorld,
  pow,
  select,
  sin,
  smoothstep,
  texture,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import type { ProceduralTexturePack } from './proceduralTextures';

export interface MaterialRegistry {
  mode: 'webgpu' | 'webgl';
  roadMaterial: THREE.Material;
  oceanMaterial: THREE.Material;
  seawallMaterial: THREE.Material;
  promenadeMaterial: THREE.Material;
  groundMaterial: THREE.Material;
  cbdTowerMaterials: THREE.Material[];
  oldTownWallMaterial: THREE.Material;
  lampBulbMaterial: THREE.Material;
  festoonBulbMaterial: THREE.Material;
  updateUniforms: (params: {
    time: number;
    rainIntensity: number;
    nightFactor: number;
    sunDir: THREE.Vector3;
    sunColor: THREE.Color;
    cloudShadowsEnabled?: boolean;
    cloudOffset?: { x: number; z: number };
    cloudShadowStrength?: number;
  }) => void;
  dispose: () => void;
}

interface PbrMapSetLike {
  albedo?: THREE.CanvasTexture | null;
  normal?: THREE.CanvasTexture | null;
  roughness?: THREE.CanvasTexture | null;
  ao?: THREE.CanvasTexture | null;
}

type ExtendedTexturePack = ProceduralTexturePack & {
  asphaltPbr?: PbrMapSetLike;
  concretePbr?: PbrMapSetLike;
  cobblePbr?: PbrMapSetLike;
  oldTownPbr?: PbrMapSetLike;
  pierTimberPbr?: PbrMapSetLike;
  cbdGlassPbr?: PbrMapSetLike;
  cbdRoomAtlas?: THREE.CanvasTexture | null;
};

/**
 * Photorealistic GTA 5 Metro Manila TSL + PBR Material Registry:
 * - Dark weathered asphalt with PBR normal/roughness/AO + mirror-smooth wet puddles for live SSR
 * - Deep Manila Bay tropical marine ocean with analytical wave normals, Fresnel, sun glitter & breaking foam
 * - CBD glass skyscrapers with real 3D TSL interior room box-projection parallax + exterior curtain-wall glass
 * - Weathered Baywalk concrete promenade, coral-stone seawall, and Intramuros adobe plaster
 */
export function createMaterialRegistry(
  rawTextures: ProceduralTexturePack,
  useNodeMaterials: boolean,
): MaterialRegistry {
  const textures = rawTextures as ExtendedTexturePack;
  const disposable: THREE.Material[] = [];
  const register = <T extends THREE.Material>(m: T): T => {
    disposable.push(m);
    return m;
  };

  if (useNodeMaterials) {
    try {
      const uTime = uniform(0);
      const uRain = uniform(0);
      const uNight = uniform(0);
      const uSunset = uniform(0.85);
      const uSunDir = uniform(new THREE.Vector3(-0.85, 0.25, 0.2).normalize());
      const uSunColor = uniform(new THREE.Color('#ffad5e'));
      const uCloudOffset = uniform(new THREE.Vector2(0, 0));
      const uCloudStrength = uniform(0);

      const sunDirN = normalize(uSunDir);
      const viewDirW = normalize(cameraPosition.sub(positionWorld));
      const worldN = normalize(normalWorld);
      const ndv = clamp(dot(worldN, viewDirW), float(0), float(1));
      const baseFresnel = pow(float(1).sub(ndv), float(3.4));
      const sunFacing = smoothstep(float(-0.15), float(0.75), dot(worldN, sunDirN));

      // Helper: Transform a world-space normal vector cleanly into view space for TSL normalNode
      const worldNormalToView = (wn: ReturnType<typeof normalize>) =>
        normalize(cameraViewMatrix.mul(vec4(wn, float(0))).xyz);

      // Helper: Domain-warped organic 2D noise in [0, 1]
      const organicNoise2D = (
        px: ReturnType<typeof float>,
        pz: ReturnType<typeof float>,
        scale: number,
      ) => {
        const sx = px.mul(scale);
        const sz = pz.mul(scale);
        const warpX = sx.add(sin(sz.mul(1.37).add(1.1)).mul(0.85));
        const warpZ = sz.add(cos(sx.mul(1.23).sub(0.7)).mul(0.85));
        const o1 = sin(warpX).mul(cos(warpZ)).mul(0.5).add(0.5);
        const o2 = sin(warpX.mul(2.13).add(warpZ.mul(1.71)).add(2.4)).mul(0.5).add(0.5);
        const o3 = cos(warpX.mul(3.87).sub(warpZ.mul(3.19)).add(0.9)).mul(0.5).add(0.5);
        return o1.mul(0.54).add(o2.mul(0.31)).add(o3.mul(0.15));
      };

      // Helper: High-frequency mineral micro-grain in [-1, 1]
      const fineMicroGrain = (px: ReturnType<typeof float>, pz: ReturnType<typeof float>) => {
        const g1 = sin(px.mul(19.3).add(pz.mul(13.7))).mul(cos(pz.mul(21.7).sub(px.mul(14.3))));
        const g2 = sin(px.mul(41.1).sub(pz.mul(31.3)).add(1.7)).mul(cos(px.mul(27.9).add(pz.mul(43.3))));
        return g1.mul(0.6).add(g2.mul(0.4));
      };

      // Helper: Drifting low-frequency 3D cloud-shadow dapple attenuation in [minAtten, 1.0]
      const cloudShadowDapple = (
        px: ReturnType<typeof float>,
        pz: ReturnType<typeof float>,
        minAtten: number,
      ) => {
        const cx = px.add(uCloudOffset.x);
        const cz = pz.add(uCloudOffset.y);
        const c1 = organicNoise2D(cx, cz, 0.0115);
        const c2 = organicNoise2D(cx.mul(1.18).add(42.3), cz.mul(1.18).sub(27.8), 0.024);
        const cloudField = c1.mul(0.64).add(c2.mul(0.36));
        const cloudMask = smoothstep(float(0.45), float(0.73), cloudField);
        return mix(float(1.0), float(minAtten), cloudMask.mul(uCloudStrength));
      };

      // Helper: Single spatially tiled layer of expanding concentric raindrop ripple rings
      const puddleRaindropLayer = (
        px: ReturnType<typeof float>,
        pz: ReturnType<typeof float>,
        tileScale: number,
        freq: number,
        offX: number,
        offZ: number,
        seed: number,
      ) => {
        const scaled = vec2(px.add(offX), pz.add(offZ)).mul(tileScale);
        const cell = floor(scaled);
        const local = fract(scaled);

        const h1 = fract(sin(dot(cell, vec2(127.1, 311.7)).add(seed)).mul(43758.5453));
        const h2 = fract(sin(dot(cell, vec2(269.5, 183.3)).add(seed * 1.73)).mul(28461.7321));
        const h3 = fract(sin(dot(cell, vec2(419.2, 371.9)).add(seed * 2.41)).mul(19341.173));

        const center = vec2(h1.mul(0.5).add(0.25), h2.mul(0.5).add(0.25));
        const age = fract(uTime.mul(freq).add(h3));
        const ringRadius = age.mul(0.37);

        const diff = local.sub(center);
        const dist = length(diff);
        const dWave = dist.sub(ringRadius);

        const waveEnv = smoothstep(float(0.14), float(0.0), abs(dWave));
        const lifeFade = smoothstep(float(0.0), float(0.1), age).mul(
          pow(float(1.0).sub(age), float(1.7)),
        );
        const cellFade = smoothstep(float(0.46), float(0.26), dist);
        const amp = waveEnv.mul(lifeFade).mul(cellFade);

        const slope = cos(dWave.mul(36.0)).mul(amp);
        const safeDir = diff.div(max(dist, float(0.004)));
        const crest = smoothstep(float(0.07), float(0.0), abs(dWave))
          .mul(sin(dWave.mul(36.0)).mul(0.5).add(0.5))
          .mul(lifeFade)
          .mul(cellFade);

        return {
          gx: safeDir.x.mul(slope),
          gz: safeDir.y.mul(slope),
          crest,
        };
      };

      // Ripple activity: strictly 0 when dry (<=0.15), glass-calm in post-rain Neon Night (0.25),
      // and richly rippling in heavy Monsoon storms (0.6-1.0)!
      const rippleActivity = pow(smoothstep(float(0.15), float(0.85), uRain), float(2.1));

      // -----------------------------------------------------------------------
      // 1. Dark Weathered Metro Manila Asphalt + Live SSR Wet Monsoon Puddles
      // -----------------------------------------------------------------------
      const roadMat = register(new MeshStandardNodeMaterial());
      const rx = positionWorld.x;
      const rz = positionWorld.z;
      const roadUv = vec2(rx, rz).mul(0.145);

      const asphaltAlbedoTex = textures.asphaltPbr?.albedo ?? textures.roadAsphalt ?? null;
      const asphaltNormalTex = textures.asphaltPbr?.normal ?? null;
      const asphaltRoughTex = textures.asphaltPbr?.roughness ?? null;
      const asphaltAoTex = textures.asphaltPbr?.ao ?? null;

      const asphaltSample = asphaltAlbedoTex ? texture(asphaltAlbedoTex, roadUv).rgb : null;
      const asphaltAo = asphaltAoTex ? texture(asphaltAoTex, roadUv).r : float(1.0);
      const asphaltRoughSample = asphaltRoughTex ? texture(asphaltRoughTex, roadUv).r : float(0.84);

      const microGrain = fineMicroGrain(rx, rz).mul(0.018);
      const macroWear = organicNoise2D(rx, rz, 0.058);
      const tarPatchNoise = organicNoise2D(rx.add(21.4), rz.sub(12.8), 0.14);
      const tarPatch = smoothstep(float(0.68), float(0.76), tarPatchNoise);

      // Subtle dry coastal grit right along Roxas Baywalk seawall curb (-X)
      const coastalEdgeDust = smoothstep(float(-137), float(-141.5), rx).mul(macroWear).mul(0.14);

      // Multi-octave organic rainwater puddles (crisp shore meniscus, mirror interior for SSR)
      const puddleCoarse = organicNoise2D(rx.add(13.7), rz.sub(8.3), 0.115);
      const puddleMed = organicNoise2D(rx.sub(6.1), rz.add(19.4), 0.28);
      const puddleFine = organicNoise2D(rx.add(3.2), rz.sub(14.8), 0.62);
      const puddleField = puddleCoarse.mul(0.56).add(puddleMed.mul(0.29)).add(puddleFine.mul(0.15));

      const rainActive = smoothstep(float(0.04), float(0.2), uRain);
      const puddleThresh = mix(float(0.625), float(0.52), uRain);
      const puddleMask = smoothstep(puddleThresh, puddleThresh.add(0.032), puddleField).mul(rainActive);
      const puddleMeniscus = clamp(
        smoothstep(puddleThresh.sub(0.045), puddleThresh.add(0.012), puddleField).sub(puddleMask),
        float(0),
        float(1),
      ).mul(rainActive);

      // Animated 4-layer spatially staggered expanding concentric raindrop ripples inside puddles
      const drop1 = puddleRaindropLayer(rx, rz, 1.32, 0.94, 0.0, 0.0, 1.3);
      const drop2 = puddleRaindropLayer(rx, rz, 1.76, 1.18, 3.7, 7.1, 5.9);
      const drop3 = puddleRaindropLayer(rx, rz, 2.28, 1.42, -5.2, 2.9, 11.7);
      const drop4 = puddleRaindropLayer(rx, rz, 2.96, 1.66, 8.4, -6.3, 19.1);

      const ripGradX = drop1.gx
        .mul(0.36)
        .add(drop2.gx.mul(0.3))
        .add(drop3.gx.mul(0.2))
        .add(drop4.gx.mul(0.14));
      const ripGradZ = drop1.gz
        .mul(0.36)
        .add(drop2.gz.mul(0.3))
        .add(drop3.gz.mul(0.2))
        .add(drop4.gz.mul(0.14));
      const puddleRippleCrest = clamp(
        drop1.crest
          .mul(0.85)
          .add(drop2.crest.mul(0.75))
          .add(drop3.crest.mul(0.6))
          .add(drop4.crest.mul(0.45)),
        float(0),
        float(1),
      )
        .mul(puddleMask)
        .mul(rippleActivity);

      // Authentic dark weathered Metro Manila asphalt (#22262c - #2d323b)
      const dryDark = color('#22262c');
      const dryMid = color('#2d323b');
      let baseDry = mix(dryDark, dryMid, macroWear.mul(0.75));
      baseDry = mix(baseDry, color('#1b1f25'), tarPatch.mul(0.42));
      const texturedDry = asphaltSample
        ? mix(baseDry, asphaltSample.mul(0.88), float(0.62))
        : baseDry;
      const aoModDry = texturedDry.mul(mix(float(0.68), float(1.0), asphaltAo));
      const dryWithDust = mix(aoModDry, color('#756e62'), coastalEdgeDust.mul(float(1).sub(uRain)));

      // Wet dielectric darkening + deep reflective puddle basin
      const dampWetColor = dryWithDust.mul(
        mix(float(1.0), float(0.46), clamp(uRain.mul(1.15), float(0), float(1))),
      );
      const meniscusDark = mix(dampWetColor, dampWetColor.mul(0.72), puddleMeniscus.mul(0.8));
      const puddleBaseColor = mix(meniscusDark, color('#0d1219'), puddleMask.mul(0.82));
      const roadCloudAtten = cloudShadowDapple(rx, rz, 0.78);
      const roadAlbedoFinal = puddleBaseColor
        .add(vec3(microGrain, microGrain, microGrain).mul(float(1).sub(puddleMask.mul(0.9))))
        .mul(roadCloudAtten);

      // World-space PBR normal mapping on asphalt, flattened to glassy mirror + concentric ripples inside puddles
      const asphaltMapN = asphaltNormalTex
        ? texture(asphaltNormalTex, roadUv).rgb.mul(2.0).sub(1.0)
        : vec3(0, 0, 1);
      const bumpStrength = float(0.68).mul(float(1).sub(puddleMask.mul(0.96)));
      const ripPerturb = float(0.082).mul(puddleMask).mul(rippleActivity);
      const roadWorldN = normalize(
        vec3(
          asphaltMapN.x.mul(bumpStrength).add(ripGradX.mul(ripPerturb)),
          max(asphaltMapN.z, float(0.25)),
          asphaltMapN.y.mul(bumpStrength).add(ripGradZ.mul(ripPerturb)),
        ),
      );
      roadMat.normalNode = worldNormalToView(roadWorldN);

      // Roughness: gritty dry aggregate (~0.84) -> gleaming slick wet film (~0.145) -> mirror puddles (~0.04 for live SSR!)
      const dryRough = clamp(asphaltRoughSample.mul(0.95).add(microGrain.mul(1.2)), float(0.62), float(0.95));
      const wetFactor = clamp(uRain.mul(1.18), float(0), float(1));
      const dampRough = mix(dryRough, float(0.145), wetFactor);
      roadMat.colorNode = roadAlbedoFinal;
      roadMat.roughnessNode = clamp(
        mix(dampRough, float(0.04).add(puddleRippleCrest.mul(0.018)), puddleMask),
        float(0.04),
        float(0.95),
      );
      roadMat.metalnessNode = mix(
        mix(float(0.03), float(0.26), wetFactor),
        float(0.52),
        puddleMask,
      );

      // Wet-asphalt grazing Fresnel sky sheen + tight sun glint + subtle water-surface ripple glint
      const roadHalf = normalize(sunDirN.add(viewDirW));
      const roadSpecTight = pow(max(dot(roadWorldN, roadHalf), float(0)), float(140));
      const roadNdv = clamp(dot(roadWorldN, viewDirW), float(0), float(1));
      const wetFresnel = pow(float(1).sub(roadNdv), float(4.2));
      const wetSkyTint = mix(
        mix(color('#5e768a'), color('#d49a6a'), uSunset.mul(0.65)),
        color('#364d6e'),
        uNight,
      );
      const wetFilmSheen = wetSkyTint
        .mul(wetFresnel.mul(mix(float(0.22), float(0.46), puddleMask)).add(puddleMask.mul(0.045)))
        .mul(wetFactor);

      const rippleSheenTint = mix(color('#8aa8c2'), color('#5b7796'), uNight);
      const rippleSheen = rippleSheenTint
        .mul(puddleRippleCrest.mul(0.052).mul(wetFresnel.mul(0.7).add(0.3)));

      roadMat.emissiveNode = wetFilmSheen.add(
        uSunColor
          .mul(
            roadSpecTight
              .mul(0.7)
              .mul(roadCloudAtten)
              .mul(float(1).sub(uNight.mul(0.7)))
              .mul(float(1).sub(uRain.mul(0.4))),
          )
          .add(rippleSheen)
          .mul(puddleMask),
      );

      // -----------------------------------------------------------------------
      // 2. Realistic Deep Manila Bay Ocean (4-Octave Directional Swells + Exact Capillary Normals)
      // -----------------------------------------------------------------------
      const oceanMat = register(new MeshStandardNodeMaterial());
      const ox = positionWorld.x;
      const oz = positionWorld.z;

      // Smooth damping near seawall (shoreX = -175) so waves gently lap without clipping promenade
      const shoreGap = clamp(float(-175).sub(ox), float(0), float(280));
      const shoreDamp = smoothstep(float(0.5), float(10.5), shoreGap);
      const rainChop = float(1.0).add(uRain.mul(0.32));

      // 4 rotated, non-axis-aligned directional coastal swell octaves traveling roughly shoreward (+X)
      // Angles: +14 deg, -26 deg, +41 deg, -58 deg; non-harmonic wavelengths (~77m, ~42m, ~23m, ~13m)
      const s1Phase = ox.mul(0.0796).add(oz.mul(0.0198)).sub(uTime.mul(1.08));
      const s2Phase = ox.mul(0.133).sub(oz.mul(0.0649)).sub(uTime.mul(1.42));
      const s3Phase = ox.mul(0.2023).add(oz.mul(0.1758)).sub(uTime.mul(1.88));
      const s4Phase = ox.mul(0.2501).sub(oz.mul(0.4003)).sub(uTime.mul(2.44));

      const sw1 = sin(s1Phase).mul(0.3);
      const sw2 = sin(s2Phase).mul(0.19);
      const sw3 = sin(s3Phase).mul(0.1);
      const sw4 = sin(s4Phase).mul(0.052);
      const swellElevation = sw1.add(sw2).add(sw3).add(sw4);

      // Keep vertex displacement to broad swells (matching ~11-22m mesh spacing with zero faceting)
      const waveH = sw1.add(sw2).mul(shoreDamp).mul(rainChop);
      oceanMat.positionNode = positionLocal.add(vec3(0, waveH, 0));

      // Exact curl-free analytical gradients: for h = a*sin(kx*x + kz*z - w*t),
      // dh/dx = a*kx*cos(phase) and dh/dz = a*kz*cos(phase) (never mix cos/sin across axes!).
      const sw1C = cos(s1Phase);
      const sw2C = cos(s2Phase);
      const sw3C = cos(s3Phase);
      const sw4C = cos(s4Phase);

      const swellSlopeX = sw1C
        .mul(0.3 * 0.0796)
        .add(sw2C.mul(0.19 * 0.133))
        .add(sw3C.mul(0.1 * 0.2023))
        .add(sw4C.mul(0.052 * 0.2501));
      const swellSlopeZ = sw1C
        .mul(0.3 * 0.0198)
        .sub(sw2C.mul(0.19 * 0.0649))
        .add(sw3C.mul(0.1 * 0.1758))
        .sub(sw4C.mul(0.052 * 0.4003));

      // 4 rotated fine wind-chop & capillary ripple octaves (6.7m down to 1.16m)
      // Distance-faded to prevent sub-pixel shimmer on far bay horizons while keeping boat views crisp
      const camDistW = length(cameraPosition.sub(positionWorld));
      const capMidFade = smoothstep(float(360), float(55), camDistW);
      const capNearFade = smoothstep(float(210), float(24), camDistW);

      const c1Phase = ox.mul(0.8716).add(oz.mul(0.3521)).sub(uTime.mul(2.65));
      const c2Phase = ox.mul(1.2214).sub(oz.mul(1.1389)).sub(uTime.mul(3.52));
      const c3Phase = ox.mul(1.1397).add(oz.mul(2.9688)).sub(uTime.mul(4.86));
      const c4Phase = ox.mul(1.0341).sub(oz.mul(5.3203)).sub(uTime.mul(6.28));

      const c1C = cos(c1Phase).mul(capMidFade);
      const c2C = cos(c2Phase).mul(capMidFade);
      const c3C = cos(c3Phase).mul(capNearFade);
      const c4C = cos(c4Phase).mul(capNearFade);

      const capGain = float(0.85).add(uRain.mul(0.55));
      const capSlopeX = c1C
        .mul(0.036 * 0.9272)
        .add(c2C.mul(0.028 * 0.7314))
        .add(c3C.mul(0.019 * 0.3584))
        .add(c4C.mul(0.013 * 0.1908))
        .mul(capGain);
      const capSlopeZ = c1C
        .mul(0.036 * 0.3746)
        .sub(c2C.mul(0.028 * 0.682))
        .add(c3C.mul(0.019 * 0.9336))
        .sub(c4C.mul(0.013 * 0.9816))
        .mul(capGain);

      const swellGain = float(2.35).mul(rainChop);
      const totalSlopeX = swellSlopeX.mul(swellGain).add(capSlopeX).mul(shoreDamp);
      const totalSlopeZ = swellSlopeZ.mul(swellGain).add(capSlopeZ).mul(shoreDamp);

      const waveNormalW = normalize(vec3(totalSlopeX.negate(), float(1.0), totalSlopeZ.negate()));
      oceanMat.normalNode = worldNormalToView(waveNormalW);

      // Physical water Schlick Fresnel (F0 = 0.02 for IOR 1.333)
      const waterNdv = clamp(dot(waveNormalW, viewDirW), float(0), float(1));
      const waterFresnel = clamp(
        float(0.02).add(float(0.98).mul(pow(float(1.0).sub(waterNdv), float(5.0)))),
        float(0.02),
        float(1.0),
      );

      // Smooth tropical Manila Bay palette: deep blue-teal troughs -> sun-lit turquoise-slate crests
      const shoreDist = clamp(shoreGap.div(75), float(0), float(1));
      const deepTrough = color('#0a2f3d');
      const midTrough = color('#0d3b4c');
      const midCrest = color('#1e6473');
      const sunlitCrest = color('#2c7b88');
      const stormTint = color('#0b202c');

      const troughColor = mix(midTrough, deepTrough, smoothstep(float(0.0), float(0.88), shoreDist));
      const crestColor = mix(sunlitCrest, midCrest, smoothstep(float(0.0), float(0.75), shoreDist));

      const crestFactor = smoothstep(float(-0.48), float(0.48), swellElevation);
      const sunCrestWeight = crestFactor.mul(float(0.68).add(float(1).sub(shoreDist).mul(0.2)));
      let seaBody = mix(troughColor, crestColor, clamp(sunCrestWeight, float(0), float(1)));
      seaBody = mix(seaBody, stormTint, uRain.mul(0.48));

      // Smooth grazing Fresnel sky-slate reflection blend (no hard stripes or contour rings)
      const grazingTint = mix(
        mix(color('#3d6473'), color('#7b6d63'), uSunset.mul(0.32)),
        color('#182a3b'),
        uNight,
      );
      seaBody = mix(seaBody, grazingTint, clamp(waterFresnel.mul(0.38), float(0), float(0.38)));

      // Soft subsurface marine scatter through elevated crests
      const subsurfaceScatter = color('#1c6a76')
        .mul(crestFactor.mul(0.62).add(float(1).sub(shoreDist).mul(0.25)))
        .mul(float(0.095).mul(float(1).sub(uNight.mul(0.84))).mul(float(1).sub(uRain.mul(0.5))));

      // Gentle golden sun-glitter path toward uSunDir at sunset + cool silver moonlight shimmer
      const sunFlatDir = normalize(vec3(sunDirN.x, max(sunDirN.y, float(0.11)), sunDirN.z));
      const halfSun = normalize(sunFlatDir.add(viewDirW));
      const ndh = clamp(dot(waveNormalW, halfSun), float(0), float(1));
      const sparklePinpoints = pow(ndh, float(220)).mul(1.85);
      const sunPathRibbon = pow(ndh, float(52)).mul(0.55);
      const sunVis = float(1).sub(uRain.mul(0.82)).mul(float(1).sub(uNight.mul(0.88)));
      const sunGold = mix(uSunColor, color('#ffc06e'), uSunset.mul(0.55));
      const sunPathGlow = sunGold.mul(sparklePinpoints.add(sunPathRibbon)).mul(sunVis);
      const moonPathGlow = color('#8bb2e0').mul(
        pow(ndh, float(90)).mul(0.32).mul(uNight).mul(float(1).sub(uRain.mul(0.6))),
      );

      // Soft subtle shoreline foam near x = -175 (non-axis-aligned smooth waves, zero tiling grid)
      const fw1 = sin(oz.mul(0.17).add(ox.mul(0.09)).sub(uTime.mul(0.82)));
      const fw2 = sin(oz.mul(0.33).sub(ox.mul(0.21)).add(uTime.mul(1.18)));
      const fw3 = sin(ox.mul(0.41).add(oz.mul(0.27)).sub(uTime.mul(1.64)));
      const softFoamNoise = fw1.mul(0.48).add(fw2.mul(0.32)).add(fw3.mul(0.2)).mul(0.5).add(0.5);

      const shoreWarp = fw1.mul(1.4).add(fw2.mul(0.75));
      const warpedGap = max(float(0), shoreGap.add(shoreWarp));

      const edgeLap = smoothstep(float(4.6), float(0.25), warpedGap).mul(
        smoothstep(float(0.22), float(0.78), softFoamNoise),
      );
      const surfWash = smoothstep(float(18.0), float(1.6), warpedGap)
        .mul(smoothstep(float(0.46), float(0.86), softFoamNoise))
        .mul(sin(warpedGap.mul(0.28).add(uTime.mul(1.45))).mul(0.35).add(0.45));

      // Subtle broken foam hugging Sunset Pier pilings (x in [-242, -174], z in [-16, 16])
      const pierDx = max(max(float(-242).sub(ox), float(0)), ox.sub(float(-174)));
      const pierDz = max(max(float(-16).sub(oz), float(0)), oz.sub(float(16)));
      const pierDist = pierDx.add(pierDz);
      const pierFoam = smoothstep(float(4.2), float(0.35), pierDist).mul(
        smoothstep(float(0.3), float(0.8), softFoamNoise),
      );

      const totalFoam = clamp(
        edgeLap.mul(0.68).add(surfWash.mul(0.42)).add(pierFoam.mul(0.45)),
        float(0),
        float(0.76),
      );
      const foamColor = mix(
        mix(color('#d4e2e6'), color('#e6d9c9'), uSunset.mul(0.26)),
        color('#637382'),
        clamp(uNight.mul(0.65).add(uRain.mul(0.25)), float(0), float(1)),
      );

      const oceanCloudAtten = cloudShadowDapple(ox, oz, 0.8);
      oceanMat.colorNode = mix(seaBody, foamColor, totalFoam.mul(0.82)).mul(oceanCloudAtten);
      // Realistic open-water roughness strictly within [0.08, 0.24], slightly choppier in rain
      const openWaterRough = clamp(
        mix(float(0.085), float(0.155), waterFresnel).add(uRain.mul(0.075)),
        float(0.08),
        float(0.24),
      );
      oceanMat.roughnessNode = mix(openWaterRough, float(0.78), totalFoam);
      oceanMat.metalnessNode = mix(float(0.06), float(0.02), totalFoam);
      oceanMat.emissiveNode = subsurfaceScatter
        .add(sunPathGlow.mul(oceanCloudAtten))
        .add(moonPathGlow)
        .mul(float(1).sub(totalFoam.mul(0.78)))
        .add(foamColor.mul(totalFoam.mul(0.06).mul(float(1).sub(uNight.mul(0.7)))));

      // -----------------------------------------------------------------------
      // 3. CBD Glass Skyscrapers — Real TSL 3D Interior Box-Projection Parallax!
      // -----------------------------------------------------------------------
      const cbdConfigs = [
        { base: '#1e3444', warmTint: '#ffd08a', coolTint: '#b4e4ff', seed: 1.7, roomW: 4.6, roomH: 3.6 },
        { base: '#1a2c3d', warmTint: '#ffc675', coolTint: '#a6dcff', seed: 3.1, roomW: 4.2, roomH: 3.5 },
        { base: '#213842', warmTint: '#ffda99', coolTint: '#bceee8', seed: 5.3, roomW: 5.0, roomH: 3.8 },
        { base: '#253340', warmTint: '#ffbd73', coolTint: '#c2def5', seed: 7.9, roomW: 4.4, roomH: 3.6 },
      ];

      const cbdGlassAlbedoTex = textures.cbdGlassPbr?.albedo ?? textures.cbdGlass ?? null;
      const cbdGlassNormalTex = textures.cbdGlassPbr?.normal ?? null;
      const cbdGlassRoughTex = textures.cbdGlassPbr?.roughness ?? null;
      const roomAtlasTex = textures.cbdRoomAtlas ?? null;
      const legacyEmissiveTex = textures.cbdGlassEmissive ?? null;

      const cbdTowerMaterials = cbdConfigs.map((cfg) => {
        const mat = register(new MeshStandardNodeMaterial());
        const glassBase = color(cfg.base);

        // Distinguish architectural roof tops from vertical curtain-wall facades
        const isRoof = smoothstep(float(0.65), float(0.85), abs(worldN.y));

        // Orthonormal world-space facade tangent basis (T = horizontal along wall, B = +Y up)
        const safeWallN = normalize(vec3(worldN.x, float(0), worldN.z).add(vec3(0.0001, 0, 0)));
        const wallT = normalize(cross(vec3(0, 1, 0), safeWallN));
        const wallU = dot(positionWorld, wallT).div(cfg.roomW);
        const wallV = positionWorld.y.div(cfg.roomH);
        const cellIdX = floor(wallU);
        const cellIdY = floor(wallV);
        const cellU = fract(wallU);
        const cellV = fract(wallV);

        // Architectural aluminum curtain-wall mullions & horizontal floor slab spandrels
        const isSpandrel = max(
          float(1).sub(smoothstep(float(0.11), float(0.145), cellV)),
          smoothstep(float(0.935), float(0.965), cellV),
        );
        const isVertMullion = max(
          float(1).sub(smoothstep(float(0.032), float(0.052), cellU)),
          smoothstep(float(0.948), float(0.968), cellU),
        );
        const isSubMullion = float(1).sub(smoothstep(float(0.012), float(0.022), abs(cellU.sub(0.5))));
        const mullionMask = clamp(max(max(isSpandrel, isVertMullion), isSubMullion.mul(0.75)), float(0), float(1));

        // True 3D Interior Box Projection (ray from camera into room cell [0,1]x[0,1]x[0,depth])
        const rayW = normalize(positionWorld.sub(cameraPosition));
        const rxRoom = dot(rayW, wallT);
        const ryRoom = rayW.y;
        const rzRoom = max(dot(rayW, safeWallN.negate()), float(0.08));

        const safeRx = select(abs(rxRoom).greaterThan(float(0.001)), rxRoom, float(0.001));
        const safeRy = select(abs(ryRoom).greaterThan(float(0.001)), ryRoom, float(0.001));
        const uWall = select(rxRoom.greaterThan(float(0)), float(1.0), float(0.0));
        const vWall = select(ryRoom.greaterThan(float(0)), float(1.0), float(0.0));

        const roomDepth = float(0.72);
        const tSide = max(uWall.sub(cellU).div(safeRx), float(0.0));
        const tVert = max(vWall.sub(cellV).div(safeRy), float(0.0));
        const tBack = roomDepth.div(rzRoom);
        const tHit = min(tBack, min(tSide, tVert));

        const hitU = clamp(cellU.add(rxRoom.mul(tHit)), float(0.0), float(1.0));
        const hitV = clamp(cellV.add(ryRoom.mul(tHit)), float(0.0), float(1.0));
        const hitZ = clamp(rzRoom.mul(tHit).div(roomDepth), float(0.0), float(1.0));

        // Continuous perspective projection from 3D box hit point into 4x4 room atlas tile
        const depthScale = mix(float(0.96), float(0.62), hitZ);
        const localTileU = hitU.sub(0.5).mul(depthScale).add(0.5);
        const localTileV = hitV.sub(0.5).mul(depthScale).add(0.5);

        // Deterministic per-room tile selection & office occupancy/color temperature
        const h1 = fract(sin(cellIdX.mul(127.1).add(cellIdY.mul(311.7)).add(cfg.seed)).mul(43758.5453));
        const h2 = fract(sin(cellIdX.mul(269.5).add(cellIdY.mul(183.3)).add(cfg.seed * 1.7)).mul(28461.7321));
        const h3 = fract(sin(cellIdX.mul(41.7).add(cellIdY.mul(97.3)).add(cfg.seed * 2.3)).mul(19341.17));

        const tileX = floor(h1.mul(4.0));
        const tileY = floor(h2.mul(4.0));
        const atlasUV = vec2(tileX.add(localTileU), tileY.add(localTileV)).mul(0.25);

        // Room interior color from 4x4 cbdRoomAtlas (or procedural 3D room fallback if atlas absent)
        const proceduralRoomWall = mix(
          color('#2a313b'),
          mix(color('#d4c5ab'), color('#b5c8d8'), h2),
          smoothstep(float(0.2), float(0.85), hitV),
        );
        const roomSample = roomAtlasTex
          ? texture(roomAtlasTex, atlasUV).rgb
          : legacyEmissiveTex
            ? texture(legacyEmissiveTex, vec2(localTileU, localTileV)).rgb.add(proceduralRoomWall.mul(0.35))
            : proceduralRoomWall;

        // Subtle ceiling troffer strip glow + interior depth falloff
        const ceilingHit = smoothstep(float(0.94), float(0.995), hitV).mul(
          smoothstep(float(0.18), float(0.35), hitU).mul(smoothstep(float(0.82), float(0.65), hitU)),
        );
        const depthShade = mix(float(1.0), float(0.52), hitZ);
        const roomColorTemp = mix(color(cfg.coolTint), color(cfg.warmTint), smoothstep(float(0.22), float(0.78), h2));

        // Occupancy: ~35% rooms subtly lit in daylight/sunset, rising to ~74% vibrant lit offices at night!
        const litThreshold = mix(float(0.62), float(0.26), clamp(uNight.add(uSunset.mul(0.38)).add(uRain.mul(0.2)), float(0), float(1)));
        const roomLitMask = smoothstep(litThreshold.sub(0.06), litThreshold.add(0.06), h3);
        const roomBrightness = mix(float(0.14), float(0.42), uSunset)
          .add(uNight.mul(1.85))
          .add(uRain.mul(0.32));

        const interiorLitColor = roomSample
          .mul(roomColorTemp)
          .mul(depthShade)
          .add(roomColorTemp.mul(ceilingHit.mul(0.65)))
          .mul(roomLitMask.mul(roomBrightness).add(float(0.08).mul(float(1).sub(uNight.mul(0.5)))));

        // Exterior smoked curtain-wall glass + PBR glass texture detail
        const facadeSample = cbdGlassAlbedoTex ? texture(cbdGlassAlbedoTex).rgb : null;
        const heightGrad = clamp(positionWorld.y.div(85), float(0), float(1));
        const tintedGlass = mix(glassBase.mul(0.82), mix(glassBase, color('#3e6578'), float(0.38)), heightGrad);
        const exteriorGlassCol = facadeSample
          ? mix(tintedGlass, facadeSample.mul(tintedGlass).mul(1.55), float(0.45))
          : tintedGlass;

        // Glass Fresnel transmission: looking straight in reveals 3D rooms, grazing angles reflect sky & city
        const glassFresnel = pow(float(1).sub(ndv), float(3.8));
        const glassTransmission = float(1).sub(glassFresnel.mul(0.76)).mul(float(1).sub(mullionMask));
        const mullionCol = color('#19202a');
        const roofCol = color('#343942');

        const facadeAlbedo = mix(
          mix(exteriorGlassCol, interiorLitColor.mul(0.45).add(exteriorGlassCol.mul(0.55)), glassTransmission.mul(0.55)),
          mullionCol,
          mullionMask,
        );
        mat.colorNode = mix(facadeAlbedo, roofCol, isRoof);

        // PBR Roughness: mirror-smooth smoked glass (~0.06 -> live SSR & PMREM sky!), brushed aluminum mullions (~0.36), gravel roof (~0.88)
        const texGlassRough = cbdGlassRoughTex ? texture(cbdGlassRoughTex).r : float(0.08);
        const glassPaneRough = clamp(
          mix(texGlassRough.mul(0.65).add(0.04), float(0.045), glassFresnel).sub(uRain.mul(0.025)),
          float(0.04),
          float(0.22),
        );
        const facadeRough = mix(glassPaneRough, float(0.36), mullionMask);
        mat.roughnessNode = mix(facadeRough, float(0.88), isRoof);

        const facadeMetal = mix(mix(float(0.62), float(0.88), glassFresnel), float(0.82), mullionMask);
        mat.metalnessNode = mix(facadeMetal, float(0.05), isRoof);

        if (cbdGlassNormalTex) {
          mat.normalNode = normalMap(texture(cbdGlassNormalTex), vec2(0.35, 0.35));
        }

        // Emissive: 3D parallax illuminated offices shining through glass (zero glow on mullions/roofs!)
        // Plus subtle warm sunset specular catch on sun-facing glass edges
        const glassSunCatch = uSunColor
          .mul(sunFacing.mul(glassFresnel.mul(0.32)).mul(uSunset.mul(0.75).add(0.15)))
          .mul(float(1).sub(uNight.mul(0.9)))
          .mul(float(1).sub(uRain.mul(0.65)));

        mat.emissiveNode = interiorLitColor
          .mul(glassTransmission)
          .add(glassSunCatch.mul(float(1).sub(mullionMask)))
          .mul(float(1).sub(isRoof));

        return mat;
      });

      // -----------------------------------------------------------------------
      // 4. Intramuros & Poblacion Weathered Adobe / Limestone Plaster (PBR + TSL)
      // -----------------------------------------------------------------------
      const oldTownWallMaterial = register(new MeshStandardNodeMaterial());
      const oldTownAlbedoTex = textures.oldTownPbr?.albedo ?? textures.oldTownWall ?? null;
      const oldTownNormalTex = textures.oldTownPbr?.normal ?? null;
      const oldTownRoughTex = textures.oldTownPbr?.roughness ?? null;
      const oldTownAoTex = textures.oldTownPbr?.ao ?? null;

      const stuccoNoise = organicNoise2D(
        positionWorld.x.add(positionWorld.y.mul(0.6)),
        positionWorld.z.sub(positionWorld.y.mul(0.4)),
        0.24,
      );
      const stuccoMicro = fineMicroGrain(positionWorld.x.add(positionWorld.z), positionWorld.y).mul(0.018);
      // Tropical humidity streaks & subtle moss/grime near sidewalk level
      const baseDampMoss = smoothstep(float(2.1), float(0.0), positionWorld.y);
      const streakNoise = organicNoise2D(positionWorld.x.add(positionWorld.z), positionWorld.y.mul(0.18), 0.72);
      const rainStreaks = smoothstep(float(0.52), float(0.84), streakNoise).mul(0.22);

      // Authentic weathered Intramuros adobe/limestone plaster (zero bright pastel pink/cream!)
      const weatheredLimestone = color('#c4b7a1');
      const agedOchre = color('#a8977e');
      let plasterTint = mix(agedOchre, weatheredLimestone, stuccoNoise);
      plasterTint = mix(plasterTint, color('#5c5d4c'), baseDampMoss.mul(0.38));
      plasterTint = mix(plasterTint, plasterTint.mul(0.78), rainStreaks);
      plasterTint = mix(plasterTint, plasterTint.mul(0.66), uRain.mul(0.42));

      const wallTex = oldTownAlbedoTex ? texture(oldTownAlbedoTex).rgb : null;
      const wallAo = oldTownAoTex ? texture(oldTownAoTex).r : float(1.0);
      const wallRoughMap = oldTownRoughTex ? texture(oldTownRoughTex).r : float(0.86);

      const wallColBase = wallTex ? wallTex.mul(plasterTint).mul(1.06) : plasterTint;
      oldTownWallMaterial.colorNode = wallColBase
        .mul(mix(float(0.72), float(1.0), wallAo))
        .add(vec3(stuccoMicro, stuccoMicro, stuccoMicro));
      oldTownWallMaterial.roughnessNode = clamp(
        mix(wallRoughMap, float(0.38), uRain.mul(0.65).add(baseDampMoss.mul(0.2))),
        float(0.28),
        float(0.96),
      );
      oldTownWallMaterial.metalnessNode = float(0.02);
      if (oldTownNormalTex) {
        oldTownWallMaterial.normalNode = normalMap(texture(oldTownNormalTex), vec2(0.75, 0.75));
      }

      // -----------------------------------------------------------------------
      // 5. Heritage Coastal Seawall (Weathered Concrete / Coral-Stone Masonry)
      // -----------------------------------------------------------------------
      const seawallMaterial = register(new MeshStandardNodeMaterial());
      const concAlbedoTex = textures.concretePbr?.albedo ?? null;
      const concNormalTex = textures.concretePbr?.normal ?? null;
      const concRoughTex = textures.concretePbr?.roughness ?? null;
      const concAoTex = textures.concretePbr?.ao ?? null;

      const stoneNoise = organicNoise2D(positionWorld.x.add(positionWorld.z), positionWorld.y.mul(1.4), 0.34);
      const ashlarH = float(1).sub(smoothstep(float(0.0), float(0.07), abs(sin(positionWorld.y.mul(4.8)))));
      const ashlarV = float(1).sub(
        smoothstep(
          float(0.0),
          float(0.045),
          abs(sin(positionWorld.z.mul(1.4).add(floor(positionWorld.y.mul(1.53)).mul(1.57)))),
        ),
      );
      const ashlarSeam = max(ashlarH, ashlarV.mul(0.75));
      const tidalSprayDamp = smoothstep(float(0.9), float(0.0), positionWorld.y);
      const stoneGrain = fineMicroGrain(positionWorld.z, positionWorld.y).mul(0.022);

      let seawallCol = mix(color('#706b62'), color('#8c857a'), stoneNoise);
      if (concAlbedoTex) {
        const swUv = vec2(positionWorld.z, positionWorld.y).mul(0.22);
        seawallCol = mix(seawallCol, texture(concAlbedoTex, swUv).rgb.mul(0.88), float(0.55));
      }
      seawallCol = mix(seawallCol, color('#46423b'), ashlarSeam.mul(0.48));
      seawallCol = mix(seawallCol, color('#3b4036'), tidalSprayDamp.mul(0.52));
      seawallCol = mix(seawallCol, seawallCol.mul(0.64), uRain.mul(0.46));

      seawallMaterial.colorNode = seawallCol.add(vec3(stoneGrain, stoneGrain, stoneGrain));
      seawallMaterial.roughnessNode = clamp(
        mix(
          float(0.88),
          float(0.26),
          clamp(uRain.mul(0.75).add(tidalSprayDamp.mul(0.55)), float(0), float(1)),
        ),
        float(0.2),
        float(0.95),
      );
      seawallMaterial.metalnessNode = mix(float(0.03), float(0.14), uRain);
      if (concNormalTex) {
        seawallMaterial.normalNode = normalMap(texture(concNormalTex), vec2(0.7, 0.7));
      }

      // -----------------------------------------------------------------------
      // 6. Roxas Baywalk Weathered Concrete & Sandstone Promenade (PBR + Wet SSR Puddles)
      // -----------------------------------------------------------------------
      const promenadeMaterial = register(new MeshStandardNodeMaterial());
      const px = positionWorld.x;
      const pz = positionWorld.z;
      const promUv = vec2(px, pz).mul(0.2);

      const paverScale = 2.24; // ~1.40m expansion slab grid
      const rowIdx = floor(pz.mul(paverScale / Math.PI));
      const staggeredX = px.add(rowIdx.mul(0.7));
      const jointX = float(1).sub(smoothstep(float(0.0), float(0.044), abs(sin(staggeredX.mul(paverScale)))));
      const jointZ = float(1).sub(smoothstep(float(0.0), float(0.044), abs(sin(pz.mul(paverScale)))));
      const paverJoint = max(jointX, jointZ);

      const cellX = floor(staggeredX.mul(paverScale / Math.PI));
      const tileTone = sin(cellX.mul(12.9898).add(rowIdx.mul(78.233))).mul(0.5).add(0.5);
      const stoneMicro = fineMicroGrain(px, pz).mul(0.016);
      const promWear = organicNoise2D(px, pz, 0.09);

      const promPuddleNoise = organicNoise2D(px.add(9.4), pz.sub(5.2), 0.16);
      const promPuddle = smoothstep(float(0.57), float(0.62), promPuddleNoise).mul(
        smoothstep(float(0.12), float(0.42), uRain),
      );

      // Authentic sun-baked weathered Metro Manila concrete/sandstone slabs (zero bright pastel!)
      const promBaseCol = mix(
        color('#8e8679'),
        color('#a89f90'),
        tileTone.mul(0.65).add(promWear.mul(0.25)),
      );
      const promTexCol = concAlbedoTex
        ? mix(promBaseCol, texture(concAlbedoTex, promUv).rgb.mul(0.92), float(0.58))
        : promBaseCol;
      const promAoCol = concAoTex
        ? promTexCol.mul(mix(float(0.72), float(1.0), texture(concAoTex, promUv).r))
        : promTexCol;
      let promCol = mix(promAoCol, color('#5d574d'), paverJoint.mul(0.48));
      promCol = mix(promCol, promCol.mul(0.62), uRain.mul(0.48));
      promCol = mix(promCol, color('#303842'), promPuddle.mul(0.5));

      const promDrop1 = puddleRaindropLayer(px, pz, 1.55, 1.05, 2.1, -4.4, 23.7);
      const promDrop2 = puddleRaindropLayer(px, pz, 2.4, 1.38, -6.3, 5.8, 31.3);
      const promRipX = promDrop1.gx.mul(0.58).add(promDrop2.gx.mul(0.42));
      const promRipZ = promDrop1.gz.mul(0.58).add(promDrop2.gz.mul(0.42));
      const promRipCrest = clamp(promDrop1.crest.mul(0.75).add(promDrop2.crest.mul(0.6)), float(0), float(1))
        .mul(promPuddle)
        .mul(rippleActivity);

      const promCloudAtten = cloudShadowDapple(px, pz, 0.79);
      promenadeMaterial.colorNode = promCol
        .add(vec3(stoneMicro, stoneMicro, stoneMicro))
        .mul(promCloudAtten);

      const concRoughVal = concRoughTex ? texture(concRoughTex, promUv).r : float(0.82);
      promenadeMaterial.roughnessNode = clamp(
        mix(
          mix(concRoughVal.add(paverJoint.mul(0.1)), float(0.32), uRain.mul(0.75)),
          float(0.045).add(promRipCrest.mul(0.014)),
          promPuddle,
        ),
        float(0.04),
        float(0.94),
      );
      promenadeMaterial.metalnessNode = mix(
        mix(float(0.02), float(0.12), uRain),
        float(0.38),
        promPuddle,
      );
      promenadeMaterial.emissiveNode = color('#8aa6be').mul(promRipCrest.mul(0.032));

      const promRipPerturb = float(0.072).mul(promPuddle).mul(rippleActivity);
      if (concNormalTex) {
        const concN = texture(concNormalTex, promUv).rgb.mul(2.0).sub(1.0);
        const concStrength = float(0.55).mul(float(1).sub(promPuddle.mul(0.95)));
        const promWorldN = normalize(
          vec3(
            concN.x.mul(concStrength).add(promRipX.mul(promRipPerturb)),
            max(concN.z, float(0.25)),
            concN.y.mul(concStrength).add(promRipZ.mul(promRipPerturb)),
          ),
        );
        promenadeMaterial.normalNode = worldNormalToView(promWorldN);
      } else {
        const promWorldN = normalize(
          vec3(promRipX.mul(promRipPerturb), float(1.0), promRipZ.mul(promRipPerturb)),
        );
        promenadeMaterial.normalNode = worldNormalToView(promWorldN);
      }

      // -----------------------------------------------------------------------
      // 7. Urban Ground Landmass (Authentic Tropical Soil / Olive Grass / Concrete Base)
      // -----------------------------------------------------------------------
      const groundMaterial = register(new MeshStandardNodeMaterial());
      const gx = positionWorld.x;
      const gz = positionWorld.z;
      const turfPatch = organicNoise2D(gx, gz, 0.055);
      const turfFine = organicNoise2D(gx.add(4.1), gz.sub(9.3), 0.24);
      const turfGrain = fineMicroGrain(gx, gz).mul(0.02);
      const baySandBlend = smoothstep(float(-112), float(-156), gx);

      let groundCol = mix(color('#363d2d'), color('#4b543d'), turfPatch.mul(0.7).add(turfFine.mul(0.3)));
      if (concAlbedoTex) {
        const gUv = vec2(gx, gz).mul(0.12);
        groundCol = mix(groundCol, texture(concAlbedoTex, gUv).rgb.mul(0.56), float(0.22));
      }
      groundCol = mix(groundCol, color('#756d5d'), baySandBlend.mul(0.46));
      groundCol = mix(groundCol, groundCol.mul(0.64), uRain.mul(0.45));

      const groundCloudAtten = cloudShadowDapple(gx, gz, 0.78);
      groundMaterial.colorNode = groundCol
        .add(vec3(turfGrain, turfGrain, turfGrain))
        .mul(groundCloudAtten);
      groundMaterial.roughnessNode = mix(float(0.92), float(0.42), uRain.mul(0.72));
      groundMaterial.metalnessNode = mix(float(0.02), float(0.12), uRain);

      // -----------------------------------------------------------------------
      // 8. Streetlamp & Festoon HDR Emissive Bulbs (triggers subtle WebGPU Bloom!)
      // -----------------------------------------------------------------------
      const lampBulbMaterial = register(
        new THREE.MeshStandardMaterial({
          color: '#fff4dc',
          emissive: new THREE.Color('#ffbd59'),
          emissiveIntensity: 1.8,
          roughness: 0.16,
        }),
      );

      const festoonBulbMaterial = register(
        new THREE.MeshStandardMaterial({
          color: '#fff3e2',
          emissive: new THREE.Color('#ff9d4a'),
          emissiveIntensity: 2.2,
          roughness: 0.14,
        }),
      );

      return {
        mode: 'webgpu',
        roadMaterial: roadMat,
        oceanMaterial: oceanMat,
        seawallMaterial,
        promenadeMaterial,
        groundMaterial,
        cbdTowerMaterials,
        oldTownWallMaterial,
        lampBulbMaterial,
        festoonBulbMaterial,
        updateUniforms: ({
          time,
          rainIntensity,
          nightFactor,
          sunDir,
          sunColor,
          cloudShadowsEnabled,
          cloudOffset,
          cloudShadowStrength,
        }) => {
          uTime.value = time;
          uRain.value = rainIntensity;
          uNight.value = nightFactor;
          uSunDir.value.copy(sunDir).normalize();
          uSunColor.value.copy(sunColor);
          uSunset.value =
            THREE.MathUtils.clamp(1 - Math.abs(uSunDir.value.y - 0.12) / 0.36, 0, 1) *
            (1 - nightFactor * 0.42);

          if (cloudOffset) {
            uCloudOffset.value.set(cloudOffset.x, cloudOffset.z);
          } else {
            uCloudOffset.value.set(time * 2.1, time * 1.15);
          }
          const rawCloudStrength =
            cloudShadowsEnabled === false
              ? 0
              : cloudShadowStrength ?? (1 - nightFactor) * (1 - rainIntensity * 0.55) * 0.85;
          uCloudStrength.value = THREE.MathUtils.clamp(rawCloudStrength * (1 - nightFactor), 0, 1);

          // HDR emissive intensity tuned so WebGPU Bloom produces soft realistic bulb halos at dusk/night
          lampBulbMaterial.emissiveIntensity =
            0.35 + uSunset.value * 1.35 + nightFactor * 4.2 + rainIntensity * 1.4;
          festoonBulbMaterial.emissiveIntensity =
            0.55 + uSunset.value * 1.45 + nightFactor * 3.8 + rainIntensity * 1.15;
        },
        dispose: () => {
          for (const m of disposable) m.dispose();
        },
      };
    } catch {
      // Fallback cleanly to standard PBR materials below if node compilation fails
    }
  }

  // ---------------------------------------------------------------------------
  // Standard WebGL2 / WebGL PBR fallback materials (consuming PBR map sets)
  // ---------------------------------------------------------------------------
  const roadStd = register(
    new THREE.MeshStandardMaterial({
      color: '#2a2e36',
      map: textures.asphaltPbr?.albedo ?? textures.roadAsphalt ?? undefined,
      normalMap: textures.asphaltPbr?.normal ?? undefined,
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughnessMap: textures.asphaltPbr?.roughness ?? undefined,
      aoMap: textures.asphaltPbr?.ao ?? undefined,
      roughness: 0.84,
      metalness: 0.04,
    }),
  );

  const oceanStd = register(
    new THREE.MeshStandardMaterial({
      color: '#0a3344',
      emissive: new THREE.Color('#061e2b'),
      emissiveIntensity: 0.22,
      roughness: 0.1,
      metalness: 0.14,
    }),
  );

  const cbdColors = ['#1e3444', '#1a2c3d', '#213842', '#253340'];
  const cbdTowerMaterials = cbdColors.map((hex) =>
    register(
      new THREE.MeshStandardMaterial({
        color: hex,
        map: textures.cbdGlassPbr?.albedo ?? textures.cbdGlass ?? undefined,
        normalMap: textures.cbdGlassPbr?.normal ?? undefined,
        roughnessMap: textures.cbdGlassPbr?.roughness ?? undefined,
        emissive: new THREE.Color('#ffd084'),
        emissiveMap: textures.cbdGlassEmissive ?? undefined,
        emissiveIntensity: 0.28,
        roughness: 0.12,
        metalness: 0.78,
      }),
    ),
  );

  const oldTownWallMaterial = register(
    new THREE.MeshStandardMaterial({
      color: '#bfb29c',
      map: textures.oldTownPbr?.albedo ?? textures.oldTownWall ?? undefined,
      normalMap: textures.oldTownPbr?.normal ?? undefined,
      roughnessMap: textures.oldTownPbr?.roughness ?? undefined,
      aoMap: textures.oldTownPbr?.ao ?? undefined,
      roughness: 0.86,
      metalness: 0.02,
    }),
  );

  const seawallMaterial = register(
    new THREE.MeshStandardMaterial({
      color: '#7e786e',
      map: textures.concretePbr?.albedo ?? undefined,
      normalMap: textures.concretePbr?.normal ?? undefined,
      roughnessMap: textures.concretePbr?.roughness ?? undefined,
      roughness: 0.88,
      metalness: 0.03,
    }),
  );
  const promenadeMaterial = register(
    new THREE.MeshStandardMaterial({
      color: '#9c9486',
      map: textures.concretePbr?.albedo ?? undefined,
      normalMap: textures.concretePbr?.normal ?? undefined,
      roughnessMap: textures.concretePbr?.roughness ?? undefined,
      aoMap: textures.concretePbr?.ao ?? undefined,
      roughness: 0.82,
      metalness: 0.03,
    }),
  );
  const groundMaterial = register(
    new THREE.MeshStandardMaterial({ color: '#424a36', roughness: 0.92, metalness: 0.02 }),
  );
  const lampBulbMaterial = register(
    new THREE.MeshStandardMaterial({
      color: '#fff4dc',
      emissive: new THREE.Color('#ffbd59'),
      emissiveIntensity: 1.8,
      roughness: 0.16,
    }),
  );
  const festoonBulbMaterial = register(
    new THREE.MeshStandardMaterial({
      color: '#fff3e2',
      emissive: new THREE.Color('#ff9d4a'),
      emissiveIntensity: 2.2,
      roughness: 0.14,
    }),
  );

  const dryRoadColor = new THREE.Color('#2a2e36');
  const wetRoadColor = new THREE.Color('#121820');

  return {
    mode: 'webgl',
    roadMaterial: roadStd,
    oceanMaterial: oceanStd,
    seawallMaterial,
    promenadeMaterial,
    groundMaterial,
    cbdTowerMaterials,
    oldTownWallMaterial,
    lampBulbMaterial,
    festoonBulbMaterial,
    updateUniforms: ({ rainIntensity, nightFactor, sunDir, sunColor }) => {
      const sunset =
        THREE.MathUtils.clamp(1 - Math.abs(sunDir.y - 0.12) / 0.36, 0, 1) *
        (1 - nightFactor * 0.42);
      roadStd.roughness = THREE.MathUtils.lerp(0.84, 0.09, rainIntensity);
      roadStd.metalness = THREE.MathUtils.lerp(0.04, 0.55, rainIntensity);
      roadStd.color.copy(dryRoadColor).lerp(wetRoadColor, rainIntensity * 0.75);
      oceanStd.emissive.copy(sunColor).multiplyScalar(0.08 + sunset * 0.14 + (1 - nightFactor) * 0.08);
      const windowGlow = 0.14 + sunset * 0.3 + nightFactor * 1.75 + rainIntensity * 0.28;
      for (const m of cbdTowerMaterials) {
        (m as THREE.MeshStandardMaterial).emissiveIntensity = windowGlow;
      }
      lampBulbMaterial.emissiveIntensity =
        0.35 + sunset * 1.35 + nightFactor * 4.2 + rainIntensity * 1.4;
      festoonBulbMaterial.emissiveIntensity =
        0.55 + sunset * 1.45 + nightFactor * 3.8 + rainIntensity * 1.15;
    },
    dispose: () => {
      for (const m of disposable) m.dispose();
    },
  };
}
