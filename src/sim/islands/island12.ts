/**
 * MODULE: sim/islands/island12
 * Purpose: Island 12 · 倒流灣. New mechanic: echoes replay backwards.
 * Use case: Appended to LEVELS in levels.ts.
 *
 * Design notes: a reversed echo starts where its recording ENDED and walks back to where it
 * began, then stands there for good. So the player plans recordings backwards: finish on the
 * plate you need held first (12-1), do the late job first and the early job last (12-2), and
 * remember the echo always comes home to the start (12-3). The usual instinct, "walk to the plate
 * and stop recording", leaves the plate at once and fails every level here.
 */

import { type RawLevel, v, ground, PAD } from './kit';

const door = (z: number, plates: number[], link: number, top = 0) => ({ center: v(0, top + 1.3, z), size: v(12, 2.6, 0.4), plates, link });

export const ISLAND_12: RawLevel[] = [
  {
    id: '12-1',
    name: '倒帶',
    hint: '這座島的回聲會倒著播放：從你結束錄製的地方出發，倒退走回起點。想讓它壓住板子，就在板子上等到錄製結束。',
    spawn: v(0, 0, 5),
    spawnYaw: 0,
    goal: v(0, 0, -8),
    maxEchoes: 1,
    echoSeconds: 8,
    reverseEchoes: true,
    blocks: [ground(-7, 6, -11, 8)],
    plates: [{ pos: v(-5, 0, 5), half: PAD, link: 0 }],
    doors: [door(1, [0], 0)],
  },
  {
    id: '12-2',
    name: '先後顛倒',
    hint: '前門看左邊的板子，後門看右邊的板子。倒著播放的回聲，會最先做你最後做的事。',
    spawn: v(0, 0, 7),
    spawnYaw: 0,
    goal: v(0, 0, -9),
    maxEchoes: 1,
    echoSeconds: 8,
    reverseEchoes: true,
    blocks: [ground(-6, 6, -12, 9)],
    plates: [
      { pos: v(-4, 0, 4), half: PAD, link: 0 },
      { pos: v(4, 0, 4), half: PAD, link: 1 },
    ],
    doors: [door(1, [0], 0), door(-4, [1], 1)],
  },
  {
    id: '12-3',
    name: '回家',
    hint: '回聲播完，會回到起點站著不動。起點腳下的板子管遠方那道門。',
    spawn: v(0, 0, 6),
    spawnYaw: 0,
    goal: v(0, 0, -14),
    maxEchoes: 1,
    echoSeconds: 8,
    reverseEchoes: true,
    blocks: [ground(-8, 6, -17, 9)],
    plates: [
      { pos: v(-6, 0, 6), half: PAD, link: 0 },
      { pos: v(0, 0, 6), half: PAD, link: 1 },
    ],
    doors: [door(2, [0], 0), door(-10, [1], 1)],
  },
  {
    id: '12-4',
    name: '倒著的人梯',
    hint: '高台前有一道門。先錄一個回聲去開門，再錄一個穿過門、在牆邊等到結束的回聲當台階。',
    spawn: v(0, 0, 8),
    spawnYaw: 0,
    goal: v(0, 2.4, -8),
    maxEchoes: 2,
    echoSeconds: 8,
    reverseEchoes: true,
    blocks: [ground(-6, 6, 2, 10), ground(-6, 6, -12, 2, 2.4, 4.4, 'stone')],
    plates: [{ pos: v(-5, 0, 7), half: PAD, link: 0 }],
    doors: [door(5, [0], 0)],
  },
  {
    id: '12-5',
    name: '倒流灣',
    hint: '一個回聲倒著開兩道門，一個回聲在牆邊當台階。想想它們各自要在哪裡結束。',
    spawn: v(0, 0, 8),
    spawnYaw: 0,
    goal: v(0, 2.4, -11),
    maxEchoes: 2,
    echoSeconds: 8,
    reverseEchoes: true,
    blocks: [ground(-6, 6, 2, 10), ground(-6, 6, -14, 2, 2.4, 4.4, 'stone')],
    plates: [
      { pos: v(-4, 0, 5), half: PAD, link: 0 },
      { pos: v(4, 0, 5), half: PAD, link: 1 },
    ],
    doors: [door(-2, [0], 0, 2.4), door(-7, [1], 1, 2.4)],
  },
];
