import * as THREE from 'three';

export interface ProtagonistRig {
  root: THREE.Group;
  pelvis: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  leftShoulder: THREE.Group;
  leftElbow: THREE.Group;
  rightShoulder: THREE.Group;
  rightElbow: THREE.Group;
  leftHip: THREE.Group;
  leftKnee: THREE.Group;
  rightHip: THREE.Group;
  rightKnee: THREE.Group;
  sunglassesFace: THREE.Group;
  sunglassesShirt: THREE.Group;
  setWearingSunglasses: (wearing: boolean) => void;
  updateAnimation: (dt: number, speed: number, sprint: boolean, inAir: boolean) => void;
  dispose: () => void;
}

function createTropicalShirtTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  // Warm concept cream linen base (#EFE4CE) with high-contrast coastal teal palms & coral/gold weave
  ctx.fillStyle = '#efe4ce';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle woven fabric linen texture
  ctx.fillStyle = 'rgba(120, 100, 75, 0.07)';
  for (let y = 0; y < 512; y += 4) {
    ctx.fillRect(0, y, 512, 1);
  }
  for (let x = 0; x < 512; x += 6) {
    ctx.fillRect(x, 0, 1, 512);
  }

  // Draw bold woven Philippine ethnic coral (#D96B52) & gold (#C99232) geometric motif bands
  const drawGeometricStripe = (y: number, xStart: number, width: number) => {
    ctx.save();
    ctx.strokeStyle = '#d96b52';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(xStart, y);
    ctx.lineTo(xStart + width, y);
    ctx.moveTo(xStart, y + 30);
    ctx.lineTo(xStart + width, y + 30);
    ctx.stroke();

    ctx.fillStyle = '#c99232';
    for (let x = xStart + 10; x < xStart + width - 10; x += 26) {
      ctx.beginPath();
      ctx.moveTo(x, y + 5);
      ctx.lineTo(x + 10, y + 15);
      ctx.lineTo(x, y + 25);
      ctx.lineTo(x - 10, y + 15);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#d96b52';
      ctx.beginPath();
      ctx.arc(x, y + 15, 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#c99232';
    }
    ctx.restore();
  };

  drawGeometricStripe(68, 12, 200);
  drawGeometricStripe(210, 260, 230);
  drawGeometricStripe(340, 20, 210);
  drawGeometricStripe(436, 240, 240);

  // Hand-painted coastal teal (#2F807D) tropical palm trees (bold so they read clearly in 3rd-person!)
  const drawPalm = (px: number, py: number, scale: number, lean = 0.15) => {
    ctx.save();
    ctx.translate(px, py);
    ctx.scale(scale, scale);

    ctx.strokeStyle = '#256c69';
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 52);
    ctx.quadraticCurveTo(lean * 30, 12, lean * 14, -28);
    ctx.stroke();

    const cx = lean * 14;
    const cy = -28;
    const angles = [-2.55, -2.0, -1.35, -0.7, -0.15, 0.45, 2.95];
    ctx.fillStyle = '#2f827f';
    for (const a of angles) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(26, -16, 56, 5);
      ctx.quadraticCurveTo(26, -2, 0, 5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  };

  drawPalm(98, 168, 1.25, 0.2);
  drawPalm(386, 134, 1.18, -0.2);
  drawPalm(142, 386, 1.28, 0.14);
  drawPalm(384, 336, 1.22, -0.18);
  drawPalm(256, 252, 1.15, 0.12);
  drawPalm(64, 52, 0.95, -0.15);

  // Small hibiscus / sun accents in gold & coral
  const accents: Array<[number, number, string]> = [
    [195, 62, '#d8a855'],
    [325, 198, '#e98b74'],
    [76, 286, '#d8a855'],
    [298, 412, '#4e9a98'],
    [452, 240, '#e98b74'],
  ];
  for (const [ax, ay, col] of accents) {
    ctx.fillStyle = col;
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(ax + Math.cos(a) * 6, ay + Math.sin(a) * 6, 4.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createFaceTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  // Warm Filipino tanned skin tone with painted concept shading
  const skinGrad = ctx.createLinearGradient(0, 0, 0, 256);
  skinGrad.addColorStop(0, '#cf976d');
  skinGrad.addColorStop(0.55, '#c68c62');
  skinGrad.addColorStop(1, '#b57b52');
  ctx.fillStyle = skinGrad;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle jaw stubble shadow on lower face center (front is at u=0.5 -> x=128)
  ctx.fillStyle = 'rgba(42, 28, 20, 0.14)';
  ctx.beginPath();
  ctx.ellipse(128, 178, 34, 24, 0, 0, Math.PI * 2);
  ctx.fill();

  // Sculpted expressive dark eyebrows
  ctx.fillStyle = '#231914';
  ctx.beginPath();
  ctx.moveTo(94, 108);
  ctx.quadraticCurveTo(108, 101, 121, 107);
  ctx.lineTo(120, 113);
  ctx.quadraticCurveTo(107, 108, 95, 113);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(162, 108);
  ctx.quadraticCurveTo(148, 101, 135, 107);
  ctx.lineTo(136, 113);
  ctx.quadraticCurveTo(149, 108, 161, 113);
  ctx.closePath();
  ctx.fill();

  // Eyes with warm iris & crisp white catchlight
  for (const ex of [108, 148]) {
    ctx.fillStyle = '#faf5f0';
    ctx.beginPath();
    ctx.ellipse(ex, 122, 9.5, 4.8, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#2a1b12';
    ctx.beginPath();
    ctx.arc(ex, 122, 4.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(ex - 1.4, 120.8, 1.4, 0, Math.PI * 2);
    ctx.fill();

    // Crisp dark upper lash line (concept ink line)
    ctx.strokeStyle = '#1e140f';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(ex - 10, 121);
    ctx.quadraticCurveTo(ex, 115, ex + 10, 121);
    ctx.stroke();
  }

  // Nose bridge shading
  ctx.strokeStyle = 'rgba(92, 56, 36, 0.45)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(128, 120);
  ctx.lineTo(126, 146);
  ctx.lineTo(132, 148);
  ctx.stroke();

  // Confident subtle smile / lips
  ctx.fillStyle = '#a3644c';
  ctx.beginPath();
  ctx.ellipse(128, 165, 13, 4.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#5c3324';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(114, 165);
  ctx.quadraticCurveTo(128, 169, 142, 164);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createCargoPantsTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#545946';
  ctx.fillRect(0, 0, 256, 256);

  // Subtle twill weave & painted crease shading
  ctx.fillStyle = 'rgba(30, 34, 24, 0.14)';
  for (let y = 0; y < 256; y += 32) {
    ctx.fillRect(0, y, 256, 3);
  }
  ctx.strokeStyle = 'rgba(220, 224, 198, 0.12)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(64, 0);
  ctx.lineTo(64, 256);
  ctx.moveTo(192, 0);
  ctx.lineTo(192, 256);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createProtagonistRig(): ProtagonistRig {
  const root = new THREE.Group();
  const textures: THREE.Texture[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const shirtTex = createTropicalShirtTexture();
  if (shirtTex) textures.push(shirtTex);
  const faceTex = createFaceTexture();
  if (faceTex) textures.push(faceTex);
  const cargoTex = createCargoPantsTexture();
  if (cargoTex) textures.push(cargoTex);

  const skinMat = trackMat(new THREE.MeshStandardMaterial({ color: '#c88e64', roughness: 0.62, metalness: 0.02 }));
  const faceMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: faceTex ?? undefined,
      roughness: 0.58,
      metalness: 0.02,
    }),
  );
  const hairMat = trackMat(new THREE.MeshStandardMaterial({ color: '#241d18', roughness: 0.72, metalness: 0.06 }));
  const tankMat = trackMat(new THREE.MeshStandardMaterial({ color: '#32353d', roughness: 0.78 }));
  const shirtMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: shirtTex ? '#ffffff' : '#f3ebdc',
      map: shirtTex ?? undefined,
      roughness: 0.76,
      metalness: 0.02,
    }),
  );
  const cargoMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: cargoTex ? '#ffffff' : '#545946',
      map: cargoTex ?? undefined,
      roughness: 0.84,
      metalness: 0.02,
    }),
  );
  const bagMat = trackMat(new THREE.MeshStandardMaterial({ color: '#262930', roughness: 0.52, metalness: 0.14 }));
  const goldMat = trackMat(new THREE.MeshStandardMaterial({ color: '#e5b94c', metalness: 0.9, roughness: 0.2 }));
  const silverMat = trackMat(new THREE.MeshStandardMaterial({ color: '#d6dee8', metalness: 0.88, roughness: 0.18 }));
  const sneakerMat = trackMat(new THREE.MeshStandardMaterial({ color: '#f3ebdc', roughness: 0.62 }));
  const coralMat = trackMat(new THREE.MeshStandardMaterial({ color: '#e98b74', roughness: 0.55 }));
  const soleMat = trackMat(new THREE.MeshStandardMaterial({ color: '#d8cfc0', roughness: 0.82 }));
  const glassesFrameMat = trackMat(new THREE.MeshStandardMaterial({ color: '#14161a', roughness: 0.25, metalness: 0.35 }));
  const glassesLensMat = trackMat(new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.08, metalness: 0.92 }));
  const braceletMat = trackMat(new THREE.MeshStandardMaterial({ color: '#6b4226', roughness: 0.7 }));

  // Pelvis root (height ~0.94m above ground so sneaker soles rest cleanly on y=0)
  const pelvis = new THREE.Group();
  pelvis.position.set(0, 0.94, 0);
  root.add(pelvis);

  const hipMesh = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.145, 0.09, 8, 14)), cargoMat);
  hipMesh.scale.set(1.18, 0.85, 0.78);
  hipMesh.castShadow = true;
  pelvis.add(hipMesh);

  // Waist belt + silver buckle
  const belt = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.168, 0.172, 0.048, 16)), bagMat);
  belt.scale.set(1.06, 1, 0.74);
  belt.position.y = 0.06;
  pelvis.add(belt);

  const buckle = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.06, 0.052, 0.025)), silverMat);
  buckle.position.set(0, 0.06, 0.125);
  pelvis.add(buckle);

  // Torso group
  const torso = new THREE.Group();
  torso.position.set(0, 0.08, 0);
  pelvis.add(torso);

  // Inner fitted charcoal tank top (#32353D)
  const innerChest = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.178, 0.148, 0.44, 16)), tankMat);
  innerChest.scale.set(1.16, 1, 0.72);
  innerChest.position.set(0, 0.23, 0);
  innerChest.castShadow = true;
  torso.add(innerChest);

  // Open cream palm-printed tropical overshirt (back + left/right open front panels + collar!)
  const shirtBack = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.194, 0.176, 0.48, 16, 1, false, Math.PI * 0.45, Math.PI * 1.1)),
    shirtMat,
  );
  shirtBack.scale.set(1.17, 1, 0.78);
  shirtBack.position.set(0, 0.22, -0.008);
  shirtBack.castShadow = true;
  torso.add(shirtBack);

  // Left & right open front shirt panels leaving a crisp V-opening over the charcoal tank
  for (const side of [-1, 1]) {
    const frontPanel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.125, 0.47, 0.175)), shirtMat);
    frontPanel.position.set(side * 0.135, 0.22, 0.032);
    frontPanel.rotation.y = side * -0.18;
    frontPanel.castShadow = true;
    torso.add(frontPanel);

    // Rolled collar lapel
    const lapel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.085, 0.11, 0.055)), shirtMat);
    lapel.position.set(side * 0.09, 0.425, 0.112);
    lapel.rotation.z = side * -0.34;
    lapel.rotation.y = side * -0.22;
    torso.add(lapel);
  }

  // Upper collarbone/chest skin & gleaming gold chain necklace
  const chestSkin = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.11, 12, 10)), skinMat);
  chestSkin.scale.set(1.15, 0.52, 0.65);
  chestSkin.position.set(0, 0.445, 0.045);
  torso.add(chestSkin);

  const goldChain = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.082, 0.0085, 8, 22)), goldMat);
  goldChain.rotation.x = Math.PI * 0.42;
  goldChain.position.set(0, 0.435, 0.055);
  torso.add(goldChain);

  // Folded sunglasses tucked on tank neckline (shown when face sunglasses are OFF)
  const sunglassesShirt = new THREE.Group();
  sunglassesShirt.position.set(-0.02, 0.36, 0.132);
  const tuckedFrame = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.09, 0.032, 0.018)), glassesFrameMat);
  sunglassesShirt.add(tuckedFrame);
  sunglassesShirt.visible = false;
  torso.add(sunglassesShirt);

  // Diagonal black crossbody tactical sling bag (cleanly contoured inside shoulder silhouette!)
  const frontStrap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.04, 0.42, 0.018)), bagMat);
  frontStrap.position.set(0.015, 0.25, 0.138);
  frontStrap.rotation.z = 0.62;
  torso.add(frontStrap);

  const backStrap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.04, 0.42, 0.018)), bagMat);
  backStrap.position.set(0.015, 0.25, -0.146);
  backStrap.rotation.z = -0.62;
  torso.add(backStrap);

  const frontPouch = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.052, 0.12, 8, 12)), bagMat);
  frontPouch.scale.set(1.0, 1.0, 0.68);
  frontPouch.position.set(0.095, 0.15, 0.135);
  frontPouch.rotation.z = 0.72;
  frontPouch.rotation.y = -0.22;
  frontPouch.castShadow = true;
  torso.add(frontPouch);

  const backPouch = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.056, 0.14, 8, 12)), bagMat);
  backPouch.scale.set(1.0, 1.0, 0.68);
  backPouch.position.set(-0.04, 0.17, -0.148);
  backPouch.rotation.z = -0.7;
  backPouch.castShadow = true;
  torso.add(backPouch);

  // Neck + Sculpted Head + Layered Fade Hair + Wayfarer Sunglasses
  const head = new THREE.Group();
  head.position.set(0, 0.47, 0.01);
  torso.add(head);

  const neck = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.058, 0.068, 0.1, 12)), skinMat);
  neck.position.set(0, 0.04, 0);
  head.add(neck);

  // Sculpted head sphere rotated so face texture u=0.5 faces +Z
  const skull = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.118, 20, 16)), faceMat);
  skull.scale.set(0.88, 1.12, 0.96);
  skull.rotation.y = -Math.PI * 0.5;
  skull.position.set(0, 0.185, 0.008);
  skull.castShadow = true;
  head.add(skull);

  // Subtle sculpted nose & ears for clean 3/4 silhouette
  const nose = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.018, 0.045, 6)), skinMat);
  nose.rotation.x = Math.PI * 0.42;
  nose.position.set(0, 0.172, 0.12);
  head.add(nose);

  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.026, 8, 8)), skinMat);
    ear.scale.set(0.45, 1.1, 0.75);
    ear.position.set(side * 0.105, 0.182, 0);
    head.add(ear);
  }

  // Modern fade haircut (short tapered sides/back + fuller swept top crest)
  const hairBackFade = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.119, 16, 12)), hairMat);
  hairBackFade.scale.set(0.89, 1.02, 0.93);
  hairBackFade.position.set(0, 0.21, -0.016);
  head.add(hairBackFade);

  const hairCrown = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.072, 0.085, 8, 12)), hairMat);
  hairCrown.rotation.x = Math.PI * 0.45;
  hairCrown.rotation.z = -0.14;
  hairCrown.scale.set(1.32, 1.12, 0.85);
  hairCrown.position.set(0.006, 0.275, 0.016);
  hairCrown.castShadow = true;
  head.add(hairCrown);

  const hairQuiff = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.068, 12, 10)), hairMat);
  hairQuiff.scale.set(1.2, 0.62, 1.05);
  hairQuiff.position.set(0.014, 0.295, 0.056);
  head.add(hairQuiff);

  // Sleek Dark Wayfarer Sunglasses on face
  const sunglassesFace = new THREE.Group();
  sunglassesFace.position.set(0, 0.194, 0.114);
  const bridge = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.032, 0.012, 0.014)), glassesFrameMat);
  bridge.position.set(0, 0.008, 0.002);
  sunglassesFace.add(bridge);

  for (const side of [-1, 1]) {
    const frame = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.066, 0.044, 0.014)), glassesFrameMat);
    frame.position.set(side * 0.044, 0, 0);
    frame.rotation.y = side * -0.16;
    sunglassesFace.add(frame);

    const lens = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.056, 0.035, 0.016)), glassesLensMat);
    lens.position.set(side * 0.044, 0, 0.002);
    lens.rotation.y = side * -0.16;
    sunglassesFace.add(lens);

    const arm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.01, 0.012, 0.11)), glassesFrameMat);
    arm.position.set(side * 0.088, 0.008, -0.056);
    sunglassesFace.add(arm);
  }
  head.add(sunglassesFace);

  // Helper for articulated 2-joint arms (short sleeve + tanned upper arm + forearm + hand + accessories)
  const buildArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.235, 0.415, 0);
    torso.add(shoulder);

    // Tropical shirt short sleeve
    const sleeve = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.068, 0.062, 0.19, 12)), shirtMat);
    sleeve.position.set(side * 0.01, -0.08, 0);
    sleeve.castShadow = true;
    shoulder.add(sleeve);

    const upperArm = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.047, 0.16, 8, 10)), skinMat);
    upperArm.position.set(side * 0.01, -0.17, 0);
    upperArm.castShadow = true;
    shoulder.add(upperArm);

    const elbow = new THREE.Group();
    elbow.position.set(side * 0.01, -0.28, 0);
    shoulder.add(elbow);

    const forearm = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.041, 0.18, 8, 10)), skinMat);
    forearm.position.set(0, -0.125, 0);
    forearm.castShadow = true;
    elbow.add(forearm);

    const hand = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.044, 10, 8)), skinMat);
    hand.scale.set(0.82, 1.25, 0.65);
    hand.position.set(0, -0.255, 0.008);
    elbow.add(hand);

    if (side === 1) {
      // Left wrist (character's left is +X when facing +Z): silver wristwatch
      const band = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.046, 0.046, 0.026, 12)), silverMat);
      band.position.set(0, -0.205, 0);
      elbow.add(band);
      const dial = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.024, 0.024, 0.016, 12)), bagMat);
      dial.rotation.z = Math.PI * 0.5;
      dial.position.set(0.042, -0.205, 0.01);
      elbow.add(dial);
    } else {
      // Right wrist (-X): brown beaded bracelet
      const bracelet = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.044, 0.009, 6, 14)), braceletMat);
      bracelet.rotation.x = Math.PI * 0.5;
      bracelet.position.set(0, -0.205, 0);
      elbow.add(bracelet);
    }

    return { shoulder, elbow };
  };

  const rightArm = buildArm(-1);
  const leftArm = buildArm(1);

  // Helper for articulated 2-joint olive cargo legs + cream/coral sneakers
  const buildLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.102, -0.02, 0);
    pelvis.add(hip);

    const thigh = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.078, 0.3, 8, 12)), cargoMat);
    thigh.position.set(0, -0.22, 0);
    thigh.castShadow = true;
    hip.add(thigh);

    // Side cargo pocket on outer thigh
    const pocket = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.032, 0.15, 0.125)), cargoMat);
    pocket.position.set(side * 0.076, -0.26, 0.005);
    pocket.castShadow = true;
    hip.add(pocket);

    const knee = new THREE.Group();
    knee.position.set(0, -0.44, 0);
    hip.add(knee);

    const calf = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.062, 0.3, 8, 12)), cargoMat);
    calf.position.set(0, -0.19, 0);
    calf.castShadow = true;
    knee.add(calf);

    // Cream sneaker (#F3EBDC) with coral/gold side stripe & off-white rubber sole
    const shoeGroup = new THREE.Group();
    shoeGroup.position.set(0, -0.405, 0.038);
    knee.add(shoeGroup);

    const shoeBody = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.115, 0.075, 0.245)), sneakerMat);
    shoeBody.position.set(0, 0.01, 0);
    shoeBody.castShadow = true;
    shoeGroup.add(shoeBody);

    const toeCap = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.056, 10, 8)), sneakerMat);
    toeCap.scale.set(1.0, 0.65, 1.15);
    toeCap.position.set(0, 0.002, 0.105);
    shoeGroup.add(toeCap);

    const sole = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.124, 0.03, 0.265)), soleMat);
    sole.position.set(0, -0.032, 0.008);
    shoeGroup.add(sole);

    // Coral & gold side sneaker stripe accents
    const stripe = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.12, 0.022, 0.09)), coralMat);
    stripe.position.set(0, 0.006, 0.015);
    stripe.rotation.x = -0.25;
    shoeGroup.add(stripe);

    const heelCap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.118, 0.032, 0.05)), coralMat);
    heelCap.position.set(0, 0.022, -0.1);
    shoeGroup.add(heelCap);

    return { hip, knee };
  };

  const rightLeg = buildLeg(-1);
  const leftLeg = buildLeg(1);

  let animTime = 0;

  return {
    root,
    pelvis,
    torso,
    head,
    leftShoulder: leftArm.shoulder,
    leftElbow: leftArm.elbow,
    rightShoulder: rightArm.shoulder,
    rightElbow: rightArm.elbow,
    leftHip: leftLeg.hip,
    leftKnee: leftLeg.knee,
    rightHip: rightLeg.hip,
    rightKnee: rightLeg.knee,
    sunglassesFace,
    sunglassesShirt,
    setWearingSunglasses: (wearing: boolean) => {
      sunglassesFace.visible = wearing;
      sunglassesShirt.visible = !wearing;
    },
    updateAnimation: (dt: number, speed: number, sprint: boolean, inAir: boolean) => {
      animTime += dt * (speed > 0.4 ? (sprint ? 12.5 : 8.5) : 2.2);

      if (inAir) {
        leftLeg.hip.rotation.x = -0.45;
        leftLeg.knee.rotation.x = 0.65;
        rightLeg.hip.rotation.x = 0.25;
        rightLeg.knee.rotation.x = 0.4;
        leftArm.shoulder.rotation.x = -0.55;
        rightArm.shoulder.rotation.x = -0.55;
        leftArm.elbow.rotation.x = -0.35;
        rightArm.elbow.rotation.x = -0.35;
        return;
      }

      if (speed > 0.4) {
        const amp = sprint ? 0.68 : 0.42;
        const s = Math.sin(animTime);
        const c = Math.cos(animTime);

        pelvis.position.y = 0.94 + Math.abs(c) * (sprint ? 0.06 : 0.03);
        torso.rotation.x = sprint ? 0.14 : 0.05;
        torso.rotation.y = s * 0.1;

        leftLeg.hip.rotation.x = s * amp;
        rightLeg.hip.rotation.x = -s * amp;
        leftLeg.knee.rotation.x = Math.max(0, -c * amp * 1.15);
        rightLeg.knee.rotation.x = Math.max(0, c * amp * 1.15);

        leftArm.shoulder.rotation.x = -s * amp * 0.85;
        rightArm.shoulder.rotation.x = s * amp * 0.85;
        leftArm.shoulder.rotation.z = 0.08;
        rightArm.shoulder.rotation.z = -0.08;
        leftArm.elbow.rotation.x = -0.32 - Math.max(0, -s) * 0.55;
        rightArm.elbow.rotation.x = -0.32 - Math.max(0, s) * 0.55;
      } else {
        // Natural relaxed GTA idle breathing & heroic stance
        const breath = Math.sin(animTime);
        pelvis.position.y = 0.94 + breath * 0.008;
        torso.rotation.x = THREE.MathUtils.lerp(torso.rotation.x, 0, Math.min(1, dt * 8));
        torso.rotation.y = THREE.MathUtils.lerp(torso.rotation.y, 0.06 * breath, Math.min(1, dt * 4));
        leftLeg.hip.rotation.x *= 0.84;
        rightLeg.hip.rotation.x *= 0.84;
        leftLeg.knee.rotation.x *= 0.84;
        rightLeg.knee.rotation.x *= 0.84;
        leftArm.shoulder.rotation.x *= 0.84;
        rightArm.shoulder.rotation.x *= 0.84;
        leftArm.shoulder.rotation.z = 0.09;
        rightArm.shoulder.rotation.z = -0.09;
        leftArm.elbow.rotation.x = THREE.MathUtils.lerp(leftArm.elbow.rotation.x, -0.14, Math.min(1, dt * 8));
        rightArm.elbow.rotation.x = THREE.MathUtils.lerp(rightArm.elbow.rotation.x, -0.14, Math.min(1, dt * 8));
      }
    },
    dispose: () => {
      for (const t of textures) t.dispose();
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}
