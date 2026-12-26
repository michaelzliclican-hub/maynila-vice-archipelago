import { useState } from 'react';
import {
  Aperture,
  Camera,
  CloudRain,
  Moon,
  Radio,
  SlidersHorizontal,
  Sun,
  Sunset,
  Trophy,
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

function formatTimer(sec: number): string {
  const clamped = Math.max(0, Math.ceil(sec));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

function formatStopwatch(sec: number): string {
  const clamped = Math.max(0, Math.floor(sec));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

function formatSplitDelta(deltaSec: number): string {
  const rounded = Math.round(deltaSec * 10) / 10;
  if (Math.abs(rounded) < 0.05) return '0.0s';
  return rounded > 0 ? `+${rounded.toFixed(1)}s` : `-${Math.abs(rounded).toFixed(1)}s`;
}

function formatOrdinal(pos: number): string {
  if (pos === 1) return '1ST';
  if (pos === 2) return '2ND';
  if (pos === 3) return '3RD';
  return `${pos}TH`;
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
  const vehicleIntegrity = useGameStore((s) => s.vehicleIntegrity);
  const damageStage = useGameStore((s) => s.damageStage);
  const inBoat = useGameStore((s) => s.inBoat);
  const activeBoatLabel = useGameStore((s) => s.activeBoatLabel);
  const nearbyBoatLabel = useGameStore((s) => s.nearbyBoatLabel);
  const nearRepairBay = useGameStore((s) => s.nearRepairBay);
  const repairCostPhp = useGameStore((s) => s.repairCostPhp);
  const cameraPreset = useGameStore((s) => s.cameraPreset);
  const muted = useGameStore((s) => s.muted);
  const toastMessage = useGameStore((s) => s.toastMessage);
  const studioOpen = useGameStore((s) => s.studioOpen);
  const wanted = useGameStore((s) => s.wanted);
  const mission = useGameStore((s) => s.mission);
  const race = useGameStore((s) => s.race);
  const achievementToast = useGameStore((s) => s.achievementToast);
  const collectibles = useGameStore((s) => s.collectibles);
  const speedTraps = useGameStore((s) => s.speedTraps);
  const progress = useGameStore((s) => s.progress);
  const radio = useGameStore((s) => s.radio);
  const photoMode = useGameStore((s) => s.photoMode);
  const stuntCombo = useGameStore((s) => s.stuntCombo);

  const dispatch = useGameStore((s) => s.dispatch);
  const toggleStudioOpen = useGameStore((s) => s.toggleStudioOpen);

  if (photoMode.active) return null;

  const WeatherIcon =
    weather === 'monsoon'
      ? CloudRain
      : weather === 'sunset'
        ? Sunset
        : weather === 'night_neon'
          ? Moon
          : Sun;

  const speedTrapFlashAlpha =
    speedTraps.flashTimer > 0
      ? Math.max(0, Math.min(1, speedTraps.flashTimer / 0.35))
      : 0;
  const hasTopCenterBanner =
    mission.status === 'active' ||
    race.status === 'countdown' ||
    race.status === 'racing';

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-4 sm:p-5">
      {/* Subtle Speed Trap Camera Flash Vignette */}
      {speedTrapFlashAlpha > 0 && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-40"
          style={{
            background: `radial-gradient(circle at center, rgba(255,251,235,${(speedTrapFlashAlpha * 0.08).toFixed(3)}) 0%, rgba(254,243,199,${(speedTrapFlashAlpha * 0.16).toFixed(3)}) 62%, rgba(251,146,60,${(speedTrapFlashAlpha * 0.28).toFixed(3)}) 100%)`,
          }}
        />
      )}

      {/* Speed Trap Flash Banner */}
      {speedTraps.bannerTimer > 0 && speedTraps.lastTrapLabel && (
        <div
          data-testid="speed-trap-banner"
          className={`pointer-events-none fixed left-1/2 -translate-x-1/2 z-20 hud-glass rounded-2xl px-4 py-2 border border-rose-400/55 shadow-2xl shadow-amber-950/50 flex items-center gap-3 max-w-[92vw] ${
            hasTopCenterBanner ? 'top-[136px]' : 'top-20'
          }`}
        >
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-rose-500/30 to-amber-500/30 border border-amber-300/50 flex items-center justify-center shrink-0">
            <Camera className="w-3.5 h-3.5 text-amber-200" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-black tracking-[0.16em] uppercase text-rose-300 truncate">
                {speedTraps.lastTrapLabel}
              </span>
              {speedTraps.lastIsNewBest && (
                <span className="text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-400/25 border border-amber-300/60 text-amber-200 shrink-0 leading-none">
                  NEW PB
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 mt-0.5 leading-none">
              <span className="font-mono text-sm font-black text-white tabular-nums">
                {Math.round(speedTraps.lastSpeedKmh)} KM/H
              </span>
              <span className="text-xs leading-none tracking-tight">
                {[1, 2, 3].map((n) => (
                  <span
                    key={n}
                    className={
                      n <= speedTraps.lastStars
                        ? 'text-amber-300 drop-shadow-[0_0_6px_rgba(251,191,36,0.8)]'
                        : 'text-white/20'
                    }
                  >
                    ★
                  </span>
                ))}
              </span>
              {speedTraps.lastBonusPhp > 0 && (
                <span className="font-mono text-[11px] font-black text-emerald-300 tabular-nums">
                  +₱{speedTraps.lastBonusPhp.toLocaleString()}
                </span>
              )}
            </div>
          </div>
        </div>
      )}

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
          {/* Compact Cash, Missions & Relic Pills */}
          <div className="flex items-center gap-1.5">
            <div
              data-testid="progress-pill"
              className="w-fit hud-glass rounded-full px-3 py-1 flex items-center gap-2 text-[11px] font-bold border border-emerald-400/25"
            >
              <span className="text-emerald-300 tabular-nums">
                ₱ {progress.cashPhp.toLocaleString()}
              </span>
              <span className="text-white/30">•</span>
              <span className="text-amber-200 tabular-nums">
                {progress.totalMissionsCompleted}/6
              </span>
            </div>
            <div
              data-testid="hud-relics-pill"
              title={`+₱${collectibles.rewardEachPhp.toLocaleString()} each · ₱${collectibles.jackpotPhp.toLocaleString()} jackpot at ${collectibles.total}/${collectibles.total}`}
              className={`pointer-events-auto w-fit hud-glass rounded-full px-2.5 py-1 flex items-center gap-1.5 text-[11px] font-bold border whitespace-nowrap ${
                collectibles.jackpotEarned
                  ? 'border-amber-300/65 bg-amber-500/20 text-amber-200'
                  : 'border-teal-300/35 text-teal-200'
              }`}
            >
              <span className="text-amber-300 leading-none">✦</span>
              <span className="tabular-nums">
                {collectibles.collected}/{collectibles.total}
              </span>
            </div>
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
              <span
                className={`tabular-nums text-[11px] font-bold transition-colors duration-300 ${
                  fps >= 45
                    ? 'text-emerald-300'
                    : fps >= 24
                      ? 'text-amber-300'
                      : 'text-rose-300'
                }`}
              >
                {fps} FPS
              </span>
            </div>

            <button
              type="button"
              onClick={() => dispatch({ type: 'SET_MUTED', muted: !muted })}
              className="hud-glass rounded-xl p-2 hover:bg-white/15 transition cursor-pointer"
              title={muted ? 'Unmute Audio' : 'Mute Audio'}
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            >
              {muted ? <VolumeX className="w-4 h-4 text-rose-300" /> : <Volume2 className="w-4 h-4 text-white" />}
            </button>

            <button
              type="button"
              onClick={() => dispatch({ type: 'CYCLE_CAMERA' })}
              className="hud-glass rounded-xl px-2.5 py-2 hover:bg-white/15 transition flex items-center gap-1.5 text-[11px] font-bold uppercase cursor-pointer"
              title="Cycle Camera (C)"
              aria-label={`Cycle camera angle (current: ${cameraPreset})`}
            >
              <Camera className="w-4 h-4 text-sky-300" />
              <span className="hidden sm:inline">{cameraPreset}</span>
            </button>

            <button
              type="button"
              data-testid="photo-mode-btn"
              onClick={() => dispatch({ type: 'SET_PHOTO_MODE', active: true })}
              className="hud-glass rounded-xl p-2 hover:bg-white/15 transition cursor-pointer"
              title="Photo Mode (P)"
              aria-label="Enter Photo Mode"
            >
              <Aperture className="w-4 h-4 text-amber-300" />
            </button>

            <button
              type="button"
              onClick={() => setShowHelp((v) => !v)}
              className="hud-glass rounded-xl p-2 hover:bg-white/15 transition cursor-pointer"
              title="Controls"
              aria-label={showHelp ? 'Hide controls help' : 'Show controls help'}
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
              aria-label={studioOpen ? 'Close Live World Studio' : 'Open Live World Studio'}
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

      {/* Active Mission Objective Banner (Top-Center) */}
      {mission.status === 'active' &&
        race.status !== 'countdown' &&
        race.status !== 'racing' && (
        <div
          data-testid="mission-banner"
          className="fixed top-16 left-1/2 -translate-x-1/2 z-20 pointer-events-auto hud-glass rounded-2xl px-4 py-2 border border-amber-400/50 shadow-2xl flex items-center gap-3.5 max-w-[90vw]"
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-black tracking-[0.18em] uppercase text-amber-300 truncate">
                {mission.activeTitle ?? 'ACTIVE MISSION'}
              </span>
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/25 text-amber-200 border border-amber-400/30 tabular-nums shrink-0">
                Checkpoint {mission.checkpointIndex + 1}/{Math.max(1, mission.checkpointTotal)}
              </span>
            </div>
            <div className="flex items-center gap-2 text-[11px] text-white/85 mt-0.5">
              <span className="truncate font-semibold">{mission.checkpointLabel ?? 'Reach waypoint'}</span>
              <span className="text-white/35">•</span>
              <span className="font-mono text-sky-300 font-bold tabular-nums shrink-0">
                {Math.round(mission.distanceToCheckpoint)}m
              </span>
            </div>
          </div>

          <div className="w-px h-7 bg-white/15 shrink-0" />

          <div
            className={`font-mono text-base font-black tabular-nums shrink-0 ${
              mission.timeRemainingSec <= 15 ? 'text-rose-400 animate-pulse' : 'text-white'
            }`}
          >
            {formatTimer(mission.timeRemainingSec)}
          </div>

          <button
            type="button"
            data-testid="mission-abandon-btn"
            onClick={() => dispatch({ type: 'ABANDON_MISSION' })}
            className="px-2 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/40 text-[10px] font-bold text-rose-200 uppercase tracking-wider cursor-pointer shrink-0 transition"
          >
            Abandon
          </button>
        </div>
      )}

      {/* Active Race Banner (Top-Center, shares clean top-16 slot) */}
      {(race.status === 'countdown' || race.status === 'racing') && (
        <div
          data-testid="race-banner"
          className="fixed top-16 left-1/2 -translate-x-1/2 z-20 pointer-events-auto hud-glass rounded-2xl px-4 py-2 border border-fuchsia-400/55 shadow-2xl flex items-center gap-3 max-w-[90vw]"
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-black tracking-[0.18em] uppercase text-fuchsia-300 truncate">
                {race.activeTitle ?? 'STREET RACE'}
              </span>
              <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-amber-500/25 text-amber-200 border border-amber-400/40 tabular-nums shrink-0">
                POS {race.position}/{Math.max(1, race.totalRacers)}
              </span>
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-teal-500/25 text-teal-200 border border-teal-400/35 tabular-nums shrink-0">
                LAP {race.lap}/{Math.max(1, race.totalLaps)}
              </span>
              {race.ghostActive && (
                <span
                  data-testid="race-ghost-badge"
                  className="text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-200 border border-cyan-400/40 shrink-0"
                >
                  GHOST
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 text-[11px] text-white/85 mt-0.5">
              <span className="uppercase text-[10px] font-bold tracking-wider text-white/60">
                {race.mode === 'boat' ? 'Regatta' : 'Circuit'}
              </span>
              <span className="text-white/35">•</span>
              <span className="font-mono text-sky-300 font-bold tabular-nums shrink-0">
                {Math.round(race.distanceToGate)}m
              </span>
              {race.totalGates > 0 && (
                <>
                  <span className="text-white/35">•</span>
                  <span className="font-mono text-[10px] text-white/70 tabular-nums shrink-0">
                    Gate {Math.min(race.gateIndex + 1, race.totalGates)}/{race.totalGates}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="w-px h-7 bg-white/15 shrink-0" />

          <div className="flex items-center gap-1.5 shrink-0">
            <div className="font-mono text-base font-black tabular-nums text-white shrink-0">
              {formatStopwatch(race.elapsedSec)}
            </div>
            {race.lastSplitDeltaTimer > 0 && race.lastSplitDeltaSec !== null && (
              <span
                data-testid="race-split-delta"
                className={`font-mono text-[11px] font-black tabular-nums px-1.5 py-0.5 rounded-md border shrink-0 leading-none ${
                  race.lastSplitDeltaSec <= 0
                    ? 'bg-emerald-500/25 border-emerald-400/50 text-emerald-200'
                    : 'bg-rose-500/25 border-rose-400/50 text-rose-200'
                }`}
              >
                {formatSplitDelta(race.lastSplitDeltaSec)}
              </span>
            )}
          </div>

          <button
            type="button"
            data-testid="race-quit-btn"
            onClick={() => dispatch({ type: 'ABANDON_RACE' })}
            className="px-2 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/40 text-[10px] font-bold text-rose-200 uppercase tracking-wider cursor-pointer shrink-0 transition"
          >
            Quit
          </button>
        </div>
      )}

      {/* Big Center Race Countdown Overlay */}
      {race.status === 'countdown' && (
        <div
          data-testid="race-countdown"
          className="fixed inset-0 z-30 pointer-events-none flex items-center justify-center"
        >
          {race.countdownSec > 0.2 ? (
            <div
              className="text-8xl sm:text-9xl font-black tabular-nums text-amber-300 tracking-tight select-none animate-pulse"
              style={{
                textShadow:
                  '0 0 28px rgba(251,191,36,0.9), 0 0 64px rgba(245,158,11,0.65), 0 6px 24px rgba(0,0,0,0.75)',
              }}
            >
              {Math.min(3, Math.ceil(race.countdownSec))}
            </div>
          ) : (
            <div
              className="text-7xl sm:text-8xl font-black uppercase tracking-[0.16em] text-emerald-300 select-none animate-bounce"
              style={{
                textShadow:
                  '0 0 32px rgba(52,211,153,0.95), 0 0 68px rgba(251,191,36,0.55), 0 6px 24px rgba(0,0,0,0.75)',
              }}
            >
              GO!
            </div>
          )}
        </div>
      )}

      {/* Race Finish Podium Card */}
      {race.status === 'finished' && race.resultBannerTimer > 0 && (
        <div
          data-testid="race-result-banner"
          className="fixed inset-0 z-30 pointer-events-none flex items-center justify-center"
        >
          <div
            className={`hud-glass rounded-2xl px-8 py-5 border-2 shadow-2xl text-center ${
              race.finishPosition === 1
                ? 'border-amber-400/85 shadow-amber-900/50'
                : race.finishPosition === 2
                  ? 'border-slate-300/80 shadow-slate-900/50'
                  : race.finishPosition === 3
                    ? 'border-orange-400/80 shadow-orange-950/50'
                    : 'border-white/35 shadow-slate-950/60'
            }`}
          >
            <div
              className={`text-2xl sm:text-4xl font-black tracking-[0.18em] uppercase hud-text-shadow ${
                race.finishPosition === 1
                  ? 'text-amber-300'
                  : race.finishPosition === 2
                    ? 'text-slate-100'
                    : race.finishPosition === 3
                      ? 'text-orange-300'
                      : 'text-white/85'
              }`}
            >
              {formatOrdinal(race.finishPosition ?? race.position)} PLACE
            </div>
            {race.lastPrizePhp > 0 && (
              <div className="text-lg font-black text-emerald-300 tabular-nums mt-1 drop-shadow-[0_0_10px_rgba(52,211,153,0.55)]">
                +₱{race.lastPrizePhp.toLocaleString()}
              </div>
            )}
            <div className="flex items-center justify-center gap-2 text-xs font-semibold tracking-widest uppercase text-white/75 mt-1.5">
              <span>{race.activeTitle ?? 'Race Complete'}</span>
              <span className="text-white/35">•</span>
              <span className="font-mono text-sky-300 tabular-nums">
                {formatStopwatch(race.elapsedSec)}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Golden Trophy Toast (top-left below Cash pill; clears Race/Mission banner & Wanted bar) */}
      {achievementToast && (
        <div
          data-testid="achievement-toast"
          className="fixed top-[104px] left-5 z-20 pointer-events-none hud-glass rounded-xl px-3 py-2 border border-amber-400/65 shadow-2xl shadow-amber-950/40 flex items-center gap-2.5 max-w-[260px]"
        >
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-amber-400 to-yellow-600 flex items-center justify-center shrink-0 shadow-[0_0_12px_rgba(251,191,36,0.5)]">
            <Trophy className="w-4 h-4 text-slate-950" />
          </div>
          <div className="min-w-0 leading-tight">
            <div className="text-[9px] font-black tracking-[0.16em] uppercase text-amber-300">
              Trophy Unlocked
            </div>
            <div className="text-[11px] font-bold text-white truncate">
              {achievementToast.title}
            </div>
            <div className="text-[10px] font-mono font-bold text-emerald-300 tabular-nums">
              +₱{achievementToast.rewardPhp.toLocaleString()}
            </div>
          </div>
        </div>
      )}

      {/* Mission Result Flash Banner (Center) */}
      {mission.resultBannerTimer > 0 &&
        (mission.status === 'completed' || mission.status === 'failed') && (
          <div
            data-testid="mission-result-banner"
            className="fixed inset-0 z-30 pointer-events-none flex items-center justify-center"
          >
            <div
              className={`hud-glass rounded-2xl px-8 py-5 border-2 shadow-2xl text-center ${
                mission.status === 'completed'
                  ? 'border-amber-400/80 shadow-amber-900/40'
                  : 'border-rose-500/80 shadow-rose-950/50'
              }`}
            >
              <div
                className={`text-2xl sm:text-3xl font-black tracking-[0.2em] uppercase hud-text-shadow ${
                  mission.status === 'completed' ? 'text-amber-300' : 'text-rose-400'
                }`}
              >
                {mission.status === 'completed'
                  ? `MISSION PASSED (+₱${mission.lastRewardPhp.toLocaleString()})`
                  : 'MISSION FAILED'}
              </div>
              {mission.lastResultTitle && (
                <div className="text-xs font-semibold tracking-widest uppercase text-white/80 mt-1.5">
                  {mission.lastResultTitle}
                </div>
              )}
            </div>
          </div>
        )}

      {/* Toast Notification */}
      {toastMessage && (
        <div
          className={`fixed left-1/2 -translate-x-1/2 z-20 px-4 py-1.5 rounded-full hud-glass border border-amber-300/40 text-xs font-bold tracking-wide text-amber-200 shadow-2xl ${
            mission.status === 'active' ||
            race.status === 'countdown' ||
            race.status === 'racing'
              ? 'top-[128px]'
              : 'top-20'
          }`}
        >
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
            <span className="font-mono text-amber-200">B</span>
            <span>Cycle Car Radio</span>
            <span className="font-mono text-amber-200">P</span>
            <span>Photo Mode</span>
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
        {/* Drift / Stunt Combo Pill */}
        {(stuntCombo.active || stuntCombo.resultBannerTimer > 0) && (
          <div
            data-testid="stunt-combo-pill"
            className={`hud-glass rounded-2xl px-4 py-1.5 border shadow-2xl min-w-[180px] text-center transition-colors ${
              stuntCombo.active
                ? 'border-amber-400/70 shadow-amber-950/50'
                : stuntCombo.busted
                  ? 'border-rose-500/80 shadow-rose-950/60'
                  : 'border-emerald-400/80 shadow-emerald-950/50'
            }`}
          >
            {stuntCombo.active ? (
              <>
                <div className="flex items-center justify-center gap-1.5 text-xs font-black tracking-[0.14em] uppercase leading-tight">
                  <span className="text-amber-300">
                    {stuntCombo.label ?? (stuntCombo.kind ? stuntCombo.kind.replace('_', ' ') : 'STUNT')}
                  </span>
                  <span className="text-white/40">•</span>
                  <span className="font-mono text-white tabular-nums">
                    {Math.round(stuntCombo.score).toLocaleString()}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-amber-400/25 border border-amber-300/40 text-[10px] font-mono text-amber-200 tabular-nums leading-none">
                    ×{stuntCombo.multiplier}
                  </span>
                </div>
                <div className="w-full h-1 rounded-full bg-white/15 mt-1 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-amber-500 via-amber-300 to-yellow-200 transition-all duration-75"
                    style={{
                      width: `${Math.max(0, Math.min(100, stuntCombo.bankTimerRatio * 100))}%`,
                    }}
                  />
                </div>
              </>
            ) : stuntCombo.busted ? (
              <div className="text-xs font-black tracking-[0.16em] uppercase text-rose-400">
                COMBO LOST
              </div>
            ) : (
              <div className="flex items-center justify-center gap-1.5 text-xs font-black tracking-[0.12em] uppercase text-emerald-300">
                <span>BANKED +₱{stuntCombo.lastBankedCash.toLocaleString()}!</span>
                {stuntCombo.lastBankedLabel && (
                  <span className="text-[10px] text-white/75 font-bold">
                    {stuntCombo.lastBankedLabel}
                  </span>
                )}
              </div>
            )}
          </div>
        )}
        {!inVehicle && !inBoat && nearbyVehicleLabel && gameMode === 'play' && (
          <div className="hud-glass rounded-full px-5 py-2 border border-amber-300/50 text-xs font-bold tracking-wide text-white shadow-2xl">
            Press <span className="px-1.5 py-0.5 mx-1 rounded bg-amber-400 text-slate-950 font-black">E</span> to drive{' '}
            <span className="text-amber-300">{nearbyVehicleLabel}</span>
          </div>
        )}
        {!inVehicle && !inBoat && nearbyBoatLabel && gameMode === 'play' && (
          <div className="hud-glass rounded-full px-5 py-2 border border-cyan-300/55 text-xs font-bold tracking-wide text-white shadow-2xl">
            Press <span className="px-1.5 py-0.5 mx-1 rounded bg-cyan-400 text-slate-950 font-black">E</span> to board{' '}
            <span className="text-cyan-300">{nearbyBoatLabel}</span>
          </div>
        )}
        {inVehicle && !inBoat && nearRepairBay && vehicleIntegrity < 99 && (
          <button
            type="button"
            data-testid="repair-prompt-btn"
            onClick={() => dispatch({ type: 'REPAIR_VEHICLE' })}
            className="pointer-events-auto hud-glass rounded-full px-5 py-2 border border-emerald-400/60 hover:bg-emerald-500/20 text-xs font-bold tracking-wide text-white shadow-2xl cursor-pointer transition"
          >
            Press <span className="px-1.5 py-0.5 mx-1 rounded bg-emerald-400 text-slate-950 font-black">F</span> or Click to Repair{' '}
            <span className="text-emerald-300">(₱{repairCostPhp.toLocaleString()} / Free if broke)</span>
          </button>
        )}
        {inVehicle && !inBoat && isVehicleFlipped && (
          <div className="hud-glass rounded-full px-5 py-2 border border-rose-400/60 text-xs font-bold text-rose-200 shadow-2xl">
            Press <span className="px-1.5 py-0.5 mx-1 rounded bg-rose-400 text-slate-950 font-black">R</span> to recover vehicle
          </div>
        )}
      </div>

      {/* Bottom Row: Minimap + Speedometer */}
      <div className="flex items-end justify-between gap-4">
        <Minimap />

        <div className="flex flex-col items-end gap-2">
          {/* Car Radio Chip (hidden while Studio drawer is open so it doesn't peek behind it) */}
          {!studioOpen && (
            <button
              type="button"
              data-testid="radio-chip"
              onClick={() => dispatch({ type: 'CYCLE_RADIO_STATION', dir: 1 })}
              title="Click or press B to cycle Car Radio"
              className="pointer-events-auto hud-glass rounded-xl px-3 py-1.5 border border-white/15 hover:bg-white/15 transition flex items-center gap-2.5 text-left cursor-pointer max-w-[240px]"
            >
              <Radio
                className={`w-3.5 h-3.5 shrink-0 ${
                  radio.isPlaying ? 'text-amber-300' : 'text-white/45'
                }`}
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 leading-none">
                  <span className="text-[10px] font-black tracking-wider text-amber-300 tabular-nums">
                    {radio.freq}
                  </span>
                  <span className="text-[10px] font-bold text-white/90 truncate">
                    {radio.name}
                  </span>
                </div>
                <div className="text-[9px] text-white/55 truncate mt-0.5 leading-none">
                  {radio.isPlaying ? radio.trackTitle : 'Press B to tune'}
                </div>
              </div>
              {radio.isPlaying && (
                <div className="flex items-end gap-0.5 h-3.5 shrink-0" aria-hidden="true">
                  <span
                    className="w-0.5 h-2 rounded-full bg-amber-300 animate-pulse"
                    style={{ animationDuration: '0.55s' }}
                  />
                  <span
                    className="w-0.5 h-3.5 rounded-full bg-rose-400 animate-pulse"
                    style={{ animationDuration: '0.45s', animationDelay: '0.15s' }}
                  />
                  <span
                    className="w-0.5 h-2.5 rounded-full bg-sky-300 animate-pulse"
                    style={{ animationDuration: '0.6s', animationDelay: '0.3s' }}
                  />
                </div>
              )}
            </button>
          )}

          {inBoat ? (
            <div className="hud-glass rounded-2xl px-5 py-3 min-w-[180px] text-right border border-cyan-400/40">
              <div className="text-[10px] font-black tracking-[0.18em] text-cyan-300 uppercase">
                {activeBoatLabel ?? 'Marine Vessel'}
              </div>
              <div className="flex items-baseline justify-end gap-1.5 mt-0.5">
                <span
                  data-testid="speedometer-value"
                  className="text-4xl font-black tabular-nums leading-none text-white"
                >
                  {Math.round(speedKmh / 1.852)}
                </span>
                <span className="text-xs font-bold text-cyan-200/80 uppercase">KN</span>
              </div>
              <div className="text-[10px] font-mono text-white/55 tabular-nums mt-0.5">
                {speedKmh} KM/H
              </div>
              <div className="w-full h-1.5 rounded-full bg-white/15 mt-2 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-cyan-400 via-teal-400 to-sky-300 transition-all duration-100"
                  style={{ width: `${Math.min(100, (speedKmh / 85) * 100)}%` }}
                />
              </div>
              <div className="text-[10px] text-white/55 mt-1.5 font-medium">
                E Exit Boat • W/S Throttle
              </div>
            </div>
          ) : inVehicle ? (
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
              {(() => {
                const clampedInt = Math.max(0, Math.min(100, Math.round(vehicleIntegrity)));
                const barColor =
                  clampedInt >= 60
                    ? 'bg-emerald-400'
                    : clampedInt >= 30
                      ? 'bg-amber-400'
                      : 'bg-rose-500';
                const textColor =
                  clampedInt >= 60
                    ? 'text-emerald-300'
                    : clampedInt >= 30
                      ? 'text-amber-300'
                      : 'text-rose-300';
                return (
                  <div className="mt-2 space-y-1">
                    <div className="flex items-center justify-between text-[9px] font-black tracking-wider uppercase">
                      <span className="text-white/50">
                        {damageStage !== 'pristine' ? damageStage : 'CHASSIS'}
                      </span>
                      <span className={`font-mono tabular-nums ${textColor}`}>
                        INT {clampedInt}%
                      </span>
                    </div>
                    <div className="w-full h-1 rounded-full bg-white/15 overflow-hidden">
                      <div
                        data-testid="integrity-bar"
                        className={`h-full transition-all duration-150 ${barColor}`}
                        style={{ width: `${clampedInt}%` }}
                      />
                    </div>
                  </div>
                );
              })()}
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
