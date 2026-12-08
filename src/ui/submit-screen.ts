/**
 * MODULE: ui/submit-screen
 * Purpose: The 上榜 sheet. Explains, before leaving the game, what submitting a score involves
 *          (a GitHub account, pressing Create, a bot re-running the replay, a few minutes' wait),
 *          then opens the prefilled issue from a real link.
 * Use case: screen.open(info) from the clear card.
 *
 * Why a link and not window.open: the replay is encoded asynchronously, and Safari drops the
 * click's user activation across an await, silently blocking the pop-up. An <a target=_blank>
 * whose href is ready before the click is never blocked.
 */

import { addPending, type PendingScore } from '../game/leaderboard';
import { t } from '../i18n/i18n';

export class SubmitScreen {
  private readonly screen = document.getElementById('submit-screen') as HTMLElement;
  private readonly go = document.getElementById('submit-go') as HTMLAnchorElement;
  private readonly note = document.getElementById('submit-note') as HTMLElement;
  private info: Omit<PendingScore, 'at'> | null = null;

  constructor() {
    this.go.addEventListener('click', () => {
      if (!this.info) return;
      addPending({ ...this.info, at: Date.now() });
      this.note.textContent = t('送出了嗎？在 GitHub 按下「Create」之後，打開「排行榜」就能看到這筆投稿的驗證進度。');
      this.go.textContent = t('再打開一次 GitHub');
    });
    document.getElementById('submit-close')?.addEventListener('click', () => this.close());
  }

  get isOpen(): boolean {
    return !this.screen.hidden;
  }

  open(info: Omit<PendingScore, 'at'>): void {
    this.info = info;
    this.go.href = info.url;
    this.go.textContent = t('打開 GitHub 送出');
    this.note.textContent = '';
    this.screen.hidden = false;
  }

  close(): void {
    this.screen.hidden = true;
  }
}
