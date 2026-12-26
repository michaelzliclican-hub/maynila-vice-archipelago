import { describe, expect, it } from 'vitest';
import { CommandBus, parseSnapshot, serializeSnapshot } from '@/engine/CommandBus';
import type { WorldSnapshot } from '@/engine/types';

describe('CommandBus & Snapshot Serialization', () => {
  it('dispatches commands, records history, and executes undo command', () => {
    const bus = new CommandBus();
    const seen: string[] = [];

    bus.setHandler((cmd) => {
      seen.push(cmd.type);
      if (cmd.type === 'SET_WEATHER') {
        return {
          undo: { type: 'SET_WEATHER', weather: 'sunset', rainIntensity: 0 },
        };
      }
      return undefined;
    });

    bus.dispatch({ type: 'SET_WEATHER', weather: 'monsoon', rainIntensity: 0.9 });
    expect(seen).toEqual(['SET_WEATHER']);
    expect(bus.getHistory(5)).toHaveLength(1);

    const undone = bus.undoLast();
    expect(undone).not.toBeNull();
    expect(seen).toEqual(['SET_WEATHER', 'SET_WEATHER']);
    expect(undone?.command).toEqual({
      type: 'SET_WEATHER',
      weather: 'sunset',
      rainIntensity: 0,
    });
    expect(bus.getHistory(5)).toHaveLength(0);
  });

  it('caps command history at 200 entries', () => {
    const bus = new CommandBus();
    for (let i = 0; i < 240; i++) {
      bus.dispatch({ type: 'SET_TIME_OF_DAY', timeOfDay: i % 24 });
    }
    expect(bus.getHistory(300)).toHaveLength(200);
  });

  it('round-trips a valid WorldSnapshot JSON cleanly', () => {
    const snapshot: WorldSnapshot = {
      version: 1,
      name: 'Baywalk Sunset Save',
      seed: 2026,
      savedAt: '2026-12-19T12:00:00.000Z',
      timeOfDay: 17.6,
      weather: 'sunset',
      rainIntensity: 0.15,
      playerPosition: { x: -148, y: 1.4, z: 22 },
      playerYaw: 1.5,
      spawnedVehicles: [
        {
          id: 'hero-jeepney',
          type: 'jeepney',
          label: 'Maynila Pride',
          position: { x: -134, y: 1.4, z: 10 },
          yaw: 0,
          colorIndex: 0,
        },
      ],
    };

    const json = serializeSnapshot(snapshot);
    const parsed = parseSnapshot(json);
    expect(parsed).toEqual(snapshot);
  });

  it('rejects invalid JSON or unsupported snapshot versions', () => {
    expect(() => parseSnapshot('{bad json')).toThrow();
    expect(() =>
      parseSnapshot(
        JSON.stringify({
          version: 99,
          weather: 'sunset',
          playerPosition: { x: 0, y: 0, z: 0 },
        }),
      ),
    ).toThrow(/Unsupported snapshot version/);
    expect(() =>
      parseSnapshot(
        JSON.stringify({
          version: 1,
          weather: 'tornado',
          playerPosition: { x: 0, y: 0, z: 0 },
        }),
      ),
    ).toThrow(/Invalid weather preset/);
  });

  it('dispatches Phase 3 mission, radio, and photo mode commands with summaries', () => {
    const bus = new CommandBus();
    const received: string[] = [];

    bus.setHandler((cmd) => {
      received.push(cmd.type);
      return undefined;
    });

    const startRec = bus.dispatch({ type: 'START_MISSION', missionId: 'baywalk_sprint' });
    expect(startRec.summary).toContain('baywalk_sprint');

    const abandonRec = bus.dispatch({ type: 'ABANDON_MISSION' });
    expect(abandonRec.summary).toMatch(/Abandon mission/i);

    const radioSetRec = bus.dispatch({ type: 'SET_RADIO_STATION', stationId: 'bgc_synth' });
    expect(radioSetRec.summary).toContain('bgc_synth');

    const radioCycleRec = bus.dispatch({ type: 'CYCLE_RADIO_STATION', dir: 1 });
    expect(radioCycleRec.summary).toMatch(/Radio next/i);

    const photoEnterRec = bus.dispatch({ type: 'SET_PHOTO_MODE', active: true });
    expect(photoEnterRec.summary).toMatch(/Photo Mode entered/i);

    const shotRec = bus.dispatch({ type: 'TAKE_SCREENSHOT' });
    expect(shotRec.summary).toMatch(/screenshot/i);

    expect(received).toEqual([
      'START_MISSION',
      'ABANDON_MISSION',
      'SET_RADIO_STATION',
      'CYCLE_RADIO_STATION',
      'SET_PHOTO_MODE',
      'TAKE_SCREENSHOT',
    ]);
    expect(bus.getHistory(10)).toHaveLength(6);
  });

  it('dispatches Phase 5 garage customization and tuning commands with summaries', () => {
    const bus = new CommandBus();
    const received: string[] = [];

    bus.setHandler((cmd) => {
      received.push(cmd.type);
      return undefined;
    });

    const paintRec = bus.dispatch({
      type: 'SET_VEHICLE_PAINT',
      vehicleType: 'sportscar',
      paintId: 'coral_sunset',
    });
    expect(paintRec.summary).toContain('coral_sunset');

    const finishRec = bus.dispatch({
      type: 'SET_VEHICLE_FINISH',
      vehicleType: 'sportscar',
      finish: 'metallic',
    });
    expect(finishRec.summary).toContain('metallic');

    const glowRec = bus.dispatch({
      type: 'SET_VEHICLE_UNDERGLOW',
      vehicleType: 'jeepney',
      underglow: 'cyan',
    });
    expect(glowRec.summary).toContain('cyan');

    const tuneRec = bus.dispatch({
      type: 'UPGRADE_VEHICLE_TUNING',
      vehicleType: 'police',
      stat: 'engineLevel',
    });
    expect(tuneRec.summary).toContain('engineLevel');

    const resetRec = bus.dispatch({
      type: 'RESET_VEHICLE_CUSTOM',
      vehicleType: 'tricycle',
    });
    expect(resetRec.summary).toMatch(/Reset tricycle to stock/i);

    expect(received).toEqual([
      'SET_VEHICLE_PAINT',
      'SET_VEHICLE_FINISH',
      'SET_VEHICLE_UNDERGLOW',
      'UPGRADE_VEHICLE_TUNING',
      'RESET_VEHICLE_CUSTOM',
    ]);
    expect(bus.getHistory(10)).toHaveLength(5);
  });

  it('dispatches Phase 7 race and achievement commands with summaries', () => {
    const bus = new CommandBus();
    const received: string[] = [];

    bus.setHandler((cmd) => {
      received.push(cmd.type);
      return undefined;
    });

    const startRaceRec = bus.dispatch({ type: 'START_RACE', raceId: 'roxas_grand_prix' });
    expect(startRaceRec.summary).toContain('roxas_grand_prix');

    const abandonRaceRec = bus.dispatch({ type: 'ABANDON_RACE' });
    expect(abandonRaceRec.summary).toMatch(/Abandon race/i);

    const resetAchRec = bus.dispatch({ type: 'RESET_ACHIEVEMENTS' });
    expect(resetAchRec.summary).toMatch(/Reset achievements/i);

    expect(received).toEqual(['START_RACE', 'ABANDON_RACE', 'RESET_ACHIEVEMENTS']);
    expect(bus.getHistory(10)).toHaveLength(3);
  });

  it('dispatches Phase 8 collectible and fireworks commands with summaries', () => {
    const bus = new CommandBus();
    const received: string[] = [];

    bus.setHandler((cmd) => {
      received.push(cmd.type);
      return undefined;
    });

    const resetCollectiblesRec = bus.dispatch({ type: 'RESET_COLLECTIBLES' });
    expect(resetCollectiblesRec.summary).toMatch(/Reset collectibles/i);

    const fireworksRec = bus.dispatch({ type: 'LAUNCH_FIREWORKS' });
    expect(fireworksRec.summary).toMatch(/Launch pier fireworks/i);

    expect(received).toEqual(['RESET_COLLECTIBLES', 'LAUNCH_FIREWORKS']);
    expect(bus.getHistory(10)).toHaveLength(2);
  });

  it('dispatches Phase 9 RESET_SPEED_TRAPS command with summary', () => {
    const bus = new CommandBus();
    const received: string[] = [];

    bus.setHandler((cmd) => {
      received.push(cmd.type);
      return undefined;
    });

    const resetRec = bus.dispatch({ type: 'RESET_SPEED_TRAPS' });
    expect(resetRec.summary).toBe('Reset speed traps');
    expect(received).toEqual(['RESET_SPEED_TRAPS']);
    expect(bus.getHistory(10)).toHaveLength(1);
  });
});
