/**
 * MODULE: game/leaderboard
 * Purpose: Per-level leaderboards with no database: players submit a replay link as a GitHub
 *          issue, a workflow re-simulates it (the sim is deterministic, so the time cannot be
 *          faked) and writes the board to the `leaderboard-data` branch; the game reads it from
 *          raw.githubusercontent.com.
 * Use case: fetchBoard() for the 排行榜 screen; scoreSubmitUrl() from the clear card;
 *           mergeScore() in scripts/leaderboard.mjs.
 *
 * Why a separate branch: commits made by the workflow token do not trigger the Pages deploy,
 * and score churn should not clutter main's history.
 */

import { REPO } from './gallery';
import { t } from '../i18n/i18n';
import par from '../sim/par.json';

export interface ScoreEntry {
  /** GitHub login of the submitter. */
  name: string;
  /** Final-loop ticks at 60 Hz, as re-simulated by the workflow. */
  ticks: number;
  echoes: number;
  /** Issue number holding the replay link (proof). */
  issue: number;
  /** ISO date of acceptance. */
  at: string;
  /** PHYSICS_VERSION the run was verified under (absent on entries from before it existed = 1). */
  pv?: number;
}

export interface Board {
  v: 1;
  levels: Record<string, ScoreEntry[]>;
}

export const BOARD_SIZE = 10;
const BOARD_URL = `https://raw.githubusercontent.com/${REPO}/leaderboard-data/leaderboard.json`;
const CACHE_KEY = 'echo-isles:board:v1';
const CACHE_MS = 5 * 60_000;

export const emptyBoard = (): Board => ({ v: 1, levels: {} });

/** Faster wins; fewer echoes breaks ties; earlier submission breaks the rest. */
const better = (a: ScoreEntry, b: ScoreEntry) => a.ticks - b.ticks || a.echoes - b.echoes || a.issue - b.issue;

/**
 * Adds a verified score. One entry per player per level (their best), top BOARD_SIZE kept.
 * @param {Board} board Mutated and returned.
 * @param {string} levelId
 * @param {ScoreEntry} e
 * @return {{ board: Board, rank: number | null, improved: boolean }} rank is 1-based, null if not on the board.
 * Time: O(n log n), n ≤ BOARD_SIZE + 1
 */
export function mergeScore(board: Board, levelId: string, e: ScoreEntry): { board: Board; rank: number | null; improved: boolean } {
  const list = board.levels[levelId] ?? [];
  const mine = list.find((x) => x.name === e.name);
  const improved = !mine || better(e, mine) < 0;
  const next = improved ? [...list.filter((x) => x.name !== e.name), e] : list;
  next.sort(better);
  board.levels[levelId] = next.slice(0, BOARD_SIZE);
  const i = board.levels[levelId]!.findIndex((x) => x.name === e.name);
  return { board, rank: i < 0 ? null : i + 1, improved };
}

/** Untrusted JSON (a branch anyone with write access could edit) → a clean Board. */
export function parseBoard(d: unknown): Board {
  const out = emptyBoard();
  const levels = (d as { levels?: unknown } | null)?.levels;
  if (!levels || typeof levels !== 'object') return out;
  for (const [id, list] of Object.entries(levels as Record<string, unknown>)) {
    if (!/^\d{1,2}-\d$/.test(id) || !Array.isArray(list)) continue;
    out.levels[id] = list
      .filter(
        (x): x is ScoreEntry =>
          typeof x === 'object' && x !== null &&
          typeof x.name === 'string' && Number.isInteger(x.ticks) && Number.isInteger(x.echoes) && Number.isInteger(x.issue) && typeof x.at === 'string',
      )
      .slice(0, BOARD_SIZE)
      .map((x) => ({
        name: x.name.slice(0, 40),
        ticks: x.ticks,
        echoes: x.echoes,
        issue: x.issue,
        at: x.at.slice(0, 10),
        ...(Number.isInteger(x.pv) ? { pv: x.pv } : {}),
      }));
  }
  return out;
}

/**
 * The current boards, cached 5 minutes. Never throws: offline means "no scores yet".
 * @param {typeof fetch} [fetcher]
 * @return {Promise<{ board: Board, error: string | null }>}
 */
export async function fetchBoard(fetcher: typeof fetch = fetch.bind(globalThis)): Promise<{ board: Board; error: string | null }> {
  const now = Date.now();
  try {
    const c = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null') as { at: number; board: unknown } | null;
    if (c && now - c.at < CACHE_MS) return { board: parseBoard(c.board), error: null };
  } catch {
    // No cache.
  }
  try {
    const res = await fetcher(BOARD_URL, { cache: 'no-cache' });
    if (res.status === 404) return { board: emptyBoard(), error: null }; // nobody has submitted yet
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const board = parseBoard(await res.json());
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({ at: now, board }));
    } catch {
      // Uncached.
    }
    return { board, error: null };
  } catch {
    return { board: emptyBoard(), error: t('連不上排行榜，等一下再看') };
  }
}

/**
 * A prefilled issue that submits a run. The workflow takes the level and time from the replay
 * itself, never from the title or the text, so editing them changes nothing.
 * @return {string}
 */
