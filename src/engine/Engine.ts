import * as THREE from 'three';
import { WebGPURenderer } from 'three/webgpu';
import RAPIER from '@dimforge/rapier3d-compat';
import { AudioEngine } from '@/audio/AudioEngine';
import { InputManager } from './InputManager';
import {
  type EngineCommand,
  type EntitySummary,
  type GameMode,
  type MinimapBlip,
  type RendererBackend,
  type VehicleType,
  type WeatherPreset,
  type WorldSnapshot,
  VEHICLE_LABELS,
} from './types';
import { AtmosphereSystem } from '@/rendering/AtmosphereSystem';
import { createProceduralTexturePack, type ProceduralTexturePack } from '@/rendering/proceduralTextures';
import { createMaterialRegistry, type MaterialRegistry } from '@/rendering/tslMaterials';
import { buildCity, type BuiltCity } from '@/world/CityBuilder';
import { generateCityLayout, getDistrictAt, type CityLayout } from '@/world/CityLayout';
import { DrivableVehicle } from '@/gameplay/VehicleController';
import { PlayerController } from '@/gameplay/PlayerController';
import { TrafficSystem } from '@/gameplay/TrafficSystem';
import { commandBus, useGameStore } from '@/state/gameStore';

const FIXED_DT = 1 / 60;
const WEATHER_ORDER: WeatherPreset[] = ['sunny', 'sunset', 'monsoon', 'night_neon'];

type AnyRenderer = WebGPURenderer | THREE.WebGLRenderer;

export class MaynilaEngine {
  private readonly canvas: HTMLCanvasElement;
  private renderer!: AnyRenderer;
  private rendererBackend: RendererBackend = 'webgpu';
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private world!: RAPIER.World;
  private textures!: ProceduralTexturePack;
  private materials!: MaterialRegistry;
  private atmosphere!: AtmosphereSystem;
  private layout!: CityLayout;
  private city!: BuiltCity;
  private player!: PlayerController;
  private traffic!: TrafficSystem;
  private input!: InputManager;
  private audio = new AudioEngine();
  private vehicles: DrivableVehicle[] = [];

