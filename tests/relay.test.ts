import { beforeAll, describe, expect, it } from 'vitest';
import { LEVELS } from '../src/sim/levels';
import { InputRecorder, analyseReplay, applyAction, applyRelay, decodeReplay, encodeReplay } from '../src/sim/replay';
import { Sim, initPhysics } from '../src/sim/sim';
import type { InputFrame } from '../src/sim/types';
import { Bot } from './bot';

beforeAll(async () => {
  await initPhysics();
});

const level = (id: string) => LEVELS.find((l) => l.id === id)!;

/** A sim whose steps and record presses go through a recorder, like live play. */
function recorded(sim: Sim, rec: InputRecorder) {
  const step = sim.step.bind(sim);
  sim.step = (f: InputFrame) => step(rec.frame(f));
  return {
    record: () => {
      rec.action('record');
      applyAction(sim, 'record');
    },
  };
}

describe('relay links', () => {
  it('player A leaves the door echo, player B adds the ladder echo and finishes; the whole session verifies', async () => {
    // Player A: one echo that holds the door, then wanders a bit before sharing.
    const a = new Sim(level('12-4'));
    const recA = new InputRecorder('12-4');
    const A = recorded(a, recA);
    const botA = new Bot(a);
    A.record();
    botA.walk(-5, 7);
    botA.finishRecording(); // the auto-stop is not an action: the link must carry the frames up to now
    botA.walk(2, 6);
    const link = await encodeReplay(recA.snapshot());
    a.dispose();

    // Player B opens the link.
    const log = await decodeReplay(link);
    const b = new Sim(level('12-4'));
    const extra = applyRelay(b, log);
    expect(b.echoCount).toBe(1);
    expect(b.isRecording).toBe(false);
    expect(b.snapshot().tick).toBe(0);
    const recB = InputRecorder.from(log);
    for (const x of extra) recB.action(x);
    const B = recorded(b, recB);
    const botB = new Bot(b);
    B.record();
    botB.walk(0, 2.4, { tol: 0.1 });
    botB.finishRecording();
    botB.walk(0, 4.6, { tol: 0.15 });
    botB.walk(0, -8, { max: 600, jump: Bot.fullJumps((s) => s.player.z < 4.6 && s.player.z > 1.5) });
    expect(b.status).toBe('complete');
    const finalTicks = b.snapshot().tick;
    b.dispose();

    // The combined session replays from scratch to the same clear (what 上榜 verifies).
    const check = new Sim(level('12-4'));
    const r = analyseReplay(check, await decodeReplay(await encodeReplay(recB.snapshot())));
    check.dispose();
    expect(r.completed).toBe(true);
    expect(r.echoes).toBe(2);
    expect(r.ticks).toBe(finalTicks);
  });

  it('a link taken mid-recording closes the recording into an echo', async () => {
    const a = new Sim(level('12-1'));
    const rec = new InputRecorder('12-1');
    const A = recorded(a, rec);
    A.record();
    new Bot(a).walk(-5, 5);
    a.dispose();
    const b = new Sim(level('12-1'));
    expect(applyRelay(b, rec.snapshot())).toEqual(['record', 'rewind']);
    expect(b.echoCount).toBe(1);
    b.dispose();
  });
});
