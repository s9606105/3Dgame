/**
 * MODULE: sim/physics-version
 * Purpose: A version number for "how the simulation behaves". Replays are inputs only, so any
 *          change to physics constants, step order, level geometry or the Rapier build can make an
 *          old replay end somewhere else. Leaderboard entries record the version they were verified
 *          under, so a later change never silently invalidates (or re-ranks) them.
 * Use case: Bump PHYSICS_VERSION whenever tests/physics-stamp.test.ts fails, then clear
 *           src/sim/physics-stamp.json's `fp` and run `npm run gen:solutions` to re-stamp.
 */
import stamp from './physics-stamp.json';

export const PHYSICS_VERSION: number = stamp.version;
