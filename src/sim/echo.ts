/**
 * MODULE: sim/echo
 * Purpose: Records the player's pose every tick and plays it back exactly.
 * Use case: An echo is a recorded EchoTrack driven onto a kinematic body during replay.
 *
 * Why pose recording instead of input replay: a replayed pose is exact by construction,
 * so a puzzle that worked while recording always works on replay, whatever the live
 * player does. Input replay would let small world differences snowball into a different
 * path (see "Risks" in the plan). The cost is that echoes cannot be knocked off course.
 */

import type { ActorPose } from './types';

/** Floats stored per tick: x, y, z, yaw, speed, grounded(0|1), held box (-1 none), face x, face z. */
const STRIDE = 9;

/** Facing direction used to place a dropped box. Unit length, axis-aligned or diagonal. */
export interface Face {
  x: number;
  z: number;
}

export class EchoTrack {
  private readonly data: Float64Array;
  private count = 0;

  /**
   * @param {number} capacity Maximum ticks this track can hold.
   */
  constructor(readonly capacity: number) {
    // Float64 so replayed positions are bit-identical to what the sim produced.
    this.data = new Float64Array(capacity * STRIDE);
  }

  get length(): number {
    return this.count;
  }

  get full(): boolean {
    return this.count >= this.capacity;
  }

  /**
   * Appends one tick. Ignored once full.
   * @param {ActorPose} pose
   * @return {void}
   * Time: O(1) / Space: O(1)
   */
  push(pose: ActorPose, face: Face = { x: 0, z: -1 }): void {
    if (this.full) return;
    const o = this.count * STRIDE;
    this.data[o + 6] = pose.held ?? -1;
    this.data[o + 7] = face.x;
    this.data[o + 8] = face.z;
    this.data[o] = pose.x;
    this.data[o + 1] = pose.y;
    this.data[o + 2] = pose.z;
    this.data[o + 3] = pose.yaw;
    this.data[o + 4] = pose.speed;
    this.data[o + 5] = pose.grounded ? 1 : 0;
    this.count++;
  }

  /**
   * Pose at a tick; past the end, the echo holds its last pose (it "freezes").
   * Reversed playback walks the recording backwards: it starts where the recording ended and
   * freezes on the first pose (where the recording started).
   * @param {number} tick Ticks since the loop started.
   * @param {ActorPose} out Reused output object, to avoid per-tick allocation.
   * @param {boolean} [reverse]
   * @return {ActorPose} `out`
   * Time: O(1) / Space: O(1)
   */
  sample(tick: number, out: ActorPose, reverse = false): ActorPose {
    if (this.count === 0) throw new Error('EchoTrack.sample on empty track');
    const i = Math.min(Math.max(reverse ? this.count - 1 - tick : tick, 0), this.count - 1);
    const o = i * STRIDE;
    out.x = this.data[o]!;
    out.y = this.data[o + 1]!;
    out.z = this.data[o + 2]!;
    out.yaw = this.data[o + 3]!;
    // A frozen echo stands still even if it was running on its last recorded tick.
    out.speed = tick < this.count ? this.data[o + 4]! : 0;
    out.grounded = this.data[o + 5] === 1;
    // Carrying is not replayed backwards (a pick-up would become a drop); reverse levels have no crates.
    out.held = reverse ? -1 : this.data[o + 6]!;
    return out;
  }

  /**
   * Facing recorded at a tick (clamped like sample()).
   * @param {number} tick
   * @return {Face}
   */
  face(tick: number): Face {
    const o = Math.min(Math.max(tick, 0), this.count - 1) * STRIDE;
    return { x: this.data[o + 7]!, z: this.data[o + 8]! };
  }
}
