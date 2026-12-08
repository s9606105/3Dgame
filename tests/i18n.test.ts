/**
 * Every Chinese string the player can see must have an English entry: t('…') literals in src,
 * text and labelling attributes in index.html, level names/hints, island names, characters,
 * editor problems and the curated gallery titles. Placeholders must survive translation.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EN, EN_ISLANDS, EN_LEVELS } from '../src/i18n/en';
import { levelName, setLangForTest, t } from '../src/i18n/i18n';
import { ISLAND_NAMES, LEVELS } from '../src/sim/levels';
import { CHARACTERS } from '../src/render/characters';
import gallery from '../src/game/gallery.json';

const CJK = /[　-鿿＀-￯]/;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f: string) => {
    const p = `${dir}/${f}`;
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
  });
}

function sourceKeys(): string[] {
  const out = new Set<string>();
  for (const f of files('src')) {
    if (f.includes('i18n')) continue;
    for (const m of readFileSync(f, 'utf8').matchAll(/\b(?:t|tr|say)\(\s*'((?:[^'\\]|\\.)*)'/g)) out.add(m[1]!.replace(/\\'/g, "'"));
  }
  return [...out].filter((k) => CJK.test(k));
}

function htmlKeys(): string[] {
  const h = readFileSync('index.html', 'utf8');
  const out = new Set<string>();
  for (const m of h.matchAll(/>([^<>]+)</g)) out.add(m[1]!.trim());
  for (const m of h.matchAll(/(?:aria-label|title|placeholder|content)="([^"]+)"/g)) out.add(m[1]!);
  return [...out].filter((k) => CJK.test(k));
}

const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('English translation', () => {
  it('covers every t() literal in the source', () => {
    expect(sourceKeys().filter((k) => !(k in EN))).toEqual([]);
  });
  it('covers every text fragment in index.html', () => {
    expect(htmlKeys().filter((k) => !(k in EN))).toEqual([]);
  });
  it('covers dynamic keys (coach keys, characters, editor problems, colours, gallery)', () => {
    const dynamic = [
      ...['左半邊搖桿', '「錄」', '「刪」', '空白鍵', '「跳」', '「拿」'],
      ...CHARACTERS.flatMap((c) => [c.name, c.blurb]),
      ...['需要剛好一個起點', '需要剛好一個終點', '有物件放在空中，請先鋪地面', '碎石上不能放物件', '星門要成對（同顏色放兩個）'],
      ...['黃', '粉', '紫', '綠'],
      ...(gallery as { title: string }[]).map((g) => g.title),
      '自訂關卡',
      '玩家自製的關卡。按 R 錄製回聲，一起想辦法到終點。',
    ];
    expect(dynamic.filter((k) => !(k in EN))).toEqual([]);
  });
  it('keeps placeholders intact', () => {
    const bad = Object.entries(EN).filter(([zh, en]) => holes(zh).join() !== holes(en).join());
    expect(bad).toEqual([]);
  });
  it('has every level and island', () => {
    expect(LEVELS.filter((l) => !EN_LEVELS[l.id]).map((l) => l.id)).toEqual([]);
    expect(EN_ISLANDS.length).toBe(ISLAND_NAMES.length);
    for (const v of Object.values(EN_LEVELS)) expect(CJK.test(v.join(''))).toBe(false);
  });
  it('translates and falls back', () => {
    setLangForTest('en');
    expect(t('最多 {n} 個回聲', { n: 2 })).toBe('Echoes ≤ 2');
    expect(t('沒有這個鍵')).toBe('沒有這個鍵');
    expect(levelName(LEVELS[0]!)).toBe('Awakening');
    setLangForTest('zh');
    expect(t('最多 {n} 個回聲', { n: 2 })).toBe('最多 2 個回聲');
    expect(levelName(LEVELS[0]!)).toBe(LEVELS[0]!.name);
  });
});
