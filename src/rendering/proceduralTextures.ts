import * as THREE from 'three';

function makeCanvas(width: number, height: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return c;
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  isColor = true,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

export interface ProceduralTexturePack {
  jeepneyLiveries: THREE.CanvasTexture[];
  jeepneySignboard: THREE.CanvasTexture | null;
  tricycleSidecar: THREE.CanvasTexture | null;
  cbdGlass: THREE.CanvasTexture | null;
  cbdGlassEmissive: THREE.CanvasTexture | null;
  oldTownWall: THREE.CanvasTexture | null;
  roadAsphalt: THREE.CanvasTexture | null;
  cobblestone: THREE.CanvasTexture | null;
  billboards: THREE.CanvasTexture[];
  dispose: () => void;
}

function createJeepneyLivery(
  primary: string,
  accent: string,
  stripe: string,
  route: string,
): THREE.CanvasTexture | null {
  const canvas = makeCanvas(512, 256);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Base chrome-trimmed body color
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, primary);
  grad.addColorStop(0.55, primary);
  grad.addColorStop(1, '#101826');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  // Classic Filipino jeepney racing chevrons & rainbow stripes
  ctx.fillStyle = stripe;
  ctx.beginPath();
  ctx.moveTo(0, 125);
  ctx.lineTo(512, 100);
  ctx.lineTo(512, 132);
  ctx.lineTo(0, 158);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.moveTo(0, 162);
  ctx.lineTo(512, 136);
  ctx.lineTo(512, 158);
  ctx.lineTo(0, 186);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#fde047';
  ctx.fillRect(0, 192, 512, 12);

  // Chrome pin-stripe border
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(0, 18, 512, 6);
  ctx.fillRect(0, 232, 512, 8);

  // Route text painted along side
  ctx.font = '900 32px Impact, Arial Black, sans-serif';
  ctx.fillStyle = '#0f172a';
  ctx.fillText(route, 34, 88);
  ctx.fillStyle = '#fffbeb';
  ctx.fillText(route, 30, 84);

  // Sunburst decal on rear flank
  ctx.save();
  ctx.translate(420, 74);
  ctx.fillStyle = '#facc15';
  ctx.beginPath();
  ctx.arc(0, 0, 18, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 8; i++) {
    ctx.rotate(Math.PI / 4);
    ctx.fillRect(-3, -30, 6, 10);
  }
  ctx.restore();

  return finalizeTexture(canvas, 1, 1, true);
}

function createJeepneySignboard(): THREE.CanvasTexture | null {
  const canvas = makeCanvas(512, 96);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#111827';
  ctx.fillRect(0, 0, 512, 96);
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 504, 88);

  ctx.font = '900 34px Arial Black, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fef08a';
  ctx.fillText('BAYWALK • BGC • QUIAPO', 256, 48);

  return finalizeTexture(canvas, 1, 1, true);
}

function createTricycleSidecar(): THREE.CanvasTexture | null {
  const canvas = makeCanvas(256, 256);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#0ea5e9';
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, 130, 256, 36);
  ctx.fillStyle = '#ef4444';
  ctx.fillRect(0, 170, 256, 18);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 210, 256, 46);

  ctx.font = '900 34px Arial Black, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.fillText('TODA #08', 128, 72);
  ctx.font = 'bold 20px sans-serif';
  ctx.fillStyle = '#fef08a';
  ctx.fillText('MAYNILA EXPRESS', 128, 108);

  return finalizeTexture(canvas, 1, 1, true);
}

function createBuildingGlassTextures(): {
  albedo: THREE.CanvasTexture | null;
  emissive: THREE.CanvasTexture | null;
} {
  const cA = makeCanvas(512, 512);
  const cE = makeCanvas(512, 512);
  if (!cA || !cE) return { albedo: null, emissive: null };
  const ctxA = cA.getContext('2d');
  const ctxE = cE.getContext('2d');
  if (!ctxA || !ctxE) return { albedo: null, emissive: null };

  ctxA.fillStyle = '#1d2d44';
  ctxA.fillRect(0, 0, 512, 512);
  ctxE.fillStyle = '#000000';
  ctxE.fillRect(0, 0, 512, 512);

  const cols = 8;
  const rows = 12;
  const cw = 512 / cols;
  const ch = 512 / rows;

  // Deterministic pseudo-random helper
  let s = 1337;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const px = c * cw + 6;
      const py = r * ch + 5;
      const pw = cw - 12;
      const ph = ch - 10;

      const shade = rand();
      ctxA.fillStyle = shade > 0.5 ? '#2b4a6f' : '#223a59';
      ctxA.fillRect(px, py, pw, ph);

      // Subtle glass sheen diagonal
      ctxA.fillStyle = 'rgba(186, 230, 253, 0.14)';
      ctxA.fillRect(px, py, pw * 0.45, ph * 0.35);

      const lit = rand();
      if (lit > 0.48) {
        const warm = rand() > 0.38;
        ctxE.fillStyle = warm ? '#ffd18a' : '#93d5ff';
        const alpha = 0.5 + rand() * 0.5;
        ctxE.globalAlpha = alpha;
        ctxE.fillRect(px + 1, py + 1, pw - 2, ph - 2);
        ctxE.globalAlpha = 1;
      }
    }
  }

  // Structural spandrel horizontal bands
  ctxA.fillStyle = '#111b2b';
  for (let r = 0; r <= rows; r++) {
    ctxA.fillRect(0, r * ch - 2, 512, 5);
  }

  return {
    albedo: finalizeTexture(cA, 2, 4, true),
    emissive: finalizeTexture(cE, 2, 4, true),
  };
}

