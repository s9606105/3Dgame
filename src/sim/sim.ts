/**
 * MODULE: sim/sim
 * Purpose: The authoritative game simulation: physics, player, echoes, plates, doors, platforms.
 * Use case: Step it at a fixed 60 Hz with one InputFrame per tick; read snapshot() to render.
 *
 * Invariants:
 * - Never imports Three.js or touches the DOM, so it runs headless under Vitest.
 * - Fixed timestep only. Frame rate never changes outcomes.
 * - Every mutable piece of world state is restored by rewind(), so loop N+1 starts
 *   exactly like loop N (this is what makes echoes reliable).
 */

import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import type { Collider, KinematicCharacterController, RigidBody, World } from '@dimforge/rapier3d-deterministic-compat';
import { EchoTrack, type Face } from './echo';
import type { BoxDef, CrumbleDef, DoorDef, FanDef, LevelDef, PadDef, PlatformDef, PlateDef, PortalDef } from './levels';
import type { ActorPose, BoxView, EchoView, InputFrame, SimEvent, Snapshot, Vec3 } from './types';

export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;

/** Player / echo capsule. Total height = 2 * (HALF_HEIGHT + RADIUS) = 1.4 m. */
export const RADIUS = 0.35;
export const HALF_HEIGHT = 0.35;
export const CENTER_OFFSET = HALF_HEIGHT + RADIUS;
export const ACTOR_HEIGHT = CENTER_OFFSET * 2;
/** Spawn slightly above the floor: starting inside the KCC skin makes it refuse to slide. */
const SPAWN_LIFT = 0.04;
/**
 * Tiny lift on the horizontal pass. Resting inside the controller's skin on a kinematic
 * platform made Rapier return zero slide (player frozen on 2-3's bridge); the lift lets it
 * slide and snap-to-ground pulls the player straight back down.
 */
const UNSTICK = 0.01;

const MOVE_SPEED = 5.2;
const GROUND_ACCEL = 48;
const AIR_ACCEL = 20;
const GRAVITY = 26;
/** Peak height ≈ 1.62 m after discrete integration: clears 1.4 m (an echo), not 2.4 m (a cliff). */
const JUMP_VEL = 9.4;
/** Releasing jump early multiplies gravity while rising, giving variable jump height. */
const LOW_JUMP_GRAVITY_MULT = 2.2;
const MAX_FALL = 30;
const COYOTE_TICKS = 6;
const JUMP_BUFFER_TICKS = 8;
const DOOR_SPEED = 3; // m/s
const PLATFORM_PAUSE_TICKS = 45;
const FALL_LIMIT_Y = -25;
const GOAL_RADIUS = 1.0;
/** Updraft: vertical speed approaches a target that falls to zero at the column top (a stable hover). */
const FAN_LIFT = 7;
const CRUMBLE_SEAM = 0.06; // m of collider overlap that closes the 0.1 m visual gap between tiles
const FAN_ACCEL = 40;
/** Distance below the top over which the target speed eases from FAN_LIFT to 0. */
const FAN_EASE = 1.0;
/** Ticks a crumbling tile shakes after first being stood on, before it drops. */
const CRUMBLE_DELAY = 36;
/** An echo becomes solid to the live player once they no longer overlap. */
const ECHO_SOLID_DIST = RADIUS * 2 + 0.1;
/** How far beyond touching a box can be grabbed from (horizontal, metres). */
const GRAB_REACH = 0.7;
/** Gap between the actor's head and a carried box. */
const CARRY_GAP = 0.05;

let rapierReady: Promise<void> | null = null;

/**
 * Loads the Rapier WASM module once. Safe to call repeatedly.
 * @return {Promise<void>}
 */
export function initPhysics(): Promise<void> {
  rapierReady ??= RAPIER.init();
  return rapierReady;
}

interface PlayerState {
  body: RigidBody;
  collider: Collider;
  pos: Vec3;
  vel: Vec3;
  yaw: number;
  grounded: boolean;
  coyote: number;
  jumpBuffer: number;
  jumpHeld: boolean;
  /** Fall speed at the moment of the last airborne tick, for landing feedback. */
  airVy: number;
  /** Rising from a jump pad: full gravity, ignore jump-release cut-off. */
  boosted: boolean;
  /** Just arrived through a portal: no re-teleport until the feet leave every portal pad. */
  portalLock: boolean;
  grabHeld: boolean;
  /** Box carried overhead, or -1. */
  held: number;
  /**
   * Facing for dropping boxes. Kept apart from yaw on purpose: yaw comes from atan2 (visual
   * only), while this is built from sqrt alone, so a drop lands on the same spot in every browser.
   */
  face: Face;
}

interface EchoState {
  track: EchoTrack;
  body: RigidBody;
  collider: Collider;
  pose: ActorPose;
  solid: boolean;
  /** Box this echo carries right now (follows the recording), or -1. */
  held: number;
}

interface BoxState {
  def: BoxDef;
  body: RigidBody;
  collider: Collider;
  /** Who carries it: the live player, an echo, or nobody (a normal dynamic crate). */
  holder: 'player' | EchoState | null;
}

interface DoorState {
  def: DoorDef;
  body: RigidBody;
  open: number;
  opening: boolean;
}

interface CrumbleState {
  def: CrumbleDef;
  body: RigidBody;
  collider: Collider;
  /** -1 intact; then ticks since first touched. */
  t: number;
}

interface PlatformState {
  def: PlatformDef;
  body: RigidBody;
  t: number;
  dir: 1 | -1;
  pause: number;
  pos: Vec3;
}

