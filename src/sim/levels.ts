/**
 * MODULE: sim/levels
 * Purpose: The ordered list of built-in levels, one island file per island.
 * Use case: Add an island: write src/sim/islands/islandN.ts, then append it below.
 *           Keep LEVELS append-only: progress backup codes refer to levels by position.
 */

import { ISLAND_1 } from './islands/island1';
import { ISLAND_2 } from './islands/island2';
import { ISLAND_3 } from './islands/island3';
import { ISLAND_4 } from './islands/island4';
import { ISLAND_5 } from './islands/island5';
import { ISLAND_6 } from './islands/island6';
import { ISLAND_7 } from './islands/island7';
import { ISLAND_8 } from './islands/island8';
import { ISLAND_9 } from './islands/island9';
import { ISLAND_10 } from './islands/island10';
import { ISLAND_11 } from './islands/island11';
import { ISLAND_12 } from './islands/island12';
import { island } from './islands/kit';
import type { LevelDef } from './level-types';

export type * from './level-types';

export const ISLAND_NAMES = ['', '第一座島 · 微風草原', '第二座島 · 雲上石階', '第三座島 · 風之遺跡', '第四座島 · 星門群島', '第五座島 · 機關迴廊', '第六座島 · 碎石小徑', '第七座島 · 齒輪工坊', '第八座島 · 時鐘塔', '第九座島 · 交會之地', '第十座島 · 回聲之心', '第十一座島 · 搬運港', '第十二座島 · 倒流灣'];

export const LEVELS: LevelDef[] = [
  ...island(1, ISLAND_1), ...island(2, ISLAND_2), ...island(3, ISLAND_3), ...island(4, ISLAND_4), ...island(5, ISLAND_5),
  ...island(6, ISLAND_6),
  ...island(7, ISLAND_7),
  ...island(8, ISLAND_8),
  ...island(9, ISLAND_9),
  ...island(10, ISLAND_10),
  ...island(11, ISLAND_11),
  ...island(12, ISLAND_12),
];
