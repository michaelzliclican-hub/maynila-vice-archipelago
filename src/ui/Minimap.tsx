import { useEffect, useRef } from 'react';
import { useGameStore } from '@/state/gameStore';

const NS_AVENUES = [-130, -30, 70, 170];
const EW_STREETS = [-210, -110, -10, 90, 190];
const SHORE_X = -175;

export function Minimap() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const playerPos = useGameStore((s) => s.playerPos);
  const playerYaw = useGameStore((s) => s.playerYaw);
  const vehicleBlips = useGameStore((s) => s.vehicleBlips);
  const trafficBlips = useGameStore((s) => s.trafficBlips);
  const district = useGameStore((s) => s.district);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = 188;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== size * dpr) {
      canvas.width = size * dpr;
      canvas.height = size * dpr;
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, size, size);

    const cx = size * 0.5;
    const cy = size * 0.5;
    const radius = size * 0.5 - 4;
    const scale = 0.52; // px per meter

    // Clip radar circle
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.clip();

    // Land base
    ctx.fillStyle = '#182230';
    ctx.fillRect(0, 0, size, size);

    ctx.save();
    ctx.translate(cx, cy);
    // Rotate radar relative to player heading so forward is UP
    ctx.rotate(playerYaw);

    const toLocal = (wx: number, wz: number) => ({
      x: -(wx - playerPos.x) * scale,
      y: -(wz - playerPos.z) * scale,
    });

    // Manila Bay ocean water west of shoreX
    const shore = toLocal(SHORE_X, 0);
    ctx.fillStyle = '#0c4a6e';
    ctx.fillRect(shore.x, -400, 420, 800);

    // Roxas Baywalk seawall shoreline glow
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(shore.x, -400);
    ctx.lineTo(shore.x, 400);
    ctx.stroke();

    // Subtle district zone tints
    const cbdTL = toLocal(180, -220);
    const cbdBR = toLocal(-110, -10);
    ctx.fillStyle = 'rgba(56, 189, 248, 0.08)';
    ctx.fillRect(cbdTL.x, cbdTL.y, cbdBR.x - cbdTL.x, cbdBR.y - cbdTL.y);

    const oldTL = toLocal(180, -10);
    const oldBR = toLocal(-110, 200);
    ctx.fillStyle = 'rgba(251, 146, 60, 0.09)';
    ctx.fillRect(oldTL.x, oldTL.y, oldBR.x - oldTL.x, oldBR.y - oldTL.y);

    // Roads
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 7;
    for (const ax of NS_AVENUES) {
      const p1 = toLocal(ax, -220);
      const p2 = toLocal(ax, 200);
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
    }
    for (const ez of EW_STREETS) {
      const p1 = toLocal(-140, ez);
      const p2 = toLocal(180, ez);
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
    }

    // Maynila Eye Pier marker
    const pier = toLocal(-218, -2);
    ctx.fillStyle = '#fb7185';
    ctx.beginPath();
    ctx.arc(pier.x, pier.y, 4.5, 0, Math.PI * 2);
    ctx.fill();

    // AI traffic blips
    for (const t of trafficBlips) {
      const p = toLocal(t.x, t.z);
      ctx.fillStyle = 'rgba(226, 232, 240, 0.55)';
      ctx.fillRect(p.x - 1.5, p.y - 1.5, 3, 3);
    }

    // Drivable vehicle blips
    for (const v of vehicleBlips) {
      const p = toLocal(v.x, v.z);
      ctx.fillStyle = v.color ?? '#fb923c';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    ctx.restore();

    // Player heading chevron centered
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(6, 7);
    ctx.lineTo(0, 3.5);
    ctx.lineTo(-6, 7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.restore();

    // Outer sleek bezel
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.strokeStyle = district === 'baywalk' ? '#fb923c' : district === 'cbd' ? '#38bdf8' : '#facc15';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }, [playerPos, playerYaw, vehicleBlips, trafficBlips, district]);

  return (
    <div className="relative pointer-events-none">
      <canvas ref={canvasRef} className="w-[188px] h-[188px] rounded-full shadow-2xl" />
      <div className="absolute -bottom-1 left-1/2 -translate-x-1/2 px-2.5 py-0.5 rounded-full bg-slate-950/85 border border-white/15 text-[10px] font-bold tracking-widest text-amber-300 whitespace-nowrap">
        {Math.round(playerPos.x)}E, {Math.round(-playerPos.z)}N
      </div>
    </div>
  );
}
