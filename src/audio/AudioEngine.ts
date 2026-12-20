import type { VehicleType } from '@/engine/types';

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private surfGain: GainNode | null = null;
  private sirenOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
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

      // PNP Police Siren wail oscillator
      this.sirenOsc = this.ctx.createOscillator();
      this.sirenOsc.type = 'triangle';
      this.sirenOsc.frequency.value = 640;
      this.sirenGain = this.ctx.createGain();
      this.sirenGain.gain.value = 0;
      this.sirenOsc.connect(this.sirenGain);
      this.sirenGain.connect(this.masterGain);
      this.sirenOsc.start();

      this.unlocked = true;
    } catch {
      // Ignore audio init errors in restricted environments
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.35, this.ctx.currentTime, 0.05);
    }
  }

  update(params: {
    inVehicle: boolean;
    vehicleType: VehicleType | null;
    speedKmh: number;
    rainIntensity: number;
    distanceToShore: number;
    wantedStars?: number;
    nearestPoliceDist?: number;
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

  dispose(): void {
    try {
      this.engineOsc?.stop();
      this.sirenOsc?.stop();
      this.ctx?.close();
    } catch {
      // ignore
    }
    this.ctx = null;
    this.unlocked = false;
  }
}
