import { memo } from 'react';
import { Aperture, Camera, Eye, EyeOff, X } from 'lucide-react';
import type { PhotoFilter } from '@/engine/types';
import { useGameStore } from '@/state/gameStore';

const FILTER_OPTIONS: Array<{ id: PhotoFilter; label: string }> = [
  { id: 'none', label: 'None' },
  { id: 'sunset_gold', label: 'Sunset Gold' },
  { id: 'noir', label: 'Noir' },
  { id: 'neon_cyber', label: 'Neon Cyber' },
  { id: 'tropical_film', label: 'Tropical Film' },
];

const FILTER_BACKDROP_STYLE: Record<PhotoFilter, { backdropFilter?: string; background?: string }> = {
  none: {},
  sunset_gold: {
    backdropFilter: 'sepia(0.28) saturate(1.38) contrast(1.06)',
    background:
      'linear-gradient(180deg, rgba(251, 146, 60, 0.14) 0%, rgba(244, 63, 94, 0.06) 55%, rgba(120, 53, 15, 0.18) 100%)',
  },
  noir: {
    backdropFilter: 'grayscale(1) contrast(1.18) brightness(0.96)',
    background: 'rgba(15, 23, 42, 0.08)',
  },
  neon_cyber: {
    backdropFilter: 'saturate(1.48) contrast(1.14) hue-rotate(8deg)',
    background:
      'linear-gradient(135deg, rgba(217, 70, 239, 0.13) 0%, rgba(14, 165, 233, 0.14) 100%)',
  },
  tropical_film: {
    backdropFilter: 'sepia(0.16) saturate(1.26) contrast(1.05) brightness(1.04)',
    background:
      'linear-gradient(180deg, rgba(45, 212, 191, 0.08) 0%, rgba(251, 191, 36, 0.08) 100%)',
  },
};

