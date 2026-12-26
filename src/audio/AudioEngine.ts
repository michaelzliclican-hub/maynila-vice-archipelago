import type { VehicleType } from '@/engine/types';
import {
  RadioSystem,
  type RadioStationId,
  type RadioStationInfo,
  type RadioState,
  RADIO_STATIONS,
} from '@/audio/RadioSystem';

export { RADIO_STATIONS, type RadioStationId, type RadioStationInfo, type RadioState };

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private surfGain: GainNode | null = null;
  private screechSrc: AudioBufferSourceNode | null = null;
  private screechFilter: BiquadFilterNode | null = null;
  private screechGain: GainNode | null = null;
  private sirenOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private radio = new RadioSystem();
  private muted = false;
  private unlocked = false;

  unlock(): void {
    if (this.unlocked || typeof window === 'undefined') return;
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.35;
      this.masterGain.connect(this.ctx.destination);

      // Engine synth
      this.engineOsc = this.ctx.createOscillator();
      this.engineOsc.type = 'sawtooth';
      this.engineOsc.frequency.value = 55;
      this.engineFilter = this.ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 180;
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;
      this.engineOsc.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.masterGain);
      this.engineOsc.start();

      // Shared white-noise buffer for monsoon rain + coastal ocean surf
      const bufSize = this.ctx.sampleRate * 2;
      const noiseBuf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      let b0 = 0;
      for (let i = 0; i < bufSize; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.96 * b0 + white * 0.04;
        data[i] = b0 * 2.8;
      }

      const rainSrc = this.ctx.createBufferSource();
      rainSrc.buffer = noiseBuf;
      rainSrc.loop = true;
      const rainFilter = this.ctx.createBiquadFilter();
      rainFilter.type = 'bandpass';
      rainFilter.frequency.value = 1100;
      rainFilter.Q.value = 0.7;
      this.rainGain = this.ctx.createGain();
      this.rainGain.gain.value = 0;
      rainSrc.connect(rainFilter);
      rainFilter.connect(this.rainGain);
      this.rainGain.connect(this.masterGain);
      rainSrc.start();

      const surfSrc = this.ctx.createBufferSource();
      surfSrc.buffer = noiseBuf;
      surfSrc.loop = true;
      const surfFilter = this.ctx.createBiquadFilter();
      surfFilter.type = 'lowpass';
      surfFilter.frequency.value = 340;
      this.surfGain = this.ctx.createGain();
      this.surfGain.gain.value = 0;
      surfSrc.connect(surfFilter);
      surfFilter.connect(this.surfGain);
      this.surfGain.connect(this.masterGain);
      surfSrc.start();

      // Tire screech noise bed for handbrake / drift slides
      this.screechSrc = this.ctx.createBufferSource();
      this.screechSrc.buffer = noiseBuf;
      this.screechSrc.loop = true;
      this.screechFilter = this.ctx.createBiquadFilter();
      this.screechFilter.type = 'bandpass';
      this.screechFilter.frequency.value = 1750;
      this.screechFilter.Q.value = 4.2;
      this.screechGain = this.ctx.createGain();
      this.screechGain.gain.value = 0;
      this.screechSrc.connect(this.screechFilter);
      this.screechFilter.connect(this.screechGain);
      this.screechGain.connect(this.masterGain);
      this.screechSrc.start();

      // PNP Police Siren wail oscillator
      this.sirenOsc = this.ctx.createOscillator();
      this.sirenOsc.type = 'triangle';
      this.sirenOsc.frequency.value = 640;
      this.sirenGain = this.ctx.createGain();
      this.sirenGain.gain.value = 0;
      this.sirenOsc.connect(this.sirenGain);
      this.sirenGain.connect(this.masterGain);
      this.sirenOsc.start();

      // Procedural FM Radio attached under masterGain (respects master mute)
      this.radio.attach(this.ctx, this.masterGain);
      this.radio.setMuted(this.muted);

      this.unlocked = true;
    } catch {
      // Ignore audio init errors in restricted environments
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.radio.setMuted(muted);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.35, this.ctx.currentTime, 0.05);
    }
  }

  setRadioStation(id: RadioStationId): RadioState {
    return this.radio.setStation(id);
  }

  cycleRadioStation(dir: 1 | -1 = 1): RadioState {
    return this.radio.cycleStation(dir);
  }

  setRadioVolume(volume: number): RadioState {
    return this.radio.setVolume(volume);
  }

  getRadioState(): RadioState {
    return this.radio.getState();
  }

  update(params: {
    inVehicle: boolean;
    vehicleType: VehicleType | null;
    speedKmh: number;
    rainIntensity: number;
    distanceToShore: number;
    wantedStars?: number;
    nearestPoliceDist?: number;
    drifting?: boolean;
  }): void {
    if (!this.unlocked || !this.ctx || this.ctx.state === 'suspended') return;
    const now = this.ctx.currentTime;

    if (this.engineOsc && this.engineGain && this.engineFilter) {
      if (params.inVehicle && params.vehicleType) {
        const baseFreq =
          params.vehicleType === 'jeepney' ? 48 : params.vehicleType === 'tricycle' ? 86 : 64;
        const maxFreq =
          params.vehicleType === 'jeepney' ? 145 : params.vehicleType === 'tricycle' ? 210 : 240;
        const t = Math.min(1, params.speedKmh / 130);
        this.engineOsc.frequency.setTargetAtTime(baseFreq + (maxFreq - baseFreq) * t, now, 0.08);
        this.engineFilter.frequency.setTargetAtTime(220 + t * 540, now, 0.08);
        this.engineGain.gain.setTargetAtTime(0.08 + t * 0.14, now, 0.1);
      } else {
        this.engineGain.gain.setTargetAtTime(0, now, 0.12);
      }
    }

    if (this.rainGain) {
      this.rainGain.gain.setTargetAtTime(params.rainIntensity * 0.42, now, 0.25);
    }

    if (this.surfGain) {
      const shoreVol = Math.max(0, 1 - params.distanceToShore / 95) * 0.26;
      this.surfGain.gain.setTargetAtTime(shoreVol, now, 0.4);
    }

    if (this.screechGain && this.screechFilter) {
      if (params.inVehicle && params.drifting && params.speedKmh > 24) {
        const slipT = Math.min(1, (params.speedKmh - 24) / 70);
        this.screechFilter.frequency.setTargetAtTime(1520 + slipT * 620, now, 0.06);
        this.screechGain.gain.setTargetAtTime(0.035 + slipT * 0.08, now, 0.05);
      } else {
        this.screechGain.gain.setTargetAtTime(0, now, 0.09);
      }
    }

    if (this.sirenOsc && this.sirenGain) {
      const stars = params.wantedStars ?? 0;
      if (stars > 0) {
        const dist = params.nearestPoliceDist ?? 40;
        const vol = Math.max(0, 1 - dist / 115) * 0.085;
        const freq = 690 + Math.sin(now * 5.2) * 210;
        this.sirenOsc.frequency.setTargetAtTime(freq, now, 0.04);
        this.sirenGain.gain.setTargetAtTime(vol, now, 0.12);
      } else {
        this.sirenGain.gain.setTargetAtTime(0, now, 0.18);
      }
    }

    this.radio.update(0.016, params.inVehicle);
  }

  playCrash(): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.18);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  playHorn(type: VehicleType | null): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    // Classic iconic multi-tone Philippine Jeepney air horn!
    const notes = type === 'jeepney' ? [392, 494, 587] : type === 'tricycle' ? [520] : [330, 415];
    notes.forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type === 'tricycle' ? 'square' : 'sawtooth';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.001, now + i * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.11, now + i * 0.08 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.08 + 0.34);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + i * 0.08);
      osc.stop(now + i * 0.08 + 0.38);
    });
  }

  playThunder(): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(72, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 1.8);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.32, now + 0.14);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 2.1);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 2.2);
  }

  playCheckpoint(): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [587.33, 880]; // D5 -> A5 bright chime
    notes.forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const t = now + i * 0.075;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.16, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.3);
    });
  }

  playMissionComplete(): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 987.77, 1046.5]; // Cmaj7 flourish
    notes.forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const t = now + i * 0.085;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = i === notes.length - 1 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.15, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + (i === notes.length - 1 ? 0.65 : 0.34));
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.68);
    });
  }

  playMissionFail(): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [293.66, 261.63, 207.65]; // D4 -> C4 -> G#3 descending sting
    notes.forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const t = now + i * 0.14;
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, t);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(640, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.11, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + (i === notes.length - 1 ? 0.55 : 0.24));
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.58);
    });
  }

  playShutter(): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    // Crisp mechanical shutter noise burst
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * 0.055));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(2200, now);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.055);

    // Subtle mechanical mirror click thump
    const click = this.ctx.createOscillator();
    const clickGain = this.ctx.createGain();
    click.type = 'triangle';
    click.frequency.setValueAtTime(320, now);
    click.frequency.exponentialRampToValueAtTime(95, now + 0.03);
    clickGain.gain.setValueAtTime(0.14, now);
    clickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.035);
    click.connect(clickGain);
    clickGain.connect(this.masterGain);
    click.start(now);
    click.stop(now + 0.04);
  }

  playRaceCountdown(isGo: boolean): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    if (!isGo) {
      // Crisp 440Hz countdown beep (3 / 2 / 1)
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(440, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.16, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.18);
      return;
    }

    // Bright uplifting dual-osc 880Hz + 1320Hz GO! chord
    const tones: Array<{ freq: number; type: OscillatorType; peak: number }> = [
      { freq: 880, type: 'triangle', peak: 0.15 },
      { freq: 1320, type: 'sine', peak: 0.12 },
    ];
    tones.forEach(({ freq, type, peak }) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(peak, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.45);
    });
  }

  playLapChime(): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [587.33, 739.99, 880]; // D5 -> F#5 -> A5
    notes.forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const t = now + i * 0.075;
      const isLast = i === notes.length - 1;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = isLast ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.15, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, t + (isLast ? 0.44 : 0.3));
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + (isLast ? 0.46 : 0.32));
    });
  }

  playAchievement(): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5]; // C5 -> E5 -> G5 -> C6
    notes.forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const t = now + i * 0.07;
      const isLast = i === notes.length - 1;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = isLast ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.14, t + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.001, t + (isLast ? 0.72 : 0.42));
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + (isLast ? 0.75 : 0.45));
    });

    // Subtle golden shimmer overtone on the final C6
    const shimmer = this.ctx.createOscillator();
    const shimmerGain = this.ctx.createGain();
    const shimmerStart = now + (notes.length - 1) * 0.07;
    shimmer.type = 'sine';
    shimmer.frequency.setValueAtTime(2093, shimmerStart); // C7
    shimmerGain.gain.setValueAtTime(0.001, shimmerStart);
    shimmerGain.gain.linearRampToValueAtTime(0.055, shimmerStart + 0.025);
    shimmerGain.gain.exponentialRampToValueAtTime(0.001, shimmerStart + 0.68);
    shimmer.connect(shimmerGain);
    shimmerGain.connect(this.masterGain);
    shimmer.start(shimmerStart);
    shimmer.stop(shimmerStart + 0.7);
  }

  playPodiumFinish(won: boolean): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    if (won) {
      // Celebratory major fanfare (1st-3rd podium)
      const events: Array<{ freq: number; delay: number; dur: number; type: OscillatorType; peak: number }> = [
        { freq: 523.25, delay: 0.0, dur: 0.16, type: 'triangle', peak: 0.13 }, // C5
        { freq: 659.25, delay: 0.1, dur: 0.16, type: 'triangle', peak: 0.13 }, // E5
        { freq: 783.99, delay: 0.2, dur: 0.18, type: 'triangle', peak: 0.14 }, // G5
        // Sustained major resolution chord
        { freq: 523.25, delay: 0.34, dur: 0.72, type: 'triangle', peak: 0.1 }, // C5
        { freq: 659.25, delay: 0.34, dur: 0.72, type: 'triangle', peak: 0.1 }, // E5
        { freq: 783.99, delay: 0.34, dur: 0.72, type: 'triangle', peak: 0.1 }, // G5
        { freq: 1046.5, delay: 0.34, dur: 0.82, type: 'sine', peak: 0.14 }, // C6
      ];
      events.forEach(({ freq, delay, dur, type, peak }) => {
        if (!this.ctx || !this.masterGain) return;
        const t = now + delay;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(peak, t + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
        osc.connect(gain);
        gain.connect(this.masterGain);
        osc.start(t);
        osc.stop(t + dur + 0.03);
      });
      return;
    }

    // Gentle descending two-note chord otherwise
    const notes: Array<{ freq: number; delay: number; dur: number }> = [
      { freq: 392.0, delay: 0.0, dur: 0.5 }, // G4
      { freq: 329.63, delay: 0.16, dur: 0.56 }, // E4
    ];
    notes.forEach(({ freq, delay, dur }) => {
      if (!this.ctx || !this.masterGain) return;
      const t = now + delay;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.11, t + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + dur + 0.03);
    });
  }

  playCollectiblePickup(isJackpot = false): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    // Bright warm Manila gold sampaguita chime arpeggio (D major pentatonic)
    const notes: Array<{ freq: number; delay: number; dur: number; type: OscillatorType; peak: number }> =
      isJackpot
        ? [
            { freq: 587.33, delay: 0.0, dur: 0.34, type: 'triangle', peak: 0.11 }, // D5
            { freq: 739.99, delay: 0.048, dur: 0.36, type: 'triangle', peak: 0.115 }, // F#5
            { freq: 880.0, delay: 0.096, dur: 0.4, type: 'triangle', peak: 0.12 }, // A5
            { freq: 987.77, delay: 0.144, dur: 0.44, type: 'sine', peak: 0.11 }, // B5
            { freq: 1174.66, delay: 0.192, dur: 0.62, type: 'sine', peak: 0.13 }, // D6
            { freq: 1479.98, delay: 0.245, dur: 0.7, type: 'sine', peak: 0.09 }, // F#6
            // Jubilant rising sparkle overtones
            { freq: 1760.0, delay: 0.27, dur: 0.72, type: 'sine', peak: 0.048 }, // A6
            { freq: 2349.32, delay: 0.31, dur: 0.82, type: 'sine', peak: 0.04 }, // D7
          ]
        : [
            { freq: 587.33, delay: 0.0, dur: 0.24, type: 'triangle', peak: 0.11 }, // D5
            { freq: 880.0, delay: 0.055, dur: 0.3, type: 'triangle', peak: 0.115 }, // A5
            { freq: 1174.66, delay: 0.11, dur: 0.42, type: 'sine', peak: 0.12 }, // D6
            // Delicate golden shimmer overtone
            { freq: 2349.32, delay: 0.125, dur: 0.38, type: 'sine', peak: 0.032 }, // D7
          ];

    notes.forEach(({ freq, delay, dur, type, peak }) => {
      if (!this.ctx || !this.masterGain) return;
      const t = now + delay;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(peak, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + dur + 0.03);
    });
  }

  playFireworkBurst(): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    // Soft crisp filtered-noise sky pop
    const popDur = 0.28;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * popDur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const env = Math.pow(1 - i / len, 2.2);
      data[i] = (Math.random() * 2 - 1) * env;
    }

    const noiseSrc = this.ctx.createBufferSource();
    noiseSrc.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1650, now);
    filter.frequency.exponentialRampToValueAtTime(560, now + popDur);
    filter.Q.setValueAtTime(0.9, now);
    const popGain = this.ctx.createGain();
    popGain.gain.setValueAtTime(0.001, now);
    popGain.gain.linearRampToValueAtTime(0.14, now + 0.008);
    popGain.gain.exponentialRampToValueAtTime(0.001, now + popDur);
    noiseSrc.connect(filter);
    filter.connect(popGain);
    popGain.connect(this.masterGain);
    noiseSrc.start(now);
    noiseSrc.stop(now + popDur + 0.02);

    // Subtle soft sparkle tail for ambient bloom
    const tailSrc = this.ctx.createBufferSource();
    tailSrc.buffer = buf;
    const tailFilter = this.ctx.createBiquadFilter();
    tailFilter.type = 'highpass';
    tailFilter.frequency.setValueAtTime(2400, now + 0.055);
    const tailGain = this.ctx.createGain();
    tailGain.gain.setValueAtTime(0.001, now + 0.055);
    tailGain.gain.linearRampToValueAtTime(0.042, now + 0.075);
    tailGain.gain.exponentialRampToValueAtTime(0.001, now + 0.27);
    tailSrc.connect(tailFilter);
    tailFilter.connect(tailGain);
    tailGain.connect(this.masterGain);
    tailSrc.start(now + 0.055);
    tailSrc.stop(now + 0.29);

    // Subtle warm low thump (sine sweep, gentle and non-clipping)
    const thump = this.ctx.createOscillator();
    const thumpGain = this.ctx.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(118, now);
    thump.frequency.exponentialRampToValueAtTime(38, now + 0.22);
    thumpGain.gain.setValueAtTime(0.001, now);
    thumpGain.gain.linearRampToValueAtTime(0.15, now + 0.008);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    thump.connect(thumpGain);
    thumpGain.connect(this.masterGain);
    thump.start(now);
    thump.stop(now + 0.28);
  }

  playSpeedTrapFlash(stars: 0 | 1 | 2 | 3 = 1): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    // Crisp DSLR-like mechanical shutter click (~18ms high-pass noise burst)
    const clickDur = 0.018;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * clickDur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 1.8);
    }

    const noiseSrc = this.ctx.createBufferSource();
    noiseSrc.buffer = buf;
    const hpFilter = this.ctx.createBiquadFilter();
    hpFilter.type = 'highpass';
    hpFilter.frequency.setValueAtTime(2800, now);
    const clickGain = this.ctx.createGain();
    clickGain.gain.setValueAtTime(0.13, now);
    clickGain.gain.exponentialRampToValueAtTime(0.001, now + clickDur);
    noiseSrc.connect(hpFilter);
    hpFilter.connect(clickGain);
    clickGain.connect(this.masterGain);
    noiseSrc.start(now);
    noiseSrc.stop(now + clickDur + 0.004);

    // Bright radar confirmation chime rising with star tier (peaks <= 0.14)
    const chimeStart = now + 0.03;
    const noteTable: Record<
      0 | 1 | 2 | 3,
      Array<{ freq: number; delay: number; dur: number; type: OscillatorType; peak: number }>
    > = {
      0: [
        { freq: 740.0, delay: 0.0, dur: 0.13, type: 'sine', peak: 0.075 }, // F#5 subtle beep
      ],
      1: [
        { freq: 659.25, delay: 0.0, dur: 0.2, type: 'triangle', peak: 0.11 }, // E5
        { freq: 987.77, delay: 0.065, dur: 0.28, type: 'sine', peak: 0.115 }, // B5
      ],
      2: [
        { freq: 659.25, delay: 0.0, dur: 0.2, type: 'triangle', peak: 0.11 }, // E5
        { freq: 880.0, delay: 0.055, dur: 0.24, type: 'triangle', peak: 0.12 }, // A5
        { freq: 1174.66, delay: 0.11, dur: 0.36, type: 'sine', peak: 0.125 }, // D6
      ],
      3: [
        { freq: 587.33, delay: 0.0, dur: 0.56, type: 'triangle', peak: 0.095 }, // D5
        { freq: 739.99, delay: 0.045, dur: 0.54, type: 'triangle', peak: 0.105 }, // F#5
        { freq: 880.0, delay: 0.09, dur: 0.52, type: 'triangle', peak: 0.115 }, // A5
        { freq: 1174.66, delay: 0.135, dur: 0.62, type: 'sine', peak: 0.135 }, // D6
      ],
    };

    const notes = noteTable[stars] ?? noteTable[1];
    notes.forEach(({ freq, delay, dur, type, peak }) => {
      if (!this.ctx || !this.masterGain) return;
      const t = chimeStart + delay;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(peak, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    });
  }

  dispose(): void {
    this.radio.dispose();
    try {
      this.engineOsc?.stop();
      this.screechSrc?.stop();
      this.sirenOsc?.stop();
      this.ctx?.close();
    } catch {
      // ignore
    }
    this.ctx = null;
    this.unlocked = false;
  }
}
