import { beforeEach, describe, expect, it } from 'vitest';
import { loadGallery, parseIssues, submitUrl } from '../src/game/gallery';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  };
});

const CODE = 'q1YqU7IyNNBRykvMTVWyUsrMy8nMS1XSUSpLLCrJzM9TslIqzi8tSk4tKs7PS1WyUkrOzysuSc0rSY0vSc1L0VEqTi0uycxLV7IyNAAA';
const issue = (over: Record<string, unknown> = {}) => ({
  title: '[關卡] 我的第一關',
  body: `我想投稿\n\nhttps://s9606105.github.io/3Dgame/#L=${CODE}\n`,
  html_url: 'https://github.com/s9606105/3Dgame/issues/7',
  user: { login: 'someone' },
  ...over,
});

describe('community gallery', () => {
  it('reads level links out of labelled issues', () => {
    expect(parseIssues([issue()])).toEqual([{ title: '我的第一關', author: 'someone', code: CODE, url: 'https://github.com/s9606105/3Dgame/issues/7' }]);
  });

  it('skips pull requests, issues without a level link, and junk', () => {
    expect(parseIssues([issue({ pull_request: {} }), issue({ body: 'no link here' }), null, 5, issue({ body: 7 })])).toEqual([]);
    expect(parseIssues({ message: 'API rate limit exceeded' })).toEqual([]);
  });

  it('never links off-site and clips long titles', () => {
    const [e] = parseIssues([issue({ html_url: 'https://evil.example/x', title: 'x'.repeat(500) })]);
    expect(e!.url).toBeUndefined();
    expect(e!.title.length).toBe(40);
  });

  it('falls back to the bundled list when GitHub says no, and caches success', async () => {
    const limited = (async () => new Response('{}', { status: 403 })) as unknown as typeof fetch;
    const a = await loadGallery(limited);
    expect(a.live).toEqual([]);
    expect(a.curated.length).toBeGreaterThan(0);
    expect(a.error).toMatch(/頻繁/);

    let calls = 0;
    const ok = (async () => {
      calls++;
      return new Response(JSON.stringify([issue()]), { status: 200 });
    }) as unknown as typeof fetch;
    expect((await loadGallery(ok)).live).toHaveLength(1);
    expect((await loadGallery(ok)).live).toHaveLength(1);
    expect(calls).toBe(1);
  });

  it('network failure is not an error screen', async () => {
    const down = (async () => {
      throw new TypeError('offline');
    }) as unknown as typeof fetch;
    const g = await loadGallery(down);
    expect(g.error).toMatch(/連不上/);
    expect(g.curated.length).toBeGreaterThan(0);
  });

  it('submit link is a prefilled issue on this repo', () => {
    const u = new URL(submitUrl('我的關卡', CODE));
    expect(u.origin + u.pathname).toBe('https://github.com/s9606105/3Dgame/issues/new');
    expect(u.searchParams.get('title')).toBe('[關卡] 我的關卡');
    expect(u.searchParams.get('body')).toContain(`#L=${CODE}`);
  });
});
