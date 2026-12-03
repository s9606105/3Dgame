/**
 * MODULE: game/precheck
 * Purpose: Automatic first look at a gallery submission (a GitHub issue body): find the level
 *          link, run the game's own strict decoder and playability checks, and write a short
 *          report for the issue. The owner still decides whether it is fun (the `level` label).
 * Use case: .github/workflows/gallery-precheck.yml → scripts/precheck.mjs → precheck(body).
 *
 * Trust model: the body is untrusted. Nothing from it is executed; text echoed back into the
 * comment is stripped of Markdown/mention characters so a submission cannot ping people or
 * inject links into a comment the bot posts.
 */

import { type CustomLevel, GRID, Tile, compile, decodeLevel, problems } from '../sim/custom';

export interface Precheck {
  ok: boolean;
  /** Comment body (Markdown). */
  report: string;
}

const CODE_RE = /#L=([A-Za-z0-9_-]{16,8000})/;
const TILE_NAMES: Record<number, string> = { [Tile.Floor]: '地面', [Tile.Step]: '矮台', [Tile.Cliff]: '高台', [Tile.Tower]: '高塔', [Tile.Crumble]: '碎石' };
const OBJ_NAMES: Record<string, string> = {
  plate: '壓力板', switch: '開關', timer: '計時板', door: '門', idoor: '反向門', fan: '風扇', pad: '彈跳墊', portal: '星門', box: '箱子',
  belt: '輸送帶', lift: '移動平台', tfan: '計時風扇',
};

/** Untrusted text → safe inline text (no Markdown, links, mentions or HTML). */
export const safeText = (s: string): string => s.replace(/[`*_~[\]()<>#@|\\!]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);

/**
 * @param {string} body Issue body (untrusted).
 * @return {Promise<Precheck>}
 */
export async function precheck(body: string): Promise<Precheck> {
  const m = CODE_RE.exec(body);
  const footer = '\n\n---\n_自動預審：只檢查格式和基本規則；好不好玩請版主試玩後決定，通過就加上 `level` 標籤。_';
  if (!m) return { ok: false, report: '❌ 找不到關卡連結（`#L=…`）。請從遊戲的關卡編輯器按「投稿」，不要修改連結。' + footer };
  let lv: CustomLevel;
  try {
    lv = await decodeLevel(m[1]!);
  } catch {
    return { ok: false, report: '❌ 關卡連結無法解讀，可能複製時被截斷了。請從編輯器重新按「投稿」。' + footer };
  }
  const issues = problems(lv);
  try {
    compile(lv);
  } catch {
    issues.push('無法建立關卡');
  }
  const tiles = new Map<string, number>();
  for (const t of lv.tiles) if (TILE_NAMES[t]) tiles.set(TILE_NAMES[t]!, (tiles.get(TILE_NAMES[t]!) ?? 0) + 1);
  const objs = new Map<string, number>();
  for (const o of lv.objs) if (OBJ_NAMES[o.k]) objs.set(OBJ_NAMES[o.k]!, (objs.get(OBJ_NAMES[o.k]!) ?? 0) + 1);
  const list = (mp: Map<string, number>) => [...mp].map(([k, n]) => `${k} ${n}`).join('、') || '無';
  const play = `https://s9606105.github.io/3Dgame/#L=${m[1]}`;
  const lines = [
    issues.length ? `❌ 這一關還不能玩：${issues.map(safeText).join('、')}` : '✅ 格式正確，可以試玩。',
    '',
    `- 名稱：${safeText(lv.name) || '（未命名）'}`,
    `- 回聲上限：${lv.echoes}`,
    `- 地形（共 ${GRID}×${GRID} 格）：${list(tiles)}`,
    `- 物件：${list(objs)}`,
    `- [▶ 試玩這一關](${play})`,
  ];
  return { ok: issues.length === 0, report: lines.join('\n') + footer };
}
