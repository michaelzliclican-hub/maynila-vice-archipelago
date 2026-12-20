import { useState } from 'react';
import {
  Camera,
  CloudRain,
  Moon,
  SlidersHorizontal,
  Sun,
  Sunset,
  Volume2,
  VolumeX,
  HelpCircle,
} from 'lucide-react';
import { DISTRICT_LABELS, WEATHER_LABELS } from '@/engine/types';
import { useGameStore } from '@/state/gameStore';
import { Minimap } from './Minimap';

function formatClock(hours: number): string {
  const h = Math.floor(((hours % 24) + 24) % 24);
  const m = Math.floor((hours - Math.floor(hours)) * 60);
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
}

export function HudOverlay() {
  const [showHelp, setShowHelp] = useState(false);

  const rendererBackend = useGameStore((s) => s.rendererBackend);
  const fps = useGameStore((s) => s.fps);
  const gameMode = useGameStore((s) => s.gameMode);
  const timeOfDay = useGameStore((s) => s.timeOfDay);
  const weather = useGameStore((s) => s.weather);
  const district = useGameStore((s) => s.district);
  const speedKmh = useGameStore((s) => s.speedKmh);
  const inVehicle = useGameStore((s) => s.inVehicle);
  const activeVehicleLabel = useGameStore((s) => s.activeVehicleLabel);
  const nearbyVehicleLabel = useGameStore((s) => s.nearbyVehicleLabel);
  const isVehicleFlipped = useGameStore((s) => s.isVehicleFlipped);
  const cameraPreset = useGameStore((s) => s.cameraPreset);
  const muted = useGameStore((s) => s.muted);
  const toastMessage = useGameStore((s) => s.toastMessage);
  const studioOpen = useGameStore((s) => s.studioOpen);
  const wanted = useGameStore((s) => s.wanted);

  const dispatch = useGameStore((s) => s.dispatch);
  const toggleStudioOpen = useGameStore((s) => s.toggleStudioOpen);

  const WeatherIcon =
    weather === 'monsoon'
      ? CloudRain
      : weather === 'sunset'
        ? Sunset
        : weather === 'night_neon'
          ? Moon
          : Sun;

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-4 sm:p-5">
      {/* Top Row */}
      <div className="flex items-start justify-between gap-4">
        {/* Title & District Badge */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2.5">
            <span className="px-2.5 py-1 rounded-md bg-gradient-to-r from-amber-500 to-rose-500 text-[11px] font-black tracking-[0.2em] text-white shadow-lg">
              MAYNILA
            </span>
            <span className="text-[11px] font-bold tracking-[0.22em] text-white/85 hud-text-shadow">
              VICE ARCHIPELAGO
            </span>
          </div>
          <div className="flex items-center gap-2 text-xs font-semibold tracking-widest text-amber-200 hud-text-shadow">
            <span>{DISTRICT_LABELS[district]}</span>
            <span className="text-white/40">•</span>
            <span className="uppercase text-sky-200">
              {gameMode === 'studio' ? 'STUDIO FREE-FLY' : WEATHER_LABELS[weather]}
            </span>
          </div>
        </div>

        {/* Top-Right Telemetry & Quick Buttons */}
        <div className="flex flex-col items-end gap-2">
          <div className="pointer-events-auto flex items-center gap-2">
            <div className="hud-glass rounded-xl px-3 py-1.5 flex items-center gap-2.5 text-xs font-semibold">
              <WeatherIcon className="w-4 h-4 text-amber-300" />
              <span className="tabular-nums text-white">{formatClock(timeOfDay)}</span>
              <span className="w-px h-3.5 bg-white/20" />
              <span
                className={`uppercase text-[10px] font-black tracking-wider px-1.5 py-0.5 rounded ${
                  rendererBackend === 'webgpu'
                    ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-400/40'
                    : 'bg-sky-500/25 text-sky-300 border border-sky-400/40'
                }`}
              >
                {rendererBackend}
              </span>
              <span className="tabular-nums text-white/75 text-[11px]">{fps} FPS</span>
            </div>

            <button
              type="button"
              onClick={() => dispatch({ type: 'SET_MUTED', muted: !muted })}
              className="hud-glass rounded-xl p-2 hover:bg-white/15 transition cursor-pointer"
              title={muted ? 'Unmute Audio' : 'Mute Audio'}
            >
              {muted ? <VolumeX className="w-4 h-4 text-rose-300" /> : <Volume2 className="w-4 h-4 text-white" />}
            </button>

            <button
              type="button"
              onClick={() => dispatch({ type: 'CYCLE_CAMERA' })}
              className="hud-glass rounded-xl px-2.5 py-2 hover:bg-white/15 transition flex items-center gap-1.5 text-[11px] font-bold uppercase cursor-pointer"
              title="Cycle Camera (C)"
            >
              <Camera className="w-4 h-4 text-sky-300" />
              <span className="hidden sm:inline">{cameraPreset}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowHelp((v) => !v)}
              className="hud-glass rounded-xl p-2 hover:bg-white/15 transition cursor-pointer"
              title="Controls"
            >
              <HelpCircle className="w-4 h-4 text-white/85" />
            </button>

            <button
              type="button"
              onClick={toggleStudioOpen}
              className={`rounded-xl px-3 py-2 flex items-center gap-1.5 text-xs font-bold transition cursor-pointer border shadow-lg ${
                studioOpen
                  ? 'bg-amber-500 border-amber-300 text-slate-950'
                  : 'hud-glass text-white hover:bg-white/15 border-white/20'
              }`}
              title="Toggle Live World Studio (F1)"
            >
              <SlidersHorizontal className="w-4 h-4" />
              <span>Studio (F1)</span>
            </button>
          </div>

          {/* GTA-style 5-Star PNP Wanted Bar */}
          {wanted.stars > 0 && (
            <div
              data-testid="wanted-bar"
              className={`hud-glass rounded-xl px-3.5 py-1.5 flex items-center gap-2.5 border shadow-2xl ${
                wanted.status === 'evading'
                  ? 'border-white/70 animate-pulse'
                  : 'border-rose-500/75 shadow-rose-950/60'
              }`}
            >
              <div className="flex items-center gap-1 text-lg leading-none">
                {[1, 2, 3, 4, 5].map((n) => (
                  <span
                    key={n}
                    className={
                      n <= wanted.stars
                        ? wanted.status === 'evading'
                          ? 'text-white drop-shadow-[0_0_8px_rgba(255,255,255,0.9)]'
                          : 'text-amber-300 drop-shadow-[0_0_8px_rgba(245,158,11,0.9)]'
                        : 'text-white/20'
                    }
                  >
                    ★
                  </span>
                ))}
              </div>
              <div className="flex flex-col items-end leading-tight text-[9px] font-black tracking-widest uppercase">
                <span className={wanted.status === 'evading' ? 'text-sky-200' : 'text-rose-300'}>
                  {wanted.status === 'evading'
                    ? `EVADING ${Math.round(wanted.evadeProgress * 100)}%`
                    : `${wanted.activeUnits} UNITS`}
                </span>
                {wanted.hasHelicopter && <span className="text-amber-200">CHOPPER</span>}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-20 px-4 py-1.5 rounded-full hud-glass border border-amber-300/40 text-xs font-bold tracking-wide text-amber-200 shadow-2xl">
          {toastMessage}
        </div>
      )}

      {/* Controls Quick Sheet */}
      {showHelp && (
        <div className="pointer-events-auto fixed top-16 right-5 z-20 w-72 hud-glass rounded-2xl p-4 text-xs space-y-2 border border-white/20">
          <div className="flex items-center justify-between font-bold text-amber-300 tracking-wider uppercase">
            <span>Controls</span>
            <button onClick={() => setShowHelp(false)} className="text-white/60 hover:text-white cursor-pointer">
              Close
            </button>
          </div>
          <div className="grid grid-cols-2 gap-y-1.5 text-white/85">
            <span className="font-mono text-amber-200">WASD / Arrows</span>
            <span>Move / Drive</span>
            <span className="font-mono text-amber-200">Drag Mouse</span>
            <span>Orbit Camera</span>
            <span className="font-mono text-amber-200">E / F</span>
            <span>Enter / Exit Vehicle</span>
            <span className="font-mono text-amber-200">Space</span>
            <span>Jump / Handbrake Drift</span>
            <span className="font-mono text-amber-200">H</span>
            <span>Jeepney Air Horn</span>
            <span className="font-mono text-amber-200">C</span>
            <span>Camera Angle</span>
            <span className="font-mono text-amber-200">R</span>
            <span>Flip Vehicle Upright</span>
            <span className="font-mono text-amber-200">G</span>
            <span>Toggle Wayfarer Shades</span>
            <span className="font-mono text-amber-200">1 / 2 / 3 / 4</span>
            <span>Sun / Sunset / Rain / Night</span>
            <span className="font-mono text-amber-200">F1</span>
            <span>Live World Studio</span>
            <span className="font-mono text-amber-200">F2 / F3</span>
            <span>+1 Wanted Star / Clear</span>
          </div>
        </div>
      )}

      {/* Contextual Center-Bottom Prompt */}
      <div className="flex flex-col items-center gap-2 pointer-events-none">
        {!inVehicle && nearbyVehicleLabel && gameMode === 'play' && (
          <div className="hud-glass rounded-full px-5 py-2 border border-amber-300/50 text-xs font-bold tracking-wide text-white shadow-2xl">
            Press <span className="px-1.5 py-0.5 mx-1 rounded bg-amber-400 text-slate-950 font-black">E</span> to drive{' '}
            <span className="text-amber-300">{nearbyVehicleLabel}</span>
          </div>
        )}
        {inVehicle && isVehicleFlipped && (
          <div className="hud-glass rounded-full px-5 py-2 border border-rose-400/60 text-xs font-bold text-rose-200 shadow-2xl">
            Press <span className="px-1.5 py-0.5 mx-1 rounded bg-rose-400 text-slate-950 font-black">R</span> to recover vehicle
          </div>
        )}
      </div>

      {/* Bottom Row: Minimap + Speedometer */}
      <div className="flex items-end justify-between gap-4">
        <Minimap />

        <div className="flex flex-col items-end gap-2">
          {inVehicle ? (
            <div className="hud-glass rounded-2xl px-5 py-3 min-w-[180px] text-right border border-white/20">
              <div className="text-[10px] font-black tracking-[0.18em] text-amber-300 uppercase">
                {activeVehicleLabel}
              </div>
              <div className="flex items-baseline justify-end gap-1.5 mt-0.5">
                <span
                  data-testid="speedometer-value"
                  className="text-4xl font-black tabular-nums leading-none text-white"
                >
                  {speedKmh}
                </span>
                <span className="text-xs font-bold text-white/60 uppercase">KM/H</span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-white/15 mt-2 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-emerald-400 via-amber-400 to-rose-500 transition-all duration-100"
                  style={{ width: `${Math.min(100, (speedKmh / 145) * 100)}%` }}
                />
              </div>
              <div className="text-[10px] text-white/55 mt-1.5 font-medium">
                E Exit • Space Drift • H Horn
              </div>
            </div>
          ) : (
            <div className="hud-glass rounded-xl px-3.5 py-2 text-right text-[11px] text-white/75 font-medium">
              <div>ON FOOT • <span className="text-amber-300 font-bold">SHIFT</span> Sprint</div>
              <div className="text-[10px] text-white/55">Walk to Baywalk vehicles & press E</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
