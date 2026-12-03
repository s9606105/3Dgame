import { beforeAll, describe, expect, it } from 'vitest';
import { LEVELS } from '../src/sim/levels';
import { InputRecorder, type ReplayAction, analyseReplay, applyAction, decodeReplay, encodeReplay } from '../src/sim/replay';
import { Sim, initPhysics } from '../src/sim/sim';
import { Bot } from './bot';
import sharedLink from './fixtures/share-3-1.txt?raw';

beforeAll(async () => {
  await initPhysics();
});

const level = (id: string) => LEVELS.find((l) => l.id === id)!;

/** Routes a sim's inputs through a recorder, like the live game does. */
function recorded(sim: Sim): { rec: InputRecorder; act: (a: ReplayAction) => void } {
  const rec = new InputRecorder(sim.level.id);
  const step = sim.step.bind(sim);
  sim.step = (f) => step(rec.frame(f));
  // The game logs only what the player asked for; the sim's own auto-stop is not an action.
  const act = (a: ReplayAction) => {
    rec.action(a);
    applyAction(sim, a);
  };
  return { rec, act };
}

describe('Replay share links', () => {
  it('a 3-echo clear survives encode → decode and replays to the same time', async () => {
    const sim = new Sim(level('3-5'));
    const { rec, act } = recorded(sim);
    const bot = new Bot(sim);
    const IDLE = { moveX: 0, moveZ: 0, jump: false };
    act('record');
    bot.walk(5, 4);
    act('record');
    act('record');
    bot.walk(-3.5, 0, { tol: 0.2 });
    bot.run(600, () => IDLE, (s) => s.player.y > 4.7);
    bot.walk(-6.4, 0);
    act('record');
    act('record');
    bot.walk(6.5, -2);
    bot.run(600, () => IDLE, (s) => s.doors[0]!.open > 0.99);
    bot.walk(12, -2, { max: 600 });
    act('record');
    bot.walk(-4, -9.1, { tol: 0.2 });
    bot.run(600, () => IDLE, (s) => s.player.y > 9.2);
    bot.walk(-4, -15, { max: 600 });
    expect(sim.status).toBe('complete');
    const liveTicks = sim.tick;
    sim.dispose();

    const code = await encodeReplay(rec.snapshot());
    expect(code.length).toBeLessThan(2000); // fits comfortably in a URL
    const log = await decodeReplay(code);

    const again = new Sim(level('3-5'));
    const r = analyseReplay(again, log);
    again.dispose();
    expect(r.completed).toBe(true);
    expect(r.ticks).toBe(liveTicks);
    expect(r.echoes).toBe(3);
    expect(r.ghost.length).toBe(liveTicks + 1);
  });

  it('analog input is quantised before the sim sees it, so odd floats replay exactly', async () => {
    const sim = new Sim(level('1-1'));
    const { rec, act } = recorded(sim);
    const bot = new Bot(sim);
    act('record');
    bot.run(400, (s) => ({ moveX: -0.73123 + Math.sin(s.tick) * 0.01, moveZ: -0.31 + 1e-9, jump: false }), (s) => s.plates[0] === true);
    bot.finishRecording();
    bot.walk(0, -17, { max: 900 });
    expect(sim.status).toBe('complete');
    const ticks = sim.tick;
    expect(rec.snapshot().actions.length).toBe(1); // the auto-stop at 8 s is not logged
    sim.dispose();
    const again = new Sim(level('1-1'));
    const r = analyseReplay(again, await decodeReplay(await encodeReplay(rec.snapshot())));
    again.dispose();
    expect(r.completed).toBe(true);
    expect(r.ticks).toBe(ticks);
  });

  it('rewinds and deleted echoes mid-session replay identically', async () => {
    const sim = new Sim(level('1-1'));
    const { rec, act } = recorded(sim);
    const bot = new Bot(sim);
    act('record');
    bot.walk(3, 2); // a wrong recording...
    act('record');
    act('deleteEcho'); // ...thrown away
    bot.walk(1, 1);
    act('rewind');
    act('record');
    bot.walk(-3, 2.5);
    bot.finishRecording();
    bot.walk(0, -17, { max: 900 });
    expect(sim.status).toBe('complete');
    const ticks = sim.tick;
    sim.dispose();
    const again = new Sim(level('1-1'));
    const r = analyseReplay(again, await decodeReplay(await encodeReplay(rec.snapshot())));
    again.dispose();
    expect(r).toMatchObject({ completed: true, ticks, echoes: 1 });
  });

  it('an already shared link (fixture) still replays to a clear', async () => {
    // If this fails, a sim change broke links people already shared: bump the replay VERSION
    // deliberately rather than silently changing outcomes.
    const log = await decodeReplay(sharedLink.trim());
    const sim = new Sim(level(log.levelId));
    const r = analyseReplay(sim, log);
    sim.dispose();
    expect(r.completed).toBe(true);
    expect(r.echoes).toBe(1);
  });

  it('rejects malformed or hostile links', async () => {
    await expect(decodeReplay('not base64 !!')).rejects.toThrow();
    await expect(decodeReplay('AAAA')).rejects.toThrow();
    // A valid encoding for a level that does not exist.
    const bad = await encodeReplay({ levelId: '9-9', mx: new Int8Array(1), mz: new Int8Array(1), jump: new Uint8Array(1), length: 1, actions: [] });
    await expect(decodeReplay(bad)).rejects.toThrow(/unknown level/);
  });

  it('an incomplete run is reported as not completed', async () => {
    const rec = new InputRecorder('1-1');
    for (let i = 0; i < 120; i++) rec.frame({ moveX: 0, moveZ: -1, jump: false });
    const sim = new Sim(level('1-1'));
    const r = analyseReplay(sim, await decodeReplay(await encodeReplay(rec.snapshot())));
    sim.dispose();
    expect(r.completed).toBe(false);
  });
});
