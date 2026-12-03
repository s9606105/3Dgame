/**
 * MODULE: ui/hud
 * Purpose: DOM overlay: level title and hint, echo slots, recording ring, banners, screens.
 * Use case: hud.update(snapshot) each frame; it only touches the DOM when values change.
 */

import { LEVELS, type LevelDef } from '../sim/levels';
import type { Snapshot } from '../sim/types';
import { islandName, levelHint, levelName, t } from '../i18n/i18n';

const $ = <T extends HTMLElement>(id: string) => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} missing`);
  return el as T;
};

const RING = 119.4;

export class Hud {
  private readonly root = $('hud');
  private readonly title = $('hud-title');
  private readonly island = $('hud-island');
  private readonly hint = $('hud-hint');
  private readonly slots = $('echo-slots');
  private readonly ring = document.getElementById('rec-ring') as unknown as SVGCircleElement;
  private readonly recLabel = $('rec-label');
  private readonly vignette = $('rec-vignette');
  private readonly flashEl = $('flash');
  private readonly bannerEl = $('banner');
  private readonly tech = $('tech');
  private bannerTimer = 0;
  private lastKey = '';

  show(): void {
    this.root.hidden = false;
  }

  private solutionShown = false;
  private readonly solutionBtn = document.getElementById('solution-btn') as HTMLElement | null;

  /** Shows the 看解法 button; touches the DOM only on change. */
  setSolution(on: boolean): void {
    if (on === this.solutionShown || !this.solutionBtn) return;
    this.solutionShown = on;
    this.solutionBtn.hidden = !on;
    if (on) this.banner(t('卡住了嗎？右上角可以看解法'), 2600);
  }

  hide(): void {
    this.root.hidden = true;
  }

  private touch = false;

  setTouch(on: boolean): void {
    if (this.touch === on) return;
    this.touch = on;
    this.lastKey = '';
  }

  setLevel(def: LevelDef, _index: number, _total: number): void {
    if (def.island === 0) {
      this.island.textContent = t('自訂關卡');
    } else {
      const inIsland = LEVELS.filter((l) => l.island === def.island);
      const pos = inIsland.findIndex((l) => l.id === def.id) + 1;
      this.island.textContent = `${islandName(def.island)} · ${pos} / ${inIsland.length}`;
    }
    this.title.textContent = levelName(def);
    this.hint.textContent = levelHint(def);
    this.lastKey = '';
  }

  /** Replaces the hint line (the coach updates it live on the first levels). Cheap when unchanged. */
  setHint(text: string, coaching: boolean): void {
    if (this.hint.textContent !== text) this.hint.textContent = text;
    this.hint.classList.toggle('coach', coaching);
  }

  /** Star targets under the level title; null hides the line (custom levels, replays). */
  setGoals(text: string | null): void {
    const el = $('hud-goals');
    el.hidden = text === null;
    el.textContent = text ?? '';
  }

  setTech(text: string): void {
    this.tech.textContent = text;
  }

  /**
   * Syncs echo slots and recording state. Cheap when nothing changed.
   * @param {Snapshot} s
   * @param {number} maxEchoes
   */
  update(s: Snapshot, maxEchoes: number): void {
    const rec = s.recording;
    const key = `${s.echoes.length}/${maxEchoes}/${rec ? Math.ceil(rec.secondsLeft * 10) : '-'}`;
    if (key === this.lastKey) return;
    this.lastKey = key;

    if (this.slots.childElementCount !== maxEchoes) {
      this.slots.replaceChildren(
        ...Array.from({ length: maxEchoes }, () => {
          const d = document.createElement('div');
          d.className = 'slot';
          return d;
        }),
      );
    }
    [...this.slots.children].forEach((c, i) => c.classList.toggle('used', i < s.echoes.length));

    this.vignette.classList.toggle('on', rec !== null);
    if (rec) {
      this.ring.style.strokeDashoffset = String(RING * rec.progress);
      this.recLabel.textContent = t('錄製中 {s} 秒', { s: rec.secondsLeft.toFixed(1) });
    } else {
      this.ring.style.strokeDashoffset = String(RING);
      this.recLabel.textContent =
        maxEchoes === 0
          ? t('這一關不用回聲')
          : s.echoes.length >= maxEchoes
          ? this.touch
            ? t('回聲已滿：可按「刪除」')
            : t('回聲已滿：X 刪除、F 回溯')
          : this.touch
            ? t('按「錄」錄製回聲')
            : t('按 R 錄製回聲');
    }
  }

  banner(text: string, ms = 1400): void {
    this.bannerEl.textContent = text;
    this.bannerEl.classList.add('show');
    window.clearTimeout(this.bannerTimer);
    this.bannerTimer = window.setTimeout(() => this.bannerEl.classList.remove('show'), ms);
  }

  flash(): void {
    this.flashEl.classList.remove('go');
    void this.flashEl.offsetWidth; // restart the CSS animation
    this.flashEl.classList.add('go');
  }
}
