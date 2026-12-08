import { beforeAll, describe, expect, it } from 'vitest';
import { BOARD_SIZE, emptyBoard, mergeScore, parseBoard, scoreSubmitUrl, submissionRef, checkPending } from '../src/game/leaderboard';
import { verifyScore } from '../src/game/verify-score';
import { initPhysics } from '../src/sim/sim';
import solutions from '../src/sim/solutions.json';
import par from '../src/sim/par.json';
import { PHYSICS_VERSION } from '../src/sim/physics-version';

const e = (name: string, ticks: number, echoes = 1, issue = 1) => ({ name, ticks, echoes, issue, at: '2026-12-03' });

describe('mergeScore', () => {
  it('ranks by time, then echoes, then who came first', () => {
    const b = emptyBoard();
    mergeScore(b, '1-1', e('a', 300, 2, 1));
    mergeScore(b, '1-1', e('b', 300, 1, 2));
    const r = mergeScore(b, '1-1', e('c', 200, 3, 3));
    expect(r.rank).toBe(1);
    expect(b.levels['1-1']!.map((x) => x.name)).toEqual(['c', 'b', 'a']);
  });

  it('keeps one entry per player: only an improvement replaces it', () => {
    const b = emptyBoard();
    mergeScore(b, '1-1', e('a', 300));
    expect(mergeScore(b, '1-1', e('a', 400)).improved).toBe(false);
    expect(b.levels['1-1']).toHaveLength(1);
    expect(b.levels['1-1']![0]!.ticks).toBe(300);
    expect(mergeScore(b, '1-1', e('a', 250)).improved).toBe(true);
    expect(b.levels['1-1']).toHaveLength(1);
    expect(b.levels['1-1']![0]!.ticks).toBe(250);
  });

  it('keeps only the top ten', () => {
    const b = emptyBoard();
    for (let i = 0; i < BOARD_SIZE; i++) mergeScore(b, '2-1', e(`p${i}`, 100 + i));
    const slow = mergeScore(b, '2-1', e('slow', 999));
    expect(slow.rank).toBeNull();
    expect(b.levels['2-1']).toHaveLength(BOARD_SIZE);
  });
});

describe('parseBoard', () => {
  it('drops malformed rows and bad level ids', () => {
    const b = parseBoard({ levels: { '1-1': [e('a', 1), { name: 5 }, null], '<img>': [e('x', 1)], '3-2': 'nope' } });
    expect(Object.keys(b.levels)).toEqual(['1-1']);
    expect(b.levels['1-1']).toHaveLength(1);
    expect(parseBoard(null).levels).toEqual({});
    expect(parseBoard({ levels: { '1-1': [{ ...e('a', 1), pv: 2 }] } }).levels['1-1']![0]!.pv).toBe(2);
  });
});

describe('scoreSubmitUrl', () => {
  it('opens a prefilled [成績] issue that carries the replay link', () => {
    const ref = submissionRef('abcDEF_-');
    const u = new URL(scoreSubmitUrl('3-2', '測試', 'https://x/?level=12#r=abcDEF_-', 12.34, ref));
    expect(u.pathname).toMatch(/\/issues\/new$/);
    expect(u.searchParams.get('title')).toMatch(/^\[成績\] 3-2/);
    expect(u.searchParams.get('body')).toContain('#r=abcDEF_-');
    expect(u.searchParams.get('body')).toContain(ref);
  });
  it('gives each replay a stable, searchable ref', () => {
    expect(submissionRef('abc')).toBe(submissionRef('abc'));
    expect(submissionRef('abc')).not.toBe(submissionRef('abd'));
    expect(submissionRef('abc')).toMatch(/^EI[0-9a-z]{7}$/);
  });
});

describe('checkPending (status shown on the board)', () => {
  const p = { ref: 'EI0000abc', levelId: '1-1', secs: 9, at: 1_000_000, url: 'u' };
  const reply = (body: unknown, ok = true) => (async () => ({ ok, json: async () => body })) as unknown as typeof fetch;
  it('maps search results and labels to a status', async () => {
    expect((await checkPending(p, reply({ items: [] }), p.at + 60_000)).kind).toBe('waiting');
    expect((await checkPending(p, reply({ items: [] }), p.at + 20 * 60_000)).kind).toBe('missing');
    expect((await checkPending(p, reply({ items: [{ html_url: 'h', labels: [] }] }))).kind).toBe('verifying');
    expect(await checkPending(p, reply({ items: [{ html_url: 'h', labels: [{ name: 'score' }] }] }))).toEqual({ kind: 'ok', issue: 'h' });
    expect((await checkPending(p, reply({ items: [{ html_url: 'h', labels: [{ name: 'score-rejected' }] }] }))).kind).toBe('rejected');
    expect((await checkPending(p, reply({}, false))).kind).toBe('unknown');
  });
});

describe('verifyScore (what the workflow runs)', () => {
  beforeAll(async () => {
    await initPhysics();
  });

  it('re-simulates a real run and reports its true time', async () => {
    const code = (solutions as Record<string, string>)['3-2']!;
    const v = await verifyScore(`我跑了 0.1 秒！\n\nhttps://x/?level=1#r=${code}\n`);
    expect(v).toMatchObject({ ok: true, pv: PHYSICS_VERSION, levelId: '3-2', ticks: (par as Record<string, { ticks: number }>)['3-2']!.ticks });
  });

  it('rejects a missing or tampered link', async () => {
    expect((await verifyScore('no link')).ok).toBe(false);
    const code = (solutions as Record<string, string>)['3-2']!;
    const bad = code.slice(0, 10) + (code[10] === 'A' ? 'B' : 'A') + code.slice(11);
    expect((await verifyScore(`#r=${bad}`)).ok).toBe(false);
    expect((await verifyScore(`#r=${code.slice(0, code.length >> 1)}`)).ok).toBe(false);
  });
});

describe('vs built-in solution', () => {
  it('compares to tenths', async () => {
    const { solutionSecs, vsSolutionText } = await import('../src/game/leaderboard');
    expect(solutionSecs('1-1')).toBeGreaterThan(0);
    expect(solutionSecs('nope')).toBeUndefined();
    expect(vsSolutionText(3.5, 3.9)).toContain('快了 0.4 秒');
    expect(vsSolutionText(3.92, 3.9)).toContain('一樣快');
    expect(vsSolutionText(5, 3.9)).toContain('還差 1.1 秒');
  });
});
