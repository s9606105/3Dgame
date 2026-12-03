/**
 * MODULE: core/touch
 * Purpose: On-screen controls for touch devices: a floating joystick on the left half,
 *          camera drag on the right half, and action buttons.
 * Use case: Created by Input when the device has a coarse pointer or on the first touch.
 *
 * Uses Pointer Events with per-pointer ids so a thumb on the stick and a thumb dragging
 * the camera never steal each other's input (multi-touch safe).
 */

import type { Command } from './input';
import { t } from '../i18n/i18n';

const STICK_RADIUS = 56;

export class TouchControls {
  /** Joystick vector, x right, y up, length ≤ 1. */
  moveX = 0;
  moveY = 0;
  jump = false;
  grab = false;
  orbitX = 0;
  orbitY = 0;
  private stickId: number | null = null;
  private camId: number | null = null;
  private stickOrigin = { x: 0, y: 0 };
  private camLast = { x: 0, y: 0 };
  private readonly root: HTMLDivElement;
  private readonly base: HTMLDivElement;
  private readonly knob: HTMLDivElement;

  constructor(
    canvas: HTMLCanvasElement,
    private readonly push: (c: Command) => void,
  ) {
    document.body.classList.add('touch');
    this.root = el('div', 'touch-ui');
    this.base = el('div', 'stick-base');
    this.knob = el('div', 'stick-knob');
    this.base.append(this.knob);
    this.root.append(this.base);

    const buttons = el('div', 'touch-buttons');
    buttons.append(
      this.button(t('跳'), 'btn-jump', () => (this.jump = true), () => (this.jump = false)),
      this.button(t('拿'), 'btn-grab', () => (this.grab = true), () => (this.grab = false)),
      this.button(t('錄'), 'btn-rec', () => this.push('record')),
      this.button(t('回溯'), 'btn-rewind', () => this.push('rewind')),
      this.button(t('刪除'), 'btn-del', () => this.push('deleteEcho')),
    );
    this.root.append(buttons);
    document.body.append(this.root);

    canvas.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointermove', this.onMove, { passive: false });
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('pointercancel', this.onUp);
  }

  setVisible(v: boolean): void {
    this.root.hidden = !v;
  }

  private button(label: string, cls: string, down: () => void, up?: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `tbtn ${cls}`;
    b.textContent = label;
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      b.classList.add('down');
      b.setPointerCapture(e.pointerId);
      down();
    });
    const release = () => {
      b.classList.remove('down');
      up?.();
    };
    b.addEventListener('pointerup', release);
    b.addEventListener('pointercancel', release);
    return b;
  }

  private readonly onDown = (e: PointerEvent): void => {
    if (e.pointerType !== 'touch') return;
    e.preventDefault();
    if (e.clientX < window.innerWidth * 0.45 && this.stickId === null) {
      this.stickId = e.pointerId;
      this.stickOrigin = { x: e.clientX, y: e.clientY };
      this.base.style.transform = `translate(${e.clientX - STICK_RADIUS}px, ${e.clientY - STICK_RADIUS}px)`;
      this.base.classList.add('active');
      this.knob.style.transform = 'translate(0px, 0px)';
    } else if (this.camId === null) {
      this.camId = e.pointerId;
      this.camLast = { x: e.clientX, y: e.clientY };
    }
  };

  private readonly onMove = (e: PointerEvent): void => {
    if (e.pointerId === this.stickId) {
      e.preventDefault();
      let dx = e.clientX - this.stickOrigin.x;
      let dy = e.clientY - this.stickOrigin.y;
      const len = Math.hypot(dx, dy);
      if (len > STICK_RADIUS) {
        dx = (dx / len) * STICK_RADIUS;
        dy = (dy / len) * STICK_RADIUS;
      }
      this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
      const k = len < 8 ? 0 : 1 / STICK_RADIUS; // small dead zone
      this.moveX = dx * k;
      this.moveY = -dy * k;
    } else if (e.pointerId === this.camId) {
      e.preventDefault();
      this.orbitX -= (e.clientX - this.camLast.x) * 0.006;
      this.orbitY += (e.clientY - this.camLast.y) * 0.005;
      this.camLast = { x: e.clientX, y: e.clientY };
    }
  };

  private readonly onUp = (e: PointerEvent): void => {
    if (e.pointerId === this.stickId) {
      this.stickId = null;
      this.moveX = 0;
      this.moveY = 0;
      this.base.classList.remove('active');
    } else if (e.pointerId === this.camId) {
      this.camId = null;
    }
  };

  takeOrbit(): { yaw: number; pitch: number } {
    const r = { yaw: this.orbitX, pitch: this.orbitY };
    this.orbitX = 0;
    this.orbitY = 0;
    return r;
  }
}

function el(tag: 'div', cls: string): HTMLDivElement {
  const d = document.createElement(tag);
  d.className = cls;
  return d;
}
