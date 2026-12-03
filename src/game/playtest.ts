/**
 * MODULE: game/playtest
 * Purpose: A play-test diary kept in this browser only: per built-in level, how often it was
 *          started, restarted, rewound, fallen from, how many echoes were recorded or deleted,
 *          whether the solution was opened, how long was spent, and whether it was cleared or
 *          left unfinished. Nothing is ever sent anywhere; the player can copy it or open a
 *          prefilled GitHub issue themselves.
 * Use case: Game calls begin(id) on level load, count(id, field) on actions/events,
 *           clear(id) on a clear, end() when leaving; the 試玩紀錄 sheet calls report().
 *
 * Why local-only: the project rule is no database and no analytics. This gives the designer
 * the same signal (where people get stuck) from testers who choose to share it.
 */

const KEY = 'echo-isles:playtest:v1';

export interface LevelStats {
  starts: number;
  restarts: number;
  rewinds: number;
  falls: number;
  records: number;
  deletes: number;
  solutions: number;
  clears: number;
  /** Left the level (another level, menu, closed tab) without clearing it this visit. */
  abandons: number;
  /** Total milliseconds spent on the level. */
  ms: number;
}

export type Counter = Exclude<keyof LevelStats, 'ms' | 'starts' | 'clears' | 'abandons'>;

const blank = (): LevelStats => ({ starts: 0, restarts: 0, rewinds: 0, falls: 0, records: 0, deletes: 0, solutions: 0, clears: 0, abandons: 0, ms: 0 });
const FIELDS = Object.keys(blank()) as (keyof LevelStats)[];

export class PlaytestLog {
  private data: Record<string, LevelStats> = {};
  private cur: { id: string; since: number; cleared: boolean } | null = null;

  constructor(private readonly now: () => number = () => performance.now()) {}

  static load(now?: () => number): PlaytestLog {
    const log = new PlaytestLog(now);
    try {
      const d = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
      // Re-validate: storage is writable by anything on this origin.
      for (const [id, v] of Object.entries(d)) {
        if (!/^\d{1,2}-\d$/.test(id) || typeof v !== 'object' || v === null) continue;
        const s = blank();
        for (const f of FIELDS) {
          const n = (v as Record<string, unknown>)[f];
          if (typeof n === 'number' && Number.isFinite(n) && n >= 0) s[f] = n;
        }
        log.data[id] = s;
      }
    } catch {
      // Fresh diary.
    }
    return log;
  }

  /** Starts a visit to a built-in level (ends the previous one). */
  begin(id: string): void {
    if (this.cur?.id === id && !this.cur.cleared) {
      this.count(id, 'restarts');
      return;
    }
    this.end();
    this.cur = { id, since: this.now(), cleared: false };
    this.stats(id).starts++;
    this.save();
  }

  count(id: string, f: Counter): void {
    this.stats(id)[f]++;
    this.save();
  }

  clear(id: string): void {
    if (this.cur?.id === id) this.cur.cleared = true;
    this.stats(id).clears++;
    this.flushTime();
    this.save();
  }

  /** Ends the current visit: time is added, and an unfinished visit counts as abandoned. */
  end(): void {
    const c = this.cur;
    if (!c) return;
    this.flushTime();
    if (!c.cleared) this.stats(c.id).abandons++;
    this.cur = null;
    this.save();
  }

  /** Banks the time of the current visit so far (also called when the tab is hidden). */
  flushTime(): void {
    const c = this.cur;
    if (!c) return;
    const t = this.now();
    this.stats(c.id).ms += Math.max(0, Math.min(t - c.since, 3_600_000));
    c.since = t;
    this.save();
  }

  get levels(): Record<string, Readonly<LevelStats>> {
    return this.data;
  }

  get empty(): boolean {
    return Object.keys(this.data).length === 0;
  }

  reset(): void {
    this.data = {};
    this.cur = null;
    try {
      localStorage.removeItem(KEY);
    } catch {
      // Nothing stored.
    }
  }

  /**
   * Levels ordered by how stuck the player seemed: unfinished first, then by restarts + rewinds
   * per clear and time spent.
   * @return {[string, LevelStats][]}
   * Time: O(n log n)
   */
  stuckest(): [string, LevelStats][] {
    const score = (s: LevelStats) => (s.clears ? 0 : 1000) + (s.restarts + s.rewinds + s.falls + s.deletes) / Math.max(1, s.clears) + s.ms / 60_000;
    return Object.entries(this.data).sort((a, b) => score(b[1]) - score(a[1]));
  }

  /** Plain-text report: a readable table plus the raw JSON. */
  report(version: string): string {
    const rows = this.stuckest().map(
      ([id, s]) =>
        `| ${id} | ${s.clears ? '✓' : '✗'} | ${Math.round(s.ms / 1000)} | ${s.starts} | ${s.restarts} | ${s.rewinds} | ${s.falls} | ${s.records} | ${s.deletes} | ${s.solutions} | ${s.abandons} |`,
    );
    return [
      `回聲島試玩紀錄（${version}）`,
      '',
      '| 關卡 | 通關 | 秒數 | 進入 | 重來 | 回溯 | 掉落 | 錄製 | 刪回聲 | 看解法 | 未完成離開 |',
      '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
      ...rows,
      '',
      '```json',
      JSON.stringify(this.data),
      '```',
    ].join('\n');
  }

  private stats(id: string): LevelStats {
    return (this.data[id] ??= blank());
  }

  private save(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch {
      // Session only.
    }
  }
}
