import type { DistrictId, VehicleType } from '@/engine/types';

export type MissionStatus = 'idle' | 'active' | 'completed' | 'failed';

export interface MissionCheckpoint {
  x: number;
  y: number;
  z: number;
  radius: number;
  label: string;
  triggerWantedStars?: 0 | 1 | 2 | 3 | 4 | 5;
}

export interface MissionDefinition {
  id: string;
  title: string;
  subtitle: string;
  district: DistrictId;
  rewardPhp: number;
  timeLimitSec: number;
  recommendedVehicle: VehicleType;
  startPos: { x: number; y: number; z: number };
  startWantedStars?: 0 | 1 | 2 | 3 | 4 | 5;
  checkpoints: MissionCheckpoint[];
}

export interface MissionSummary {
  id: string;
  title: string;
  subtitle: string;
  district: DistrictId;
  rewardPhp: number;
  timeLimitSec: number;
  recommendedVehicle: VehicleType;
  completed: boolean;
  bestTimeSec: number | null;
}

export interface MissionState {
  status: MissionStatus;
  activeMissionId: string | null;
  activeTitle: string | null;
  checkpointIndex: number;
  checkpointTotal: number;
  checkpointLabel: string | null;
  distanceToCheckpoint: number;
  timeRemainingSec: number;
  lastRewardPhp: number;
  lastResultTitle: string | null;
  resultBannerTimer: number;
}

export interface ProgressState {
  cashPhp: number;
  completedMissionIds: string[];
  bestTimesSec: Record<string, number>;
  totalDistanceKm: number;
  totalMissionsCompleted: number;
}

/**
 * Six handcrafted Philippine open-world missions anchored to verified road,
 * bridge, Elevated Skyway, North Harbor, and Tropical Cove coordinates.
 */
