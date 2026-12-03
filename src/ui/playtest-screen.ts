/**
 * MODULE: ui/playtest-screen
 * Purpose: The 試玩紀錄 sheet: what this browser has recorded about where you got stuck, with
 *          copy / report-on-GitHub / clear. Nothing leaves the browser unless the player sends it.
 * Use case: screen.open(); onClose returns to where the player was.
 */

import { REPO } from '../game/gallery';
import type { PlaytestLog } from '../game/playtest';
import { LEVELS } from '../sim/levels';
import { levelName, t } from '../i18n/i18n';

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const URL_MAX = 7500;

export class PlaytestScreen {
  private readonly screen = $('playtest-screen');
  private readonly list = $('playtest-list');
  private readonly note = $('playtest-note');
  onClose: () => void = () => undefined;

  constructor(
    private readonly log: PlaytestLog,
    private readonly version: string,
  ) {
    $('playtest-close').addEventListener('click', () => this.close());
    $('playtest-copy').addEventListener('click', () => void this.copy());
    $('playtest-report').addEventListener('click', () => this.reportIssue());
    $('playtest-clear').addEventListener('click', () => {
      this.log.reset();
      this.render();
      this.note.textContent = t('紀錄已清除。');
    });
  }

  get isOpen(): boolean {
    return !this.screen.hidden;
  }

  open(): void {
    this.log.flushTime();
    this.screen.hidden = false;
    document.exitPointerLock?.();
    this.note.textContent = t('只存在這個瀏覽器裡，不會自動上傳。想幫忙改進遊戲，可以複製或回報給作者。');
    this.render();
  }

  private render(): void {
    const rows = this.log.stuckest().slice(0, 12);
    if (!rows.length) {
      const p = document.createElement('p');
      p.className = 'note';
      p.textContent = t('還沒有紀錄。玩幾關之後再來看看。');
      this.list.replaceChildren(p);
      return;
    }
    const ol = document.createElement('ol');
    ol.className = 'board';
    for (const [id, s] of rows) {
      const def = LEVELS.find((l) => l.id === id);
      const li = document.createElement('li');
      const mark = document.createElement('span');
      mark.className = 'rank';
      mark.textContent = s.clears ? '✓' : '…';
      const name = document.createElement('span');
      name.className = 'who';
      name.textContent = `${id} ${def ? levelName(def) : ''}`;
      const time = document.createElement('span');
      time.className = 'time';
      time.textContent =
        t('{m} 分 · 重來 {r} · 回溯 {w} · 掉落 {f}', { m: Math.round(s.ms / 60_000), r: s.restarts, w: s.rewinds, f: s.falls }) + (s.solutions ? t(' · 看過解法') : '');
      li.append(mark, name, time);
      ol.append(li);
    }
    this.list.replaceChildren(ol);
  }

  private async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.log.report(this.version));
      this.note.textContent = t('已複製，貼給作者就好。');
    } catch {
      this.note.textContent = t('瀏覽器不允許複製，請改用「回報到 GitHub」。');
    }
  }

  private reportIssue(): void {
    let body = this.log.report(this.version);
    const make = (b: string) => `https://github.com/${REPO}/issues/new?${new URLSearchParams({ title: '[試玩] 試玩紀錄', body: b, labels: 'playtest' }).toString()}`;
    // Very long diaries: keep the readable table, drop the raw JSON.
    if (make(body).length > URL_MAX) body = body.slice(0, body.indexOf('```json')) + t('（完整紀錄太長，請用「複製紀錄」貼在下面）');
    window.open(make(body), '_blank', 'noopener');
  }

  close(): void {
    if (this.screen.hidden) return;
    this.screen.hidden = true;
    this.onClose();
  }
}
