/**
 * MODULE: game/coach
 * Purpose: Step-by-step guidance for the first three levels, which teach the echo idea. Instead
 *          of one paragraph up front, the line under the title answers "what do I do now?" from
 *          the live state: where you are, whether you are recording, where your echo ended up.
 * Use case: const c = new Coach(def); each frame hud.setHint(c.next(snapshot, touch) ?? def.hint).
 *
 * Pure (no DOM): it reads snapshots, so tests drive it with the real sim and a bot.
 */

import type { LevelDef } from '../sim/level-types';
import type { Snapshot } from '../sim/types';
import { t } from '../i18n/i18n';

export const COACHED = new Set(['1-1', '1-2', '1-3']);

type Act = 'move' | 'record' | 'delete' | 'jump' | 'grab';
const KEYS: Record<Act, [desktop: string, touch: string]> = {
  move: ['WASD', '左半邊搖桿'],
  record: ['R', '「錄」'],
  delete: ['X', '「刪」'],
  jump: ['空白鍵', '「跳」'],
  grab: ['G', '「拿」'],
};
/** Every line goes through t(); `{key}` is filled with the key or button name. */
const say = (zh: string, key?: string) => t(zh, key ? { key: t(key) } : undefined);

const onPlate = (def: LevelDef, i: number, x: number, z: number, pad = 0.1): boolean => {
  const p = def.plates[i];
  return !!p && Math.abs(x - p.pos.x) <= p.half.x + pad && Math.abs(z - p.pos.z) <= p.half.z + pad;
};

export class Coach {
  /** Facts that outlive a rewind (the coach remembers what you already tried). */
  private triedPlate = false;

  constructor(private readonly def: LevelDef) {}

  get active(): boolean {
    return COACHED.has(this.def.id);
  }

  /**
   * The guidance line for this moment, or null when the level is not coached.
   * @param {Snapshot} s
   * @param {boolean} touch Name the on-screen buttons instead of keys.
   * @return {string | null}
   * Time: O(plates + echoes)
   */
  next(s: Snapshot, touch: boolean): string | null {
    if (!this.active) return null;
    const k = (a: Act) => KEYS[a][touch ? 1 : 0]!;
    const p = s.player;
    const echo = s.echoes[0];
    const rec = s.recording !== null;
    switch (this.def.id) {
      case '1-1': {
        const here = onPlate(this.def, 0, p.x, p.z);
        if (here && !rec) this.triedPlate = true;
        if (rec) {
          return here
            ? say('很好，就站在這裡別動，等錄製結束。回聲會照做一遍：你停在哪，它就停在哪。')
            : say('錄製中（你已經回到起點）：走到黃色壓力板上，站著等錄製結束，或再按 {key}。', k('record'));
        }
        if (echo) {
          if (s.plates[0]) return say('回聲替你守住了壓力板，門開著。快走向發光的終點！');
          if (!echo.playing) return say('回聲沒有停在壓力板上，門關著。按 {key} 刪掉它，再錄一次，這次要停在板子上。', k('delete'));
          return say('看，回聲正在重播你剛才的動作……');
        }
        if (!this.triedPlate) return say('先走到左邊的黃色壓力板上看看（{key} 移動）。', k('move'));
        if (here) return say('門開了！可是你一離開，門就會關上。按 {key} 開始錄製你自己。', k('record'));
        return say('你一離開板子門就關了。需要一個「替身」：按 {key}，回到起點錄下 8 秒的自己。', k('record'));
      }
      case '1-2': {
        // The cliff face is at z = -7; standing within ~1.2 m of it makes a usable step.
        const atWall = (z: number) => z < -5.6 && z > -7;
        if (p.y > 2) return say('上來了！走向終點。');
        if (rec) {
          return atWall(p.z)
            ? say('就站在崖壁前別動，等錄製結束。這個位置的你會變成台階。')
            : say('錄製中：走到懸崖正下方，貼著崖壁站好。');
        }
        if (echo) {
          if (!echo.playing && !atWall(echo.z)) return say('回聲離崖壁太遠，踩上去也跳不到懸崖。按 {key} 刪掉，重錄時貼著崖壁站。', k('delete'));
          if (!echo.playing) return say('回聲是實體。走到它背後，按 {key} 跳上它的頭，再跳一次上懸崖。', k('jump'));
          return say('回聲正在走向崖壁，等它站定……');
        }
        return say('懸崖 2.4 公尺，自己跳不上去（最高約 1.6 公尺）。按 {key} 錄製，走到崖壁前站好。', k('record'));
      }
      case '1-3': {
        // Recording rewinds the whole world, crates included: the echo comes first, the crate last.
        const held = s.boxes[0]?.held === true;
        if (s.plates[0] && s.plates[1]) return say('兩塊板子都有重量，門開了！');
        if (rec) return say('錄製中：走到其中一塊壓力板上，站著等錄製結束。');
        if (!echo) return say('兩塊板子要同時有重量，但只能有一個回聲。先按 {key} 錄製，讓回聲站上一塊板子（錄製會讓一切回到起點，木箱也是）。', k('record'));
        if (echo.playing) return say('回聲正在走向板子……');
        if (!s.plates[0] && !s.plates[1]) return say('回聲沒停在板子上。按 {key} 刪掉重錄。', k('delete'));
        if (held) return say('舉著木箱走到空著的那塊板子前，再按一次 {key} 把它放下。', k('grab'));
        return say('回聲壓住一塊了。另一塊交給木箱：走到箱子旁按 {key} 拿起來。', k('grab'));
      }
    }
    return null;
  }
}
