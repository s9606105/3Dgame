/**
 * MODULE: i18n/i18n
 * Purpose: Chinese / English. The Chinese text is the key: t('按 R 錄製回聲') returns it as-is
 *          in Chinese and looks up EN in English, so the source still reads naturally and a
 *          missing translation falls back to Chinese instead of breaking. {name} placeholders are
 *          filled from the params object.
 * Use case: t(zh, params) for strings built in code; translateDom(document.body) once at boot for
 *           the static HTML; levelName/levelHint/islandName for level data.
 *
 * Language: ?lang=en|zh, else the saved choice, else the browser language (zh* → Chinese, else
 * English). Switching saves the choice and reloads, so nothing half-translated stays on screen.
 * tests/i18n.test.ts checks that every t() literal, HTML fragment and level has an English entry.
 */

import type { LevelDef } from '../sim/level-types';
import { ISLAND_NAMES } from '../sim/levels';
import { EN, EN_ISLANDS, EN_LEVELS } from './en';

export type Lang = 'zh' | 'en';
const KEY = 'echo-isles:lang';

function detect(): Lang {
  try {
    const q = new URLSearchParams(location.search).get('lang');
    if (q === 'en' || q === 'zh') return q;
    const saved = localStorage.getItem(KEY);
    if (saved === 'en' || saved === 'zh') return saved;
    return (navigator.language || 'zh').toLowerCase().startsWith('zh') ? 'zh' : 'en';
  } catch {
    return 'zh'; // Node (tests) or blocked storage
  }
}

let current: Lang = detect();

export const lang = (): Lang => current;

/** For tests. */
export function setLangForTest(l: Lang): void {
  current = l;
}

/** Saves the choice and reloads the page in that language. */
export function switchLang(l: Lang): void {
  try {
    localStorage.setItem(KEY, l);
  } catch {
    // Not saved: the URL parameter below still applies to this load.
  }
  const url = new URL(location.href);
  url.searchParams.set('lang', l);
  location.replace(url.toString());
}

/**
 * @param {string} zh Chinese text, which is also the dictionary key.
 * @param {Record<string, string | number>} [p] Values for {name} placeholders.
 * @return {string}
 * Time: O(len)
 */
export function t(zh: string, p?: Record<string, string | number>): string {
  const s = current === 'en' ? (EN[zh] ?? zh) : zh;
  return p ? s.replace(/\{(\w+)\}/g, (m: string, k: string) => (k in p ? String(p[k]) : m)) : s;
}

export function levelName(def: LevelDef): string {
  if (current === 'zh') return def.name;
  return EN_LEVELS[def.id]?.[0] ?? t(def.name);
}

export function levelHint(def: LevelDef): string {
  if (current === 'zh') return def.hint;
  return EN_LEVELS[def.id]?.[1] ?? t(def.hint);
}

export function islandName(n: number): string {
  return current === 'en' ? (EN_ISLANDS[n] ?? `Island ${n}`) : (ISLAND_NAMES[n] ?? `第 ${n} 座島`);
}

const ATTRS = ['aria-label', 'title', 'placeholder'] as const;

/**
 * Translates the static HTML in place: text nodes and labelling attributes whose trimmed text is
 * a dictionary key. Surrounding whitespace is kept, so inline markup (<b>R</b> 開始錄製…) works.
 * @param {ParentNode} root
 */
export function translateDom(root: HTMLElement): void {
  if (current === 'zh') return;
  document.documentElement.lang = 'en';
  const meta = document.querySelector('meta[name="description"]');
  if (meta) meta.setAttribute('content', t(meta.getAttribute('content') ?? ''));
  document.title = t(document.title);
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const raw = n.nodeValue ?? '';
    const key = raw.trim();
    if (key && EN[key]) n.nodeValue = raw.replace(key, EN[key]!);
  }
  for (const el of root.querySelectorAll<HTMLElement>('[aria-label],[title],[placeholder]')) {
    for (const a of ATTRS) {
      const v = el.getAttribute(a);
      if (v && EN[v]) el.setAttribute(a, EN[v]!);
    }
  }
}
