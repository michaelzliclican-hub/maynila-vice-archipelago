import { useState } from 'react';
import {
  Car,
  CloudRain,
  Download,
  MapPin,
  Moon,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Sun,
  Sunset,
  Trash2,
  Undo2,
  Upload,
  X,
  Eye,
} from 'lucide-react';
import { parseSnapshot, serializeSnapshot } from '@/engine/CommandBus';
import { TELEPORT_PRESETS, type VehicleType, type WeatherPreset } from '@/engine/types';
import { useGameStore } from '@/state/gameStore';

const LOCAL_STORAGE_KEY = 'maynila_vice_archipelago_snapshot_v1';

export function WorldStudioDrawer() {
  const studioOpen = useGameStore((s) => s.studioOpen);
  const setStudioOpen = useGameStore((s) => s.setStudioOpen);
  const gameMode = useGameStore((s) => s.gameMode);
  const simPaused = useGameStore((s) => s.simPaused);
  const timeOfDay = useGameStore((s) => s.timeOfDay);
  const weather = useGameStore((s) => s.weather);
  const rainIntensity = useGameStore((s) => s.rainIntensity);
  const wearingSunglasses = useGameStore((s) => s.wearingSunglasses);
  const entities = useGameStore((s) => s.entities);
  const dispatch = useGameStore((s) => s.dispatch);
  const undo = useGameStore((s) => s.undo);
  const getSnapshot = useGameStore((s) => s.getSnapshot);
  const showToast = useGameStore((s) => s.showToast);

  const [tab, setTab] = useState<'world' | 'spawn' | 'io' | 'ai'>('world');
  const [importText, setImportText] = useState('');

  if (!studioOpen) return null;

  const weatherOptions: Array<{ id: WeatherPreset; label: string; icon: typeof Sun }> = [
    { id: 'sunny', label: 'Tropical Sun', icon: Sun },
    { id: 'sunset', label: 'Manila Sunset', icon: Sunset },
    { id: 'monsoon', label: 'Monsoon Storm', icon: CloudRain },
    { id: 'night_neon', label: 'Neon Night', icon: Moon },
  ];

  const vehicleButtons: Array<{ type: VehicleType; label: string; desc: string; color: string }> = [
    { type: 'jeepney', label: 'Ornate Jeepney', desc: 'Chrome nose & livery', color: 'from-rose-500 to-amber-500' },
    { type: 'tricycle', label: 'TODA Tricycle', desc: 'Sidecar city cruiser', color: 'from-sky-500 to-cyan-400' },
    { type: 'sportscar', label: 'Coastal GT', desc: 'High-speed Baywalk drift', color: 'from-fuchsia-500 to-rose-500' },
  ];

  const handleExportDownload = () => {
    if (!getSnapshot) return;
    const json = serializeSnapshot(getSnapshot());
    setImportText(json);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `maynila-world-${Date.now()}.maynila.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported .maynila.json snapshot');
  };

  const handleSaveLocal = () => {
    if (!getSnapshot) return;
    const json = serializeSnapshot(getSnapshot());
    localStorage.setItem(LOCAL_STORAGE_KEY, json);
    showToast('Saved world to browser storage');
  };

  const handleLoadLocal = () => {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) {
      showToast('No local save found yet');
      return;
    }
    try {
      const snap = parseSnapshot(raw);
      dispatch({ type: 'IMPORT_SNAPSHOT', snapshot: snap });
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleImportPaste = () => {
    try {
      const snap = parseSnapshot(importText);
      dispatch({ type: 'IMPORT_SNAPSHOT', snapshot: snap });
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  return (
    <aside className="fixed top-16 right-4 bottom-36 z-30 w-[312px] hud-glass rounded-2xl border border-white/20 flex flex-col overflow-hidden pointer-events-auto shadow-2xl">
      {/* Header */}
      <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
        <div>
          <h2 className="text-xs font-black tracking-[0.18em] text-amber-300 uppercase">
            Live World Studio
          </h2>
          <p className="text-[10px] text-white/55">Edit Maynila in real time • F1 to close</p>
        </div>
        <button
          type="button"
          onClick={() => setStudioOpen(false)}
          className="p-1.5 rounded-lg hover:bg-white/10 text-white/70 hover:text-white cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Mode & Sim Toolbar */}
      <div className="px-3 py-2.5 border-b border-white/10 flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => dispatch({ type: 'SET_GAME_MODE', mode: gameMode === 'play' ? 'studio' : 'play' })}
          className={`flex-1 py-1.5 px-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition border ${
            gameMode === 'studio'
              ? 'bg-sky-500 border-sky-300 text-slate-950'
              : 'bg-white/8 border-white/10 text-white hover:bg-white/15'
          }`}
        >
          <Eye className="w-3.5 h-3.5" />
          {gameMode === 'studio' ? 'Free-Fly' : 'Play Cam'}
        </button>

        <button
          type="button"
          onClick={() => dispatch({ type: 'SET_SIM_PAUSED', paused: !simPaused })}
          className="py-1.5 px-2.5 rounded-lg text-[11px] font-bold bg-white/8 border border-white/10 hover:bg-white/15 flex items-center gap-1 cursor-pointer"
          title="Pause/Resume Simulation"
        >
          {simPaused ? <Play className="w-3.5 h-3.5 text-emerald-300" /> : <Pause className="w-3.5 h-3.5 text-amber-300" />}
        </button>

        <button
          type="button"
          onClick={undo}
          className="py-1.5 px-2.5 rounded-lg text-[11px] font-bold bg-white/8 border border-white/10 hover:bg-white/15 cursor-pointer"
          title="Undo Last Command"
        >
          <Undo2 className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => dispatch({ type: 'RESET_WORLD' })}
          className="py-1.5 px-2.5 rounded-lg text-[11px] font-bold bg-rose-500/20 border border-rose-400/30 hover:bg-rose-500/35 text-rose-200 cursor-pointer"
          title="Reset World"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Tabs */}
      <div className="px-3 pt-2 flex gap-1 border-b border-white/10">
        {([
          ['world', 'Atmosphere'],
          ['spawn', 'Spawn'],
          ['io', 'World I/O'],
          ['ai', 'AI (Ph 7)'],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`flex-1 pb-2 text-[11px] font-bold border-b-2 transition cursor-pointer ${
              tab === id
                ? 'border-amber-400 text-amber-300'
                : 'border-transparent text-white/55 hover:text-white/85'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Scrollable Panel Body */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-4 text-xs">
        {tab === 'world' && (
          <>
            <div className="space-y-2">
              <div className="text-[10px] font-black tracking-widest uppercase text-white/60">
                Weather Presets
              </div>
              <div className="grid grid-cols-2 gap-2">
                {weatherOptions.map((opt) => {
                  const Icon = opt.icon;
                  const active = weather === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => dispatch({ type: 'SET_WEATHER', weather: opt.id })}
                      className={`p-2.5 rounded-xl border text-left flex items-center gap-2 transition cursor-pointer ${
                        active
                          ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                          : 'bg-white/6 border-white/10 text-white/80 hover:bg-white/12'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="font-semibold text-[11px] leading-tight">{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black tracking-widest uppercase text-white/60">
                  Time of Day
                </span>
                <span className="font-mono text-amber-300 font-bold">{timeOfDay.toFixed(1)}h</span>
              </div>
              <input
                type="range"
                min={0}
                max={24}
                step={0.1}
                value={timeOfDay}
                onChange={(e) =>
                  dispatch({ type: 'SET_TIME_OF_DAY', timeOfDay: parseFloat(e.target.value) })
                }
                className="w-full studio-slider"
              />
              <div className="flex justify-between text-[10px] text-white/40">
                <span>00h Midnight</span>
                <span>12h Noon</span>
                <span>17.6h Sunset</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black tracking-widest uppercase text-white/60">
                  Monsoon Rain & Wet Roads
                </span>
                <span className="font-mono text-sky-300 font-bold">
                  {Math.round(rainIntensity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={rainIntensity}
                onChange={(e) =>
                  dispatch({ type: 'SET_RAIN_INTENSITY', rainIntensity: parseFloat(e.target.value) })
                }
                className="w-full studio-slider"
              />
            </div>

            <div className="space-y-2 pt-1">
              <div className="text-[10px] font-black tracking-widest uppercase text-white/60">
                Protagonist Style
              </div>
              <button
                type="button"
                onClick={() => dispatch({ type: 'TOGGLE_SUNGLASSES' })}
                className="w-full px-3 py-2 rounded-lg bg-white/8 hover:bg-white/15 border border-white/10 text-left flex items-center justify-between cursor-pointer"
              >
                <span className="font-semibold text-white/90">Wayfarer Sunglasses (G)</span>
                <span className={`text-[10px] font-black uppercase ${wearingSunglasses ? 'text-amber-300' : 'text-white/45'}`}>
                  {wearingSunglasses ? 'ON' : 'TUCKED'}
                </span>
              </button>
            </div>

            <div className="space-y-2 pt-1">
              <div className="text-[10px] font-black tracking-widest uppercase text-white/60 flex items-center gap-1">
                <MapPin className="w-3 h-3" /> Quick Teleport
              </div>
              <div className="space-y-1.5">
                {TELEPORT_PRESETS.map((tp) => (
                  <button
                    key={tp.id}
                    type="button"
                    onClick={() =>
                      dispatch({
                        type: 'TELEPORT_PLAYER',
                        position: tp.position,
                        yaw: tp.yaw,
                        label: tp.label,
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-white/6 hover:bg-white/14 border border-white/10 text-left flex items-center justify-between cursor-pointer"
                  >
                    <span className="font-semibold text-white/90">{tp.label}</span>
                    <span className="text-[10px] uppercase text-sky-300/80">{tp.district}</span>
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {tab === 'spawn' && (
          <>
            <div className="space-y-2">
              <div className="text-[10px] font-black tracking-widest uppercase text-white/60">
                Spawn Philippine Vehicle
              </div>
              {vehicleButtons.map((vb) => (
                <button
                  key={vb.type}
                  type="button"
                  onClick={() => dispatch({ type: 'SPAWN_VEHICLE', vehicleType: vb.type })}
                  className="w-full p-2.5 rounded-xl bg-white/6 hover:bg-white/14 border border-white/10 flex items-center gap-3 text-left cursor-pointer transition"
                >
                  <div className={`w-9 h-9 rounded-lg bg-gradient-to-br ${vb.color} flex items-center justify-center shrink-0`}>
                    <Car className="w-4.5 h-4.5 text-white" />
                  </div>
                  <div>
                    <div className="font-bold text-white">{vb.label}</div>
                    <div className="text-[10px] text-white/55">{vb.desc}</div>
                  </div>
                </button>
              ))}
            </div>

            <div className="space-y-2 pt-2 border-t border-white/10">
              <div className="flex items-center justify-between text-[10px] font-black tracking-widest uppercase text-white/60">
                <span>Active Vehicles</span>
                <span data-testid="entity-count" className="text-amber-300">{entities.length}</span>
              </div>
              <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                {entities.map((ent) => (
                  <div
                    key={ent.id}
                    className="px-2.5 py-2 rounded-lg bg-white/6 border border-white/10 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[11px] truncate text-white">
                        {ent.label}
                        {ent.isActive && (
                          <span className="ml-1.5 text-[9px] text-emerald-300 uppercase">ACTIVE</span>
                        )}
                      </div>
                      <div className="text-[10px] text-white/45 font-mono">
                        {Math.round(ent.position.x)}, {Math.round(ent.position.z)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => dispatch({ type: 'FOCUS_ENTITY', id: ent.id })}
                        className="p-1 rounded hover:bg-white/15 text-sky-300 cursor-pointer"
                        title="Focus camera"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => dispatch({ type: 'REMOVE_ENTITY', id: ent.id })}
                        className="p-1 rounded hover:bg-rose-500/25 text-rose-300 cursor-pointer"
                        title="Remove"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}

        {tab === 'io' && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleSaveLocal}
                className="py-2 px-3 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/30 text-emerald-200 font-bold text-[11px] cursor-pointer"
              >
                Save Local
              </button>
              <button
                type="button"
                onClick={handleLoadLocal}
                className="py-2 px-3 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/30 text-sky-200 font-bold text-[11px] cursor-pointer"
              >
                Load Local
              </button>
            </div>
            <button
              type="button"
              onClick={handleExportDownload}
              className="w-full py-2 px-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-[11px] flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Export .maynila.json
            </button>
            <div className="space-y-1.5">
              <label className="text-[10px] font-black tracking-widest uppercase text-white/60 block">
                Import Snapshot JSON
              </label>
              <textarea
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                rows={7}
                placeholder='Paste .maynila.json here...'
                className="w-full rounded-lg bg-slate-950/70 border border-white/15 p-2 font-mono text-[10px] text-white/85 focus:outline-none focus:border-amber-400"
              />
              <button
                type="button"
                onClick={handleImportPaste}
                className="w-full py-2 px-3 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" /> Load Pasted JSON
              </button>
            </div>
          </div>
        )}

        {tab === 'ai' && (
          <div className="space-y-3">
            <div className="p-3 rounded-xl bg-gradient-to-br from-fuchsia-500/15 to-sky-500/15 border border-fuchsia-400/30 space-y-1.5">
              <div className="flex items-center gap-1.5 font-black text-fuchsia-200 uppercase text-[11px]">
                <Sparkles className="w-4 h-4" /> Opt-In Gemini 4 AI Studio
              </div>
              <p className="text-[11px] text-white/75 leading-relaxed">
                Phase 1 runs <strong>100% offline</strong> with zero API cost. Phase 7 plugs your optional Gemini API key directly into the Command Bus:
              </p>
            </div>
            {[
              ['Nano Banana 3', 'Generate 2K/4K custom jeepney liveries, street billboards & PBR texture maps'],
              ['Lyria 4 Radio', 'Generate & stem-edit OPM-inspired coastal driving tracks'],
              ['Gemini 4 Live', 'Voice-interactive barangay NPCs & reactive live radio DJ'],
              ['Gemini 4 Neon/Carbon', 'Natural-language World Studio editing ("Turn Baywalk into typhoon neon festival")'],
            ].map(([title, desc]) => (
              <div key={title} className="p-2.5 rounded-xl bg-white/6 border border-white/10">
                <div className="font-bold text-amber-200 text-[11px]">{title}</div>
                <div className="text-[10px] text-white/60 mt-0.5">{desc}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
