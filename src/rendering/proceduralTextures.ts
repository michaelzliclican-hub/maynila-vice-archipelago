import * as THREE from 'three';

/**
 * MAYNILA concept palette:
 * Cream #F3EBDC, Coastal Teal #4E9A98, Coral #E98B74,
 * Manila Gold #D8A855, Charcoal #32353D, Olive #545946
 */
const PALETTE = {
  cream: '#F3EBDC',
  creamWarm: '#FAF3E6',
  teal: '#4E9A98',
  tealDeep: '#265E63',
  coral: '#E98B74',
  coralDeep: '#C84F3C',
  gold: '#D8A855',
  goldBright: '#F6CF74',
  charcoal: '#32353D',
  charcoalDark: '#1C2029',
  olive: '#545946',
  oliveDeep: '#333A2E',
} as const;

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
  tex.anisotropy = 8;
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

function createPrng(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function drawPainterlyGrain(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  seed: number,
  count: number,
  alpha = 0.045,
): void {
  const rand = createPrng(seed);
  ctx.save();
  for (let i = 0; i < count; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const bw = 12 + rand() * 44;
    const bh = 2 + rand() * 6;
    ctx.fillStyle = rand() > 0.5 ? `rgba(255,248,235,${alpha})` : `rgba(20,24,32,${alpha * 1.15})`;
    ctx.fillRect(x, y, bw, bh);
  }
  ctx.restore();
}

function drawChromeBeadedStrip(
  ctx: CanvasRenderingContext2D,
  w: number,
  y: number,
  h: number,
  rivetSpacing = 22,
): void {
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, '#647080');
  g.addColorStop(0.28, '#F6F9FC');
  g.addColorStop(0.52, '#CBD5E1');
  g.addColorStop(0.82, '#F8FAFC');
  g.addColorStop(1, '#475261');
  ctx.fillStyle = g;
  ctx.fillRect(0, y, w, h);

  // Subtle chrome bead rivets along strip
  for (let x = rivetSpacing * 0.5; x < w; x += rivetSpacing) {
    ctx.fillStyle = 'rgba(30,36,48,0.45)';
    ctx.beginPath();
    ctx.arc(x + 0.8, y + h * 0.52 + 0.8, h * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(x, y + h * 0.48, h * 0.2, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawPhilippineSunMedallion(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  ringColor: string,
  sunColor: string,
): void {
  ctx.save();
  ctx.translate(cx, cy);

  // Outer folk-art filigree halo
  ctx.strokeStyle = PALETTE.cream;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 1.14, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = PALETTE.charcoalDark;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 1.04, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = ringColor;
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.96, 0, Math.PI * 2);
  ctx.stroke();

  // 8 primary rays + 8 minor tapered rays
  for (let i = 0; i < 8; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 4);
    ctx.fillStyle = sunColor;
    ctx.beginPath();
    ctx.moveTo(0, -radius * 0.88);
    ctx.lineTo(radius * 0.13, -radius * 0.34);
    ctx.lineTo(-radius * 0.13, -radius * 0.34);
    ctx.closePath();
    ctx.fill();

    // Fine flanking side needles (classic PH sun motif)
    ctx.fillStyle = PALETTE.creamWarm;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * radius * 0.17, -radius * 0.72);
      ctx.lineTo(s * radius * 0.2, -radius * 0.36);
      ctx.lineTo(s * radius * 0.11, -radius * 0.36);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // Sun core disc
  const coreG = ctx.createRadialGradient(-radius * 0.12, -radius * 0.12, 2, 0, 0, radius * 0.36);
  coreG.addColorStop(0, '#FFF8DC');
  coreG.addColorStop(0.55, sunColor);
  coreG.addColorStop(1, '#B87C22');
  ctx.fillStyle = coreG;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.35, 0, Math.PI * 2);
  ctx.fill();

  // 3 tiny golden stars around outer crest
  for (const ang of [-Math.PI * 0.5, Math.PI * 0.2, Math.PI * 0.8]) {
    const sx = Math.cos(ang) * radius * 1.14;
    const sy = Math.sin(ang) * radius * 1.14;
    ctx.fillStyle = PALETTE.goldBright;
    ctx.beginPath();
    ctx.arc(sx, sy, 3.6, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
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

interface JeepneyLiveryConfig {
  topColor: string;
  midColor: string;
  lowColor: string;
  waveA: string;
  waveB: string;
  flameColor: string;
  route: string;
  subRoute: string;
  motif: 'flames' | 'waves' | 'sunburst';
  seed: number;
}

/**
 * 1024x256 (4:1 aspect ratio) matches the 3.9m x 0.88m jeepney flank cleanly with zero text stretching.
 */
function createJeepneyLivery(cfg: JeepneyLiveryConfig): THREE.CanvasTexture | null {
  const W = 1024;
  const H = 256;
  const canvas = makeCanvas(W, H);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Hand-painted lacquered base gradient
  const baseGrad = ctx.createLinearGradient(0, 0, 0, H);
  baseGrad.addColorStop(0, cfg.topColor);
  baseGrad.addColorStop(0.58, cfg.midColor);
  baseGrad.addColorStop(0.84, cfg.lowColor);
  baseGrad.addColorStop(1, PALETTE.charcoalDark);
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, W, H);

  // Subtle sunlit upper body highlight sheen
  const sheen = ctx.createLinearGradient(0, 14, 0, 86);
  sheen.addColorStop(0, 'rgba(255, 248, 234, 0.24)');
  sheen.addColorStop(1, 'rgba(255, 248, 234, 0.0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 14, W, 72);

  // Sweeping Filipino folk-art coastal wave ribbon across the flank
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, 152);
  ctx.bezierCurveTo(180, 114, 340, 198, 560, 144);
  ctx.bezierCurveTo(730, 102, 860, 168, W, 120);
  ctx.lineTo(W, 184);
  ctx.bezierCurveTo(850, 224, 710, 154, 540, 196);
  ctx.bezierCurveTo(330, 244, 175, 166, 0, 202);
  ctx.closePath();
  ctx.fillStyle = cfg.waveA;
  ctx.fill();

  // Cream pinstripe edging on the main wave ribbon
  ctx.strokeStyle = PALETTE.cream;
  ctx.lineWidth = 4;
  ctx.stroke();

  // Secondary interwoven ribbon
  ctx.beginPath();
  ctx.moveTo(0, 182);
  ctx.bezierCurveTo(210, 148, 370, 224, 595, 172);
  ctx.bezierCurveTo(765, 134, 880, 192, W, 154);
  ctx.lineTo(W, 198);
  ctx.bezierCurveTo(875, 230, 745, 174, 575, 208);
  ctx.bezierCurveTo(355, 250, 195, 182, 0, 214);
  ctx.closePath();
  ctx.fillStyle = cfg.waveB;
  ctx.fill();
  ctx.restore();

  // Stylized folk-art motif tongues on front & rear flanks
  if (cfg.motif === 'flames' || cfg.motif === 'sunburst') {
    ctx.save();
    for (let i = 0; i < 4; i++) {
      const yBase = 48 + i * 24;
      const len = 185 - i * 22;
      ctx.beginPath();
      ctx.moveTo(16, yBase);
      ctx.quadraticCurveTo(len * 0.55, yBase - 18, len, yBase - 4);
      ctx.quadraticCurveTo(len * 0.55, yBase + 8, 16, yBase + 14);
      ctx.closePath();
      ctx.fillStyle = i % 2 === 0 ? cfg.flameColor : PALETTE.goldBright;
      ctx.fill();
      ctx.strokeStyle = PALETTE.cream;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    ctx.restore();
  } else {
    // Coastal curling wave crests
    ctx.save();
    ctx.strokeStyle = PALETTE.cream;
    ctx.lineWidth = 3.5;
    for (let i = 0; i < 3; i++) {
      const cx = 64 + i * 48;
      const cy = 96 + (i % 2) * 14;
      ctx.beginPath();
      ctx.arc(cx, cy, 22, Math.PI * 0.75, Math.PI * 2.15);
      ctx.stroke();
      ctx.fillStyle = PALETTE.goldBright;
      ctx.beginPath();
      ctx.arc(cx + 12, cy - 10, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Ornate painted diamond scrollwork along upper beltline
  ctx.save();
  for (let x = 36; x < W - 36; x += 48) {
    ctx.fillStyle = x % 96 === 36 ? PALETTE.goldBright : PALETTE.cream;
    ctx.beginPath();
    ctx.moveTo(x, 26);
    ctx.lineTo(x + 8, 32);
    ctx.lineTo(x, 38);
    ctx.lineTo(x - 8, 32);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Painted body panel seam lines & louver vent details
  ctx.save();
  ctx.strokeStyle = 'rgba(20, 24, 32, 0.35)';
  ctx.lineWidth = 2;
  for (const sx of [250, 512, 774]) {
    ctx.beginPath();
    ctx.moveTo(sx, 20);
    ctx.lineTo(sx, H - 22);
    ctx.stroke();
  }
  // Small stylized chrome side louvers near rear
  for (let l = 0; l < 5; l++) {
    ctx.fillStyle = 'rgba(18, 22, 30, 0.55)';
    ctx.fillRect(796 + l * 10, 174, 4, 28);
    ctx.fillStyle = 'rgba(243, 235, 220, 0.55)';
    ctx.fillRect(798 + l * 10, 174, 2, 28);
  }
  ctx.restore();

  // Hand-lettered Filipino Jeepney route calligraphy banner
  ctx.save();
  const textX = 212;
  const textY = 104;
  ctx.font = 'italic 900 58px Georgia, Impact, "Arial Black", serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  // Charcoal drop shadow
  ctx.fillStyle = 'rgba(18, 22, 30, 0.85)';
  ctx.fillText(cfg.route, textX + 5, textY + 6);

  // Gold outline stroke
  ctx.strokeStyle = PALETTE.gold;
  ctx.lineWidth = 6;
  ctx.lineJoin = 'round';
  ctx.strokeText(cfg.route, textX, textY);

  // Cream-to-gold painted letter fill
  const letterGrad = ctx.createLinearGradient(0, textY - 28, 0, textY + 26);
  letterGrad.addColorStop(0, '#FFFDF7');
  letterGrad.addColorStop(0.58, PALETTE.cream);
  letterGrad.addColorStop(1, PALETTE.goldBright);
  ctx.fillStyle = letterGrad;
  ctx.fillText(cfg.route, textX, textY);

  // Sub-route ribbon pill underneath
  ctx.font = '800 18px "Trebuchet MS", Arial, sans-serif';
  ctx.fillStyle = PALETTE.charcoalDark;
  drawRoundedRectPath(ctx, textX, textY + 34, 282, 26, 12);
  ctx.fill();
  ctx.strokeStyle = PALETTE.goldBright;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = PALETTE.creamWarm;
  ctx.fillText(cfg.subRoute, textX + 16, textY + 48);
  ctx.restore();

  // Ornate Philippine 8-ray sunburst medallion on rear flank
  drawPhilippineSunMedallion(ctx, 906, 102, 54, cfg.waveA, PALETTE.goldBright);

  // Subtle hand-painted brushstroke texture overlay
  drawPainterlyGrain(ctx, W, H, cfg.seed, 160, 0.032);

  // Top & bottom gleaming chrome-beaded molding rails
  drawChromeBeadedStrip(ctx, W, 8, 12, 26);
  drawChromeBeadedStrip(ctx, W, H - 24, 14, 24);

  // Bottom dark charcoal underbody rocker strip
  ctx.fillStyle = PALETTE.charcoalDark;
  ctx.fillRect(0, H - 10, W, 10);

  return finalizeTexture(canvas, 1, 1, true);
}

/**
 * Vivid glowing retro LED + painted jeepney route signboard (1024x224).
 */
function createJeepneySignboard(): THREE.CanvasTexture | null {
  const W = 1024;
  const H = 224;
  const canvas = makeCanvas(W, H);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Deep high-contrast charcoal housing so sunlit/sunset lettering pops cleanly
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#0D121C');
  bg.addColorStop(0.5, '#151C2A');
  bg.addColorStop(1, '#0B0F18');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle controlled center backlight halo (kept rich, not washed out)
  const glow = ctx.createRadialGradient(W * 0.5, H * 0.52, 16, W * 0.5, H * 0.52, W * 0.44);
  glow.addColorStop(0, 'rgba(246, 207, 116, 0.22)');
  glow.addColorStop(0.55, 'rgba(233, 139, 116, 0.09)');
  glow.addColorStop(1, 'rgba(13, 18, 28, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // Subtle retro LED dot matrix pattern
  ctx.fillStyle = 'rgba(255, 244, 214, 0.06)';
  for (let y = 18; y < H - 18; y += 14) {
    for (let x = 18; x < W - 18; x += 16) {
      ctx.fillRect(x, y, 3, 3);
    }
  }

  // Crisp charcoal outer rim + ornate double Art-Deco border (Manila Gold + Coral)
  ctx.strokeStyle = PALETTE.goldBright;
  ctx.lineWidth = 10;
  drawRoundedRectPath(ctx, 10, 10, W - 20, H - 20, 18);
  ctx.stroke();

  ctx.strokeStyle = PALETTE.coral;
  ctx.lineWidth = 4;
  drawRoundedRectPath(ctx, 22, 22, W - 44, H - 44, 12);
  ctx.stroke();

  // Corner illuminated stars & directional LED chevrons
  for (const cx of [54, W - 54]) {
    ctx.fillStyle = PALETTE.teal;
    ctx.beginPath();
    ctx.arc(cx, H * 0.5, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PALETTE.goldBright;
    ctx.beginPath();
    ctx.arc(cx, H * 0.5, 8, 0, Math.PI * 2);
    ctx.fill();
  }

  // Top micro-header badge
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 21px "Trebuchet MS", Arial, sans-serif';
  ctx.fillStyle = '#FF9F87';
  ctx.fillText('★  MAYNILA BAY EXPRESS  ★', W * 0.5, 46);

  // Main high-contrast backlit route calligraphy (dark stroke + glowing gold/cream fill)
  ctx.save();
  ctx.font = '900 70px Impact, "Arial Black", sans-serif';
  ctx.lineWidth = 10;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#070A10';
  ctx.strokeText('BAYWALK • BGC • QUIAPO', W * 0.5, 120);
  ctx.shadowColor = '#FFBE42';
  ctx.shadowBlur = 16;
  ctx.fillStyle = '#FFF9E5';
  ctx.fillText('BAYWALK • BGC • QUIAPO', W * 0.5, 120);
  ctx.restore();

  // Crisp Manila Gold top-lit pass
  ctx.font = '900 70px Impact, "Arial Black", sans-serif';
  const signTxtG = ctx.createLinearGradient(0, 86, 0, 152);
  signTxtG.addColorStop(0, '#FFFFFF');
  signTxtG.addColorStop(0.55, '#FFE89A');
  signTxtG.addColorStop(1, '#F5BA4B');
  ctx.fillStyle = signTxtG;
  ctx.fillText('BAYWALK • BGC • QUIAPO', W * 0.5, 120);

  // Bottom directional accent line
  ctx.font = '800 19px "Trebuchet MS", Arial, sans-serif';
  ctx.fillStyle = '#89ECE7';
  ctx.fillText('INTRAMUROS  •  POBLACION  •  SUNSET PIER', W * 0.5, 178);

  return finalizeTexture(canvas, 1, 1, true);
}

/**
 * Painted Philippine TODA tricycle sidecar livery (512x512).
 */
function createTricycleSidecar(): THREE.CanvasTexture | null {
  const S = 512;
  const canvas = makeCanvas(S, S);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Sunlit Coastal Teal painted enamel upper body
  const bg = ctx.createLinearGradient(0, 0, 0, S);
  bg.addColorStop(0, '#5AA9A7');
  bg.addColorStop(0.42, PALETTE.teal);
  bg.addColorStop(0.55, PALETTE.tealDeep);
  bg.addColorStop(1, PALETTE.charcoal);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, S, S);

  // Cream mid-body swooping panel
  ctx.fillStyle = PALETTE.cream;
  ctx.fillRect(0, 232, S, 108);

  // Manila Gold & Coral speed pinstripes
  ctx.fillStyle = PALETTE.gold;
  ctx.fillRect(0, 218, S, 16);
  ctx.fillStyle = PALETTE.coral;
  ctx.fillRect(0, 338, S, 22);
  ctx.fillStyle = PALETTE.goldBright;
  ctx.fillRect(0, 360, S, 8);

  // Chrome-beaded top edge
  drawChromeBeadedStrip(ctx, S, 10, 14, 24);

  // Ornate painted TODA shield crest in upper panel
  ctx.save();
  drawRoundedRectPath(ctx, 56, 44, S - 112, 152, 22);
  ctx.fillStyle = PALETTE.charcoalDark;
  ctx.fill();
  ctx.strokeStyle = PALETTE.goldBright;
  ctx.lineWidth = 6;
  ctx.stroke();

  // Inner coral accent line
  drawRoundedRectPath(ctx, 68, 56, S - 136, 128, 14);
  ctx.strokeStyle = PALETTE.coral;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 56px Impact, "Arial Black", sans-serif';
  ctx.fillStyle = '#0D1117';
  ctx.fillText('TODA #08', S * 0.5 + 3, 106);
  ctx.fillStyle = PALETTE.creamWarm;
  ctx.fillText('TODA #08', S * 0.5, 102);

  ctx.font = '800 24px "Trebuchet MS", Arial, sans-serif';
  ctx.fillStyle = PALETTE.goldBright;
  ctx.fillText('★  MAYNILA EXPRESS  ★', S * 0.5, 154);
  ctx.restore();

  // Center cream band: route & franchise plate text
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 32px Georgia, serif';
  ctx.fillStyle = PALETTE.charcoalDark;
  ctx.fillText('BAYWALK • POBLACION', S * 0.5, 274);
  ctx.font = '700 20px "Trebuchet MS", Arial, sans-serif';
  ctx.fillStyle = PALETTE.coralDeep;
  ctx.fillText('OFFICIAL FRANCHISE  •  MNL-084', S * 0.5, 312);
  ctx.restore();

  // Lower charcoal skirt with high-visibility Manila Gold safety chevrons
  ctx.fillStyle = PALETTE.charcoalDark;
  ctx.fillRect(0, 384, S, 128);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 396, S, 64);
  ctx.clip();
  ctx.fillStyle = PALETTE.goldBright;
  for (let x = -80; x < S + 80; x += 52) {
    ctx.beginPath();
    ctx.moveTo(x, 460);
    ctx.lineTo(x + 24, 460);
    ctx.lineTo(x + 56, 396);
    ctx.lineTo(x + 32, 396);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Bottom chrome bumper molding
  drawChromeBeadedStrip(ctx, S, 472, 16, 28);
  drawPainterlyGrain(ctx, S, S, 909, 120, 0.03);

  return finalizeTexture(canvas, 1, 1, true);
}

/**
 * Refined CBD Curtain-Wall Glass + Warm/Cool Emissive Map (512x512).
 */
function createBuildingGlassTextures(): {
  albedo: THREE.CanvasTexture | null;
  emissive: THREE.CanvasTexture | null;
} {
  const S = 512;
  const cA = makeCanvas(S, S);
  const cE = makeCanvas(S, S);
  if (!cA || !cE) return { albedo: null, emissive: null };
  const ctxA = cA.getContext('2d');
  const ctxE = cE.getContext('2d');
  if (!ctxA || !ctxE) return { albedo: null, emissive: null };

  // Anodized charcoal-slate curtain-wall mullion frame base
  ctxA.fillStyle = '#1E2836';
  ctxA.fillRect(0, 0, S, S);
  ctxE.fillStyle = '#000000';
  ctxE.fillRect(0, 0, S, S);

  const cols = 8;
  const rows = 12;
  const cw = S / cols;
  const ch = S / rows;
  const rand = createPrng(2026);

  for (let r = 0; r < rows; r++) {
    // Architectural floor rhythm: sky-lobby / executive floors / quiet upper suites
    const isMechanicalFloor = r === 5 || r === 11;
    const isSkyLobby = r === 2 || r === 8;
    const floorActivity = isSkyLobby ? 0.78 : rand() > 0.28 ? 0.52 : 0.2;
    const floorWarmBias = isSkyLobby ? 0.8 : rand() > 0.45 ? 0.68 : 0.35;

    for (let c = 0; c < cols; c++) {
      const px = c * cw + 4;
      const py = r * ch + 5;
      const pw = cw - 8;
      const ph = ch - 10;

      if (isMechanicalFloor) {
        // Louvered mechanical ventilation band
        ctxA.fillStyle = '#19222E';
        ctxA.fillRect(px, py, pw, ph);
        ctxA.fillStyle = '#2B3A4D';
        for (let ly = py + 3; ly < py + ph - 2; ly += 5) {
          ctxA.fillRect(px + 1, ly, pw - 2, 2);
        }
        continue;
      }

      // Coastal teal-steel glass pane with warm sky top reflection gradient
      const tint = rand();
      const glassGrad = ctxA.createLinearGradient(px, py, px, py + ph);
      if (tint > 0.62) {
        glassGrad.addColorStop(0, '#5FA7B0');
        glassGrad.addColorStop(0.5, '#35687C');
        glassGrad.addColorStop(1, '#203F54');
      } else if (tint > 0.28) {
        glassGrad.addColorStop(0, '#4E8EA0');
        glassGrad.addColorStop(0.55, '#2C5670');
        glassGrad.addColorStop(1, '#1B364C');
      } else {
        glassGrad.addColorStop(0, '#6B9AA6');
        glassGrad.addColorStop(0.45, '#3E657A');
        glassGrad.addColorStop(1, '#233D52');
      }
      ctxA.fillStyle = glassGrad;
      ctxA.fillRect(px, py, pw, ph);

      // Diagonal sunlit sky glint across top-left of glass pane
      ctxA.save();
      ctxA.beginPath();
      ctxA.moveTo(px, py);
      ctxA.lineTo(px + pw * 0.68, py);
      ctxA.lineTo(px + pw * 0.22, py + ph * 0.65);
      ctxA.lineTo(px, py + ph * 0.45);
      ctxA.closePath();
      ctxA.fillStyle = 'rgba(243, 235, 220, 0.16)';
      ctxA.fill();
      ctxA.restore();

      // Subtle vertical curtain-wall blind / interior drape variation
      const blindStyle = rand();
      const blindDrop = blindStyle > 0.62 ? 0.22 + rand() * 0.36 : 0;
      const hasVerticalDrape = blindStyle < 0.28;
      if (blindDrop > 0) {
        ctxA.fillStyle = 'rgba(20, 30, 44, 0.28)';
        ctxA.fillRect(px, py, pw, ph * blindDrop);
        ctxA.fillStyle = 'rgba(218, 228, 236, 0.14)';
        for (let by = py + 3; by < py + ph * blindDrop; by += 4) {
          ctxA.fillRect(px + 1, by, pw - 2, 1);
        }
      } else if (hasVerticalDrape) {
        const sideW = pw * (0.22 + rand() * 0.18);
        ctxA.fillStyle = 'rgba(22, 32, 46, 0.3)';
        ctxA.fillRect(px, py, sideW, ph);
        ctxA.fillRect(px + pw - sideW * 0.7, py, sideW * 0.7, ph);
      }

      // Subtle vertical sub-mullion divider inside wide panes
      ctxA.fillStyle = 'rgba(22, 30, 42, 0.34)';
      ctxA.fillRect(px + pw * 0.5 - 0.75, py, 1.5, ph);

      // Emissive warm cream/gold & cool coastal cyan office glow with blind/floor variety
      const litRoll = rand();
      if (litRoll < floorActivity) {
        const isWarm = rand() < floorWarmBias;
        const intensity = (isSkyLobby ? 0.72 : 0.42) + rand() * 0.48;
        const eGrad = ctxE.createLinearGradient(px, py, px, py + ph);
        if (isWarm) {
          eGrad.addColorStop(0, '#FFF2CC');
          eGrad.addColorStop(0.55, '#F3BE69');
          eGrad.addColorStop(1, '#BC7D38');
        } else {
          eGrad.addColorStop(0, '#D4F7FF');
          eGrad.addColorStop(0.6, '#7DD3DF');
          eGrad.addColorStop(1, '#3D8DA0');
        }
        ctxE.save();
        ctxE.globalAlpha = intensity;
        ctxE.fillStyle = eGrad;
        ctxE.fillRect(px + 2, py + 2, pw - 4, ph - 4);

        // Ceiling troffer light bar & architectural interior silhouettes
        ctxE.fillStyle = 'rgba(255,255,255,0.45)';
        ctxE.fillRect(px + 4, py + 3, pw - 8, 3);
        ctxE.fillStyle = 'rgba(18, 24, 34, 0.38)';
        ctxE.fillRect(px + 2, py + ph - 7, pw - 4, 5);

        // Apply matching horizontal blind / vertical drape attenuation in emissive map!
        if (blindDrop > 0) {
          ctxE.fillStyle = 'rgba(0, 0, 0, 0.62)';
          ctxE.fillRect(px + 2, py + 2, pw - 4, (ph - 4) * blindDrop);
          ctxE.fillStyle = 'rgba(255, 245, 220, 0.14)';
          for (let by = py + 4; by < py + ph * blindDrop; by += 4) {
            ctxE.fillRect(px + 2, by, pw - 4, 1);
          }
        } else if (hasVerticalDrape) {
          const sideW = pw * 0.28;
          ctxE.fillStyle = 'rgba(0, 0, 0, 0.56)';
          ctxE.fillRect(px + 2, py + 2, sideW, ph - 4);
        }

        // Subtle interior vertical column/partition shadow
        if (rand() > 0.55) {
          ctxE.fillStyle = 'rgba(0, 0, 0, 0.34)';
          ctxE.fillRect(px + pw * 0.48, py + 2, 3, ph - 4);
        }
        ctxE.restore();
      }
    }
  }

  // Structural horizontal spandrel beams & vertical metallic mullions with highlight bevels
  for (let r = 0; r <= rows; r++) {
    const sy = Math.round(r * ch);
    ctxA.fillStyle = '#151D29';
    ctxA.fillRect(0, sy - 3, S, 7);
    ctxA.fillStyle = 'rgba(186, 214, 224, 0.28)';
    ctxA.fillRect(0, sy + 3, S, 1.5);
  }
  for (let c = 0; c <= cols; c++) {
    const sx = Math.round(c * cw);
    ctxA.fillStyle = '#18212E';
    ctxA.fillRect(sx - 2, 0, 5, S);
    ctxA.fillStyle = 'rgba(205, 225, 235, 0.22)';
    ctxA.fillRect(sx + 2, 0, 1, S);
  }

  return {
    albedo: finalizeTexture(cA, 2, 4, true),
    emissive: finalizeTexture(cE, 2, 4, true),
  };
}

/**
 * Painted Intramuros Bahay-na-Bato colonial stone wall with Capiz-shell lattice windows
 * and Olive wood louvered shutters (512x512).
 */
function createOldTownWall(): THREE.CanvasTexture | null {
  const S = 512;
  const canvas = makeCanvas(S, S);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Warm sunlit cream-limestone plaster base
  ctx.fillStyle = '#EFE3CE';
  ctx.fillRect(0, 0, S, S);

  // Hand-painted adobe/coral-stone block coursing with warm ochre mottling
  const rand = createPrng(1571);
  const blockH = 32;
  const blockW = 64;
  for (let row = 0; row < S / blockH; row++) {
    const y = row * blockH;
    const offset = row % 2 === 0 ? 0 : blockW * 0.5;
    for (let col = -1; col <= S / blockW; col++) {
      const x = col * blockW + offset;
      const v = rand();
      ctx.fillStyle =
        v > 0.66
          ? 'rgba(218, 191, 152, 0.34)'
          : v > 0.33
            ? 'rgba(255, 249, 236, 0.32)'
            : 'rgba(176, 134, 94, 0.22)';
      ctx.fillRect(x + 2, y + 2, blockW - 4, blockH - 4);

      // Subtle mortar line
      ctx.strokeStyle = 'rgba(128, 98, 70, 0.16)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x + 1, y + 1, blockW - 2, blockH - 2);
    }
  }

  // Carved horizontal stone stringcourse moldings separating stories
  for (const my of [0, 248, 496]) {
    ctx.fillStyle = '#D9C3A3';
    ctx.fillRect(0, my, S, 14);
    ctx.fillStyle = '#FAF3E6';
    ctx.fillRect(0, my, S, 3);
    ctx.fillStyle = 'rgba(90, 64, 42, 0.32)';
    ctx.fillRect(0, my + 13, S, 4);
  }

  // 2 stories x 3 arched Intramuros capiz-shell windows with olive wooden shutters
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 3; col++) {
      const cx = 86 + col * 170;
      const topY = 44 + row * 252;
      const winW = 74;
      const winH = 114;
      const wx = cx - winW * 0.5;

      // Soft recessed stone arch surround + drop shadow
      ctx.fillStyle = 'rgba(84, 58, 38, 0.22)';
      ctx.beginPath();
      ctx.arc(cx, topY + 26, winW * 0.56, Math.PI, 0);
      ctx.lineTo(wx + winW + 6, topY + winH + 10);
      ctx.lineTo(wx - 6, topY + winH + 10);
      ctx.closePath();
      ctx.fill();

      // Flanking Philippine Olive louvered wooden shutters
      const shutterW = 24;
      for (const side of [-1, 1]) {
        const sx = side < 0 ? wx - shutterW - 3 : wx + winW + 3;
        ctx.fillStyle = PALETTE.olive;
        ctx.fillRect(sx, topY + 18, shutterW, winH - 18);
        ctx.strokeStyle = PALETTE.oliveDeep;
        ctx.lineWidth = 2;
        ctx.strokeRect(sx, topY + 18, shutterW, winH - 18);
        // Horizontal wooden louver slats
        ctx.fillStyle = 'rgba(28, 34, 24, 0.42)';
        for (let ly = topY + 26; ly < topY + winH - 6; ly += 8) {
          ctx.fillRect(sx + 3, ly, shutterW - 6, 3);
        }
      }

      // Rich mahogany-walnut arched window frame
      ctx.fillStyle = '#563621';
      ctx.beginPath();
      ctx.arc(cx, topY + 24, winW * 0.5, Math.PI, 0);
      ctx.lineTo(wx + winW, topY + winH);
      ctx.lineTo(wx, topY + winH);
      ctx.closePath();
      ctx.fill();

      // Translucent pearlescent Capiz-shell lattice panes
      const paneX = wx + 7;
      const paneY = topY + 24;
      const paneW = winW - 14;
      const paneH = winH - 32;
      const gridCols = 4;
      const gridRows = 5;
      const cellW = paneW / gridCols;
      const cellH = paneH / gridRows;

      // Arched transom fanlight at top
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, topY + 24, paneW * 0.5, Math.PI, 0);
      ctx.closePath();
      ctx.fillStyle = '#EAD8B4';
      ctx.fill();
      ctx.strokeStyle = '#6B4429';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();

      for (let gr = 0; gr < gridRows; gr++) {
        for (let gc = 0; gc < gridCols; gc++) {
          const gx = paneX + gc * cellW;
          const gy = paneY + gr * cellH;
          const shimmer = (gr + gc) % 2 === 0 ? '#F2E5C8' : '#E2CFA8';
          ctx.fillStyle = shimmer;
          ctx.fillRect(gx + 1, gy + 1, cellW - 2, cellH - 2);
          // Warm interior amber hint on lower panes
          ctx.fillStyle = 'rgba(216, 168, 85, 0.24)';
          ctx.fillRect(gx + 2, gy + 2, cellW - 4, cellH - 4);
        }
      }

      // Crisp dark-wood capiz lattice grid bars
      ctx.strokeStyle = '#4A2C19';
      ctx.lineWidth = 2.2;
      ctx.strokeRect(paneX, paneY, paneW, paneH);
      for (let gc = 1; gc < gridCols; gc++) {
        ctx.beginPath();
        ctx.moveTo(paneX + gc * cellW, paneY);
        ctx.lineTo(paneX + gc * cellW, paneY + paneH);
        ctx.stroke();
      }
      for (let gr = 1; gr < gridRows; gr++) {
        ctx.beginPath();
        ctx.moveTo(paneX, paneY + gr * cellH);
        ctx.lineTo(paneX + paneW, paneY + gr * cellH);
        ctx.stroke();
      }

      // Carved stone window sill & lower ventanilla balustrade
      ctx.fillStyle = '#D4BC9A';
      ctx.fillRect(wx - 10, topY + winH, winW + 20, 10);
      ctx.fillStyle = '#FAF2E4';
      ctx.fillRect(wx - 10, topY + winH, winW + 20, 2.5);

      // Decorative ventanilla iron balusters beneath sill
      ctx.fillStyle = '#3B281B';
      ctx.fillRect(wx + 2, topY + winH + 10, winW - 4, 24);
      ctx.fillStyle = '#C9B08E';
      for (let bx = wx + 8; bx < wx + winW - 6; bx += 11) {
        ctx.fillRect(bx, topY + winH + 12, 4, 20);
      }
    }
  }

  drawPainterlyGrain(ctx, S, S, 1898, 260, 0.035);

  return finalizeTexture(canvas, 1, 1, true);
}

/**
 * Detailed sunlit coastal road asphalt with warm aggregate, wear tracks, and subtle seams (512x512).
 */
function createRoadAsphalt(): THREE.CanvasTexture | null {
  const S = 512;
  const canvas = makeCanvas(S, S);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Warm charcoal-slate coastal tarmac matching MAYNILA Charcoal #32353D
  ctx.fillStyle = '#333842';
  ctx.fillRect(0, 0, S, S);

  const rand = createPrng(4242);

  // Broad painterly tonal variation patches (sun-bleached concrete/tarmac warmth)
  for (let i = 0; i < 42; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = 24 + rand() * 58;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(243, 235, 220, 0.032)' : 'rgba(22, 26, 34, 0.045)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fine mineral asphalt aggregate speckle (warm limestone + cool slate grains)
  for (let i = 0; i < 9500; i++) {
    const x = Math.floor(rand() * S);
    const y = Math.floor(rand() * S);
    const bright = rand();
    if (bright > 0.78) {
      ctx.fillStyle = 'rgba(225, 216, 202, 0.18)';
    } else if (bright > 0.38) {
      const v = 54 + Math.floor(rand() * 26);
      ctx.fillStyle = `rgb(${v + 2}, ${v + 4}, ${v + 9})`;
    } else {
      const v = 26 + Math.floor(rand() * 18);
      ctx.fillStyle = `rgb(${v}, ${v + 2}, ${v + 6})`;
    }
    ctx.fillRect(x, y, bright > 0.9 ? 2 : 1.5, bright > 0.9 ? 2 : 1.5);
  }

  // Subtle polished vehicle tire-wear tracks
  for (const tx of [84, 184, 280, 380]) {
    const trackG = ctx.createLinearGradient(tx, 0, tx + 54, 0);
    trackG.addColorStop(0, 'rgba(18, 22, 28, 0)');
    trackG.addColorStop(0.5, 'rgba(18, 22, 28, 0.24)');
    trackG.addColorStop(1, 'rgba(18, 22, 28, 0)');
    ctx.fillStyle = trackG;
    ctx.fillRect(tx, 0, 54, S);
  }

  // Delicate weathered tar repair seam lines
  ctx.strokeStyle = 'rgba(18, 20, 26, 0.36)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(256, 0);
  ctx.lineTo(254, 180);
  ctx.lineTo(258, 355);
  ctx.lineTo(256, S);
  ctx.stroke();

  // Gentle coastal warm dust near gutter edges
  for (const edge of [0, S - 28]) {
    const dustG = ctx.createLinearGradient(edge, 0, edge + 28, 0);
    if (edge === 0) {
      dustG.addColorStop(0, 'rgba(226, 210, 184, 0.14)');
      dustG.addColorStop(1, 'rgba(226, 210, 184, 0)');
    } else {
      dustG.addColorStop(0, 'rgba(226, 210, 184, 0)');
      dustG.addColorStop(1, 'rgba(226, 210, 184, 0.14)');
    }
    ctx.fillStyle = dustG;
    ctx.fillRect(edge, 0, 28, S);
  }

  return finalizeTexture(canvas, 1, 1, true);
}

/**
 * Warm hand-painted Intramuros cobblestone plaza tiles (512x512).
 */
function createCobblestone(): THREE.CanvasTexture | null {
  const S = 512;
  const canvas = makeCanvas(S, S);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Softened sunlit sand-limestone mortar joint bed (clean at high repeat without harsh moiré)
  ctx.fillStyle = '#9D8F7E';
  ctx.fillRect(0, 0, S, S);

  const rand = createPrng(7777);
  const stoneSwatches = [
    [232, 220, 200], // sunlit cream limestone
    [220, 206, 184], // warm sand travertine
    [208, 192, 170], // weathered adobe
    [216, 188, 168], // subtle terracotta sand
    [198, 188, 172], // warm coastal limestone
  ];

  const rowH = 32;
  const colW = 64;
  for (let row = 0; row < S / rowH; row++) {
    const y = row * rowH;
    const shift = row % 2 === 0 ? 0 : colW * 0.5;
    for (let col = -1; col <= S / colW; col++) {
      const x = col * colW + shift;
      const sw = stoneSwatches[Math.floor(rand() * stoneSwatches.length)];
      const jitter = Math.floor((rand() - 0.5) * 14);
      const r = Math.min(255, Math.max(0, sw[0] + jitter));
      const g = Math.min(255, Math.max(0, sw[1] + jitter));
      const b = Math.min(255, Math.max(0, sw[2] + jitter));

      const pad = 2.5;
      const sx = x + pad;
      const sy = y + pad;
      const swW = colW - pad * 2;
      const swH = rowH - pad * 2;

      drawRoundedRectPath(ctx, sx, sy, swW, swH, 5);
      ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
      ctx.fill();

      // Gentle sunlit top-left bevel highlight
      ctx.strokeStyle = 'rgba(255, 250, 240, 0.24)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(sx + 4, sy + swH - 3);
      ctx.lineTo(sx + 2, sy + 4);
      ctx.lineTo(sx + swW - 4, sy + 2);
      ctx.stroke();

      // Soft warm shadow along bottom-right edge
      ctx.strokeStyle = 'rgba(92, 76, 60, 0.2)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(sx + swW - 2, sy + 4);
      ctx.lineTo(sx + swW - 2, sy + swH - 3);
      ctx.lineTo(sx + 4, sy + swH - 2);
      ctx.stroke();

      // Subtle olive-moss fleck in occasional mortar corner
      if (rand() > 0.89) {
        ctx.fillStyle = 'rgba(84, 89, 70, 0.34)';
        ctx.beginPath();
        ctx.arc(sx, sy, 2.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  drawPainterlyGrain(ctx, S, S, 7788, 220, 0.025);

  return finalizeTexture(canvas, 14, 14, true);
}

type BillboardTheme = 'maynila' | 'tapsilog' | 'bgc' | 'sarisari' | 'ktv';

/**
 * High-contrast illustrated Filipino neon street billboards & shop signs (1024x512).
 */
function createBillboard(
  theme: BillboardTheme,
  title: string,
  subtitle: string,
  bgTop: string,
  bgBottom: string,
  accent: string,
): THREE.CanvasTexture | null {
  const W = 1024;
  const H = 512;
  const canvas = makeCanvas(W, H);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Rich backdrop gradient
  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, bgTop);
  grad.addColorStop(1, bgBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Subtle stylized retro diagonal light rays
  ctx.save();
  ctx.fillStyle = 'rgba(255, 248, 232, 0.05)';
  for (let i = -2; i < 8; i++) {
    ctx.beginPath();
    ctx.moveTo(i * 180, 0);
    ctx.lineTo(i * 180 + 70, 0);
    ctx.lineTo(i * 180 - 110, H);
    ctx.lineTo(i * 180 - 180, H);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Theme-specific illustrated graphic icon on the left/background
  ctx.save();
  if (theme === 'maynila') {
    // Manila Bay golden sunset disc + shimmering teal waves + stylized skyline
    const sunG = ctx.createLinearGradient(165, 110, 165, 290);
    sunG.addColorStop(0, '#FFF2B2');
    sunG.addColorStop(0.55, PALETTE.goldBright);
    sunG.addColorStop(1, PALETTE.coral);
    ctx.fillStyle = sunG;
    ctx.beginPath();
    ctx.arc(170, 215, 92, 0, Math.PI * 2);
    ctx.fill();

    // Retro horizontal sunset slice bars
    ctx.fillStyle = bgBottom;
    for (let sy = 238; sy < 306; sy += 16) {
      ctx.fillRect(72, sy, 196, 6);
    }

    // Coastal bay wave curves
    ctx.strokeStyle = PALETTE.teal;
    ctx.lineWidth = 8;
    for (let w = 0; w < 2; w++) {
      ctx.beginPath();
      ctx.moveTo(64, 336 + w * 24);
      ctx.quadraticCurveTo(118, 316 + w * 24, 170, 336 + w * 24);
      ctx.quadraticCurveTo(222, 356 + w * 24, 278, 336 + w * 24);
      ctx.stroke();
    }

    // Palm silhouette accent on far right
    ctx.fillStyle = 'rgba(20, 26, 38, 0.45)';
    ctx.beginPath();
    ctx.moveTo(918, 468);
    ctx.quadraticCurveTo(892, 340, 868, 224);
    ctx.lineTo(886, 224);
    ctx.quadraticCurveTo(912, 340, 944, 468);
    ctx.closePath();
    ctx.fill();
  } else if (theme === 'tapsilog') {
    // Sizzling plate + sunny-side-up egg + rising steam curls
    ctx.fillStyle = PALETTE.charcoalDark;
    ctx.beginPath();
    ctx.ellipse(174, 296, 108, 66, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = PALETTE.goldBright;
    ctx.lineWidth = 6;
    ctx.stroke();

    // Egg white & golden yolk
    ctx.fillStyle = PALETTE.creamWarm;
    ctx.beginPath();
    ctx.ellipse(142, 286, 44, 30, -0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#F59E0B';
    ctx.beginPath();
    ctx.arc(138, 282, 16, 0, Math.PI * 2);
    ctx.fill();

    // Garlic rice mound
    ctx.fillStyle = '#F5DEB3';
    ctx.beginPath();
    ctx.arc(216, 296, 36, Math.PI, 0);
    ctx.closePath();
    ctx.fill();

    // Warm steam ribbons
    ctx.strokeStyle = PALETTE.goldBright;
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    for (const sx of [130, 174, 218]) {
      ctx.beginPath();
      ctx.moveTo(sx, 206);
      ctx.quadraticCurveTo(sx - 16, 172, sx + 8, 138);
      ctx.stroke();
    }

    // Corner "OPEN 24H" stamp badge
    ctx.fillStyle = PALETTE.coral;
    ctx.beginPath();
    ctx.arc(886, 114, 54, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = PALETTE.creamWarm;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 24px Impact, sans-serif';
    ctx.fillStyle = PALETTE.creamWarm;
    ctx.fillText('OPEN', 886, 100);
    ctx.fillText('24 HRS', 886, 128);
  } else if (theme === 'bgc') {
    // Sleek geometric stepped skyscraper cluster icon
    const towers = [
      { x: 82, w: 46, h: 175, c: '#2A7682' },
      { x: 136, w: 62, h: 255, c: PALETTE.teal },
      { x: 206, w: 50, h: 205, c: '#388594' },
    ];
    for (const t of towers) {
      ctx.fillStyle = t.c;
      ctx.fillRect(t.x, 385 - t.h, t.w, t.h);
      ctx.strokeStyle = '#9CE8F5';
      ctx.lineWidth = 3;
      ctx.strokeRect(t.x, 385 - t.h, t.w, t.h);
      ctx.fillStyle = PALETTE.goldBright;
      for (let wy = 398 - t.h; wy < 368; wy += 20) {
        ctx.fillRect(t.x + 8, wy, t.w - 16, 6);
      }
    }
    // Spire needle
    ctx.fillStyle = PALETTE.goldBright;
    ctx.fillRect(165, 86, 4, 44);
  } else if (theme === 'sarisari') {
    // Festive fiesta bunting pennants across the top
    const pennantColors = [PALETTE.coral, PALETTE.goldBright, PALETTE.teal, PALETTE.cream];
    for (let i = 0; i < 12; i++) {
      const px = 42 + i * 78;
      ctx.fillStyle = pennantColors[i % pennantColors.length];
      ctx.beginPath();
      ctx.moveTo(px, 34);
      ctx.lineTo(px + 68, 34);
      ctx.lineTo(px + 34, 88);
      ctx.closePath();
      ctx.fill();
    }
    // Illustrated iced kape / cold drink cup icon on left
    ctx.fillStyle = PALETTE.creamWarm;
    ctx.beginPath();
    ctx.moveTo(116, 194);
    ctx.lineTo(222, 194);
    ctx.lineTo(204, 368);
    ctx.lineTo(134, 368);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#8B5A2B';
    ctx.fillRect(128, 226, 82, 92);
    ctx.fillStyle = PALETTE.coral;
    ctx.fillRect(164, 126, 12, 72);
    ctx.strokeStyle = PALETTE.goldBright;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(169, 194, 52, Math.PI, 0);
    ctx.stroke();
  } else {
    // Baywalk KTV: Retro neon microphone + glowing sound rings
    ctx.strokeStyle = PALETTE.coral;
    ctx.lineWidth = 5;
    for (const r of [64, 94, 122]) {
      ctx.globalAlpha = 1 - (r - 50) / 110;
      ctx.beginPath();
      ctx.arc(166, 232, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // Retro capsule microphone
    ctx.fillStyle = PALETTE.creamWarm;
    drawRoundedRectPath(ctx, 134, 156, 64, 108, 32);
    ctx.fill();
    ctx.strokeStyle = PALETTE.teal;
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.strokeStyle = PALETTE.charcoalDark;
    ctx.lineWidth = 4;
    for (let gy = 178; gy <= 238; gy += 15) {
      ctx.beginPath();
      ctx.moveTo(142, gy);
      ctx.lineTo(190, gy);
      ctx.stroke();
    }
    ctx.fillStyle = PALETTE.goldBright;
    ctx.fillRect(158, 266, 16, 84);
    ctx.fillRect(128, 346, 76, 14);
  }
  ctx.restore();

  // Crisp double neon outer & inner frame border
  ctx.strokeStyle = accent;
  ctx.lineWidth = 12;
  drawRoundedRectPath(ctx, 16, 16, W - 32, H - 32, 22);
  ctx.stroke();

  ctx.strokeStyle = PALETTE.creamWarm;
  ctx.lineWidth = 3;
  drawRoundedRectPath(ctx, 32, 32, W - 64, H - 64, 14);
  ctx.stroke();

  // Typography centered in the right graphic stage
  const textCenterX = 612;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.save();
  ctx.font = '900 88px Impact, "Arial Black", sans-serif';
  ctx.shadowColor = accent;
  ctx.shadowBlur = 22;
  ctx.fillStyle = 'rgba(12, 16, 24, 0.85)';
  ctx.fillText(title, textCenterX + 6, 214);
  ctx.fillStyle = PALETTE.creamWarm;
  ctx.fillText(title, textCenterX, 208);
  ctx.restore();

  // Subtitle pill banner
  drawRoundedRectPath(ctx, textCenterX - 318, 294, 636, 68, 34);
  ctx.fillStyle = 'rgba(20, 26, 36, 0.72)';
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.font = '800 32px "Trebuchet MS", Arial, sans-serif';
  ctx.fillStyle = accent;
  ctx.fillText(subtitle, textCenterX, 329);

  // Decorative coastal bar underneath
  ctx.fillStyle = PALETTE.goldBright;
  ctx.fillRect(textCenterX - 180, 396, 360, 6);

  drawPainterlyGrain(ctx, W, H, title.length * 137, 150, 0.024);

  return finalizeTexture(canvas, 1, 1, true);
}

export function createProceduralTexturePack(): ProceduralTexturePack {
  const jeepneyLiveries = [
    createJeepneyLivery({
      topColor: '#DF644F',
      midColor: '#C94D3B',
      lowColor: '#8B2E22',
      waveA: PALETTE.teal,
      waveB: PALETTE.gold,
      flameColor: PALETTE.coral,
      route: 'MAYNILA PRIDE',
      subRoute: 'ROXAS BAYWALK  •  QUIAPO',
      motif: 'flames',
      seed: 101,
    }),
    createJeepneyLivery({
      topColor: '#56A6A4',
      midColor: '#3B8486',
      lowColor: '#22535A',
      waveA: PALETTE.coral,
      waveB: PALETTE.goldBright,
      flameColor: PALETTE.coral,
      route: 'BAYWALK STAR',
      subRoute: 'SUNSET PIER  •  BGC LOOP',
      motif: 'waves',
      seed: 202,
    }),
    createJeepneyLivery({
      topColor: '#667554',
      midColor: '#4D5C43',
      lowColor: '#2F3A2B',
      waveA: PALETTE.gold,
      waveB: PALETTE.coral,
      flameColor: PALETTE.goldBright,
      route: 'HARING KALSADA',
      subRoute: 'INTRAMUROS  •  POBLACION',
      motif: 'sunburst',
      seed: 303,
    }),
  ].filter((t): t is THREE.CanvasTexture => t !== null);

  const jeepneySignboard = createJeepneySignboard();
  const tricycleSidecar = createTricycleSidecar();
  const glass = createBuildingGlassTextures();
  const oldTownWall = createOldTownWall();
  const roadAsphalt = createRoadAsphalt();
  const cobblestone = createCobblestone();

  const billboards = [
    createBillboard(
      'maynila',
      'MAYNILA 2026',
      'PEARL OF THE BAY',
      '#1A2840',
      '#9B4349',
      PALETTE.goldBright,
    ),
    createBillboard(
      'tapsilog',
      'TAPSILOG 24/7',
      'POBLACION NIGHT MARKET',
      '#3B211E',
      '#B54A33',
      PALETTE.goldBright,
    ),
    createBillboard(
      'bgc',
      'BGC SKYLINE',
      'VICE ARCHIPELAGO CBD',
      '#152B3B',
      '#2B6E73',
      '#8EE6EA',
    ),
    createBillboard(
      'sarisari',
      'SARI-SARI',
      'COLD DRINKS • LOAD • KAPE',
      '#2A3444',
      '#4E7F7E',
      PALETTE.coral,
    ),
    createBillboard(
      'ktv',
      'BAYWALK KTV',
      'OPEN LATE • SUNSET PIER',
      '#1B2038',
      '#7C3454',
      '#7CE0DC',
    ),
  ].filter((t): t is THREE.CanvasTexture => t !== null);

  const all: THREE.Texture[] = [
    ...jeepneyLiveries,
    ...billboards,
    ...[
      jeepneySignboard,
      tricycleSidecar,
      glass.albedo,
      glass.emissive,
      oldTownWall,
      roadAsphalt,
      cobblestone,
    ].filter((t): t is THREE.CanvasTexture => t !== null),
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
