/**
 * MODULE: ui/board-screen
 * Purpose: The 排行榜 sheet: the verified top 10 of one level, with a level picker.
 * Use case: screen.open(levelId); onClose returns to where the player was.
 */

import { type Board, type PendingStatus, checkPending, fetchBoard, formatTicks, invalidateBoardCache, loadPending } from '../game/leaderboard';
import par from '../sim/par.json';
import type { Progress } from './progress';
import { REPO } from '../game/gallery';
import { LEVELS } from '../sim/levels';
import { PHYSICS_VERSION } from '../sim/physics-version';
import { levelName, t } from '../i18n/i18n';

export class BoardScreen {
  private readonly screen = document.getElementById('board-screen') as HTMLElement;
  private readonly pick = document.getElementById('board-level') as HTMLSelectElement;
  private readonly list = document.getElementById('board-list') as HTMLElement;
  private readonly status = document.getElementById('board-status') as HTMLElement;
  private readonly mine = document.getElementById('board-mine') as HTMLElement;
  private board: Board | null = null;
  onClose: () => void = () => undefined;

  constructor(private readonly progress: Progress) {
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
    void this.renderMine().then(() => fetchBoard()).then(({ board, error }) => {
      this.board = board;
      this.status.textContent = error ?? '';
      if (!this.screen.hidden) this.render();
    });
  }

  private render(): void {
    if (!this.board) return;
    const rows = this.board.levels[this.pick.value] ?? [];
    const ol = document.createElement('ol');
    ol.className = 'board';
    // The built-in solution's time as a yardstick, so an empty board still gives a target.
    const ref = (par as Record<string, { ticks: number; echoes: number }>)[this.pick.value];
    if (ref) {
      const li = document.createElement('li');
      li.className = 'ref';
      const rank = document.createElement('span');
      rank.className = 'rank';
      rank.textContent = '·';
      const name = document.createElement('span');
      name.className = 'who';
      name.textContent = t('參考：內建解法');
      const time = document.createElement('span');
      time.className = 'time';
      time.textContent = t('{s} 秒 · {n} 回聲', { s: formatTicks(ref.ticks), n: ref.echoes });
      li.append(rank, name, time);
      ol.append(li);
    }
    // Your own best, from this browser: no account, never uploaded.
    const mine = this.progress.best(this.pick.value);
    if (mine !== undefined) {
      const li = document.createElement('li');
      li.className = 'ref you';
      const rank = document.createElement('span');
      rank.className = 'rank';
      rank.textContent = '★';
      const name = document.createElement('span');
      name.className = 'who';
      name.textContent = t('你（本機最佳）');
      const time = document.createElement('span');
      time.className = 'time';
      const diff = ref ? mine - ref.ticks / 60 : null;
      time.textContent =
        t('{s} 秒', { s: mine.toFixed(1) }) + (diff === null ? '' : ` · ${diff <= 0 ? '−' : '+'}${Math.abs(diff).toFixed(1)}`);
      if (diff !== null) time.title = t('跟內建解法比');
      li.append(rank, name, time);
      ol.append(li);
    }
    if (!rows.length) {
      const p = document.createElement('p');
      p.className = 'note';
      p.textContent = t('這關還沒有玩家上榜。過關後按「上傳到排行榜」，你就是第一名！');
      this.list.replaceChildren(p, ol);
      return;
    }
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

  /** "Your submissions": what happened to each score this browser sent in the last day. */
  private async renderMine(): Promise<void> {
    const pending = loadPending();
    if (!pending.length) {
      this.mine.replaceChildren();
      return;
    }
    const h = document.createElement('p');
    h.className = 'note mine-head';
    h.textContent = t('你的投稿');
    const ul = document.createElement('ul');
    ul.className = 'mine';
    this.mine.replaceChildren(h, ul);
    const statuses = await Promise.all(pending.map((p) => checkPending(p)));
    if (statuses.some((s) => s.kind === 'ok')) invalidateBoardCache();
    pending.forEach((p, i) => {
      const s = statuses[i]!;
      const li = document.createElement('li');
      li.textContent = `${p.levelId} · ${t('{s} 秒', { s: p.secs.toFixed(1) })} · ${STATUS_TEXT[s.kind]()} `;
      const link = document.createElement('a');
      link.target = '_blank';
      link.rel = 'noopener';
      if (s.kind === 'missing' || s.kind === 'waiting') {
        link.href = p.url;
        link.textContent = t('重新打開 GitHub');
      } else if ('issue' in s) {
        link.href = s.issue;
        link.textContent = t('看機器人的回覆');
      }
      if (link.href) li.append(link);
      ul.append(li);
    });
  }

  close(): void {
    if (this.screen.hidden) return;
    this.screen.hidden = true;
    this.onClose();
  }
}

const STATUS_TEXT: Record<PendingStatus['kind'], () => string> = {
  waiting: () => t('GitHub 上還沒看到，剛送出的話等一兩分鐘'),
  missing: () => t('GitHub 上找不到，可能還沒按「Create」'),
  verifying: () => t('⏳ 機器人驗證中'),
  ok: () => t('✓ 已驗證'),
  rejected: () => t('✗ 沒通過驗證'),
  unknown: () => t('暫時查不到狀態'),
};
