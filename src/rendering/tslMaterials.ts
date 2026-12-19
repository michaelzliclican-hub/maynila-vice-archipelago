import * as THREE from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import {
  abs,
  cameraPosition,
  clamp,
  color,
  cos,
  dot,
  float,
  floor,
  max,
  mix,
  normalize,
  normalWorld,
  positionLocal,
  positionWorld,
  pow,
  sin,
  smoothstep,
  texture,
  uniform,
  vec2,
  vec3,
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
  }) => void;
  dispose: () => void;
}

/**
 * MAYNILA Concept Palette anchors:
 * Cream #F3EBDC, Coastal Teal #4E9A98, Coral #E98B74,
 * Manila Gold #D8A855, Charcoal #32353D, Olive #545946.
 */
export function createMaterialRegistry(
  textures: ProceduralTexturePack,
  useNodeMaterials: boolean,
): MaterialRegistry {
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
      const uSunColor = uniform(new THREE.Color('#ffbd7a'));

      const sunDirN = normalize(uSunDir);
      const viewDirW = normalize(cameraPosition.sub(positionWorld));
      const worldN = normalize(normalWorld);
      const ndv = clamp(dot(worldN, viewDirW), float(0), float(1));
      const baseFresnel = pow(float(1).sub(ndv), float(3.2));
      const sunFacing = smoothstep(float(-0.15), float(0.75), dot(worldN, sunDirN));
      const coolFacing = smoothstep(float(-0.15), float(0.75), dot(worldN, sunDirN.negate()));
      const coolTealRim = color('#54b4b0');
      const warmGoldTint = color('#e2ad62');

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

      // Helper: Fine crisp mineral micro-grain in [-1, 1] (high spatial frequency, zero blotches)
      const fineMicroGrain = (px: ReturnType<typeof float>, pz: ReturnType<typeof float>) => {
        const g1 = sin(px.mul(17.3).add(pz.mul(11.9))).mul(cos(pz.mul(19.7).sub(px.mul(13.1))));
        const g2 = sin(px.mul(37.1).sub(pz.mul(29.3)).add(1.7)).mul(cos(px.mul(23.9).add(pz.mul(41.3))));
        return g1.mul(0.6).add(g2.mul(0.4));
      };

      // -----------------------------------------------------------------------
      // 1. Crisp Slate-Charcoal Asphalt + Glassy Storm-Slate Monsoon Puddles
      // -----------------------------------------------------------------------
      const roadMat = register(new MeshStandardNodeMaterial());
      const rx = positionWorld.x;
      const rz = positionWorld.z;

      // Sample procedural asphalt texture in world-space UVs for crisp fine mineral aggregate
      const asphaltSample = textures.roadAsphalt
        ? texture(textures.roadAsphalt, vec2(rx, rz).mul(0.14)).rgb
        : null;
      const microGrain = fineMicroGrain(rx, rz).mul(0.022);
      const subtleWear = organicNoise2D(rx, rz, 0.065);

      // Subtle warm sand-dusting strictly along Baywalk curb edge (-X)
      const coastalEdgeDust = smoothstep(float(-136), float(-141), rx).mul(subtleWear).mul(0.18);

      // Sharp, distinct rainwater puddle pools (multi-scale noise + tight smoothstep shoreline)
      const puddleNoiseCoarse = organicNoise2D(rx.add(13.7), rz.sub(8.3), 0.125);
      const puddleNoiseMed = organicNoise2D(rx.sub(6.1), rz.add(19.4), 0.29);
      const puddleNoiseFine = organicNoise2D(rx.add(3.2), rz.sub(14.8), 0.64);
      const puddleField = puddleNoiseCoarse.mul(0.56).add(puddleNoiseMed.mul(0.29)).add(puddleNoiseFine.mul(0.15));

      // At rain=0.25 (night_neon): sparse crisp reflective puddles (~25% coverage)
      // At rain=0.92 (monsoon): distinct organic glassy pools (~42% coverage) framed by dark wet asphalt
      const rainActive = smoothstep(float(0.04), float(0.22), uRain);
      const puddleThresh = mix(float(0.64), float(0.545), uRain);
      const puddleMask = smoothstep(puddleThresh, puddleThresh.add(0.034), puddleField).mul(rainActive);
      const puddleMeniscus = clamp(
        smoothstep(puddleThresh.sub(0.042), puddleThresh.add(0.014), puddleField).sub(puddleMask),
        float(0),
        float(1),
      ).mul(rainActive);

      // Fine high-frequency raindrop micro-ripples inside puddles (zero wide concentric bands)
      const fineRippleA = sin(rx.mul(14.5).add(rz.mul(9.2)).sub(uTime.mul(10.5)))
        .mul(cos(rz.mul(15.8).sub(rx.mul(8.7)).sub(uTime.mul(9.1))));
      const fineRippleB = sin(rx.mul(24.3).sub(rz.mul(19.1)).add(uTime.mul(13.2)))
        .mul(cos(rz.mul(22.7).add(rx.mul(16.4)).sub(uTime.mul(11.4))));
      const puddleRipple = clamp(fineRippleA.mul(0.55).add(fineRippleB.mul(0.45)).mul(0.5).add(0.5), float(0), float(1))
        .mul(puddleMask)
        .mul(uRain);

      // Darker slate-charcoal asphalt (#3A3E46 - #464B54), darkening richly when wet
      const dryDark = color('#393d45');
      const dryMid = color('#474c56');
      const baseDry = mix(dryDark, dryMid, subtleWear.mul(0.75));
      const texturedDry = asphaltSample ? mix(baseDry, asphaltSample.mul(1.22), float(0.48)) : baseDry;
      const dryWithDust = mix(texturedDry, color('#b8aa94'), coastalEdgeDust.mul(float(1).sub(uRain)));

      // Rich dark wet damp asphalt & deeper storm-slate glassy puddle base
      const dampWetColor = dryWithDust.mul(mix(float(1.0), float(0.5), clamp(uRain.mul(1.15), float(0), float(1))));
      const meniscusDark = mix(dampWetColor, dampWetColor.mul(0.74), puddleMeniscus.mul(0.75));
      const puddleBaseColor = mix(meniscusDark, color('#121a24'), puddleMask.mul(0.84));
      const roadAlbedoFinal = puddleBaseColor.add(
        vec3(microGrain, microGrain, microGrain).mul(float(1).sub(puddleMask.mul(0.88))),
      );

      // Live stylized environment node for road puddles (eliminates stale PMREM sunset rings in Monsoon!)
      const cloudBreak = organicNoise2D(rx.mul(0.45).add(uTime.mul(0.15)), rz.mul(0.45), 0.085);
      const clearRoadEnv = mix(color('#5b9ca4'), color('#d69870'), uSunset.mul(0.78));
      const monsoonRoadEnv = mix(color('#2d4052'), color('#5b7386'), cloudBreak);
      const dayStormEnv = mix(clearRoadEnv, monsoonRoadEnv, clamp(uRain.mul(1.1), float(0), float(1)));
      const nightRoadEnv = mix(color('#182a45'), color('#d8a15d'), smoothstep(float(0.42), float(0.78), puddleNoiseMed).mul(0.68));
      const roadEnvColor = mix(dayStormEnv, nightRoadEnv, uNight);
      roadMat.envNode = roadEnvColor.mul(mix(float(0.32), float(0.72), puddleMask));

      // Crisp glassy sky/city sheen strictly inside puddles
      const roadHalf = normalize(sunDirN.add(viewDirW));
      const roadSpecTight = pow(max(dot(worldN, roadHalf), float(0)), float(96));
      const puddleFresnel = pow(float(1).sub(ndv), float(3.8));

      const puddleReflectionEmissive = roadEnvColor
        .mul(puddleFresnel.mul(0.42).add(0.06))
        .add(uSunColor.mul(roadSpecTight.mul(0.55).mul(float(1).sub(uNight.mul(0.6)))))
        .add(color('#c6deed').mul(puddleRipple.mul(0.032)))
        .mul(puddleMask);

      // Subtle warm golden-hour grazing sheen on dry road
      const drySunSheen = uSunColor
        .mul(pow(float(1).sub(ndv), float(5.0)).mul(0.055))
        .mul(float(1).sub(uNight))
        .mul(float(1).sub(uRain.mul(0.75)));

      roadMat.colorNode = roadAlbedoFinal;
      const dampRough = mix(float(0.84), float(0.38), clamp(uRain.mul(1.1), float(0), float(1)));
      // Crisp glassy puddle roughness (0.12 + subtle raindrop shimmer)
      roadMat.roughnessNode = clamp(
        mix(dampRough.add(microGrain.mul(1.5)), float(0.12).add(puddleRipple.mul(0.045)), puddleMask),
        float(0.08),
        float(0.92),
      );
      roadMat.metalnessNode = mix(
        mix(float(0.04), float(0.14), uRain),
        float(0.45),
        puddleMask,
      );
      roadMat.emissiveNode = drySunSheen.add(puddleReflectionEmissive);

      // -----------------------------------------------------------------------
      // 2. Manila Bay Tropical Ocean (deep turquoise-teal absorption + subsurface scatter + crisp foam + tight sunset sparkles)
      // -----------------------------------------------------------------------
      const oceanMat = register(new MeshStandardNodeMaterial());
      const ox = positionWorld.x;
      const oz = positionWorld.z;

      // Damping near seawall (shoreX = -175) so waves gently lap without clipping promenade
      const shoreGap = clamp(float(-175).sub(ox), float(0), float(260));
      const shoreDamp = smoothstep(float(0.5), float(9.0), shoreGap);

      // 4-octave directional tropical swells
      const p1 = ox.mul(0.075).add(oz.mul(0.026)).add(uTime.mul(1.42));
      const p2 = oz.mul(0.092).sub(ox.mul(0.034)).sub(uTime.mul(1.08));
      const p3 = ox.mul(0.175).add(oz.mul(0.145)).add(uTime.mul(2.12));
      const p4 = ox.mul(0.31).sub(oz.mul(0.26)).sub(uTime.mul(2.85));

      const w1 = sin(p1).mul(0.35);
      const w2 = cos(p2).mul(0.25);
      const w3 = sin(p3).mul(0.13);
      const w4 = cos(p4).mul(0.065);
      const waveH = w1.add(w2).add(w3).add(w4).mul(shoreDamp);

      oceanMat.positionNode = positionLocal.add(vec3(0, waveH, 0));

      // Analytical swell derivatives + high-frequency capillary shimmer ripples
      const cap1 = ox.mul(0.88).add(oz.mul(0.64)).add(uTime.mul(3.5));
      const cap2 = ox.mul(1.52).sub(oz.mul(1.22)).sub(uTime.mul(4.3));
      const cap3 = ox.mul(2.85).add(oz.mul(2.4)).add(uTime.mul(5.6));

      const dHx = cos(p1)
        .mul(0.35 * 0.075)
        .add(sin(p2).mul(0.25 * 0.034))
        .add(cos(p3).mul(0.13 * 0.175))
        .sub(sin(p4).mul(0.065 * 0.31))
        .add(cos(cap1).mul(0.055))
        .add(cos(cap2).mul(0.04))
        .add(cos(cap3).mul(0.025));

      const dHz = cos(p1)
        .mul(0.35 * 0.026)
        .sub(sin(p2).mul(0.25 * 0.092))
        .add(cos(p3).mul(0.13 * 0.145))
        .add(sin(p4).mul(0.065 * 0.26))
        .add(sin(cap1).mul(0.05))
        .sub(sin(cap2).mul(0.036))
        .add(sin(cap3).mul(0.024));

      const waveNormalW = normalize(vec3(dHx.mul(-2.8), float(1.0), dHz.mul(-2.8)));
      const waterNdv = clamp(dot(waveNormalW, viewDirW), float(0), float(1));
      const waterFresnel = pow(float(1).sub(waterNdv), float(4.8));

      // Deep tropical absorption gradient: luminous turquoise shallows (#1E8A8C) -> rich coastal teal (#156E78) -> deep bay (#0A3C52)
      const shoreDist = clamp(shoreGap.div(74), float(0), float(1));
      const shallowsTurquoise = color('#1e8a8c');
      const midCoastalTeal = color('#156e78');
      const deepBayTeal = color('#0a3c52');
      const stormTeal = color('#123240');

      let seaColor = mix(shallowsTurquoise, midCoastalTeal, smoothstep(float(0.0), float(0.34), shoreDist));
      seaColor = mix(seaColor, deepBayTeal, smoothstep(float(0.24), float(0.95), shoreDist));
      seaColor = mix(seaColor, stormTeal, uRain.mul(0.45));

      // Swell trough-vs-crest depth contrast
      const crestFactor = smoothstep(float(-0.26), float(0.42), waveH);
      const seaBody = mix(seaColor.mul(0.76), mix(seaColor, color('#2fb0aa'), float(0.38)), crestFactor);

      // Custom live turquoise-teal environment radiance prevents bright sunset PMREM horizon from bleaching Manila Bay!
      const oceanSkyEnv = mix(
        mix(color('#1c7d86'), color('#3c788a'), uSunset.mul(0.55)),
        color('#12263e'),
        clamp(uNight.mul(0.82).add(uRain.mul(0.38)), float(0), float(1)),
      );
      oceanMat.envNode = mix(color('#0d4f5e'), oceanSkyEnv, waterFresnel.mul(0.55)).mul(
        mix(float(0.38), float(0.18), uNight),
      );

      // Subsurface tropical turquoise-teal scatter depth (unmistakably rich coastal teal under sunset light & fog)
      const subsurfaceTeal = mix(
        color('#0c4f60'),
        color('#2aa6a2'),
        crestFactor.mul(0.72).add(float(1).sub(shoreDist).mul(0.28)),
      );
      const subsurfaceGlow = subsurfaceTeal.mul(
        float(0.18).mul(float(1).sub(uNight.mul(0.74))).mul(float(1).sub(uRain.mul(0.45))),
      );

      // Tight sparkling golden-coral sunset specular path aligned toward uSunDir (pow 96 & 220)
      const sunFlatDir = normalize(vec3(sunDirN.x, max(sunDirN.y, float(0.14)), sunDirN.z));
      const halfSun = normalize(sunFlatDir.add(viewDirW));
      const ndh = max(dot(waveNormalW, halfSun), float(0));
      const sparklePinpoints = pow(ndh, float(220)).mul(2.9);
      const sunsetPathRibbon = pow(ndh, float(96)).mul(0.95);
      const sunVis = float(1).sub(uRain.mul(0.75)).mul(float(1).sub(uNight.mul(0.8)));
      const sunsetGold = mix(uSunColor, color('#ffc46b'), uSunset.mul(0.55));
      const sunsetCoral = color('#f0825f');
      const sunPathGlow = sunsetGold
        .mul(sparklePinpoints)
        .add(mix(sunsetGold, sunsetCoral, uSunset.mul(0.5)).mul(sunsetPathRibbon))
        .mul(sunVis);
      const moonPathGlow = color('#9cc4f0').mul(
        pow(ndh, float(96)).mul(0.42).mul(uNight).mul(float(1).sub(uRain.mul(0.55))),
      );

      // Crisp white breaking shoreline & pier piling foam crests hugging shoreX = -175
      const shoreWarp = sin(oz.mul(0.14).add(uTime.mul(0.75)))
        .mul(1.6)
        .add(cos(oz.mul(0.31).sub(uTime.mul(1.15))).mul(0.85));
      const warpedGap = max(float(0), shoreGap.add(shoreWarp));

      const surgeFoam = smoothstep(float(5.2), float(0.35), warpedGap).mul(
        smoothstep(float(0.18), float(0.7), sin(oz.mul(0.38).add(uTime.mul(2.4))).mul(0.5).add(0.5)),
      );
      const crestPhase = warpedGap.mul(0.5).add(uTime.mul(2.25));
      const ribbon1 = smoothstep(float(0.68), float(0.93), sin(crestPhase).mul(0.5).add(0.5));
      const ribbon2 = smoothstep(float(0.74), float(0.96), cos(crestPhase.mul(1.62).sub(0.8)).mul(0.5).add(0.5));
      const foamLace = organicNoise2D(ox.sub(uTime.mul(1.0)), oz, 0.45);
      const breakerZone = smoothstep(float(28.0), float(2.5), warpedGap);
      const breakerFoam = ribbon1
        .mul(0.92)
        .add(ribbon2.mul(0.62))
        .mul(breakerZone)
        .mul(smoothstep(float(0.32), float(0.68), foamLace));

      // Crisp white foam collar around Sunset Pier pilings (x in [-242, -174], z in [-16, 16])
      const pierDx = max(max(float(-242).sub(ox), float(0)), ox.sub(float(-174)));
      const pierDz = max(max(float(-16).sub(oz), float(0)), oz.sub(float(16)));
      const pierDist = pierDx.add(pierDz);
      const pierFoam = smoothstep(float(5.5), float(0.45), pierDist).mul(
        smoothstep(float(0.25), float(0.72), sin(ox.mul(0.48).add(oz.mul(0.42)).add(uTime.mul(2.6))).mul(0.5).add(0.5)),
      );

      const totalFoam = clamp(
        surgeFoam.mul(0.96).add(breakerFoam.mul(0.92)).add(pierFoam.mul(0.76)),
        float(0),
        float(1),
      );
      const foamColor = mix(color('#fbf9f4'), color('#fff2e0'), uSunset.mul(0.2));

      oceanMat.colorNode = mix(seaBody, foamColor, totalFoam.mul(0.95));
      oceanMat.roughnessNode = mix(float(0.38), float(0.76), totalFoam);
      // Pure dielectric water keeps deep turquoise-teal rich
      oceanMat.metalnessNode = mix(float(0.05), float(0.02), totalFoam);
      oceanMat.emissiveNode = subsurfaceGlow
        .add(sunPathGlow)
        .add(moonPathGlow)
        .mul(float(1).sub(totalFoam.mul(0.78)))
        .add(foamColor.mul(totalFoam.mul(0.18).mul(float(1).sub(uNight.mul(0.72)))));

      // -----------------------------------------------------------------------
      // 3. CBD Glass Towers (reflective curtain-wall glazing + warm/cool lit interiors)
      // -----------------------------------------------------------------------
      const cbdConfigs = [
        { base: '#3d7484', warmTint: '#ffd38c', coolTint: '#8fe3ff', seed: 1.7 },
        { base: '#345e7b', warmTint: '#ffca7a', coolTint: '#7dd3fc', seed: 3.1 },
        { base: '#497d82', warmTint: '#ffe0a3', coolTint: '#99f6e4', seed: 5.3 },
        { base: '#4a6e7e', warmTint: '#ffb978', coolTint: '#a5d8ff', seed: 7.9 },
      ];

      const cbdTowerMaterials = cbdConfigs.map((cfg) => {
        const mat = register(new MeshStandardNodeMaterial());
        const glassBase = color(cfg.base);
        const texSample = textures.cbdGlass ? texture(textures.cbdGlass) : null;
        const emSample = textures.cbdGlassEmissive ? texture(textures.cbdGlassEmissive) : null;

        const heightGrad = clamp(positionWorld.y.div(78), float(0), float(1));
        const facadeBase = mix(glassBase.mul(0.86), mix(glassBase, color('#75aeb8'), float(0.32)), heightGrad);
        const curtainAlbedo = texSample ? texSample.rgb.mul(facadeBase).mul(1.62) : facadeBase;

        const glassSunRefl = uSunColor.mul(
          sunFacing.mul(baseFresnel.mul(0.55).add(0.1)).mul(uSunset.mul(0.75).add(0.25)),
        );
        const glassCoolRim = coolTealRim.mul(coolFacing.mul(baseFresnel.mul(0.24)));

        const floorHash = sin(positionWorld.y.mul(0.45).add(positionWorld.x.mul(0.19)).add(cfg.seed))
          .mul(cos(positionWorld.z.mul(0.23).add(positionWorld.y.mul(0.31))))
          .mul(0.5)
          .add(0.5);
        const interiorTint = mix(
          color(cfg.coolTint),
          color(cfg.warmTint),
          smoothstep(float(0.28), float(0.72), floorHash),
        );
        const windowIntensity = float(0.12).add(uSunset.mul(0.26)).add(uNight.mul(1.6)).add(uRain.mul(0.28));
        const windowGlow = emSample
          ? emSample.rgb.mul(interiorTint).mul(windowIntensity)
          : interiorTint.mul(float(0.12).mul(windowIntensity));

        mat.colorNode = mix(curtainAlbedo, color('#bddde3'), baseFresnel.mul(0.2));
        mat.roughnessNode = clamp(
          mix(float(0.2), float(0.06), baseFresnel).sub(uRain.mul(0.05)),
          float(0.04),
          float(0.35),
        );
        mat.metalnessNode = mix(float(0.76), float(0.92), baseFresnel);
        mat.emissiveNode = windowGlow.add(glassSunRefl.mul(0.28)).add(glassCoolRim.mul(0.18));
        return mat;
      });

      // -----------------------------------------------------------------------
      // 4. Old Town Painted Stucco / Limestone Plaster (TSL)
      // -----------------------------------------------------------------------
      const oldTownWallMaterial = register(new MeshStandardNodeMaterial());
      const stuccoNoise = organicNoise2D(
        positionWorld.x.add(positionWorld.y.mul(0.6)),
        positionWorld.z.sub(positionWorld.y.mul(0.4)),
        0.22,
      );
      const stuccoMicro = fineMicroGrain(positionWorld.x.add(positionWorld.z), positionWorld.y).mul(0.02);
      const groundWeather = smoothstep(float(2.2), float(0.0), positionWorld.y);

      const creamPlaster = color('#e8decb');
      const warmOchrePlaster = color('#dcbf9e');
      const coralBlush = color('#e09d86');
      let plasterTint = mix(warmOchrePlaster, creamPlaster, stuccoNoise);
      plasterTint = mix(plasterTint, coralBlush, smoothstep(float(0.58), float(0.86), stuccoNoise).mul(0.16));
      plasterTint = mix(plasterTint, color('#91826e'), groundWeather.mul(0.26));
      plasterTint = mix(plasterTint, plasterTint.mul(0.74), uRain.mul(0.34));

      const wallTex = textures.oldTownWall ? texture(textures.oldTownWall) : null;
      const wallColBase = wallTex ? wallTex.rgb.mul(plasterTint).mul(1.12) : plasterTint;
      oldTownWallMaterial.colorNode = wallColBase.add(vec3(stuccoMicro, stuccoMicro, stuccoMicro));
      oldTownWallMaterial.roughnessNode = mix(float(0.85), float(0.46), uRain.mul(0.6));
      oldTownWallMaterial.metalnessNode = float(0.03);
      oldTownWallMaterial.emissiveNode = uSunColor
        .mul(sunFacing.mul(baseFresnel.mul(0.08).add(0.015)).mul(float(1).sub(uNight.mul(0.85))))
        .add(coolTealRim.mul(coolFacing.mul(baseFresnel.mul(0.075).add(0.015))))
        .add(warmGoldTint.mul(uNight.mul(0.04)));

      // -----------------------------------------------------------------------
      // 5. Heritage Coastal Seawall (Sharp Coral-Stone Ashlar Masonry)
      // -----------------------------------------------------------------------
      const seawallMaterial = register(new MeshStandardNodeMaterial());
      const stoneNoise = organicNoise2D(positionWorld.x.add(positionWorld.z), positionWorld.y.mul(1.4), 0.32);
      // Sharp mortar seams centered at sin == 0 (maximum slope -> crisp narrow stone joints!)
      const ashlarH = float(1).sub(smoothstep(float(0.0), float(0.075), abs(sin(positionWorld.y.mul(4.8)))));
      const ashlarV = float(1).sub(
        smoothstep(
          float(0.0),
          float(0.045),
          abs(sin(positionWorld.z.mul(1.4).add(floor(positionWorld.y.mul(1.53)).mul(1.57)))),
        ),
      );
      const ashlarSeam = max(ashlarH, ashlarV.mul(0.75));
      const sprayDamp = smoothstep(float(0.68), float(0.0), positionWorld.y);
      const stoneGrain = fineMicroGrain(positionWorld.z, positionWorld.y).mul(0.025);

      let seawallCol = mix(color('#b5a690'), color('#cbbda7'), stoneNoise);
      seawallCol = mix(seawallCol, color('#7a6f60'), ashlarSeam.mul(0.42));
      seawallCol = mix(seawallCol, color('#686357'), sprayDamp.mul(0.38));
      seawallCol = mix(seawallCol, seawallCol.mul(0.72), uRain.mul(0.4));

      seawallMaterial.colorNode = seawallCol.add(vec3(stoneGrain, stoneGrain, stoneGrain));
      seawallMaterial.roughnessNode = mix(
        float(0.86),
        float(0.34),
        clamp(uRain.mul(0.7).add(sprayDamp.mul(0.4)), float(0), float(1)),
      );
      seawallMaterial.metalnessNode = mix(float(0.04), float(0.16), uRain);
      seawallMaterial.emissiveNode = coolTealRim.mul(coolFacing.mul(baseFresnel.mul(0.05)));

      // -----------------------------------------------------------------------
      // 6. Roxas Baywalk Warm Sandstone-Cream Promenade (sharp fine paver lines, zero glare)
      // -----------------------------------------------------------------------
      const promenadeMaterial = register(new MeshStandardNodeMaterial());
      const px = positionWorld.x;
      const pz = positionWorld.z;

      // Crisp 1.4m sandstone pavers with razor-sharp narrow mortar lines (sin == 0 crossings)
      const paverScale = 2.24; // PI / 2.24 ~= 1.40m paver grid
      const rowIdx = floor(pz.mul(paverScale / Math.PI));
      const staggeredX = px.add(rowIdx.mul(0.7));
      const jointX = float(1).sub(smoothstep(float(0.0), float(0.048), abs(sin(staggeredX.mul(paverScale)))));
      const jointZ = float(1).sub(smoothstep(float(0.0), float(0.048), abs(sin(pz.mul(paverScale)))));
      const paverJoint = max(jointX, jointZ);

      // Per-paver subtle travertine tonal variation + crisp micro-stone grain
      const cellX = floor(staggeredX.mul(paverScale / Math.PI));
      const cellZ = rowIdx;
      const tileTone = sin(cellX.mul(12.9898).add(cellZ.mul(78.233))).mul(0.5).add(0.5);
      const stoneMicro = fineMicroGrain(px, pz).mul(0.018);

      // Subtle rain puddles on the promenade during monsoon
      const promPuddleNoise = organicNoise2D(px.add(9.4), pz.sub(5.2), 0.16);
      const promPuddle = smoothstep(float(0.58), float(0.63), promPuddleNoise).mul(
        smoothstep(float(0.15), float(0.45), uRain),
      );

      // Warm sandstone cream (#DED3BE target in sunlight -> #c9bda6 to #d9cdb7 base for ACES 1.22)
      let promCol = mix(color('#c6b9a3'), color('#d8ccb6'), tileTone.mul(0.72).add(0.14));
      promCol = mix(promCol, color('#968875'), paverJoint.mul(0.44));
      promCol = mix(promCol, promCol.mul(0.68), uRain.mul(0.45));
      promCol = mix(promCol, color('#63686f'), promPuddle.mul(0.42));

      promenadeMaterial.colorNode = promCol.add(vec3(stoneMicro, stoneMicro, stoneMicro));
      promenadeMaterial.roughnessNode = clamp(
        mix(
          mix(float(0.78).add(paverJoint.mul(0.12)), float(0.36), uRain.mul(0.75)),
          float(0.05),
          promPuddle,
        ),
        float(0.04),
        float(0.92),
      );
      promenadeMaterial.metalnessNode = mix(mix(float(0.03), float(0.14), uRain), float(0.72), promPuddle);
      promenadeMaterial.emissiveNode = color('#8bb3bc')
        .mul(promPuddle.mul(pow(float(1).sub(ndv), float(4.0)).mul(0.24)));

      // -----------------------------------------------------------------------
      // 7. Urban Ground Landmass (Sunlit Olive #545946 + Warm Limestone Earth)
      // -----------------------------------------------------------------------
      const groundMaterial = register(new MeshStandardNodeMaterial());
      const turfPatch = organicNoise2D(positionWorld.x, positionWorld.z, 0.05);
      const turfGrain = fineMicroGrain(positionWorld.x, positionWorld.z).mul(0.022);
      const baySandBlend = smoothstep(float(-112), float(-156), positionWorld.x);

      let groundCol = mix(color('#4e5441'), color('#666e56'), turfPatch);
      groundCol = mix(groundCol, color('#a89b84'), baySandBlend.mul(0.42));
      groundCol = mix(groundCol, groundCol.mul(0.72), uRain.mul(0.38));

      groundMaterial.colorNode = groundCol.add(vec3(turfGrain, turfGrain, turfGrain));
      groundMaterial.roughnessNode = mix(float(0.9), float(0.44), uRain.mul(0.7));
      groundMaterial.metalnessNode = mix(float(0.02), float(0.14), uRain);
      groundMaterial.emissiveNode = coolTealRim.mul(baseFresnel.mul(0.025).mul(float(1).sub(uNight)));

      // -----------------------------------------------------------------------
      // 8. Streetlamp & Festoon Emissive Bulbs (Manila Gold & Warm Coral)
      // -----------------------------------------------------------------------
      const lampBulbMaterial = register(
        new THREE.MeshStandardMaterial({
          color: '#fdf5df',
          emissive: new THREE.Color('#e8b254'),
          emissiveIntensity: 1.5,
          roughness: 0.18,
        }),
      );

      const festoonBulbMaterial = register(
        new THREE.MeshStandardMaterial({
          color: '#fff5ea',
          emissive: new THREE.Color('#f29263'),
          emissiveIntensity: 2.1,
          roughness: 0.15,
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
        updateUniforms: ({ time, rainIntensity, nightFactor, sunDir, sunColor }) => {
          uTime.value = time;
          uRain.value = rainIntensity;
          uNight.value = nightFactor;
          uSunDir.value.copy(sunDir).normalize();
          uSunColor.value.copy(sunColor);
          uSunset.value =
            THREE.MathUtils.clamp(1 - Math.abs(uSunDir.value.y - 0.12) / 0.36, 0, 1) *
            (1 - nightFactor * 0.42);

          lampBulbMaterial.emissiveIntensity =
            0.35 + uSunset.value * 0.95 + nightFactor * 3.1 + rainIntensity * 1.15;
          festoonBulbMaterial.emissiveIntensity =
            0.65 + uSunset.value * 1.1 + nightFactor * 2.9 + rainIntensity * 0.95;
        },
        dispose: () => {
          for (const m of disposable) m.dispose();
        },
      };
    } catch {
      // Fallback cleanly to standard materials below if node compilation fails
    }
  }

  // ---------------------------------------------------------------------------
  // Standard WebGL2 / WebGL fallback materials (harmonized to MAYNILA palette)
  // ---------------------------------------------------------------------------
  const roadStd = register(
    new THREE.MeshStandardMaterial({
      color: '#3f444d',
      map: textures.roadAsphalt ?? undefined,
      roughness: 0.82,
      metalness: 0.05,
    }),
  );

  const oceanStd = register(
    new THREE.MeshStandardMaterial({
      color: '#1e767d',
      emissive: new THREE.Color('#0f4452'),
      emissiveIntensity: 0.24,
      roughness: 0.16,
      metalness: 0.28,
    }),
  );

  const cbdColors = ['#3d7484', '#345e7b', '#497d82', '#4a6e7e'];
  const cbdTowerMaterials = cbdColors.map((hex) =>
    register(
      new THREE.MeshStandardMaterial({
        color: hex,
        map: textures.cbdGlass ?? undefined,
        emissive: new THREE.Color('#ffd48a'),
        emissiveMap: textures.cbdGlassEmissive ?? undefined,
        emissiveIntensity: 0.24,
        roughness: 0.18,
        metalness: 0.78,
      }),
    ),
  );

  const oldTownWallMaterial = register(
    new THREE.MeshStandardMaterial({
      color: '#e6dcc8',
      map: textures.oldTownWall ?? undefined,
      roughness: 0.85,
      metalness: 0.03,
    }),
  );

  const seawallMaterial = register(
    new THREE.MeshStandardMaterial({ color: '#c0b29d', roughness: 0.86, metalness: 0.04 }),
  );
  const promenadeMaterial = register(
    new THREE.MeshStandardMaterial({ color: '#d4c8b2', roughness: 0.78, metalness: 0.04 }),
  );
  const groundMaterial = register(
    new THREE.MeshStandardMaterial({ color: '#5c644f', roughness: 0.9, metalness: 0.02 }),
  );
  const lampBulbMaterial = register(
    new THREE.MeshStandardMaterial({
      color: '#fdf5df',
      emissive: new THREE.Color('#e8b254'),
      emissiveIntensity: 1.5,
      roughness: 0.18,
    }),
  );
  const festoonBulbMaterial = register(
    new THREE.MeshStandardMaterial({
      color: '#fff5ea',
      emissive: new THREE.Color('#f29263'),
      emissiveIntensity: 2.1,
      roughness: 0.15,
    }),
  );

  const dryRoadColor = new THREE.Color('#3f444d');
  const wetRoadColor = new THREE.Color('#1a212c');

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
      roadStd.roughness = THREE.MathUtils.lerp(0.82, 0.12, rainIntensity);
      roadStd.metalness = THREE.MathUtils.lerp(0.05, 0.68, rainIntensity);
      roadStd.color.copy(dryRoadColor).lerp(wetRoadColor, rainIntensity * 0.72);
      oceanStd.emissive.copy(sunColor).multiplyScalar(0.1 + sunset * 0.16 + (1 - nightFactor) * 0.1);
      const windowGlow = 0.12 + sunset * 0.25 + nightFactor * 1.55 + rainIntensity * 0.26;
      for (const m of cbdTowerMaterials) {
        (m as THREE.MeshStandardMaterial).emissiveIntensity = windowGlow;
      }
      lampBulbMaterial.emissiveIntensity = 0.35 + sunset * 0.95 + nightFactor * 3.1 + rainIntensity * 1.15;
      festoonBulbMaterial.emissiveIntensity = 0.65 + sunset * 1.1 + nightFactor * 2.9 + rainIntensity * 0.95;
    },
    dispose: () => {
      for (const m of disposable) m.dispose();
    },
  };
}