const vec = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
const copy = (a: Vec3): Vec3 => ({ x: a.x, y: a.y, z: a.z });
const smooth = (t: number): number => t * t * (3 - 2 * t);
/**
 * Vector length via sqrt, which IEEE 754 requires to be correctly rounded. Math.hypot is not,
 * and engines differ in its last bit: that would make a share-link replay recorded in one
 * browser drift in another. Every value that feeds physics must avoid it.
 */
const len3 = (x: number, y: number, z: number): number => Math.sqrt(x * x + y * y + z * z);

/** Shortest-path angle interpolation. */
function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

export class Sim {
  readonly world: World;
  readonly level: LevelDef;
  tick = 0;
  epoch = 0;
  status: 'playing' | 'complete' = 'playing';

  private readonly cc: KinematicCharacterController;
  private readonly player: PlayerState;
  private readonly echoes: EchoState[] = [];
  private readonly boxes: BoxState[] = [];
  private readonly doors: DoorState[] = [];
  private readonly platforms: PlatformState[] = [];
  private readonly plates: boolean[];
  private readonly fans: boolean[];
  private readonly portals: boolean[];
  private readonly crumbles: CrumbleState[] = [];
  private readonly conveyors: boolean[];
  /** Belt collider handle → conveyor index (for the ground-carry raycast). */
  private readonly conveyorByCollider = new Map<number, number>();
  /** Per plate: weighted last tick (toggle plates flip on the rising edge). */
  private readonly weighted: boolean[];
  /** Per plate: ticks left on a timer plate's countdown. */
  private readonly timers: number[];
  private recording: EchoTrack | null = null;
  private events: SimEvent[] = [];
  /** Per-tick translation of every kinematic body, keyed by rigid-body handle (for carrying). */
  private readonly kinematicDelta = new Map<number, Vec3>();
  private readonly echoByCollider = new Map<number, EchoState>();
  private readonly boxByCollider = new Map<number, BoxState>();

  /**
   * Builds the physics world for a level. Call initPhysics() first.
   * @param {LevelDef} level
   */
  constructor(level: LevelDef) {
    this.level = level;
    const world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
    world.timestep = DT;
    this.world = world;

    for (const b of level.blocks) {
      const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(b.center.x, b.center.y, b.center.z));
      world.createCollider(RAPIER.ColliderDesc.cuboid(b.size.x / 2, b.size.y / 2, b.size.z / 2).setFriction(0.9), body);
    }

    for (const c of level.crumbles) {
      const body = world.createRigidBody(
        RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(c.center.x, c.center.y, c.center.z),
      );
      // Why the margin: tiles are drawn with a visible seam, but a real gap between colliders can
      // snag the character controller on the next tile's edge (stuck → the tile drops under you).
      const collider = world.createCollider(
        RAPIER.ColliderDesc.cuboid(c.size.x / 2 + CRUMBLE_SEAM, c.size.y / 2, c.size.z / 2 + CRUMBLE_SEAM).setFriction(0.9),
        body,
      );
      this.crumbles.push({ def: c, body, collider, t: -1 });
    }

