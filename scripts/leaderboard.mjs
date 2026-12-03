/**
 * MODULE: scripts/leaderboard
 * Purpose: CLI for a leaderboard submission, in two steps so the board write can be retried:
 *   MODE=verify  re-simulates the replay in $ISSUE_BODY → $VERIFIED_FILE (and a failure report).
 *   MODE=merge   merges $VERIFIED_FILE into $BOARD_FILE (created if missing) → $REPORT_FILE.
 * Untrusted text arrives only through the environment. Prints "ok"/"rejected" (verify) or
 * "changed"/"unchanged" (merge) as the last line.
 * Use case: .github/workflows/leaderboard.yml.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';

const env = (k, d = '') => process.env[k] || d;
const footer = '\n\n<sub>由排行榜機器人自動重跑重播驗證。</sub>\n';
const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' });
try {
  if (env('MODE') === 'verify') {
    const { verifyScore } = await server.ssrLoadModule('/src/game/verify-score.ts');
    const v = await verifyScore(env('ISSUE_BODY'));
    writeFileSync(env('VERIFIED_FILE', 'verified.json'), JSON.stringify(v));
    if (!v.ok) writeFileSync(env('REPORT_FILE', 'report.md'), `❌ 沒辦法收錄這筆成績：${v.reason}。\n\n請從過關畫面的「上榜」按鈕重新送出。${footer}`);
    console.log(v.ok ? 'ok' : 'rejected');
  } else {
    const { mergeScore, parseBoard, formatTicks } = await server.ssrLoadModule('/src/game/leaderboard.ts');
    const v = JSON.parse(readFileSync(env('VERIFIED_FILE', 'verified.json'), 'utf8'));
    const file = env('BOARD_FILE', 'leaderboard.json');
    const board = parseBoard(existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null);
    const entry = { name: env('LOGIN'), ticks: v.ticks, echoes: v.echoes, issue: Number(env('ISSUE_NUMBER')), at: new Date().toISOString().slice(0, 10), pv: v.pv };
    const { rank, improved } = mergeScore(board, v.levelId, entry);
    const run = `第 ${v.levelId} 關「${v.levelName}」，重跑結果 **${formatTicks(v.ticks)} 秒**、回聲 ${v.echoes} 個`;
    let report;
    let changed = false;
    if (improved && rank !== null) {
      writeFileSync(file, JSON.stringify(board, null, 1) + '\n');
      changed = true;
      report = `✅ 驗證通過：${run}。\n\n🏆 目前排名 **第 ${rank} 名**，遊戲裡的排行榜幾分鐘內會更新。`;
    } else if (!improved) {
      report = `✅ 驗證通過：${run}。\n\n你在這關已經有更好的成績了，排行榜保留較好的那筆。`;
    } else {
      report = `✅ 驗證通過：${run}。\n\n可惜還沒擠進前 10 名，再挑戰看看！`;
    }
    writeFileSync(env('REPORT_FILE', 'report.md'), report + footer);
    console.log(changed ? 'changed' : 'unchanged');
  }
} finally {
  await server.close();
}
