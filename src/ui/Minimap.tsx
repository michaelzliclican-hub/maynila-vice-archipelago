import { memo, useEffect, useRef } from 'react';
import type { DistrictId } from '@/engine/types';
import { useGameStore } from '@/state/gameStore';

const NS_AVENUES = [-130, -30, 70, 170];
const EW_STREETS = [-210, -110, -10, 90, 190];
const SHORE_X = -175;
const MINIMAP_SIZE = 188;
const IDLE_REDRAW_MS = 180;

interface MinimapDrawSnapshot {
  px: number;
  pz: number;
  yaw: number;
  district: DistrictId;
  wantedStars: number;
  dpr: number;
  totalBlips: number;
  blipSignature: number;
  time: number;
}

function hashBlips(
  list: ReadonlyArray<{ x: number; z: number; yaw?: number; kind?: string }>,
  seed: number,
): number {
  let h = Math.imul(seed ^ list.length, 0x9e3779b1);
  for (let i = 0; i < list.length; i++) {
    const b = list[i];
    h = Math.imul(h ^ Math.round(b.x * 10), 0x85ebca6b);
    h = Math.imul(h ^ Math.round(b.z * 10), 0xc2b2ae35);
    if (b.yaw !== undefined) {
      h = Math.imul(h ^ Math.round(b.yaw * 100), 0x27d4eb2f);
    }
    if (b.kind !== undefined) {
      h = Math.imul(h ^ b.kind.length ^ b.kind.charCodeAt(0), 0x165667b1);
    }
  }
  return h | 0;
}

