/**
 * MODULE: sim/replay
 * Purpose: Records a play session as quantised inputs + actions, replays it bit-for-bit,
 *          and packs it into a short URL-safe string for share links.
 * Use case: Game feeds every tick through InputLog.frame(); a share link carries encode(log);
 *           the receiver decode()s it and runs it with ReplayDriver (watch) or analyseReplay (ghost).
 *
 * Why quantise: the sim is deterministic, but only for identical inputs. Analog sticks and the
 * camera yaw produce arbitrary doubles; snapping each axis to n/127 before the sim sees it means
 * the logged byte reproduces exactly the value the live sim used.
 *
 * Security: decode() reads untrusted URL text. Every length is bounded (decompressed size,
 * frame count, action count) and the level id must exist, so a crafted link cannot hang the
 * page or allocate unbounded memory.
 */

import { LEVELS, type LevelDef } from './levels';
import type { Sim } from './sim';
import type { ActorPose, InputFrame } from './types';

export type ReplayAction = 'record' | 'rewind' | 'deleteEcho';
const ACTIONS: readonly ReplayAction[] = ['record', 'rewind', 'deleteEcho'];

/** v2 adds the grab button as bit 1 of the button byte; v1 links (jump only) still decode. */
const VERSION = 2;
/** 20 minutes at 60 Hz: far beyond any real clear, small enough to replay in well under a second or two. */
export const MAX_FRAMES = 60 * 60 * 20;
const MAX_ACTIONS = 4000;
const MAX_BYTES = 1 << 20;

const q = (v: number): number => Math.max(-127, Math.min(127, Math.round(v * 127)));

export interface InputLog {
  levelId: string;
  /** Per tick: quantised x, z in [-127, 127]. */
  mx: Int8Array;
  mz: Int8Array;
  /** Per tick button bits: 1 = jump, 2 = grab. */
  jump: Uint8Array;
  length: number;
  /** Actions applied before the step at frame index `at`. */
  actions: { at: number; action: ReplayAction }[];
}

/** Applies one session action to a sim. Live play and replays share this so they cannot drift. */
export function applyAction(sim: Sim, a: ReplayAction): void {
  if (a === 'record') {
    if (sim.isRecording) sim.stopRecording();
    else sim.startRecording();
  } else if (a === 'rewind') sim.rewind();
  else sim.deleteLastEcho();
}

/** Growing log for live play. */
export class InputRecorder {
  private mx = new Int8Array(1024);
  private mz = new Int8Array(1024);
  private jump = new Uint8Array(1024);
  private n = 0;
  private readonly actions: { at: number; action: ReplayAction }[] = [];

  constructor(readonly levelId: string) {}

  /**
   * A recorder that continues an existing session (a relay link), so the final replay of the
   * whole session still reproduces from a fresh sim.
   * @param {InputLog} log
   * @return {InputRecorder}
   */
  static from(log: InputLog): InputRecorder {
    const r = new InputRecorder(log.levelId);
    const cap = Math.max(1024, log.length);
    r.mx = new Int8Array(cap);
    r.mz = new Int8Array(cap);
    r.jump = new Uint8Array(cap);
    r.mx.set(log.mx.subarray(0, log.length));
    r.mz.set(log.mz.subarray(0, log.length));
    r.jump.set(log.jump.subarray(0, log.length));
    r.n = log.length;
    for (const a of log.actions) r.actions.push({ ...a });
    return r;
  }

  /**
   * Quantises a frame, logs it, and returns the exact frame the sim must step with.
   * @param {InputFrame} f
   * @return {InputFrame}
   * Time: O(1) amortised / Space: O(1) amortised
   */
  frame(f: InputFrame): InputFrame {
    const x = q(f.moveX);
    const z = q(f.moveZ);
    if (this.n < MAX_FRAMES) {
      if (this.n === this.mx.length) this.grow();
      this.mx[this.n] = x;
      this.mz[this.n] = z;
      this.jump[this.n] = (f.jump ? 1 : 0) | (f.grab ? 2 : 0);
      this.n++;
    }
    return { moveX: x / 127, moveZ: z / 127, jump: f.jump, grab: f.grab === true };
  }

  action(a: ReplayAction): void {
    if (this.actions.length < MAX_ACTIONS) this.actions.push({ at: this.n, action: a });
  }

  /** False once the session outgrew what a link can carry. */
  get shareable(): boolean {
    return this.n < MAX_FRAMES && this.actions.length < MAX_ACTIONS;
  }

  snapshot(): InputLog {
    return {
      levelId: this.levelId,
      mx: this.mx.slice(0, this.n),
      mz: this.mz.slice(0, this.n),
      jump: this.jump.slice(0, this.n),
      length: this.n,
      actions: this.actions.map((a) => ({ ...a })),
    };
  }

