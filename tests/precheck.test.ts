import { describe, expect, it } from 'vitest';
import { emptyLevel, encodeLevel } from '../src/sim/custom';
import { precheck, safeText } from '../src/game/precheck';

describe('gallery pre-check', () => {
  it('accepts a valid level and summarises it', async () => {
    const lv = emptyLevel();
    lv.name = '我的關卡';
    const r = await precheck(`投稿\nhttps://s9606105.github.io/3Dgame/#L=${await encodeLevel(lv)}`);
    expect(r.ok).toBe(true);
    expect(r.report).toContain('✅');
    expect(r.report).toContain('名稱：我的關卡');
  });

  it('rejects missing, broken and unplayable levels', async () => {
    expect((await precheck('no link')).ok).toBe(false);
    expect((await precheck('#L=AAAAAAAAAAAAAAAAAAAAAAAA')).ok).toBe(false);
    const lv = emptyLevel();
    lv.objs = lv.objs.filter((o) => o.k !== 'goal');
    const r = await precheck(`#L=${await encodeLevel(lv)}`);
    expect(r.ok).toBe(false);
    expect(r.report).toContain('終點');
  });

  it('cannot ping people or inject links through the level name', async () => {
    expect(safeText('@ting [click](https://evil) `x` <img>')).not.toMatch(/[@[\]()`<>]/);
    const lv = emptyLevel();
    lv.name = '@everyone [x](y)';
    const r = await precheck(`#L=${await encodeLevel(lv)}`);
    expect(r.report).not.toContain('@everyone');
    expect(r.report).not.toContain('[x](y)');
  });
});
