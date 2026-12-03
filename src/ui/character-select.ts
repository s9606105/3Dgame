/**
 * MODULE: ui/character-select
 * Purpose: The character picker: a bottom sheet so the 3D character stays visible above it.
 * Use case: picker.open(); onPick swaps the model live; onClose returns to where the player was.
 */

import { CHARACTERS, character } from '../render/characters';
import { t } from '../i18n/i18n';

export class CharacterSelect {
  private readonly screen = document.getElementById('character-screen') as HTMLElement;
  private readonly list = document.getElementById('character-list') as HTMLElement;
  onPick: (id: string) => void = () => undefined;
  onClose: () => void = () => undefined;

  constructor() {
    document.getElementById('character-close')?.addEventListener('click', () => this.close());
  }

  get isOpen(): boolean {
    return !this.screen.hidden;
  }

  open(): void {
    this.render();
    this.screen.hidden = false;
    document.exitPointerLock?.();
  }

  close(): void {
    if (this.screen.hidden) return;
    this.screen.hidden = true;
    this.onClose();
  }

  private render(): void {
    const cur = character().id;
    const frag = document.createDocumentFragment();
    for (const c of CHARACTERS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'char-card';
      b.setAttribute('aria-pressed', String(c.id === cur));
      const dot = document.createElement('span');
      dot.className = 'char-dot';
      dot.style.background = c.swatch;
      const name = document.createElement('span');
      name.className = 'char-name';
      name.textContent = t(c.name);
      const blurb = document.createElement('span');
      blurb.className = 'char-blurb';
      blurb.textContent = t(c.blurb);
      b.append(dot, name, blurb);
      b.addEventListener('click', () => {
        this.onPick(c.id);
        this.render();
      });
      frag.append(b);
    }
    this.list.replaceChildren(frag);
  }
}