  private grow(): void {
    const g = <T extends Int8Array | Uint8Array>(a: T, make: (n: number) => T): T => {
      const b = make(a.length * 2);
      b.set(a);
      return b;
    };
    this.mx = g(this.mx, (n) => new Int8Array(n));
    this.mz = g(this.mz, (n) => new Int8Array(n));
    this.jump = g(this.jump, (n) => new Uint8Array(n));
  }
}

/** Steps a sim through a log, one tick per call. */
export class ReplayDriver {
  private i = 0;
  private ai = 0;

  constructor(readonly log: InputLog) {}

  get done(): boolean {
    return this.i >= this.log.length;
  }

  /** Applies actions logged after the last frame (pressed on the tick the link was made). */
  flush(sim: Sim): void {
    const L = this.log;
    while (this.ai < L.actions.length) applyAction(sim, L.actions[this.ai++]!.action);
  }

  /**
   * Applies the actions due at this frame, then steps once.
   * @param {Sim} sim
   * @return {boolean} false when the log is exhausted (nothing stepped).
   */
  step(sim: Sim): boolean {
    const L = this.log;
    if (this.i >= L.length) return false;
    while (this.ai < L.actions.length && L.actions[this.ai]!.at <= this.i) {
      applyAction(sim, L.actions[this.ai]!.action);
      this.ai++;
    }
    const b = L.jump[this.i]!;
    sim.step({ moveX: L.mx[this.i]! / 127, moveZ: L.mz[this.i]! / 127, jump: (b & 1) === 1, grab: (b & 2) === 2 });
    this.i++;
    return true;
  }
}

/**
 * Rebuilds a relay's echoes on a sim: plays the session, closes any open recording, rewinds.
 * @param {Sim} sim A fresh sim of the log's level.
 * @param {InputLog} log
 * @return {ReplayAction[]} Actions applied beyond the log, to append to a continuing recorder.
 * Time: O(frames)
 */
export function applyRelay(sim: Sim, log: InputLog): ReplayAction[] {
  const d = new ReplayDriver(log);
  while (d.step(sim));
  d.flush(sim);
  const extra: ReplayAction[] = [];
  if (sim.isRecording) extra.push('record');
  extra.push('rewind');
  for (const a of extra) applyAction(sim, a);
  return extra;
}

export interface ReplayResult {
  completed: boolean;
  /** Ticks of the final loop (what the clear time is measured in). */
  ticks: number;
  echoes: number;
  /** Player pose at every tick of the final loop, index = loop tick. */
  ghost: ActorPose[];
}

/**
 * Runs a log to the end on a fresh sim and extracts the verified result plus the ghost path.
 * The time comes from the simulation, never from the link, so a link cannot claim a time it
 * did not actually play.
 * @param {Sim} sim A fresh Sim for log.levelId; the caller disposes it.
 * @param {InputLog} log
 * @return {ReplayResult}
 * Time: O(frames) / Space: O(final loop length)
 */
export function analyseReplay(sim: Sim, log: InputLog): ReplayResult {
  const d = new ReplayDriver(log);
  const ghost: ActorPose[] = [{ ...sim.snapshot().player }];
  while (sim.status !== 'complete' && d.step(sim)) {
    const s = sim.snapshot();
    // A rewind restarts the loop: keep only the poses of the current loop.
    if (s.tick < ghost.length) ghost.length = s.tick;
    const { x, y, z, yaw, speed, grounded } = s.player;
    ghost[s.tick] = { x, y, z, yaw, speed, grounded };
  }
  const s = sim.snapshot();
  return { completed: sim.status === 'complete', ticks: s.tick, echoes: s.echoes.length, ghost };
}

// ------------------------------------------------------------------ encoding

class Writer {
  private buf = new Uint8Array(256);
  n = 0;
  byte(b: number): void {
    if (this.n === this.buf.length) {
      const nb = new Uint8Array(this.buf.length * 2);
      nb.set(this.buf);
      this.buf = nb;
    }
    this.buf[this.n++] = b & 0xff;
  }
  varint(v: number): void {
    while (v >= 0x80) {
      this.byte((v & 0x7f) | 0x80);
      v = Math.floor(v / 128);
    }
    this.byte(v);
  }
  bytes(): Uint8Array {
    return this.buf.slice(0, this.n);
  }
}

