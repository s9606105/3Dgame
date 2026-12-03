/**
 * MODULE: sim/islands/island11
 * Purpose: Island 11 · 搬運港. New mechanic: picking up and carrying crates (G / Shift / 拿).
 * Use case: Appended to LEVELS in levels.ts.
 *
 * Design notes: a carried crate rides overhead and is set down in front of you. An echo replays
 * its pick-ups and drops too, and a crate on an echo's head is a 2.45 m step that nothing else
 * in the game can make (11-4).
 */

import { type RawLevel, v, ground, PAD, GATE } from './kit';

export const ISLAND_11: RawLevel[] = [
  {
    id: '11-1',
    name: '搬箱子',
    hint: '走到箱子旁按 G（或 Shift，手機按「拿」）把它舉起來，再按一次放在前面。讓箱子替你壓住板子。',
    spawn: v(0, 0, 4),
    spawnYaw: 0,
    goal: v(0, 0, -9),
    maxEchoes: 0,
    echoSeconds: 8,
    blocks: [ground(-5, 5, -12, 7)],
    plates: [{ pos: v(3.5, 0, 4.5), half: PAD, link: 0 }],
    doors: [{ center: v(0, 1.3, -4), size: v(10, 2.6, 0.4), plates: [0], link: 0 }],
    boxes: [{ center: v(-3, 0.5, 2), size: 1 }],
  },
  {
    id: '11-2',
    name: '墊腳箱',
    hint: '崖壁太高跳不上去。把箱子放在牆前面當台階。',
    spawn: v(0, 0, 4),
    spawnYaw: 0,
    goal: v(0, 2.4, -8),
    maxEchoes: 0,
    echoSeconds: 8,
    blocks: [ground(-5, 5, -4, 7), ground(-5, 5, -12, -4, 2.4, 4.4, 'stone')],
    plates: [],
    doors: [],
    boxes: [{ center: v(2, 0.5, 2), size: 1 }],
  },
  {
    id: '11-3',
    name: '兩塊板子',
    hint: '門要兩塊板子一起壓住。一塊給回聲，一塊給箱子。',
    spawn: v(0, 0, 5),
    spawnYaw: 0,
    goal: v(0, 0, -10),
    maxEchoes: 1,
    echoSeconds: 8,
    blocks: [ground(-6, 6, -14, 8)],
    plates: [
      { pos: v(-4, 0, 2), half: PAD, link: 0 },
      { pos: v(4, 0, 2), half: PAD, link: 0 },
    ],
    doors: [{ center: v(0, 1.3, -4), size: v(12, 2.6, 0.4), plates: [0, 1], link: 0 }],
    boxes: [{ center: v(0, 0.5, 1), size: 1 }],
  },
  {
    id: '11-4',
    name: '人梯',
    hint: '高台比回聲加上跳躍還高。讓回聲舉著箱子站在牆邊，你踩另一個箱子爬上它的頭頂。',
    spawn: v(0, 0, 5),
    spawnYaw: 0,
    goal: v(0, 3.6, -8),
    maxEchoes: 1,
    echoSeconds: 8,
    blocks: [ground(-6, 6, -4, 8), ground(-6, 6, -12, -4, 3.6, 5.6, 'stone')],
    plates: [],
    doors: [],
    boxes: [
      { center: v(3, 0.5, 2), size: 1 },
      { center: v(-3, 0.5, 2), size: 1 },
    ],
  },
  {
    id: '11-5',
    name: '港口星門',
    hint: '星門要有人壓著板子才會亮。箱子可以跟著你穿過星門。',
    spawn: v(0, 0, 5),
    spawnYaw: 0,
    goal: v(20, 0, -9),
    maxEchoes: 1,
    echoSeconds: 8,
    blocks: [ground(-6, 6, -2, 8), ground(14, 26, -12, 7)],
    plates: [
      { pos: v(-4, 0, 3), half: PAD, link: 0 },
      { pos: v(17, 0, 0), half: PAD, link: 1 },
    ],
    doors: [{ center: v(20, 1.3, -4), size: v(12, 2.6, 0.4), plates: [1], link: 1 }],
    portals: [{ a: v(3, 0, 0), b: v(20, 0, 4), half: GATE, plates: [0], link: 0 }],
    boxes: [{ center: v(-1, 0.5, 0), size: 1 }],
  },
];
