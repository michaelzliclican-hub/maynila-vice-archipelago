export type RadioStationId =
  | 'off'
  | 'baywalk_lofi'
  | 'bgc_synth'
  | 'poblacion_funk'
  | 'manila_ambient';

export interface RadioStationInfo {
  id: RadioStationId;
  freq: string;
  name: string;
  genre: string;
  bpm: number;
  trackTitle: string;
}

export interface RadioState {
  stationId: RadioStationId;
  freq: string;
  name: string;
  trackTitle: string;
  volume: number;
  isPlaying: boolean;
}

export const RADIO_STATIONS: ReadonlyArray<RadioStationInfo> = [
  {
    id: 'off',
    freq: 'OFF',
    name: 'Radio Off',
    genre: 'Ambient City',
    bpm: 0,
    trackTitle: 'Manila Bay Live',
  },
  {
    id: 'baywalk_lofi',
    freq: '89.9',
    name: 'Baywalk Lo-Fi',
    genre: 'Sunset Chill',
    bpm: 82,
    trackTitle: 'Golden Hour on Roxas',
  },
  {
    id: 'bgc_synth',
    freq: '94.7',
    name: 'BGC Night Synth',
    genre: 'Synthwave',
    bpm: 118,
    trackTitle: 'Ayala Neon Drift',
  },
  {
    id: 'poblacion_funk',
    freq: '101.3',
    name: 'Poblacion Funk',
    genre: 'Manila Groove',
    bpm: 108,
    trackTitle: 'Jeepney Disco',
  },
  {
    id: 'manila_ambient',
    freq: '105.1',
    name: 'Manila Monsoon FM',
    genre: 'Rainy Ambient',
    bpm: 68,
    trackTitle: 'Pasig Mist & Chords',
  },
] as const;

export function getRadioStationInfo(id: RadioStationId): RadioStationInfo {
  return RADIO_STATIONS.find((s) => s.id === id) ?? RADIO_STATIONS[0];
}

export function getNextRadioStation(id: RadioStationId, dir: 1 | -1 = 1): RadioStationId {
  const idx = RADIO_STATIONS.findIndex((s) => s.id === id);
  const start = idx === -1 ? 0 : idx;
  const len = RADIO_STATIONS.length;
  return RADIO_STATIONS[(start + dir + len) % len].id;
}

export function clampRadioVolume(v: number): number {
  if (!Number.isFinite(v)) {
    return v === Infinity ? 1 : 0;
  }
  return Math.min(1, Math.max(0, v));
}

// MIDI note number -> frequency (Hz)
function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// Musical patterns (4 bars = 64 sixteenth steps)
const LOFI_CHORDS: number[][] = [
  [53, 57, 60, 64], // Fmaj7
  [52, 55, 59, 62], // Em7
  [50, 53, 57, 60], // Dm7
  [48, 52, 55, 59], // Cmaj7
];
const LOFI_BASS = [41, 40, 38, 36];
const LOFI_LEAD: (number | null)[] = [
  72, null, null, 74, null, null, 76, null, null, 72, null, null, 69, null, null, null,
  71, null, null, 72, null, null, 74, null, null, 71, null, null, 67, null, null, null,
  69, null, null, 72, null, null, 74, null, null, 76, null, null, 72, null, null, null,
  67, null, null, 71, null, null, 72, null, null, null, 74, null, 72, null, null, null,
];

const SYNTH_CHORDS: number[][] = [
  [57, 60, 64], // Am
  [53, 57, 60], // F
  [48, 52, 55], // C
  [55, 59, 62], // G
];
const SYNTH_BASS = [33, 29, 36, 31];
const SYNTH_ARP: number[][] = [
  [57, 60, 64, 69, 64, 60, 64, 72],
  [53, 57, 60, 65, 60, 57, 60, 69],
  [48, 52, 55, 60, 55, 52, 55, 64],
  [55, 59, 62, 67, 62, 59, 62, 71],
];

const FUNK_CHORDS: number[][] = [
  [52, 55, 59, 62], // Em7
  [57, 61, 64, 67], // A7
  [50, 53, 57, 60], // Dm7
  [55, 59, 62, 65], // G7
];
const FUNK_BASS_BARS: number[][] = [
  [40, 0, 52, 0, 40, 43, 0, 45, 40, 0, 52, 0, 47, 0, 45, 43],
  [45, 0, 57, 0, 45, 48, 0, 50, 45, 0, 57, 0, 52, 0, 50, 48],
  [38, 0, 50, 0, 38, 41, 0, 43, 38, 0, 50, 0, 45, 0, 43, 41],
  [43, 0, 55, 0, 43, 47, 0, 48, 43, 0, 55, 0, 50, 0, 47, 45],
];
const FUNK_RIFF: (number | null)[] = [
  null, null, 76, null, null, 74, 71, null, null, null, 72, null, null, 71, null, 67,
  null, null, 73, null, null, 71, 69, null, null, null, 76, null, 74, null, 73, null,
  null, null, 74, null, null, 72, 69, null, null, null, 71, null, null, 69, null, 65,
  null, null, 71, null, null, 74, 76, null, 74, null, 71, null, null, 67, null, null,
];

