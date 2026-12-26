import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Anchor,
  Aperture,
  Camera,
  Car,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CloudRain,
  Download,
  Flag,
  KeyRound,
  Loader2,
  Lock,
  MapPin,
  Moon,
  Palette,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Sunset,
  Trash2,
  Trophy,
  Undo2,
  Upload,
  Wrench,
  X,
  Eye,
} from 'lucide-react';
import { parseSnapshot, serializeSnapshot } from '@/engine/CommandBus';
import {
  AI_DIRECTOR_PRESETS,
  clearGeminiApiKey,
  loadGeminiApiKey,
  runWorldDirector,
  saveGeminiApiKey,
} from '@/engine/WorldDirectorAI';
import {
  FINISH_OPTIONS,
  PAINT_OPTIONS,
  TUNING_UPGRADE_COSTS,
  UNDERGLOW_OPTIONS,
} from '@/gameplay/GarageSystem';
import { importPlayerSave, serializePlayerSave } from '@/gameplay/PlayerSaveSystem';
import { computeMastery } from '@/gameplay/MasterySystem';
import {
  GRAPHICS_PRESETS,
  TELEPORT_PRESETS,
  VEHICLE_LABELS,
  type AntiAliasingMode,
  type GraphicsPreset,
  type GraphicsSettings,
  type RadioStationId,
  type VehicleType,
  type WeatherPreset,
} from '@/engine/types';
import { useGameStore } from '@/state/gameStore';

const LOCAL_STORAGE_KEY = 'maynila_vice_archipelago_snapshot_v1';

const GARAGE_VEHICLE_OPTIONS: Array<{ type: VehicleType; label: string }> = [
  { type: 'sportscar', label: 'Coastal GT' },
  { type: 'jeepney', label: 'Jeepney' },
  { type: 'tricycle', label: 'Tricycle' },
  { type: 'police', label: 'PNP Cruiser' },
];

const TUNING_ROWS: Array<{
  stat: 'engineLevel' | 'gripLevel' | 'boostLevel';
  label: string;
  sublabel: string;
}> = [
  { stat: 'engineLevel', label: 'Engine Power', sublabel: 'Top speed & acceleration' },
  { stat: 'gripLevel', label: 'Grip & Brakes', sublabel: 'Cornering & stopping force' },
  { stat: 'boostLevel', label: 'Drift Boost', sublabel: 'Slide exit surge & combo pace' },
];

const PRESET_OPTIONS: Array<{ id: GraphicsPreset; label: string; spec: string }> = [
  { id: 'low', label: 'Low', spec: '1024px • 1-CSM' },
  { id: 'medium', label: 'Medium', spec: '2048px • 2-CSM' },
  { id: 'high', label: 'High', spec: '2048px • 3-CSM' },
  { id: 'ultra', label: 'Ultra-Max', spec: '4096px • TRAA' },
];

const WEATHER_OPTIONS: Array<{ id: WeatherPreset; label: string; icon: typeof Sun }> = [
  { id: 'sunny', label: 'Tropical Sun', icon: Sun },
  { id: 'sunset', label: 'Manila Sunset', icon: Sunset },
  { id: 'monsoon', label: 'Monsoon Storm', icon: CloudRain },
  { id: 'night_neon', label: 'Neon Night', icon: Moon },
];

const VEHICLE_BUTTONS: Array<{ type: VehicleType; label: string; desc: string; color: string }> = [
  { type: 'jeepney', label: 'Ornate Jeepney', desc: 'Chrome nose & livery', color: 'from-rose-500 to-amber-500' },
  { type: 'tricycle', label: 'TODA Tricycle', desc: 'Sidecar city cruiser', color: 'from-sky-500 to-cyan-400' },
  { type: 'sportscar', label: 'Coastal GT', desc: 'High-speed Baywalk drift', color: 'from-fuchsia-500 to-rose-500' },
  { type: 'police', label: 'PNP Patrol Cruiser', desc: 'Bullbar & flashing LED bar', color: 'from-blue-600 to-red-500' },
];

function getTuningUpgradeCost(level: 1 | 2 | 3): number | null {
  if (level === 1) return TUNING_UPGRADE_COSTS[2];
  if (level === 2) return TUNING_UPGRADE_COSTS[3];
  return null;
}

function formatLapTime(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec)) return '—';
  const clamped = Math.max(0, sec);
  const mins = Math.floor(clamped / 60);
  const secs = Math.floor(clamped % 60);
  const tenths = Math.floor((clamped % 1) * 10);
  if (mins > 0) {
    return `${mins}:${secs.toString().padStart(2, '0')}.${tenths}`;
  }
  return `${secs}.${tenths}s`;
}