    level.conveyors.forEach((c, i) => {
      const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(c.center.x, c.center.y, c.center.z));
      const col = world.createCollider(RAPIER.ColliderDesc.cuboid(c.size.x / 2, c.size.y / 2, c.size.z / 2).setFriction(0.9), body);
      this.conveyorByCollider.set(col.handle, i);
    });

    for (const d of level.doors) {
      const c = doorPos(d, d.invert ? 1 : 0);
      const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(c.x, c.y, c.z));
      world.createCollider(RAPIER.ColliderDesc.cuboid(d.size.x / 2, d.size.y / 2, d.size.z / 2), body);
      this.doors.push({ def: d, body, open: d.invert ? 1 : 0, opening: d.invert === true });
    }

    for (const p of level.platforms) {
      const body = world.createRigidBody(
        RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(p.from.x, p.from.y, p.from.z),
      );
      world.createCollider(RAPIER.ColliderDesc.cuboid(p.size.x / 2, p.size.y / 2, p.size.z / 2).setFriction(1), body);
      this.platforms.push({ def: p, body, t: 0, dir: 1, pause: 0, pos: copy(p.from) });
    }

    for (const b of level.boxes) {
      // Rotation is locked: an upright crate is a predictable puzzle piece, a tumbling one is not.
      const body = world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(b.center.x, b.center.y, b.center.z)
          .lockRotations()
          .setLinearDamping(0.8)
          .setCcdEnabled(true),
      );
      const collider = world.createCollider(
        RAPIER.ColliderDesc.cuboid(b.size / 2, b.size / 2, b.size / 2).setDensity(1).setFriction(0.5),
        body,
      );
      this.boxes.push({ def: b, body, collider, holder: null });
      this.boxByCollider.set(collider.handle, this.boxes[this.boxes.length - 1]!);
    }

    this.plates = level.plates.map(() => false);
    this.fans = level.fans.map(() => false);
    this.portals = level.portals.map(() => false);
    this.conveyors = level.conveyors.map(() => false);
    this.weighted = level.plates.map(() => false);
    this.timers = level.plates.map(() => 0);

    const pbody = world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(
        level.spawn.x,
        level.spawn.y + CENTER_OFFSET + SPAWN_LIFT,
        level.spawn.z,
      ),
    );
    const pcol = world.createCollider(RAPIER.ColliderDesc.capsule(HALF_HEIGHT, RADIUS), pbody);
    this.player = {
      body: pbody,
      collider: pcol,
      pos: { x: level.spawn.x, y: level.spawn.y + SPAWN_LIFT, z: level.spawn.z },
      vel: vec(),
      yaw: level.spawnYaw,
      grounded: true,
      coyote: 0,
      jumpBuffer: 0,
      jumpHeld: false,
      airVy: 0,
      boosted: false,
      portalLock: false,
      grabHeld: false,
      held: -1,
      face: spawnFace(level.spawnYaw),
    };

    const cc = world.createCharacterController(0.02);
    cc.setUp({ x: 0, y: 1, z: 0 });
    // Lets the controller climb out of tiny penetrations instead of freezing in place.
    cc.setNormalNudgeFactor(0.01);
    // Every surface here is flat or vertical. The steep-slope rule would cancel the upward part
    // of a jump made while pushing into a wall (e.g. jumping off an echo at a cliff face), so it
    // is disabled; walking into a wall still produces no upward motion.
    cc.setMaxSlopeClimbAngle(Math.PI);
    cc.enableAutostep(0.3, 0.2, false);
    cc.enableSnapToGround(0.25);
    cc.setSlideEnabled(true);
    cc.setApplyImpulsesToDynamicBodies(true);
    cc.setCharacterMass(2.5);
    this.cc = cc;
  }

  private get reverse(): boolean {
    return this.level.reverseEchoes === true;
  }

  get echoCount(): number {
    return this.echoes.length;
  }

  get isRecording(): boolean {
    return this.recording !== null;
  }

  /** Ticks an echo recording may last. */
  get echoCapacity(): number {
    return Math.round(this.level.echoSeconds * TICK_RATE);
  }

  /**
   * Returns and clears the events produced since the last call.
   * @return {SimEvent[]}
   */
  drainEvents(): SimEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  /**
   * Starts recording a new echo. Rewinds the loop so the recording starts at t = 0.
   * @return {boolean} false when the level's echo limit is reached.
   */
  startRecording(): boolean {
    if (this.status !== 'playing') return false;
    if (this.recording) return false;
    if (this.echoes.length >= this.level.maxEchoes) {
      this.events.push({ type: 'echoFull' });
      return false;
    }
    this.rewind();
    this.recording = new EchoTrack(this.echoCapacity);
    this.events.push({ type: 'recordStart', at: copy(this.player.pos) });
    return true;
  }

  /**
   * Ends the current recording, turns it into an echo, and rewinds so it replays.
   * @return {void}
   */
  stopRecording(): void {
    const track = this.recording;
    if (!track) return;
    this.recording = null;
    if (track.length < 2) {
      this.events.push({ type: 'recordCancel' });
      return;
    }
    this.addEcho(track);
    this.events.push({ type: 'recordEnd', at: copy(this.player.pos) });
    this.rewind();
  }

  /**
   * Removes the most recent echo and rewinds.
   * @return {void}
   */
  deleteLastEcho(): void {
    if (this.recording) {
      this.recording = null;
      this.events.push({ type: 'recordCancel' });
    }
    const e = this.echoes.pop();
    if (e) {
      this.echoByCollider.delete(e.collider.handle);
      this.world.removeRigidBody(e.body);
      this.events.push({ type: 'echoDelete' });
    }
    this.rewind();
  }

  /**
   * Restores every mutable piece of the level to its initial state and restarts the loop clock.
   * Echoes start replaying from their first tick. An in-progress recording is kept running
   * only when called from startRecording (which creates it after rewinding).
   * @return {void}
   * Time: O(bodies) / Space: O(1)
   */
  rewind(): void {
    const L = this.level;
    this.tick = 0;
    this.epoch++;
    this.status = 'playing';

    const p = this.player;
    p.pos = { x: L.spawn.x, y: L.spawn.y + SPAWN_LIFT, z: L.spawn.z };
    p.vel = vec();
    p.yaw = L.spawnYaw;
    p.grounded = true;
    p.coyote = 0;
    p.jumpBuffer = 0;
    p.airVy = 0;
    p.boosted = false;
    p.portalLock = false;
    p.held = -1;
    p.face = spawnFace(L.spawnYaw);
    const c = { x: p.pos.x, y: p.pos.y + CENTER_OFFSET, z: p.pos.z };
    p.body.setTranslation(c, true);
    p.body.setNextKinematicTranslation(c);

    for (const b of this.boxes) {
      if (b.holder) b.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
      b.holder = null;
      b.body.setTranslation(b.def.center, true);
      b.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      b.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    }
    for (const d of this.doors) {
      // Reversed doors start open, so a loop never begins with them sliding down.
      d.open = d.def.invert ? 1 : 0;
      d.opening = d.def.invert === true;
      const c = doorPos(d.def, d.open);
      d.body.setTranslation(c, true);
      d.body.setNextKinematicTranslation(c);
    }
    for (const pl of this.platforms) {
      pl.t = 0;
      pl.dir = 1;
      pl.pause = 0;
      pl.pos = copy(pl.def.from);
      pl.body.setTranslation(pl.def.from, true);
      pl.body.setNextKinematicTranslation(pl.def.from);
    }
    this.plates.fill(false);
    this.fans.fill(false);
    this.portals.fill(false);
    this.conveyors.fill(false);
    for (const c of this.crumbles) {
      c.t = -1;
      c.collider.setEnabled(true);
      c.body.setTranslation(c.def.center, true);
      c.body.setNextKinematicTranslation(c.def.center);
    }
    this.weighted.fill(false);
    this.timers.fill(0);
    for (const e of this.echoes) {
      e.track.sample(0, e.pose, this.reverse);
      const c = { x: e.pose.x, y: e.pose.y + CENTER_OFFSET, z: e.pose.z };
      e.body.setTranslation(c, true);
      e.body.setNextKinematicTranslation(c);
      e.solid = false;
      e.held = -1;
    }
    // Recording that was in progress is cancelled by a rewind it did not ask for.
    if (this.recording && this.recording.length > 0) {
      this.recording = null;
      this.events.push({ type: 'recordCancel' });
    }
    this.events.push({ type: 'rewind' });
  }

  /**
   * Advances the simulation by one fixed tick.
   * @param {InputFrame} input World-space movement intent.
   * @return {void}
   * Time: O(bodies + echoes + plates) per tick / Space: O(1) amortised
   */
  step(input: InputFrame): void {
    if (this.status === 'complete') return;
    this.kinematicDelta.clear();

    this.updatePlates();
    this.updateDoors();
    this.updatePlatforms();
    this.updateFans();
    this.updatePortals();
    this.updateConveyors();
    this.updateEchoes();
    this.updateCrumbles();
    this.updateGrab(input);
    this.updatePlayer(input);
    this.updateCarried();

    this.world.step();
    this.tick++;

    if (this.recording) {
      this.recording.push(this.playerPose(), this.player.face);
      if (this.recording.full) this.stopRecording();
    }

    const p = this.player;
    if (p.pos.y < FALL_LIMIT_Y) {
      this.events.push({ type: 'fall', at: copy(p.pos) });
      this.rewind();
      return;
    }
    const g = this.level.goal;
    const dx = p.pos.x - g.x;
    const dy = p.pos.y + CENTER_OFFSET - (g.y + 1);
    const dz = p.pos.z - g.z;
    if (dx * dx + dy * dy + dz * dz < GOAL_RADIUS * GOAL_RADIUS && !this.recording) {
      this.status = 'complete';
      this.events.push({ type: 'complete', at: copy(g) });
    }
  }

  // ---------------------------------------------------------------- systems

  private updatePlates(): void {
    const weights: Vec3[] = [];
    weights.push(this.player.pos);
    for (const e of this.echoes) weights.push(e.pose);
    for (const b of this.boxes) {
      const t = b.body.translation();
      weights.push({ x: t.x, y: t.y - b.def.size / 2, z: t.z });
    }
    this.level.plates.forEach((def, i) => {
      const weighted = weights.some((w) => onPlate(def, w));
      const rising = weighted && !this.weighted[i];
      this.weighted[i] = weighted;
      let pressed = def.toggle ? (rising ? !this.plates[i] : this.plates[i]!) : weighted;
      if (def.timer !== undefined) {
        if (weighted) this.timers[i] = Math.round(def.timer * TICK_RATE);
        else if (this.timers[i]! > 0) this.timers[i]!--;
        pressed = weighted || this.timers[i]! > 0;
      }
      if (pressed !== this.plates[i]) {
        this.plates[i] = pressed;
        this.events.push({ type: pressed ? 'platePress' : 'plateRelease', index: i, at: copy(def.pos) });
      }
    });
  }

  private platesHeld(ids: number[]): boolean {
    return ids.every((i) => this.plates[i] === true);
  }

  /** Plates held, flipped for reversed mechanisms. */
  private active(def: { plates: number[]; invert?: boolean }): boolean {
    return this.platesHeld(def.plates) !== (def.invert === true);
  }

  private updateDoors(): void {
    this.doors.forEach((d, i) => {
      const want = this.active(d.def);
      if (want !== d.opening) {
        d.opening = want;
        this.events.push({ type: want ? 'doorOpen' : 'doorClose', index: i, at: copy(d.def.center) });
      }
      const travel = d.def.size.y + 0.1;
      const stepAmt = (DOOR_SPEED * DT) / travel;
      d.open = want ? Math.min(1, d.open + stepAmt) : Math.max(0, d.open - stepAmt);
      const y = doorPos(d.def, d.open).y;
      const prev = d.body.translation();
      const next = { x: d.def.center.x, y, z: d.def.center.z };
      d.body.setNextKinematicTranslation(next);
      this.kinematicDelta.set(d.body.handle, { x: 0, y: y - prev.y, z: 0 });
    });
  }

  private updatePlatforms(): void {
    for (const pl of this.platforms) {
      const def = pl.def;
      const active = def.plates.length === 0 || this.active(def);
      if (active) {
        if (pl.pause > 0) pl.pause--;
        else {
          const len = len3(def.to.x - def.from.x, def.to.y - def.from.y, def.to.z - def.from.z);
          pl.t += (pl.dir * def.speed * DT) / len;
          if (pl.t >= 1) {
            pl.t = 1;
            pl.dir = -1;
            pl.pause = PLATFORM_PAUSE_TICKS;
          } else if (pl.t <= 0) {
            pl.t = 0;
            pl.dir = 1;
            pl.pause = PLATFORM_PAUSE_TICKS;
          }
        }
      }
      const s = smooth(pl.t);
      const next = {
        x: def.from.x + (def.to.x - def.from.x) * s,
        y: def.from.y + (def.to.y - def.from.y) * s,
        z: def.from.z + (def.to.z - def.from.z) * s,
      };
      this.kinematicDelta.set(pl.body.handle, { x: next.x - pl.pos.x, y: next.y - pl.pos.y, z: next.z - pl.pos.z });
      pl.pos = next;
      pl.body.setNextKinematicTranslation(next);
    }
  }

  private updateFans(): void {
    this.level.fans.forEach((def, i) => {
      // Timed fans follow the loop clock, so an echo meets the same rhythm on every replay.
      const phase = def.cycle ? Math.floor(this.tick / Math.round(def.cycle * TICK_RATE)) % 2 === 0 : true;
      const on = this.active(def) && phase;
      if (on !== this.fans[i]) {
        this.fans[i] = on;
        this.events.push({ type: on ? 'fanOn' : 'fanOff', index: i, at: copy(def.pos) });
      }
    });
  }

  private updateConveyors(): void {
    this.level.conveyors.forEach((def, i) => {
      this.conveyors[i] = def.plates.length === 0 ? !def.invert : this.active(def);
    });
    // Crates on a running belt are carried at belt speed (vertical velocity left to gravity).
    for (const b of this.boxes) {
      if (b.holder) continue;
      const t = b.body.translation();
      const foot = { x: t.x, y: t.y - b.def.size / 2, z: t.z };
      const i = this.level.conveyors.findIndex((c, k) => this.conveyors[k] && onTop(c, foot, 0));
      if (i < 0) continue;
      const v = this.level.conveyors[i]!.vel;
      const lv = b.body.linvel();
      b.body.setLinvel({ x: v.x, y: lv.y, z: v.z }, true);
    }
  }

  /** Tiles start shaking when any weight touches them, then drop and stop colliding. */
  private updateCrumbles(): void {
    if (this.crumbles.length === 0) return;
    const weights: Vec3[] = [this.player.pos, ...this.echoes.map((e) => e.pose)];
    for (const b of this.boxes) {
      const t = b.body.translation();
      weights.push({ x: t.x, y: t.y - b.def.size / 2, z: t.z });
    }
    this.crumbles.forEach((c, i) => {
      if (c.t < 0) {
        if (weights.some((w) => onTop(c.def, w, RADIUS * 0.5))) {
          c.t = 0;
          this.events.push({ type: 'crumble', index: i, at: copy(c.def.center) });
        }
        return;
      }
      if (c.t > CRUMBLE_DELAY + 150) return; // long gone below the island
      c.t++;
      const fall = c.t - CRUMBLE_DELAY;
      if (fall === 0) c.collider.setEnabled(false);
      if (fall > 0) {
        const drop = 0.5 * GRAVITY * (fall * DT) ** 2;
        const prev = c.body.translation();
        const next = { x: c.def.center.x, y: c.def.center.y - drop, z: c.def.center.z };
        c.body.setNextKinematicTranslation(next);
        this.kinematicDelta.set(c.body.handle, { x: 0, y: next.y - prev.y, z: 0 });
      }
    });
  }

  private updatePortals(): void {
    this.level.portals.forEach((def, i) => {
      this.portals[i] = def.plates.length === 0 || this.platesHeld(def.plates);
    });
  }

  /**
   * Sends the player to the other pad of an active portal, keeping their offset and velocity.
   * Edge case: arriving on the far pad would bounce straight back, so a lock holds until the
   * feet leave every portal pad.
   */
  private teleport(p: PlayerState): void {
    let on = false;
    for (let i = 0; i < this.level.portals.length; i++) {
      const def = this.level.portals[i]!;
      const fromA = onPortal(def, def.a, p.pos);
      const fromB = !fromA && onPortal(def, def.b, p.pos);
      if (!fromA && !fromB) continue;
      on = true;
      if (p.portalLock || !this.portals[i]) continue;
      const from = fromA ? def.a : def.b;
      const to = fromA ? def.b : def.a;
      this.events.push({ type: 'teleport', index: i, at: copy(from) });
      p.pos = { x: to.x + (p.pos.x - from.x), y: to.y + (p.pos.y - from.y), z: to.z + (p.pos.z - from.z) };
      p.collider.setTranslation({ x: p.pos.x, y: p.pos.y + CENTER_OFFSET, z: p.pos.z });
      p.portalLock = true;
      return;
    }
    if (!on) p.portalLock = false;
  }

  private updateEchoes(): void {
    const p = this.player.pos;
    for (const e of this.echoes) {
      const prev = { x: e.pose.x, y: e.pose.y, z: e.pose.z };
      e.track.sample(this.tick, e.pose, this.reverse);
      e.body.setNextKinematicTranslation({ x: e.pose.x, y: e.pose.y + CENTER_OFFSET, z: e.pose.z });
      this.kinematicDelta.set(e.body.handle, { x: e.pose.x - prev.x, y: e.pose.y - prev.y, z: e.pose.z - prev.z });
      // The recording says what the echo carries; replay its pick-ups and drops exactly.
      const want = e.pose.held ?? -1;
      if (want !== e.held) {
        if (e.held >= 0) this.dropBox(e.held, e.pose, e.track.face(this.tick), true);
        if (want >= 0 && this.boxes[want]) this.takeBox(want, e);
      }
      if (!e.solid) {
        const dx = e.pose.x - p.x;
        const dz = e.pose.z - p.z;
        const dy = Math.abs(e.pose.y - p.y);
        if (dx * dx + dz * dz > ECHO_SOLID_DIST * ECHO_SOLID_DIST || dy > ACTOR_HEIGHT + 0.05) e.solid = true;
      }
    }
  }

  private readonly kccFilter = (c: Collider): boolean => {
    const b = this.boxByCollider.get(c.handle);
    if (b) return b.holder !== 'player'; // the crate on your own head is not an obstacle
    const e = this.echoByCollider.get(c.handle);
    return e === undefined || e.solid;
  };

  // ---------------------------------------------------------------- carrying

  /** Grab button edge: drop what you carry, or pick up the nearest free box within reach. */
  private updateGrab(input: InputFrame): void {
    const p = this.player;
    const press = input.grab === true && !p.grabHeld;
    p.grabHeld = input.grab === true;
    if (!press) return;
    if (p.held >= 0) {
      if (!this.dropBox(p.held, p.pos, p.face, false)) this.events.push({ type: 'grabDeny', at: copy(p.pos) });
      return;
    }
    let best = -1;
    let bestD = Infinity;
    this.boxes.forEach((b, i) => {
      if (b.holder) return;
      const t = b.body.translation();
      const half = b.def.size / 2;
      const dx = t.x - p.pos.x;
      const dz = t.z - p.pos.z;
      const reach = RADIUS + half + GRAB_REACH;
      const bottom = t.y - half;
      const d = dx * dx + dz * dz;
      if (d > reach * reach || bottom < p.pos.y - 0.6 || bottom > p.pos.y + 0.8) return;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    if (best < 0) {
      this.events.push({ type: 'grabDeny', at: copy(p.pos) });
      return;
    }
    this.takeBox(best, 'player');
  }

  /** Makes a box kinematic and attaches it to a carrier (an echo may take it from the player). */
  private takeBox(i: number, by: 'player' | EchoState): void {
    const b = this.boxes[i]!;
    if (b.holder === 'player') this.player.held = -1;
    else if (b.holder) b.holder.held = -1;
    if (!b.holder) b.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
    b.holder = by;
    if (by === 'player') this.player.held = i;
    else by.held = i;
    const t = b.body.translation();
    this.events.push({ type: 'grab', index: i, at: { x: t.x, y: t.y, z: t.z } });
  }

  /**
   * Sets a carried box down in front of its carrier, at their feet.
   * The live player is refused when the spot is blocked; an echo always drops (`force`), because
   * an echo must do exactly what it recorded.
   * @return {boolean} true when dropped.
   */
  private dropBox(i: number, at: Vec3, face: Face, force: boolean): boolean {
    const b = this.boxes[i]!;
    const half = b.def.size / 2;
    const off = RADIUS + half + 0.12;
    const pos = { x: at.x + face.x * off, y: at.y + half + 0.02, z: at.z + face.z * off };
    if (!force) {
      const shape = new RAPIER.Cuboid(half - 0.04, half - 0.04, half - 0.04);
      const hit = this.world.intersectionWithShape(
        pos,
        { x: 0, y: 0, z: 0, w: 1 },
        shape,
        RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
        undefined,
        undefined,
        b.body,
        (c: Collider) => {
          const e = this.echoByCollider.get(c.handle);
          return e === undefined || e.solid;
        },
      );
      if (hit) return false;
    }
    if (b.holder === 'player') this.player.held = -1;
    else if (b.holder) b.holder.held = -1;
    b.holder = null;
    b.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    b.body.setTranslation(pos, true);
    b.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.events.push({ type: 'drop', index: i, at: pos });
    return true;
  }

  /** Carried boxes ride overhead; their motion is published so you can stand on an echo's crate. */
  private updateCarried(): void {
    for (const b of this.boxes) {
      if (!b.holder) continue;
      const a = b.holder === 'player' ? this.player.pos : b.holder.pose;
      const next = { x: a.x, y: a.y + ACTOR_HEIGHT + CARRY_GAP + b.def.size / 2, z: a.z };
      const prev = b.body.translation();
      b.body.setNextKinematicTranslation(next);
      this.kinematicDelta.set(b.body.handle, { x: next.x - prev.x, y: next.y - prev.y, z: next.z - prev.z });
    }
  }

  private updatePlayer(input: InputFrame): void {
    const p = this.player;

    // Horizontal velocity approaches the target as a vector, so diagonals are not faster.
    const len = len3(input.moveX, 0, input.moveZ);
    const k = len > 1 ? 1 / len : 1;
    const tx = input.moveX * k * MOVE_SPEED;
    const tz = input.moveZ * k * MOVE_SPEED;
    const accel = (p.grounded ? GROUND_ACCEL : AIR_ACCEL) * DT;
    const dvx = tx - p.vel.x;
    const dvz = tz - p.vel.z;
    const dvl = len3(dvx, 0, dvz);
    if (dvl <= accel) {
      p.vel.x = tx;
      p.vel.z = tz;
    } else {
      p.vel.x += (dvx / dvl) * accel;
      p.vel.z += (dvz / dvl) * accel;
    }

    // Jump: buffered press + coyote time.
    if (input.jump && !p.jumpHeld) p.jumpBuffer = JUMP_BUFFER_TICKS;
    p.jumpHeld = input.jump;
    p.coyote = p.grounded ? COYOTE_TICKS : Math.max(0, p.coyote - 1);
    if (p.jumpBuffer > 0 && p.coyote > 0) {
      p.vel.y = JUMP_VEL;
      p.jumpBuffer = 0;
      p.coyote = 0;
      p.grounded = false;
      this.events.push({ type: 'jump', at: copy(p.pos) });
    } else if (p.jumpBuffer > 0) {
      p.jumpBuffer--;
    }

    // Jump pads launch regardless of input; checked on the feet position like plates.
    if (p.grounded && p.vel.y <= 0) {
      const pad = this.level.pads.find((d) => onPad(d, p.pos));
      if (pad) {
        p.vel.y = pad.power;
        p.boosted = true;
        p.grounded = false;
        p.coyote = 0;
        p.jumpBuffer = 0;
        this.events.push({ type: 'bounce', at: copy(pad.pos) });
      }
    }
    if (p.vel.y <= 0) p.boosted = false;

    const fan = this.level.fans.find((d, i) => this.fans[i] === true && inFan(d, p.pos));
    if (fan) {
      // Inside an updraft gravity is replaced by a pull toward the column top, where the
      // target speed is zero: the player settles into a hover and can drift off onto a ledge.
      const top = fan.pos.y + fan.height;
      const target = FAN_LIFT * Math.max(-1, Math.min(1, (top - p.pos.y) / FAN_EASE));
      const dv = target - p.vel.y;
      p.vel.y += Math.max(-FAN_ACCEL * DT, Math.min(FAN_ACCEL * DT, dv));
      if (p.vel.y > 0) {
        p.grounded = false;
        p.coyote = 0;
      }
      p.boosted = false;
    } else {
      const rising = p.vel.y > 0;
      const g = rising && !input.jump && !p.boosted ? GRAVITY * LOW_JUMP_GRAVITY_MULT : GRAVITY;
      p.vel.y = Math.max(-MAX_FALL, p.vel.y - g * DT);
      if (p.grounded && p.vel.y < 0) p.vel.y = -1;
    }

    // Ride whatever kinematic body we are standing on (platforms, echoes, doors).
    let carry: Vec3 | undefined;
    if (p.grounded) {
      const hit = this.world.castRay(
        new RAPIER.Ray({ x: p.pos.x, y: p.pos.y + 0.1, z: p.pos.z }, { x: 0, y: -1, z: 0 }),
        0.35,
        true,
        undefined,
        undefined,
        p.collider,
        undefined,
        this.kccFilter,
      );
      const parent = hit?.collider.parent();
      if (parent) carry = this.kinematicDelta.get(parent.handle);
      const belt = hit ? this.conveyorByCollider.get(hit.collider.handle) : undefined;
      if (belt !== undefined && this.conveyors[belt]) {
        const v = this.level.conveyors[belt]!.vel;
        carry = { x: v.x * DT, y: 0, z: v.z * DT };
      }
    }

    const desired = {
      x: p.vel.x * DT + (carry?.x ?? 0),
      y: p.vel.y * DT + (carry && carry.y > 0 ? carry.y : 0),
      z: p.vel.z * DT + (carry?.z ?? 0),
    };
    // Two passes, vertical then horizontal. A single combined pass lets Rapier's controller
    // cancel the rise of a jump made while pressed against a wall from a ledge edge
    // (reproduced in tests: jumping off an echo at the 1-2 cliff froze the player).
    const flags = RAPIER.QueryFilterFlags.EXCLUDE_SENSORS;
    const c0 = p.collider.translation();
    this.cc.computeColliderMovement(p.collider, { x: 0, y: desired.y, z: 0 }, flags, undefined, this.kccFilter);
    const my = this.cc.computedMovement().y;
    const g1 = this.cc.computedGrounded();
    p.collider.setTranslation({ x: c0.x, y: c0.y + my, z: c0.z });
    this.cc.computeColliderMovement(p.collider, { x: desired.x, y: UNSTICK, z: desired.z }, flags, undefined, this.kccFilter);
    const m2 = this.cc.computedMovement();
    const mv = { x: m2.x, y: my + m2.y, z: m2.z };
    const wasGrounded = p.grounded;
    p.grounded = (g1 && desired.y <= 0) || this.cc.computedGrounded();

    // Bonk: we wanted to go up and something stopped us.
    // Sliding along a wall shaves a little off mv.y, so only a real stop counts as a bonk.
    if (p.vel.y > 0 && mv.y < desired.y * 0.5) p.vel.y = 0;

    if (!p.grounded) p.airVy = p.vel.y;
    if (p.grounded && !wasGrounded && p.airVy < -6) this.events.push({ type: 'land', at: copy(p.pos) });

    p.pos = { x: p.pos.x + mv.x, y: p.pos.y + mv.y, z: p.pos.z + mv.z };
    this.teleport(p);
    p.body.setNextKinematicTranslation({ x: p.pos.x, y: p.pos.y + CENTER_OFFSET, z: p.pos.z });

    if (len > 0.1) p.face = snapFace(input.moveX, input.moveZ);
    // Facing follows intent. atan2 only feeds visuals, never physics, so it cannot break replay.
    if (len > 0.1) p.yaw = lerpAngle(p.yaw, Math.atan2(-input.moveX, -input.moveZ), 0.25);
  }

  private addEcho(track: EchoTrack): void {
    const pose: ActorPose = { x: 0, y: 0, z: 0, yaw: 0, speed: 0, grounded: true, held: -1 };
    track.sample(0, pose, this.reverse);
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(pose.x, pose.y + CENTER_OFFSET, pose.z),
    );
    // A flat-topped cylinder (not a capsule) so the echo is a dependable stepping stone.
    const collider = this.world.createCollider(RAPIER.ColliderDesc.cylinder(CENTER_OFFSET, RADIUS), body);
    const e: EchoState = { track, body, collider, pose, solid: false, held: -1 };
    this.echoes.push(e);
    this.echoByCollider.set(collider.handle, e);
  }

  private playerPose(): ActorPose {
    const p = this.player;
    return {
      x: p.pos.x,
      y: p.pos.y,
      z: p.pos.z,
      yaw: p.yaw,
      speed: Math.hypot(p.vel.x, p.vel.z),
      grounded: p.grounded,
      held: p.held,
    };
  }

  /**
   * Copies the current state into plain data for the renderer / tests.
   * @return {Snapshot}
   * Time: O(entities) / Space: O(entities)
   */
  snapshot(): Snapshot {
    const p = this.player;
    const echoes: EchoView[] = this.echoes.map((e) => ({
      ...e.pose,
      playing: this.tick < e.track.length,
      progress: Math.min(1, this.tick / e.track.length),
      reverse: this.reverse,
    }));
    const rec = this.recording;
    return {
      tick: this.tick,
      epoch: this.epoch,
      player: { ...this.playerPose(), vy: p.vel.y },
      echoes,
      boxes: this.boxes.map((b): BoxView => {
        const t = b.body.translation();
        return { x: t.x, y: t.y, z: t.z, held: b.holder !== null };
      }),
      doors: this.doors.map((d) => ({ y: d.body.translation().y, open: d.open })),
      platforms: this.platforms.map((pl) => ({ x: pl.pos.x, y: pl.pos.y, z: pl.pos.z })),
      plates: [...this.plates],
      plateTimers: this.level.plates.map((d, i) =>
        d.timer !== undefined && !this.weighted[i] ? this.timers[i]! / Math.round(d.timer * TICK_RATE) : 0,
      ),
      fans: [...this.fans],
      portals: [...this.portals],
      crumbles: this.crumbles.map((c) => {
        const fall = c.t - CRUMBLE_DELAY;
        return {
          shake: c.t < 0 ? 0 : Math.min(1, c.t / CRUMBLE_DELAY),
          drop: fall > 0 ? 0.5 * GRAVITY * (fall * DT) ** 2 : 0,
        };
      }),
      conveyors: [...this.conveyors],
      recording: rec
        ? { progress: rec.length / rec.capacity, secondsLeft: (rec.capacity - rec.length) / TICK_RATE }
        : null,
      status: this.status,
    };
  }

  /**
   * Frees the WASM-side world. The Sim must not be used afterwards.
   * @return {void}
   */
  dispose(): void {
    this.world.free();
  }
}

