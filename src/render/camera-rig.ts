/**
 * MODULE: render/camera-rig
 * Purpose: Third-person orbit camera that follows the player and avoids clipping into terrain.
 * Use case: rig.update(dt, target, orbitDelta) every frame before rendering.
 */

import * as THREE from 'three/webgpu';

const MIN_PITCH = -0.15;
const MAX_PITCH = 1.15;

export class CameraRig {
  yaw = 0;
  pitch = 0.38;
  distance = 7.5;
  private readonly focus = new THREE.Vector3();
  private readonly ray = new THREE.Raycaster();
  private readonly dir = new THREE.Vector3();
  private currentDist = 7.5;
  private shake = 0;

  constructor(private readonly camera: THREE.PerspectiveCamera) {}

  /** Snap instantly (level start / rewind). */
  reset(target: THREE.Vector3, yaw: number): void {
    this.yaw = yaw;
    this.pitch = 0.38;
    this.focus.copy(target);
    this.currentDist = this.distance;
  }

  kick(amount: number): void {
    this.shake = Math.max(this.shake, amount);
  }

  /**
   * @param {number} dt Seconds.
   * @param {THREE.Vector3} target Player position (feet).
   * @param {{yaw: number, pitch: number}} orbit Deltas from input.
   * @param {THREE.Object3D[]} blockers Meshes the camera must stay in front of.
   * Time: O(blockers) raycast / Space: O(1)
   */
  update(dt: number, target: THREE.Vector3, orbit: { yaw: number; pitch: number }, blockers: THREE.Object3D[]): void {
    this.yaw += orbit.yaw;
    this.pitch = Math.min(MAX_PITCH, Math.max(MIN_PITCH, this.pitch + orbit.pitch));

    // Critically-damped-ish follow; vertical follows slower so jumps do not jerk the view.
    const kx = 1 - Math.exp(-10 * dt);
    const ky = 1 - Math.exp(-5 * dt);
    this.focus.x += (target.x - this.focus.x) * kx;
    this.focus.z += (target.z - this.focus.z) * kx;
    this.focus.y += (target.y + 1.2 - this.focus.y) * ky;

    this.dir.set(
      Math.sin(this.yaw) * Math.cos(this.pitch),
      Math.sin(this.pitch),
      Math.cos(this.yaw) * Math.cos(this.pitch),
    );
    let want = this.distance;
    this.ray.set(this.focus, this.dir);
    this.ray.far = this.distance;
    const hit = this.ray.intersectObjects(blockers, false)[0];
    if (hit) want = Math.max(1.2, hit.distance - 0.35);
    // Pull in fast, ease back out slowly.
    const k = want < this.currentDist ? 1 - Math.exp(-25 * dt) : 1 - Math.exp(-3 * dt);
    this.currentDist += (want - this.currentDist) * k;

    this.camera.position.copy(this.focus).addScaledVector(this.dir, this.currentDist);
    if (this.shake > 0) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake;
      this.camera.position.y += (Math.random() - 0.5) * this.shake;
      this.shake = Math.max(0, this.shake - dt * 0.8);
    }
    this.camera.lookAt(this.focus);
  }
}
