/**
 * MODULE: ui/board-screen
 * Purpose: The 排行榜 sheet: the verified top 10 of one level, with a level picker.
 * Use case: screen.open(levelId); onClose returns to where the player was.
 */

import { type Board, fetchBoard, formatTicks } from '../game/leaderboard';
import { REPO } from '../game/gallery';
import { LEVELS } from '../sim/levels';
import { PHYSICS_VERSION } from '../sim/physics-version';
import { levelName, t } from '../i18n/i18n';

export class BoardScreen {
  private readonly screen = document.getElementById('board-screen') as HTMLElement;
  private readonly pick = document.getElementById('board-level') as HTMLSelectElement;
  private readonly list = document.getElementById('board-list') as HTMLElement;
  private readonly status = document.getElementById('board-status') as HTMLElement;
  private board: Board | null = null;
  onClose: () => void = () => undefined;

  constructor() {
    document.getElementById('board-close')?.addEventListener('click', () => this.close());
    for (const def of LEVELS) {
      const o = document.createElement('option');
      o.value = def.id;
      o.textContent = `${def.id}　${levelName(def)}`;
      this.pick.append(o);
    }
    this.pick.addEventListener('change', () => this.render());
    const all = document.getElementById('board-all') as HTMLAnchorElement | null;
    if (all) all.href = `https://github.com/${REPO}/issues?q=is%3Aissue+label%3Ascore`;
  }

  get isOpen(): boolean {
    return !this.screen.hidden;
  }

  /** @param {string} levelId The level to show first (the one being played). */
  open(levelId: string): void {
    this.screen.hidden = false;
    document.exitPointerLock?.();
    this.pick.value = levelId;
    this.status.textContent = t('讀取排行榜中…');
    this.list.replaceChildren();
    void fetchBoard().then(({ board, error }) => {
      this.board = board;
      this.status.textContent = error ?? '';
      if (!this.screen.hidden) this.render();
    });
  }

  private render(): void {
    if (!this.board) return;
    const rows = this.board.levels[this.pick.value] ?? [];
    if (!rows.length) {
      const p = document.createElement('p');
      p.className = 'note';
      p.textContent = t('這關還沒有人上榜。過關後按「上榜」，你就是第一名！');
      this.list.replaceChildren(p);
      return;
    }
    const ol = document.createElement('ol');
    ol.className = 'board';
    rows.forEach((r, i) => {
      const li = document.createElement('li');
      const rank = document.createElement('span');
      rank.className = 'rank';
      rank.textContent = i < 3 ? ['🥇', '🥈', '🥉'][i]! : String(i + 1);
      const name = document.createElement('a');
      name.className = 'who';
      name.textContent = r.name; // untrusted: text only
      name.href = `https://github.com/${REPO}/issues/${r.issue}`;
      name.target = '_blank';
      name.rel = 'noopener';
      const time = document.createElement('span');
      time.className = 'time';
      // Verified under older physics: still valid then, but no longer replayable as-is.
      const old = (r.pv ?? 1) !== PHYSICS_VERSION;
      time.textContent = t('{s} 秒 · {n} 回聲', { s: formatTicks(r.ticks), n: r.echoes }) + (old ? t(' · 舊版') : '');
      if (old) time.title = t('這筆成績是在舊版物理下驗證的');
      li.append(rank, name, time);
      ol.append(li);
    });
    this.list.replaceChildren(ol);
  }

  close(): void {
    if (this.screen.hidden) return;
    this.screen.hidden = true;
    this.onClose();
  }
}
