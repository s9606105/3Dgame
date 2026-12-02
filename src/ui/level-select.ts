/**
 * MODULE: ui/level-select
 * Purpose: The level picker: levels grouped by island, with lock state and best time.
 * Use case: levelSelect.open(currentIndex) from the title or the in-game menu button.
 */

import { ISLAND_NAMES, LEVELS } from '../sim/levels';
import type { Progress } from './progress';

export class LevelSelect {
  private readonly screen = document.getElementById('levels-screen') as HTMLElement;
  private readonly list = document.getElementById('level-list') as HTMLElement;
  onPick: (index: number) => void = () => undefined;
  onClose: () => void = () => undefined;

  constructor(private readonly progress: Progress) {
    document.getElementById('levels-close')?.addEventListener('click', () => this.close());
  }

  get isOpen(): boolean {
    return !this.screen.hidden;
  }

  open(current: number): void {
    const groups = new Map<number, number[]>();
    LEVELS.forEach((l, i) => groups.set(l.island, [...(groups.get(l.island) ?? []), i]));
    const frag = document.createDocumentFragment();
    for (const [island, idxs] of groups) {
      const h = document.createElement('div');
      h.className = 'island-name';
      h.textContent = ISLAND_NAMES[island] ?? `第 ${island} 座島`;
      const grid = document.createElement('div');
      grid.className = 'level-grid';
      for (const i of idxs) {
        const l = LEVELS[i]!;
        const b = document.createElement('button');
        b.type = 'button';
        const open = this.progress.isUnlocked(i);
        b.disabled = !open;
        if (i === current) b.classList.add('current');
        const best = this.progress.best(l.id);
        const num = document.createElement('span');
        num.className = 'num';
        num.textContent = l.id;
        const meta = document.createElement('span');
        meta.className = 'meta';
        meta.textContent = best !== undefined ? `完成 · 最佳 ${best.toFixed(1)} 秒` : open ? '' : '未解鎖';
        b.append(num, document.createTextNode(l.name), meta);
        b.addEventListener('click', () => {
          this.close();
          this.onPick(i);
        });
        grid.append(b);
      }
      frag.append(h, grid);
    }
    this.list.replaceChildren(frag);
    this.screen.hidden = false;
    document.exitPointerLock?.();
  }

  close(): void {
    if (this.screen.hidden) return;
    this.screen.hidden = true;
    this.onClose();
  }
}