export const Minimap = memo(function Minimap() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastDrawRef = useRef<MinimapDrawSnapshot | null>(null);
  const playerPos = useGameStore((s) => s.playerPos);
  const playerYaw = useGameStore((s) => s.playerYaw);
  const vehicleBlips = useGameStore((s) => s.vehicleBlips);
  const trafficBlips = useGameStore((s) => s.trafficBlips);
  const policeBlips = useGameStore((s) => s.policeBlips);
  const missionBlips = useGameStore((s) => s.missionBlips);
  const boatBlips = useGameStore((s) => s.boatBlips);
  const repairBayBlips = useGameStore((s) => s.repairBayBlips);
  const buoyBlips = useGameStore((s) => s.buoyBlips);
  const raceBlips = useGameStore((s) => s.raceBlips);
  const wanted = useGameStore((s) => s.wanted);
  const district = useGameStore((s) => s.district);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = MINIMAP_SIZE;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const totalBlips =
      vehicleBlips.length +
      trafficBlips.length +
      policeBlips.length +
      missionBlips.length +
      boatBlips.length +
      repairBayBlips.length +
      buoyBlips.length +
      raceBlips.length;
    const blipSignature = hashBlips(
      raceBlips,
      hashBlips(
        buoyBlips,
        hashBlips(
          repairBayBlips,
          hashBlips(
            boatBlips,
            hashBlips(
              missionBlips,
              hashBlips(
                policeBlips,
                hashBlips(trafficBlips, hashBlips(vehicleBlips, 0x12345678)),
              ),
            ),
          ),
        ),
      ),
    );

    const now = performance.now();
    const prev = lastDrawRef.current;
    const unchanged =
      prev !== null &&
      prev.dpr === dpr &&
      prev.district === district &&
      prev.wantedStars === wanted.stars &&
      prev.totalBlips === totalBlips &&
      prev.blipSignature === blipSignature &&
      Math.abs(prev.px - playerPos.x) < 0.08 &&
      Math.abs(prev.pz - playerPos.z) < 0.08 &&
      Math.abs(prev.yaw - playerYaw) < 0.004;

    if (unchanged && now - prev.time < IDLE_REDRAW_MS) {
      return;
    }

    lastDrawRef.current = {
      px: playerPos.x,
      pz: playerPos.z,
      yaw: playerYaw,
      district,
      wantedStars: wanted.stars,
      dpr,
      totalBlips,
      blipSignature,
      time: now,
    };

    const targetSize = Math.round(size * dpr);
    if (prev === null || prev.dpr !== dpr || canvas.width !== targetSize || canvas.height !== targetSize) {
      canvas.width = targetSize;
      canvas.height = targetSize;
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
    ctx.fillRect(shore.x, -450, 480, 900);

    // Pasig-style River channel (z in [-292, -236])
    const riverTL = toLocal(220, -292);
    const riverBR = toLocal(-175, -236);
    ctx.fillStyle = '#0c4a6e';
    ctx.fillRect(riverTL.x, riverTL.y, riverBR.x - riverTL.x, riverBR.y - riverTL.y);

    // Tropical Cove sandy beach patch
    const cove = toLocal(-135, -368);
    ctx.fillStyle = 'rgba(214, 189, 138, 0.55)';
    ctx.beginPath();
    ctx.arc(cove.x, cove.y, 26 * scale, 0, Math.PI * 2);
    ctx.fill();

    // Roxas Baywalk seawall shoreline glow
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(shore.x, -450);
    ctx.lineTo(shore.x, 450);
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

    // Roads (including twin bridges across river & North Harbor quay road at z=-335)
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 7;
    for (const ax of NS_AVENUES) {
      const topZ = ax === -30 || ax === 70 ? -340 : -220;
      const p1 = toLocal(ax, topZ);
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
    // North Harbor quay road
    const port1 = toLocal(-140, -335);
    const port2 = toLocal(180, -335);
    ctx.beginPath();
    ctx.moveTo(port1.x, port1.y);
    ctx.lineTo(port2.x, port2.y);
    ctx.stroke();

    // Elevated Metro Skyway highlight stripe (x = 170)
    const sky1 = toLocal(170, -255);
    const sky2 = toLocal(170, 195);
    ctx.strokeStyle = '#eab308';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(sky1.x, sky1.y);
    ctx.lineTo(sky2.x, sky2.y);
    ctx.stroke();

    // Maynila Eye Pier marker
    const pier = toLocal(-218, -2);
    ctx.fillStyle = '#fb7185';
    ctx.beginPath();
    ctx.arc(pier.x, pier.y, 4.5, 0, Math.PI * 2);
    ctx.fill();

    // Repair bay markers (emerald square with '+' cross)
    for (const rb of repairBayBlips) {
      const p = toLocal(rb.x, rb.z);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(-playerYaw);
      ctx.fillStyle = rb.color ?? '#10b981';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1;
      ctx.fillRect(-4.5, -4.5, 9, 9);
      ctx.strokeRect(-4.5, -4.5, 9, 9);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-2.5, 0);
      ctx.lineTo(2.5, 0);
      ctx.moveTo(0, -2.5);
      ctx.lineTo(0, 2.5);
      ctx.stroke();
      ctx.restore();
    }

    // Boat markers (crisp cyan chevron)
    for (const bb of boatBlips) {
      const p = toLocal(bb.x, bb.z);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(-bb.yaw);
      ctx.fillStyle = bb.color ?? '#22d3ee';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(0, -5.5);
      ctx.lineTo(4.2, 4.2);
      ctx.lineTo(0, 2);
      ctx.lineTo(-4.2, 4.2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Buoy slalom gate markers (small crisp orange-white hollow circles in Manila Bay)
    for (const buoy of buoyBlips) {
      const p = toLocal(buoy.x, buoy.z);
      ctx.save();
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3.3, 0, Math.PI * 2);
      ctx.strokeStyle = buoy.color ?? '#fb923c';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(p.x, p.y, 1.4, 0, Math.PI * 2);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 0.9;
      ctx.stroke();
      ctx.restore();
    }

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

    // Police & Helicopter blips
    for (const pb of policeBlips) {
      const p = toLocal(pb.x, pb.z);
      if (pb.kind === 'heli') {
        ctx.strokeStyle = '#f8fafc';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(p.x - 5, p.y);
        ctx.lineTo(p.x + 5, p.y);
        ctx.moveTo(p.x, p.y - 5);
        ctx.lineTo(p.x, p.y + 5);
        ctx.stroke();
      } else {
        ctx.fillStyle = pb.color ?? '#ef4444';
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    // Mission start markers & active checkpoint guide line / pulsing beacon
    const pulse = 0.5 + 0.5 * Math.sin(performance.now() * 0.008);
    for (const mb of missionBlips) {
      const p = toLocal(mb.x, mb.z);
      if (mb.kind === 'mission_start') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.fillStyle = mb.color ?? '#22d3ee';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(0, -5);
        ctx.lineTo(4.5, 0);
        ctx.lineTo(0, 5);
        ctx.lineTo(-4.5, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      } else if (mb.kind === 'checkpoint') {
        // Dashed amber guide line from player center to checkpoint
        ctx.save();
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();

        // Clamp pulsing gold beacon to radar rim if checkpoint is far away
        const dist = Math.hypot(p.x, p.y);
        const maxR = radius - 9;
        const bx = dist > maxR && dist > 0.001 ? (p.x / dist) * maxR : p.x;
        const by = dist > maxR && dist > 0.001 ? (p.y / dist) * maxR : p.y;

        ctx.fillStyle = `rgba(251, 191, 36, ${(0.25 + pulse * 0.35).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(bx, by, 6 + pulse * 4, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = mb.color ?? '#facc15';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(bx, by, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (mb.kind === 'collectible') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(-playerYaw);

        // Soft glowing amber/gold halo
        ctx.fillStyle = `rgba(251, 191, 36, ${(0.22 + pulse * 0.22).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(0, 0, 5.2 + pulse * 1.4, 0, Math.PI * 2);
        ctx.fill();

        // Crisp upright amber/gold diamond
        ctx.fillStyle = mb.color ?? '#fbbf24';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(0, -4.4);
        ctx.lineTo(3.6, 0);
        ctx.lineTo(0, 4.4);
        ctx.lineTo(-3.6, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Tiny warm-cream inner glint
        ctx.fillStyle = '#fef3c7';
        ctx.beginPath();
        ctx.moveTo(0, -1.7);
        ctx.lineTo(1.3, 0);
        ctx.lineTo(0, 1.7);
        ctx.lineTo(-1.3, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      } else if (mb.kind === 'speed_trap') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(-playerYaw);

        // Soft rose-amber radar pulse halo
        ctx.fillStyle = `rgba(251, 113, 133, ${(0.18 + pulse * 0.24).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(0, 0, 5.2 + pulse * 2.0, 0, Math.PI * 2);
        ctx.fill();

        // Crisp rose-amber radar square housing
        ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
        ctx.strokeStyle = mb.color ?? '#fb7185';
        ctx.lineWidth = 1.6;
        ctx.fillRect(-3.6, -3.6, 7.2, 7.2);
        ctx.strokeRect(-3.6, -3.6, 7.2, 7.2);

        // Tiny amber-white strobe pulse dot
        ctx.fillStyle = pulse > 0.5 ? '#fef3c7' : '#fbbf24';
        ctx.beginPath();
        ctx.arc(0, 0, 1.3 + pulse * 0.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // Race rival dots & pulsing teal-gold race gate beacon
    for (const rb of raceBlips) {
      const p = toLocal(rb.x, rb.z);
      if (rb.kind === 'racer') {
        ctx.fillStyle = rb.color ?? '#e879f9';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4.1, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (rb.kind === 'race_gate') {
        const dist = Math.hypot(p.x, p.y);
        const maxR = radius - 9;
        const gx = dist > maxR && dist > 0.001 ? (p.x / dist) * maxR : p.x;
        const gy = dist > maxR && dist > 0.001 ? (p.y / dist) * maxR : p.y;

        ctx.fillStyle = `rgba(45, 212, 191, ${(0.24 + pulse * 0.36).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(gx, gy, 6.5 + pulse * 4, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(gx, gy, 5, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = rb.color ?? '#2dd4bf';
        ctx.beginPath();
        ctx.arc(gx, gy, 2.8, 0, Math.PI * 2);
        ctx.fill();
      }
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
    ctx.strokeStyle =
      wanted.stars > 0
        ? '#ef4444'
        : district === 'baywalk'
          ? '#fb923c'
          : district === 'cbd'
            ? '#38bdf8'
            : district === 'skyway'
              ? '#eab308'
              : district === 'port_cove'
                ? '#2dd4bf'
                : '#facc15';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }, [playerPos, playerYaw, vehicleBlips, trafficBlips, policeBlips, missionBlips, boatBlips, repairBayBlips, buoyBlips, raceBlips, wanted.stars, district]);

  return (
    <div className="relative pointer-events-none">
      <canvas ref={canvasRef} className="w-[188px] h-[188px] rounded-full shadow-2xl" />
      <div className="absolute -bottom-1 left-1/2 -translate-x-1/2 px-2.5 py-0.5 rounded-full bg-slate-950/85 border border-white/15 text-[10px] font-bold tracking-widest text-amber-300 whitespace-nowrap">
        {Math.round(playerPos.x)}E, {Math.round(-playerPos.z)}N
      </div>
    </div>
  );
});
