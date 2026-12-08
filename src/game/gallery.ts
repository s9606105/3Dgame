/**
 * MODULE: game/gallery
 * Purpose: The community level gallery: player levels submitted as GitHub issues, plus a curated
 *          list bundled with the game as the offline / rate-limited fallback.
 * Use case: await loadGallery() → entries to list; submitUrl(level, code) → a prefilled issue.
 *
 * Trust model: an issue body is untrusted text. Only issues carrying the `level` label are listed,
 * and on GitHub only collaborators can apply labels (no issue template applies it), so the label
 * is the owner's approval. Level codes still go through decodeLevel's strict validation before
 * they reach the sim, and titles/authors are only ever rendered as text.
 *
 * Rate limit: unauthenticated GitHub API calls are limited to 60 per hour per IP, so results are
 * cached in localStorage for 10 minutes and any failure falls back to the bundled list.
 */

import bundled from './gallery.json';
import { t } from '../i18n/i18n';

export const REPO = 's9606105/3Dgame';
const LABEL = 'level';
const CACHE_KEY = 'echo-isles:gallery:v1';
const CACHE_MS = 10 * 60_000;
const TITLE_MAX = 40;
const CODE_RE = /#L=([A-Za-z0-9_-]{16,8000})/;

export interface GalleryEntry {
  title: string;
  author: string;
  code: string;
  /** Issue page, for live entries. */
  url?: string;
  /** Issue number and creation time (ms), for live entries: the daily picks by these. */
  number?: number;
  created?: number;
}

export interface Gallery {
  live: GalleryEntry[];
  curated: GalleryEntry[];
  /** Why the live list is missing, if it is. */
  error: string | null;
}

interface Issue {
  title?: unknown;
  body?: unknown;
  html_url?: unknown;
  number?: unknown;
  created_at?: unknown;
  user?: { login?: unknown } | null;
  pull_request?: unknown;
}

const clip = (s: string, n: number) => [...s.replace(/[\u0000-\u001f]/g, '').trim()].slice(0, n).join('');

/**
 * Pulls level entries out of the GitHub issues API response. Exported for tests.
 * @param {unknown} data Untrusted JSON.
 * @return {GalleryEntry[]}
 * Time: O(issues)
 */
export function parseIssues(data: unknown): GalleryEntry[] {
  if (!Array.isArray(data)) return [];
  const out: GalleryEntry[] = [];
  for (const raw of data as Issue[]) {
    if (!raw || typeof raw !== 'object' || raw.pull_request) continue;
    const body = typeof raw.body === 'string' ? raw.body : '';
    const m = CODE_RE.exec(body);
    if (!m) continue;
    const title = clip(typeof raw.title === 'string' ? raw.title.replace(/^\s*\[關卡\]\s*/, '') : '', TITLE_MAX) || '無題關卡';
    const author = clip(typeof raw.user?.login === 'string' ? raw.user.login : '', 40) || '匿名';
    const url = typeof raw.html_url === 'string' && raw.html_url.startsWith(`https://github.com/${REPO}/`) ? raw.html_url : undefined;
    const number = Number.isInteger(raw.number) ? (raw.number as number) : undefined;
    const created = typeof raw.created_at === 'string' ? Date.parse(raw.created_at) : NaN;
    out.push({ title, author, code: m[1]!, ...(url ? { url } : {}), ...(number ? { number } : {}), ...(Number.isFinite(created) ? { created } : {}) });
  }
  return out;
}

function readCache(now: number): GalleryEntry[] | null {
  try {
    const c = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null') as { at: number; entries: unknown } | null;
    if (c && typeof c.at === 'number' && now - c.at < CACHE_MS) return parseCached(c.entries);
  } catch {
    // No usable cache.
  }
  return null;
}

/** Cached entries are re-validated: localStorage is writable by anything on this origin. */
function parseCached(e: unknown): GalleryEntry[] | null {
  if (!Array.isArray(e)) return null;
  return e.filter(
    (x): x is GalleryEntry =>
      typeof x === 'object' && x !== null && typeof x.title === 'string' && typeof x.author === 'string' && typeof x.code === 'string' && CODE_RE.test(`#L=${x.code}`) &&
      (x.number === undefined || Number.isInteger(x.number)) && (x.created === undefined || Number.isFinite(x.created)),
  );
}

/**
 * The gallery: live submissions (cached 10 min) and the bundled curated levels.
 * @param {typeof fetch} [fetcher] Injectable for tests.
 * @return {Promise<Gallery>}
 */
export async function loadGallery(fetcher: typeof fetch = fetch.bind(globalThis)): Promise<Gallery> {
  const curated = bundled as GalleryEntry[];
  const now = Date.now();
  const cached = readCache(now);
  if (cached) return { live: cached, curated, error: null };
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 8000);
    const res = await fetcher(`https://api.github.com/repos/${REPO}/issues?labels=${LABEL}&state=open&per_page=50&sort=created&direction=desc`, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: ctl.signal,
    }).finally(() => clearTimeout(timer));
    if (res.status === 403 || res.status === 429) return { live: [], curated, error: t('投稿區暫時讀取太頻繁，先玩精選關卡吧（大約一小時後恢復）') };
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const live = parseIssues(await res.json());
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({ at: now, entries: live }));
    } catch {
      // Uncached: the next open fetches again.
    }
    return { live, curated, error: null };
  } catch {
    return { live: [], curated, error: t('連不上投稿區，先玩精選關卡吧') };
  }
}

/**
 * A prefilled "new issue" page. The `submission` label is only a suggestion (GitHub ignores
 * labels in the URL for people without triage rights); the owner adds `level` to publish it.
 * @param {string} name Level name.
 * @param {string} code Level link code.
 * @return {string}
 */
export function submitUrl(name: string, code: string): string {
  const play = `https://s9606105.github.io/3Dgame/#L=${code}`;
  const body = [
    t('我想投稿這一關到回聲島關卡庫：'),
    '',
    play,
    '',
    t('（請不要改上面的連結。版主試玩後會加上 level 標籤，關卡就會出現在遊戲的關卡庫裡。）'),
  ].join('\n');
  const q = new URLSearchParams({ title: `[關卡] ${clip(name, TITLE_MAX)}`, body, labels: 'submission' });
  return `https://github.com/${REPO}/issues/new?${q.toString()}`;
}