/**
 * The 8-way facing nearest to a move direction, unit length.
 * Why snap: drops land on a predictable spot (a crate lines up with a plate), and the result
 * comes from comparisons only, so it is identical in every JS engine.
 */
function snapFace(x: number, z: number): Face {
  const ax = Math.abs(x);
  const az = Math.abs(z);
  const D = Math.SQRT1_2;
  // tan(22.5°) ≈ 0.4142: within that of an axis, face along the axis; otherwise diagonal.
  if (az > ax * 2.4142) return { x: 0, z: Math.sign(z) };
  if (ax > az * 2.4142) return { x: Math.sign(x), z: 0 };
  return { x: Math.sign(x) * D, z: Math.sign(z) * D };
}

/** Facing at spawn from the level's spawn yaw (multiples of 45°; no trig, see snapFace). */
function spawnFace(yaw: number): Face {
  const k = (((Math.round(yaw / (Math.PI / 4)) % 8) + 8) % 8) as 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
  const D = Math.SQRT1_2;
  // yaw 0 faces -z; positive yaw turns toward -x (matches atan2(-x, -z) in updatePlayer).
  const table: Face[] = [
    { x: 0, z: -1 },
    { x: -D, z: -D },
    { x: -1, z: 0 },
    { x: -D, z: D },
    { x: 0, z: 1 },
    { x: D, z: D },
    { x: 1, z: 0 },
    { x: D, z: -D },
  ];
  return table[k]!;
}

