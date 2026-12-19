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
});
