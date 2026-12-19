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
  const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 16);
  tireGeo.rotateZ(Math.PI * 0.5);
  const tire = new THREE.Mesh(
    tireGeo,
    new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.9 }),
  );
  tire.castShadow = true;
  pivot.add(tire);

  const rimGeo = new THREE.CylinderGeometry(radius * 0.58, radius * 0.58, width + 0.03, 10);
  rimGeo.rotateZ(Math.PI * 0.5);
  const rim = new THREE.Mesh(
    rimGeo,
    new THREE.MeshStandardMaterial({ color: rimColor, metalness: 0.85, roughness: 0.2 }),
  );
  pivot.add(rim);
  return pivot;
}

export function createVehicleRig(
  type: VehicleType,
  textures: ProceduralTexturePack,
  colorIndex = 0,
): VehicleRig {
  const spec = VEHICLE_SPECS[type];
  const root = new THREE.Group();

  const headLightsMat = new THREE.MeshStandardMaterial({
    color: '#fef9c3',
    emissive: new THREE.Color('#fef08a'),
    emissiveIntensity: 2.2,
    roughness: 0.15,
  });
  const brakeLightsMat = new THREE.MeshStandardMaterial({
    color: '#991b1b',
    emissive: new THREE.Color('#ef4444'),
    emissiveIntensity: 0.8,
    roughness: 0.25,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: '#e2e8f0',
    metalness: 0.92,
    roughness: 0.16,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: '#0f172a',
    metalness: 0.85,
    roughness: 0.12,
    transparent: true,
    opacity: 0.82,
  });

  const wheels: THREE.Object3D[] = [];

  if (type === 'jeepney') {
    const liveryTex =
      textures.jeepneyLiveries.length > 0
        ? textures.jeepneyLiveries[colorIndex % textures.jeepneyLiveries.length]
        : undefined;
    const solidColors = ['#dc2626', '#0284c7', '#16a34a'];
    const solidMat = new THREE.MeshStandardMaterial({
      color: solidColors[colorIndex % solidColors.length],
      roughness: 0.34,
      metalness: 0.35,
    });
    const bodySideMat = new THREE.MeshStandardMaterial({
      color: liveryTex ? '#ffffff' : solidColors[colorIndex % solidColors.length],
      map: liveryTex,
      roughness: 0.34,
      metalness: 0.35,
    });
    const rearTrimMat = new THREE.MeshStandardMaterial({
      color: '#1e293b',
      roughness: 0.4,
      metalness: 0.5,
    });
    const roofMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.3, metalness: 0.25 });

    // Elongated chrome front hood
    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.82, 1.55), chromeMat);
    hood.position.set(0, 0.42, 1.88);
    hood.castShadow = true;
    root.add(hood);

    // Classic ornate chrome bumper & grille bars
    const bumper = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.34, 0.35), chromeMat);
    bumper.position.set(0, 0.08, 2.75);
    root.add(bumper);

    const ornament = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.48, 6), new THREE.MeshStandardMaterial({ color: '#facc15', metalness: 0.9, roughness: 0.2 }));
    ornament.position.set(0, 1.0, 2.45);
    root.add(ornament);

    // Main lower painted flank body (per-face materials so livery text is crisp on flanks only!)
    const lowerBody = new THREE.Mesh(
      new THREE.BoxGeometry(2.08, 0.85, 3.9),
      [bodySideMat, bodySideMat, solidMat, rearTrimMat, solidMat, solidMat],
    );
    lowerBody.position.set(0, 0.38, -0.78);
    lowerBody.castShadow = true;
    root.add(lowerBody);

    // Classic rear chrome step-bumper & grab rail
    const rearStep = new THREE.Mesh(new THREE.BoxGeometry(2.12, 0.16, 0.36), chromeMat);
    rearStep.position.set(0, 0.02, -2.76);
    root.add(rearStep);
    const rearStripe = new THREE.Mesh(
      new THREE.BoxGeometry(1.94, 0.16, 0.06),
      new THREE.MeshStandardMaterial({ color: '#facc15', roughness: 0.35 }),
    );
    rearStripe.position.set(0, 0.26, -2.74);
    root.add(rearStripe);

    // Canopy roof & side pillars
    const roof = new THREE.Mesh(new THREE.BoxGeometry(2.12, 0.22, 4.05), roofMat);
    roof.position.set(0, 1.72, -0.72);
    roof.castShadow = true;
    root.add(roof);

    // Roof luggage rails
    for (const sx of [-0.95, 0.95]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, 3.6), chromeMat);
      rail.position.set(sx, 1.9, -0.72);
      root.add(rail);
    }

    // Side bench seats inside open rear cabin
    const benchMat = new THREE.MeshStandardMaterial({ color: '#7f1d1d', roughness: 0.8 });
    for (const sx of [-0.74, 0.74]) {
      const bench = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.26, 3.1), benchMat);
      bench.position.set(sx, 0.62, -0.95);
      root.add(bench);
    }

    // Cabin pillars
    for (const sx of [-0.96, 0.96]) {
      for (const sz of [1.1, -0.1, -1.35, -2.58]) {
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.98, 0.11), chromeMat);
        pillar.position.set(sx, 1.22, sz);
        root.add(pillar);
      }
    }

    // Split windshield + glowing Jeepney route signboard
    const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.68, 0.1), glassMat);
    windshield.position.set(0, 1.18, 1.18);
    windshield.rotation.x = -0.15;
    root.add(windshield);

    const signMat = new THREE.MeshStandardMaterial({
      color: textures.jeepneySignboard ? '#ffffff' : '#facc15',
      map: textures.jeepneySignboard ?? undefined,
      emissive: new THREE.Color('#fde047'),
      emissiveMap: textures.jeepneySignboard ?? undefined,
      emissiveIntensity: 0.85,
    });
    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.34, 0.08), signMat);
    signBoard.position.set(0, 1.56, 1.26);
    root.add(signBoard);

    // Quad classic Jeepney headlights
    for (const sx of [-0.72, -0.45, 0.45, 0.72]) {
      const hl = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.1, 10), headLightsMat);
      hl.rotation.x = Math.PI * 0.5;
      hl.position.set(sx, 0.52, 2.66);
      root.add(hl);
    }

    // Rear taillights
    for (const sx of [-0.78, 0.78]) {
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 0.1), brakeLightsMat);
      tl.position.set(sx, 0.48, -2.74);
      root.add(tl);
    }

    for (let i = 0; i < spec.wheels.length; i++) {
      const w = makeWheelMesh(spec.wheelRadius, spec.wheelWidth, '#cbd5e1');
      root.add(w);
      wheels.push(w);
    }
  } else if (type === 'tricycle') {
    const colorHex = TRICYCLE_PALETTES[colorIndex % TRICYCLE_PALETTES.length];
    const sidecarSolidMat = new THREE.MeshStandardMaterial({
      color: colorHex,
      roughness: 0.4,
      metalness: 0.25,
    });
    const sidecarMat = new THREE.MeshStandardMaterial({
      color: textures.tricycleSidecar ? '#ffffff' : colorHex,
      map: textures.tricycleSidecar ?? undefined,
      roughness: 0.4,
      metalness: 0.25,
    });
    const motoMat = new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.65, roughness: 0.3 });

    // Motorcycle on left (-X)
    const motoFrame = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.52, 2.05), motoMat);
    motoFrame.position.set(-0.56, 0.22, 0);
    motoFrame.castShadow = true;
    root.add(motoFrame);

    const fuelTank = new THREE.Mesh(
      new THREE.BoxGeometry(0.38, 0.3, 0.72),
      new THREE.MeshStandardMaterial({ color: colorHex, metalness: 0.5, roughness: 0.25 }),
    );
    fuelTank.position.set(-0.56, 0.58, 0.32);
    root.add(fuelTank);

    const handlebars = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.08, 0.08), chromeMat);
    handlebars.position.set(-0.56, 0.86, 0.68);
    root.add(handlebars);

    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.16, 0.75), new THREE.MeshStandardMaterial({ color: '#090d16', roughness: 0.8 }));
    seat.position.set(-0.56, 0.58, -0.35);
    root.add(seat);

    // Iconic covered Philippine TODA sidecar on right (+X)
    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(1.06, 0.72, 1.85),
      [sidecarMat, sidecarMat, sidecarSolidMat, sidecarSolidMat, sidecarSolidMat, sidecarMat],
    );
    cabin.position.set(0.34, 0.24, -0.05);
    cabin.castShadow = true;
    root.add(cabin);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.12, 2.15), sidecarSolidMat);
    roof.position.set(-0.04, 1.24, -0.05);
    roof.castShadow = true;
    root.add(roof);

    for (const sx of [-0.9, 0.84]) {
      for (const sz of [0.82, -0.96]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.9, 6), chromeMat);
        post.position.set(sx, 0.8, sz);
        root.add(post);
      }
    }

    const sideWindshield = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.5, 0.08), glassMat);
    sideWindshield.position.set(0.34, 0.82, 0.84);
    root.add(sideWindshield);

    const hl = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.12, 10), headLightsMat);
    hl.rotation.x = Math.PI * 0.5;
    hl.position.set(-0.56, 0.68, 1.05);
    root.add(hl);

    const sideTl = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.08), brakeLightsMat);
    sideTl.position.set(0.34, 0.34, -0.99);
    root.add(sideTl);

    for (let i = 0; i < spec.wheels.length; i++) {
      const w = makeWheelMesh(spec.wheelRadius, spec.wheelWidth, '#94a3b8');
      // Visually keep 3 wheels for authentic tricycle silhouette (index 1 hidden inside sidecar nose)
      if (i === 1) w.visible = false;
      root.add(w);
      wheels.push(w);
    }
  } else {
    // Coastal GT Sports Car
    const colorHex = SPORTS_CAR_PALETTES[colorIndex % SPORTS_CAR_PALETTES.length];
    const paintMat = new THREE.MeshStandardMaterial({
      color: colorHex,
      metalness: 0.78,
      roughness: 0.18,
    });

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.56, 4.4), paintMat);
    chassis.position.set(0, 0.18, 0);
    chassis.castShadow = true;
    root.add(chassis);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.48, 2.05), glassMat);
    cabin.position.set(0, 0.64, -0.2);
    cabin.castShadow = true;
    root.add(cabin);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.1, 1.6), paintMat);
    roof.position.set(0, 0.9, -0.28);
    root.add(roof);

    // Sculpted rear GT wing
    const wing = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.09, 0.34), new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.3 }));
    wing.position.set(0, 0.78, -2.02);
    root.add(wing);
    for (const sx of [-0.62, 0.62]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.34, 0.18), new THREE.MeshStandardMaterial({ color: '#0f172a' }));
      strut.position.set(sx, 0.6, -2.0);
      root.add(strut);
    }

    // LED headlights & full-width taillight bar
    for (const sx of [-0.72, 0.72]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.12), headLightsMat);
      hl.position.set(sx, 0.25, 2.18);
      root.add(hl);
    }
    const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.12, 0.08), brakeLightsMat);
    tailBar.position.set(0, 0.32, -2.21);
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
