import { describe, expect, it, vi } from 'vitest';
import {
  RADIO_STATIONS,
  RadioSystem,
  clampRadioVolume,
  getNextRadioStation,
  getRadioStationInfo,
} from '@/audio/RadioSystem';
import { AudioEngine } from '@/audio/AudioEngine';

describe('RadioSystem pure helpers', () => {
  it('exposes the 5 stations in exact contract order', () => {
    expect(RADIO_STATIONS).toHaveLength(5);
    expect(RADIO_STATIONS.map((s) => s.id)).toEqual([
      'off',
      'baywalk_lofi',
      'bgc_synth',
      'poblacion_funk',
      'manila_ambient',
    ]);

    expect(getRadioStationInfo('off')).toEqual({
      id: 'off',
      freq: 'OFF',
      name: 'Radio Off',
      genre: 'Ambient City',
      bpm: 0,
      trackTitle: 'Manila Bay Live',
    });
    expect(getRadioStationInfo('baywalk_lofi')).toEqual({
      id: 'baywalk_lofi',
      freq: '89.9',
      name: 'Baywalk Lo-Fi',
      genre: 'Sunset Chill',
      bpm: 82,
      trackTitle: 'Golden Hour on Roxas',
    });
    expect(getRadioStationInfo('bgc_synth')).toEqual({
      id: 'bgc_synth',
      freq: '94.7',
      name: 'BGC Night Synth',
      genre: 'Synthwave',
      bpm: 118,
      trackTitle: 'Ayala Neon Drift',
    });
    expect(getRadioStationInfo('poblacion_funk')).toEqual({
      id: 'poblacion_funk',
      freq: '101.3',
      name: 'Poblacion Funk',
      genre: 'Manila Groove',
      bpm: 108,
      trackTitle: 'Jeepney Disco',
    });
    expect(getRadioStationInfo('manila_ambient')).toEqual({
      id: 'manila_ambient',
      freq: '105.1',
      name: 'Manila Monsoon FM',
      genre: 'Rainy Ambient',
      bpm: 68,
      trackTitle: 'Pasig Mist & Chords',
    });
  });

  it('wraps forward and backward cleanly in getNextRadioStation', () => {
    expect(getNextRadioStation('off', 1)).toBe('baywalk_lofi');
    expect(getNextRadioStation('baywalk_lofi', 1)).toBe('bgc_synth');
    expect(getNextRadioStation('bgc_synth', 1)).toBe('poblacion_funk');
    expect(getNextRadioStation('poblacion_funk', 1)).toBe('manila_ambient');
    expect(getNextRadioStation('manila_ambient', 1)).toBe('off');

    expect(getNextRadioStation('off', -1)).toBe('manila_ambient');
    expect(getNextRadioStation('manila_ambient', -1)).toBe('poblacion_funk');
    expect(getNextRadioStation('poblacion_funk', -1)).toBe('bgc_synth');
    expect(getNextRadioStation('bgc_synth', -1)).toBe('baywalk_lofi');
    expect(getNextRadioStation('baywalk_lofi', -1)).toBe('off');

    // Default direction is forward
    expect(getNextRadioStation('off')).toBe('baywalk_lofi');
  });

  it('clamps volume to [0, 1] and handles NaN/Infinity', () => {
    expect(clampRadioVolume(0.5)).toBe(0.5);
    expect(clampRadioVolume(0)).toBe(0);
    expect(clampRadioVolume(1)).toBe(1);
    expect(clampRadioVolume(-0.4)).toBe(0);
    expect(clampRadioVolume(1.8)).toBe(1);
    expect(clampRadioVolume(Number.NaN)).toBe(0);
    expect(clampRadioVolume(-Infinity)).toBe(0);
    expect(clampRadioVolume(Infinity)).toBe(1);
  });
});