export const MISSION_DEFINITIONS: readonly MissionDefinition[] = [
  {
    id: 'jeepney-pasada',
    title: 'Jeepney Pasada',
    subtitle: 'Baywalk -> Poblacion Market -> BGC CBD -> Sunset Pier',
    district: 'baywalk',
    rewardPhp: 8500,
    timeLimitSec: 110,
    recommendedVehicle: 'jeepney',
    startPos: { x: -130, y: 0.2, z: 52 },
    checkpoints: [
      { x: -130, y: 0.2, z: 90, radius: 13, label: 'Roxas & Market Ave Turn' },
      { x: 20, y: 0.2, z: 90, radius: 14, label: 'Poblacion Market Stop' },
      { x: 70, y: 0.2, z: -10, radius: 13, label: 'Central EDSA Ave' },
      { x: 45, y: 0.2, z: -110, radius: 13, label: 'BGC High Street Drop-Off' },
      { x: -130, y: 0.2, z: -10, radius: 13, label: 'EDSA-Baywalk Return' },
      { x: -188, y: 0.3, z: 4, radius: 14, label: 'Sunset Pier Terminus' },
    ],
  },
  {
    id: 'skyway-midnight',
    title: 'Skyway Express',
    subtitle: 'Blast up the South Ramp across the full Elevated Metro Skyway',
    district: 'skyway',
    rewardPhp: 12000,
    timeLimitSec: 75,
    recommendedVehicle: 'sportscar',
    startPos: { x: 170, y: 0.2, z: 205 },
    checkpoints: [
      { x: 170, y: 0.2, z: 192, radius: 13, label: 'South Toll Approach' },
      { x: 170, y: 4.8, z: 164, radius: 13, label: 'South Ramp Climb' },
      { x: 170, y: 9.25, z: 60, radius: 13, label: 'Old Town Overpass' },
      { x: 170, y: 9.25, z: -55, radius: 13, label: 'Skyway Toll Gantry' },
      { x: 170, y: 9.25, z: -185, radius: 13, label: 'North Deck Crest' },
      { x: 170, y: 0.2, z: -260, radius: 15, label: 'North Ramp Exit' },
    ],
  },
  {
    id: 'hot-cargo',
    title: 'North Harbor Hot Cargo',
    subtitle: 'Load port freight, beat 2★ heat across Pasig Bridge to Tropical Cove',
    district: 'port_cove',
    rewardPhp: 18500,
    timeLimitSec: 105,
    recommendedVehicle: 'sportscar',
    startPos: { x: 110, y: 0.2, z: -335 },
    checkpoints: [
      {
        x: 45,
        y: 0.2,
        z: -335,
        radius: 14,
        label: 'Container Yard Pickup',
        triggerWantedStars: 2,
      },
      { x: 70, y: 0.2, z: -255, radius: 14, label: 'East Port Bridge' },
      { x: 20, y: 0.2, z: -210, radius: 13, label: 'North Skyline Blvd' },
      { x: -30, y: 0.2, z: -260, radius: 14, label: 'Pasig Cable Bridge' },
      { x: -30, y: 0.2, z: -335, radius: 13, label: 'Quay West Junction' },
      { x: -135, y: 0.2, z: -330, radius: 16, label: 'Tropical Cove Drop' },
    ],
  },
  {
    id: 'toda-rush',
    title: 'TODA Street Rush',
    subtitle: 'Thread the Intramuros archway and Poblacion Market loop',
    district: 'oldtown',
    rewardPhp: 6500,
    timeLimitSec: 80,
    recommendedVehicle: 'tricycle',
    startPos: { x: -30, y: 0.2, z: 90 },
    checkpoints: [
      { x: -88, y: 0.2, z: 90, radius: 12, label: 'Intramuros Stone Archway' },
      { x: -30, y: 0.2, z: -10, radius: 13, label: 'Ayala & Central EDSA' },
      { x: 70, y: 0.2, z: -10, radius: 13, label: 'Intramuros Drive North' },
      { x: 70, y: 0.2, z: 90, radius: 13, label: 'Market East Corner' },
      { x: 20, y: 0.2, z: 90, radius: 13, label: 'Poblacion Market Ave' },
      { x: 20, y: 0.2, z: 26, radius: 14, label: 'TODA Plaza Terminal' },
    ],
  },
  {
    id: 'baywalk-sprint',
    title: 'Baywalk Coastal Sprint',
    subtitle: 'Flat-out Roxas Blvd run along Manila Bay',
    district: 'baywalk',
    rewardPhp: 9500,
    timeLimitSec: 65,
    recommendedVehicle: 'sportscar',
    startPos: { x: -130, y: 0.2, z: 180 },
    checkpoints: [
      { x: -130, y: 0.2, z: 90, radius: 13, label: 'South Baywalk Gate' },
      { x: -130, y: 0.2, z: -10, radius: 13, label: 'Sunset Promenade' },
      { x: -130, y: 0.2, z: -110, radius: 13, label: 'Baywalk High St' },
      { x: -130, y: 0.2, z: -210, radius: 13, label: 'North Skyline Turnaround' },
      { x: -30, y: 0.2, z: -210, radius: 13, label: 'Bayfront Chicane' },
      { x: -130, y: 0.2, z: -10, radius: 13, label: 'EDSA Sprint Return' },
      { x: -188, y: 0.3, z: 4, radius: 14, label: 'Sunset Pier Finish' },
    ],
  },
  {
    id: 'evade-precinct',
    title: 'Evade the Precinct',
    subtitle: 'Instant 3★ pursuit — clear 3 safehouse checkpoints across Maynila',
    district: 'cbd',
    rewardPhp: 22000,
    timeLimitSec: 120,
    recommendedVehicle: 'police',
    startPos: { x: -30, y: 0.2, z: -110 },
    startWantedStars: 3,
    checkpoints: [
      { x: 70, y: 0.2, z: -110, radius: 14, label: 'Safehouse 1: BGC Tower Alley' },
      { x: 70, y: 0.2, z: 90, radius: 14, label: 'Safehouse 2: Poblacion Depot' },
      { x: -30, y: 0.2, z: -255, radius: 14, label: 'Pasig Bridge Crossing' },
      { x: -135, y: 0.2, z: -330, radius: 16, label: 'Safehouse 3: Tropical Cove' },
    ],
  },
];

export const MISSION_MAP: ReadonlyMap<string, MissionDefinition> = new Map(
  MISSION_DEFINITIONS.map((m) => [m.id, m]),
);

export function getMissionById(id: string): MissionDefinition | undefined {
  return MISSION_MAP.get(id);
}