export function scoreSubmitUrl(levelId: string, levelName: string, replayUrl: string, secs: number, ref: string): string {
  const body = [
    t('我想上傳第 {id} 關「{name}」的成績（約 {s} 秒）。', { id: levelId, name: levelName, s: secs.toFixed(1) }),
    '',
    replayUrl,
    '',
    t('（請不要改上面的連結。機器人會重跑這段重播來驗證成績，幾分鐘內會回覆名次。）'),
    '',
    `<sub>${ref}</sub>`,
  ].join('\n');
  // The "[成績]" prefix is what the workflow matches: never translated.
  const q = new URLSearchParams({ title: `[成績] ${levelId} ${t('{s} 秒', { s: secs.toFixed(1) })}`, body });
  return `https://github.com/${REPO}/issues/new?${q.toString()}`;
}

/** Per-account and whole-repo submission caps per hour, enforced by the workflow before it runs anything. */
export const RATE_PER_USER = 5;
export const RATE_TOTAL = 60;

export const formatTicks = (t: number): string => (t / 60).toFixed(2);

/**
 * A short, searchable tag for one submission, so the game can find its issue later without
 * knowing the player's GitHub login. FNV-1a over the replay code.
 * @param {string} code The #r= replay code.
 * @return {string} e.g. "EIk3x9q2a"
 * Time: O(len)
 */
export function submissionRef(code: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < code.length; i++) h = Math.imul(h ^ code.charCodeAt(i), 0x01000193) >>> 0;
  return `EI${h.toString(36).padStart(7, '0')}`;
}

/** A submission the player opened on GitHub; kept for a day so the board can show its status. */
export interface PendingScore {
  ref: string;
  levelId: string;
  secs: number;
  /** Epoch ms when the GitHub page was opened. */
  at: number;
  /** The prefilled issue URL, to reopen it if it was never sent. */
  url: string;
}

const PENDING_KEY = 'echo-isles:submissions:v1';
const PENDING_MS = 24 * 3600_000;

export function loadPending(now = Date.now()): PendingScore[] {
  try {
    const raw = JSON.parse(localStorage.getItem(PENDING_KEY) ?? '[]') as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (p): p is PendingScore =>
        typeof p === 'object' && p !== null && typeof p.ref === 'string' && typeof p.levelId === 'string' &&
        typeof p.secs === 'number' && typeof p.at === 'number' && typeof p.url === 'string' && now - p.at < PENDING_MS,
    );
  } catch {
    return [];
  }
}

export function addPending(p: PendingScore): void {
  const list = [p, ...loadPending().filter((x) => x.ref !== p.ref)].slice(0, 5);
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify(list));
  } catch {
    // Not remembered: the submission itself still works.
  }
}

export type PendingStatus =
  | { kind: 'waiting' } // not on GitHub yet, but only just opened
  | { kind: 'missing' } // still not on GitHub: probably never pressed Create
  | { kind: 'verifying'; issue: string }
  | { kind: 'ok'; issue: string }
  | { kind: 'rejected'; issue: string }
  | { kind: 'unknown' }; // GitHub unreachable or rate-limited

/**
 * Looks the submission up by its ref (unauthenticated search API: 10 requests a minute, plenty
 * for at most 5 pending entries). Labels are set by .github/workflows/leaderboard.yml.
 * @return {Promise<PendingStatus>}
 */
export async function checkPending(p: PendingScore, fetcher: typeof fetch = fetch.bind(globalThis), now = Date.now()): Promise<PendingStatus> {
  try {
    const q = encodeURIComponent(`repo:${REPO} is:issue ${p.ref}`);
    const res = await fetcher(`https://api.github.com/search/issues?q=${q}`, { headers: { Accept: 'application/vnd.github+json' } });
    if (!res.ok) return { kind: 'unknown' };
    const data = (await res.json()) as { items?: { html_url?: unknown; labels?: { name?: unknown }[] }[] };
    const item = data.items?.[0];
    // Search indexing lags a minute or two behind a new issue.
    if (!item || typeof item.html_url !== 'string') return { kind: now - p.at < 10 * 60_000 ? 'waiting' : 'missing' };
    const labels = (item.labels ?? []).map((l) => l.name);
    if (labels.includes('score')) return { kind: 'ok', issue: item.html_url };
    if (labels.includes('score-rejected')) return { kind: 'rejected', issue: item.html_url };
    return { kind: 'verifying', issue: item.html_url };
  } catch {
    return { kind: 'unknown' };
  }
}

/** Drops the cached board so a newly verified score shows up at once. */
export function invalidateBoardCache(): void {
  try {
    localStorage.removeItem(CACHE_KEY);
  } catch {
    // Nothing cached.
  }
}

/**
 * The built-in solution's final-run time for a level, the account-free target every player
 * can race. Undefined for levels without one.
 * @param {string} levelId
 * @return {number | undefined} Seconds.
 */
export function solutionSecs(levelId: string): number | undefined {
  const p = (par as Record<string, { ticks: number }>)[levelId];
  return p ? p.ticks / 60 : undefined;
}

/**
 * "Built-in solution 3.9 s: you were 0.4 s faster!" Rounded to the tenths shown, so a tie on
 * screen reads as a tie.
 * @return {string}
 */
export function vsSolutionText(secs: number, sol: number): string {
  const d = Math.round((secs - sol) * 10) / 10;
  const base = t('內建解法 {s} 秒', { s: sol.toFixed(1) });
  if (d < 0) return base + t('：你快了 {d} 秒！', { d: (-d).toFixed(1) });
  if (d === 0) return base + t('：一樣快！');
  return base + t('：還差 {d} 秒。', { d: d.toFixed(1) });
}
