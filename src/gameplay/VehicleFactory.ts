import * as THREE from 'three';
import type { VehicleType } from '@/engine/types';
import type { ProceduralTexturePack } from '@/rendering/proceduralTextures';
import { SPORTS_CAR_PALETTES, TRICYCLE_PALETTES, VEHICLE_SPECS } from './VehicleSpecs';

export interface VehicleRig {
  root: THREE.Group;
  wheels: THREE.Object3D[];
  brakeLightsMat: THREE.MeshStandardMaterial;
  headLightsMat: THREE.MeshStandardMaterial;
  dispose: () => void;
}

function makeWheelMesh(radius: number, width: number, rimColor = '#e2e8f0'): THREE.Group {
  const pivot = new THREE.Group();

  const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 20);
  tireGeo.rotateZ(Math.PI * 0.5);
  const tire = new THREE.Mesh(
    tireGeo,
    new THREE.MeshStandardMaterial({ color: '#1b1f26', roughness: 0.85, metalness: 0.08 }),
  );
  tire.castShadow = true;
  pivot.add(tire);

  const rimMat = new THREE.MeshStandardMaterial({
    color: rimColor,
    metalness: 0.9,
    roughness: 0.16,
  });

  const rimGeo = new THREE.CylinderGeometry(radius * 0.62, radius * 0.62, width + 0.025, 14);
  rimGeo.rotateZ(Math.PI * 0.5);
  const rim = new THREE.Mesh(rimGeo, rimMat);
  pivot.add(rim);

  const hubGeo = new THREE.CylinderGeometry(radius * 0.24, radius * 0.24, width + 0.05, 10);
  hubGeo.rotateZ(Math.PI * 0.5);
  const hub = new THREE.Mesh(
    hubGeo,
    new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.8, roughness: 0.25 }),
  );
  pivot.add(hub);

  // Subtle 5-spoke detail bar
  const spokeGeo = new THREE.BoxGeometry(width + 0.04, radius * 1.05, radius * 0.13);
  for (let i = 0; i < 3; i++) {
    const spoke = new THREE.Mesh(spokeGeo, rimMat);
    spoke.rotation.x = (i / 3) * Math.PI;
    pivot.add(spoke);
  }

  return pivot;
}

