/**
 * MODULE: audio/audio
 * Purpose: Procedural sound effects and an ambient pad, synthesised with the Web Audio API.
 * Use case: audio.unlock() on the first user gesture, then audio.play('jump') etc.
 *
 * No audio files: everything is a few oscillators and filtered noise, so the download stays
 * tiny and there is nothing to license.
 */

export type Sfx =
  | 'jump'
  | 'bounce'
  | 'fanOn'
  | 'teleport'
  | 'crumble'
  | 'fanOff'
  | 'land'
  | 'recordStart'
  | 'recordEnd'
  | 'rewind'
  | 'plateOn'
  | 'plateOff'
  | 'door'
  | 'complete'
  | 'deny'
  | 'tick';

export class Audio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private muted = false;

  /** Must be called from a user gesture (browser autoplay policy). */
  unlock(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    try {
      const ctx = new AudioContext();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = 0.55;
      this.master.connect(ctx.destination);
      const len = ctx.sampleRate;
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.startAmbient();
    } catch {
      this.ctx = null; // Audio unsupported: the game stays playable in silence.
    }
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.55, this.ctx.currentTime, 0.05);
    return this.muted;
  }

  play(s: Sfx): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const t = ctx.currentTime;
    switch (s) {
      case 'jump':
        this.tone('sine', 380, 720, t, 0.14, 0.18);
        break;
      case 'bounce':
        this.tone('sine', 180, 900, t, 0.35, 0.22);
        this.tone('triangle', 360, 1400, t + 0.04, 0.3, 0.08);
        break;
      case 'land':
        this.thump(t, 0.12, 0.22);
        break;
      case 'recordStart':
        [523, 659, 784].forEach((f, i) => this.tone('triangle', f, f, t + i * 0.07, 0.25, 0.12));
        break;
      case 'recordEnd':
        [784, 659, 523].forEach((f, i) => this.tone('triangle', f, f, t + i * 0.07, 0.25, 0.12));
        break;
      case 'rewind':
        this.sweep(t, 4000, 300, 0.45, 0.22);
        this.tone('sine', 900, 220, t, 0.45, 0.08);
        break;
      case 'plateOn':
        this.tone('square', 220, 220, t, 0.05, 0.06);
        this.tone('sine', 660, 990, t + 0.03, 0.18, 0.12);
        break;
      case 'plateOff':
        this.tone('sine', 660, 440, t, 0.15, 0.08);
        break;
      case 'door':
        this.sweep(t, 300, 120, 0.6, 0.18);
        break;
      case 'fanOn':
        this.sweep(t, 400, 2400, 0.7, 0.16);
        this.tone('sine', 110, 220, t, 0.6, 0.08);
        break;
      case 'teleport':
        this.tone('sine', 300, 1800, t, 0.25, 0.14);
        this.tone('triangle', 1800, 600, t + 0.2, 0.3, 0.08);
        break;
      case 'crumble':
        this.thump(t, 0.18, 0.12);
        this.sweep(t + 0.05, 900, 200, 0.35, 0.06);
        break;
      case 'fanOff':
        this.sweep(t, 2000, 300, 0.6, 0.1);
        break;
      case 'complete':
        [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone('triangle', f, f, t + i * 0.09, 0.5, 0.13));
        break;
      case 'deny':
        this.tone('square', 180, 140, t, 0.15, 0.07);
        break;
      case 'tick':
        this.tone('sine', 1200, 1200, t, 0.04, 0.05);
        break;
    }
  }

  private tone(type: OscillatorType, f0: number, f1: number, t: number, dur: number, vol: number): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master!);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private sweep(t: number, f0: number, f1: number, dur: number, vol: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 4;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master!);
    src.start(t);
    src.stop(t + dur + 0.05);
  }

  private thump(t: number, dur: number, vol: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 500;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master!);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  /** Soft evolving pad: two detuned chords through a slowly swept low-pass. */
  private startAmbient(): void {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    g.gain.value = 0.045;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.value = 0.07;
    lfoGain.gain.value = 500;
    lfo.connect(lfoGain).connect(lp.frequency);
    lfo.start();
    lp.connect(g).connect(this.master!);
    for (const f of [130.81, 196.0, 246.94, 329.63]) {
      for (const det of [-6, 6]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = f;
        o.detune.value = det;
        const og = ctx.createGain();
        og.gain.value = 0.25;
        o.connect(og).connect(lp);
        o.start();
      }
    }
  }
}
