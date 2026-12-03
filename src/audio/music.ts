/**
 * MODULE: audio/music
 * Purpose: Procedural, per-island background music that reacts to play: a pad, a bass line and
 *          an arpeggio, all synthesised; every echo on the field adds a delayed copy of the
 *          arpeggio (a literal musical echo); recording doubles the arpeggio and adds a hi-hat;
 *          menus muffle it.
 * Use case: Owned by Audio. music.setIsland(n) on level load; music.setState(...) every frame
 *           (cheap: only changes are applied).
 *
 * Scheduling: a 25 ms timer schedules notes up to 120 ms ahead on the AudioContext clock, so
 * timing never depends on frame rate. Each note is a short-lived oscillator that stops itself;
 * nothing accumulates. The scheduler pauses while the tab is hidden.
 *
 * Purely cosmetic: nothing here touches the simulation, so it cannot affect determinism.
 */

/** Per-island character: key, mode, harmony, tempo and timbre. */
export interface Theme {
  /** MIDI note of the key's root (around the bass register's octave above). */
  root: number;
  /** Scale steps in semitones from the root (7 notes). */
  scale: readonly number[];
  /** One scale degree per bar (0-based); the chord is a triad built on it. */
  prog: readonly number[];
  bpm: number;
  lead: OscillatorType;
  /** Arpeggio per 8th note: chord tone 0–3 (3 = root an octave up), -1 = rest. */
  arp: readonly number[];
  /** Low-pass cut-off (Hz) for the whole mix while playing normally. */
  bright: number;
  /** Arpeggio runs downwards (island 12, where time runs backwards). */
  reverse?: boolean;
}

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MINOR = [0, 2, 3, 5, 7, 8, 10];
const DORIAN = [0, 2, 3, 5, 7, 9, 10];
const LYDIAN = [0, 2, 4, 6, 7, 9, 11];
const MIXO = [0, 2, 4, 5, 7, 9, 10];
const PHRYGIAN = [0, 1, 3, 5, 7, 8, 10];

/** Index = island number; 0 = player-made levels. */
export const THEMES: readonly Theme[] = [
  { root: 60, scale: MAJOR, prog: [0, 4, 5, 3], bpm: 100, lead: 'triangle', arp: [0, 1, 2, 1, 3, 2, 1, 2], bright: 2600 },
  { root: 60, scale: MAJOR, prog: [0, 3, 4, 0], bpm: 96, lead: 'triangle', arp: [0, 2, 1, 2, 3, -1, 2, 1], bright: 2400 }, // 微風草原
  { root: 62, scale: DORIAN, prog: [0, 3, 0, 6], bpm: 88, lead: 'sine', arp: [0, -1, 1, 2, -1, 1, 3, -1], bright: 2000 }, // 雲上石階
  { root: 57, scale: MINOR, prog: [0, 5, 2, 6], bpm: 80, lead: 'sine', arp: [0, 2, 3, 2, 1, 2, 3, 2], bright: 1600 }, // 風之遺跡
  { root: 64, scale: LYDIAN, prog: [0, 1, 0, 4], bpm: 100, lead: 'sine', arp: [0, 1, 2, 3, 2, 1, 2, 3], bright: 3200 }, // 星門群島
  { root: 65, scale: MIXO, prog: [0, 6, 3, 0], bpm: 108, lead: 'square', arp: [0, -1, 0, 2, -1, 2, 1, -1], bright: 1800 }, // 機關迴廊
  { root: 55, scale: MINOR, prog: [0, 2, 3, 4], bpm: 92, lead: 'triangle', arp: [0, 2, -1, 2, 3, -1, 1, 2], bright: 1900 }, // 碎石小徑
  { root: 58, scale: MAJOR, prog: [0, 4, 1, 3], bpm: 116, lead: 'square', arp: [0, 0, 2, 0, 1, 0, 2, 3], bright: 1700 }, // 齒輪工坊
  { root: 60, scale: MINOR, prog: [0, 3, 6, 4], bpm: 104, lead: 'triangle', arp: [3, 2, 1, 0, 3, 2, 1, 0], bright: 2100 }, // 時鐘塔
  { root: 63, scale: MAJOR, prog: [0, 5, 3, 4], bpm: 94, lead: 'triangle', arp: [0, 1, 2, 3, -1, 2, 1, -1], bright: 2500 }, // 交會之地
  { root: 62, scale: MINOR, prog: [0, 5, 3, 4], bpm: 84, lead: 'sine', arp: [0, -1, 2, -1, 3, -1, 2, 1], bright: 1500 }, // 回聲之心
  { root: 65, scale: MAJOR, prog: [0, 3, 1, 4], bpm: 100, lead: 'square', arp: [0, 2, 0, 1, 0, 2, 3, 2], bright: 2200 }, // 搬運港
  { root: 57, scale: PHRYGIAN, prog: [0, 1, 6, 0], bpm: 90, lead: 'triangle', arp: [0, 1, 2, 3, 2, 1, 0, -1], bright: 1900, reverse: true }, // 倒流灣
];

export interface MusicState {
  recording: boolean;
  echoes: number;
  /** A menu or result card covers the game. */
  muffled: boolean;
}

const LOOKAHEAD = 0.12;
const TICK_MS = 25;
const MAX_CANON = 3;
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/**
 * The note (MIDI) for a chord tone of a theme's bar. Exported for tests.
 * @param {Theme} th
 * @param {number} bar
 * @param {number} tone 0–2 triad tones, 3 = root an octave up.
 * @return {number}
 * Time: O(1)
 */
