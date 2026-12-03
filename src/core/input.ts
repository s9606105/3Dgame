/**
 * MODULE: core/input
 * Purpose: Keyboard, mouse and gamepad → camera orbit deltas, per-tick InputFrames and commands.
 * Use case: input.frame(cameraYaw) once per sim tick; input.takeCommands() once per tick.
 *
 * Movement is converted to world space here, using the camera yaw, so the simulation never
 * needs to know where the camera is.
 */

import type { InputFrame } from '../sim/types';
import { TouchControls } from './touch';

export type Command = 'record' | 'rewind' | 'deleteEcho' | 'next' | 'mute' | 'restartLevel' | 'levels' | { level: number };

const MOVE_KEYS = {
  fwd: ['KeyW', 'ArrowUp'],
  back: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  jump: ['Space'],
  grab: ['KeyG', 'ShiftLeft', 'ShiftRight'],
};

export class Input {
  private readonly held = new Set<string>();
  private commands: Command[] = [];
  /** Accumulated camera orbit deltas (radians) since last read. */
  private orbitX = 0;
  private orbitY = 0;
  private dragging = false;
  private padButtons: boolean[] = [];
  private touch: TouchControls | null = null;
  /** Set by any key / click so the title screen can start on first interaction. */
  anyPressed = false;

  constructor(private readonly canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      // Typing in a text field (level name in the editor) must not move or record.
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
      this.anyPressed = true;
      this.held.add(e.code);
      const cmd = keyCommand(e.code);
      if (cmd) this.commands.push(cmd);
      if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.held.delete(e.code));
    window.addEventListener('blur', () => this.held.clear());

    canvas.addEventListener('pointerdown', (e) => {
      this.anyPressed = true;
      if (e.pointerType === 'touch') {
        this.enableTouch();
        return;
      }
      if (e.pointerType === 'mouse' && document.pointerLockElement !== canvas) {
        // Pointer lock can be refused (iframes, some browsers): dragging still orbits.
        canvas.requestPointerLock?.()?.catch?.(() => undefined);
        this.dragging = true;
      }
    });
    window.addEventListener('pointerup', (e) => {
      if (e.pointerType === 'mouse') this.dragging = false;
    });
    window.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      if (document.pointerLockElement === canvas || this.dragging) {
        this.orbitX -= e.movementX * 0.0032;
        this.orbitY += e.movementY * 0.0026;
      }
    });
    if (matchMedia('(pointer: coarse)').matches || new URLSearchParams(location.search).has('touch')) this.enableTouch();
  }

  /** Lazily creates on-screen controls on the first touch (or on touch-first devices). */
  enableTouch(): void {
    this.touch ??= new TouchControls(this.canvas, (c) => this.commands.push(c));
  }

  get isTouch(): boolean {
    return this.touch !== null;
  }

  get pointerLocked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  /**
   * Returns and clears camera orbit deltas, including the right gamepad stick.
   * @param {number} dt Frame seconds.
   * @return {{ yaw: number, pitch: number }}
   */
  takeOrbit(dt: number): { yaw: number; pitch: number } {
    const pad = this.pad();
    if (pad) {
      this.orbitX -= dead(pad.axes[2] ?? 0) * 2.6 * dt;
      this.orbitY += dead(pad.axes[3] ?? 0) * 1.8 * dt;
    }
    if (this.touch) {
      const t = this.touch.takeOrbit();
      this.orbitX += t.yaw;
      this.orbitY += t.pitch;
    }
    if (this.held.has('KeyQ')) this.orbitX += 2.2 * dt;
    if (this.held.has('KeyE')) this.orbitX -= 2.2 * dt;
    const r = { yaw: this.orbitX, pitch: this.orbitY };
    this.orbitX = 0;
    this.orbitY = 0;
    return r;
  }

  /** Returns and clears queued commands (keyboard + gamepad edges). */
  takeCommands(): Command[] {
    const pad = this.pad();
    if (pad) {
      const edge = (i: number) => {
        const now = pad.buttons[i]?.pressed ?? false;
        const was = this.padButtons[i] ?? false;
        this.padButtons[i] = now;
        return now && !was;
      };
      if (edge(2)) this.commands.push('record'); // X / Square
      if (edge(3)) this.commands.push('rewind'); // Y / Triangle
      if (edge(1)) this.commands.push('deleteEcho'); // B / Circle
      if (edge(9)) this.commands.push('next'); // Start
    }
    const c = this.commands;
    this.commands = [];
    return c;
  }

  /**
   * Builds this tick's movement intent in world space.
   * @param {number} cameraYaw Camera yaw; 0 means the camera looks toward -z.
   * @return {InputFrame}
   * Time: O(1) / Space: O(1)
   */
  frame(cameraYaw: number): InputFrame {
    const h = (codes: string[]) => codes.some((c) => this.held.has(c));
    let ix = (h(MOVE_KEYS.right) ? 1 : 0) - (h(MOVE_KEYS.left) ? 1 : 0);
    let iy = (h(MOVE_KEYS.fwd) ? 1 : 0) - (h(MOVE_KEYS.back) ? 1 : 0);
    let jump = h(MOVE_KEYS.jump);
    const pad = this.pad();
    if (pad) {
      const ax = dead(pad.axes[0] ?? 0);
      const ay = dead(pad.axes[1] ?? 0);
      if (Math.abs(ax) + Math.abs(ay) > 0) {
        ix = ax;
        iy = -ay;
      }
      jump ||= pad.buttons[0]?.pressed ?? false;
    }
    let grab = h(MOVE_KEYS.grab) || (pad?.buttons[5]?.pressed ?? false) || (pad?.buttons[4]?.pressed ?? false);
    grab ||= this.touch?.grab ?? false;
    if (this.touch && (this.touch.moveX !== 0 || this.touch.moveY !== 0)) {
      ix = this.touch.moveX;
      iy = this.touch.moveY;
    }
    jump ||= this.touch?.jump ?? false;
    const len = Math.hypot(ix, iy);
    if (len > 1) {
      ix /= len;
      iy /= len;
    }
    // forward = (-sin yaw, -cos yaw), right = (cos yaw, -sin yaw)
    const s = Math.sin(cameraYaw);
    const c = Math.cos(cameraYaw);
    return { moveX: -s * iy + c * ix, moveZ: -c * iy - s * ix, jump, grab };
  }

  private pad(): Gamepad | null {
    const pads = navigator.getGamepads?.() ?? [];
    for (const p of pads) if (p && p.connected) return p;
    return null;
  }
}

function dead(v: number): number {
  return Math.abs(v) < 0.15 ? 0 : v;
}

function keyCommand(code: string): Command | null {
  switch (code) {
    case 'KeyR':
      return 'record';
    case 'KeyF':
      return 'rewind';
    case 'KeyX':
    case 'Backspace':
      return 'deleteEcho';
    case 'Enter':
      return 'next';
    case 'KeyM':
      return 'mute';
    case 'KeyK':
      return 'restartLevel';
    case 'KeyL':
      return 'levels';
    default:
      if (/^Digit[1-9]$/.test(code)) return { level: Number(code.slice(5)) - 1 };
      return null;
  }
}