export const PhotoModeOverlay = memo(function PhotoModeOverlay() {
  const photoMode = useGameStore((s) => s.photoMode);
  const dispatch = useGameStore((s) => s.dispatch);

  if (!photoMode.active) return null;

  const filterStyle = FILTER_BACKDROP_STYLE[photoMode.filter];
  const vignetteAlpha = Math.max(0, Math.min(0.8, photoMode.vignette));

  const update = (settings: Partial<typeof photoMode>) => {
    dispatch({ type: 'UPDATE_PHOTO_SETTINGS', settings });
  };

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between">
      {/* Live CSS Filter Overlay */}
      {photoMode.filter !== 'none' && (
        <div
          className="fixed inset-0 pointer-events-none"
          style={{
            backdropFilter: filterStyle.backdropFilter,
            WebkitBackdropFilter: filterStyle.backdropFilter,
            background: filterStyle.background,
          }}
        />
      )}

      {/* Vignette Overlay */}
      {vignetteAlpha > 0.005 && (
        <div
          className="fixed inset-0 pointer-events-none"
          style={{
            background: `radial-gradient(ellipse at center, rgba(0,0,0,0) 42%, rgba(0,0,0,${vignetteAlpha.toFixed(2)}) 100%)`,
          }}
        />
      )}

      {/* Delicate Rule-of-Thirds Composition Grid */}
      {!photoMode.hideHud && (
        <div className="fixed inset-0 pointer-events-none opacity-25">
          <div className="absolute top-0 bottom-0 left-1/3 w-px bg-white" />
          <div className="absolute top-0 bottom-0 left-2/3 w-px bg-white" />
          <div className="absolute left-0 right-0 top-1/3 h-px bg-white" />
          <div className="absolute left-0 right-0 top-2/3 h-px bg-white" />
        </div>
      )}

      {/* Top Badge (hidden when hideHud is active) */}
      <div className="relative z-10 p-4 sm:p-5 flex items-start justify-between">
        {!photoMode.hideHud ? (
          <div className="hud-glass rounded-xl px-3.5 py-2 flex items-center gap-2.5 border border-white/20">
            <Aperture className="w-4 h-4 text-amber-300" />
            <div>
              <div className="text-[11px] font-black tracking-[0.2em] text-amber-300 uppercase leading-none">
                Photo Mode
              </div>
              <div className="text-[10px] text-white/60 mt-0.5 leading-none">
                Drag mouse to orbit • Scroll to zoom
              </div>
            </div>
          </div>
        ) : (
          <div />
        )}
      </div>

      {/* Bottom Camera Control Bar or Minimal Unhide Pill */}
      <div className="relative z-10 p-4 flex justify-center">
        {photoMode.hideHud ? (
          <button
            type="button"
            data-testid="photo-show-hud"
            onClick={() => update({ hideHud: false })}
            aria-label="Show Photo Mode HUD"
            className="pointer-events-auto hud-glass rounded-full px-3.5 py-1.5 text-[11px] font-bold text-white/85 hover:text-white hover:bg-white/15 border border-white/20 flex items-center gap-1.5 cursor-pointer transition shadow-xl opacity-75 hover:opacity-100"
          >
            <Eye className="w-3.5 h-3.5 text-amber-300" />
            <span>Show HUD (P)</span>
          </button>
        ) : (
          <div
            data-testid="photo-mode-bar"
            style={{ colorScheme: 'dark' }}
            className="pointer-events-auto hud-glass rounded-2xl border border-white/20 px-4 py-3 shadow-2xl max-w-[920px] w-full space-y-2.5"
          >
            {/* Row 1: Filter Pills + Action Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {FILTER_OPTIONS.map((opt) => {
                  const active = photoMode.filter === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`photo-filter-${opt.id}`}
                      aria-label={`Apply ${opt.label} filter`}
                      aria-pressed={active}
                      onClick={() => update({ filter: opt.id })}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                        active
                          ? 'bg-amber-500 border-amber-300 text-slate-950 shadow'
                          : 'bg-white/8 border-white/10 text-white/80 hover:bg-white/15'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  data-testid="photo-hide-hud"
                  onClick={() => update({ hideHud: true })}
                  aria-label="Hide Photo Mode HUD"
                  className="px-2.5 py-1.5 rounded-lg bg-white/8 hover:bg-white/15 border border-white/15 text-[11px] font-bold text-white/85 flex items-center gap-1.5 cursor-pointer transition"
                  title="Hide HUD"
                >
                  <EyeOff className="w-3.5 h-3.5" />
                  <span>Hide HUD</span>
                </button>

                <button
                  type="button"
                  data-testid="photo-capture-png"
                  onClick={() => dispatch({ type: 'TAKE_SCREENSHOT' })}
                  aria-label="Capture screenshot as PNG"
                  className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-amber-500 to-rose-500 hover:from-amber-400 hover:to-rose-400 text-white text-[11px] font-black flex items-center gap-1.5 cursor-pointer transition shadow-lg"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>Capture PNG</span>
                </button>

                <button
                  type="button"
                  data-testid="photo-exit"
                  onClick={() => dispatch({ type: 'SET_PHOTO_MODE', active: false })}
                  aria-label="Exit Photo Mode"
                  className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-rose-500/30 border border-white/15 hover:border-rose-400/50 text-[11px] font-bold text-white flex items-center gap-1 cursor-pointer transition"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Exit (P / Esc)</span>
                </button>
              </div>
            </div>

            {/* Row 2: Camera Sliders (FOV, DoF Bokeh + Focus, Vignette) */}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2 border-t border-white/10 items-center text-[11px]">
              {/* FOV Slider */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="font-bold uppercase tracking-wider text-white/60">FOV</span>
                  <span className="font-mono font-bold text-amber-300">{Math.round(photoMode.fov)}°</span>
                </div>
                <input
                  type="range"
                  min={28}
                  max={85}
                  step={1}
                  data-testid="photo-fov-slider"
                  value={photoMode.fov}
                  onChange={(e) => update({ fov: parseFloat(e.target.value) })}
                  className="w-full studio-slider"
                />
              </div>

              {/* DoF Toggle */}
              <button
                type="button"
                role="switch"
                aria-checked={photoMode.dofEnabled}
                aria-label="Toggle Depth of Field bokeh"
                data-testid="photo-dof-toggle"
                onClick={() => update({ dofEnabled: !photoMode.dofEnabled })}
                className="px-2.5 py-1.5 rounded-lg bg-white/8 hover:bg-white/15 border border-white/12 flex items-center justify-between gap-2 cursor-pointer transition"
              >
                <span className="text-[10px] font-bold uppercase tracking-wider text-white/80">
                  DoF Bokeh
                </span>
                <span
                  className={`w-7 h-4 rounded-full p-0.5 transition flex items-center ${
                    photoMode.dofEnabled ? 'bg-amber-400 justify-end' : 'bg-white/20 justify-start'
                  }`}
                >
                  <span
                    className={`w-3 h-3 rounded-full shadow transition ${
                      photoMode.dofEnabled ? 'bg-slate-950' : 'bg-white/75'
                    }`}
                  />
                </span>
              </button>

              {/* Focus Distance Slider */}
              <div className={`space-y-1 transition ${photoMode.dofEnabled ? 'opacity-100' : 'opacity-45'}`}>
                <div className="flex items-center justify-between text-[10px]">
                  <span className="font-bold uppercase tracking-wider text-white/60">Focus</span>
                  <span className="font-mono font-bold text-sky-300">
                    {Math.round(photoMode.dofFocusDistance)}m
                  </span>
                </div>
                <input
                  type="range"
                  min={3}
                  max={120}
                  step={1}
                  disabled={!photoMode.dofEnabled}
                  data-testid="photo-focus-slider"
                  value={photoMode.dofFocusDistance}
                  onChange={(e) => update({ dofFocusDistance: parseFloat(e.target.value) })}
                  className="w-full studio-slider disabled:cursor-not-allowed"
                />
              </div>

              {/* Vignette Slider */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="font-bold uppercase tracking-wider text-white/60">Vignette</span>
                  <span className="font-mono font-bold text-amber-300">
                    {Math.round(vignetteAlpha * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={0.8}
                  step={0.02}
                  data-testid="photo-vignette-slider"
                  value={vignetteAlpha}
                  onChange={(e) => update({ vignette: parseFloat(e.target.value) })}
                  className="w-full studio-slider"
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
});