const AMBIENT_CHORDS: number[][] = [
  [48, 55, 59, 62, 64], // Cmaj9
  [45, 52, 55, 59, 60], // Am9
  [41, 48, 52, 57, 60], // Fmaj7
  [40, 47, 50, 55, 59], // Em7
];
const AMBIENT_BASS = [36, 33, 29, 28];
const AMBIENT_DROPS: (number | null)[] = [
  76, null, null, null, null, null, 79, null, null, null, null, 74, null, null, null, null,
  null, null, 72, null, null, null, null, null, 76, null, null, null, null, 71, null, null,
  74, null, null, null, null, 76, null, null, null, null, 72, null, null, null, null, null,
  null, null, 71, null, null, null, 74, null, null, null, null, null, 67, null, null, null,
];

export class RadioSystem {
  private ctx: AudioContext | null = null;
  private radioGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private stationId: RadioStationId = 'off';
  private volume = 0.65;
  private muted = false;
  private lastInVehicle = false;
  private stepIndex = 0;
  private nextStepTime = 0;
  private disposed = false;
  private activeSources = new Set<AudioScheduledSourceNode>();

  attach(ctx: AudioContext, destination: AudioNode): void {
    if (this.disposed) {
      this.disposed = false;
    }
    this.ctx = ctx;
    this.radioGain = ctx.createGain();
    this.radioGain.gain.value = 0;
    this.radioGain.connect(destination);

    // Reusable noise buffer for hats, snares, claps, and ambient brush textures
    const bufLen = Math.max(1, Math.floor(ctx.sampleRate * 0.6));
    this.noiseBuffer = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const channel = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      channel[i] = Math.random() * 2 - 1;
    }

