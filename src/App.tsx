import { useEffect, useRef } from 'react';
import { MaynilaEngine } from '@/engine/Engine';
import { useGameStore } from '@/state/gameStore';
import { HudOverlay } from '@/ui/HudOverlay';
import { PhotoModeOverlay } from '@/ui/PhotoModeOverlay';
import { WorldStudioDrawer } from '@/ui/WorldStudioDrawer';

export function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const initialized = useGameStore((s) => s.initialized);
  const loadingStage = useGameStore((s) => s.loadingStage);
  const errorMessage = useGameStore((s) => s.errorMessage);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const engine = new MaynilaEngine(canvas);
    engine.init().catch((err) => {
      console.error('Failed to boot MaynilaEngine:', err);
      useGameStore.getState().updateFromEngine({
        errorMessage: (err as Error).message || 'Engine initialization failed.',
      });
    });

    return () => {
      engine.dispose();
    };
  }, []);

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#070b14]">
      <canvas ref={canvasRef} className="block w-full h-full outline-none" />

      {initialized && !errorMessage && (
        <>
          <HudOverlay />
          <PhotoModeOverlay />
          <WorldStudioDrawer />
        </>
      )}

      {!initialized && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-gradient-to-b from-[#0b1529] via-[#1c1a38] to-[#562b2b] text-white p-6">
          <div className="px-4 py-1 rounded-full bg-white/10 border border-white/20 text-[11px] font-bold tracking-[0.25em] uppercase text-amber-300 mb-4">
            Three.js WebGPU • Rapier3D • TSL
          </div>
          <h1 className="text-5xl sm:text-6xl font-black tracking-[0.12em] bg-gradient-to-r from-amber-300 via-rose-400 to-sky-300 bg-clip-text text-transparent">
            MAYNILA
          </h1>
          <p className="text-sm sm:text-base font-bold tracking-[0.35em] text-white/80 mt-2 uppercase">
            Vice Archipelago
          </p>

          {errorMessage ? (
            <div className="mt-8 max-w-md px-5 py-3 rounded-xl bg-rose-500/20 border border-rose-400/50 text-xs text-rose-100">
              {errorMessage}
            </div>
          ) : (
            <div className="mt-10 flex flex-col items-center gap-3 w-64">
              <div className="w-full h-1.5 rounded-full bg-white/15 overflow-hidden">
                <div className="h-full w-2/3 bg-gradient-to-r from-amber-400 to-rose-500 animate-pulse rounded-full" />
              </div>
              <span className="text-xs text-white/70 font-medium tracking-wide">{loadingStage}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default App;