describe('RadioSystem headless lifecycle (no AudioContext)', () => {
  it('updates station, volume, mute, update, and dispose safely', () => {
    const radio = new RadioSystem();

    const initial = radio.getState();
    expect(initial.stationId).toBe('off');
    expect(initial.freq).toBe('OFF');
    expect(initial.isPlaying).toBe(false);
    expect(initial.volume).toBeGreaterThanOrEqual(0);
    expect(initial.volume).toBeLessThanOrEqual(1);

    const s1 = radio.setStation('bgc_synth');
    expect(s1.stationId).toBe('bgc_synth');
    expect(s1.freq).toBe('94.7');
    expect(s1.name).toBe('BGC Night Synth');
    expect(s1.trackTitle).toBe('Ayala Neon Drift');
    expect(s1.isPlaying).toBe(true);

    const s2 = radio.cycleStation(1);
    expect(s2.stationId).toBe('poblacion_funk');
    expect(s2.isPlaying).toBe(true);

    const s3 = radio.cycleStation(-1);
    expect(s3.stationId).toBe('bgc_synth');

    expect(radio.setVolume(1.4).volume).toBe(1);
    expect(radio.setVolume(-0.2).volume).toBe(0);
    expect(radio.setVolume(Number.NaN).volume).toBe(0);
    expect(radio.setVolume(0.72).volume).toBe(0.72);

    // Must not throw without AudioContext
    expect(() => radio.setMuted(true)).not.toThrow();
    expect(() => radio.update(0.016, true)).not.toThrow();
    expect(() => radio.update(0.016, false)).not.toThrow();

    radio.dispose();
    expect(radio.getState().isPlaying).toBe(false);
    expect(() => radio.update(0.016, true)).not.toThrow();
  });

  it('integrates safely through AudioEngine without AudioContext', () => {
    const engine = new AudioEngine();
    expect(engine.getRadioState().stationId).toBe('off');
    expect(engine.setRadioStation('baywalk_lofi').freq).toBe('89.9');
    expect(engine.cycleRadioStation(-1).stationId).toBe('off');
    expect(engine.cycleRadioStation(1).stationId).toBe('baywalk_lofi');
    expect(engine.setRadioVolume(0.8).volume).toBe(0.8);

    expect(() =>
      engine.update({
        inVehicle: true,
        vehicleType: 'jeepney',
        speedKmh: 60,
        rainIntensity: 0.4,
        distanceToShore: 30,
        drifting: true,
      })
    ).not.toThrow();
    expect(() => engine.playCheckpoint()).not.toThrow();
    expect(() => engine.playMissionComplete()).not.toThrow();
    expect(() => engine.playMissionFail()).not.toThrow();
    expect(() => engine.playShutter()).not.toThrow();
    expect(() => engine.dispose()).not.toThrow();
  });

  it('exposes Phase 7 race/achievement SFX methods and safely no-ops without AudioContext', () => {
    const engine = new AudioEngine();
    expect(typeof engine.playRaceCountdown).toBe('function');
    expect(typeof engine.playLapChime).toBe('function');
    expect(typeof engine.playAchievement).toBe('function');
    expect(typeof engine.playPodiumFinish).toBe('function');

    expect(() => engine.playRaceCountdown(false)).not.toThrow();
    expect(() => engine.playRaceCountdown(true)).not.toThrow();
    expect(() => engine.playLapChime()).not.toThrow();
    expect(() => engine.playAchievement()).not.toThrow();
    expect(() => engine.playPodiumFinish(true)).not.toThrow();
    expect(() => engine.playPodiumFinish(false)).not.toThrow();
    expect(() => engine.dispose()).not.toThrow();
  });

  it('exposes Phase 8 collectible/firework SFX methods and safely no-ops when unavailable, locked, or muted', () => {
    const engine = new AudioEngine();
    expect(typeof engine.playCollectiblePickup).toBe('function');
    expect(typeof engine.playFireworkBurst).toBe('function');

    // Unavailable / locked AudioContext
    expect(() => engine.unlock()).not.toThrow();
    expect(() => engine.playCollectiblePickup()).not.toThrow();
    expect(() => engine.playCollectiblePickup(false)).not.toThrow();
    expect(() => engine.playCollectiblePickup(true)).not.toThrow();
    expect(() => engine.playFireworkBurst()).not.toThrow();

    // Muted while locked
    expect(() => engine.setMuted(true)).not.toThrow();
    expect(() => engine.playCollectiblePickup()).not.toThrow();
    expect(() => engine.playCollectiblePickup(true)).not.toThrow();
    expect(() => engine.playFireworkBurst()).not.toThrow();
    expect(() => engine.dispose()).not.toThrow();
  });

  it('schedules Phase 8 SFX nodes cleanly when unlocked and skips them when muted', () => {
    let oscCount = 0;
    let bufSrcCount = 0;

    const makeParam = (initial = 0) => ({
      value: initial,
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
      setTargetAtTime: vi.fn(),
    });

    class FakeAudioContext {
      state = 'running';
      currentTime = 0;
      sampleRate = 44100;
      destination = {};
      createGain() {
        return { gain: makeParam(0), connect: vi.fn(), disconnect: vi.fn() };
      }
      createOscillator() {
        oscCount++;
        return {
          type: 'sine' as OscillatorType,
          frequency: makeParam(440),
          connect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
        };
      }
      createBiquadFilter() {
        return {
          type: 'lowpass' as BiquadFilterType,
          frequency: makeParam(1000),
          Q: makeParam(1),
          connect: vi.fn(),
        };
      }
      createBuffer(_channels: number, length: number) {
        const data = new Float32Array(length);
        return { getChannelData: () => data };
      }
      createBufferSource() {
        bufSrcCount++;
        return {
          buffer: null as unknown,
          loop: false,
          connect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
        };
      }
      close = vi.fn();
    }

    vi.stubGlobal('window', { AudioContext: FakeAudioContext });
    try {
      const engine = new AudioEngine();
      engine.unlock();

      // Muted: must not create any new SFX nodes
      const oscBeforeMute = oscCount;
      const bufBeforeMute = bufSrcCount;
      engine.setMuted(true);
      expect(() => engine.playCollectiblePickup(false)).not.toThrow();
      expect(() => engine.playCollectiblePickup(true)).not.toThrow();
      expect(() => engine.playFireworkBurst()).not.toThrow();
      expect(oscCount).toBe(oscBeforeMute);
      expect(bufSrcCount).toBe(bufBeforeMute);

      // Unmuted: standard pickup, jackpot pickup, and firework burst run cleanly
      engine.setMuted(false);

      const oscBeforePickup = oscCount;
      expect(() => engine.playCollectiblePickup()).not.toThrow();
      const standardOscs = oscCount - oscBeforePickup;
      expect(standardOscs).toBeGreaterThanOrEqual(3);

      const oscBeforeJackpot = oscCount;
      expect(() => engine.playCollectiblePickup(true)).not.toThrow();
      const jackpotOscs = oscCount - oscBeforeJackpot;
      expect(jackpotOscs).toBeGreaterThan(standardOscs);

      const oscBeforeFw = oscCount;
      const bufBeforeFw = bufSrcCount;
      expect(() => engine.playFireworkBurst()).not.toThrow();
      expect(oscCount - oscBeforeFw).toBeGreaterThanOrEqual(1);
      expect(bufSrcCount - bufBeforeFw).toBeGreaterThanOrEqual(1);

      expect(() => engine.dispose()).not.toThrow();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
