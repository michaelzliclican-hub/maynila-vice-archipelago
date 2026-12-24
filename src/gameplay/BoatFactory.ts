import * as THREE from 'three';

export type BoatVariant = 'bangka' | 'speedboat';

export interface BoatRig {
  root: THREE.Group;
  propeller: THREE.Group;
  dispose: () => void;
}

interface HullStation {
  z: number;
  halfBeamBottom: number;
  halfBeamTop: number;
  keelY: number;
  gunwaleY: number;
}

/**
 * Pushes a triangle with outward-facing winding validated against a reference vector.
 */
function pushOrientedTri(
  positions: number[],
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number,
  refX: number,
  refY: number,
  refZ: number,
): void {
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const acx = cx - ax;
  const acy = cy - ay;
  const acz = cz - az;
  const nx = aby * acz - abz * acy;
  const ny = abz * acx - abx * acz;
  const nz = abx * acy - aby * acx;
  const dot = nx * refX + ny * refY + nz * refZ;
  if (dot >= 0) {
    positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
  } else {
    positions.push(ax, ay, az, cx, cy, cz, bx, by, bz);
  }
}

function pushOrientedQuad(
  positions: number[],
  p0: readonly [number, number, number],
  p1: readonly [number, number, number],
  p2: readonly [number, number, number],
  p3: readonly [number, number, number],
  refX: number,
  refY: number,
  refZ: number,
): void {
  pushOrientedTri(
    positions,
    p0[0], p0[1], p0[2],
    p1[0], p1[1], p1[2],
    p2[0], p2[1], p2[2],
    refX, refY, refZ,
  );
  pushOrientedTri(
    positions,
    p0[0], p0[1], p0[2],
    p2[0], p2[1], p2[2],
    p3[0], p3[1], p3[2],
    refX, refY, refZ,
  );
}

/**
 * Builds a closed, outward-facing lofted boat hull BufferGeometry with valid normals
 * (WebGPU MRT compliant) and lean triangle count (~80-112 tris).
 * Local +Z is the bow (forward), +X is port (left), -X is starboard (right).
 */