function createCoupeBodyGeometry(): THREE.ExtrudeGeometry {
  // Side profile in X (z-forward) and Y (height), extruded along X width then rotated so +Z is forward
  const shape = new THREE.Shape();
  shape.moveTo(-2.18, 0.0);
  shape.lineTo(2.14, 0.0);
  shape.quadraticCurveTo(2.26, 0.06, 2.24, 0.22); // Front splitter & nose
  shape.quadraticCurveTo(2.12, 0.44, 1.38, 0.54); // Sculpted low hood
  shape.lineTo(0.68, 0.96); // Raked windshield
  shape.quadraticCurveTo(-0.08, 1.06, -0.82, 0.94); // Fastback roof
  shape.lineTo(-1.72, 0.62); // Sloped rear glass
  shape.lineTo(-2.14, 0.54); // Rear deck
  shape.quadraticCurveTo(-2.24, 0.42, -2.22, 0.14); // Rear diffuser tail
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 1.88,
    bevelEnabled: true,
    bevelThickness: 0.09,
    bevelSize: 0.08,
    bevelSegments: 3,
  });
  // Center width & rotate so shape +X becomes vehicle +Z forward
  geo.translate(0, -0.14, -0.94);
  geo.rotateY(-Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

export function createVehicleRig(
  type: VehicleType,
  textures: ProceduralTexturePack,
  colorIndex = 0,
): VehicleRig {
  const spec = VEHICLE_SPECS[type];
  const root = new THREE.Group();

  const headLightsMat = new THREE.MeshStandardMaterial({
    color: '#fffbeb',
    emissive: new THREE.Color('#fef08a'),
    emissiveIntensity: 2.2,
    roughness: 0.12,
  });
  const brakeLightsMat = new THREE.MeshStandardMaterial({
    color: '#991b1b',
    emissive: new THREE.Color('#ef4444'),
    emissiveIntensity: 0.85,
    roughness: 0.2,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: '#eef2f6',
    metalness: 0.94,
    roughness: 0.12,
  });
  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: '#22262e',
    roughness: 0.48,
    metalness: 0.35,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: '#132030',
    metalness: 0.88,
    roughness: 0.08,
    transparent: true,
    opacity: 0.84,
  });

  const wheels: THREE.Object3D[] = [];

  if (type === 'jeepney') {
    const liveryTex =
      textures.jeepneyLiveries.length > 0
        ? textures.jeepneyLiveries[colorIndex % textures.jeepneyLiveries.length]
        : undefined;
    const solidColors = ['#d9473d', '#2b8896', '#2b8a5c'];
    const solidMat = new THREE.MeshStandardMaterial({
      color: solidColors[colorIndex % solidColors.length],
      roughness: 0.3,
      metalness: 0.38,
    });
    const bodySideMat = new THREE.MeshStandardMaterial({
      color: liveryTex ? '#ffffff' : solidColors[colorIndex % solidColors.length],
      map: liveryTex,
      roughness: 0.3,
      metalness: 0.36,
    });
    const roofMat = new THREE.MeshStandardMaterial({
      color: '#f3ebdc',
      roughness: 0.3,
      metalness: 0.22,
    });
    const goldAccentMat = new THREE.MeshStandardMaterial({
      color: '#e6b84c',
      metalness: 0.88,
      roughness: 0.18,
    });

    // Sculpted rounded chrome front hood & curved fenders
    const hoodMain = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.82, 1.56), chromeMat);
    hoodMain.position.set(0, 0.44, 1.88);
    hoodMain.castShadow = true;
    root.add(hoodMain);

    const hoodCap = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.14, 1.48), chromeMat);
    hoodCap.position.set(0, 0.88, 1.86);
    root.add(hoodCap);

    // Classic curved front Jeepney fenders
    for (const sx of [-0.9, 0.9]) {
      const fender = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.42, 1.38), solidMat);
      fender.position.set(sx, 0.3, 1.9);
      fender.castShadow = true;
      root.add(fender);

      const fenderArch = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 0.38, 12, 1, false, 0, Math.PI), chromeMat);
      fenderArch.rotation.z = Math.PI * 0.5;
      fenderArch.position.set(sx, 0.12, 1.85);
      root.add(fenderArch);

      // Iconic chrome side-view mirror stalk
      const mirrorArm = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.04, 0.04), chromeMat);
      mirrorArm.position.set(sx * 1.18, 1.18, 1.24);
      root.add(mirrorArm);
      const mirrorHead = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, 0.14), chromeMat);
      mirrorHead.position.set(sx * 1.34, 1.22, 1.24);
      root.add(mirrorHead);
    }

    // Ribbed classic chrome front grille + heavy bumper
    const bumper = new THREE.Mesh(new THREE.BoxGeometry(2.18, 0.28, 0.34), chromeMat);
    bumper.position.set(0, 0.07, 2.75);
    root.add(bumper);

    const grilleBg = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.54, 0.06), darkTrimMat);
    grilleBg.position.set(0, 0.45, 2.66);
    root.add(grilleBg);
    for (let g = 0; g < 5; g++) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.04, 0.08), chromeMat);
      bar.position.set(0, 0.26 + g * 0.1, 2.68);
      root.add(bar);
    }

    // Gleaming golden leaping horse hood ornament + twin chrome antennas
    const ornamentBase = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 0.32), goldAccentMat);
    ornamentBase.position.set(0, 1.02, 2.4);
    root.add(ornamentBase);
    const ornamentCrest = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.38, 6), goldAccentMat);
    ornamentCrest.rotation.x = 0.45;
    ornamentCrest.position.set(0, 1.2, 2.48);
    root.add(ornamentCrest);

    // Main lower painted flank body (per-face materials so livery is crisp on flanks only)
    const lowerBody = new THREE.Mesh(
      new THREE.BoxGeometry(2.08, 0.86, 3.9),
      [bodySideMat, bodySideMat, solidMat, darkTrimMat, solidMat, solidMat],
    );
    lowerBody.position.set(0, 0.38, -0.78);
    lowerBody.castShadow = true;
    root.add(lowerBody);

    // Rear chrome step-bumper, yellow trim stripe & dual exhaust pipes
    const rearStep = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.16, 0.38), chromeMat);
    rearStep.position.set(0, 0.03, -2.76);
    root.add(rearStep);
    const rearStripe = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.18, 0.06), goldAccentMat);
    rearStripe.position.set(0, 0.27, -2.74);
    root.add(rearStripe);
    for (const sx of [-0.55, 0.55]) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.35, 8), chromeMat);
      pipe.rotation.x = Math.PI * 0.5;
      pipe.position.set(sx, -0.02, -2.82);
      root.add(pipe);
    }

    // Sleek beveled cream canopy roof & chrome luggage rails (low profile, no vertical fin!)
    const roof = new THREE.Mesh(new THREE.BoxGeometry(2.12, 0.18, 4.08), roofMat);
    roof.position.set(0, 1.72, -0.72);
    roof.castShadow = true;
    root.add(roof);

    const roofCrown = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.1, 3.82), roofMat);
    roofCrown.position.set(0, 1.85, -0.72);
    root.add(roofCrown);

    for (const sx of [-0.95, 0.95]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, 3.65), chromeMat);
      rail.position.set(sx, 1.94, -0.72);
      root.add(rail);
    }

    // Padded rear passenger benches
    const benchMat = new THREE.MeshStandardMaterial({ color: '#7c2d12', roughness: 0.78 });
    for (const sx of [-0.74, 0.74]) {
      const bench = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.26, 3.1), benchMat);
      bench.position.set(sx, 0.62, -0.95);
      root.add(bench);
    }

    // Cabin chrome pillars
    for (const sx of [-0.96, 0.96]) {
      for (const sz of [1.1, -0.1, -1.35, -2.58]) {
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.98, 0.11), chromeMat);
        pillar.position.set(sx, 1.22, sz);
        root.add(pillar);
      }
    }

    // Angled windshield + glowing route signboard
    const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.68, 0.1), glassMat);
    windshield.position.set(0, 1.18, 1.18);
    windshield.rotation.x = -0.16;
    root.add(windshield);

    const signMat = new THREE.MeshStandardMaterial({
      color: textures.jeepneySignboard ? '#ffffff' : '#facc15',
      map: textures.jeepneySignboard ?? undefined,
      emissive: new THREE.Color('#fde047'),
      emissiveMap: textures.jeepneySignboard ?? undefined,
      emissiveIntensity: 0.85,
    });
    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.34, 0.08), signMat);
    signBoard.position.set(0, 1.58, 1.28);
    root.add(signBoard);

    // Quad classic Jeepney headlights in chrome bezels
    for (const sx of [-0.78, -0.52, 0.52, 0.78]) {
      const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.12, 12), chromeMat);
      bezel.rotation.x = Math.PI * 0.5;
      bezel.position.set(sx, 0.52, 2.65);
      root.add(bezel);
      const hl = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.13, 12), headLightsMat);
      hl.rotation.x = Math.PI * 0.5;
      hl.position.set(sx, 0.52, 2.67);
      root.add(hl);
    }

    // Rear taillights
    for (const sx of [-0.78, 0.78]) {
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.2, 0.1), brakeLightsMat);
      tl.position.set(sx, 0.48, -2.74);
      root.add(tl);
    }

    for (let i = 0; i < spec.wheels.length; i++) {
      const w = makeWheelMesh(spec.wheelRadius, spec.wheelWidth, '#eef2f6');
      root.add(w);
      wheels.push(w);
    }
  } else if (type === 'tricycle') {
    const colorHex = TRICYCLE_PALETTES[colorIndex % TRICYCLE_PALETTES.length];
    const sidecarSolidMat = new THREE.MeshStandardMaterial({
      color: colorHex,
      roughness: 0.34,
      metalness: 0.32,
    });
    const sidecarMat = new THREE.MeshStandardMaterial({
      color: textures.tricycleSidecar ? '#ffffff' : colorHex,
      map: textures.tricycleSidecar ?? undefined,
      roughness: 0.36,
      metalness: 0.28,
    });
    const motoMat = new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.68, roughness: 0.28 });

    // Motorcycle on left (-X) with sculpted forks, teardrop tank & mudguard
    const motoFrame = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.48, 1.95), motoMat);
    motoFrame.position.set(-0.56, 0.22, 0);
    motoFrame.castShadow = true;
    root.add(motoFrame);

    for (const fx of [-0.66, -0.46]) {
      const fork = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.85, 8), chromeMat);
      fork.position.set(fx, 0.42, 0.78);
      fork.rotation.x = -0.32;
      root.add(fork);
    }

    const fuelTank = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.38, 8, 12), sidecarSolidMat);
    fuelTank.rotation.x = Math.PI * 0.5;
    fuelTank.position.set(-0.56, 0.58, 0.32);
    root.add(fuelTank);

    const handlebars = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.78, 8), chromeMat);
    handlebars.rotation.z = Math.PI * 0.5;
    handlebars.position.set(-0.56, 0.86, 0.66);
    root.add(handlebars);

    const seat = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.52, 6, 10), darkTrimMat);
    seat.rotation.x = Math.PI * 0.5;
    seat.scale.set(1.1, 1, 0.65);
    seat.position.set(-0.56, 0.56, -0.35);
    root.add(seat);

    // Sculpted Philippine TODA sidecar with curved nose cone & arched roof
    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(1.06, 0.72, 1.65),
      [sidecarMat, sidecarMat, sidecarSolidMat, sidecarSolidMat, sidecarSolidMat, sidecarMat],
    );
    cabin.position.set(0.34, 0.24, -0.14);
    cabin.castShadow = true;
    root.add(cabin);

    const noseCone = new THREE.Mesh(new THREE.CylinderGeometry(0.53, 0.53, 0.72, 12, 1, false, -Math.PI * 0.5, Math.PI), sidecarSolidMat);
    noseCone.position.set(0.34, 0.24, 0.68);
    noseCone.castShadow = true;
    root.add(noseCone);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.1, 2.15), sidecarSolidMat);
    roof.position.set(-0.04, 1.24, -0.05);
    roof.castShadow = true;
    root.add(roof);

    for (const sx of [-0.9, 0.84]) {
      for (const sz of [0.82, -0.96]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.92, 8), chromeMat);
        post.position.set(sx, 0.8, sz);
        root.add(post);
      }
    }

    const sideWindshield = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.52, 0.08), glassMat);
    sideWindshield.position.set(0.34, 0.84, 0.82);
    sideWindshield.rotation.x = -0.18;
    root.add(sideWindshield);

    const hlBezel = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.14, 12), chromeMat);
    hlBezel.rotation.x = Math.PI * 0.5;
    hlBezel.position.set(-0.56, 0.68, 0.98);
    root.add(hlBezel);
    const hl = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.16, 12), headLightsMat);
    hl.rotation.x = Math.PI * 0.5;
    hl.position.set(-0.56, 0.68, 1.0);
    root.add(hl);

    const sideTl = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.14, 0.08), brakeLightsMat);
    sideTl.position.set(0.34, 0.34, -0.99);
    root.add(sideTl);

    for (let i = 0; i < spec.wheels.length; i++) {
      const w = makeWheelMesh(spec.wheelRadius, spec.wheelWidth, '#cbd5e1');
      if (i === 1) w.visible = false;
      root.add(w);
      wheels.push(w);
    }
  } else {
    // Sculpted Coastal GT Sports Car (true extruded fastback coupe with glossy sky reflections!)
    const conceptCarColors = ['#e95d50', '#3ca8a6', '#e6b249', '#2563eb'];
    const colorHex = conceptCarColors[colorIndex % conceptCarColors.length] ?? SPORTS_CAR_PALETTES[0];
    const paintMat = new THREE.MeshStandardMaterial({
      color: colorHex,
      metalness: 0.82,
      roughness: 0.14,
    });

    const coupeBody = new THREE.Mesh(createCoupeBodyGeometry(), paintMat);
    coupeBody.castShadow = true;
    coupeBody.receiveShadow = true;
    root.add(coupeBody);

    // Tinted panoramic glass canopy overlay
    const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.44, 1.05), glassMat);
    windshield.position.set(0, 0.64, 0.44);
    windshield.rotation.x = 0.52;
    root.add(windshield);

    const sideGlass = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.34, 1.56), glassMat);
    sideGlass.position.set(0, 0.67, -0.22);
    root.add(sideGlass);

    // Carbon front splitter & rear diffuser
    const splitter = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.08, 0.45), darkTrimMat);
    splitter.position.set(0, -0.1, 2.08);
    root.add(splitter);

    const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.16, 0.38), darkTrimMat);
    diffuser.position.set(0, -0.06, -2.14);
    root.add(diffuser);

    // Dual chrome exhaust tips
    for (const sx of [-0.55, 0.55]) {
      const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.25, 10), chromeMat);
      exhaust.rotation.x = Math.PI * 0.5;
      exhaust.position.set(sx, -0.05, -2.26);
      root.add(exhaust);
    }

    // Sculpted rear GT wing
    const wing = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.08, 0.36), darkTrimMat);
    wing.position.set(0, 0.72, -2.02);
    wing.rotation.x = 0.08;
    root.add(wing);
    for (const sx of [-0.62, 0.62]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.32, 0.18), darkTrimMat);
      strut.position.set(sx, 0.54, -2.0);
      root.add(strut);
    }

    // Sleek LED headlights & full-width taillight bar
    for (const sx of [-0.68, 0.68]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.11, 0.18), headLightsMat);
      hl.position.set(sx, 0.22, 2.16);
      hl.rotation.y = sx > 0 ? -0.18 : 0.18;
      root.add(hl);
    }
    const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.11, 0.1), brakeLightsMat);
    tailBar.position.set(0, 0.34, -2.23);
    root.add(tailBar);

    for (let i = 0; i < spec.wheels.length; i++) {
      const w = makeWheelMesh(spec.wheelRadius, spec.wheelWidth, '#f8fafc');
      root.add(w);
      wheels.push(w);
    }
  }

  return {
    root,
    wheels,
    brakeLightsMat,
    headLightsMat,
    dispose: () => {
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          const m = obj.material;
          if (Array.isArray(m)) m.forEach((x) => x.dispose());
          else m.dispose();
        }
      });
    },
  };
}