class Reader {
  private i = 0;
  constructor(private readonly b: Uint8Array) {}
  byte(): number {
    if (this.i >= this.b.length) throw new Error('replay: truncated');
    return this.b[this.i++]!;
  }
  int8(): number {
    const v = this.byte();
    return v > 127 ? v - 256 : v;
  }
  varint(): number {
    let v = 0;
    let mul = 1;
    for (let k = 0; k < 5; k++) {
      const b = this.byte();
      v += (b & 0x7f) * mul;
      if (b < 0x80) return v;
      mul *= 128;
    }
    throw new Error('replay: bad varint');
  }
}

function pack(log: InputLog): Uint8Array {
  const w = new Writer();
  w.byte(VERSION);
  const id = new TextEncoder().encode(log.levelId);
  w.byte(id.length);
  for (const b of id) w.byte(b);
  w.varint(log.length);
  w.varint(log.actions.length);
  let prev = 0;
  for (const a of log.actions) {
    w.varint(a.at - prev);
    prev = a.at;
    w.byte(ACTIONS.indexOf(a.action));
  }
  // Run-length encode identical consecutive frames: held keys produce long runs.
  let i = 0;
  while (i < log.length) {
    let j = i + 1;
    while (j < log.length && log.mx[j] === log.mx[i] && log.mz[j] === log.mz[i] && log.jump[j] === log.jump[i]) j++;
    w.varint(j - i);
    w.byte(log.mx[i]!);
    w.byte(log.mz[i]!);
    w.byte(log.jump[i]!);
    i = j;
  }
  return w.bytes();
}

function unpack(bytes: Uint8Array): InputLog {
  const r = new Reader(bytes);
  const version = r.byte();
  if (version !== 1 && version !== VERSION) throw new Error('replay: unknown version');
  const maxButtons = version === 1 ? 1 : 3;
  const idLen = r.byte();
  const id = new Uint8Array(idLen);
  for (let k = 0; k < idLen; k++) id[k] = r.byte();
  const levelId = new TextDecoder().decode(id);
  if (!LEVELS.some((l) => l.id === levelId)) throw new Error('replay: unknown level');
  const length = r.varint();
  if (length > MAX_FRAMES) throw new Error('replay: too long');
  const nActions = r.varint();
  if (nActions > MAX_ACTIONS) throw new Error('replay: too many actions');
  const actions: InputLog['actions'] = [];
  let at = 0;
  for (let k = 0; k < nActions; k++) {
    at += r.varint();
    const action = ACTIONS[r.byte()];
    if (!action || at > length) throw new Error('replay: bad action');
    actions.push({ at, action });
  }
  const mx = new Int8Array(length);
  const mz = new Int8Array(length);
  const jump = new Uint8Array(length);
  let i = 0;
  while (i < length) {
    const run = r.varint();
    if (run === 0 || i + run > length) throw new Error('replay: bad run');
    const x = r.int8();
    const z = r.int8();
    const j = r.byte();
    if (x < -127 || z < -127 || j > maxButtons) throw new Error('replay: bad frame');
    mx.fill(x, i, i + run);
    mz.fill(z, i, i + run);
    jump.fill(j, i, i + run);
    i += run;
  }
  return { levelId, mx, mz, jump, length, actions };
}

export async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream, limit: number): Promise<Uint8Array> {
  const out = new Blob([data as BlobPart]).stream().pipeThrough(stream);
  const reader = out.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    // Edge case: a tiny link can inflate to gigabytes (zip bomb); stop reading early.
    if (size > limit) {
      await reader.cancel();
      throw new Error('replay: too large');
    }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let o = 0;
  for (const p of parts) {
    all.set(p, o);
    o += p.length;
  }
  return all;
}

export function toBase64Url(b: Uint8Array): string {
  let s = '';
  for (const c of b) s += String.fromCharCode(c);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(s: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new Error('replay: bad characters');
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  const b = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
  return b;
}

/**
 * Packs a log into a URL-safe string (binary → deflate → base64url).
 * @param {InputLog} log
 * @return {Promise<string>}
 * Time: O(frames) / Space: O(frames)
 */
export async function encodeReplay(log: InputLog): Promise<string> {
  return toBase64Url(await pipe(pack(log), new CompressionStream('deflate-raw'), MAX_BYTES));
}

/**
 * Inverse of encodeReplay. Throws on anything malformed, oversized or for an unknown level.
 * @param {string} text Untrusted.
 * @return {Promise<InputLog>}
 */
export async function decodeReplay(text: string): Promise<InputLog> {
  if (text.length > MAX_BYTES) throw new Error('replay: too large');
  return unpack(await pipe(fromBase64Url(text), new DecompressionStream('deflate-raw'), MAX_BYTES));
}

export function levelOf(log: InputLog): { def: LevelDef; index: number } {
  const index = LEVELS.findIndex((l) => l.id === log.levelId);
  return { def: LEVELS[index]!, index };
}