function buildHullGeometry(stations: HullStation[]): THREE.BufferGeometry {
  const positions: number[] = [];

  for (let i = 0; i < stations.length - 1; i++) {
    const s0 = stations[i];
    const s1 = stations[i + 1];

    const p0LBot: [number, number, number] = [s0.halfBeamBottom, s0.keelY, s0.z];
    const p0RBot: [number, number, number] = [-s0.halfBeamBottom, s0.keelY, s0.z];
    const p0LTop: [number, number, number] = [s0.halfBeamTop, s0.gunwaleY, s0.z];
    const p0RTop: [number, number, number] = [-s0.halfBeamTop, s0.gunwaleY, s0.z];

    const p1LBot: [number, number, number] = [s1.halfBeamBottom, s1.keelY, s1.z];
    const p1RBot: [number, number, number] = [-s1.halfBeamBottom, s1.keelY, s1.z];
    const p1LTop: [number, number, number] = [s1.halfBeamTop, s1.gunwaleY, s1.z];
    const p1RTop: [number, number, number] = [-s1.halfBeamTop, s1.gunwaleY, s1.z];

    // Hull bottom (outward normal -Y)
    pushOrientedQuad(positions, p0RBot, p0LBot, p1LBot, p1RBot, 0, -1, 0);
    // Deck top (outward normal +Y)
    pushOrientedQuad(positions, p0LTop, p0RTop, p1RTop, p1LTop, 0, 1, 0);
    // Port side (+X outward)
    pushOrientedQuad(positions, p0LBot, p0LTop, p1LTop, p1LBot, 1, 0.25, 0);
    // Starboard side (-X outward)
    pushOrientedQuad(positions, p0RTop, p0RBot, p1RBot, p1RTop, -1, 0.25, 0);
  }

  // Stern transom cap (stations[0], outward normal -Z)
  const stern = stations[0];
  if (stern.halfBeamTop > 0.01 || stern.halfBeamBottom > 0.01) {
    pushOrientedQuad(
      positions,
      [stern.halfBeamBottom, stern.keelY, stern.z],
      [-stern.halfBeamBottom, stern.keelY, stern.z],
      [-stern.halfBeamTop, stern.gunwaleY, stern.z],
      [stern.halfBeamTop, stern.gunwaleY, stern.z],
      0,
      0,
      -1,
    );
  }

  // Bow cap (stations[last], outward normal +Z)
  const bow = stations[stations.length - 1];
  if (bow.halfBeamTop > 0.01 || bow.halfBeamBottom > 0.01) {
    pushOrientedQuad(
      positions,
      [-bow.halfBeamBottom, bow.keelY, bow.z],
      [bow.halfBeamBottom, bow.keelY, bow.z],
      [bow.halfBeamTop, bow.gunwaleY, bow.z],
      [-bow.halfBeamTop, bow.gunwaleY, bow.z],
      0,
      0,
      1,
    );
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Ensures any BufferGeometry has a valid normal attribute for WebGPU MRT compliance.
 */
function ensureNormals(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  if (!geo.attributes.normal) {
    geo.computeVertexNormals();
  }
  return geo;
}

/**
 * Creates a lean (~260-440 tris), PBR-shaded Philippine Bangka or Coastal Outrigger Speedboat.
 * Zero external textures; every BufferGeometry carries valid vertex normals.
 */
export function createBoatRig(variant: BoatVariant): BoatRig {
  const root = new THREE.Group();
  root.name = `boat-${variant}`;
  root.rotation.order = 'YXZ';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    ensureNormals(g);
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // Shared hardware / marine materials
  const chromeMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#c8d0d8', metalness: 0.88, roughness: 0.24 }),
  );
  const motorCowlingMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#1b2028', metalness: 0.55, roughness: 0.34 }),
  );
  const teakMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#7a5230', roughness: 0.82, metalness: 0.04 }),
  );
  const portRedMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ef4444',
      emissive: new THREE.Color('#ff2e2e'),
      emissiveIntensity: 1.4,
      roughness: 0.25,
    }),
  );
  const starboardGreenMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#22c55e',
      emissive: new THREE.Color('#19e66b'),
      emissiveIntensity: 1.4,
      roughness: 0.25,
    }),
  );

  // Outboard propeller pivot (returned for animation)
  const propeller = new THREE.Group();
  propeller.name = 'boat-propeller';

  const propHub = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.055, 0.045, 0.14, 6)),
    chromeMat,
  );
  propHub.rotation.x = Math.PI * 0.5;
  propeller.add(propHub);

  const bladeGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.06, 0.02));
  for (let i = 0; i < 3; i++) {
    const blade = new THREE.Mesh(bladeGeo, chromeMat);
    const angle = (i / 3) * Math.PI * 2;
    blade.position.set(Math.cos(angle) * 0.14, Math.sin(angle) * 0.14, -0.02);
    blade.rotation.z = angle;
    blade.rotation.x = 0.38;
    propeller.add(blade);
  }

  if (variant === 'bangka') {
    const creamHullMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: '#f2ead8',
        roughness: 0.38,
        metalness: 0.04,
        clearcoat: 0.55,
        clearcoatRoughness: 0.25,
      }),
    );
    const tealStripeMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#0e7490', roughness: 0.38, metalness: 0.08 }),
    );
    const coralStripeMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#e85d4a', roughness: 0.4, metalness: 0.06 }),
    );
    const goldTrimMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#d4a12a', roughness: 0.35, metalness: 0.45 }),
    );
    const bambooMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#b59254', roughness: 0.78, metalness: 0.02 }),
    );
    const canopyMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#8f5f35', roughness: 0.76, metalness: 0.04 }),
    );

    // Classic sleek Philippine Bangka double-ended hull (6 stations -> ~88 tris)
    const hullGeo = trackGeo(
      buildHullGeometry([
        { z: -2.85, halfBeamBottom: 0.16, halfBeamTop: 0.32, keelY: -0.22, gunwaleY: 0.58 },
        { z: -1.8, halfBeamBottom: 0.46, halfBeamTop: 0.76, keelY: -0.34, gunwaleY: 0.48 },
        { z: 0.0, halfBeamBottom: 0.56, halfBeamTop: 0.88, keelY: -0.36, gunwaleY: 0.46 },
        { z: 1.75, halfBeamBottom: 0.4, halfBeamTop: 0.68, keelY: -0.3, gunwaleY: 0.54 },
        { z: 2.95, halfBeamBottom: 0.03, halfBeamTop: 0.08, keelY: -0.02, gunwaleY: 0.84 },
      ]),
    );
    const hullMesh = new THREE.Mesh(hullGeo, creamHullMat);
    hullMesh.castShadow = true;
    hullMesh.receiveShadow = true;
    root.add(hullMesh);

    // Filipino coastal stripes (teal + coral + gold accent along port/starboard)
    const tealBandGeo = trackGeo(new THREE.BoxGeometry(0.05, 0.16, 3.65));
    const coralBandGeo = trackGeo(new THREE.BoxGeometry(0.05, 0.09, 3.35));
    const goldBandGeo = trackGeo(new THREE.BoxGeometry(0.05, 0.05, 3.7));
    for (const side of [1, -1]) {
      const teal = new THREE.Mesh(tealBandGeo, tealStripeMat);
      teal.position.set(side * 0.76, 0.25, -0.05);
      root.add(teal);

      const coral = new THREE.Mesh(coralBandGeo, coralStripeMat);
      coral.position.set(side * 0.8, 0.36, -0.02);
      root.add(coral);

      const gold = new THREE.Mesh(goldBandGeo, goldTrimMat);
      gold.position.set(side * 0.82, 0.43, -0.04);
      root.add(gold);
    }

    // Teak cockpit deck planks + thwart benches
    const benchGeo = trackGeo(new THREE.BoxGeometry(1.38, 0.07, 0.42));
    for (const bz of [-1.2, 0.2, 1.35]) {
      const bench = new THREE.Mesh(benchGeo, teakMat);
      bench.position.set(0, 0.5, bz);
      bench.scale.x = bz === 1.35 ? 0.82 : 1;
      root.add(bench);
    }

    // Captain helm console + steering wheel
    const consoleMesh = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.62, 0.56, 0.42)),
      tealStripeMat,
    );
    consoleMesh.position.set(0, 0.74, 0.78);
    root.add(consoleMesh);

    const wheel = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.16, 0.026, 4, 8)),
      goldTrimMat,
    );
    wheel.position.set(0, 0.92, 0.52);
    wheel.rotation.x = -0.35;
    root.add(wheel);

    // Arched teak cockpit canopy + 4 support posts
    const postGeo = trackGeo(new THREE.BoxGeometry(0.06, 1.12, 0.06));
    for (const sx of [-0.62, 0.62]) {
      for (const sz of [-1.1, 0.95]) {
        const post = new THREE.Mesh(postGeo, teakMat);
        post.position.set(sx, 1.02, sz);
        root.add(post);
      }
    }
    const roofCenter = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.95, 0.06, 2.45)),
      canopyMat,
    );
    roofCenter.position.set(0, 1.62, -0.08);
    roofCenter.castShadow = true;
    root.add(roofCenter);

    const roofWingGeo = trackGeo(new THREE.BoxGeometry(0.42, 0.05, 2.45));
    for (const side of [1, -1]) {
      const wing = new THREE.Mesh(roofWingGeo, tealStripeMat);
      wing.position.set(side * 0.62, 1.56, -0.08);
      wing.rotation.z = -side * 0.28;
      root.add(wing);
    }

    // Twin curved bamboo outrigger arms (katig) + floating pontoons
    const armGeo = trackGeo(new THREE.BoxGeometry(4.4, 0.08, 0.09));
    for (const az of [-0.95, 0.85]) {
      const arm = new THREE.Mesh(armGeo, bambooMat);
      arm.position.set(0, 0.42, az);
      arm.castShadow = true;
      root.add(arm);
    }

    const pontoonGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.11, 3.9, 6));
    pontoonGeo.rotateX(Math.PI * 0.5);
    const tipGeo = trackGeo(new THREE.ConeGeometry(0.11, 0.55, 6));
    for (const side of [1, -1]) {
      const px = side * 2.12;
      const pontoon = new THREE.Mesh(pontoonGeo, bambooMat);
      pontoon.position.set(px, -0.06, -0.04);
      pontoon.castShadow = true;
      root.add(pontoon);

      const frontTip = new THREE.Mesh(tipGeo, coralStripeMat);
      frontTip.rotation.x = Math.PI * 0.5;
      frontTip.position.set(px, -0.02, 2.18);
      root.add(frontTip);

      const rearTip = new THREE.Mesh(tipGeo, coralStripeMat);
      rearTip.rotation.x = -Math.PI * 0.5;
      rearTip.position.set(px, -0.03, -2.26);
      root.add(rearTip);

      // Vertical bamboo drop connectors
      for (const az of [-0.95, 0.85]) {
        const drop = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.06, 0.46, 0.06)),
          bambooMat,
        );
        drop.position.set(px, 0.18, az);
        root.add(drop);
      }
    }

    // Outboard motor + spinning propeller
    const powerhead = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.36, 0.42, 0.44)),
      motorCowlingMat,
    );
    powerhead.position.set(0, 0.62, -2.96);
    root.add(powerhead);

    const leg = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.14, 0.72, 0.2)),
      motorCowlingMat,
    );
    leg.position.set(0, 0.14, -2.98);
    root.add(leg);

    propeller.position.set(0, -0.18, -3.14);
    root.add(propeller);

    // Bow cleat (brass/gold)
    const cleatBase = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.24, 0.05, 0.08)),
      goldTrimMat,
    );
    cleatBase.position.set(0, 0.74, 2.38);
    root.add(cleatBase);

    // Navigation lights: Red Port (+X), Green Starboard (-X)
    const navGeo = trackGeo(new THREE.BoxGeometry(0.1, 0.09, 0.12));
    const portLight = new THREE.Mesh(navGeo, portRedMat);
    portLight.position.set(0.42, 0.66, 2.1);
    root.add(portLight);

    const starboardLight = new THREE.Mesh(navGeo, starboardGreenMat);
    starboardLight.position.set(-0.42, 0.66, 2.1);
    root.add(starboardLight);
  } else {
    // Sporty fiberglass coastal cruiser speedboat (white/navy/coral racing stripe)
    const hullWhiteMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: '#f4f6f8',
        roughness: 0.2,
        metalness: 0.08,
        clearcoat: 0.9,
        clearcoatRoughness: 0.12,
      }),
    );
    const navyMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: '#132a47',
        roughness: 0.26,
        metalness: 0.22,
        clearcoat: 0.78,
        clearcoatRoughness: 0.18,
      }),
    );
    const coralStripeMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: '#f05442',
        roughness: 0.24,
        metalness: 0.12,
        clearcoat: 0.85,
        clearcoatRoughness: 0.16,
      }),
    );
    const glassMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: '#102438',
        roughness: 0.08,
        metalness: 0.18,
        transparent: true,
        opacity: 0.76,
        clearcoat: 1.0,
      }),
    );

    const hullGeo = trackGeo(
      buildHullGeometry([
        { z: -2.6, halfBeamBottom: 0.86, halfBeamTop: 1.08, keelY: -0.32, gunwaleY: 0.56 },
        { z: -1.1, halfBeamBottom: 0.92, halfBeamTop: 1.18, keelY: -0.38, gunwaleY: 0.58 },
        { z: 0.8, halfBeamBottom: 0.78, halfBeamTop: 1.06, keelY: -0.34, gunwaleY: 0.64 },
        { z: 2.15, halfBeamBottom: 0.36, halfBeamTop: 0.62, keelY: -0.22, gunwaleY: 0.72 },
        { z: 2.95, halfBeamBottom: 0.04, halfBeamTop: 0.12, keelY: 0.04, gunwaleY: 0.78 },
      ]),
    );
    const hullMesh = new THREE.Mesh(hullGeo, hullWhiteMat);
    hullMesh.castShadow = true;
    hullMesh.receiveShadow = true;
    root.add(hullMesh);

    // Lower navy hull band + coral racing stripe along both flanks
    const navySideGeo = trackGeo(new THREE.BoxGeometry(0.06, 0.22, 3.65));
    const coralSideGeo = trackGeo(new THREE.BoxGeometry(0.06, 0.09, 3.85));
    for (const side of [1, -1]) {
      const navyBand = new THREE.Mesh(navySideGeo, navyMat);
      navyBand.position.set(side * 1.08, 0.28, -0.35);
      root.add(navyBand);

      const coralBand = new THREE.Mesh(coralSideGeo, coralStripeMat);
      coralBand.position.set(side * 1.11, 0.45, -0.2);
      root.add(coralBand);
    }

    // Center bow racing stripe
    const hoodStripe = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.28, 0.04, 1.85)),
      coralStripeMat,
    );
    hoodStripe.position.set(0, 0.72, 1.72);
    hoodStripe.rotation.x = 0.05;
    root.add(hoodStripe);

    // Teak swim deck at stern
    const swimDeck = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(2.04, 0.09, 0.56)),
      teakMat,
    );
    swimDeck.position.set(0, 0.3, -2.84);
    root.add(swimDeck);

    // Interior cockpit bench & forward sunpad
    const cockpitFloor = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.78, 0.08, 2.35)),
      teakMat,
    );
    cockpitFloor.position.set(0, 0.58, -0.82);
    root.add(cockpitFloor);

    const rearSeat = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.66, 0.34, 0.52)),
      navyMat,
    );
    rearSeat.position.set(0, 0.72, -1.72);
    root.add(rearSeat);

    const helmConsole = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.76, 0.46, 0.48)),
      navyMat,
    );
    helmConsole.position.set(0.32, 0.78, 0.1);
    root.add(helmConsole);

    const wheel = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.15, 0.024, 4, 8)),
      chromeMat,
    );
    wheel.position.set(0.32, 0.94, -0.18);
    wheel.rotation.x = -0.35;
    root.add(wheel);

    // Tinted raked windshield + sleek side wings
    const windshield = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.88, 0.48, 0.06)),
      glassMat,
    );
    windshield.position.set(0, 0.92, 0.52);
    windshield.rotation.x = -0.58;
    root.add(windshield);

    const windWingGeo = trackGeo(new THREE.BoxGeometry(0.06, 0.34, 0.92));
    for (const side of [1, -1]) {
      const wing = new THREE.Mesh(windWingGeo, glassMat);
      wing.position.set(side * 0.96, 0.84, 0.02);
      wing.rotation.x = -0.18;
      root.add(wing);
    }

    // Twin-cowling outboard stern + spinning prop
    const cowlGeo = trackGeo(new THREE.BoxGeometry(0.38, 0.52, 0.48));
    for (const ox of [-0.3, 0.3]) {
      const cowl = new THREE.Mesh(cowlGeo, motorCowlingMat);
      cowl.position.set(ox, 0.66, -2.98);
      cowl.castShadow = true;
      root.add(cowl);

      const trimCap = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.32, 0.06, 0.4)),
        coralStripeMat,
      );
      trimCap.position.set(ox, 0.92, -2.98);
      root.add(trimCap);
    }
    const lowerUnit = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.18, 0.68, 0.24)),
      motorCowlingMat,
    );
    lowerUnit.position.set(0, 0.14, -3.02);
    root.add(lowerUnit);

    propeller.position.set(0, -0.16, -3.22);
    root.add(propeller);

    // Chrome bow cleat + navigation lights (red port / green starboard)
    const cleat = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.24, 0.05, 0.08)),
      chromeMat,
    );
    cleat.position.set(0, 0.78, 2.52);
    root.add(cleat);

    const navGeo = trackGeo(new THREE.BoxGeometry(0.12, 0.08, 0.14));
    const portLight = new THREE.Mesh(navGeo, portRedMat);
    portLight.position.set(0.62, 0.74, 2.02);
    root.add(portLight);

    const starboardLight = new THREE.Mesh(navGeo, starboardGreenMat);
    starboardLight.position.set(-0.62, 0.74, 2.02);
    root.add(starboardLight);
  }

  return {
    root,
    propeller,
    dispose: () => {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}
