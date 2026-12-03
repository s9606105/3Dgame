/**
 * MODULE: core/frame-monitor
 * Purpose: Watches the real frame rate and asks for a quality downgrade when it stays low.
 * Use case: monitor.tick(dt) every frame while playing; it returns true when the caller should
 *           step quality down (Stage.downgrade).
 *
 * Why windows, not instant fps: one long frame (level load, GC) must not cost the player their
 * shadows. Two consecutive slow windows are required, and the first seconds after any change are
 * ignored so shader compilation does not count against the device.
 */

const WINDOW = 2.5; // seconds
const SLOW_FPS = 42;
const SETTLE = 4; // seconds ignored after start or a downgrade
const HICCUP = 0.2; // frames longer than this are a stall (tab switch, alert), not slowness

export class FrameMonitor {
  private t = 0;
  private frames = 0;
  private slowWindows = 0;
  private settle = SETTLE;

  /**
   * @param {number} dt Real seconds since the last frame.
   * @return {boolean} true when quality should drop one tier now.
   * Time: O(1) / Space: O(1)
   */
  tick(dt: number): boolean {
    if (this.settle > 0) {
      this.settle -= dt;
      return false;
    }
    if (dt > HICCUP) return false;
    this.t += dt;
    this.frames++;
    if (this.t < WINDOW) return false;
    const fps = this.frames / this.t;
    this.t = 0;
    this.frames = 0;
    this.slowWindows = fps < SLOW_FPS ? this.slowWindows + 1 : 0;
    if (this.slowWindows < 2) return false;
    this.slowWindows = 0;
    this.settle = SETTLE;
    return true;
  }

  /** Call after a level load: its first frames are dominated by shader compiles. */
  reset(): void {
    this.t = 0;
    this.frames = 0;
    this.slowWindows = 0;
    this.settle = SETTLE;
  }
}
