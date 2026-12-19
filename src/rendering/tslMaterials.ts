import * as THREE from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import {
  color,
  float,
  mix,
  positionLocal,
  positionWorld,
  sin,
  cos,
  smoothstep,
  uniform,
  vec3,
  normalWorld,
  cameraPosition,
  normalize,
  dot,
  pow,
  clamp,
  max,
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
      const uSunDir = uniform(new THREE.Vector3(-0.85, 0.25, 0.2).normalize());
      const uSunColor = uniform(new THREE.Color('#ff9d5c'));

      // 1. Sunlit Coastal Asphalt + Wet Monsoon Puddles (TSL)
      const roadMat = register(new MeshStandardNodeMaterial());
      const puddleNoise = sin(positionWorld.x.mul(0.11).add(cos(positionWorld.z.mul(0.09))))
        .mul(0.5)
        .add(0.5)
        .mul(
          cos(positionWorld.z.mul(0.14).sub(sin(positionWorld.x.mul(0.07))))
            .mul(0.5)
            .add(0.5),
        );
      const grain = sin(positionWorld.x.mul(1.7)).mul(cos(positionWorld.z.mul(1.9))).mul(0.04);
      const puddleMask = smoothstep(float(0.32), float(0.68), puddleNoise).mul(uRain);
      const baseAsphalt = color('#586272');
      const wetAsphalt = color('#253142');
      roadMat.colorNode = mix(baseAsphalt, wetAsphalt, uRain.mul(0.42).add(puddleMask.mul(0.3))).add(vec3(grain, grain, grain));
      roadMat.roughnessNode = mix(float(0.72), float(0.08), clamp(puddleMask.mul(1.3).add(uRain.mul(0.3)), float(0), float(1)));
      roadMat.metalnessNode = mix(float(0.06), float(0.58), puddleMask);

      // 2. Manila Bay Tropical Ocean (TSL multi-wave displacement + Fresnel sunset sheen + foam)
      const oceanMat = register(new MeshStandardNodeMaterial());
      const wave1 = sin(positionWorld.x.mul(0.075).add(uTime.mul(1.35))).mul(0.42);
      const wave2 = cos(positionWorld.z.mul(0.095).sub(uTime.mul(1.05))).mul(0.32);
      const wave3 = sin(positionWorld.x.mul(0.19).add(positionWorld.z.mul(0.16)).add(uTime.mul(2.1))).mul(0.14);
      const waveH = wave1.add(wave2).add(wave3);

      oceanMat.positionNode = positionLocal.add(vec3(0, waveH, 0));

      const viewDir = normalize(cameraPosition.sub(positionWorld));
      const fresnel = pow(clamp(float(1).sub(max(dot(normalWorld, viewDir), float(0))), float(0), float(1)), float(3.2));
      const shoreDist = clamp(float(-174).sub(positionWorld.x).div(42), float(0), float(1));
      const deepWater = color('#083b5c');
      const shallowWater = color('#0f8b8d');
      const baseSea = mix(shallowWater, deepWater, shoreDist);
      const foam = smoothstep(float(0.28), float(0.0), shoreDist).mul(
        smoothstep(float(0.1), float(0.55), sin(positionWorld.z.mul(0.22).add(uTime.mul(2.5))).mul(0.5).add(0.5)),
      );
      const sunGlint = mix(baseSea, uSunColor, fresnel.mul(0.58));
      oceanMat.colorNode = mix(sunGlint, color('#e0f7ff'), foam.mul(0.55));
      oceanMat.roughnessNode = mix(float(0.22), float(0.08), fresnel);
      oceanMat.metalnessNode = float(0.68);
      oceanMat.emissiveNode = uSunColor.mul(fresnel.mul(0.18).mul(float(1).sub(uNight.mul(0.5))));

      // 3. CBD Glass Tower Materials (high-reflectance curtain walls catching painted sky IBL)
      const cbdColors = ['#3c6782', '#305470', '#447c88', '#336478'];
      const cbdTowerMaterials = cbdColors.map((hex) => {
        const mat = register(new THREE.MeshStandardMaterial({
          color: hex,
          map: textures.cbdGlass ?? undefined,
          emissive: new THREE.Color('#ffd699'),
          emissiveMap: textures.cbdGlassEmissive ?? undefined,
          emissiveIntensity: 0.2,
          roughness: 0.16,
          metalness: 0.82,
        }));
        return mat;
      });

      const oldTownWallMaterial = register(
        new THREE.MeshStandardMaterial({
          color: '#f3ebdc',
          map: textures.oldTownWall ?? undefined,
          roughness: 0.82,
          metalness: 0.03,
        }),
      );

      const seawallMaterial = register(
        new THREE.MeshStandardMaterial({
          color: '#c4b8a6',
          roughness: 0.84,
          metalness: 0.04,
        }),
      );

      const promenadeMaterial = register(
        new THREE.MeshStandardMaterial({
          color: '#e5d7c1',
          roughness: 0.72,
          metalness: 0.04,
        }),
      );

      const groundMaterial = register(
        new THREE.MeshStandardMaterial({
          color: '#6b7568',
          roughness: 0.88,
          metalness: 0.02,
        }),
      );
      const lampBulbMaterial = register(
        new THREE.MeshStandardMaterial({
          color: '#fef3c7',
          emissive: new THREE.Color('#fbbf24'),
          emissiveIntensity: 1.5,
          roughness: 0.2,
        }),
      );

      const festoonBulbMaterial = register(
        new THREE.MeshStandardMaterial({
          color: '#fff7ed',
          emissive: new THREE.Color('#ff8a3d'),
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
          uSunDir.value.copy(sunDir);
          uSunColor.value.copy(sunColor);

          const windowGlow = 0.08 + nightFactor * 1.45 + rainIntensity * 0.22;
          for (const m of cbdTowerMaterials) {
            (m as THREE.MeshStandardMaterial).emissiveIntensity = windowGlow;
          }
          lampBulbMaterial.emissiveIntensity = 0.25 + nightFactor * 3.0 + rainIntensity * 1.2;
          festoonBulbMaterial.emissiveIntensity = 0.55 + nightFactor * 2.8 + rainIntensity * 0.9;
        },
        dispose: () => {
          for (const m of disposable) m.dispose();
        },
      };
    } catch {
      // Fallback cleanly to standard materials below if node compilation fails
    }
  }

  // Standard WebGL fallback materials
  const roadStd = register(
    new THREE.MeshStandardMaterial({
      color: '#414a5b',
      map: textures.roadAsphalt ?? undefined,
      roughness: 0.78,
      metalness: 0.06,
    }),
  );

  const oceanStd = register(
    new THREE.MeshStandardMaterial({
      color: '#0e6f84',
      emissive: new THREE.Color('#0a2d40'),
      emissiveIntensity: 0.25,
      roughness: 0.16,
      metalness: 0.72,
    }),
  );

  const cbdColors = ['#243f5e', '#1e354f', '#2f4e6c', '#1a424d'];
  const cbdTowerMaterials = cbdColors.map((hex) =>
    register(
      new THREE.MeshStandardMaterial({
        color: hex,
        map: textures.cbdGlass ?? undefined,
        emissive: new THREE.Color('#ffd38c'),
        emissiveMap: textures.cbdGlassEmissive ?? undefined,
        emissiveIntensity: 0.2,
        roughness: 0.24,
        metalness: 0.72,
      }),
    ),
  );

  const oldTownWallMaterial = register(
    new THREE.MeshStandardMaterial({
      color: '#edd4b2',
      map: textures.oldTownWall ?? undefined,
      roughness: 0.86,
      metalness: 0.05,
    }),
  );

  const seawallMaterial = register(
    new THREE.MeshStandardMaterial({ color: '#8e8a80', roughness: 0.9, metalness: 0.04 }),
  );
  const promenadeMaterial = register(
    new THREE.MeshStandardMaterial({ color: '#b8aa98', roughness: 0.78, metalness: 0.06 }),
  );
  const groundMaterial = register(
    new THREE.MeshStandardMaterial({ color: '#394140', roughness: 0.92, metalness: 0.02 }),
  );
  const lampBulbMaterial = register(
    new THREE.MeshStandardMaterial({
      color: '#fef3c7',
      emissive: new THREE.Color('#fbbf24'),
      emissiveIntensity: 1.5,
      roughness: 0.2,
    }),
  );
  const festoonBulbMaterial = register(
    new THREE.MeshStandardMaterial({
      color: '#fff7ed',
      emissive: new THREE.Color('#ff8a3d'),
      emissiveIntensity: 2.1,
      roughness: 0.15,
    }),
  );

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
    updateUniforms: ({ rainIntensity, nightFactor, sunColor }) => {
      roadStd.roughness = THREE.MathUtils.lerp(0.85, 0.16, rainIntensity);
      roadStd.metalness = THREE.MathUtils.lerp(0.08, 0.56, rainIntensity);
      roadStd.color.setHex(0x252b36).lerp(new THREE.Color('#101722'), rainIntensity * 0.55);
      oceanStd.emissive.copy(sunColor).multiplyScalar(0.16 + (1 - nightFactor) * 0.18);
      const windowGlow = 0.08 + nightFactor * 1.45 + rainIntensity * 0.22;
      for (const m of cbdTowerMaterials) {
        (m as THREE.MeshStandardMaterial).emissiveIntensity = windowGlow;
      }
      lampBulbMaterial.emissiveIntensity = 0.25 + nightFactor * 3.0 + rainIntensity * 1.2;
      festoonBulbMaterial.emissiveIntensity = 0.55 + nightFactor * 2.8 + rainIntensity * 0.9;
    },
    dispose: () => {
      for (const m of disposable) m.dispose();
    },
  };
}
