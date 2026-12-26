import * as THREE from 'three';
import { PostProcessing, WebGPURenderer } from 'three/webgpu';
import {
  Fn,
  If,
  blendColor,
  clamp,
  convertToTexture,
  dot,
  float,
  fract,
  length,
  max,
  metalness,
  min,
  mix,
  mrt,
  normalView,
  output,
  pass,
  pow,
  renderOutput,
  roughness,
  rtt,
  screenCoordinate,
  screenSize,
  screenUV,
  select,
  smoothstep,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { denoise } from 'three/addons/tsl/display/DenoiseNode.js';
import { ssr } from 'three/addons/tsl/display/SSRNode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { fxaa } from 'three/addons/tsl/display/FXAANode.js';
import { dof } from 'three/addons/tsl/display/DepthOfFieldNode.js';
import RAPIER from '@dimforge/rapier3d-compat';
import { AudioEngine } from '@/audio/AudioEngine';
import { InputManager } from './InputManager';
import {
  DEFAULT_PHOTO_MODE,
  GRAPHICS_PRESETS,
  loadGraphicsSettings,
  sanitizeGraphicsSettings,
  saveGraphicsSettings,
  type EngineCommand,
  type EntitySummary,
  type GameMode,
  type GraphicsSettings,
  type MinimapBlip,
  type PhotoFilter,
  type PhotoModeState,
  type RendererBackend,
  type VehicleType,
  type WeatherPreset,
  type WorldSnapshot,
  VEHICLE_LABELS,
} from './types';
import { AtmosphereSystem } from '@/rendering/AtmosphereSystem';
import { ShadowCascadeSystem } from '@/rendering/ShadowCascadeSystem';
import { StreetLightPool } from '@/rendering/StreetLightPool';
import { createProceduralTexturePack, type ProceduralTexturePack } from '@/rendering/proceduralTextures';
import { createMaterialRegistry, type MaterialRegistry } from '@/rendering/tslMaterials';
import { buildCity, type BuiltCity } from '@/world/CityBuilder';
import { generateCityLayout, getDistrictAt, type CityLayout } from '@/world/CityLayout';
import { DrivableVehicle } from '@/gameplay/VehicleController';
import { PlayerController } from '@/gameplay/PlayerController';
import { TrafficSystem } from '@/gameplay/TrafficSystem';
import { PedestrianSystem } from '@/gameplay/PedestrianSystem';
import { DestructiblePropsSystem } from '@/gameplay/DestructiblePropsSystem';
import { WantedSystem } from '@/gameplay/WantedSystem';
import { MissionSystem } from '@/gameplay/MissionSystem';
import { RaceSystem } from '@/gameplay/RaceSystem';
import { AchievementSystem } from '@/gameplay/AchievementSystem';
import { BoatController, DEFAULT_BOAT_SPECS } from '@/gameplay/BoatController';
import { SurfaceFxSystem } from '@/gameplay/SurfaceFxSystem';
import { AmbientPropsSystem } from '@/gameplay/AmbientPropsSystem';
import { CoastalLifeSystem } from '@/gameplay/CoastalLifeSystem';
import { computeRepairCost, findNearbyRepairBay } from '@/gameplay/VehicleDamage';
import {
  getFinishOption,
  getPaintOption,
  getUnderglowOption,
  loadGarageState,
  resetVehicleCustom,
  setVehicleFinish,
  setVehiclePaint,
  setVehicleUnderglow,
  TUNING_UPGRADE_COSTS,
  upgradeVehicleTuning,
  type GarageState,
} from '@/gameplay/GarageSystem';
import { StuntComboSystem } from '@/gameplay/StuntComboSystem';
import { CollectibleSystem } from '@/gameplay/CollectibleSystem';
import { CelebrationFxSystem } from '@/gameplay/CelebrationFxSystem';
import { SpeedCameraSystem } from '@/gameplay/SpeedCameraSystem';
import { commandBus, useGameStore } from '@/state/gameStore';

const FIXED_DT = 1 / 60;
const WEATHER_ORDER: WeatherPreset[] = ['sunny', 'sunset', 'monsoon', 'night_neon'];

type AnyRenderer = WebGPURenderer | THREE.WebGLRenderer;

export class MaynilaEngine {
  private readonly canvas: HTMLCanvasElement;
  private renderer!: AnyRenderer;
  private rendererBackend: RendererBackend = 'webgpu';
  private graphics: GraphicsSettings = loadGraphicsSettings();
  private postProcessing: PostProcessing | null = null;
  private postDisposables: Array<{ dispose?: () => void }> = [];
  private postDenoiseRtt: {
    setSize: (width: number | null, height: number | null) => void;
    renderTarget?: { dispose?: () => void } | null;
    dispose?: () => void;
  } | null = null;
  private readonly tmpDrawingSize = new THREE.Vector2();
  private lastResizeW = 0;
  private lastResizeH = 0;
  private lastResizeDpr = 0;
  private postStructKey = '';
  private postBloomStrength: { value: number } | null = null;
  private postSsrOpacity: { value: number } | null = null;
  private postNightUniform: { value: number } | null = null;
  private postRainUniform: { value: number } | null = null;
  private postSunsetUniform: { value: number } | null = null;
  private postSpeedBlurUniform: { value: number } | null = null;
  private postDofFocusUniform: { value: number } | null = null;
  private postDofApertureUniform: { value: number } | null = null;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private world!: RAPIER.World;
  private textures!: ProceduralTexturePack;
  private materials!: MaterialRegistry;
  private atmosphere!: AtmosphereSystem;
  private shadowCascades!: ShadowCascadeSystem;
  private streetLights!: StreetLightPool;
  private layout!: CityLayout;
  private city!: BuiltCity;
  private player!: PlayerController;
  private traffic!: TrafficSystem;
  private pedestrians!: PedestrianSystem;
  private props!: DestructiblePropsSystem;
  private wanted!: WantedSystem;
  private missions!: MissionSystem;
  private races!: RaceSystem;
  private achievements!: AchievementSystem;
  private boats!: BoatController;
  private surfaceFx!: SurfaceFxSystem;
  private ambientProps!: AmbientPropsSystem;
  private coastalLife!: CoastalLifeSystem;
  private stunts!: StuntComboSystem;
  private collectibles!: CollectibleSystem;
  private celebrationFx!: CelebrationFxSystem;
  private speedTraps!: SpeedCameraSystem;
  private garage: GarageState = loadGarageState();
  private input!: InputManager;
  private audio = new AudioEngine();
  private vehicles: DrivableVehicle[] = [];
  private activeBoatId: string | null = null;
  private boatOrbitYaw = 0;
  private readonly boatCamPos = new THREE.Vector3();
  private readonly boatCamLook = new THREE.Vector3();
  private readonly tmpBoatTargetPos = new THREE.Vector3();
  private readonly tmpBoatTargetLook = new THREE.Vector3();
  private readonly tmpCloudOffset = { x: 0, z: 0 };
  private wantedGroup: THREE.Object3D | null = null;
  private missionGroup: THREE.Object3D | null = null;
  private readonly normalizedGeometries = new WeakSet<THREE.BufferGeometry>();
  private maxWantedStarsSeen = 0;
  private hasCustomGarage = false;
  private hasTakenPhoto = false;
  private hasBoardedBoat = false;
  private hasDrivenNight = false;
  private totalRaceWins = 0;
  private achAccum = 0;
  private skidAccum = 0;
  private driftPuffAccum = 0;
  private hoodSteamAccum = 0;
  private readonly tmpSunDir = new THREE.Vector3();
  private readonly tmpSunColor = new THREE.Color();
  private readonly prevPlayerPos = new THREE.Vector3();
  private hasPrevPlayerPos = false;

  private photoMode: PhotoModeState = { ...DEFAULT_PHOTO_MODE };
  private prevPhotoGameMode: GameMode = 'play';
  private prevPhotoSimPaused = false;
  private prevPhotoFov = 50;
  private prevPhotoStudioOpen = false;
  private pendingScreenshot = false;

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
    this.graphics = loadGraphicsSettings();
    const initialPixelRatio = THREE.MathUtils.clamp(
      Math.min(window.devicePixelRatio || 1, 2) * this.graphics.renderScale,
      0.5,
      2.0,
    );
    let useNodeMaterials = false;

    // Modern Three.js WebGPURenderer (built-in WGSL + WebGL2 fallback)
    try {
      const wgpu = new WebGPURenderer({
        canvas: this.canvas,
        antialias: true,
        powerPreference: 'high-performance',
      });
      wgpu.setPixelRatio(initialPixelRatio);
      wgpu.setSize(window.innerWidth, window.innerHeight, false);
      wgpu.shadowMap.enabled = true;
      wgpu.shadowMap.type = THREE.PCFSoftShadowMap;
      wgpu.toneMapping = THREE.ACESFilmicToneMapping;
      wgpu.toneMappingExposure = 1.12;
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
      gl.setPixelRatio(initialPixelRatio);
      gl.setSize(window.innerWidth, window.innerHeight, false);
      gl.shadowMap.enabled = true;
      gl.shadowMap.type = THREE.PCFSoftShadowMap;
      gl.toneMapping = THREE.ACESFilmicToneMapping;
      gl.toneMappingExposure = 1.12;
      this.rendererBackend = gl.capabilities.isWebGL2 ? 'webgl2' : 'webgl';
      this.renderer = gl;
      useNodeMaterials = false;
    }

    if (this.disposed) return;

    store.updateFromEngine({ loadingStage: 'Generating Manila Bay & Philippine districts...' });
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      50,
      Math.max(1, window.innerWidth) / Math.max(1, window.innerHeight),
      0.25,
      1400,
    );

    this.world = new RAPIER.World({ x: 0, y: -15.5, z: 0 });
    this.textures = createProceduralTexturePack();
    this.materials = createMaterialRegistry(this.textures, useNodeMaterials);
    this.atmosphere = new AtmosphereSystem(this.scene, this.renderer);
    this.shadowCascades = new ShadowCascadeSystem(this.scene, this.graphics);
    this.atmosphere.setExternalShadowCascades(true);
    this.atmosphere.setLensFlareEnabled(this.graphics.lensFlareEnabled);

    this.layout = generateCityLayout(2026);
    this.city = buildCity(this.layout, this.world, this.materials, this.textures);
    this.scene.add(this.city.group);
    this.streetLights = new StreetLightPool(
      this.scene,
      this.layout.streetLamps,
      this.graphics.streetLightPoolSize,
    );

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
    this.pedestrians = new PedestrianSystem(this.scene, this.layout, 36);
    this.props = new DestructiblePropsSystem(this.scene, this.layout);
    const beforeWantedCount = this.scene.children.length;
    this.wanted = new WantedSystem(this.scene, this.textures);
    this.wantedGroup =
      this.scene.children.length > beforeWantedCount
        ? this.scene.children[this.scene.children.length - 1]
        : null;
    this.missions = new MissionSystem(this.scene);
    this.missionGroup = this.scene.getObjectByName('mission-beacons') ?? null;
    this.races = new RaceSystem(this.scene, this.textures);
    const raceRoot = this.scene.getObjectByName('race-system-root');
    if (raceRoot) this.ensureObjectNormals(raceRoot);
    this.achievements = new AchievementSystem();
    this.hasCustomGarage = this.checkHasCustomGarage();
    this.totalRaceWins = this.races.getSummaries().reduce((s, r) => s + r.wins, 0);
    this.boats = new BoatController(this.scene, DEFAULT_BOAT_SPECS);
    this.surfaceFx = new SurfaceFxSystem(this.scene);
    this.ambientProps = new AmbientPropsSystem(this.scene, this.layout);
    this.coastalLife = new CoastalLifeSystem(this.scene);
    this.stunts = new StuntComboSystem(this.scene);
    this.collectibles = new CollectibleSystem(this.scene);
    this.celebrationFx = new CelebrationFxSystem(this.scene);
    this.speedTraps = new SpeedCameraSystem(this.scene);
    this.applyEntityGraphicsSettings();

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
      onAddWantedStar: () => {
        const cur = this.wanted.getState().stars;
        const next = Math.min(5, cur + 1) as 0 | 1 | 2 | 3 | 4 | 5;
        commandBus.dispatch({ type: 'SET_WANTED_LEVEL', stars: next });
      },
      onClearWanted: () => commandBus.dispatch({ type: 'CLEAR_WANTED' }),
      onCycleRadio: () => commandBus.dispatch({ type: 'CYCLE_RADIO_STATION', dir: 1 }),
      onTogglePhotoMode: () =>
        commandBus.dispatch({ type: 'SET_PHOTO_MODE', active: !this.photoMode.active }),
      onEscape: () => {
        if (this.photoMode.active) {
          commandBus.dispatch({ type: 'SET_PHOTO_MODE', active: false });
        }
      },
    });

    // Launch Frame 1 seated directly behind the wheel of hero Coastal GT on Roxas Baywalk Blvd!
    this.seatPlayerInHeroVehicle();
    this.prevPlayerPos.copy(this.player.position);
    this.hasPrevPlayerPos = true;

    // Ensure every geometry in the scene (including shared THREE.Sprite & LineSegments) has a normal attribute
    // so WebGPU MRT normalView never emits missing-normal console warnings!
    this.ensureSceneGeometryNormals();

    // Wire WebGPU PostProcessing pipeline (GTAO + Denoise -> SSR -> HDR Bloom -> Filmic Grade -> FXAA)
    this.setupPostProcessing();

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
        postProcessingActive: Boolean(this.postProcessing),
        gameMode: this.gameMode,
        timeOfDay: this.timeOfDay,
        weather: this.weather,
        rainIntensity: this.rainIntensity,
        graphics: { ...this.graphics },
        playerPos: {
          x: this.player.position.x,
          y: this.player.position.y,
          z: this.player.position.z,
        },
        inVehicle: Boolean(this.player.activeVehicle),
        activeVehicleType: this.player.activeVehicle?.type ?? null,
        speedKmh: this.player.activeVehicle?.getSpeedKmh() ?? (this.activeBoatId ? (this.boats.getBoatById(this.activeBoatId)?.speedKmh ?? 0) : 0),
        vehicleCount: this.vehicles.length,
        vehicleIntegrity: this.player.activeVehicle ? Math.round(this.player.activeVehicle.getIntegrity()) : 100,
        damageStage: this.player.activeVehicle ? this.player.activeVehicle.getDamageStage() : 'pristine',
        inBoat: Boolean(this.activeBoatId),
        activeBoatLabel: this.activeBoatId ? (this.boats.getBoatById(this.activeBoatId)?.label ?? null) : null,
        nearbyBoatLabel:
          !this.activeBoatId && !this.player.activeVehicle
            ? (this.boats.findNearestBoat(this.player.position, 9.0)?.label ?? null)
            : null,
        nearRepairBay: Boolean(
          this.player.activeVehicle &&
            findNearbyRepairBay({ x: this.player.position.x, z: this.player.position.z }),
        ),
        repairCostPhp: computeRepairCost(
          this.missions.getProgress().cashPhp,
          this.player.activeVehicle ? this.player.activeVehicle.getIntegrity() : 100,
        ).costPhp,
        boatBlips: this.boats.getBlips(),
        repairBayBlips: this.ambientProps.getRepairBayBlips(),
        garage: this.garage,
        stuntCombo: this.stunts.getComboState(),
        stuntStats: this.stunts.getStats(),
        district: getDistrictAt(
          this.player.position.x,
          this.player.position.z,
          this.player.position.y,
        ),
        wanted: this.wanted.getState(),
        mission: this.missions.getState(),
        race: this.races.getState(),
        achievementsUnlocked: this.achievements.getUnlockedCount(),
        progress: this.missions.getProgress(),
        radio: this.audio.getRadioState(),
        photoMode: { ...this.photoMode },
        propsBroken: this.props.getBrokenCount(),
        pedestrianCount: this.pedestrians.getCount(),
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
      getPerfStats: () => {
        const info = this.renderer.info as
          | {
              render?: { drawCalls?: number; calls?: number; triangles?: number };
              memory?: { geometries?: number; textures?: number };
            }
          | undefined;
        const render = info?.render;
        const memory = info?.memory;
        return {
          fps: this.currentFps,
          backend: this.rendererBackend,
          drawCalls: render?.drawCalls ?? render?.calls ?? 0,
          triangles: render?.triangles ?? 0,
          geometries: memory?.geometries ?? 0,
          textures: memory?.textures ?? 0,
        };
      },
      layout: this.layout,
    };

    // Initial atmosphere, CSM cascades, streetlamp pool & shader pass so frame 1 is photorealistic immediately
    const initialAtmo = this.atmosphere.update(
      0,
      this.timeOfDay,
      this.weather,
      this.rainIntensity,
      this.player.position,
      this.camera.position,
      this.camera,
    );
    this.shadowCascades.update(
      this.player.position,
      this.atmosphere.getSunLightDirection(),
      this.atmosphere.getSunColor(),
      this.atmosphere.getSunIntensity(),
    );
    this.streetLights.update(
      this.player.position,
      initialAtmo.nightFactor,
      initialAtmo.rainIntensity,
      0,
    );
    const initialCloud = this.atmosphere.getCloudShadowParams();
    this.materials.updateUniforms({
      time: 0,
      rainIntensity: initialAtmo.rainIntensity,
      nightFactor: initialAtmo.nightFactor,
      sunDir: this.tmpSunDir.set(
        initialAtmo.sunDirection.x,
        initialAtmo.sunDirection.y,
        initialAtmo.sunDirection.z,
      ),
      sunColor: this.tmpSunColor.set(initialAtmo.sunColor),
      cloudShadowsEnabled: this.graphics.cloudShadowsEnabled,
      cloudOffset: { x: initialCloud.offsetX, z: initialCloud.offsetZ },
      cloudShadowStrength: initialCloud.strength,
    });

    useGameStore.getState().updateFromEngine({
      initialized: true,
      loadingStage: 'Ready',
      rendererBackend: this.rendererBackend,
      timeOfDay: this.timeOfDay,
      weather: this.weather,
      rainIntensity: this.rainIntensity,
      graphics: { ...this.graphics },
    });
    this.syncUIState();

    this.lastFrameTime = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  private seatPlayerInHeroVehicle(): void {
    const heroGT = this.vehicles.find((v) => v.id === 'hero-sportscar') ?? this.vehicles[0];
    if (!heroGT) return;
    this.player.enterVehicle(heroGT);
    // Snap chase camera directly behind hero Coastal GT before Frame 1 renders
    this.player.update(FIXED_DT, this.input, this.camera, this.vehicles, this.gameMode, true);
  }

  private boardBoat(boatId?: string): boolean {
    const targetId = boatId ?? DEFAULT_BOAT_SPECS[0]?.id;
    let snap = targetId ? this.boats.getBoatById(targetId) : null;
    if (!snap && DEFAULT_BOAT_SPECS[0]) {
      snap = this.boats.getBoatById(DEFAULT_BOAT_SPECS[0].id);
    }
    if (!snap) return false;

    if (this.player.activeVehicle) {
      this.player.exitVehicle();
    }
    this.activeBoatId = snap.id;
    this.hasBoardedBoat = true;
    this.boatOrbitYaw = snap.yaw;
    this.player.mesh.visible = false;
    this.player.setContactShadowVisible(false);
    this.player.position.set(snap.x, snap.y, snap.z);
    this.player.yaw = snap.yaw;

    const backX = Math.sin(snap.yaw) * 11.5;
    const backZ = Math.cos(snap.yaw) * 11.5;
    const lookX = Math.sin(snap.yaw) * 3.5;
    const lookZ = Math.cos(snap.yaw) * 3.5;
    this.boatCamPos.set(snap.x - backX, snap.y + 4.4, snap.z - backZ);
    this.boatCamLook.set(snap.x + lookX, snap.y + 1.1, snap.z + lookZ);
    if (!this.photoMode.active && this.gameMode === 'play') {
      this.camera.position.copy(this.boatCamPos);
      this.camera.lookAt(this.boatCamLook);
    }
    return true;
  }

  private exitActiveBoat(toast = true): void {
    if (!this.activeBoatId) return;
    const exitPos = this.boats.getExitPosition(this.activeBoatId);
    this.activeBoatId = null;
    this.player.mesh.visible = true;
    this.player.setContactShadowVisible(this.graphics.contactShadows);
    if (exitPos) {
      this.player.teleport(new THREE.Vector3(exitPos.x, exitPos.y, exitPos.z));
    }
    if (toast) {
      useGameStore.getState().showToast('Stepped ashore');
    }
  }

  private checkHasCustomGarage(): boolean {
    for (const entry of Object.values(this.garage.byType)) {
      if (
        entry.look.paintId !== 'stock' ||
        entry.look.finish !== 'gloss' ||
        entry.look.underglow !== 'off' ||
        entry.tuning.engineLevel > 1 ||
        entry.tuning.gripLevel > 1 ||
        entry.tuning.boostLevel > 1
      ) {
        return true;
      }
    }
    return false;
  }

  private ensureObjectNormals(root: THREE.Object3D): void {
    root.traverse((obj) => {
      const geom = (obj as { geometry?: THREE.BufferGeometry }).geometry;
      if (!geom || !geom.isBufferGeometry || this.normalizedGeometries.has(geom)) return;
      this.normalizedGeometries.add(geom);
      if (!geom.hasAttribute('normal')) {
        const pos = geom.getAttribute('position');
        if (pos && pos.count > 0) {
          const normals = new Float32Array(pos.count * 3);
          for (let i = 0; i < pos.count; i++) {
            normals[i * 3 + 1] = 1;
          }
          geom.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
        }
      }
    });
  }

  private ensureSceneGeometryNormals(): void {
    this.ensureObjectNormals(this.scene);
  }

  private applyRenderScale(): void {
    const baseDpr = Math.min(window.devicePixelRatio || 1, 2);
    const scaled = THREE.MathUtils.clamp(baseDpr * this.graphics.renderScale, 0.5, 2.0);
    this.renderer.setPixelRatio(scaled);
  }

  private applyEntityGraphicsSettings(): void {
    for (const v of this.vehicles) {
      v.setHeadlightShadowsEnabled?.(this.graphics.headlightShadows);
      v.setContactShadowVisible?.(this.graphics.contactShadows);
    }
    this.traffic?.setContactShadowsVisible?.(this.graphics.contactShadows);
    this.pedestrians?.setContactShadowsVisible?.(this.graphics.contactShadows);
    this.wanted?.setContactShadowsVisible?.(this.graphics.contactShadows);
    this.player?.setContactShadowVisible?.(this.graphics.contactShadows);
  }

  private getPostStructureKey(g: GraphicsSettings): string {
    const effectiveDof = this.photoMode.active ? this.photoMode.dofEnabled : g.dofEnabled;
    return `${g.gtaoEnabled ? 1 : 0}|${g.ssrEnabled ? 1 : 0}|${g.antiAliasing}|${effectiveDof ? 1 : 0}|${g.motionBlurEnabled ? 1 : 0}`;
  }

  private applyGraphicsSettings(nextRaw: Partial<GraphicsSettings>, isFullPreset: boolean): void {
    const prev = this.graphics;
    const next = sanitizeGraphicsSettings(isFullPreset ? nextRaw : { ...prev, ...nextRaw });
    this.graphics = next;
    saveGraphicsSettings(next);
    useGameStore.getState().updateFromEngine({ graphics: { ...next } });

    if (Math.abs(next.renderScale - prev.renderScale) > 1e-4) {
      this.applyRenderScale();
      this.handleResize();
    }

    this.shadowCascades?.applySettings(next);
    this.streetLights?.setPoolSize(next.streetLightPoolSize);
    this.atmosphere?.setLensFlareEnabled(next.lensFlareEnabled);
    this.applyEntityGraphicsSettings();

    const nextStructKey = this.getPostStructureKey(next);
    if (nextStructKey !== this.postStructKey) {
      this.setupPostProcessing();
    } else {
      if (this.postDofFocusUniform) {
        this.postDofFocusUniform.value = next.dofFocusDistance;
      }
      if (this.postSpeedBlurUniform && !next.motionBlurEnabled) {
        this.postSpeedBlurUniform.value = 0;
      }
    }
  }

  private disposePostProcessing(): void {
    if (this.postProcessing) {
      this.postProcessing.dispose();
      this.postProcessing = null;
    }
    if (this.postDenoiseRtt) {
      try {
        this.postDenoiseRtt.renderTarget?.dispose?.();
      } catch {
        // ignore partial disposal
      }
      this.postDenoiseRtt = null;
    }
    for (const item of this.postDisposables) {
      try {
        item.dispose?.();
      } catch {
        // ignore partial disposal
      }
    }
    this.postDisposables.length = 0;
    this.postBloomStrength = null;
    this.postSsrOpacity = null;
    this.postNightUniform = null;
    this.postRainUniform = null;
    this.postSunsetUniform = null;
    this.postSpeedBlurUniform = null;
    this.postDofFocusUniform = null;
    this.postDofApertureUniform = null;
    this.postStructKey = '';
  }

  private setupPostProcessing(): void {
    this.disposePostProcessing();

    if (!(this.renderer instanceof WebGPURenderer) || this.rendererBackend !== 'webgpu') {
      return;
    }

    try {
      const g = this.graphics;
      const post = new PostProcessing(this.renderer);

      const scenePass = pass(this.scene, this.camera);
      this.postDisposables.push(scenePass as unknown as { dispose?: () => void });

      // Configure minimal MRT needed for active effects so Low/Medium presets avoid unused MRT bandwidth
      if (g.ssrEnabled) {
        // Non-PBR materials (sky dome, sun, sprites, rain) have roughness === 0 -> skipped by SSR!
        // Deadzone tiny barely-visible sheen (< 0.08) to exact 0.0 so SSRNode hits its early
        // metalness.equal(0.0).discard() and skips its pixel-by-pixel raymarch completely.
        // Glossy wet asphalt puddles, ocean, clearcoat car paint, and CBD glass reflect crisply!
        const isPbrSurface = smoothstep(float(0.004), float(0.012), roughness);
        const smoothDielectric = smoothstep(float(0.26), float(0.04), roughness)
          .mul(isPbrSurface)
          .mul(0.84);
        const metallicReflect = metalness.mul(smoothstep(float(0.52), float(0.05), roughness));
        const rawSsrReflectivity = max(metallicReflect, smoothDielectric);
        const ssrReflectivity = select(
          rawSsrReflectivity.greaterThan(0.08),
          rawSsrReflectivity,
          float(0.0),
        );

        scenePass.setMRT(
          mrt({
            output,
            normal: normalView,
            metalness: ssrReflectivity,
            roughness,
          }),
        );
      } else if (g.gtaoEnabled) {
        scenePass.setMRT(
          mrt({
            output,
            normal: normalView,
          }),
        );
      }

      const scenePassColor = scenePass.getTextureNode('output');
      const scenePassDepth = scenePass.getTextureNode('depth');

      // 1. Optional GTAO + Half-Res Edge-Preserving Denoise
      // DenoiseNode has no internal RenderTarget, so wrapping it in a half-res RTT cuts its
      // 16-tap bilateral loop (48 texture fetches + 16 matrix transforms) by 4x with zero visible softness!
      let colorAfterAO: ReturnType<typeof vec4> | typeof scenePassColor = scenePassColor;
      if (g.gtaoEnabled) {
        const scenePassNormal = scenePass.getTextureNode('normal');
        const aoPass = ao(scenePassDepth, scenePassNormal, this.camera);
        aoPass.resolutionScale = 0.5;
        aoPass.radius.value = 0.65;
        aoPass.thickness.value = 1.25;
        aoPass.distanceExponent.value = 1.4;
        aoPass.scale.value = 1.12;
        // In three@0.176.0 GTAONode, samples=6 yields 3 directions x 3 steps (18 depth fetches vs 24 at samples=8)
        aoPass.samples.value = 6;

        const denoisePass = denoise(
          aoPass.getTextureNode(),
          scenePassDepth,
          scenePassNormal,
          this.camera,
        );
        denoisePass.radius.value = 4.0;
        denoisePass.lumaPhi.value = 5.0;
        denoisePass.depthPhi.value = 5.0;
        denoisePass.normalPhi.value = 5.0;

        this.renderer.getDrawingBufferSize(this.tmpDrawingSize);
        const halfW = Math.max(1, Math.round(this.tmpDrawingSize.x * 0.5));
        const halfH = Math.max(1, Math.round(this.tmpDrawingSize.y * 0.5));
        const denoiseRtt = rtt(denoisePass, halfW, halfH, { type: THREE.UnsignedByteType });
        this.postDenoiseRtt = denoiseRtt as unknown as {
          setSize: (width: number | null, height: number | null) => void;
          renderTarget?: { dispose?: () => void } | null;
          dispose?: () => void;
        };

        this.postDisposables.push(
          aoPass as unknown as { dispose?: () => void },
          denoisePass as unknown as { dispose?: () => void },
          denoiseRtt as unknown as { dispose?: () => void },
        );

        const aoFactor = mix(float(0.36), float(1.0), clamp(denoiseRtt.r, float(0), float(1)));
        colorAfterAO = vec4(scenePassColor.rgb.mul(aoFactor), float(1.0));
      }

      // 2. Optional Live Screen-Space Reflections (wet monsoon puddles, ocean, car clearcoat, CBD glass)
      // In three@0.176.0 SSRNode, _maxStep = sqrt(w^2 + h^2) scaled by resolutionScale.
      // 0.4x resolution + maxDistance=16 cuts raymarch cost ~66% vs 0.5x/24 while staying crisp on cars & water.
      let colorAfterSSR: ReturnType<typeof vec4> | typeof scenePassColor | ReturnType<typeof blendColor> =
        colorAfterAO;
      let ssrOpacityRef: { value: number } | null = null;
      if (g.ssrEnabled) {
        const scenePassNormal = scenePass.getTextureNode('normal');
        const scenePassMetalness = scenePass.getTextureNode('metalness');
        const ssrPass = ssr(
          scenePassColor,
          scenePassDepth,
          scenePassNormal,
          scenePassMetalness,
          this.camera,
        );
        ssrPass.resolutionScale = 0.4;
        ssrPass.maxDistance.value = 16;
        ssrPass.thickness.value = 0.42;
        ssrPass.opacity.value = 0.72;
        this.postDisposables.push(ssrPass as unknown as { dispose?: () => void });
        ssrOpacityRef = ssrPass.opacity;
        colorAfterSSR = blendColor(colorAfterAO, ssrPass);
      }

      // 3. Subtle HDR Bloom (headlights, billboards, neon windows, streetlamps, Manila Bay sun glitter)
      // Hue-preserving HDR peak clamp prevents extreme GGX clearcoat/glass sun specular fireflies from
      // exploding into a blinding halo while keeping headlights, neon, and sunset sky glow lush!
      const safeBloomRgb = max(colorAfterSSR.rgb, vec3(0.0));
      const hdrPeak = max(safeBloomRgb.r, max(safeBloomRgb.g, safeBloomRgb.b));
      const clampedPeak = min(hdrPeak, float(2.25));
      const bloomInputRgb = safeBloomRgb.mul(clampedPeak.div(max(hdrPeak, float(0.0001))));
      const bloomPass = bloom(
        vec4(bloomInputRgb, float(1.0)),
        Math.max(0, g.bloomStrength * 0.45),
        0.42,
        1.05,
      );
      bloomPass.smoothWidth.value = 0.26;
      this.postDisposables.push(bloomPass as unknown as { dispose?: () => void });
      let hdrNode: ReturnType<typeof vec4> | ReturnType<typeof dof> = vec4(
        colorAfterSSR.rgb.add(bloomPass.rgb),
        float(1.0),
      );

      // 4. Optional Toggleable Cinematic Depth of Field (defaults OFF while driving!)
      const effectiveDof = this.photoMode.active ? this.photoMode.dofEnabled : g.dofEnabled;
      const effectiveDofFocus = this.photoMode.active
        ? this.photoMode.dofFocusDistance
        : g.dofFocusDistance;
      let dofFocusUniform: { value: number } | null = null;
      let dofApertureUniform: { value: number } | null = null;
      if (effectiveDof) {
        const uDofFocus = uniform(effectiveDofFocus);
        const uDofAperture = uniform(0.00024);
        const dofNode = dof(
          hdrNode,
          scenePass.getViewZNode(),
          uDofFocus,
          uDofAperture,
          float(0.014),
        );
        this.postDisposables.push(
          dofNode as unknown as { dispose?: () => void },
          (dofNode as unknown as { textureNode?: { dispose?: () => void } }).textureNode ?? {},
        );
        hdrNode = dofNode;
        dofFocusUniform = uDofFocus;
        dofApertureUniform = uDofAperture;
      }

      // 5. Optional Subtle Speed-Only Peripheral Radial Motion Blur (strictly 0.0 below 60 km/h!)
      let speedBlurUniform: { value: number } | null = null;
      if (g.motionBlurEnabled) {
        const uSpeedBlur = uniform(0);
        const blurTex = convertToTexture(hdrNode);
        this.postDisposables.push(blurTex as unknown as { dispose?: () => void });

        const blurUv = blurTex.uvNode || uv();
        const rawOffset = blurUv.sub(vec2(0.5, 0.48));
        // Favor horizontal peripheral streaking (side palms/curbs/buildings) and fade cleanly at extreme borders
        // so the top/bottom viewport edges never smear!
        const toEdge = vec2(rawOffset.x, rawOffset.y.mul(0.65));
        const radialDist = length(toEdge);
        const borderFadeX = smoothstep(float(0.0), float(0.05), blurUv.x).mul(
          smoothstep(float(1.0), float(0.95), blurUv.x),
        );
        const borderFadeY = smoothstep(float(0.0), float(0.1), blurUv.y).mul(
          smoothstep(float(1.0), float(0.9), blurUv.y),
        );
        const edgeMask = smoothstep(float(0.24), float(0.66), radialDist)
          .mul(borderFadeX)
          .mul(borderFadeY);
        const streakVec = toEdge.mul(edgeMask.mul(uSpeedBlur).mul(0.028));

        const sampleStreak = (t: number) =>
          blurTex.sample(
            clamp(blurUv.sub(streakVec.mul(t)), vec2(0.002, 0.002), vec2(0.998, 0.998)),
          );
        // Uniform branch skips 5 extra full-res texture fetches whenever speed <= 60 km/h
        const speedBlurFn = Fn(() => {
          const outColor = blurTex.sample(blurUv).rgb.toVar();
          If(uSpeedBlur.greaterThan(0.005), () => {
            outColor.assign(
              sampleStreak(0.0)
                .rgb.mul(0.26)
                .add(sampleStreak(0.2).rgb.mul(0.21))
                .add(sampleStreak(0.4).rgb.mul(0.18))
                .add(sampleStreak(0.6).rgb.mul(0.14))
                .add(sampleStreak(0.8).rgb.mul(0.12))
                .add(sampleStreak(1.0).rgb.mul(0.09)),
            );
          });
          return vec4(outColor, float(1.0));
        });

        hdrNode = speedBlurFn();
        speedBlurUniform = uSpeedBlur;
      }

      // 6. ACES Filmic Tone Mapping + Linear->sRGB via renderOutput()
      const tonemapped = renderOutput(hdrNode);

      // 7. GTA 5 Photographic Filmic Color Grading (rich sunlit highlights, natural contrast, cool-slate shadow lift)
      const uPostNight = uniform(0);
      const uPostRain = uniform(0);
      const uPostSunset = uniform(0.85);

      const baseRgb = clamp(tonemapped.rgb, float(0), float(1));
      const sCurve = baseRgb.mul(baseRgb).mul(vec3(3.0).sub(baseRgb.mul(2.0)));
      const contrastCol = mix(baseRgb, sCurve, float(0.14));

      const luma = dot(contrastCol, vec3(0.2126, 0.7152, 0.0722));
      const shadowMask = pow(float(1.0).sub(luma), float(2.2));
      const highlightMask = pow(luma, float(1.8));

      const shadowLift = vec3(0.01, 0.016, 0.026).mul(
        mix(float(1.0), float(0.65), uPostNight),
      );
      const warmHighTint = mix(
        vec3(1.032, 1.006, 0.962),
        vec3(0.985, 1.005, 1.03),
        clamp(uPostRain.mul(0.75).add(uPostNight.mul(0.6)), float(0), float(1)),
      );
      const sunsetBoost = mix(vec3(1.0, 1.0, 1.0), vec3(1.028, 0.996, 0.955), uPostSunset.mul(0.65));

      const liftedRgb = contrastCol.add(shadowLift.mul(shadowMask));
      const tintedRgb = liftedRgb.mul(
        mix(vec3(1.0), warmHighTint.mul(sunsetBoost), highlightMask),
      );

      const gradeLuma = dot(tintedRgb, vec3(0.2126, 0.7152, 0.0722));
      const satAmount = mix(
        mix(float(1.08), float(0.97), uPostRain),
        float(1.1),
        uPostNight,
      );
      const saturatedRgb = mix(vec3(gradeLuma), tintedRgb, satAmount);

      // Subtle photographic lens vignette (8% corner framing) before AA; IGN debanding dither runs AFTER AA/CAS
      // so sharpening never amplifies 1-LSB dither into sky grain!
      const centeredUv = screenUV.sub(0.5);
      const vigDist = dot(centeredUv, centeredUv);
      const vignette = clamp(float(1.0).sub(vigDist.mul(0.32)), float(0.88), float(1.0));
      const gradedRgb = clamp(saturatedRgb.mul(vignette), float(0), float(1));

      // 8. Anti-Aliasing Stage:
      // - 'traa': Supersampled FXAA + Luma-Clamped Contrast-Adaptive Sharpening (CAS) with low-contrast
      //   noise-floor gate so smooth night skies stay silky-clean while mullions/wires/crosswalks stay razor-sharp!
      // - 'fxaa': Classic fast sRGB FXAA
      // - 'off': Direct graded sRGB output
      const gradedVec4 = vec4(gradedRgb, float(1.0));
      let aaRgb: ReturnType<typeof clamp> | ReturnType<typeof vec3> = gradedRgb;

      if (g.antiAliasing === 'fxaa') {
        const fxaaOut = fxaa(gradedVec4);
        this.postDisposables.push(
          fxaaOut as unknown as { dispose?: () => void },
          (fxaaOut as unknown as { textureNode?: { dispose?: () => void } }).textureNode ?? {},
        );
        aaRgb = fxaaOut.rgb;
      } else if (g.antiAliasing === 'traa') {
        const fxaaOut = fxaa(gradedVec4);
        const aaTex = convertToTexture(fxaaOut);
        this.postDisposables.push(
          fxaaOut as unknown as { dispose?: () => void },
          (fxaaOut as unknown as { textureNode?: { dispose?: () => void } }).textureNode ?? {},
          aaTex as unknown as { dispose?: () => void },
        );

        const aaUv = aaTex.uvNode || uv();
        const texel = vec2(1.0, 1.0).div(max(screenSize, vec2(1.0, 1.0)));
        const uvMin = vec2(0.001, 0.001);
        const uvMax = vec2(0.999, 0.999);
        const c = aaTex.sample(aaUv).rgb;
        const n = aaTex.sample(clamp(aaUv.add(vec2(0.0, texel.y)), uvMin, uvMax)).rgb;
        const s = aaTex.sample(clamp(aaUv.sub(vec2(0.0, texel.y)), uvMin, uvMax)).rgb;
        const e = aaTex.sample(clamp(aaUv.add(vec2(texel.x, 0.0)), uvMin, uvMax)).rgb;
        const w = aaTex.sample(clamp(aaUv.sub(vec2(texel.x, 0.0)), uvMin, uvMax)).rgb;

        const minCol = min(c, min(min(n, s), min(e, w)));
        const maxCol = max(c, max(max(n, s), max(e, w)));
        const avgNeighbors = n.add(s).add(e).add(w).mul(0.25);
        const localContrast = dot(maxCol.sub(minCol), vec3(0.299, 0.587, 0.114));
        // Gate CAS strictly off on flat/smooth sky & fog gradients (localContrast < 0.03)
        const detailGate = smoothstep(float(0.03), float(0.09), localContrast);
        const casWeight = mix(
          float(0.3),
          float(0.06),
          smoothstep(float(0.16), float(0.55), localContrast),
        ).mul(detailGate);
        aaRgb = clamp(c.add(c.sub(avgNeighbors).mul(casWeight)), minCol, maxCol);
      }

      // 9. Final pixel-space Interleaved Gradient Noise (Jimenez 2014) triangular debanding dither
      // Applied AFTER FXAA/CAS so dark night skies stay silky-smooth with zero banding and zero amplified grid!
      const ignA = fract(
        float(52.9829189).mul(fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715)))),
      );
      const ignB = fract(
        float(52.9829189).mul(
          fract(dot(screenCoordinate.xy.add(vec2(17.0, 59.0)), vec2(0.06711056, 0.00583715))),
        ),
      );
      const ditherNoise = ignA.sub(ignB).mul(0.55 / 255.0);
      const finalOutput = vec4(
        clamp(aaRgb.add(vec3(ditherNoise, ditherNoise, ditherNoise)), float(0), float(1)),
        float(1.0),
      );

      post.outputColorTransform = false;
      post.outputNode = finalOutput;

      this.postProcessing = post;
      this.postStructKey = this.getPostStructureKey(g);
      this.postBloomStrength = bloomPass.strength;
      this.postSsrOpacity = ssrOpacityRef;
      this.postNightUniform = uPostNight;
      this.postRainUniform = uPostRain;
      this.postSunsetUniform = uPostSunset;
      this.postSpeedBlurUniform = speedBlurUniform;
      this.postDofFocusUniform = dofFocusUniform;
      this.postDofApertureUniform = dofApertureUniform;
    } catch {
      // Graceful fallback to direct renderer.render() if PostProcessing fails to construct
      this.disposePostProcessing();
    }
  }

  private handleFirstGesture = (): void => {
    this.audio.unlock();
  };

  private handleResize = (): void => {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const dpr = this.renderer.getPixelRatio();
    if (w === this.lastResizeW && h === this.lastResizeH && Math.abs(dpr - this.lastResizeDpr) < 1e-4) {
      return;
    }
    this.lastResizeW = w;
    this.lastResizeH = h;
    this.lastResizeDpr = dpr;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    if (this.postDenoiseRtt) {
      this.renderer.getDrawingBufferSize(this.tmpDrawingSize);
      const halfW = Math.max(1, Math.round(this.tmpDrawingSize.x * 0.5));
      const halfH = Math.max(1, Math.round(this.tmpDrawingSize.y * 0.5));
      this.postDenoiseRtt.setSize(halfW, halfH);
    }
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
      const garageEntry = this.garage.byType[v.type];
      v.applyCustomLook(garageEntry.look);
      v.applyTuning(garageEntry.tuning);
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
            z: THREE.MathUtils.clamp(this.camera.position.z + forward.z * 14, -410, 210),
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
    vehicle.setHeadlightShadowsEnabled?.(this.graphics.headlightShadows);
    vehicle.setContactShadowVisible?.(this.graphics.contactShadows);
    const garageEntry = this.garage.byType[vehicle.type];
    vehicle.applyCustomLook(garageEntry.look);
    vehicle.applyTuning(garageEntry.tuning);
    this.vehicles.push(vehicle);
    this.ensureObjectNormals(vehicle.rig.root);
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
        if (this.activeBoatId) {
          this.exitActiveBoat(false);
        }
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
        this.shadowCascades.forceUpdate();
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
      case 'SET_GRAPHICS_PRESET': {
        const prev = { ...this.graphics };
        const presetSettings = GRAPHICS_PRESETS[cmd.preset] ?? GRAPHICS_PRESETS.ultra;
        this.applyGraphicsSettings(presetSettings, true);
        store.showToast(
          `Graphics: ${cmd.preset === 'ultra' ? 'ULTRA-MAX' : cmd.preset.toUpperCase()}`,
        );
        return {
          undo: { type: 'SET_GRAPHICS_SETTINGS', settings: prev },
          summary: `Graphics → ${cmd.preset}`,
        };
      }
      case 'SET_GRAPHICS_SETTINGS': {
        const prev = { ...this.graphics };
        this.applyGraphicsSettings(cmd.settings, false);
        return {
          undo: { type: 'SET_GRAPHICS_SETTINGS', settings: prev },
          summary: 'Updated graphics settings',
        };
      }
      case 'SET_WANTED_LEVEL': {
        this.audio.unlock();
        this.wanted.setStars(cmd.stars, this.player.position);
        if (this.wantedGroup) this.ensureObjectNormals(this.wantedGroup);
        store.showToast(
          cmd.stars === 0 ? 'Wanted Level Cleared' : `WANTED: ${'★'.repeat(cmd.stars)}`,
        );
        this.syncUIState();
        return;
      }
      case 'ADD_WANTED_HEAT': {
        const nextStars = this.wanted.addHeat(cmd.amount, this.player.position);
        if (this.wantedGroup) this.ensureObjectNormals(this.wantedGroup);
        store.showToast(`Heat +${cmd.amount} (${nextStars}★)`);
        this.syncUIState();
        return;
      }
      case 'CLEAR_WANTED': {
        this.wanted.clear();
        store.showToast('Police pursuit evaded');
        this.syncUIState();
        return;
      }
      case 'RESET_PROPS': {
        this.props.resetAll();
        store.showToast('Street props restored');
        this.syncUIState();
        return;
      }
      case 'START_MISSION': {
        this.audio.unlock();
        const def = this.missions.startMission(cmd.missionId);
        if (!def) {
          store.showToast('Mission not found');
          return;
        }
        const firstCp = def.checkpoints[0];
        const startYaw = firstCp
          ? Math.atan2(firstCp.x - def.startPos.x, firstCp.z - def.startPos.z)
          : undefined;
        this.player.teleport(
          new THREE.Vector3(def.startPos.x, def.startPos.y, def.startPos.z),
          startYaw,
        );
        this.prevPlayerPos.copy(this.player.position);
        this.hasPrevPlayerPos = true;
        this.shadowCascades.forceUpdate();
        if (def.startWantedStars !== undefined) {
          this.wanted.setStars(def.startWantedStars, this.player.position);
          if (this.wantedGroup) this.ensureObjectNormals(this.wantedGroup);
        }
        store.setStudioOpen(false);
        store.showToast(`Mission: ${def.title}`);
        if (this.missionGroup) this.ensureObjectNormals(this.missionGroup);
        this.syncUIState();
        return;
      }
      case 'ABANDON_MISSION': {
        const abandoned = this.missions.abandonMission();
        if (abandoned?.startWantedStars && abandoned.startWantedStars > 0) {
          this.wanted.clear();
          store.showToast('Mission abandoned — wanted cleared');
        } else {
          store.showToast('Mission abandoned');
        }
        this.syncUIState();
        return;
      }
      case 'RESET_PROGRESS': {
        this.missions.resetProgress();
        store.showToast('Progress reset');
        this.syncUIState();
        return;
      }
      case 'START_RACE': {
        this.audio.unlock();
        const abandonedMission = this.missions.abandonMission();
        if (abandonedMission?.startWantedStars && abandonedMission.startWantedStars > 0) {
          this.wanted.clear();
        }
        const started = this.races.startRace(cmd.raceId);
        if (!started) {
          store.showToast('Race not found');
          return;
        }
        store.setStudioOpen(false);
        this.gameMode = 'play';
        this.input.setGameMode('play');
        if (started.mode === 'boat') {
          if (this.player.activeVehicle) {
            this.player.exitVehicle();
          }
          this.boats.reset();
          this.boardBoat('boat-bangka-pier');
          store.showToast('Boarded Manila Bay Bangka — Regatta starting!');
        } else {
          if (this.activeBoatId) {
            this.exitActiveBoat(false);
          }
          if (!this.player.activeVehicle) {
            const raceCar =
              this.vehicles.find((v) => v.id === 'hero-sportscar') ?? this.vehicles[0];
            if (raceCar) {
              this.player.enterVehicle(raceCar);
            }
          }
          this.player.teleport(
            new THREE.Vector3(started.startPos.x, started.startPos.y, started.startPos.z),
            started.startYaw,
          );
          this.prevPlayerPos.copy(this.player.position);
          this.hasPrevPlayerPos = true;
          this.shadowCascades.forceUpdate();
          store.showToast(`Race: ${started.title}`);
        }
        this.ensureSceneGeometryNormals();
        this.syncUIState();
        return;
      }
      case 'ABANDON_RACE': {
        this.races.abandonRace();
        store.showToast('Race abandoned');
        this.syncUIState();
        return;
      }
      case 'RESET_ACHIEVEMENTS': {
        this.achievements.reset();
        store.showToast('Trophies reset');
        this.syncUIState();
        return;
      }
      case 'RESET_COLLECTIBLES': {
        this.collectibles.reset();
        store.showToast('Heritage Relics reset');
        this.syncUIState();
        return;
      }
      case 'RESET_SPEED_TRAPS': {
        this.speedTraps.reset();
        store.showToast('Speed traps reset');
        this.syncUIState();
        return;
      }
      case 'LAUNCH_FIREWORKS': {
        this.audio.unlock();
        this.celebrationFx.launchPierShow();
        store.showToast('Manila Bay fireworks launched!');
        return;
      }
      case 'SET_RADIO_STATION': {
        this.audio.unlock();
        const radioState = this.audio.setRadioStation(cmd.stationId);
        store.showToast(
          radioState.stationId === 'off' ? 'Radio Off' : `${radioState.freq} • ${radioState.name}`,
        );
        this.syncUIState();
        return;
      }
      case 'CYCLE_RADIO_STATION': {
        this.audio.unlock();
        const radioState = this.audio.cycleRadioStation(cmd.dir ?? 1);
        store.showToast(
          radioState.stationId === 'off' ? 'Radio Off' : `${radioState.freq} • ${radioState.name}`,
        );
        this.syncUIState();
        return;
      }
      case 'SET_RADIO_VOLUME': {
        this.audio.unlock();
        this.audio.setRadioVolume(cmd.volume);
        this.syncUIState();
        return;
      }
      case 'SET_PHOTO_MODE': {
        if (cmd.active && !this.photoMode.active) {
          this.prevPhotoGameMode = this.gameMode;
          this.prevPhotoSimPaused = this.simPaused;
          this.prevPhotoFov = this.camera.fov;
          this.prevPhotoStudioOpen = store.studioOpen;
          this.photoMode = { ...this.photoMode, active: true };
          this.simPaused = true;
          this.gameMode = 'studio';
          this.input.setGameMode('studio');
          this.player.focusPoint(this.player.position);
          this.camera.fov = this.photoMode.fov;
          this.camera.updateProjectionMatrix();
          store.setStudioOpen(false);
          if (this.getPostStructureKey(this.graphics) !== this.postStructKey) {
            this.setupPostProcessing();
          } else if (this.postDofFocusUniform) {
            this.postDofFocusUniform.value = this.photoMode.dofFocusDistance;
          }
          this.syncUIState();
        } else if (!cmd.active && this.photoMode.active) {
          this.photoMode = { ...this.photoMode, active: false };
          this.gameMode = this.prevPhotoGameMode;
          this.input.setGameMode(this.prevPhotoGameMode);
          this.simPaused = this.prevPhotoSimPaused;
          this.camera.fov = this.prevPhotoFov;
          this.camera.updateProjectionMatrix();
          store.setStudioOpen(this.prevPhotoStudioOpen);
          if (this.getPostStructureKey(this.graphics) !== this.postStructKey) {
            this.setupPostProcessing();
          } else if (this.postDofFocusUniform) {
            this.postDofFocusUniform.value = this.graphics.dofFocusDistance;
          }
          this.syncUIState();
        }
        return;
      }
      case 'UPDATE_PHOTO_SETTINGS': {
        const merged: PhotoModeState = {
          ...this.photoMode,
          ...cmd.settings,
          active: this.photoMode.active,
        };
        merged.fov = THREE.MathUtils.clamp(merged.fov, 28, 85);
        merged.dofFocusDistance = THREE.MathUtils.clamp(merged.dofFocusDistance, 3, 120);
        merged.vignette = THREE.MathUtils.clamp(merged.vignette, 0, 0.8);
        this.photoMode = merged;
        if (this.photoMode.active) {
          this.camera.fov = this.photoMode.fov;
          this.camera.updateProjectionMatrix();
        }
        if (this.getPostStructureKey(this.graphics) !== this.postStructKey) {
          this.setupPostProcessing();
        } else if (this.postDofFocusUniform) {
          this.postDofFocusUniform.value = this.photoMode.active
            ? this.photoMode.dofFocusDistance
            : this.graphics.dofFocusDistance;
        }
        this.syncUIState();
        return;
      }
      case 'TAKE_SCREENSHOT': {
        this.audio.unlock();
        this.hasTakenPhoto = true;
        this.pendingScreenshot = true;
        return;
      }
      case 'BOARD_BOAT': {
        this.audio.unlock();
        const prevMode = this.gameMode;
        this.gameMode = 'play';
        this.input.setGameMode('play');
        const ok = this.boardBoat(cmd.boatId);
        if (!ok) {
          this.gameMode = prevMode;
          this.input.setGameMode(prevMode);
          store.showToast('No boat available');
          return;
        }
        const snap = this.activeBoatId ? this.boats.getBoatById(this.activeBoatId) : null;
        store.setStudioOpen(false);
        store.showToast(`Boarding ${snap?.label ?? 'Boat'}`);
        this.syncUIState();
        return;
      }
      case 'REPAIR_VEHICLE': {
        this.audio.unlock();
        let target = this.player.activeVehicle;
        if (!target) {
          let bestDist = Infinity;
          for (const v of this.vehicles) {
            const d = v.getPosition().distanceTo(this.player.position);
            if (d < bestDist) {
              bestDist = d;
              target = v;
            }
          }
        }
        if (target) {
          target.repair();
          this.audio.playCheckpoint();
          store.showToast('Vehicle Repaired!');
        } else {
          store.showToast('No vehicle to repair');
        }
        this.syncUIState();
        return;
      }
      case 'SET_VEHICLE_PAINT': {
        this.audio.unlock();
        const prevPaint = this.garage.byType[cmd.vehicleType].look.paintId;
        if (prevPaint === cmd.paintId) return;
        const opt = getPaintOption(cmd.paintId);
        if (opt.costPhp > 0 && !this.missions.spendCash(opt.costPhp)) {
          store.showToast(
            `Need ₱${opt.costPhp.toLocaleString()} (earn via Drifts or Missions)`,
          );
          return;
        }
        this.garage = setVehiclePaint(this.garage, cmd.vehicleType, cmd.paintId);
        this.hasCustomGarage = true;
        const entry = this.garage.byType[cmd.vehicleType];
        for (const v of this.vehicles) {
          if (v.type === cmd.vehicleType) v.applyCustomLook(entry.look);
        }
        this.audio.playCheckpoint();
        store.showToast(
          opt.costPhp > 0
            ? `Purchased ${opt.label} paint (-₱${opt.costPhp.toLocaleString()})`
            : `${VEHICLE_LABELS[cmd.vehicleType]} paint: ${opt.label}`,
        );
        this.syncUIState();
        return;
      }
      case 'SET_VEHICLE_FINISH': {
        this.audio.unlock();
        const prevFinish = this.garage.byType[cmd.vehicleType].look.finish;
        if (prevFinish === cmd.finish) return;
        const opt = getFinishOption(cmd.finish);
        if (opt.costPhp > 0 && !this.missions.spendCash(opt.costPhp)) {
          store.showToast(
            `Need ₱${opt.costPhp.toLocaleString()} (earn via Drifts or Missions)`,
          );
          return;
        }
        this.garage = setVehicleFinish(this.garage, cmd.vehicleType, cmd.finish);
        this.hasCustomGarage = true;
        const entry = this.garage.byType[cmd.vehicleType];
        for (const v of this.vehicles) {
          if (v.type === cmd.vehicleType) v.applyCustomLook(entry.look);
        }
        this.audio.playCheckpoint();
        store.showToast(
          opt.costPhp > 0
            ? `Purchased ${opt.label} finish (-₱${opt.costPhp.toLocaleString()})`
            : `${VEHICLE_LABELS[cmd.vehicleType]} finish: ${opt.label}`,
        );
        this.syncUIState();
        return;
      }
      case 'SET_VEHICLE_UNDERGLOW': {
        this.audio.unlock();
        const prevGlow = this.garage.byType[cmd.vehicleType].look.underglow;
        if (prevGlow === cmd.underglow) return;
        const opt = getUnderglowOption(cmd.underglow);
        if (opt.costPhp > 0 && !this.missions.spendCash(opt.costPhp)) {
          store.showToast(
            `Need ₱${opt.costPhp.toLocaleString()} (earn via Drifts or Missions)`,
          );
          return;
        }
        this.garage = setVehicleUnderglow(this.garage, cmd.vehicleType, cmd.underglow);
        this.hasCustomGarage = true;
        const entry = this.garage.byType[cmd.vehicleType];
        for (const v of this.vehicles) {
          if (v.type === cmd.vehicleType) v.applyCustomLook(entry.look);
        }
        this.audio.playCheckpoint();
        store.showToast(
          opt.costPhp > 0
            ? `Purchased ${opt.label} underglow (-₱${opt.costPhp.toLocaleString()})`
            : `${VEHICLE_LABELS[cmd.vehicleType]} underglow: ${opt.label}`,
        );
        this.syncUIState();
        return;
      }
      case 'UPGRADE_VEHICLE_TUNING': {
        this.audio.unlock();
        const curLevel = this.garage.byType[cmd.vehicleType].tuning[cmd.stat];
        if (curLevel >= 3) {
          store.showToast('Already at max level (Lv 3)');
          return;
        }
        const nextLevel = (curLevel + 1) as 2 | 3;
        const costPhp = TUNING_UPGRADE_COSTS[nextLevel];
        if (!this.missions.spendCash(costPhp)) {
          store.showToast(
            `Need ₱${costPhp.toLocaleString()} (earn via Drifts or Missions)`,
          );
          return;
        }
        const res = upgradeVehicleTuning(this.garage, cmd.vehicleType, cmd.stat);
        this.garage = res.nextState;
        this.hasCustomGarage = true;
        const entry = this.garage.byType[cmd.vehicleType];
        for (const v of this.vehicles) {
          if (v.type === cmd.vehicleType) v.applyTuning(entry.tuning);
        }
        const statLabel =
          cmd.stat === 'engineLevel' ? 'Engine' : cmd.stat === 'gripLevel' ? 'Grip' : 'Boost';
        this.audio.playCheckpoint();
        store.showToast(
          `Upgraded ${VEHICLE_LABELS[cmd.vehicleType]} ${statLabel} → Lv ${res.newLevel} (-₱${costPhp.toLocaleString()})`,
        );
        this.syncUIState();
        return;
      }
      case 'RESET_VEHICLE_CUSTOM': {
        this.audio.unlock();
        this.garage = resetVehicleCustom(this.garage, cmd.vehicleType);
        const entry = this.garage.byType[cmd.vehicleType];
        for (const v of this.vehicles) {
          if (v.type === cmd.vehicleType) {
            v.applyCustomLook(entry.look);
            v.applyTuning(entry.tuning);
          }
        }
        this.audio.playCheckpoint();
        store.showToast(`${VEHICLE_LABELS[cmd.vehicleType]} reset to Stock`);
        this.syncUIState();
        return;
      }
      case 'RESET_WORLD': {
        if (this.activeBoatId) {
          this.activeBoatId = null;
          this.player.mesh.visible = true;
          this.player.setContactShadowVisible(this.graphics.contactShadows);
        }
        this.boats.reset();
        this.races.abandonRace();
        this.stunts.reset();
        this.celebrationFx.reset();
        this.surfaceFx.clear();
        this.skidAccum = 0;
        this.driftPuffAccum = 0;
        this.hoodSteamAccum = 0;
        this.wanted.clear();
        this.props.resetAll();
        while (this.vehicles.length > 0) {
          const v = this.vehicles.pop();
          if (this.player.activeVehicle === v) this.player.exitVehicle();
          v?.dispose();
        }
        this.spawnInitialVehicles();
        this.applyEntityGraphicsSettings();
        for (const v of this.vehicles) {
          this.ensureObjectNormals(v.rig.root);
        }
        this.applyWeatherPreset('sunset', 0);
        this.player.teleport(
          new THREE.Vector3(
            this.layout.playerSpawn.position.x,
            this.layout.playerSpawn.position.y,
            this.layout.playerSpawn.position.z,
          ),
          this.layout.playerSpawn.yaw,
        );
        // Restore cinematic hero Coastal GT driving view on Roxas Baywalk Blvd
        this.seatPlayerInHeroVehicle();
        this.shadowCascades.forceUpdate();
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
    this.shadowCascades.forceUpdate();
  }

  private loop = (now: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const realDt = Math.max(0.001, (now - this.lastFrameTime) / 1000);
    const rawDt = Math.min(0.05, realDt);
    this.lastFrameTime = now;
    this.elapsed += rawDt;

    this.fpsAccum += Math.min(realDt, 1.0);
    this.fpsFrames++;
    if (this.fpsAccum >= 0.4) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    // Update atmosphere, CSM shadow cascades, dynamic streetlamp pool & shader uniforms every frame
    const focusTarget = this.gameMode === 'studio' ? this.camera.position : this.player.position;
    const atmo = this.atmosphere.update(
      rawDt,
      this.timeOfDay,
      this.weather,
      this.rainIntensity,
      focusTarget,
      this.camera.position,
      this.camera,
    );

    if (this.atmosphere.thunderPulse) {
      this.audio.playThunder();
    }

    this.shadowCascades.update(
      focusTarget,
      this.atmosphere.getSunLightDirection(),
      this.atmosphere.getSunColor(),
      this.atmosphere.getSunIntensity(),
    );
    this.streetLights.update(focusTarget, atmo.nightFactor, atmo.rainIntensity, rawDt);

    const cloudParams = this.atmosphere.getCloudShadowParams();
    this.tmpCloudOffset.x = cloudParams.offsetX;
    this.tmpCloudOffset.z = cloudParams.offsetZ;
    this.materials.updateUniforms({
      time: this.elapsed,
      rainIntensity: atmo.rainIntensity,
      nightFactor: atmo.nightFactor,
      sunDir: this.tmpSunDir.set(atmo.sunDirection.x, atmo.sunDirection.y, atmo.sunDirection.z),
      sunColor: this.tmpSunColor.set(atmo.sunColor),
      cloudShadowsEnabled: this.graphics.cloudShadowsEnabled,
      cloudOffset: this.tmpCloudOffset,
      cloudShadowStrength: cloudParams.strength,
    });

    // Dynamically tune exposure & WebGPU PostProcessing uniforms to match time-of-day, wetness, speed & graphics settings
    this.renderer.toneMappingExposure = 1.12 + atmo.nightFactor * 0.1 + atmo.rainIntensity * 0.04;
    if (this.postBloomStrength) {
      const bloomScale = this.graphics.bloomStrength / 0.52;
      this.postBloomStrength.value =
        (0.16 + atmo.sunsetFactor * 0.1 + atmo.nightFactor * 0.16 + atmo.rainIntensity * 0.04) *
        bloomScale;
    }
    if (this.postSsrOpacity) {
      this.postSsrOpacity.value = 0.58 + atmo.rainIntensity * 0.28 + atmo.nightFactor * 0.12;
    }
    if (this.postNightUniform) this.postNightUniform.value = atmo.nightFactor;
    if (this.postRainUniform) this.postRainUniform.value = atmo.rainIntensity;
    if (this.postSunsetUniform) this.postSunsetUniform.value = atmo.sunsetFactor;
    if (this.postDofFocusUniform) {
      this.postDofFocusUniform.value = this.photoMode.active
        ? this.photoMode.dofFocusDistance
        : this.graphics.dofFocusDistance;
    }

    const currentSpeedKmh = this.player.activeVehicle?.getSpeedKmh() ?? 0;
    if (this.postSpeedBlurUniform) {
      if (this.graphics.motionBlurEnabled && currentSpeedKmh > 60) {
        const t = THREE.MathUtils.clamp((currentSpeedKmh - 60) / (145 - 60), 0, 1);
        this.postSpeedBlurUniform.value = t * t * (3 - 2 * t);
      } else {
        this.postSpeedBlurUniform.value = 0;
      }
    }

    const activeThrottle =
      this.gameMode === 'play' && this.player.activeVehicle
        ? this.input.isDown('KeyW') || this.input.isDown('ArrowUp')
          ? 1
          : 0
        : 0;

    // Fixed-timestep physics & gameplay update
    this.accumulator += rawDt;
    while (this.accumulator >= FIXED_DT) {
      this.accumulator -= FIXED_DT;

      if (!this.simPaused) {
        const vehicleLightFactor = Math.max(
          atmo.nightFactor,
          atmo.rainIntensity * 0.55,
          atmo.sunsetFactor * 0.35,
        );
        for (const v of this.vehicles) {
          if (v !== this.player.activeVehicle) {
            v.stepPhysics(
              FIXED_DT,
              { throttle: 0, steer: 0, handbrake: false },
              false,
              vehicleLightFactor,
            );
          }
        }
        let boatHandledExit = false;
        const raceCountdown = this.races.getState().status === 'countdown';
        if (this.gameMode === 'play') {
          if (this.activeBoatId) {
            if (this.input.consumePress('KeyE') || this.input.consumePress('KeyF')) {
              this.exitActiveBoat(true);
              boatHandledExit = true;
            } else {
              const throttle = raceCountdown
                ? 0
                : (this.input.isDown('KeyW') || this.input.isDown('ArrowUp') ? 1 : 0) -
                  (this.input.isDown('KeyS') || this.input.isDown('ArrowDown') ? 1 : 0);
              const steer = raceCountdown
                ? 0
                : (this.input.isDown('KeyA') || this.input.isDown('ArrowLeft') ? 1 : 0) -
                  (this.input.isDown('KeyD') || this.input.isDown('ArrowRight') ? 1 : 0);
              const mouse = this.input.consumeMouseDelta();
              const snap = this.boats.stepActiveBoat(
                this.activeBoatId,
                FIXED_DT,
                { throttle, steer },
                this.elapsed,
                atmo.rainIntensity,
              );
              if (snap) {
                this.player.position.set(snap.x, snap.y, snap.z);
                this.player.yaw = snap.yaw;
                if (mouse.isLooking) {
                  this.boatOrbitYaw -= mouse.dx * 0.0042;
                } else {
                  let diff = snap.yaw - this.boatOrbitYaw;
                  while (diff > Math.PI) diff -= Math.PI * 2;
                  while (diff < -Math.PI) diff += Math.PI * 2;
                  this.boatOrbitYaw += diff * Math.min(1, FIXED_DT * 3.5);
                }
                if (!this.photoMode.active) {
                  const targetPosX = snap.x - Math.sin(this.boatOrbitYaw) * 11.5;
                  const targetPosZ = snap.z - Math.cos(this.boatOrbitYaw) * 11.5;
                  const targetPosY = Math.max(snap.y + 4.4, 2.2);
                  const targetLookX = snap.x + Math.sin(snap.yaw) * 3.5;
                  const targetLookZ = snap.z + Math.cos(snap.yaw) * 3.5;
                  const targetLookY = snap.y + 1.1;
                  this.boatCamPos.lerp(
                    this.tmpBoatTargetPos.set(targetPosX, targetPosY, targetPosZ),
                    Math.min(1, FIXED_DT * 6.5),
                  );
                  this.boatCamLook.lerp(
                    this.tmpBoatTargetLook.set(targetLookX, targetLookY, targetLookZ),
                    Math.min(1, FIXED_DT * 9.0),
                  );
                  this.camera.position.copy(this.boatCamPos);
                  this.camera.lookAt(this.boatCamLook);
                }
              }
            }
          } else if (!this.player.activeVehicle) {
            const nearestBoat = this.boats.findNearestBoat(this.player.position, 9.0);
            if (nearestBoat && (this.input.consumePress('KeyE') || this.input.consumePress('KeyF'))) {
              this.audio.unlock();
              if (this.boardBoat(nearestBoat.id)) {
                useGameStore.getState().showToast(`Captain: ${nearestBoat.label}`);
              }
            }
          }
        }

        this.boats.updateIdleBoats(FIXED_DT, this.elapsed, atmo.rainIntensity, this.activeBoatId);

        if (!this.activeBoatId || this.gameMode === 'studio' || boatHandledExit) {
          const playerResult = this.player.update(
            FIXED_DT,
            this.input,
            this.camera,
            this.vehicles,
            this.gameMode,
            raceCountdown,
            vehicleLightFactor,
          );
          if (playerResult.enteredOrExited === 'enter') {
            this.audio.unlock();
            useGameStore
              .getState()
              .showToast(`Driving ${this.player.activeVehicle?.label ?? 'Vehicle'}`);
          }
        }

        this.world.step();

        const activeVeh = this.player.activeVehicle;
        if (activeVeh) {
          const impact = activeVeh.consumeImpactEvent();
          if (impact) {
            this.surfaceFx.emitSparkBurst(impact.pos.x, impact.pos.y, impact.pos.z, 7);
            this.audio.playCrash();
            if (impact.damageDealt >= 4) {
              this.stunts.registerCrash();
            }
            if (impact.crossedCrack) {
              this.surfaceFx.emitGlassShards(impact.pos.x, impact.pos.y + 0.35, impact.pos.z, 8);
            }
          }
          if (activeVeh.consumeWaterSplash()) {
            const vp = activeVeh.getPosition();
            this.surfaceFx.emitWaterSplash(vp.x, Math.max(-0.1, vp.y - 0.1), vp.z, 1.35);
          }
          if (activeVeh.isDrifting()) {
            this.skidAccum += FIXED_DT;
            this.driftPuffAccum += FIXED_DT;
            if (this.skidAccum >= 0.065) {
              this.skidAccum = 0;
              const yaw = activeVeh.getYaw();
              const wheels = activeVeh.getRearWheelWorldPositions();
              for (const wp of wheels) {
                this.surfaceFx.emitSkidMark(wp.x, wp.y, wp.z, yaw, 0.3);
              }
            }
            if (this.driftPuffAccum >= 0.11) {
              this.driftPuffAccum = 0;
              const wheels = activeVeh.getRearWheelWorldPositions();
              for (const wp of wheels) {
                this.surfaceFx.emitDriftPuff(wp.x, wp.y, wp.z, 0, 0);
              }
            }
          } else {
            this.skidAccum = 0;
            this.driftPuffAccum = 0;
          }
          if (activeVeh.getIntegrity() < 45) {
            this.hoodSteamAccum += FIXED_DT;
            if (this.hoodSteamAccum >= 0.24) {
              this.hoodSteamAccum = 0;
              const hp = activeVeh.getHoodWorldPosition();
              this.surfaceFx.emitHoodSteam(hp.x, hp.y, hp.z);
            }
          } else {
            this.hoodSteamAccum = 0;
          }
        }

        const playerSpeed = activeVeh?.getSpeedKmh() ?? 0;
        const wantedState = this.wanted.getState();
        this.traffic.update(
          FIXED_DT,
          this.player.position,
          atmo.nightFactor,
          this.elapsed,
          wantedState.stars > 0,
        );
        this.pedestrians.update(
          FIXED_DT,
          this.player.position,
          playerSpeed,
          atmo.rainIntensity,
          wantedState.stars > 0,
          this.elapsed,
        );
        this.props.update(
          FIXED_DT,
          this.player.position,
          playerSpeed,
          Boolean(activeVeh),
          (kind) => {
            this.audio.playCrash();
            if (this.player.activeVehicle) {
              const bumpRes = this.player.activeVehicle.applyExternalBump(6.2);
              if (bumpRes.damageDealt >= 4) {
                this.stunts.registerCrash();
              }
              const vp = this.player.activeVehicle.getPosition();
              this.surfaceFx.emitSparkBurst(vp.x, vp.y + 0.45, vp.z, 5);
            }
            this.wanted.addHeat(kind === 'hydrant' ? 28 : 22, this.player.position);
            if (this.wantedGroup) this.ensureObjectNormals(this.wantedGroup);
          },
        );
        this.wanted.update(FIXED_DT, this.player.position, atmo.nightFactor);
        this.city.update(FIXED_DT, atmo.nightFactor);

        if (!this.photoMode.active) {
          if (this.hasPrevPlayerPos) {
            const dist = this.player.position.distanceTo(this.prevPlayerPos);
            if (dist > 0.01 && dist < 40) {
              this.missions.addDistanceMeters(dist);
            }
          }
          this.prevPlayerPos.copy(this.player.position);
          this.hasPrevPlayerPos = true;

          const missionRes = this.missions.update(FIXED_DT, this.player.position, this.elapsed);
          if (missionRes.event === 'checkpoint') {
            this.audio.playCheckpoint();
            if (missionRes.triggerWantedStars !== undefined) {
              this.wanted.setStars(missionRes.triggerWantedStars, this.player.position);
              if (this.wantedGroup) this.ensureObjectNormals(this.wantedGroup);
            }
            const nextLabel = this.missions.getState().checkpointLabel;
            useGameStore
              .getState()
              .showToast(nextLabel ? `Checkpoint: ${nextLabel}` : 'Checkpoint reached!');
          } else if (missionRes.event === 'completed') {
            this.audio.playMissionComplete();
            this.celebrationFx.burstConfetti(this.player.position, 60);
            if (missionRes.triggerWantedStars !== undefined) {
              this.wanted.setStars(missionRes.triggerWantedStars, this.player.position);
              if (this.wantedGroup) this.ensureObjectNormals(this.wantedGroup);
            }
            const reward = missionRes.rewardPhp ?? 0;
            useGameStore.getState().showToast(`Passed! +₱${reward.toLocaleString()}`);
          } else if (missionRes.event === 'failed') {
            this.audio.playMissionFail();
            useGameStore.getState().showToast('Mission Failed');
          }

          const activeBoatForStunt = this.activeBoatId
            ? this.boats.getBoatById(this.activeBoatId)
            : null;
          const stuntSpeedKmh = activeVeh
            ? activeVeh.getSpeedKmh()
            : activeBoatForStunt
              ? Math.abs(activeBoatForStunt.speedKmh)
              : 0;
          const stuntRes = this.stunts.update(FIXED_DT, {
            x: this.player.position.x,
            y: this.player.position.y,
            z: this.player.position.z,
            speedKmh: stuntSpeedKmh,
            inVehicle: Boolean(activeVeh),
            inBoat: Boolean(activeBoatForStunt),
            isDrifting: Boolean(activeVeh?.isDrifting()),
            isAirborne: Boolean(activeVeh?.isAirborne()),
            timeSec: this.elapsed,
            rainIntensity: atmo.rainIntensity,
          });
          if (stuntRes.bankedCashPhp) {
            this.missions.addCash(stuntRes.bankedCashPhp);
            this.audio.playCheckpoint();
            useGameStore
              .getState()
              .showToast(`Banked +₱${stuntRes.bankedCashPhp.toLocaleString()}!`);
          }
          if (stuntRes.buoyCleared) {
            this.audio.playCheckpoint();
            useGameStore.getState().showToast('Slalom Buoy Gate +350!');
          }

          const raceRes = this.races.update(
            FIXED_DT,
            this.player.position,
            this.elapsed,
            atmo.rainIntensity,
          );
          if (raceRes.event === 'countdown_tick') {
            this.audio.playRaceCountdown(false);
          } else if (raceRes.event === 'go') {
            this.audio.playRaceCountdown(true);
          } else if (raceRes.event === 'gate') {
            this.audio.playCheckpoint();
          } else if (raceRes.event === 'lap') {
            this.audio.playLapChime();
            const rs = this.races.getState();
            useGameStore.getState().showToast(`LAP ${rs.lap}/${rs.totalLaps}`);
          } else if (raceRes.event === 'finished') {
            if (raceRes.prizePhp && raceRes.prizePhp > 0) {
              this.missions.addCash(raceRes.prizePhp);
            }
            const finishPos = raceRes.finishPosition ?? 4;
            this.audio.playPodiumFinish(finishPos <= 3);
            if (finishPos <= 3) {
              this.celebrationFx.burstConfetti(this.player.position, 72);
              this.celebrationFx.launchFirework(this.player.position, 24);
            }
            this.totalRaceWins = this.races.getSummaries().reduce((s, r) => s + r.wins, 0);
            useGameStore
              .getState()
              .showToast(
                `P${finishPos} Finish!${raceRes.prizePhp ? ` +₱${raceRes.prizePhp.toLocaleString()}` : ''}`,
              );
          }

          if (wantedState.stars > this.maxWantedStarsSeen) {
            this.maxWantedStarsSeen = wantedState.stars;
          }
          if (atmo.nightFactor > 0.55 && stuntSpeedKmh > 10) {
            this.hasDrivenNight = true;
          }

          this.achAccum += FIXED_DT;
          if (this.achAccum >= 0.5) {
            this.achAccum = 0;
            const prog = this.missions.getProgress();
            const sStats = this.stunts.getStats();
            const ach = this.achievements.evaluate({
              cashPhp: prog.cashPhp,
              totalDistanceKm: prog.totalDistanceKm,
              missionsCompleted: prog.totalMissionsCompleted,
              bestComboScore: sStats.bestComboScore,
              bestAirTimeSec: sStats.bestAirTimeSec,
              buoysCleared: sStats.buoysCleared,
              maxWantedStars: this.maxWantedStarsSeen,
              propsBroken: this.props.getBrokenCount(),
              raceWins: this.totalRaceWins,
              hasCustomGarage: this.hasCustomGarage,
              hasTakenPhoto: this.hasTakenPhoto,
              hasBoardedBoat: this.hasBoardedBoat,
              hasDrivenNight: this.hasDrivenNight,
            });
            if (ach.newlyUnlocked.length > 0) {
              this.missions.addCash(ach.totalBonusPhp);
              this.audio.playAchievement();
              this.celebrationFx.burstConfetti(this.player.position, 44);
            }
          }

          const colRes = this.collectibles.update(
            FIXED_DT,
            this.elapsed,
            this.player.position,
            Boolean(this.player.activeVehicle || this.activeBoatId),
          );
          if (colRes.pickedUp) {
            this.missions.addCash(colRes.cashAwardedPhp);
            this.audio.playCollectiblePickup(colRes.isJackpot);
            this.celebrationFx.burstConfetti(this.player.position, colRes.isJackpot ? 90 : 36);
            if (colRes.isJackpot) {
              this.celebrationFx.launchFirework(this.player.position, 26);
            }
            useGameStore
              .getState()
              .showToast(
                colRes.isJackpot
                  ? 'ALL 15 RELICS! +₱26,000 JACKPOT!'
                  : `Relic: ${colRes.pickedUp.title} (+₱${colRes.cashAwardedPhp.toLocaleString()})`,
              );
          }

          const trapRes = this.speedTraps.update(
            FIXED_DT,
            this.player.position,
            this.player.activeVehicle?.getSpeedKmh() ?? 0,
            Boolean(this.player.activeVehicle),
          );
          if (trapRes.triggered) {
            this.audio.playSpeedTrapFlash(trapRes.stars);
            if (trapRes.bonusPhp > 0) {
              this.missions.addCash(trapRes.bonusPhp);
            }
            if (trapRes.stars === 3) {
              this.celebrationFx.burstConfetti(this.player.position, 48);
            }
            useGameStore
              .getState()
              .showToast(
                `${trapRes.label}: ${Math.round(trapRes.speedKmh)} km/h${trapRes.bonusPhp > 0 ? ` (+₱${trapRes.bonusPhp.toLocaleString()})` : ''}`,
              );
          }
        }
      } else {
        this.player.update(FIXED_DT, this.input, this.camera, this.vehicles, this.gameMode, true);
      }

      if (this.photoMode.active && Math.abs(this.camera.fov - this.photoMode.fov) > 0.01) {
        this.camera.fov = this.photoMode.fov;
        this.camera.updateProjectionMatrix();
      }

      this.input.endFrame();
    }

    this.achievements.tick(rawDt);

    // Smooth per-frame vehicle FX (Monsoon rear-tire water-spray rooster tails + exhaust wisps + PNP lightbars)
    const frameWantedStars = this.wanted.getState().stars;
    if (!this.simPaused) {
      for (const v of this.vehicles) {
        const isActive = v === this.player.activeVehicle;
        v.updateFx?.(
          rawDt,
          atmo.rainIntensity,
          this.graphics.tireSprayEnabled,
          isActive,
          isActive ? activeThrottle : 0,
        );
        if (v.type === 'police') {
          v.setSirenActive(isActive && frameWantedStars > 0, this.elapsed);
        }
      }
      this.surfaceFx.update(rawDt);
      const fxRes = this.celebrationFx.update(rawDt);
      for (let i = 0; i < fxRes.burstCount; i++) {
        this.audio.playFireworkBurst();
      }
      this.ambientProps.update(rawDt, this.elapsed, atmo.rainIntensity);
      this.coastalLife.update(rawDt, this.elapsed, atmo.nightFactor, atmo.rainIntensity);
    }

    const activeBoatSnapForAudio = this.activeBoatId ? this.boats.getBoatById(this.activeBoatId) : null;
    this.audio.update({
      inVehicle: Boolean(this.player.activeVehicle || this.activeBoatId),
      vehicleType: this.player.activeVehicle?.type ?? null,
      speedKmh: this.player.activeVehicle?.getSpeedKmh() ?? (activeBoatSnapForAudio?.speedKmh ?? 0),
      rainIntensity: atmo.rainIntensity,
      distanceToShore: Math.max(0, this.player.position.x - this.layout.shoreX),
      wantedStars: frameWantedStars,
      nearestPoliceDist: this.wanted.getNearestUnitDistance(this.player.position),
      drifting: Boolean(this.player.activeVehicle?.isDrifting()),
    });

    if (this.postProcessing) {
      try {
        this.postProcessing.render();
      } catch {
        // Runtime fallback if PostProcessing shader compilation or target fails on a GPU
        this.disposePostProcessing();
        this.renderer.render(this.scene, this.camera);
      }
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    if (this.pendingScreenshot) {
      this.pendingScreenshot = false;
      this.captureScreenshot();
    }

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
        color:
          v.type === 'jeepney'
            ? '#fb923c'
            : v.type === 'tricycle'
              ? '#38bdf8'
              : v.type === 'police'
                ? '#60a5fa'
                : '#f43f5e',
        label: v.label,
      };
    });

    const activeBoatSnap = this.activeBoatId ? this.boats.getBoatById(this.activeBoatId) : null;
    const nearbyBoat =
      !this.activeBoatId && !active ? this.boats.findNearestBoat(this.player.position, 9.0) : null;
    const vehicleIntegrity = active ? Math.round(active.getIntegrity()) : 100;
    const damageStage = active ? active.getDamageStage() : 'pristine';
    const nearRepairBay = Boolean(
      active && findNearbyRepairBay({ x: this.player.position.x, z: this.player.position.z }),
    );
    const repairCostInfo = computeRepairCost(
      this.missions.getProgress().cashPhp,
      active ? active.getIntegrity() : 100,
    );

    useGameStore.getState().updateFromEngine({
      fps: this.currentFps,
      rendererBackend: this.rendererBackend,
      gameMode: this.gameMode,
      simPaused: this.simPaused,
      timeOfDay: this.timeOfDay,
      weather: this.weather,
      rainIntensity: this.rainIntensity,
      district: getDistrictAt(
        this.player.position.x,
        this.player.position.z,
        this.player.position.y,
      ),
      speedKmh: active
        ? Math.round(active.getSpeedKmh())
        : activeBoatSnap
          ? Math.round(Math.abs(activeBoatSnap.speedKmh))
          : 0,
      inVehicle: Boolean(active),
      activeVehicleId: active?.id ?? null,
      activeVehicleType: active?.type ?? null,
      activeVehicleLabel: active?.label ?? null,
      nearbyVehicleLabel: this.player.nearbyVehicle?.label ?? null,
      isVehicleFlipped: active?.isFlipped() ?? false,
      vehicleIntegrity,
      damageStage,
      inBoat: Boolean(activeBoatSnap),
      activeBoatLabel: activeBoatSnap?.label ?? null,
      nearbyBoatLabel: nearbyBoat?.label ?? null,
      nearRepairBay,
      repairCostPhp: repairCostInfo.costPhp,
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
      policeBlips: this.wanted.getPoliceBlips(),
      missionBlips: [
        ...this.missions.getBlips(),
        ...this.collectibles.getMinimapBlips().map((b) => ({ ...b, yaw: 0 })),
        ...this.speedTraps.getMinimapBlips(),
      ],
      boatBlips: this.boats.getBlips(),
      repairBayBlips: this.ambientProps.getRepairBayBlips(),
      buoyBlips: this.stunts.getBuoyBlips(),
      raceBlips: this.races.getBlips(),
      collectibles: this.collectibles.getState(),
      collectibleList: this.collectibles.getSummaries(),
      speedTraps: this.speedTraps.getState(),
      speedTrapList: this.speedTraps.getSummaries(),
      garage: this.garage,
      stuntCombo: this.stunts.getComboState(),
      stuntStats: this.stunts.getStats(),
      mission: this.missions.getState(),
      missionSummaries: this.missions.getSummaries(),
      race: this.races.getState(),
      raceSummaries: this.races.getSummaries(),
      achievements: this.achievements.getSummaries(),
      achievementToast: this.achievements.getActiveToast(),
      progress: this.missions.getProgress(),
      radio: this.audio.getRadioState(),
      photoMode: { ...this.photoMode },
      wanted: this.wanted.getState(),
      pedestrianCount: this.pedestrians.getCount(),
      propsBroken: this.props.getBrokenCount(),
      entities,
    });
  }

  private captureScreenshot(): void {
    const store = useGameStore.getState();
    try {
      const w = this.canvas.width || window.innerWidth;
      const h = this.canvas.height || window.innerHeight;
      const off = document.createElement('canvas');
      off.width = w;
      off.height = h;
      const ctx = off.getContext('2d');
      if (!ctx) return;

      const filterCssMap: Record<PhotoFilter, string> = {
        none: 'none',
        sunset_gold: 'sepia(0.28) saturate(1.38) contrast(1.06)',
        noir: 'grayscale(1) contrast(1.18) brightness(0.96)',
        neon_cyber: 'saturate(1.48) contrast(1.14) hue-rotate(8deg)',
        tropical_film: 'sepia(0.16) saturate(1.26) contrast(1.05) brightness(1.04)',
      };
      ctx.filter = filterCssMap[this.photoMode.filter] ?? 'none';
      ctx.drawImage(this.canvas, 0, 0, w, h);
      ctx.filter = 'none';

      // Match PhotoModeOverlay tint gradients
      if (this.photoMode.filter === 'sunset_gold') {
        const grad = ctx.createLinearGradient(0, 0, 0, h);
        grad.addColorStop(0, 'rgba(251, 146, 60, 0.14)');
        grad.addColorStop(0.55, 'rgba(244, 63, 94, 0.06)');
        grad.addColorStop(1, 'rgba(120, 53, 15, 0.18)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
      } else if (this.photoMode.filter === 'noir') {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.08)';
        ctx.fillRect(0, 0, w, h);
      } else if (this.photoMode.filter === 'neon_cyber') {
        const grad = ctx.createLinearGradient(0, 0, w, h);
        grad.addColorStop(0, 'rgba(217, 70, 239, 0.13)');
        grad.addColorStop(1, 'rgba(14, 165, 233, 0.14)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
      } else if (this.photoMode.filter === 'tropical_film') {
        const grad = ctx.createLinearGradient(0, 0, 0, h);
        grad.addColorStop(0, 'rgba(45, 212, 191, 0.08)');
        grad.addColorStop(1, 'rgba(251, 191, 36, 0.08)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
      }

      const vig = THREE.MathUtils.clamp(this.photoMode.vignette, 0, 0.8);
      if (vig > 0.005) {
        const rInner = Math.min(w, h) * 0.34;
        const rOuter = Math.hypot(w, h) * 0.54;
        const vigGrad = ctx.createRadialGradient(w * 0.5, h * 0.5, rInner, w * 0.5, h * 0.5, rOuter);
        vigGrad.addColorStop(0, 'rgba(0,0,0,0)');
        vigGrad.addColorStop(1, `rgba(0,0,0,${vig.toFixed(2)})`);
        ctx.fillStyle = vigGrad;
        ctx.fillRect(0, 0, w, h);
      }

      const dataUrl = off.toDataURL('image/png');
      const link = document.createElement('a');
      link.download = `maynila-photo-${Date.now()}.png`;
      link.href = dataUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      this.audio.playShutter();
      store.showToast('Photo saved!');
    } catch {
      store.showToast('Could not capture photo');
    }
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    this.resizeObserver?.disconnect();
    window.removeEventListener('resize', this.handleResize);
    commandBus.setHandler(null);
    useGameStore.getState().setSnapshotGetter(null);
    this.disposePostProcessing();
    this.input?.dispose();
    this.player?.dispose();
    this.audio.dispose();
    this.ambientProps?.dispose();
    this.coastalLife?.dispose();
    this.stunts?.dispose();
    this.collectibles?.dispose();
    this.speedTraps?.dispose();
    this.celebrationFx?.dispose();
    this.surfaceFx?.dispose();
    this.boats?.dispose();
    this.races?.dispose();
    this.missions?.dispose();
    this.wanted?.dispose();
    this.props?.dispose();
    this.pedestrians?.dispose();
    this.traffic?.dispose();
    for (const v of this.vehicles) v.dispose();
    this.streetLights?.dispose();
    this.shadowCascades?.dispose();
    this.city?.dispose();
    this.atmosphere?.dispose();
    this.materials?.dispose();
    this.textures?.dispose();
    this.renderer?.dispose();
  }
}