    this.nextStepTime = ctx.currentTime + 0.05;
    this.applyGain(this.lastInVehicle);
  }

  setStation(id: RadioStationId): RadioState {
    const valid = getRadioStationInfo(id).id;
    const changed = valid !== this.stationId;
    this.stationId = valid;

    if (changed) {
      this.stopActiveSources();
      this.stepIndex = 0;
      if (this.ctx) {
        this.nextStepTime = this.ctx.currentTime + 0.03;
      }
    }

    this.applyGain(this.lastInVehicle);
    return this.getState();
  }

  cycleStation(dir: 1 | -1 = 1): RadioState {
    return this.setStation(getNextRadioStation(this.stationId, dir));
  }

  setVolume(volume: number): RadioState {
    this.volume = clampRadioVolume(volume);
    this.applyGain(this.lastInVehicle);
    return this.getState();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyGain(this.lastInVehicle);
  }

  update(dt: number, inVehicle: boolean): void {
    this.lastInVehicle = inVehicle;
    if (this.disposed || !this.ctx || !this.radioGain || this.ctx.state === 'suspended') {
      return;
    }

    this.applyGain(inVehicle);
    if (this.stationId === 'off') {
      return;
    }

    const station = getRadioStationInfo(this.stationId);
    if (station.bpm <= 0) {
      return;
    }

    const now = this.ctx.currentTime;
    const stepDur = 60 / station.bpm / 4; // 16th note duration

    // Prevent catch-up burst after tab throttling or suspend/resume
    if (this.nextStepTime < now - 0.1 || this.nextStepTime > now + 1.0) {
      this.nextStepTime = now + 0.02;
    }

    const lookahead = Math.max(0.12, Math.min(0.25, Math.max(0, dt) * 4));
    let scheduled = 0;
    while (this.nextStepTime < now + lookahead && scheduled < 8) {
      this.scheduleStep(this.stationId, this.stepIndex, this.nextStepTime, stepDur);
      this.stepIndex = (this.stepIndex + 1) % 64;
      this.nextStepTime += stepDur;
      scheduled++;
    }
  }

  getState(): RadioState {
    const info = getRadioStationInfo(this.stationId);
    return {
      stationId: info.id,
      freq: info.freq,
      name: info.name,
      trackTitle: info.trackTitle,
      volume: this.volume,
      isPlaying: info.id !== 'off' && !this.disposed,
    };
  }

  dispose(): void {
    this.disposed = true;
    this.stopActiveSources();
    try {
      this.radioGain?.disconnect();
    } catch {
      // ignore disconnect errors during teardown
    }
    this.radioGain = null;
    this.noiseBuffer = null;
    this.ctx = null;
  }

  private applyGain(inVehicle: boolean): void {
    if (!this.ctx || !this.radioGain) return;
    const duckFactor = inVehicle ? 1.0 : 0.45;
    const target =
      this.disposed || this.muted || this.stationId === 'off'
        ? 0
        : this.volume * duckFactor * 0.48;
    try {
      this.radioGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.08);
    } catch {
      // ignore if context already closed
    }
  }

  private trackSource(src: AudioScheduledSourceNode, cleanupNodes: AudioNode[]): void {
    this.activeSources.add(src);
    src.onended = () => {
      this.activeSources.delete(src);
      for (const node of cleanupNodes) {
        try {
          node.disconnect();
        } catch {
          // ignore
        }
      }
    };
  }

  private stopActiveSources(): void {
    for (const src of this.activeSources) {
      try {
        src.stop();
      } catch {
        // already stopped
      }
    }
    this.activeSources.clear();
  }

  private scheduleStep(
    stationId: RadioStationId,
    step: number,
    time: number,
    stepDur: number
  ): void {
    const bar = Math.floor(step / 16) % 4;
    const beatStep = step % 16;

    switch (stationId) {
      case 'baywalk_lofi':
        this.scheduleLofiStep(step, bar, beatStep, time, stepDur);
        break;
      case 'bgc_synth':
        this.scheduleSynthStep(step, bar, beatStep, time, stepDur);
        break;
      case 'poblacion_funk':
        this.scheduleFunkStep(step, bar, beatStep, time, stepDur);
        break;
      case 'manila_ambient':
        this.scheduleAmbientStep(step, bar, beatStep, time, stepDur);
        break;
      case 'off':
        break;
    }
  }

  private scheduleLofiStep(
    step: number,
    bar: number,
    beatStep: number,
    time: number,
    stepDur: number
  ): void {
    const swing = beatStep % 2 === 1 ? stepDur * 0.14 : 0;
    const t = time + swing;

    if (beatStep === 0) {
      this.playChord(LOFI_CHORDS[bar], time, stepDur * 15.2, 'triangle', 0.09, 780, 0.08);
      this.playTone(midiToFreq(LOFI_BASS[bar]), time, stepDur * 6.5, 'sine', 0.24, 240, 0.03);
    } else if (beatStep === 10) {
      this.playTone(midiToFreq(LOFI_BASS[bar] + 7), t, stepDur * 3.5, 'sine', 0.18, 220, 0.02);
    }

    if (beatStep === 0 || beatStep === 10) {
      this.playKick(t, 0.34, 110, 42, 0.22);
    }
    if (beatStep === 4 || beatStep === 12) {
      this.playNoiseDrum(t, 0.11, 1300, 'bandpass', 0.8, 0.12);
    }
    if (beatStep % 2 === 0) {
      this.playNoiseDrum(t, 0.045, 5200, 'highpass', 1.2, 0.04);
    }

    const lead = LOFI_LEAD[step];
    if (lead !== null) {
      this.playTone(midiToFreq(lead), t, stepDur * 2.8, 'sine', 0.085, 1900, 0.015);
    }
  }

  private scheduleSynthStep(
    _step: number,
    bar: number,
    beatStep: number,
    time: number,
    stepDur: number
  ): void {
    if (beatStep === 0) {
      this.playChord(SYNTH_CHORDS[bar], time, stepDur * 15.5, 'sawtooth', 0.055, 1050, 0.06);
    }

    // Driving 8th-note synthwave bass
    if (beatStep % 2 === 0) {
      const octaveUp = (beatStep / 2) % 2 === 1 ? 12 : 0;
      this.playPluckBass(
        midiToFreq(SYNTH_BASS[bar] + octaveUp),
        time,
        stepDur * 1.7,
        0.2,
        140,
        760
      );
    }

    // Shimmering 16th-note arpeggio
    const arp = SYNTH_ARP[bar];
    const arpNote = arp[beatStep % arp.length];
    this.playTone(midiToFreq(arpNote), time, stepDur * 0.88, 'triangle', 0.075, 2400, 0.006);

    // Classic four-on-the-floor + gated snare + crisp hats
    if (beatStep % 4 === 0) {
      this.playKick(time, 0.36, 155, 46, 0.19);
    }
    if (beatStep === 4 || beatStep === 12) {
      this.playNoiseDrum(time, 0.18, 1950, 'bandpass', 0.65, 0.16);
    }
    if (beatStep % 2 === 1) {
      this.playNoiseDrum(time, 0.06, 7600, 'highpass', 1.1, 0.05);
    }
  }

  private scheduleFunkStep(
    step: number,
    bar: number,
    beatStep: number,
    time: number,
    stepDur: number
  ): void {
    // Tight syncopated octave bass
    const bassNote = FUNK_BASS_BARS[bar][beatStep];
    if (bassNote > 0) {
      this.playPluckBass(midiToFreq(bassNote), time, stepDur * 0.92, 0.22, 180, 1200);
    }

    // Offbeat disco-funk chord stabs
    if (beatStep === 2 || beatStep === 6 || beatStep === 10 || beatStep === 14) {
      this.playChord(FUNK_CHORDS[bar], time, stepDur * 0.85, 'sawtooth', 0.06, 1650, 0.01);
    }

    // Disco drum groove
    if (beatStep % 4 === 0) {
      this.playKick(time, 0.34, 140, 48, 0.18);
    }
    if (beatStep === 4 || beatStep === 12) {
      this.playNoiseDrum(time, 0.14, 2400, 'bandpass', 0.9, 0.14);
    }
    const hatAccent = beatStep % 2 === 0 ? 0.045 : 0.075;
    this.playNoiseDrum(time, beatStep % 4 === 2 ? 0.095 : 0.04, 6800, 'highpass', 1.0, hatAccent);

    const riff = FUNK_RIFF[step];
    if (riff !== null) {
      this.playTone(midiToFreq(riff), time, stepDur * 1.1, 'square', 0.045, 2200, 0.008);
    }
  }

  private scheduleAmbientStep(
    step: number,
    bar: number,
    beatStep: number,
    time: number,
    stepDur: number
  ): void {
    if (beatStep === 0) {
      this.playChord(AMBIENT_CHORDS[bar], time, stepDur * 17.5, 'sine', 0.07, 680, 0.45);
      this.playChord(AMBIENT_CHORDS[bar], time, stepDur * 17.0, 'triangle', 0.028, 520, 0.55);
      this.playTone(midiToFreq(AMBIENT_BASS[bar]), time, stepDur * 14, 'sine', 0.18, 190, 0.35);
    }

    if (step % 32 === 0) {
      this.playNoiseDrum(time, stepDur * 6, 850, 'bandpass', 0.5, 0.025);
    }

    const drop = AMBIENT_DROPS[step];
    if (drop !== null) {
      this.playTone(midiToFreq(drop), time, stepDur * 5.2, 'sine', 0.065, 2400, 0.02);
    }
  }

  private playTone(
    freq: number,
    startTime: number,
    duration: number,
    type: OscillatorType,
    peakGain: number,
    cutoffHz: number,
    attack: number
  ): void {
    if (!this.ctx || !this.radioGain) return;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoffHz, startTime);

    const safeAttack = Math.min(attack, duration * 0.45);
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + safeAttack);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.radioGain);

    this.trackSource(osc, [osc, filter, gain]);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  private playChord(
    midiNotes: number[],
    startTime: number,
    duration: number,
    type: OscillatorType,
    perNoteGain: number,
    cutoffHz: number,
    attack: number
  ): void {
    for (let i = 0; i < midiNotes.length; i++) {
      const detune = (i - (midiNotes.length - 1) / 2) * 0.08;
      this.playTone(
        midiToFreq(midiNotes[i] + detune * 0.06),
        startTime,
        duration,
        type,
        perNoteGain,
        cutoffHz,
        attack
      );
    }
  }

  private playPluckBass(
    freq: number,
    startTime: number,
    duration: number,
    peakGain: number,
    minCutoff: number,
    maxCutoff: number
  ): void {
    if (!this.ctx || !this.radioGain) return;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, startTime);

    filter.type = 'lowpass';
    filter.Q.value = 3.2;
    filter.frequency.setValueAtTime(maxCutoff, startTime);
    filter.frequency.exponentialRampToValueAtTime(minCutoff, startTime + duration);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.radioGain);

    this.trackSource(osc, [osc, filter, gain]);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  private playKick(
    startTime: number,
    peakGain: number,
    startHz: number,
    endHz: number,
    duration: number
  ): void {
    if (!this.ctx || !this.radioGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(startHz, startTime);
    osc.frequency.exponentialRampToValueAtTime(endHz, startTime + duration * 0.75);

    gain.gain.setValueAtTime(peakGain, startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(this.radioGain);

    this.trackSource(osc, [osc, gain]);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  private playNoiseDrum(
    startTime: number,
    duration: number,
    filterHz: number,
    filterType: BiquadFilterType,
    q: number,
    peakGain: number
  ): void {
    if (!this.ctx || !this.radioGain || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterHz, startTime);
    filter.Q.setValueAtTime(q, startTime);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(peakGain, startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.radioGain);

    this.trackSource(src, [src, filter, gain]);
    src.start(startTime);
    src.stop(startTime + Math.min(duration, 0.58) + 0.01);
  }
}