/** True when a weight's foot point rests on the plate. */
function onPlate(def: PlateDef, w: Vec3): boolean {
  const margin = RADIUS * 0.6;
  return (
    Math.abs(w.x - def.pos.x) < def.half.x + margin &&
    Math.abs(w.z - def.pos.z) < def.half.z + margin &&
    w.y > def.pos.y - 0.25 &&
    w.y < def.pos.y + 0.4
  );
}

/** True when the player's feet are on a jump pad. */
function onPad(def: PadDef, w: Vec3): boolean {
  return (
    Math.abs(w.x - def.pos.x) < def.half.x &&
    Math.abs(w.z - def.pos.z) < def.half.z &&
    w.y > def.pos.y - 0.2 &&
    w.y < def.pos.y + 0.2
  );
}

/** True when the player's feet are inside a fan's column (a little slack above the top). */
function inFan(def: FanDef, w: Vec3): boolean {
  return (
    Math.abs(w.x - def.pos.x) < def.half.x &&
    Math.abs(w.z - def.pos.z) < def.half.z &&
    w.y > def.pos.y - 0.2 &&
    w.y < def.pos.y + def.height + 0.6
  );
}

/** True when the player's feet are on one pad of a portal. */
function onPortal(def: PortalDef, pad: Vec3, w: Vec3): boolean {
  return (
    Math.abs(w.x - pad.x) < def.half.x &&
    Math.abs(w.z - pad.z) < def.half.z &&
    w.y > pad.y - 0.2 &&
    w.y < pad.y + 0.5
  );
}

/** Door centre for an openness in [0, 1]: it sinks into the floor as it opens. */
function doorPos(def: DoorDef, open: number): Vec3 {
  const travel = def.size.y + 0.1;
  return { x: def.center.x, y: def.center.y - travel * smooth(open), z: def.center.z };
}

/** True when a foot point stands on the top face of a box-shaped def (with horizontal slack). */
function onTop(def: { center: Vec3; size: Vec3 }, w: Vec3, slack: number): boolean {
  const top = def.center.y + def.size.y / 2;
  return (
    Math.abs(w.x - def.center.x) < def.size.x / 2 + slack &&
    Math.abs(w.z - def.center.z) < def.size.z / 2 + slack &&
    w.y > top - 0.2 &&
    w.y < top + 0.3
  );
}