  private gameMode: GameMode = 'play';
  private simPaused = false;
  private timeOfDay = 17.6;
  private weather: WeatherPreset = 'sunset';
  private rainIntensity = 0;
  private elapsed = 0;
  private accumulator = 0;
  private lastFrameTime = 0;
  private rafId = 0;
  private disposed = false;
  private spawnCounter = 1;
  private uiSyncAccum = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private currentFps = 60;
  private resizeObserver: ResizeObserver | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
  }

  async init(): Promise<void> {
    const store = useGameStore.getState();
    store.updateFromEngine({ loadingStage: 'Booting Rapier3D WASM physics...' });
    await RAPIER.init();
    if (this.disposed) return;

    store.updateFromEngine({ loadingStage: 'Initializing WebGPU / TSL renderer...' });
    let useNodeMaterials = false;

    // Try modern Three.js WebGPURenderer (built-in WGSL + WebGL2 fallback)
    try {
      const wgpu = new WebGPURenderer({
        canvas: this.canvas,
        antialias: true,
        powerPreference: 'high-performance',
      });
      wgpu.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      wgpu.setSize(window.innerWidth, window.innerHeight, false);
      wgpu.shadowMap.enabled = true;
      wgpu.toneMapping = THREE.ACESFilmicToneMapping;
      wgpu.toneMappingExposure = 1.22;
      await wgpu.init();
      if (this.disposed) {
        wgpu.dispose();
        return;
      }

      const backend = (wgpu as unknown as { backend?: { isWebGPUBackend?: boolean } }).backend;
      this.rendererBackend = backend?.isWebGPUBackend ? 'webgpu' : 'webgl2';
      this.renderer = wgpu;
      useNodeMaterials = true;
    } catch {
      if (this.disposed) return;
      // Fallback safely to classic WebGLRenderer if WebGPURenderer cannot init
      const gl = new THREE.WebGLRenderer({
        canvas: this.canvas,
        antialias: true,
        powerPreference: 'high-performance',
      });
      gl.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      gl.setSize(window.innerWidth, window.innerHeight, false);
      gl.shadowMap.enabled = true;
      gl.shadowMap.type = THREE.PCFSoftShadowMap;
      gl.toneMapping = THREE.ACESFilmicToneMapping;
      gl.toneMappingExposure = 1.22;
      this.rendererBackend = gl.capabilities.isWebGL2 ? 'webgl2' : 'webgl';
      this.renderer = gl;
      useNodeMaterials = false;
    }

    if (this.disposed) return;

    store.updateFromEngine({ loadingStage: 'Generating Manila Bay & Philippine districts...' });
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      58,
      Math.max(1, window.innerWidth) / Math.max(1, window.innerHeight),
      0.25,
      1400,
    );

    this.world = new RAPIER.World({ x: 0, y: -15.5, z: 0 });
    this.textures = createProceduralTexturePack();
    this.materials = createMaterialRegistry(this.textures, useNodeMaterials);
    this.atmosphere = new AtmosphereSystem(this.scene);

    this.layout = generateCityLayout(2026);
    this.city = buildCity(this.layout, this.world, this.materials, this.textures);
    this.scene.add(this.city.group);

    store.updateFromEngine({ loadingStage: 'Spawning Jeepneys, Tricycles & Baywalk traffic...' });
    this.spawnInitialVehicles();

    this.player = new PlayerController(
      this.scene,
      new THREE.Vector3(
        this.layout.playerSpawn.position.x,
        this.layout.playerSpawn.position.y,
        this.layout.playerSpawn.position.z,
      ),
      this.layout.playerSpawn.yaw,
    );

    this.traffic = new TrafficSystem(this.scene, this.layout, this.textures, 18);

    this.input = new InputManager(this.canvas, {
      onToggleStudio: () => {
        this.audio.unlock();
        useGameStore.getState().toggleStudioOpen();
      },
      onQuickWeather: (idx) => {
        const w = WEATHER_ORDER[idx];
        if (w) commandBus.dispatch({ type: 'SET_WEATHER', weather: w });
      },
      onCycleCamera: () => commandBus.dispatch({ type: 'CYCLE_CAMERA' }),
      onHorn: () => commandBus.dispatch({ type: 'HONK_HORN' }),
      onFlip: () => commandBus.dispatch({ type: 'FLIP_VEHICLE' }),
      onToggleSunglasses: () => commandBus.dispatch({ type: 'TOGGLE_SUNGLASSES' }),
    });

    // Unlock WebAudio on first pointer click inside viewport
    this.canvas.addEventListener('pointerdown', this.handleFirstGesture, { once: true });

    commandBus.setHandler(this.handleCommand);
    useGameStore.getState().setSnapshotGetter(() => this.exportSnapshot());

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    if (this.canvas.parentElement) {
      this.resizeObserver.observe(this.canvas.parentElement);
    }
    window.addEventListener('resize', this.handleResize);

    // Expose clean telemetry/control handle for automated verification & modding tools
    (window as unknown as Record<string, unknown>).__MAYNILA_ENGINE__ = {
      getTelemetry: () => ({
        backend: this.rendererBackend,
        gameMode: this.gameMode,
        timeOfDay: this.timeOfDay,
        weather: this.weather,
        rainIntensity: this.rainIntensity,
        playerPos: {
          x: this.player.position.x,
          y: this.player.position.y,
          z: this.player.position.z,
        },
        inVehicle: Boolean(this.player.activeVehicle),
        activeVehicleType: this.player.activeVehicle?.type ?? null,
        speedKmh: this.player.activeVehicle?.getSpeedKmh() ?? 0,
        vehicleCount: this.vehicles.length,
        district: getDistrictAt(this.player.position.x, this.player.position.z),
      }),
      enterNearestVehicle: () => {
        const nearest = this.vehicles[0];
        if (nearest && !this.player.activeVehicle) {
          this.player.enterVehicle(nearest);
          return true;
        }
        return false;
      },
      dispatch: (cmd: EngineCommand) => commandBus.dispatch(cmd),
      exportSnapshot: () => this.exportSnapshot(),
      layout: this.layout,
    };

    // Initial atmosphere pass so frame 1 is gorgeous immediately
    this.atmosphere.update(
      0,
      this.timeOfDay,
      this.weather,
      this.rainIntensity,
      this.player.position,
      this.camera.position,
    );

    useGameStore.getState().updateFromEngine({
      initialized: true,
      loadingStage: 'Ready',
      rendererBackend: this.rendererBackend,
      timeOfDay: this.timeOfDay,
      weather: this.weather,
      rainIntensity: this.rainIntensity,
    });
    this.syncUIState();

    this.lastFrameTime = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  private handleFirstGesture = (): void => {
    this.audio.unlock();
  };

  private handleResize = (): void => {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  };

  private spawnInitialVehicles(): void {
    for (const s of this.layout.vehicleSpawns) {
      const v = new DrivableVehicle({
        id: s.id,
        type: s.type,
        label: s.label,
        position: s.position,
        yaw: s.yaw,
        colorIndex: s.colorIndex,
        isHero: s.isHero,
        world: this.world,
        scene: this.scene,
        textures: this.textures,
      });
      this.vehicles.push(v);
    }
  }

  private spawnVehicle(
    vehicleType: VehicleType,
    pos?: { x: number; y: number; z: number },
    yaw?: number,
    id?: string,
    label?: string,
    colorIndex?: number,
  ): DrivableVehicle {
    const spawnId = id ?? `veh-custom-${this.spawnCounter++}`;
    const basePos =
      pos ??
      (() => {
        if (this.gameMode === 'studio') {
          const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
          return {
            x: THREE.MathUtils.clamp(this.camera.position.x + forward.x * 14, -170, 190),
            y: 1.8,
            z: THREE.MathUtils.clamp(this.camera.position.z + forward.z * 14, -220, 210),
          };
        }
        return {
          x: this.player.position.x + Math.sin(this.player.yaw) * 7.5,
          y: 1.8,
          z: this.player.position.z + Math.cos(this.player.yaw) * 7.5,
        };
      })();

    const vehicle = new DrivableVehicle({
      id: spawnId,
      type: vehicleType,
      label: label ?? `${VEHICLE_LABELS[vehicleType]} #${this.spawnCounter}`,
      position: basePos,
      yaw: yaw ?? this.player.yaw,
      colorIndex: colorIndex ?? this.spawnCounter % 3,
      world: this.world,
      scene: this.scene,
      textures: this.textures,
    });
    this.vehicles.push(vehicle);
    return vehicle;
  }

  private removeVehicleById(id: string): boolean {
    const idx = this.vehicles.findIndex((v) => v.id === id);
    if (idx === -1) return false;
    const v = this.vehicles[idx];
    if (this.player.activeVehicle === v) {
      this.player.exitVehicle();
    }
    v.dispose();
    this.vehicles.splice(idx, 1);
    return true;
  }

  private applyWeatherPreset(weather: WeatherPreset, rainOverride?: number): void {
    this.weather = weather;
    if (weather === 'sunny') {
      this.timeOfDay = 11.5;
      this.rainIntensity = rainOverride ?? 0;
    } else if (weather === 'sunset') {
      this.timeOfDay = 17.6;
      this.rainIntensity = rainOverride ?? 0;
    } else if (weather === 'monsoon') {
      this.timeOfDay = 15.8;
      this.rainIntensity = rainOverride ?? 0.92;
    } else if (weather === 'night_neon') {
      this.timeOfDay = 21.8;
      this.rainIntensity = rainOverride ?? 0.25;
    }
  }

  private handleCommand = (cmd: EngineCommand): { undo?: EngineCommand; summary?: string } | void => {
    const store = useGameStore.getState();

    switch (cmd.type) {
      case 'SPAWN_VEHICLE': {
        const v = this.spawnVehicle(
          cmd.vehicleType,
          cmd.position,
          cmd.yaw,
          cmd.id,
          cmd.label,
          cmd.colorIndex,
        );
        store.showToast(`Spawned ${v.label}`);
        this.syncUIState();
        return {
          undo: { type: 'REMOVE_ENTITY', id: v.id },
          summary: `Spawned ${v.label}`,
        };
      }
      case 'REMOVE_ENTITY': {
        const existing = this.vehicles.find((v) => v.id === cmd.id);
        if (!existing) return;
        const pos = existing.getPosition();
        const undoCmd: EngineCommand = {
          type: 'SPAWN_VEHICLE',
          vehicleType: existing.type,
          id: existing.id,
          label: existing.label,
          position: { x: pos.x, y: pos.y + 0.5, z: pos.z },
          yaw: existing.getYaw(),
          colorIndex: existing.colorIndex,
        };
        this.removeVehicleById(cmd.id);
        this.syncUIState();
        return { undo: undoCmd, summary: `Removed ${existing.label}` };
      }
      case 'SET_WEATHER': {
        const prevWeather = this.weather;
        const prevTime = this.timeOfDay;
        const prevRain = this.rainIntensity;
        this.applyWeatherPreset(cmd.weather, cmd.rainIntensity);
        store.showToast(`Weather: ${cmd.weather.replace('_', ' ').toUpperCase()}`);
        this.syncUIState();
        return {
          undo: {
            type: 'SET_WEATHER',
            weather: prevWeather,
            rainIntensity: prevRain,
          },
          summary: `Weather → ${cmd.weather} (${prevTime.toFixed(1)}h→${this.timeOfDay.toFixed(1)}h)`,
        };
      }
      case 'SET_RAIN_INTENSITY': {
        this.rainIntensity = THREE.MathUtils.clamp(cmd.rainIntensity, 0, 1);
        this.syncUIState();
        return;
      }
      case 'SET_TIME_OF_DAY': {
        const prevTime = this.timeOfDay;
        this.timeOfDay = ((cmd.timeOfDay % 24) + 24) % 24;
        this.syncUIState();
        return {
          undo: { type: 'SET_TIME_OF_DAY', timeOfDay: prevTime },
        };
      }
      case 'SET_GAME_MODE': {
        this.gameMode = cmd.mode;
        this.input.setGameMode(cmd.mode);
        if (cmd.mode === 'studio') {
          this.player.focusPoint(this.player.position);
          store.setStudioOpen(true);
          store.showToast('World Studio Free-Fly Active (WASD + Q/E + Right-Drag)');
        } else {
          store.showToast('Play Mode Active');
        }
        this.syncUIState();
        return;
      }
      case 'SET_SIM_PAUSED': {
        this.simPaused = cmd.paused;
        this.syncUIState();
        return;
      }
      case 'TELEPORT_PLAYER': {
        const prevPos = {
          x: this.player.position.x,
          y: this.player.position.y + 1,
          z: this.player.position.z,
        };
        const prevYaw = this.player.yaw;
        this.player.teleport(
          new THREE.Vector3(cmd.position.x, cmd.position.y, cmd.position.z),
          cmd.yaw,
        );
        if (this.gameMode === 'studio') {
          this.player.focusPoint(
            new THREE.Vector3(cmd.position.x, cmd.position.y, cmd.position.z),
          );
        }
        store.showToast(`Arrived at ${cmd.label ?? 'Waypoint'}`);
        this.syncUIState();
        return {
          undo: { type: 'TELEPORT_PLAYER', position: prevPos, yaw: prevYaw, label: 'Previous Pos' },
        };
      }
      case 'FOCUS_ENTITY': {
        const target = this.vehicles.find((v) => v.id === cmd.id);
        if (target) {
          this.gameMode = 'studio';
          this.input.setGameMode('studio');
          this.player.focusPoint(target.getPosition());
          this.syncUIState();
        }
        return;
      }
      case 'CYCLE_CAMERA': {
        const next = this.player.cycleCamera();
        store.showToast(`Camera: ${next.toUpperCase()}`);
        this.syncUIState();
        return;
      }
      case 'SET_MUTED': {
        this.audio.unlock();
        this.audio.setMuted(cmd.muted);
        this.syncUIState();
        return;
      }
      case 'HONK_HORN': {
        this.audio.unlock();
        this.audio.playHorn(this.player.activeVehicle?.type ?? null);
        return;
      }
      case 'FLIP_VEHICLE': {
        if (this.player.activeVehicle) {
          this.player.activeVehicle.recoverUpright();
          store.showToast('Vehicle recovered');
        }
        return;
      }
      case 'TOGGLE_SUNGLASSES': {
        const next = cmd.wearing ?? !this.player.wearingSunglasses;
        this.player.setWearingSunglasses(next);
        store.showToast(next ? 'Wayfarers: ON' : 'Wayfarers: Tucked on shirt');
        this.syncUIState();
        return;
      }
      case 'IMPORT_SNAPSHOT': {
        this.applySnapshot(cmd.snapshot);
        store.showToast(`Loaded "${cmd.snapshot.name}"`);
        this.syncUIState();
        return;
      }
      case 'RESET_WORLD': {
        while (this.vehicles.length > 0) {
          const v = this.vehicles.pop();
          if (this.player.activeVehicle === v) this.player.exitVehicle();
          v?.dispose();
        }
        this.spawnInitialVehicles();
        this.applyWeatherPreset('sunset', 0);
        this.player.teleport(
          new THREE.Vector3(
            this.layout.playerSpawn.position.x,
            this.layout.playerSpawn.position.y,
            this.layout.playerSpawn.position.z,
          ),
          this.layout.playerSpawn.yaw,
        );
        store.showToast('World reset to Roxas Baywalk Sunset');
        this.syncUIState();
        return;
      }
    }
  };

  exportSnapshot(): WorldSnapshot {
    return {
      version: 1,
      name: 'Maynila Custom World',
      seed: this.layout.seed,
      savedAt: new Date().toISOString(),
      timeOfDay: this.timeOfDay,
      weather: this.weather,
      rainIntensity: this.rainIntensity,
      playerPosition: {
        x: Number(this.player.position.x.toFixed(2)),
        y: Number(this.player.position.y.toFixed(2)),
        z: Number(this.player.position.z.toFixed(2)),
      },
      playerYaw: Number(this.player.yaw.toFixed(3)),
      spawnedVehicles: this.vehicles.map((v) => {
        const p = v.getPosition();
        return {
          id: v.id,
          type: v.type,
          label: v.label,
          position: {
            x: Number(p.x.toFixed(2)),
            y: Number(p.y.toFixed(2)),
            z: Number(p.z.toFixed(2)),
          },
          yaw: Number(v.getYaw().toFixed(3)),
          colorIndex: v.colorIndex,
        };
      }),
    };
  }

  private applySnapshot(snap: WorldSnapshot): void {
    this.player.exitVehicle();
    while (this.vehicles.length > 0) {
      const v = this.vehicles.pop();
      v?.dispose();
    }
    this.timeOfDay = snap.timeOfDay;
    this.weather = snap.weather;
    this.rainIntensity = snap.rainIntensity;
    for (const s of snap.spawnedVehicles) {
      this.spawnVehicle(s.type, s.position, s.yaw, s.id, s.label, s.colorIndex);
    }
    this.player.teleport(
      new THREE.Vector3(snap.playerPosition.x, snap.playerPosition.y + 0.5, snap.playerPosition.z),
      snap.playerYaw,
    );
  }

  private loop = (now: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const rawDt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;
    this.elapsed += rawDt;

    this.fpsAccum += rawDt;
    this.fpsFrames++;
    if (this.fpsAccum >= 0.4) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    // Update atmosphere & shader uniforms every frame
    const focusTarget = this.gameMode === 'studio' ? this.camera.position : this.player.position;
    const atmo = this.atmosphere.update(
      rawDt,
      this.timeOfDay,
      this.weather,
      this.rainIntensity,
      focusTarget,
      this.camera.position,
    );

    if (this.atmosphere.thunderPulse) {
      this.audio.playThunder();
    }

    this.materials.updateUniforms({
      time: this.elapsed,
      rainIntensity: atmo.rainIntensity,
      nightFactor: atmo.nightFactor,
      sunDir: new THREE.Vector3(atmo.sunDirection.x, atmo.sunDirection.y, atmo.sunDirection.z),
      sunColor: new THREE.Color(atmo.sunColor),
    });

    // Fixed-timestep physics & gameplay update
    this.accumulator += rawDt;
    while (this.accumulator >= FIXED_DT) {
      this.accumulator -= FIXED_DT;

      if (!this.simPaused) {
        for (const v of this.vehicles) {
          if (v !== this.player.activeVehicle) {
            v.stepPhysics(FIXED_DT, { throttle: 0, steer: 0, handbrake: false }, false, atmo.nightFactor);
          }
        }
        const playerResult = this.player.update(
          FIXED_DT,
          this.input,
          this.camera,
          this.vehicles,
          this.gameMode,
          false,
        );
        if (playerResult.enteredOrExited === 'enter') {
          this.audio.unlock();
          useGameStore.getState().showToast(`Driving ${this.player.activeVehicle?.label ?? 'Vehicle'}`);
        }
        this.world.step();
        this.traffic.update(FIXED_DT, this.player.position, atmo.nightFactor);
        this.city.update(FIXED_DT, atmo.nightFactor);
      } else {
        this.player.update(FIXED_DT, this.input, this.camera, this.vehicles, this.gameMode, true);
      }

      this.input.endFrame();
    }

    this.audio.update({
      inVehicle: Boolean(this.player.activeVehicle),
      vehicleType: this.player.activeVehicle?.type ?? null,
      speedKmh: this.player.activeVehicle?.getSpeedKmh() ?? 0,
      rainIntensity: atmo.rainIntensity,
      distanceToShore: Math.max(0, this.player.position.x - this.layout.shoreX),
    });

    this.renderer.render(this.scene, this.camera);

    // Throttled HUD state sync (~15 Hz)
    this.uiSyncAccum += rawDt;
    if (this.uiSyncAccum >= 0.065) {
      this.uiSyncAccum = 0;
      this.syncUIState();
    }
  };

  private syncUIState(): void {
    const active = this.player.activeVehicle;
    const entities: EntitySummary[] = this.vehicles.map((v) => {
      const p = v.getPosition();
      return {
        id: v.id,
        kind: 'vehicle',
        type: v.type,
        label: v.label,
        position: { x: p.x, y: p.y, z: p.z },
        yaw: v.getYaw(),
        isHero: v.isHero,
        isActive: v === active,
      };
    });

    const vehicleBlips: MinimapBlip[] = this.vehicles.map((v) => {
      const p = v.getPosition();
      return {
        id: v.id,
        x: p.x,
        z: p.z,
        yaw: v.getYaw(),
        kind: 'vehicle',
        vehicleType: v.type,
        color: v.type === 'jeepney' ? '#fb923c' : v.type === 'tricycle' ? '#38bdf8' : '#f43f5e',
        label: v.label,
      };
    });

    useGameStore.getState().updateFromEngine({
      fps: this.currentFps,
      rendererBackend: this.rendererBackend,
      gameMode: this.gameMode,
      simPaused: this.simPaused,
      timeOfDay: this.timeOfDay,
      weather: this.weather,
      rainIntensity: this.rainIntensity,
      district: getDistrictAt(this.player.position.x, this.player.position.z),
      speedKmh: active ? Math.round(active.getSpeedKmh()) : 0,
      inVehicle: Boolean(active),
      activeVehicleId: active?.id ?? null,
      activeVehicleType: active?.type ?? null,
      activeVehicleLabel: active?.label ?? null,
      nearbyVehicleLabel: this.player.nearbyVehicle?.label ?? null,
      isVehicleFlipped: active?.isFlipped() ?? false,
      cameraPreset: this.player.cameraPreset,
      wearingSunglasses: this.player.wearingSunglasses,
      playerPos: {
        x: this.player.position.x,
        y: this.player.position.y,
        z: this.player.position.z,
      },
      playerYaw: this.player.yaw,
      vehicleBlips,
      trafficBlips: this.traffic.getBlips(),
      entities,
    });
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    this.resizeObserver?.disconnect();
    window.removeEventListener('resize', this.handleResize);
    commandBus.setHandler(null);
    useGameStore.getState().setSnapshotGetter(null);
    this.input?.dispose();
    this.player?.dispose();
    this.audio.dispose();
    this.traffic?.dispose();
    for (const v of this.vehicles) v.dispose();
    this.city?.dispose();
    this.atmosphere?.dispose();
    this.materials?.dispose();
    this.textures?.dispose();
    this.renderer?.dispose();
  }
}
