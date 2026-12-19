import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { CityLayout } from './CityLayout';
import type { MaterialRegistry } from '@/rendering/tslMaterials';
import type { ProceduralTexturePack } from '@/rendering/proceduralTextures';

export interface BuiltCity {
  group: THREE.Group;
  update: (dt: number, nightFactor: number) => void;
  dispose: () => void;
}

export function buildCity(
  layout: CityLayout,
  world: RAPIER.World,
  materials: MaterialRegistry,
  textures: ProceduralTexturePack,
): BuiltCity {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const localMaterials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    localMaterials.push(m);
    return m;
  };

  // --- 1. Ground Landmass Slab (x >= shoreX) ---
  const landW = 460;
  const landD = 620;
  const landCX = layout.shoreX + landW * 0.5;
  const landGeo = trackGeo(new THREE.BoxGeometry(landW, 4, landD));
  const landMesh = new THREE.Mesh(landGeo, materials.groundMaterial);
  landMesh.position.set(landCX, -2, 0);
  landMesh.receiveShadow = true;
  group.add(landMesh);

  const landBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(landCX, -2, 0));
  world.createCollider(RAPIER.ColliderDesc.cuboid(landW * 0.5, 2, landD * 0.5).setFriction(0.95), landBody);

  // --- 2. Manila Bay Animated Ocean Plane ---
  const oceanGeo = trackGeo(new THREE.PlaneGeometry(520, 920, 48, 48));
  oceanGeo.rotateX(-Math.PI * 0.5);
  const oceanMesh = new THREE.Mesh(oceanGeo, materials.oceanMaterial);
  oceanMesh.position.set(layout.shoreX - 245, -1.65, 0);
  oceanMesh.receiveShadow = true;
  group.add(oceanMesh);

  // --- 3. Roxas Baywalk Stone Promenade & Seawall ---
  const promW = layout.promenadeMaxX - layout.promenadeMinX;
  const promGeo = trackGeo(new THREE.BoxGeometry(promW, 0.35, 480));
  const promMesh = new THREE.Mesh(promGeo, materials.promenadeMaterial);
  promMesh.position.set(layout.promenadeMinX + promW * 0.5, 0.17, -5);
  promMesh.receiveShadow = true;
  group.add(promMesh);

  const seawallGeo = trackGeo(new THREE.BoxGeometry(1.4, 1.35, 480));
  const seawallMesh = new THREE.Mesh(seawallGeo, materials.seawallMaterial);
  seawallMesh.position.set(layout.shoreX + 0.7, 0.68, -5);
  seawallMesh.castShadow = true;
  seawallMesh.receiveShadow = true;
  group.add(seawallMesh);

  // Seawall invisible safety barrier preventing driving off into the ocean void (with pier gap!)
  const wallNorthLen = Math.abs(-245 - layout.pier.minZ);
  const wallNorthBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(layout.shoreX + 0.7, 0.9, layout.pier.minZ - wallNorthLen * 0.5),
  );
  world.createCollider(RAPIER.ColliderDesc.cuboid(0.8, 1.4, wallNorthLen * 0.5), wallNorthBody);

  const wallSouthLen = Math.abs(235 - layout.pier.maxZ);
  const wallSouthBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(layout.shoreX + 0.7, 0.9, layout.pier.maxZ + wallSouthLen * 0.5),
  );
  world.createCollider(RAPIER.ColliderDesc.cuboid(0.8, 1.4, wallSouthLen * 0.5), wallSouthBody);

  // --- 4. Sunset Pier & Animated Maynila Eye Ferris Wheel ---
  const pierW = layout.pier.maxX - layout.pier.minX;
  const pierD = layout.pier.maxZ - layout.pier.minZ;
  const pierCX = (layout.pier.minX + layout.pier.maxX) * 0.5;
  const pierCZ = (layout.pier.minZ + layout.pier.maxZ) * 0.5;
  const pierMesh = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(pierW, 0.8, pierD)),
    materials.promenadeMaterial,
  );
  pierMesh.position.set(pierCX, 0.0, pierCZ);
  pierMesh.receiveShadow = true;
  group.add(pierMesh);

  const pierBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(pierCX, 0.0, pierCZ));
  world.createCollider(RAPIER.ColliderDesc.cuboid(pierW * 0.5, 0.4, pierD * 0.5), pierBody);

  // Pier wooden rail posts
  const pierEdgeMat = trackMat(new THREE.MeshStandardMaterial({ color: '#473c35', roughness: 0.9 }));
  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(pierW, 0.7, 0.6)), pierEdgeMat);
    rail.position.set(pierCX, 0.72, pierCZ + side * (pierD * 0.5 - 0.3));
    group.add(rail);
  }
  const endRail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.6, 0.9, pierD)), pierEdgeMat);
  endRail.position.set(layout.pier.minX + 0.3, 0.8, pierCZ);
  group.add(endRail);
  const endBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(layout.pier.minX + 0.3, 0.8, pierCZ),
  );
  world.createCollider(RAPIER.ColliderDesc.cuboid(0.5, 1.2, pierD * 0.5), endBody);

  // Ferris Wheel Landmark
  const wheelGroup = new THREE.Group();
  wheelGroup.position.set(layout.pier.wheelX, 24, layout.pier.wheelZ);
  const wheelFrameMat = trackMat(new THREE.MeshStandardMaterial({ color: '#f8fafc', metalness: 0.55, roughness: 0.3 }));
  const wheelRimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#fb7185',
      emissive: new THREE.Color('#f43f5e'),
      emissiveIntensity: 1.4,
      roughness: 0.25,
    }),
  );

  // A-frame support legs
  const legGeo = trackGeo(new THREE.CylinderGeometry(0.65, 1.0, 27, 8));
  for (const sz of [-4.2, 4.2]) {
    for (const dir of [-1, 1]) {
      const leg = new THREE.Mesh(legGeo, wheelFrameMat);
      leg.position.set(layout.pier.wheelX, 11.5, layout.pier.wheelZ + sz + dir * 4.5);
      leg.rotation.x = dir * 0.34;
      leg.castShadow = true;
      group.add(leg);
    }
  }

  const wheelRotor = new THREE.Group();
  const torus = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(19, 0.55, 10, 32)), wheelRimMat);
  torus.rotation.y = Math.PI * 0.5;
  wheelRotor.add(torus);
  const innerTorus = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(13, 0.3, 8, 24)), wheelFrameMat);
  innerTorus.rotation.y = Math.PI * 0.5;
  wheelRotor.add(innerTorus);

  const gondolaColors = ['#facc15', '#38bdf8', '#fb7185', '#4ade80'];
  const spokeGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.14, 38, 6));
  const podGeo = trackGeo(new THREE.BoxGeometry(2.6, 2.2, 2.4));
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    if (i < 6) {
      const spoke = new THREE.Mesh(spokeGeo, wheelFrameMat);
      spoke.rotation.x = a;
      wheelRotor.add(spoke);
    }
    const podMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: gondolaColors[i % gondolaColors.length],
        emissive: new THREE.Color(gondolaColors[i % gondolaColors.length]),
        emissiveIntensity: 0.45,
        roughness: 0.3,
      }),
    );
    const pod = new THREE.Mesh(podGeo, podMat);
    pod.position.set(0, Math.sin(a) * 19, Math.cos(a) * 19);
    wheelRotor.add(pod);
  }
  wheelGroup.add(wheelRotor);
  group.add(wheelGroup);

  // --- 5. Road Network, Crisp Lane Markings & Zebra Crosswalks ---
  const stripeMat = trackMat(new THREE.MeshStandardMaterial({ color: '#f3ebdc', roughness: 0.55 }));
  const yellowLineMat = trackMat(new THREE.MeshStandardMaterial({ color: '#e5b84c', roughness: 0.5 }));
  const curbMat = trackMat(new THREE.MeshStandardMaterial({ color: '#d8cbb8', roughness: 0.78 }));

  for (const r of layout.roads) {
    const w = r.axis === 'x' ? r.length : r.width;
    const d = r.axis === 'x' ? r.width : r.length;
    const roadMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, 0.08, d)), materials.roadMaterial);
    roadMesh.position.set(r.x, r.axis === 'z' ? 0.04 : 0.05, r.z);
    roadMesh.receiveShadow = true;
    group.add(roadMesh);

    // Subtle light-stone road edge curbs
    for (const side of [-1, 1]) {
      const curb = new THREE.Mesh(
        trackGeo(
          r.axis === 'z'
            ? new THREE.BoxGeometry(0.65, 0.16, r.length)
            : new THREE.BoxGeometry(r.length, 0.16, 0.65),
        ),
        curbMat,
      );
      curb.position.set(
        r.axis === 'z' ? r.x + side * (r.width * 0.5 + 0.3) : r.x,
        0.08,
        r.axis === 'x' ? r.z + side * (r.width * 0.5 + 0.3) : r.z,
      );
      curb.receiveShadow = true;
      group.add(curb);
    }

    // Center lane dashes
    const dashCount = Math.floor(r.length / 18);
    const dashGeo = trackGeo(
      r.axis === 'z'
        ? new THREE.BoxGeometry(0.32, 0.02, 7.5)
        : new THREE.BoxGeometry(7.5, 0.02, 0.32),
    );
    for (let k = 0; k < dashCount; k++) {
      const offset = -r.length * 0.5 + 10 + k * 18;
      const dash = new THREE.Mesh(dashGeo, r.isBaywalk ? yellowLineMat : stripeMat);
      dash.position.set(
        r.axis === 'x' ? r.x + offset : r.x,
        0.1,
        r.axis === 'z' ? r.z + offset : r.z,
      );
      group.add(dash);
    }
  }

  // Crisp white zebra crosswalks at every city intersection
  const cwBarNS = trackGeo(new THREE.BoxGeometry(0.95, 0.025, 3.2));
  const cwBarEW = trackGeo(new THREE.BoxGeometry(3.2, 0.025, 0.95));
  for (const ax of layout.nsAvenues) {
    for (const ez of layout.ewStreets) {
      for (const s of [-1, 1]) {
        for (let b = -2; b <= 2; b++) {
          const barZ = new THREE.Mesh(cwBarNS, stripeMat);
          barZ.position.set(ax + b * 2.4, 0.105, ez + s * 10.5);
          group.add(barZ);

          const barX = new THREE.Mesh(cwBarEW, stripeMat);
          barX.position.set(ax + s * 11.2, 0.105, ez + b * 2.4);
          group.add(barX);
        }
      }
    }
  }

  // Old Town Cobblestone Central Plaza + Heritage Fountain
  const plazaGeo = trackGeo(new THREE.BoxGeometry(84, 0.14, 84));
  const plazaMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#c7b5a1',
      map: textures.cobblestone ?? undefined,
      roughness: 0.88,
    }),
  );
  const plazaMesh = new THREE.Mesh(plazaGeo, plazaMat);
  plazaMesh.position.set(20, 0.07, 40);
  plazaMesh.receiveShadow = true;
  group.add(plazaMesh);

  const fountainBase = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(7.5, 8.2, 1.3, 18)),
    materials.seawallMaterial,
  );
  fountainBase.position.set(20, 0.65, 40);
  fountainBase.castShadow = true;
  fountainBase.receiveShadow = true;
  group.add(fountainBase);
  const fountainWater = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(6.6, 6.6, 0.25, 18)),
    trackMat(new THREE.MeshStandardMaterial({ color: '#0ea5e9', roughness: 0.12, metalness: 0.55 })),
  );
  fountainWater.position.set(20, 1.28, 40);
  group.add(fountainWater);
  const fountainSpire = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.6, 1.4, 5.2, 10)),
    materials.seawallMaterial,
  );
  fountainSpire.position.set(20, 3.2, 40);
  fountainSpire.castShadow = true;
  group.add(fountainSpire);
  const fBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(20, 1.2, 40));
  world.createCollider(RAPIER.ColliderDesc.cylinder(1.5, 7.8), fBody);

  // --- 6. District Buildings & Static Colliders ---
  const roofMat = trackMat(new THREE.MeshStandardMaterial({ color: '#a8442a', roughness: 0.85 }));
  const crownMat = trackMat(new THREE.MeshStandardMaterial({ color: '#111827', metalness: 0.6, roughness: 0.35 }));
  const beaconMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ef4444',
      emissive: new THREE.Color('#ef4444'),
      emissiveIntensity: 3.0,
    }),
  );
  const helipadMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#334155',
      roughness: 0.7,
    }),
  );

  const beaconMeshes: THREE.Mesh[] = [];

  for (const b of layout.buildings) {
    if (b.district === 'cbd') {
      const mat = materials.cbdTowerMaterials[Math.abs(Math.floor(b.x + b.z)) % materials.cbdTowerMaterials.length];
      const tower = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(b.w, b.h, b.d)), mat);
      tower.position.set(b.x, b.h * 0.5, b.z);
      tower.castShadow = true;
      tower.receiveShadow = true;
      group.add(tower);

      // Ground-level cream limestone lobby podium & warm entry canopy
      const podium = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(b.w + 1.4, 4.8, b.d + 1.4)),
        materials.promenadeMaterial,
      );
      podium.position.set(b.x, 2.4, b.z);
      podium.castShadow = true;
      podium.receiveShadow = true;
      group.add(podium);

      const canopy = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(b.w + 2.4, 0.45, b.d + 2.4)),
        crownMat,
      );
      canopy.position.set(b.x, 5.0, b.z);
      group.add(canopy);

      if (b.style === 'stepped_tower') {
        const crownH = 12;
        const crown = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(b.w * 0.68, crownH, b.d * 0.68)),
          mat,
        );
        crown.position.set(b.x, b.h + crownH * 0.5, b.z);
        crown.castShadow = true;
        group.add(crown);

        const cap = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(b.w * 0.72, 1.4, b.d * 0.72)),
          crownMat,
        );
        cap.position.set(b.x, b.h + crownH + 0.7, b.z);
        group.add(cap);

        // Glowing cyan architectural roof trim band
        const trim = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(b.w * 0.73, 0.55, b.d * 0.73)),
          trackMat(
            new THREE.MeshStandardMaterial({
              color: '#38bdf8',
              emissive: new THREE.Color('#0ea5e9'),
              emissiveIntensity: 2.0,
            }),
          ),
        );
        trim.position.set(b.x, b.h + crownH - 0.5, b.z);
        group.add(trim);

        if (b.hasBeacon) {
          const spire = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.18, 0.35, 11, 6)), crownMat);
          spire.position.set(b.x, b.h + crownH + 6, b.z);
          group.add(spire);
          const beacon = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.7, 8, 8)), beaconMat);
          beacon.position.set(b.x, b.h + crownH + 11.8, b.z);
          beaconMeshes.push(beacon);
          group.add(beacon);
        }
      } else if (b.hasHelipad) {
        const pad = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(7.2, 7.2, 0.4, 20)), helipadMat);
        pad.position.set(b.x, b.h + 0.2, b.z);
        group.add(pad);
        const ring = new THREE.Mesh(
          trackGeo(new THREE.RingGeometry(4.8, 5.5, 20)),
          trackMat(new THREE.MeshBasicMaterial({ color: '#facc15', side: THREE.DoubleSide })),
        );
        ring.rotation.x = -Math.PI * 0.5;
        ring.position.set(b.x, b.h + 0.44, b.z);
        group.add(ring);
      }
    } else {
      // Colonial heritage building or colorful Poblacion shop using the warm sunlit concept palette
      const heritageSwatches = ['#f3ebdc', '#ebcbb0', '#e99f86', '#72b0ad', '#e6c98c'];
      const swatch = heritageSwatches[Math.abs(Math.floor(b.x * 3 + b.z)) % heritageSwatches.length];
      const baseMat =
        b.style === 'colonial'
          ? materials.oldTownWallMaterial
          : trackMat(
              new THREE.MeshStandardMaterial({
                color: swatch,
                roughness: 0.78,
              }),
            );
      const bodyMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(b.w, b.h, b.d)), baseMat);
      bodyMesh.position.set(b.x, b.h * 0.5, b.z);
      bodyMesh.castShadow = true;
      bodyMesh.receiveShadow = true;
      group.add(bodyMesh);

      // Architectural cornice molding band & wrought-iron upper balcony rail
      const cornice = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(b.w + 0.9, 0.55, b.d + 0.9)),
        materials.promenadeMaterial,
      );
      cornice.position.set(b.x, b.h - 0.25, b.z);
      group.add(cornice);

      if (b.h > 9.5) {
        const balcony = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(b.w * 0.62, 0.24, 1.5)),
          materials.promenadeMaterial,
        );
        balcony.position.set(b.x, 5.2, b.z + b.d * 0.5 + 0.65);
        group.add(balcony);
        const rail = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(b.w * 0.6, 0.85, 0.12)),
          crownMat,
        );
        rail.position.set(b.x, 5.75, b.z + b.d * 0.5 + 1.32);
        group.add(rail);
      }

      if (b.style === 'colonial') {
        const roof = new THREE.Mesh(
          trackGeo(new THREE.ConeGeometry(Math.max(b.w, b.d) * 0.74, 4.8, 4)),
          roofMat,
        );
        roof.rotation.y = Math.PI * 0.25;
        roof.position.set(b.x, b.h + 2.3, b.z);
        roof.castShadow = true;
        group.add(roof);
      } else {
        // Colorful striped awning overhang for Poblacion shopfronts
        const awningMat = trackMat(new THREE.MeshStandardMaterial({ color: b.accentHex, roughness: 0.6 }));
        const awning = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(b.w + 1.8, 0.45, b.d + 1.8)), awningMat);
        awning.position.set(b.x, 3.8, b.z);
        group.add(awning);
        const neonBand = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(b.w * 0.8, 0.55, 0.3)),
          trackMat(
            new THREE.MeshStandardMaterial({
              color: b.accentHex,
              emissive: new THREE.Color(b.accentHex),
              emissiveIntensity: 2.2,
            }),
          ),
        );
        neonBand.position.set(b.x, b.h - 1.1, b.z + b.d * 0.5 + 0.16);
        group.add(neonBand);
      }
    }

    // Static Rapier collider
    const bBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(b.x, b.h * 0.5, b.z));
    world.createCollider(RAPIER.ColliderDesc.cuboid(b.w * 0.5, b.h * 0.5, b.d * 0.5), bBody);
  }

  // --- 7. Intramuros Drive-Through Stone Archway ---
  {
    const a = layout.archway;
    const archGroup = new THREE.Group();
    archGroup.position.set(a.x, 0, a.z);
    archGroup.rotation.y = a.rotY;
    const stoneMat = trackMat(new THREE.MeshStandardMaterial({ color: '#c49d72', roughness: 0.9 }));
    const pillarW = 4.2;
    const innerSpan = a.spanWidth - pillarW * 2;
    for (const side of [-1, 1]) {
      const px = side * (innerSpan * 0.5 + pillarW * 0.5);
      const pillar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(pillarW, a.height, a.depth)), stoneMat);
      pillar.position.set(px, a.height * 0.5, 0);
      pillar.castShadow = true;
      pillar.receiveShadow = true;
      archGroup.add(pillar);

      const worldOff = new THREE.Vector3(px, a.height * 0.5, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), a.rotY);
      const pBody = world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed().setTranslation(a.x + worldOff.x, worldOff.y, a.z + worldOff.z),
      );
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), a.rotY);
      pBody.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, false);
      world.createCollider(RAPIER.ColliderDesc.cuboid(pillarW * 0.5, a.height * 0.5, a.depth * 0.5), pBody);
    }

    const lintel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(a.spanWidth + 2, 3.6, a.depth + 0.8)), stoneMat);
    lintel.position.set(0, a.height - 1.2, 0);
    lintel.castShadow = true;
    archGroup.add(lintel);

    const crest = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(a.spanWidth * 0.48, 2.2, a.depth + 1.2)), roofMat);
    crest.position.set(0, a.height + 1.6, 0);
    archGroup.add(crest);
    group.add(archGroup);
  }

  // --- 8. Driveable Skyway & Baywalk Stunt Jump Ramps ---
  const rampMat = trackMat(new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.65, metalness: 0.25 }));
  const rampStripeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#facc15',
      emissive: new THREE.Color('#f59e0b'),
      emissiveIntensity: 0.8,
    }),
  );

  for (const ramp of layout.ramps) {
    const slopeAngle = Math.atan2(ramp.height, ramp.length);
    const slabLen = Math.hypot(ramp.length, ramp.height);
    const rampGroup = new THREE.Group();
    rampGroup.position.set(ramp.x, ramp.height * 0.5 - 0.15, ramp.z);
    rampGroup.rotation.y = ramp.rotationY;

    const slab = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(ramp.width, 0.6, slabLen)), rampMat);
    slab.rotation.x = -slopeAngle;
    slab.castShadow = true;
    slab.receiveShadow = true;
    rampGroup.add(slab);

    for (const side of [-1, 1]) {
      const curb = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.45, 0.85, slabLen)), rampStripeMat);
      curb.position.set(side * (ramp.width * 0.5 - 0.22), 0.25, 0);
      curb.rotation.x = -slopeAngle;
      rampGroup.add(curb);
    }
    group.add(rampGroup);

    // Matching sloped static Rapier collider
    const qY = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ramp.rotationY);
    const qX = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -slopeAngle);
    const q = qY.multiply(qX);
    const rBody = world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed()
        .setTranslation(ramp.x, ramp.height * 0.5 - 0.15, ramp.z)
        .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }),
    );
    world.createCollider(RAPIER.ColliderDesc.cuboid(ramp.width * 0.5, 0.3, slabLen * 0.5).setFriction(0.95), rBody);
  }

  // --- 9. Organic Curved Coconut Palm Trees (Curved Tube Trunk + Coconuts + Arched Swaying Fronds) ---
  const trunkMat = trackMat(new THREE.MeshStandardMaterial({ color: '#8f6c4c', roughness: 0.9 }));
  const frondMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#3b8b64', roughness: 0.65, side: THREE.DoubleSide }),
  );
  const frondHighlightMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#4e9a8e', roughness: 0.62, side: THREE.DoubleSide }),
  );
  const coconutMat = trackMat(new THREE.MeshStandardMaterial({ color: '#5b3a20', roughness: 0.85 }));
  const coconutGeo = trackGeo(new THREE.SphereGeometry(0.24, 7, 6));

  // Build reusable gracefully arched palm frond geometry
  const frondShape = new THREE.Shape();
  frondShape.moveTo(0, 0);
  frondShape.quadraticCurveTo(0.42, 1.3, 0.36, 2.8);
  frondShape.quadraticCurveTo(0.18, 4.1, 0, 4.75);
  frondShape.quadraticCurveTo(-0.18, 4.1, -0.36, 2.8);
  frondShape.quadraticCurveTo(-0.42, 1.3, 0, 0);
  const flatFrond = new THREE.ShapeGeometry(frondShape, 6);
  // Bend vertices downward into a realistic tropical droop arch
  const fPos = flatFrond.attributes.position as THREE.BufferAttribute;
  for (let vi = 0; vi < fPos.count; vi++) {
    const x = fPos.getX(vi);
    const y = fPos.getY(vi);
    const t = y / 4.75;
    const droopZ = y * 0.92;
    const droopY = Math.sin(t * Math.PI * 0.82) * 1.15 - t * t * 1.65 - Math.abs(x) * 0.28;
    fPos.setXYZ(vi, x, droopY, droopZ);
  }
  flatFrond.computeVertexNormals();
  trackGeo(flatFrond);

  // Reusable slender gracefully curved coconut trunk template (normalized height 1.0, slender radius!)
  const makeCurvedTrunkGeo = (height: number, lean: number): THREE.TubeGeometry => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(lean * 2.2, height * 0.34, 0),
      new THREE.Vector3(lean * 6.0, height * 0.72, 0),
      new THREE.Vector3(lean * 9.5, height, 0),
    ]);
    const geo = new THREE.TubeGeometry(curve, 10, 0.21, 7, false);
    const tPos = geo.attributes.position as THREE.BufferAttribute;
    for (let vi = 0; vi < tPos.count; vi++) {
      const y = tPos.getY(vi);
      const t = Math.max(0, Math.min(1, y / height));
      const pt = curve.getPoint(t);
      const radiusScale = 1.25 - t * 0.52;
      tPos.setX(vi, pt.x + (tPos.getX(vi) - pt.x) * radiusScale);
      tPos.setZ(vi, pt.z + (tPos.getZ(vi) - pt.z) * radiusScale);
    }
    geo.computeVertexNormals();
    return trackGeo(geo);
  };

  const palmCrowns: Array<{ crown: THREE.Group; phase: number }> = [];

  for (const p of layout.palms) {
    const palm = new THREE.Group();
    palm.position.set(p.x, 0, p.z);
    palm.rotation.y = p.leanDir;

    const trunk = new THREE.Mesh(makeCurvedTrunkGeo(p.height, p.leanAngle), trunkMat);
    trunk.castShadow = true;
    palm.add(trunk);

    const crown = new THREE.Group();
    crown.position.set(p.leanAngle * 9.5, p.height, 0);

    // Clustered coconuts nestled beneath fronds
    for (let c = 0; c < 4; c++) {
      const ca = (c / 4) * Math.PI * 2;
      const nut = new THREE.Mesh(coconutGeo, coconutMat);
      nut.position.set(Math.cos(ca) * 0.32, -0.32, Math.sin(ca) * 0.32);
      crown.add(nut);
    }

    // Layered upper & lower drooping tropical palm fronds
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + (i % 2) * 0.16;
      const frond = new THREE.Mesh(flatFrond, i % 3 === 0 ? frondHighlightMat : frondMat);
      frond.rotation.y = a;
      frond.rotation.x = i % 2 === 0 ? -0.14 : 0.08;
      frond.scale.setScalar(0.92 + (i % 3) * 0.11);
      frond.castShadow = true;
      crown.add(frond);
    }

    palm.add(crown);
    palmCrowns.push({ crown, phase: p.x * 0.1 + p.z * 0.07 });
    group.add(palm);

    // Compact trunk collider
    const pBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(p.x, 2.5, p.z));
    world.createCollider(RAPIER.ColliderDesc.cylinder(2.5, 0.42), pBody);
  }

  // --- 10. Streetlamps, Market Stalls, Festoon Lights & Billboards ---
  const poleMat = trackMat(new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.7, roughness: 0.35 }));
  const poleGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.18, 7.6, 6));
  const armGeo = trackGeo(new THREE.BoxGeometry(2.1, 0.14, 0.14));
  const bulbGeo = trackGeo(new THREE.BoxGeometry(0.9, 0.25, 0.42));

  for (const lamp of layout.streetLamps) {
    const lGroup = new THREE.Group();
    lGroup.position.set(lamp.x, 0, lamp.z);
    lGroup.rotation.y = lamp.rotationY;

    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.position.y = 3.8;
    lGroup.add(pole);

    const arm = new THREE.Mesh(armGeo, poleMat);
    arm.position.set(0.95, 7.5, 0);
    lGroup.add(arm);

    const bulb = new THREE.Mesh(bulbGeo, materials.lampBulbMaterial);
    bulb.position.set(1.85, 7.35, 0);
    lGroup.add(bulb);
    group.add(lGroup);
  }

  for (const s of layout.marketStalls) {
    const sg = new THREE.Group();
    sg.position.set(s.x, 0, s.z);
    sg.rotation.y = s.rotationY;
    const base = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(s.w, 1.1, s.d)),
      trackMat(new THREE.MeshStandardMaterial({ color: '#78350f', roughness: 0.85 })),
    );
    base.position.y = 0.55;
    sg.add(base);
    const roof = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(s.w + 0.8, 0.25, s.d + 0.8)),
      trackMat(new THREE.MeshStandardMaterial({ color: s.roofColor, roughness: 0.6 })),
    );
    roof.position.y = 3.2;
    roof.rotation.x = 0.12;
    roof.castShadow = true;
    sg.add(roof);
    group.add(sg);
  }

  const festoonBulbGeo = trackGeo(new THREE.SphereGeometry(0.22, 6, 6));
  for (const fl of layout.festoonLines) {
    const bulbs = 7;
    for (let i = 0; i <= bulbs; i++) {
      const t = i / bulbs;
      const sag = Math.sin(t * Math.PI) * 1.1;
      const bulb = new THREE.Mesh(festoonBulbGeo, materials.festoonBulbMaterial);
      bulb.position.set(
        THREE.MathUtils.lerp(fl.x1, fl.x2, t),
        fl.y - sag,
        THREE.MathUtils.lerp(fl.z1, fl.z2, t),
      );
      group.add(bulb);
    }
  }

  for (const bb of layout.billboards) {
    const tex = textures.billboards[bb.texIndex % Math.max(1, textures.billboards.length)];
    const mat = trackMat(
      new THREE.MeshStandardMaterial({
        map: tex ?? undefined,
        color: tex ? '#ffffff' : '#f43f5e',
        emissive: new THREE.Color('#ffffff'),
        emissiveMap: tex ?? undefined,
        emissiveIntensity: 0.85,
        roughness: 0.3,
      }),
    );
    const board = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(bb.w, bb.h, 0.7)), mat);
    board.position.set(bb.x, bb.y, bb.z);
    board.rotation.y = bb.rotY;
    group.add(board);
  }

  let elapsed = 0;
  return {
    group,
    update: (dt, nightFactor) => {
      elapsed += dt;
      // Rotate Maynila Eye Ferris Wheel gently
      wheelRotor.rotation.x += dt * 0.14;
      // Gentle tropical Manila Bay breeze swaying coconut palm crowns
      for (const pc of palmCrowns) {
        pc.crown.rotation.z = Math.sin(elapsed * 1.35 + pc.phase) * 0.055;
        pc.crown.rotation.x = Math.cos(elapsed * 1.05 + pc.phase) * 0.04;
      }
      // Blink skyscraper aviation red beacons
      const pulse = Math.sin(elapsed * 3.8) > 0.25 ? 3.5 : 0.3;
      beaconMat.emissiveIntensity = pulse;
      wheelRimMat.emissiveIntensity = 0.7 + nightFactor * 2.1;
    },
    dispose: () => {
      for (const g of geometries) g.dispose();
      for (const m of localMaterials) m.dispose();
    },
  };
}