function ToggleRow({
  label,
  sublabel,
  checked,
  onToggle,
  testId,
}: {
  label: string;
  sublabel?: string;
  checked: boolean;
  onToggle: () => void;
  testId?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      data-testid={testId}
      onClick={onToggle}
      className="w-full px-2.5 py-2 rounded-lg bg-white/6 hover:bg-white/12 border border-white/10 text-left flex items-center justify-between gap-2 cursor-pointer transition"
    >
      <div className="min-w-0">
        <div className="font-semibold text-[11px] text-white/90 leading-tight">{label}</div>
        {sublabel && <div className="text-[9px] text-white/45 leading-tight mt-0.5">{sublabel}</div>}
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <span
          className={`text-[9px] font-black uppercase tracking-wider ${
            checked ? 'text-amber-300' : 'text-white/40'
          }`}
        >
          {checked ? 'ON' : 'OFF'}
        </span>
        <span
          className={`w-7 h-4 rounded-full p-0.5 transition flex items-center ${
            checked ? 'bg-amber-400/90 justify-end' : 'bg-white/15 justify-start'
          }`}
        >
          <span
            className={`w-3 h-3 rounded-full shadow transition ${
              checked ? 'bg-slate-950' : 'bg-white/70'
            }`}
          />
        </span>
      </div>
    </button>
  );
}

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
  const fps = useGameStore((s) => s.fps);
  const rendererBackend = useGameStore((s) => s.rendererBackend);
  const graphics = useGameStore((s) => s.graphics);
  const wanted = useGameStore((s) => s.wanted);
  const propsBroken = useGameStore((s) => s.propsBroken);
  const vehicleIntegrity = useGameStore((s) => s.vehicleIntegrity);
  const repairCostPhp = useGameStore((s) => s.repairCostPhp);
  const mission = useGameStore((s) => s.mission);
  const missionSummaries = useGameStore((s) => s.missionSummaries);
  const race = useGameStore((s) => s.race);
  const raceSummaries = useGameStore((s) => s.raceSummaries);
  const achievements = useGameStore((s) => s.achievements);
  const collectibles = useGameStore((s) => s.collectibles);
  const collectibleList = useGameStore((s) => s.collectibleList);
  const speedTraps = useGameStore((s) => s.speedTraps);
  const speedTrapList = useGameStore((s) => s.speedTrapList);
  const progress = useGameStore((s) => s.progress);
  const radio = useGameStore((s) => s.radio);
  const activeVehicleType = useGameStore((s) => s.activeVehicleType);
  const garage = useGameStore((s) => s.garage);
  const stuntStats = useGameStore((s) => s.stuntStats);
  const dispatch = useGameStore((s) => s.dispatch);
  const undo = useGameStore((s) => s.undo);
  const getSnapshot = useGameStore((s) => s.getSnapshot);
  const showToast = useGameStore((s) => s.showToast);

  const [tab, setTab] = useState<'world' | 'graphics' | 'garage' | 'spawn' | 'missions' | 'io' | 'ai'>('world');
  const [missionsSubtab, setMissionsSubtab] = useState<'missions' | 'races' | 'trophies'>('missions');
  const [relicsExpanded, setRelicsExpanded] = useState(false);
  const [speedTrapsExpanded, setSpeedTrapsExpanded] = useState(false);
  const [saveStatus, setSaveStatus] = useState<{
    tone: 'ok' | 'err';
    text: string;
    needsReload?: boolean;
  } | null>(null);
  const saveFileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedGarageVehicle, setSelectedGarageVehicle] = useState<VehicleType>(
    activeVehicleType ?? 'sportscar',
  );
  const [importText, setImportText] = useState('');
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiRunning, setAiRunning] = useState(false);
  const [aiLog, setAiLog] = useState<
    Array<{
      id: number;
      prompt: string;
      source: 'local' | 'gemini';
      explanation: string;
      commandCount: number;
    }>
  >([]);
  const [byokOpen, setByokOpen] = useState(false);
  const [geminiKey, setGeminiKey] = useState(() => loadGeminiApiKey());
  const [savedKeyPresent, setSavedKeyPresent] = useState(() => loadGeminiApiKey().trim().length > 0);
  const aiLogSeqRef = useRef(0);

  useEffect(() => {
    if (tab === 'garage' && activeVehicleType) {
      setSelectedGarageVehicle(activeVehicleType);
    }
  }, [tab, activeVehicleType]);

  const garageEntry = useMemo(
    () => garage.byType[selectedGarageVehicle],
    [garage.byType, selectedGarageVehicle],
  );

  const selectedPaintLabel = useMemo(
    () => PAINT_OPTIONS.find((p) => p.id === garageEntry.look.paintId)?.label ?? 'Stock',
    [garageEntry.look.paintId],
  );

  const isCustomModified = useMemo(() => {
    const basePreset = GRAPHICS_PRESETS[graphics.preset];
    return (Object.keys(basePreset) as Array<keyof GraphicsSettings>).some(
      (k) => graphics[k] !== basePreset[k],
    );
  }, [graphics]);

  const mastery = useMemo(
    () =>
      computeMastery({
        missionsCompleted: progress.completedMissionIds.length,
        missionsTotal: missionSummaries.length || 6,
        raceCircuitsWon: raceSummaries.filter((r) => r.wins > 0).length,
        raceCircuitsTotal: raceSummaries.length || 3,
        trophiesUnlocked: achievements.filter((a) => a.unlocked).length,
        trophiesTotal: achievements.length || 12,
        relicsCollected: collectibles.collected,
        relicsTotal: collectibles.total,
        speedTrapStars: speedTraps.earnedStars,
        speedTrapStarsTotal: speedTraps.totalStars,
      }),
    [
      progress.completedMissionIds.length,
      missionSummaries.length,
      raceSummaries,
      achievements,
      collectibles.collected,
      collectibles.total,
      speedTraps.earnedStars,
      speedTraps.totalStars,
    ],
  );

  if (!studioOpen) return null;

  const updateGraphics = (partial: Partial<GraphicsSettings>) => {
    dispatch({ type: 'SET_GRAPHICS_SETTINGS', settings: partial });
  };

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

  const handleExportPlayerSave = () => {
    try {
      const json = serializePlayerSave();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `maynila-progress-${Date.now()}.maynila-save.json`;
      a.click();
      URL.revokeObjectURL(url);
      setSaveStatus({
        tone: 'ok',
        text: 'Exported .maynila-save.json player save.',
      });
      showToast('Exported player progress save');
    } catch (err) {
      const msg = (err as Error).message || 'Could not export player save.';
      setSaveStatus({ tone: 'err', text: msg });
      showToast(msg);
    }
  };

  const handleImportPlayerSaveFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const raw = await file.text();
      const result = importPlayerSave(raw);
      if (!result.ok) {
        const msg = result.error ?? 'Invalid save file.';
        setSaveStatus({ tone: 'err', text: msg });
        showToast(msg);
        return;
      }
      const count = result.restoredKeys.length;
      const skipped = result.skippedKeys.length;
      setSaveStatus({
        tone: 'ok',
        text: `Restored ${count} ${count === 1 ? 'key' : 'keys'}${skipped > 0 ? ` (${skipped} skipped)` : ''}. Reload to apply.`,
        needsReload: true,
      });
      showToast('Save imported — reload to apply');
    } catch (err) {
      const msg = (err as Error).message || 'Failed to read save file.';
      setSaveStatus({ tone: 'err', text: msg });
      showToast(msg);
    }
  };

  const executeDirective = async (rawPrompt: string) => {
    const trimmed = rawPrompt.trim();
    if (!trimmed || aiRunning) return;
    setAiRunning(true);
    try {
      const storedKey = loadGeminiApiKey();
      const res = await runWorldDirector(trimmed, storedKey || undefined);
      for (const cmd of res.commands) {
        dispatch(cmd);
      }
      aiLogSeqRef.current += 1;
      setAiLog((prev) =>
        [
          {
            id: aiLogSeqRef.current,
            prompt: trimmed,
            source: res.source,
            explanation: res.explanation,
            commandCount: res.commands.length,
          },
          ...prev,
        ].slice(0, 6),
      );
      if (res.commands.length === 0) {
        showToast(res.explanation);
      }
    } catch (err) {
      showToast((err as Error).message || 'AI directive failed');
    } finally {
      setAiRunning(false);
    }
  };

  const handleSaveGeminiKey = () => {
    const trimmed = geminiKey.trim();
    if (!trimmed) {
      clearGeminiApiKey();
      setSavedKeyPresent(false);
      showToast('Cleared Gemini API key');
      return;
    }
    saveGeminiApiKey(trimmed);
    setGeminiKey(trimmed);
    setSavedKeyPresent(true);
    showToast('Saved Gemini API key locally');
  };

  const handleClearGeminiKey = () => {
    clearGeminiApiKey();
    setGeminiKey('');
    setSavedKeyPresent(false);
    showToast('Cleared Gemini API key');
  };

  return (
    <aside
      style={{ colorScheme: 'dark' }}
      className="fixed top-16 right-4 bottom-44 z-30 w-[312px] hud-glass rounded-2xl border border-white/20 flex flex-col overflow-hidden pointer-events-auto shadow-2xl"
    >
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
          aria-label="Close Live World Studio"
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
          aria-label={gameMode === 'studio' ? 'Switch to Play Camera' : 'Switch to Studio Free-Fly Camera'}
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
          aria-label={simPaused ? 'Resume simulation' : 'Pause simulation'}
        >
          {simPaused ? <Play className="w-3.5 h-3.5 text-emerald-300" /> : <Pause className="w-3.5 h-3.5 text-amber-300" />}
        </button>

        <button
          type="button"
          onClick={undo}
          className="py-1.5 px-2.5 rounded-lg text-[11px] font-bold bg-white/8 border border-white/10 hover:bg-white/15 cursor-pointer"
          title="Undo Last Command"
          aria-label="Undo last command"
        >
          <Undo2 className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => dispatch({ type: 'RESET_WORLD' })}
          className="py-1.5 px-2.5 rounded-lg text-[11px] font-bold bg-rose-500/20 border border-rose-400/30 hover:bg-rose-500/35 text-rose-200 cursor-pointer"
          title="Reset World"
          aria-label="Reset world"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Tabs */}
      <div className="px-2 pt-2 flex gap-0.5 border-b border-white/10 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {([
          ['world', 'Atmos'],
          ['graphics', 'Graphics'],
          ['garage', 'Garage'],
          ['spawn', 'Spawn'],
          ['missions', 'Missions'],
          ['io', 'I/O'],
          ['ai', 'AI'],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            data-testid={`studio-tab-${id}`}
            onClick={() => setTab(id)}
            className={`shrink-0 flex-1 pb-2 px-1.5 text-[10px] font-bold whitespace-nowrap border-b-2 cursor-pointer transition ${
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
      <div className="flex-1 overflow-y-auto p-3.5 space-y-4 text-xs [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-white/20 hover:[&::-webkit-scrollbar-thumb]:bg-amber-400/50">
        {tab === 'world' && (
          <>
            <div className="space-y-2">
              <div className="text-[10px] font-black tracking-widest uppercase text-white/60">
                Weather Presets
              </div>
              <div className="grid grid-cols-2 gap-2">
                {WEATHER_OPTIONS.map((opt) => {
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
              <div className="flex items-center justify-between text-[10px] font-black tracking-widest uppercase text-white/60">
                <span>Pursuit Sandbox</span>
                <span className="text-amber-300 font-mono">
                  {wanted.stars}★ • {propsBroken} props
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {([
                  [0, '0★'],
                  [1, '1★'],
                  [3, '3★'],
                  [5, '5★'],
                ] as const).map(([stars, label]) => (
                  <button
                    key={stars}
                    type="button"
                    data-testid={`wanted-btn-${stars}`}
                    onClick={() => dispatch({ type: 'SET_WANTED_LEVEL', stars })}
                    className={`py-1.5 rounded-lg text-[10px] font-black border cursor-pointer transition ${
                      wanted.stars === stars
                        ? 'bg-rose-500/30 border-rose-400 text-rose-200'
                        : 'bg-white/6 border-white/10 text-white/80 hover:bg-white/14'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                data-testid="reset-props-btn"
                onClick={() => dispatch({ type: 'RESET_PROPS' })}
                className="w-full py-1.5 rounded-lg bg-white/6 hover:bg-white/14 border border-white/10 text-[10px] font-bold text-sky-200 cursor-pointer"
              >
                Reset Street Props
              </button>
              <button
                type="button"
                data-testid="studio-fireworks-btn"
                onClick={() => dispatch({ type: 'LAUNCH_FIREWORKS' })}
                className="w-full py-1.5 px-3 rounded-lg bg-gradient-to-r from-amber-500/25 via-rose-500/25 to-teal-500/25 hover:from-amber-500/40 hover:via-rose-500/40 hover:to-teal-500/40 border border-amber-400/45 text-[10px] font-black text-amber-200 flex items-center justify-center gap-1.5 cursor-pointer transition"
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                Launch Pier Fireworks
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

        {tab === 'graphics' && (
          <>
            {/* Live FPS + Renderer Backend Pill */}
            <div className="px-3 py-2 rounded-xl bg-slate-950/60 border border-white/12 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    rendererBackend === 'webgpu'
                      ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.85)]'
                      : 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.85)]'
                  }`}
                />
                <span
                  data-testid="graphics-backend"
                  className="text-[10px] font-black tracking-[0.14em] uppercase text-white/90"
                >
                  {rendererBackend.toUpperCase()}
                </span>
                <span className="text-[10px] text-white/40">•</span>
                <span className="text-[10px] font-bold text-amber-300/90 uppercase truncate">
                  {graphics.preset === 'ultra' ? 'Ultra-Max' : graphics.preset}
                  {isCustomModified ? '*' : ''}
                </span>
              </div>
              <span
                data-testid="graphics-fps"
                className={`font-mono text-[11px] font-black shrink-0 ${
                  fps >= 50 ? 'text-emerald-300' : fps >= 30 ? 'text-amber-300' : 'text-rose-300'
                }`}
              >
                {Math.round(fps)} FPS
              </span>
            </div>

            {/* 1-Click Quality Presets */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black tracking-widest uppercase text-white/60 flex items-center gap-1">
                  <SlidersHorizontal className="w-3 h-3" /> Quality Presets
                </span>
                {isCustomModified && (
                  <span className="text-[9px] font-bold uppercase tracking-wider text-sky-300">
                    Custom
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {PRESET_OPTIONS.map((opt) => {
                  const active = graphics.preset === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`preset-${opt.id}`}
                      onClick={() => dispatch({ type: 'SET_GRAPHICS_PRESET', preset: opt.id })}
                      className={`px-2.5 py-2 rounded-xl border text-left transition cursor-pointer ${
                        active
                          ? 'bg-amber-500/25 border-amber-400 text-amber-200 shadow-[0_0_12px_rgba(251,191,36,0.18)]'
                          : 'bg-white/6 border-white/10 text-white/80 hover:bg-white/12'
                      }`}
                    >
                      <div className="font-black text-[11px] leading-tight">{opt.label}</div>
                      <div
                        className={`text-[9px] mt-0.5 leading-tight ${
                          active ? 'text-amber-200/80' : 'text-white/45'
                        }`}
                      >
                        {opt.spec}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Shadows & Lighting */}
            <div className="space-y-2.5 pt-2 border-t border-white/10">
              <div className="text-[10px] font-black tracking-widest uppercase text-white/60">
                Shadows &amp; Lighting
              </div>

              {/* Shadow Map Resolution */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="font-semibold text-white/75">Shadow Map Resolution</span>
                  <span className="font-mono text-amber-300 font-bold">
                    {graphics.shadowResolution}px
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {([1024, 2048, 4096] as const).map((res) => (
                    <button
                      key={res}
                      type="button"
                      data-testid={`shadow-res-${res}`}
                      onClick={() => updateGraphics({ shadowResolution: res })}
                      className={`py-1.5 rounded-lg text-[10px] font-bold border transition cursor-pointer ${
                        graphics.shadowResolution === res
                          ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                          : 'bg-white/6 border-white/10 text-white/70 hover:bg-white/12'
                      }`}
                    >
                      {res}
                    </button>
                  ))}
                </div>
              </div>

              {/* CSM Cascades */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="font-semibold text-white/75">CSM Cascades</span>
                  <span className="font-mono text-amber-300 font-bold">
                    {graphics.shadowCascades}×
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {([1, 2, 3] as const).map((count) => (
                    <button
                      key={count}
                      type="button"
                      data-testid={`shadow-cascades-${count}`}
                      onClick={() => updateGraphics({ shadowCascades: count })}
                      className={`py-1.5 rounded-lg text-[10px] font-bold border transition cursor-pointer ${
                        graphics.shadowCascades === count
                          ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                          : 'bg-white/6 border-white/10 text-white/70 hover:bg-white/12'
                      }`}
                    >
                      {count} {count === 1 ? 'Split' : 'Splits'}
                    </button>
                  ))}
                </div>
              </div>

              {/* Shadow Distance */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="font-semibold text-white/75">Shadow Distance</span>
                  <span className="font-mono text-amber-300 font-bold">
                    {Math.round(graphics.shadowDistance)}m
                  </span>
                </div>
                <input
                  type="range"
                  min={80}
                  max={350}
                  step={10}
                  value={graphics.shadowDistance}
                  onChange={(e) =>
                    updateGraphics({ shadowDistance: parseFloat(e.target.value) })
                  }
                  className="w-full studio-slider"
                />
              </div>

              {/* Headlight Shadows */}
              <ToggleRow
                label="Headlight Shadows"
                sublabel="Active player beam casts real shadows"
                checked={graphics.headlightShadows}
                onToggle={() => updateGraphics({ headlightShadows: !graphics.headlightShadows })}
                testId="toggle-headlight-shadows"
              />

              {/* Streetlamp Light Pool */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="font-semibold text-white/75">Streetlamp Light Pool</span>
                  <span className="font-mono text-amber-300 font-bold">
                    {graphics.streetLightPoolSize} lamps
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={6}
                  step={1}
                  value={graphics.streetLightPoolSize}
                  onChange={(e) =>
                    updateGraphics({ streetLightPoolSize: parseInt(e.target.value, 10) })
                  }
                  className="w-full studio-slider"
                />
              </div>

              {/* Contact AO Decals */}
              <ToggleRow
                label="Contact AO Decals"
                sublabel="Ground-hugging vehicle & foot AO"
                checked={graphics.contactShadows}
                onToggle={() => updateGraphics({ contactShadows: !graphics.contactShadows })}
                testId="toggle-contact-shadows"
              />
            </div>

            {/* Post-FX & Atmosphere */}
            <div className="space-y-2.5 pt-2 border-t border-white/10">
              <div className="text-[10px] font-black tracking-widest uppercase text-white/60">
                Post-FX &amp; Atmosphere
              </div>

              {/* Anti-Aliasing */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="font-semibold text-white/75">Anti-Aliasing</span>
                  <span className="font-mono text-sky-300 font-bold uppercase">
                    {graphics.antiAliasing}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {([
                    ['traa', 'TRAA'],
                    ['fxaa', 'FXAA'],
                    ['off', 'Off'],
                  ] as Array<[AntiAliasingMode, string]>).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      data-testid={`aa-${mode}`}
                      onClick={() => updateGraphics({ antiAliasing: mode })}
                      className={`py-1.5 rounded-lg text-[10px] font-bold border transition cursor-pointer ${
                        graphics.antiAliasing === mode
                          ? 'bg-sky-500/25 border-sky-400 text-sky-200'
                          : 'bg-white/6 border-white/10 text-white/70 hover:bg-white/12'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Live SSR */}
              <ToggleRow
                label="Live SSR"
                sublabel="Screen-space wet road reflections"
                checked={graphics.ssrEnabled}
                onToggle={() => updateGraphics({ ssrEnabled: !graphics.ssrEnabled })}
                testId="toggle-ssr"
              />

              {/* GTAO */}
              <ToggleRow
                label="GTAO"
                sublabel="Ground-truth ambient occlusion"
                checked={graphics.gtaoEnabled}
                onToggle={() => updateGraphics({ gtaoEnabled: !graphics.gtaoEnabled })}
                testId="toggle-gtao"
              />

              {/* HDR Bloom */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="font-semibold text-white/75">HDR Bloom</span>
                  <span className="font-mono text-amber-300 font-bold">
                    {graphics.bloomStrength.toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1.2}
                  step={0.02}
                  value={graphics.bloomStrength}
                  onChange={(e) =>
                    updateGraphics({ bloomStrength: parseFloat(e.target.value) })
                  }
                  className="w-full studio-slider"
                />
              </div>

              {/* Speed Motion Blur */}
              <ToggleRow
                label="Speed Motion Blur"
                sublabel="Subtle peripheral streak above 60 km/h"
                checked={graphics.motionBlurEnabled}
                onToggle={() =>
                  updateGraphics({ motionBlurEnabled: !graphics.motionBlurEnabled })
                }
                testId="toggle-motion-blur"
              />

              {/* Depth of Field + Focus Distance */}
              <div className="space-y-2">
                <ToggleRow
                  label="Depth of Field"
                  sublabel="Cinematic camera bokeh (off while driving)"
                  checked={graphics.dofEnabled}
                  onToggle={() => updateGraphics({ dofEnabled: !graphics.dofEnabled })}
                  testId="toggle-dof"
                />
                <div
                  className={`px-2.5 py-2 rounded-lg bg-slate-950/45 border border-white/8 space-y-1 transition ${
                    graphics.dofEnabled ? 'opacity-100' : 'opacity-45'
                  }`}
                >
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="font-semibold text-white/75">Focus Distance</span>
                    <span className="font-mono text-sky-300 font-bold">
                      {Math.round(graphics.dofFocusDistance)}m
                    </span>
                  </div>
                  <input
                    type="range"
                    min={3}
                    max={120}
                    step={1}
                    disabled={!graphics.dofEnabled}
                    data-testid="slider-dof-focus"
                    value={graphics.dofFocusDistance}
                    onChange={(e) =>
                      updateGraphics({ dofFocusDistance: parseFloat(e.target.value) })
                    }
                    className="w-full studio-slider disabled:cursor-not-allowed"
                  />
                </div>
              </div>

              {/* Sunset Lens Flare */}
              <ToggleRow
                label="Sunset Lens Flare"
                sublabel="Golden Manila Bay optical streak"
                checked={graphics.lensFlareEnabled}
                onToggle={() =>
                  updateGraphics({ lensFlareEnabled: !graphics.lensFlareEnabled })
                }
                testId="toggle-lens-flare"
              />

              {/* Cloud Shadows */}
              <ToggleRow
                label="Cloud Shadows"
                sublabel="Drifting 3D sunlit cloud dapples"
                checked={graphics.cloudShadowsEnabled}
                onToggle={() =>
                  updateGraphics({ cloudShadowsEnabled: !graphics.cloudShadowsEnabled })
                }
                testId="toggle-cloud-shadows"
              />

              {/* Monsoon Tire Spray */}
              <ToggleRow
                label="Monsoon Tire Spray"
                sublabel="Wet rear-tire mist & exhaust vapor"
                checked={graphics.tireSprayEnabled}
                onToggle={() =>
                  updateGraphics({ tireSprayEnabled: !graphics.tireSprayEnabled })
                }
                testId="toggle-tire-spray"
              />

              {/* Render Scale */}
              <div className="space-y-1 pt-0.5">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="font-semibold text-white/75">Render Scale</span>
                  <span className="font-mono text-sky-300 font-bold">
                    {graphics.renderScale.toFixed(2)}×
                  </span>
                </div>
                <input
                  type="range"
                  min={0.75}
                  max={2.0}
                  step={0.05}
                  value={graphics.renderScale}
                  onChange={(e) =>
                    updateGraphics({ renderScale: parseFloat(e.target.value) })
                  }
                  className="w-full studio-slider"
                />
                <div className="flex justify-between text-[9px] text-white/40">
                  <span>0.75× Perf</span>
                  <span>1.0× Native</span>
                  <span>2.0× Super</span>
                </div>
              </div>
            </div>
          </>
        )}

        {tab === 'garage' && (
          <div className="space-y-3.5">
            {/* Active Cash & Vehicle Selector */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[10px] font-black tracking-widest uppercase text-white/60">
                <span className="flex items-center gap-1">
                  <Palette className="w-3 h-3 text-amber-300" /> Baywalk Garage
                </span>
                <span className="font-mono text-emerald-300 tabular-nums">
                  ₱{progress.cashPhp.toLocaleString()}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {GARAGE_VEHICLE_OPTIONS.map((opt) => {
                  const selected = selectedGarageVehicle === opt.type;
                  const isSeated = activeVehicleType === opt.type;
                  return (
                    <button
                      key={opt.type}
                      type="button"
                      data-testid={`garage-vehicle-${opt.type}`}
                      onClick={() => setSelectedGarageVehicle(opt.type)}
                      className={`px-2.5 py-1.5 rounded-xl border text-left flex items-center justify-between gap-1 cursor-pointer transition ${
                        selected
                          ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                          : 'bg-white/6 border-white/10 text-white/80 hover:bg-white/12'
                      }`}
                    >
                      <span className="font-bold text-[10px] truncate">{opt.label}</span>
                      {isSeated && (
                        <span className="text-[8px] font-black uppercase px-1 py-0.5 rounded bg-emerald-500/25 text-emerald-300 shrink-0">
                          In
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Paint Color Swatches */}
            <div className="space-y-2 pt-2 border-t border-white/10">
              <div className="flex items-center justify-between text-[10px] font-black tracking-widest uppercase text-white/60">
                <span>Paint Color</span>
                <span className="text-amber-300 font-semibold normal-case">
                  {selectedPaintLabel}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {PAINT_OPTIONS.map((paint) => {
                  const active = garageEntry.look.paintId === paint.id;
                  const swatchBg =
                    paint.hex ?? 'linear-gradient(135deg, #cbd5e1 0%, #64748b 100%)';
                  return (
                    <button
                      key={paint.id}
                      type="button"
                      data-testid={`garage-paint-${paint.id}`}
                      onClick={() =>
                        dispatch({
                          type: 'SET_VEHICLE_PAINT',
                          vehicleType: selectedGarageVehicle,
                          paintId: paint.id,
                        })
                      }
                      className={`p-1.5 rounded-xl border flex flex-col items-center gap-1 cursor-pointer transition min-w-0 ${
                        active
                          ? 'bg-amber-500/20 border-amber-400 ring-1 ring-amber-300/70'
                          : 'bg-white/6 border-white/10 hover:bg-white/12'
                      }`}
                    >
                      <span
                        className={`w-6 h-6 rounded-full border shadow-inner shrink-0 ${
                          active ? 'border-white ring-2 ring-amber-300/80' : 'border-white/25'
                        }`}
                        style={{ background: swatchBg }}
                      />
                      <span className="text-[9px] font-bold text-white/90 leading-none truncate w-full text-center">
                        {paint.label}
                      </span>
                      <span className="text-[8px] font-mono font-bold text-emerald-300 leading-none">
                        {paint.costPhp === 0 ? 'FREE' : `₱${paint.costPhp.toLocaleString()}`}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Finish Style */}
            <div className="space-y-1.5 pt-2 border-t border-white/10">
              <div className="text-[10px] font-black tracking-widest uppercase text-white/60">
                Finish Style
              </div>
              <div className="grid grid-cols-3 gap-1">
                {FINISH_OPTIONS.map((fin) => {
                  const active = garageEntry.look.finish === fin.id;
                  return (
                    <button
                      key={fin.id}
                      type="button"
                      data-testid={`garage-finish-${fin.id}`}
                      title={fin.costPhp === 0 ? `${fin.label} (Free)` : `${fin.label} (₱${fin.costPhp.toLocaleString()})`}
                      onClick={() =>
                        dispatch({
                          type: 'SET_VEHICLE_FINISH',
                          vehicleType: selectedGarageVehicle,
                          finish: fin.id,
                        })
                      }
                      className={`py-1.5 rounded-lg border flex flex-col items-center gap-0.5 cursor-pointer transition ${
                        active
                          ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                          : 'bg-white/6 border-white/10 text-white/75 hover:bg-white/12'
                      }`}
                    >
                      <span className="text-[10px] font-bold leading-none">{fin.label}</span>
                      <span className="text-[8px] font-mono text-emerald-300/90 leading-none">
                        {fin.costPhp === 0 ? 'FREE' : `₱${fin.costPhp.toLocaleString()}`}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Neon Underglow */}
            <div className="space-y-1.5 pt-2 border-t border-white/10">
              <div className="text-[10px] font-black tracking-widest uppercase text-white/60">
                Neon Underglow
              </div>
              <div className="grid grid-cols-5 gap-1">
                {UNDERGLOW_OPTIONS.map((glow) => {
                  const active = garageEntry.look.underglow === glow.id;
                  return (
                    <button
                      key={glow.id}
                      type="button"
                      data-testid={`garage-underglow-${glow.id}`}
                      title={glow.costPhp === 0 ? `${glow.label}` : `${glow.label} (₱${glow.costPhp.toLocaleString()})`}
                      onClick={() =>
                        dispatch({
                          type: 'SET_VEHICLE_UNDERGLOW',
                          vehicleType: selectedGarageVehicle,
                          underglow: glow.id,
                        })
                      }
                      className={`py-1.5 px-1 rounded-lg border flex flex-col items-center gap-1 text-[9px] font-bold cursor-pointer transition ${
                        active
                          ? 'bg-sky-500/25 border-sky-400 text-white'
                          : 'bg-white/6 border-white/10 text-white/70 hover:bg-white/12'
                      }`}
                    >
                      <span
                        className={`w-2.5 h-2.5 rounded-full ${
                          glow.hex ? '' : 'bg-white/20 border border-white/30'
                        }`}
                        style={
                          glow.hex
                            ? {
                                backgroundColor: glow.hex,
                                boxShadow: active ? `0 0 8px ${glow.hex}` : 'none',
                              }
                            : undefined
                        }
                      />
                      <span className="leading-none">{glow.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Performance Tuning */}
            <div className="space-y-2 pt-2 border-t border-white/10">
              <div className="text-[10px] font-black tracking-widest uppercase text-white/60">
                Performance Tuning
              </div>
              <div className="space-y-1.5">
                {TUNING_ROWS.map((row) => {
                  const level = garageEntry.tuning[row.stat];
                  const cost = getTuningUpgradeCost(level);
                  const isMax = cost === null;
                  return (
                    <div
                      key={row.stat}
                      className="p-2 rounded-xl bg-white/6 border border-white/10 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[11px] font-bold text-white/95 leading-tight">
                            {row.label}
                          </div>
                          <div className="text-[9px] text-white/45 leading-tight">
                            {row.sublabel}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={isMax}
                          data-testid={`garage-upgrade-${row.stat}`}
                          onClick={() =>
                            dispatch({
                              type: 'UPGRADE_VEHICLE_TUNING',
                              vehicleType: selectedGarageVehicle,
                              stat: row.stat,
                            })
                          }
                          className={`px-2 py-1 rounded-lg text-[9px] font-black uppercase tracking-wider border shrink-0 transition ${
                            isMax
                              ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300 cursor-default'
                              : 'bg-amber-500/25 hover:bg-amber-500/40 border-amber-400/60 text-amber-200 cursor-pointer'
                          }`}
                        >
                          {isMax ? 'MAX' : `Upgrade ₱${cost.toLocaleString()}`}
                        </button>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <div className="flex-1 grid grid-cols-3 gap-1">
                          {([1, 2, 3] as const).map((pip) => (
                            <span
                              key={pip}
                              className={`h-1.5 rounded-full transition ${
                                pip <= level
                                  ? 'bg-gradient-to-r from-amber-400 to-emerald-400'
                                  : 'bg-white/15'
                              }`}
                            />
                          ))}
                        </div>
                        <span className="font-mono text-[9px] font-bold text-amber-300 tabular-nums shrink-0">
                          Lv {level}/3
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Stunt Record Mini-Card */}
            <div className="p-2.5 rounded-xl bg-slate-950/55 border border-white/12 space-y-2">
              <div className="text-[10px] font-black tracking-widest uppercase text-amber-300 flex items-center gap-1">
                <Trophy className="w-3 h-3" /> Stunt Records
              </div>
              <div className="grid grid-cols-3 gap-1.5 text-center">
                <div className="rounded-lg bg-white/6 py-1.5 px-1 border border-white/8">
                  <div className="text-[11px] font-black text-amber-200 tabular-nums">
                    {Math.round(stuntStats.bestComboScore).toLocaleString()}
                  </div>
                  <div className="text-[8px] text-white/45 uppercase">Best Combo</div>
                </div>
                <div className="rounded-lg bg-white/6 py-1.5 px-1 border border-white/8">
                  <div className="text-[11px] font-black text-sky-300 tabular-nums">
                    {stuntStats.bestAirTimeSec.toFixed(1)}s
                  </div>
                  <div className="text-[8px] text-white/45 uppercase">Best Air</div>
                </div>
                <div className="rounded-lg bg-white/6 py-1.5 px-1 border border-white/8">
                  <div className="text-[11px] font-black text-emerald-300 tabular-nums">
                    {stuntStats.buoysCleared}
                  </div>
                  <div className="text-[8px] text-white/45 uppercase">Buoys</div>
                </div>
              </div>
            </div>

            {/* Reset to Stock */}
            <button
              type="button"
              data-testid="garage-reset-btn"
              onClick={() =>
                dispatch({
                  type: 'RESET_VEHICLE_CUSTOM',
                  vehicleType: selectedGarageVehicle,
                })
              }
              className="w-full py-2 px-3 rounded-xl bg-rose-500/18 hover:bg-rose-500/30 border border-rose-400/35 text-rose-200 font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer transition"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset to Stock
            </button>
          </div>
        )}

        {tab === 'spawn' && (
          <>
            <div className="space-y-2">
              <div className="text-[10px] font-black tracking-widest uppercase text-white/60">
                Spawn Philippine Vehicle
              </div>
              {VEHICLE_BUTTONS.map((vb) => (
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
              <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-white/20 hover:[&::-webkit-scrollbar-thumb]:bg-amber-400/50">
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

            <div className="space-y-2 pt-2 border-t border-white/10">
              <div className="text-[10px] font-black tracking-widest uppercase text-white/60">
                Repair &amp; Marine
              </div>
              <button
                type="button"
                data-testid="studio-repair-btn"
                onClick={() => dispatch({ type: 'REPAIR_VEHICLE' })}
                className="w-full px-3 py-2 rounded-xl bg-emerald-500/18 hover:bg-emerald-500/30 border border-emerald-400/40 text-left flex items-center justify-between gap-2 cursor-pointer transition"
              >
                <span className="flex items-center gap-2 font-bold text-[11px] text-emerald-200">
                  <Wrench className="w-3.5 h-3.5 shrink-0" />
                  Repair Active Vehicle
                </span>
                <span className="font-mono text-[10px] font-bold text-emerald-300 tabular-nums shrink-0">
                  {Math.round(vehicleIntegrity)}% • ₱{repairCostPhp.toLocaleString()}
                </span>
              </button>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  data-testid="studio-boat-bangka-btn"
                  onClick={() => dispatch({ type: 'BOARD_BOAT', boatId: 'boat-bangka-pier' })}
                  className="px-2.5 py-2 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/28 border border-cyan-400/35 text-left flex items-center gap-1.5 cursor-pointer transition"
                >
                  <Anchor className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                  <span className="font-bold text-[10px] text-cyan-100 leading-tight">
                    Sunset Pier Bangka
                  </span>
                </button>
                <button
                  type="button"
                  data-testid="studio-boat-speed-btn"
                  onClick={() => dispatch({ type: 'BOARD_BOAT', boatId: 'boat-cove-speed' })}
                  className="px-2.5 py-2 rounded-xl bg-sky-500/15 hover:bg-sky-500/28 border border-sky-400/35 text-left flex items-center gap-1.5 cursor-pointer transition"
                >
                  <Anchor className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                  <span className="font-bold text-[10px] text-sky-100 leading-tight">
                    Cove Speedboat
                  </span>
                </button>
              </div>
            </div>
          </>
        )}

        {tab === 'missions' && (
          <div className="space-y-3">
            {/* Compact Manila Mastery Card */}
            <div
              data-testid="manila-mastery-card"
              className={`px-2.5 py-2 rounded-xl border space-y-1.5 transition ${
                mastery.isComplete
                  ? 'bg-gradient-to-br from-amber-500/20 via-yellow-500/12 to-emerald-500/12 border-amber-300/65 shadow-[0_0_16px_rgba(251,191,36,0.22)]'
                  : 'bg-slate-950/65 border-amber-400/25'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-[9px] font-black uppercase tracking-[0.14em] text-amber-300/95 shrink-0">
                    Manila Mastery
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[8.5px] font-black truncate border ${
                      mastery.isComplete
                        ? 'bg-amber-400 text-slate-950 border-amber-200'
                        : 'bg-amber-500/18 text-amber-200 border-amber-400/40'
                    }`}
                  >
                    {mastery.rank}
                  </span>
                </div>
                <span
                  className={`text-sm font-black font-mono tabular-nums leading-none shrink-0 ${
                    mastery.isComplete ? 'text-amber-300' : 'text-white'
                  }`}
                >
                  {mastery.percent}%
                </span>
              </div>

              <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-amber-400 via-yellow-300 to-emerald-400 transition-all duration-300"
                  style={{ width: `${Math.max(0, Math.min(100, mastery.percent))}%` }}
                />
              </div>

              <div className="flex items-center justify-between text-[9px] leading-none">
                {mastery.isComplete ? (
                  <span className="font-black uppercase tracking-wider text-amber-300">
                    100% MASTERED
                  </span>
                ) : (
                  <span className="text-white/55 truncate">
                    Next: <span className="font-bold text-white/85">{mastery.nextRank}</span> at{' '}
                    <span className="font-mono font-bold text-amber-300/95 tabular-nums">
                      {mastery.nextRankAt}%
                    </span>
                  </span>
                )}
              </div>

              <div className="grid grid-cols-5 gap-1 pt-0.5">
                {mastery.pillars.map((p) => {
                  const shortLabel =
                    p.id === 'speed_traps'
                      ? 'Traps'
                      : p.id === 'missions'
                        ? 'Missions'
                        : p.id === 'races'
                          ? 'Races'
                          : p.id === 'trophies'
                            ? 'Trophies'
                            : 'Relics';
                  const pct = Math.max(0, Math.min(100, Math.round(p.ratio * 100)));
                  const isHex = p.color.startsWith('#') || p.color.startsWith('rgb');
                  return (
                    <div key={p.id} className="min-w-0 text-center space-y-0.5">
                      <div className="text-[8px] font-bold text-white/55 truncate leading-none">
                        {shortLabel}
                      </div>
                      <div className="h-1 rounded-full bg-white/10 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${isHex ? '' : p.color}`}
                          style={isHex ? { width: `${pct}%`, backgroundColor: p.color } : { width: `${pct}%` }}
                        />
                      </div>
                      <div className="text-[8px] font-mono tabular-nums text-white/80 leading-none">
                        {p.done}/{p.total}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 3-Pill Sub-Switcher (keeps 7-tab top bar intact) */}
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-950/60 border border-white/10">
              {([
                ['missions', 'Missions'],
                ['races', 'Races'],
                ['trophies', 'Trophies'],
              ] as const).map(([subId, label]) => {
                const active = missionsSubtab === subId;
                return (
                  <button
                    key={subId}
                    type="button"
                    data-testid={`studio-subtab-${subId}`}
                    onClick={() => setMissionsSubtab(subId)}
                    className={`py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider cursor-pointer transition ${
                      active
                        ? 'bg-amber-500/25 text-amber-200 border border-amber-400/50'
                        : 'text-white/55 hover:text-white/85 border border-transparent'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            {missionsSubtab === 'missions' && (
              <>
                {/* Progress Summary Card */}
                <div className="p-3 rounded-xl bg-slate-950/55 border border-white/12 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-black tracking-widest uppercase text-amber-300 flex items-center gap-1">
                      <Flag className="w-3 h-3" /> Progress
                    </span>
                    <button
                      type="button"
                      data-testid="reset-progress-btn"
                      onClick={() => dispatch({ type: 'RESET_PROGRESS' })}
                      className="text-[10px] font-bold text-rose-300 hover:text-rose-200 cursor-pointer"
                    >
                      Reset Progress
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 text-center">
                    <div className="rounded-lg bg-white/6 py-1.5 px-1 border border-white/8">
                      <div className="text-xs font-black text-emerald-300 tabular-nums">
                        ₱{progress.cashPhp.toLocaleString()}
                      </div>
                      <div className="text-[9px] text-white/45 uppercase">Cash</div>
                    </div>
                    <div className="rounded-lg bg-white/6 py-1.5 px-1 border border-white/8">
                      <div className="text-xs font-black text-amber-200 tabular-nums">
                        {progress.totalMissionsCompleted}/6
                      </div>
                      <div className="text-[9px] text-white/45 uppercase">Done</div>
                    </div>
                    <div className="rounded-lg bg-white/6 py-1.5 px-1 border border-white/8">
                      <div className="text-xs font-black text-sky-300 tabular-nums">
                        {progress.totalDistanceKm.toFixed(1)} km
                      </div>
                      <div className="text-[9px] text-white/45 uppercase">Driven</div>
                    </div>
                  </div>
                </div>

                {/* Mission List */}
                <div className="space-y-2">
                  <div className="text-[10px] font-black tracking-widest uppercase text-white/60">
                    City Missions
                  </div>
                  {missionSummaries.length === 0 ? (
                    <div className="p-3 rounded-xl bg-white/6 border border-white/10 text-[11px] text-white/55 text-center">
                      Missions are initializing…
                    </div>
                  ) : (
                    missionSummaries.map((m) => {
                      const isActive =
                        mission.status === 'active' && mission.activeMissionId === m.id;
                      return (
                        <div
                          key={m.id}
                          className={`p-2.5 rounded-xl border space-y-2 transition ${
                            isActive
                              ? 'bg-amber-500/15 border-amber-400/60'
                              : 'bg-white/6 border-white/10'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                {m.completed && (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                )}
                                <span className="font-bold text-[11px] text-white truncate">
                                  {m.title}
                                </span>
                              </div>
                              <div className="text-[10px] text-white/55 leading-snug mt-0.5">
                                {m.subtitle}
                              </div>
                            </div>
                            <span className="text-[10px] font-black text-emerald-300 shrink-0 tabular-nums">
                              ₱{m.rewardPhp.toLocaleString()}
                            </span>
                          </div>

                          <div className="flex items-center justify-between gap-1.5 text-[9px]">
                            <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                              <span className="uppercase px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 font-bold">
                                {m.district}
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-white/8 text-white/75 font-semibold truncate">
                                {VEHICLE_LABELS[m.recommendedVehicle]}
                              </span>
                              <span className="font-mono text-white/55 tabular-nums">
                                {m.timeLimitSec}s
                              </span>
                              {m.bestTimeSec !== null && (
                                <span className="font-mono text-amber-300 tabular-nums">
                                  Best {m.bestTimeSec.toFixed(1)}s
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              data-testid={`mission-start-${m.id}`}
                              onClick={() =>
                                isActive
                                  ? dispatch({ type: 'ABANDON_MISSION' })
                                  : dispatch({ type: 'START_MISSION', missionId: m.id })
                              }
                              className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider shrink-0 cursor-pointer transition border ${
                                isActive
                                  ? 'bg-rose-500/25 border-rose-400/60 text-rose-200 hover:bg-rose-500/40'
                                  : 'bg-amber-500/25 border-amber-400/60 text-amber-200 hover:bg-amber-500/40'
                              }`}
                            >
                              {isActive ? 'Abandon' : 'Start'}
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Quick Car Radio Controls */}
                <div className="space-y-2 pt-2 border-t border-white/10">
                  <div className="flex items-center justify-between text-[10px] font-black tracking-widest uppercase text-white/60">
                    <span className="flex items-center gap-1">
                      <Radio className="w-3 h-3 text-amber-300" /> Car Radio
                    </span>
                    <span className="font-mono text-amber-300">
                      {Math.round(radio.volume * 100)}%
                    </span>
                  </div>
                  <div className="grid grid-cols-5 gap-1">
                    {([
                      ['off', 'OFF'],
                      ['baywalk_lofi', '89.9'],
                      ['bgc_synth', '94.7'],
                      ['poblacion_funk', '101.3'],
                      ['manila_ambient', '105.1'],
                    ] as Array<[RadioStationId, string]>).map(([stationId, label]) => {
                      const active = radio.stationId === stationId;
                      return (
                        <button
                          key={stationId}
                          type="button"
                          data-testid={`radio-pill-${stationId}`}
                          onClick={() => dispatch({ type: 'SET_RADIO_STATION', stationId })}
                          className={`py-1.5 rounded-lg text-[10px] font-bold border cursor-pointer transition ${
                            active
                              ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                              : 'bg-white/6 border-white/10 text-white/75 hover:bg-white/12'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    data-testid="radio-volume-slider"
                    value={radio.volume}
                    onChange={(e) =>
                      dispatch({ type: 'SET_RADIO_VOLUME', volume: parseFloat(e.target.value) })
                    }
                    className="w-full studio-slider"
                  />
                </div>

                {/* Open Photo Mode Button */}
                <button
                  type="button"
                  data-testid="open-photo-mode-btn"
                  onClick={() => dispatch({ type: 'SET_PHOTO_MODE', active: true })}
                  className="w-full py-2 px-3 rounded-xl bg-gradient-to-r from-amber-500/25 to-rose-500/25 hover:from-amber-500/40 hover:to-rose-500/40 border border-amber-400/40 text-amber-200 font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer transition"
                >
                  <Aperture className="w-3.5 h-3.5" /> Open Photo Mode (P)
                </button>
              </>
            )}

            {missionsSubtab === 'races' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[10px] font-black tracking-widest uppercase text-white/60">
                  <span className="flex items-center gap-1">
                    <Flag className="w-3 h-3 text-fuchsia-300" /> Street &amp; Bay Races
                  </span>
                  <span className="font-mono text-emerald-300 tabular-nums">
                    ₱{progress.cashPhp.toLocaleString()}
                  </span>
                </div>
                {raceSummaries.length === 0 ? (
                  <div className="p-3 rounded-xl bg-white/6 border border-white/10 text-[11px] text-white/55 text-center">
                    Race events are initializing…
                  </div>
                ) : (
                  raceSummaries.map((r) => {
                    const isActive =
                      (race.status === 'countdown' || race.status === 'racing') &&
                      race.activeRaceId === r.id;
                    const bestLabel =
                      r.bestTimeSec !== null
                        ? `${Math.floor(r.bestTimeSec / 60)}:${Math.floor(r.bestTimeSec % 60)
                            .toString()
                            .padStart(2, '0')}.${Math.floor((r.bestTimeSec % 1) * 10)}`
                        : '—';
                    const bestLapLabel = formatLapTime(r.bestLapSec);
                    return (
                      <div
                        key={r.id}
                        className={`p-2.5 rounded-xl border space-y-2 transition ${
                          isActive
                            ? 'bg-fuchsia-500/15 border-fuchsia-400/65'
                            : 'bg-white/6 border-white/10'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className={`text-[8px] font-black uppercase px-1.5 py-0.5 rounded border shrink-0 ${
                                  r.mode === 'boat'
                                    ? 'bg-cyan-500/20 border-cyan-400/40 text-cyan-200'
                                    : 'bg-fuchsia-500/20 border-fuchsia-400/40 text-fuchsia-200'
                                }`}
                              >
                                {r.mode === 'boat' ? 'BOAT' : 'CAR'}
                              </span>
                              <span className="font-bold text-[11px] text-white truncate">
                                {r.title}
                              </span>
                              {r.hasGhost && (
                                <span
                                  data-testid={`race-card-ghost-${r.id}`}
                                  className="text-[8px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 shrink-0"
                                >
                                  GHOST
                                </span>
                              )}
                            </div>
                            <div className="flex items-center flex-wrap gap-x-1.5 gap-y-0.5 text-[9px] text-white/55 mt-1">
                              <span className="font-semibold text-white/75">
                                {r.laps} {r.laps === 1 ? 'Lap' : 'Laps'}
                              </span>
                              <span>•</span>
                              <span className="font-mono text-amber-300 tabular-nums">
                                Best {bestLabel}
                              </span>
                              <span>•</span>
                              <span className="font-mono text-teal-300 tabular-nums">
                                Best Lap {bestLapLabel}
                              </span>
                              <span>•</span>
                              <span className="font-mono text-sky-300 tabular-nums">
                                {r.wins} {r.wins === 1 ? 'Win' : 'Wins'}
                              </span>
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-[8px] font-bold uppercase text-white/45 leading-none">
                              1st
                            </div>
                            <div className="text-[10px] font-black text-emerald-300 tabular-nums mt-0.5">
                              ₱{r.prize1stPhp.toLocaleString()}
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          data-testid={`race-start-${r.id}`}
                          onClick={() =>
                            isActive
                              ? dispatch({ type: 'ABANDON_RACE' })
                              : dispatch({ type: 'START_RACE', raceId: r.id })
                          }
                          className={`w-full py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider cursor-pointer transition border ${
                            isActive
                              ? 'bg-rose-500/25 border-rose-400/60 text-rose-200 hover:bg-rose-500/40'
                              : 'bg-gradient-to-r from-fuchsia-500/25 to-amber-500/25 hover:from-fuchsia-500/40 hover:to-amber-500/40 border-amber-400/50 text-amber-200'
                          }`}
                        >
                          {isActive ? 'Quit' : 'Start Race'}
                        </button>
                      </div>
                    );
                  })
                )}

                {/* Collapsible Speed Traps Summary Card */}
                <div
                  data-testid="speed-traps-card"
                  className="rounded-xl border border-rose-400/30 bg-slate-950/60 overflow-hidden mt-3"
                >
                  <div className="p-2.5 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setSpeedTrapsExpanded((v) => !v)}
                      aria-expanded={speedTrapsExpanded}
                      className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-rose-500/25 to-amber-500/25 border border-rose-300/45 flex items-center justify-center shrink-0">
                        <Camera className="w-3.5 h-3.5 text-amber-200" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] font-black text-rose-200 tabular-nums leading-tight truncate">
                            Speed Traps ({speedTraps.earnedStars}/{speedTraps.totalStars} ★)
                          </span>
                          {speedTrapsExpanded ? (
                            <ChevronUp className="w-3 h-3 text-white/50 shrink-0" />
                          ) : (
                            <ChevronDown className="w-3 h-3 text-white/50 shrink-0" />
                          )}
                        </div>
                        <div className="text-[9px] font-mono text-white/55 tabular-nums leading-tight mt-0.5 truncate">
                          {speedTraps.trapsCleared}/6 cleared · Peak{' '}
                          <span className="text-amber-300">
                            {Math.round(speedTraps.bestOverallKmh)} km/h
                          </span>
                        </div>
                      </div>
                    </button>
                    <button
                      type="button"
                      data-testid="reset-speed-traps-btn"
                      onClick={() => dispatch({ type: 'RESET_SPEED_TRAPS' })}
                      className="text-[10px] font-bold text-rose-300 hover:text-rose-200 cursor-pointer shrink-0"
                    >
                      Reset
                    </button>
                  </div>
                  {speedTrapsExpanded && (
                    <div className="border-t border-white/10 max-h-48 overflow-y-auto px-2.5 py-2 space-y-1.5 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-white/20">
                      {speedTrapList.length === 0 ? (
                        <div className="text-[10px] text-white/50 text-center py-1">
                          Speed traps are initializing…
                        </div>
                      ) : (
                        speedTrapList.map((trap) => (
                          <div
                            key={trap.id}
                            className="flex items-center justify-between gap-2 py-1 px-1.5 rounded-lg bg-white/5 border border-white/8 text-[10px]"
                          >
                            <div className="min-w-0">
                              <div className="font-bold text-white/90 truncate leading-tight">
                                {trap.label}
                              </div>
                              <div className="text-[8.5px] text-white/45 uppercase truncate leading-tight mt-0.5">
                                {trap.districtLabel} · {trap.tier1Kmh}/{trap.tier2Kmh}/{trap.tier3Kmh} km/h
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <div className="text-[10px] leading-none tracking-tight">
                                {[1, 2, 3].map((n) => (
                                  <span
                                    key={n}
                                    className={n <= trap.stars ? 'text-amber-300' : 'text-white/20'}
                                  >
                                    ★
                                  </span>
                                ))}
                              </div>
                              <div className="font-mono text-[9px] text-sky-300 tabular-nums leading-tight mt-0.5">
                                {trap.bestKmh > 0 ? `${Math.round(trap.bestKmh)} km/h` : '—'}
                              </div>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {missionsSubtab === 'trophies' && (() => {
              const unlockedCount = achievements.filter((a) => a.unlocked).length;
              const totalCount = achievements.length || 12;
              const earnedBonus = achievements
                .filter((a) => a.unlocked)
                .reduce((sum, a) => sum + a.rewardPhp, 0);
              return (
                <div className="space-y-2.5">
                  <div className="p-2.5 rounded-xl bg-slate-950/60 border border-white/12 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-amber-400/25 to-yellow-600/25 border border-amber-400/40 flex items-center justify-center shrink-0">
                        <Trophy className="w-3.5 h-3.5 text-amber-300" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[11px] font-black text-amber-200 tabular-nums leading-tight">
                          {unlockedCount}/{totalCount} Unlocked
                        </div>
                        <div className="text-[9px] text-white/55 font-mono tabular-nums leading-tight mt-0.5">
                          ₱{earnedBonus.toLocaleString()} Bonus Earned
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      data-testid="reset-achievements-btn"
                      onClick={() => dispatch({ type: 'RESET_ACHIEVEMENTS' })}
                      className="text-[10px] font-bold text-rose-300 hover:text-rose-200 cursor-pointer shrink-0"
                    >
                      Reset
                    </button>
                  </div>

                  {/* Heritage Relics Summary Header Card */}
                  <div
                    data-testid="relics-summary-card"
                    className={`rounded-xl border overflow-hidden transition ${
                      collectibles.jackpotEarned
                        ? 'bg-amber-500/12 border-amber-300/50'
                        : 'bg-slate-950/60 border-teal-400/25'
                    }`}
                  >
                    <div className="p-2.5 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setRelicsExpanded((v) => !v)}
                        aria-expanded={relicsExpanded}
                        className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <div
                          className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 text-sm leading-none ${
                            collectibles.jackpotEarned
                              ? 'bg-gradient-to-br from-amber-400 to-teal-400 border-amber-200/70 text-slate-950 shadow-[0_0_10px_rgba(251,191,36,0.35)]'
                              : 'bg-gradient-to-br from-amber-400/20 to-teal-500/20 border-teal-300/40 text-amber-300'
                          }`}
                        >
                          ✦
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] font-black text-amber-200 tabular-nums leading-tight truncate">
                              Heritage Relics ({collectibles.collected}/{collectibles.total})
                            </span>
                            {relicsExpanded ? (
                              <ChevronUp className="w-3 h-3 text-white/50 shrink-0" />
                            ) : (
                              <ChevronDown className="w-3 h-3 text-white/50 shrink-0" />
                            )}
                          </div>
                          <div className="text-[9px] font-mono tabular-nums leading-tight mt-0.5 truncate">
                            {collectibles.jackpotEarned ? (
                              <span className="text-emerald-300 font-bold">
                                Jackpot Earned (+₱{collectibles.jackpotPhp.toLocaleString()})
                              </span>
                            ) : (
                              <span className="text-teal-200/80">
                                +₱{collectibles.rewardEachPhp.toLocaleString()} ea · ₱
                                {collectibles.jackpotPhp.toLocaleString()} jackpot
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                      <button
                        type="button"
                        data-testid="reset-collectibles-btn"
                        onClick={() => dispatch({ type: 'RESET_COLLECTIBLES' })}
                        className="text-[10px] font-bold text-rose-300 hover:text-rose-200 cursor-pointer shrink-0"
                      >
                        Reset
                      </button>
                    </div>
                    {relicsExpanded && (
                      <div className="border-t border-white/10 max-h-40 overflow-y-auto px-2.5 py-2 space-y-1 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-white/20">
                        {collectibleList.length === 0 ? (
                          <div className="text-[10px] text-white/50 text-center py-1">
                            Relics are initializing…
                          </div>
                        ) : (
                          collectibleList.map((item) => (
                            <div
                              key={item.id}
                              className="flex items-center justify-between gap-2 text-[10px] py-0.5"
                            >
                              <div className="flex items-center gap-1.5 min-w-0">
                                {item.collected ? (
                                  <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                                ) : (
                                  <span className="w-3 text-center text-amber-300/65 shrink-0 leading-none">
                                    ✦
                                  </span>
                                )}
                                <span
                                  className={`truncate font-semibold ${
                                    item.collected
                                      ? 'text-emerald-200/85 line-through'
                                      : 'text-white/85'
                                  }`}
                                >
                                  {item.title}
                                </span>
                              </div>
                              <span className="text-[9px] text-white/45 uppercase shrink-0">
                                {item.districtLabel}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>

                  {achievements.length === 0 ? (
                    <div className="p-3 rounded-xl bg-white/6 border border-white/10 text-[11px] text-white/55 text-center">
                      Trophies are initializing…
                    </div>
                  ) : (
                    <div className="space-y-1.5" data-testid="trophies-list">
                      {achievements.map((a) => (
                        <div
                          key={a.id}
                          data-testid={`trophy-card-${a.id}`}
                          className={`px-2.5 py-2 rounded-xl border flex items-start gap-2.5 transition ${
                            a.unlocked
                              ? 'bg-amber-500/14 border-amber-400/50 shadow-[0_0_12px_rgba(251,191,36,0.08)]'
                              : 'bg-slate-950/45 border-white/10'
                          }`}
                        >
                          <div
                            className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border mt-0.5 ${
                              a.unlocked
                                ? 'bg-gradient-to-br from-amber-400 to-yellow-600 border-amber-200/70 shadow-[0_0_10px_rgba(251,191,36,0.4)]'
                                : 'bg-white/6 border-white/12'
                            }`}
                          >
                            {a.unlocked ? (
                              <Trophy className="w-3.5 h-3.5 text-slate-950" />
                            ) : (
                              <Lock className="w-3 h-3 text-white/50" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                              <div
                                className={`text-[11px] font-bold leading-tight ${
                                  a.unlocked ? 'text-amber-200' : 'text-white/85'
                                }`}
                              >
                                {a.title}
                              </div>
                              <span
                                className={`text-[9px] font-mono font-bold tabular-nums shrink-0 leading-tight ${
                                  a.unlocked ? 'text-emerald-300' : 'text-white/55'
                                }`}
                              >
                                +₱{a.rewardPhp.toLocaleString()}
                              </span>
                            </div>
                            <div
                              className={`text-[9.5px] leading-snug mt-0.5 ${
                                a.unlocked ? 'text-amber-100/75' : 'text-white/55'
                              }`}
                            >
                              {a.description}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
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

            {/* Player Progress Save (.maynila-save.json) */}
            <div className="space-y-2 pt-3 border-t border-white/10">
              <div className="text-[10px] font-black tracking-widest uppercase text-amber-300">
                Player Progress Save (.maynila-save.json)
              </div>
              <p className="text-[10px] text-white/55 leading-snug">
                Bundles cash, missions, garage, stunts, races, ghosts, trophies, relics, speed traps, and graphics settings.
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  data-testid="export-save-btn"
                  onClick={handleExportPlayerSave}
                  className="py-2 px-2.5 rounded-lg bg-amber-500/25 hover:bg-amber-500/40 border border-amber-400/50 text-amber-200 font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer transition"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" /> Export Save
                </button>
                <button
                  type="button"
                  data-testid="import-save-btn"
                  onClick={() => saveFileInputRef.current?.click()}
                  className="py-2 px-2.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/40 text-sky-200 font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer transition"
                >
                  <Upload className="w-3.5 h-3.5 shrink-0" /> Import Save
                </button>
              </div>
              <input
                ref={saveFileInputRef}
                type="file"
                accept=".json,.maynila-save.json,application/json"
                onChange={(e) => void handleImportPlayerSaveFile(e)}
                className="hidden"
              />
              {saveStatus && (
                <div
                  className={`p-2 rounded-lg border text-[10px] leading-snug space-y-1.5 ${
                    saveStatus.tone === 'ok'
                      ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                      : 'bg-rose-500/15 border-rose-400/40 text-rose-200'
                  }`}
                >
                  <div>{saveStatus.text}</div>
                  {saveStatus.needsReload && (
                    <button
                      type="button"
                      onClick={() => window.location.reload()}
                      className="w-full py-1.5 rounded-md bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-black text-[10px] uppercase tracking-wider cursor-pointer transition"
                    >
                      Reload to Apply
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'ai' && (
          <div className="space-y-3">
            {/* Header Banner */}
            <div className="p-2.5 rounded-xl bg-gradient-to-br from-fuchsia-500/15 to-sky-500/15 border border-fuchsia-400/30 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-black text-fuchsia-200 uppercase text-[10px] tracking-wider">
                  <Sparkles className="w-3.5 h-3.5" /> AI World Director
                </span>
                <span
                  className={`text-[9px] font-black uppercase px-1.5 py-0.5 rounded border ${
                    savedKeyPresent
                      ? 'bg-fuchsia-500/25 border-fuchsia-400/50 text-fuchsia-200'
                      : 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
                  }`}
                >
                  {savedKeyPresent ? 'GEMINI READY' : 'LOCAL OFFLINE'}
                </span>
              </div>
              <p className="text-[10px] text-white/70 leading-snug">
                Describe weather, chases, paint, radio, or boats in plain English. Runs offline for free.
              </p>
            </div>

            {/* Prompt Input & Run */}
            <div className="space-y-1.5">
              <textarea
                data-testid="ai-prompt-input"
                rows={2}
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void executeDirective(aiPrompt);
                  }
                }}
                placeholder="e.g. Typhoon neon festival in BGC..."
                className="w-full rounded-xl bg-slate-950/75 border border-white/15 px-2.5 py-2 text-[11px] text-white placeholder:text-white/35 focus:outline-none focus:border-fuchsia-400 resize-none"
              />
              <button
                type="button"
                data-testid="ai-run-btn"
                disabled={aiRunning || aiPrompt.trim().length === 0}
                onClick={() => void executeDirective(aiPrompt)}
                className="w-full py-2 px-3 rounded-xl bg-gradient-to-r from-fuchsia-500/80 to-sky-500/80 hover:from-fuchsia-400 hover:to-sky-400 disabled:opacity-45 disabled:cursor-not-allowed text-white font-black text-[11px] flex items-center justify-center gap-1.5 cursor-pointer transition border border-white/20"
              >
                {aiRunning ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Running...
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" /> Run Directive
                  </>
                )}
              </button>
            </div>

            {/* 1-Click Presets */}
            <div className="space-y-1.5">
              <div className="text-[10px] font-black tracking-widest uppercase text-white/60">
                Quick Directives
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {AI_DIRECTOR_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    data-testid={`ai-preset-${p.id}`}
                    disabled={aiRunning}
                    title={p.prompt}
                    onClick={() => {
                      setAiPrompt(p.prompt);
                      void executeDirective(p.prompt);
                    }}
                    className="px-2 py-1.5 rounded-lg bg-white/6 hover:bg-white/14 disabled:opacity-45 border border-white/10 text-left text-[10px] font-bold text-amber-200/95 leading-tight cursor-pointer transition truncate"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Execution Log */}
            <div className="space-y-1.5 pt-2 border-t border-white/10">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-black tracking-widest uppercase text-white/60">
                  Execution Log
                </span>
                <button
                  type="button"
                  data-testid="ai-undo-btn"
                  onClick={undo}
                  className="px-2 py-0.5 rounded-md bg-white/8 hover:bg-white/16 border border-white/12 text-[9px] font-bold text-white/85 flex items-center gap-1 cursor-pointer transition"
                  title="Undo last dispatched command"
                >
                  <Undo2 className="w-3 h-3" /> Undo Last
                </button>
              </div>
              {aiLog.length === 0 ? (
                <div className="p-2.5 rounded-lg bg-white/4 border border-white/8 text-[10px] text-white/45 text-center">
                  No directives run yet. Try a quick preset above.
                </div>
              ) : (
                <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-white/20">
                  {aiLog.map((entry) => (
                    <div
                      key={entry.id}
                      className="p-2 rounded-lg bg-slate-950/55 border border-white/10 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span
                          className={`text-[8px] font-black uppercase px-1.5 py-0.5 rounded border shrink-0 ${
                            entry.source === 'gemini'
                              ? 'bg-fuchsia-500/25 border-fuchsia-400/50 text-fuchsia-200'
                              : 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
                          }`}
                        >
                          {entry.source === 'gemini' ? 'GEMINI' : 'LOCAL'}
                        </span>
                        <span className="text-[9px] font-mono text-amber-300/90 tabular-nums shrink-0">
                          {entry.commandCount} {entry.commandCount === 1 ? 'cmd' : 'cmds'}
                        </span>
                      </div>
                      <div className="text-[10px] font-semibold text-white/90 truncate">
                        “{entry.prompt}”
                      </div>
                      <div className="text-[9px] text-white/60 leading-snug">
                        {entry.explanation}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Collapsible Optional Gemini API Key (BYOK) */}
            <div className="rounded-xl bg-white/5 border border-white/10 overflow-hidden">
              <button
                type="button"
                data-testid="ai-byok-toggle"
                onClick={() => setByokOpen((v) => !v)}
                className="w-full px-2.5 py-2 flex items-center justify-between gap-2 text-left hover:bg-white/8 cursor-pointer transition"
              >
                <span className="flex items-center gap-1.5 text-[10px] font-bold text-white/80 min-w-0">
                  <KeyRound className="w-3 h-3 text-amber-300 shrink-0" />
                  <span className="truncate">Optional Gemini API Key (BYOK)</span>
                </span>
                {byokOpen ? (
                  <ChevronUp className="w-3.5 h-3.5 text-white/55 shrink-0" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-white/55 shrink-0" />
                )}
              </button>
              {byokOpen && (
                <div className="px-2.5 pb-2.5 pt-1 border-t border-white/8 space-y-2">
                  <p className="text-[9px] text-white/55 leading-relaxed">
                    Stored in your browser <span className="font-mono text-white/75">localStorage</span> only. Local offline parser always works at zero cost.
                  </p>
                  <input
                    type="password"
                    data-testid="ai-key-input"
                    value={geminiKey}
                    onChange={(e) => setGeminiKey(e.target.value)}
                    placeholder="Paste Gemini API key (AIza...)"
                    autoComplete="off"
                    className="w-full rounded-lg bg-slate-950/75 border border-white/15 px-2 py-1.5 font-mono text-[10px] text-white placeholder:text-white/30 focus:outline-none focus:border-amber-400"
                  />
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      data-testid="ai-key-save-btn"
                      onClick={handleSaveGeminiKey}
                      className="py-1.5 rounded-lg bg-amber-500/25 hover:bg-amber-500/40 border border-amber-400/50 text-amber-200 font-bold text-[10px] cursor-pointer transition"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      data-testid="ai-key-clear-btn"
                      onClick={handleClearGeminiKey}
                      className="py-1.5 rounded-lg bg-rose-500/18 hover:bg-rose-500/30 border border-rose-400/35 text-rose-200 font-bold text-[10px] cursor-pointer transition"
                    >
                      Clear
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
