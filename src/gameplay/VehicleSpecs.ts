import type { VehicleType } from '@/engine/types';

export interface WheelSpec {
  x: number;
  y: number;
  z: number;
  isFront: boolean;
  isDriven: boolean;
}

export interface VehicleSpec {
  type: VehicleType;
  displayName: string;
  chassisSize: { x: number; y: number; z: number };
  chassisColliderOffsetY: number;
  mass: number;
  maxEngineForce: number;
  reverseForce: number;
  maxSpeedKmh: number;
  brakeForce: number;
  handbrakeForce: number;
  maxSteerAngle: number;
  wheelRadius: number;
  wheelWidth: number;
  suspensionRestLength: number;
  suspensionStiffness: number;
  suspensionCompression: number;
  suspensionRelaxation: number;
  frictionSlip: number;
  wheels: WheelSpec[];
  cameraOffset: { x: number; y: number; z: number };
  hoodCameraOffset: { x: number; y: number; z: number };
  exitOffsetX: number;
}

export const VEHICLE_SPECS: Record<VehicleType, VehicleSpec> = {
  jeepney: {
    type: 'jeepney',
    displayName: 'Ornate Jeepney',
    chassisSize: { x: 2.15, y: 1.55, z: 5.4 },
    chassisColliderOffsetY: 0.35,
    mass: 1650,
    maxEngineForce: 5600,
    reverseForce: 3400,
    maxSpeedKmh: 92,
    brakeForce: 85,
    handbrakeForce: 140,
    maxSteerAngle: 0.5,
    wheelRadius: 0.44,
    wheelWidth: 0.28,
    suspensionRestLength: 0.48,
    suspensionStiffness: 34,
    suspensionCompression: 3.4,
    suspensionRelaxation: 4.2,
    frictionSlip: 2.4,
    wheels: [
      { x: -1.04, y: -0.18, z: 1.85, isFront: true, isDriven: false },
      { x: 1.04, y: -0.18, z: 1.85, isFront: true, isDriven: false },
      { x: -1.04, y: -0.18, z: -1.75, isFront: false, isDriven: true },
      { x: 1.04, y: -0.18, z: -1.75, isFront: false, isDriven: true },
    ],
    cameraOffset: { x: 0, y: 3.8, z: -9.5 },
    hoodCameraOffset: { x: 0, y: 1.75, z: 1.2 },
    exitOffsetX: -2.2,
  },
  tricycle: {
    type: 'tricycle',
    displayName: 'TODA Tricycle',
    chassisSize: { x: 1.9, y: 1.15, z: 2.5 },
    chassisColliderOffsetY: 0.25,
    mass: 620,
    maxEngineForce: 2650,
    reverseForce: 1600,
    maxSpeedKmh: 68,
    brakeForce: 55,
    handbrakeForce: 95,
    maxSteerAngle: 0.58,
    wheelRadius: 0.34,
    wheelWidth: 0.18,
    suspensionRestLength: 0.4,
    suspensionStiffness: 32,
    suspensionCompression: 3.2,
    suspensionRelaxation: 3.8,
    frictionSlip: 2.3,
    // Stable 4-wheel hidden physics stance while rendering iconic 3-wheel motorcycle + sidecar
    wheels: [
      { x: -0.82, y: -0.14, z: 0.92, isFront: true, isDriven: false },
      { x: 0.82, y: -0.14, z: 0.92, isFront: true, isDriven: false },
      { x: -0.82, y: -0.14, z: -0.86, isFront: false, isDriven: true },
      { x: 0.82, y: -0.14, z: -0.86, isFront: false, isDriven: true },
    ],
    cameraOffset: { x: 0, y: 2.9, z: -6.8 },
    hoodCameraOffset: { x: -0.35, y: 1.4, z: 0.5 },
    exitOffsetX: -1.9,
  },
  sportscar: {
    type: 'sportscar',
    displayName: 'Coastal GT',
    chassisSize: { x: 2.02, y: 0.92, z: 4.45 },
    chassisColliderOffsetY: 0.18,
    mass: 1180,
    maxEngineForce: 6200,
    reverseForce: 3200,
    maxSpeedKmh: 155,
    brakeForce: 110,
    handbrakeForce: 150,
    maxSteerAngle: 0.46,
    wheelRadius: 0.38,
    wheelWidth: 0.28,
    suspensionRestLength: 0.38,
    suspensionStiffness: 42,
    suspensionCompression: 4.0,
    suspensionRelaxation: 4.6,
    frictionSlip: 2.65,
    wheels: [
      { x: -0.98, y: -0.12, z: 1.42, isFront: true, isDriven: true },
      { x: 0.98, y: -0.12, z: 1.42, isFront: true, isDriven: true },
      { x: -0.98, y: -0.12, z: -1.42, isFront: false, isDriven: true },
      { x: 0.98, y: -0.12, z: -1.42, isFront: false, isDriven: true },
    ],
    cameraOffset: { x: 0, y: 2.9, z: -7.8 },
    hoodCameraOffset: { x: 0, y: 1.15, z: 0.85 },
    exitOffsetX: -2.0,
  },
  police: {
    type: 'police',
    displayName: 'PNP Patrol Cruiser',
    chassisSize: { x: 2.04, y: 1.24, z: 4.85 },
    chassisColliderOffsetY: 0.25,
    mass: 1420,
    maxEngineForce: 6400,
    reverseForce: 3400,
    maxSpeedKmh: 162,
    brakeForce: 118,
    handbrakeForce: 155,
    maxSteerAngle: 0.48,
    wheelRadius: 0.39,
    wheelWidth: 0.26,
    suspensionRestLength: 0.42,
    suspensionStiffness: 40,
    suspensionCompression: 3.8,
    suspensionRelaxation: 4.4,
    frictionSlip: 2.7,
    wheels: [
      { x: -0.98, y: -0.14, z: 1.56, isFront: true, isDriven: true },
      { x: 0.98, y: -0.14, z: 1.56, isFront: true, isDriven: true },
      { x: -0.98, y: -0.14, z: -1.52, isFront: false, isDriven: true },
      { x: 0.98, y: -0.14, z: -1.52, isFront: false, isDriven: true },
    ],
    cameraOffset: { x: 0, y: 3.1, z: -8.2 },
    hoodCameraOffset: { x: 0, y: 1.32, z: 0.95 },
    exitOffsetX: -2.1,
  },
};

export const SPORTS_CAR_PALETTES = ['#f43f5e', '#0ea5e9', '#f59e0b', '#10b981'];
export const TRICYCLE_PALETTES = ['#0ea5e9', '#f97316', '#eab308', '#22c55e'];