export function chordNote(th: Theme, bar: number, tone: number): number {
  const deg = th.prog[bar % th.prog.length]!;
  const step = deg + (tone === 3 ? 7 : tone * 2);
  const oct = Math.floor(step / 7);
  return th.root + th.scale[step % 7]! + 12 * oct;
}

export class Music {
  private theme: Theme = THEMES[0]!;
  private island = -1;
  private bus: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private timer: number | null = null;
  private nextTime = 0;
  private step = 0;
  private state: MusicState = { recording: false, echoes: 0, muffled: true };
  private enabled = true;

  constructor(
    private readonly ctx: AudioContext,
    private readonly out: AudioNode,
    private readonly noise: AudioBuffer,
  ) {
    document.addEventListener('visibilitychange', () => (document.hidden ? this.stopClock() : this.startClock()));
  }

  get on(): boolean {
    return this.enabled;
  }

  /** Turns music on or off (sound effects are unaffected). */
  setEnabled(on: boolean): void {
    this.enabled = on;
    if (on) this.startClock();
    else {
      this.stopClock();
      this.fadeOut();
    }
  }

  /** Switches theme with a short cross-fade; a no-op for the island already playing. */
  setIsland(n: number): void {
    if (n === this.island && this.bus) return;
    this.island = n;
    this.theme = THEMES[n] ?? THEMES[0]!;
    this.fadeOut();
    const ctx = this.ctx;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = this.cutoff();
    this.bus = ctx.createGain();
    this.bus.gain.setValueAtTime(0.0001, ctx.currentTime);
    this.bus.gain.exponentialRampToValueAtTime(1, ctx.currentTime + 1.2);
    this.filter.connect(this.bus).connect(this.out);
    this.step = 0;
    this.nextTime = ctx.currentTime + 0.1;
    this.startClock();
  }

  /**
   * @param {MusicState} s Applied only when something changed.
   */
  setState(s: MusicState): void {
    const prev = this.state;
    if (prev.recording === s.recording && prev.echoes === s.echoes && prev.muffled === s.muffled) return;
    this.state = { ...s };
    if (this.filter && prev.muffled !== s.muffled) this.filter.frequency.setTargetAtTime(this.cutoff(), this.ctx.currentTime, 0.25);
  }

  private cutoff(): number {
    return this.state.muffled ? 520 : this.theme.bright;
  }

  private fadeOut(): void {
    const bus = this.bus;
    if (!bus) return;
    const t = this.ctx.currentTime;
    bus.gain.cancelScheduledValues(t);
    bus.gain.setTargetAtTime(0.0001, t, 0.3);
    // Notes already scheduled on it end by themselves; drop the graph once they have.
    window.setTimeout(() => bus.disconnect(), 2500);
    this.bus = null;
    this.filter = null;
  }

  private startClock(): void {
    if (this.timer !== null || !this.enabled || !this.bus || document.hidden) return;
    this.nextTime = Math.max(this.nextTime, this.ctx.currentTime + 0.05);
    this.timer = window.setInterval(() => this.schedule(), TICK_MS);
  }

  private stopClock(): void {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
  }

  /** Schedules every 8th-note step that falls inside the look-ahead window. */
  private schedule(): void {
    const ctx = this.ctx;
    if (!this.filter) return;
    // After a stall (a hidden tab, a long GC) skip ahead instead of firing a burst of old notes.
    if (this.nextTime < ctx.currentTime - 0.2) this.nextTime = ctx.currentTime + 0.05;
    const eighth = 30 / this.theme.bpm;
    while (this.nextTime < ctx.currentTime + LOOKAHEAD) {
      this.playStep(this.step, this.nextTime, eighth);
      this.step++;
      this.nextTime += eighth;
    }
  }

  private playStep(step: number, t: number, eighth: number): void {
    const th = this.theme;
    const bar = Math.floor(step / 8);
    const i = step % 8;
    const dest = this.filter!;
    if (i === 0) for (let k = 0; k < 3; k++) this.note('sine', chordNote(th, bar, k), t, eighth * 8, 0.035, dest, 0.4);
    if (i === 0 || i === 4) this.note('triangle', chordNote(th, bar, 0) - 24, t, eighth * 3.5, 0.11, dest);
    const pat = th.arp;
    const tone = pat[th.reverse ? pat.length - 1 - i : i]!;
    if (tone >= 0) {
      const midi = chordNote(th, bar, tone) + 12;
      this.note(th.lead, midi, t, eighth * 0.9, 0.05, dest);
      // Every echo on the field answers the arpeggio a dotted quarter later, quieter each time.
      const canon = Math.min(this.state.echoes, MAX_CANON);
      for (let k = 1; k <= canon; k++) this.note('sine', midi + (k === 2 ? -12 : 0), t + eighth * 3 * k, eighth * 0.9, 0.05 * 0.55 ** k, dest);
    }
    if (this.state.recording) {
      // Recording: a second arpeggio note between steps and a hi-hat keep time.
      const extra = pat[(i + 3) % pat.length]!;
      if (extra >= 0) this.note(th.lead, chordNote(th, bar, extra) + 12, t + eighth / 2, eighth * 0.45, 0.03, dest);
      this.hat(t, i % 2 === 0 ? 0.05 : 0.025, dest);
    }
  }

  private note(type: OscillatorType, midi: number, t: number, dur: number, vol: number, dest: AudioNode, attack = 0.01): void {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.value = hz(midi);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + Math.min(attack, dur / 2));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private hat(t: number, vol: number, dest: AudioNode): void {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 7000;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    src.connect(f).connect(g).connect(dest);
    src.start(t);
    src.stop(t + 0.06);
  }
}
