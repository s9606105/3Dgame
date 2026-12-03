/**
 * MODULE: game/links
 * Purpose: Handles the three kinds of links the game understands, all carried after `#`:
 *          `p=` progress backup, `L=` player-made level, `r=` a friend's verified clear,
 *          `R=` a relay: a friend's echoes on a level, for you to add to and finish.
 * Use case: handleLinks(game, hud, progress) once at boot.
 *
 * Every payload is untrusted text: each decoder bounds and validates it, and a bad link only
 * shows a banner; it never stops the game from starting.
 */

import { decodeLevel, problems } from '../sim/custom';
import { analyseReplay, applyRelay, decodeReplay, levelOf } from '../sim/replay';
import { Sim, initPhysics } from '../sim/sim';
import type { Hud } from '../ui/hud';
import { Progress } from '../ui/progress';
import type { Game } from './game';
import { t } from '../i18n/i18n';

export async function handleLinks(game: Game, hud: Hud, progress: Progress): Promise<void> {
  const hash = new URLSearchParams(location.hash.slice(1));

  // Progress backup: merge (never lose a faster time), then drop it from the address bar.
  const progressCode = hash.get('p');
  if (progressCode) {
    try {
      const n = progress.merge(Progress.decode(progressCode));
      hud.banner(n ? t('已還原 {n} 關的進度', { n }) : t('進度已是最新，不需要還原'), 3000);
      history.replaceState(null, '', location.pathname + location.search);
    } catch (err) {
      console.warn('progress link rejected', err);
      hud.banner(t('這個進度連結無效或已損壞'), 3000);
    }
  }

  // A player-made level carried entirely in the URL.
  const levelCode = hash.get('L');
  if (levelCode) {
    try {
      const lv = await decodeLevel(levelCode);
      if (problems(lv).length) throw new Error('level is not playable');
      game.offerCustom(lv);
    } catch (err) {
      console.warn('level link rejected', err);
      hud.banner(t('這個關卡連結無效或已損壞'), 3000);
    }
  }

  // A friend's clear: verify it by replaying it before offering the challenge.
  const code = hash.get('r');
  if (code) {
    try {
      const log = await decodeReplay(code);
      await initPhysics();
      const { def, index } = levelOf(log);
      const check = new Sim(def);
      const result = analyseReplay(check, log);
      check.dispose();
      if (!result.completed) throw new Error('replay does not reach the goal');
      game.offerChallenge(log, result, index);
    } catch (err) {
      console.warn('share link rejected', err);
      hud.banner(t('這個挑戰連結無效或已損壞'), 3000);
    }
  }

  // A relay: rebuild the friend's echoes on a scratch sim first, so a bad link never reaches play.
  const relay = hash.get('R');
  if (relay) {
    try {
      const log = await decodeReplay(relay);
      await initPhysics();
      const { def, index } = levelOf(log);
      if (index < 0) throw new Error('unknown level');
      const check = new Sim(def);
      applyRelay(check, log);
      const echoes = check.echoCount;
      check.dispose();
      if (echoes < 1) throw new Error('relay has no echoes');
      game.offerRelay(log, index, echoes);
    } catch (err) {
      console.warn('relay link rejected', err);
      hud.banner(t('這個接力連結無效或已損壞'), 3000);
    }
  }
}
