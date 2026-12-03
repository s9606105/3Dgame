/**
 * MODULE: ui/result-card
 * Purpose: The card shown after a clear or a replay: title, stars, goals, stats, and two actions.
 * Use case: card.show({...}); the Game decides what "next" and "share" do for each kind of clear.
 */

export interface ResultOpts {
  kicker: string;
  title: string;
  stats: string;
  nextLabel: string;
  next: () => void;
  /** Omitted = no share button. */
  share?: { label: string; action: () => void };
  /** Stars earned by this run (1–3), or omitted. */
  stars?: number;
  goals?: string;
  /** Omitted = no 上榜 button. */
  submit?: () => void;
}

const $ = (id: string) => document.getElementById(id) as HTMLElement;

export class ResultCard {
  private nextAction: () => void = () => undefined;
  private shareAction: () => void = () => undefined;
  private submitAction: () => void = () => undefined;

  /** Replaces the whole card; nothing from a previous clear can leak into it. */
  show(o: ResultOpts): void {
    $('complete-kicker').textContent = o.kicker;
    $('complete-title').textContent = o.title;
    $('complete-stats').textContent = o.stats;
    $('next-btn').textContent = o.nextLabel;
    $('share-btn').hidden = !o.share;
    $('share-btn').textContent = o.share?.label ?? '';
    $('share-url').hidden = true;
    $('submit-btn').hidden = !o.submit;
    this.submitAction = o.submit ?? (() => undefined);
    const stars = $('complete-stars');
    if (o.stars) {
      const miss = document.createElement('span');
      miss.className = 'miss';
      miss.textContent = '★'.repeat(3 - o.stars);
      stars.replaceChildren(document.createTextNode('★'.repeat(o.stars)), miss);
    }
    stars.hidden = !o.stars;
    $('complete-goals').textContent = o.goals ?? '';
    $('complete-goals').hidden = !o.goals;
    this.nextAction = o.next;
    this.shareAction = o.share?.action ?? (() => undefined);
    $('complete-screen').hidden = false;
    document.exitPointerLock?.();
  }

  hide(): void {
    $('complete-screen').hidden = true;
  }

  next(): void {
    this.nextAction();
  }

  submit(): void {
    this.submitAction();
  }

  share(): void {
    this.shareAction();
  }
}