function createOldTownWall(): THREE.CanvasTexture | null {
  const canvas = makeCanvas(256, 256);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#e7c9a0';
  ctx.fillRect(0, 0, 256, 256);

  // Subtle plaster stone mottling
  for (let y = 0; y < 256; y += 32) {
    for (let x = 0; x < 256; x += 64) {
      const offset = (y / 32) % 2 === 0 ? 0 : 32;
      ctx.fillStyle = (x + y) % 64 === 0 ? 'rgba(160,110,70,0.12)' : 'rgba(255,245,220,0.16)';
      ctx.fillRect((x + offset) % 256, y, 62, 30);
    }
  }

  // Arched colonial wooden windows
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 3; col++) {
      const x = 22 + col * 80;
      const y = 34 + row * 124;
      ctx.fillStyle = '#5c3a21';
      ctx.fillRect(x, y, 42, 66);
      ctx.fillStyle = '#fcd34d';
      ctx.globalAlpha = 0.25;
      ctx.fillRect(x + 5, y + 6, 32, 54);
      ctx.globalAlpha = 1;
      // Capiz shell window lattice
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x + 21, y);
      ctx.lineTo(x + 21, y + 66);
      ctx.moveTo(x, y + 33);
      ctx.lineTo(x + 42, y + 33);
      ctx.stroke();
    }
  }

  return finalizeTexture(canvas, 1, 1, true);
}

function createRoadAsphalt(): THREE.CanvasTexture | null {
  const canvas = makeCanvas(512, 512);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#242934';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle asphalt grain
  let s = 4242;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  for (let i = 0; i < 4500; i++) {
    const x = Math.floor(rand() * 512);
    const y = Math.floor(rand() * 512);
    const v = 30 + Math.floor(rand() * 28);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 8})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Subtle tire wear tracks
  ctx.fillStyle = 'rgba(12, 16, 22, 0.28)';
  ctx.fillRect(88, 0, 48, 512);
  ctx.fillRect(190, 0, 48, 512);
  ctx.fillRect(280, 0, 48, 512);
  ctx.fillRect(382, 0, 48, 512);

  return finalizeTexture(canvas, 1, 1, true);
}

function createCobblestone(): THREE.CanvasTexture | null {
  const canvas = makeCanvas(256, 256);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#5f554c';
  ctx.fillRect(0, 0, 256, 256);

  for (let y = 0; y < 256; y += 16) {
    const shift = (y / 16) % 2 === 0 ? 0 : 16;
    for (let x = -16; x < 256; x += 32) {
      const shade = 128 + ((x * 7 + y * 13) % 34) - 17;
      ctx.fillStyle = `rgb(${shade + 12}, ${shade}, ${shade - 10})`;
      ctx.fillRect(x + shift + 2, y + 2, 28, 12);
    }
  }

  return finalizeTexture(canvas, 14, 14, true);
}

function createBillboard(
  title: string,
  subtitle: string,
  bgTop: string,
  bgBottom: string,
  accent: string,
): THREE.CanvasTexture | null {
  const canvas = makeCanvas(512, 256);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const grad = ctx.createLinearGradient(0, 0, 512, 256);
  grad.addColorStop(0, bgTop);
  grad.addColorStop(1, bgBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  ctx.strokeStyle = accent;
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 496, 240);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 54px Impact, Arial Black, sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(title, 256, 108);

  ctx.font = 'bold 28px sans-serif';
  ctx.fillStyle = accent;
  ctx.fillText(subtitle, 256, 174);

  return finalizeTexture(canvas, 1, 1, true);
}

export function createProceduralTexturePack(): ProceduralTexturePack {
  const jeepneyLiveries = [
    createJeepneyLivery('#ef4444', '#facc15', '#38bdf8', 'MAYNILA PRIDE'),
    createJeepneyLivery('#0284c7', '#fb7185', '#facc15', 'BAYWALK STAR'),
    createJeepneyLivery('#16a34a', '#fb923c', '#f8fafc', 'HARING KALSADA'),
  ].filter((t): t is THREE.CanvasTexture => t !== null);

  const jeepneySignboard = createJeepneySignboard();
  const tricycleSidecar = createTricycleSidecar();
  const glass = createBuildingGlassTextures();
  const oldTownWall = createOldTownWall();
  const roadAsphalt = createRoadAsphalt();
  const cobblestone = createCobblestone();

  const billboards = [
    createBillboard('MAYNILA 2026', 'PEARL OF THE BAY', '#0f172a', '#be185d', '#facc15'),
    createBillboard('TAPSILOG 24/7', 'POBLACION NIGHT MARKET', '#450a0a', '#ea580c', '#fde047'),
    createBillboard('BGC SKYLINE', 'VICE ARCHIPELAGO CBD', '#082f49', '#0f766e', '#67e8f9'),
    createBillboard('SARI-SARI', 'COLD DRINKS • LOAD • KAPE', '#1e1b4b', '#7e22ce', '#f472b6'),
    createBillboard('BAYWALK KTV', 'OPEN LATE • SUNSET PIER', '#172554', '#db2777', '#38bdf8'),
  ].filter((t): t is THREE.CanvasTexture => t !== null);

  const all: THREE.Texture[] = [
    ...jeepneyLiveries,
    ...billboards,
    ...[jeepneySignboard, tricycleSidecar, glass.albedo, glass.emissive, oldTownWall, roadAsphalt, cobblestone].filter(
      (t): t is THREE.CanvasTexture => t !== null,
    ),
  ];

  return {
    jeepneyLiveries,
    jeepneySignboard,
    tricycleSidecar,
    cbdGlass: glass.albedo,
    cbdGlassEmissive: glass.emissive,
    oldTownWall,
    roadAsphalt,
    cobblestone,
    billboards,
    dispose: () => {
      for (const tex of all) {
        tex.dispose();
      }
    },
  };
}
