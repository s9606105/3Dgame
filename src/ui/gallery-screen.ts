/**
 * MODULE: ui/gallery-screen
 * Purpose: The 關卡庫 list: live community levels and the bundled curated ones.
 * Use case: screen.open(); onPlay(code) plays a level; onClose returns to where the player was.
 */

import { type GalleryEntry, REPO, loadGallery } from '../game/gallery';
import { t } from '../i18n/i18n';

export class GalleryScreen {
  private readonly screen = document.getElementById('gallery-screen') as HTMLElement;
  private readonly list = document.getElementById('gallery-list') as HTMLElement;
  private readonly status = document.getElementById('gallery-status') as HTMLElement;
  onPlay: (code: string, title: string) => void = () => undefined;
  onMake: () => void = () => undefined;
  onClose: () => void = () => undefined;

  constructor() {
    document.getElementById('gallery-close')?.addEventListener('click', () => this.close());
    document.getElementById('gallery-make')?.addEventListener('click', () => {
      this.hide();
      this.onMake();
    });
    const all = document.getElementById('gallery-all') as HTMLAnchorElement | null;
    if (all) all.href = `https://github.com/${REPO}/issues?q=is%3Aissue+label%3Alevel`;
  }

  get isOpen(): boolean {
    return !this.screen.hidden;
  }

  open(): void {
    this.screen.hidden = false;
    document.exitPointerLock?.();
    this.status.textContent = t('讀取投稿中…');
    this.list.replaceChildren();
    void loadGallery().then((g) => {
      if (this.screen.hidden) return;
      const frag = document.createDocumentFragment();
      frag.append(this.section(t('玩家投稿'), g.live, g.error ?? (g.live.length ? null : t('還沒有通過審核的投稿，做一關來當第一個吧！'))));
      frag.append(this.section(t('精選'), g.curated, null));
      this.list.replaceChildren(frag);
      this.status.textContent = '';
    });
  }

  private section(title: string, entries: GalleryEntry[], note: string | null): DocumentFragment {
    const f = document.createDocumentFragment();
    const h = document.createElement('div');
    h.className = 'island-name';
    h.textContent = title;
    f.append(h);
    if (note) {
      const p = document.createElement('p');
      p.className = 'note';
      p.textContent = note;
      f.append(p);
    }
    const grid = document.createElement('div');
    grid.className = 'level-grid';
    for (const e of entries) {
      const b = document.createElement('button');
      b.type = 'button';
      const name = document.createElement('span');
      name.className = 'g-name';
      name.textContent = t(e.title); // untrusted: text only (t() only maps the built-in defaults)
      const meta = document.createElement('span');
      meta.className = 'num';
      meta.textContent = `by ${e.author}`;
      b.append(name, meta);
      b.addEventListener('click', () => {
        this.hide();
        this.onPlay(e.code, e.title);
      });
      grid.append(b);
    }
    if (entries.length) f.append(grid);
    return f;
  }

  /** Closes without the onClose callback (we are going somewhere else). */
  private hide(): void {
    this.screen.hidden = true;
  }

  close(): void {
    if (this.screen.hidden) return;
    this.screen.hidden = true;
    this.onClose();
  }
}
