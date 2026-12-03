/**
 * MODULE: game/feedback
 * Purpose: Turns sim events into sound, particles, camera kicks and banners: the purely
 *          cosmetic half of event handling, kept out of the Game state machine.
 * Use case: Game.handleEvents handles the state-changing events (rewind, complete) itself and
 *           passes every event here.
 */

import type { Audio } from '../audio/audio';
import type { CameraRig } from '../render/camera-rig';
import type { Fx } from '../render/fx';
import type { LevelView } from '../render/level-view';
import { PALETTE } from '../render/stage';
import type { LevelDef } from '../sim/levels';
import type { SimEvent } from '../sim/types';
import type { Hud } from '../ui/hud';
import { t } from '../i18n/i18n';

export interface FeedbackDeps {
  audio: Audio;
  hud: Hud;
  fx: Fx;
  view: LevelView;
  rig: CameraRig;
  level: LevelDef;
  /** Box the player carries right now (-1 none), for the grab-refused message. */
  held: number;
}

/**
 * @param {SimEvent} e
 * @param {FeedbackDeps} d
 * @return {void}
 * Time: O(1) per event
 */
export function playFeedback(e: SimEvent, d: FeedbackDeps): void {
  const at = e.at;
  switch (e.type) {
    case 'jump':
      d.audio.play('jump');
      break;
    case 'bounce':
      d.audio.play('bounce');
      if (at) {
        d.view.bouncePad(at.x, at.z);
        d.fx.burst(0x5df2a0, at.x, at.y + 0.3, at.z, 22, 4, 0.7);
      }
      break;
    case 'land':
      d.audio.play('land');
      if (at) d.fx.burst(0xfff1d6, at.x, at.y + 0.05, at.z, 8, 2.2, 0.4, 0.8);
      break;
    case 'recordStart':
      d.audio.play('recordStart');
      d.hud.banner(t('● 錄製開始：8 秒'));
      break;
    case 'recordEnd':
      d.audio.play('recordEnd');
      d.hud.banner(t('回聲誕生了'));
      break;
    case 'recordCancel':
      d.hud.banner(t('錄製取消'));
      break;
    case 'echoFull':
      d.audio.play('deny');
      d.hud.banner(t('這一關最多 {n} 個回聲，按 X 刪除', { n: d.level.maxEchoes }));
      break;
    case 'echoDelete':
      d.hud.banner(t('已刪除上一個回聲'));
      break;
    case 'platePress':
      d.audio.play('plateOn');
      if (at) d.fx.burst(PALETTE.links[d.level.plates[e.index ?? 0]!.link % 4]!, at.x, at.y + 0.15, at.z, 12, 2.5, 0.6);
      break;
    case 'plateRelease':
      d.audio.play('plateOff');
      break;
    case 'fanOn':
      d.audio.play('fanOn');
      if (at) d.fx.burst(PALETTE.links[d.level.fans[e.index ?? 0]!.link % 4]!, at.x, at.y + 0.3, at.z, 16, 4, 0.8);
      break;
    case 'teleport':
      d.audio.play('teleport');
      if (at) d.fx.burst(PALETTE.links[d.level.portals[e.index ?? 0]!.link % 4]!, at.x, at.y + 0.6, at.z, 24, 4, 0.8);
      d.rig.kick(0.08);
      break;
    case 'crumble':
      d.audio.play('crumble');
      if (at) d.fx.burst(0xd9b98a, at.x, at.y + 0.3, at.z, 10, 1.6, 0.6);
      break;
    case 'fanOff':
      d.audio.play('fanOff');
      break;
    case 'doorOpen':
    case 'doorClose':
      d.audio.play('door');
      break;
    case 'fall':
      d.hud.banner(t('掉下去了，回到起點'));
      break;
    case 'grab':
      d.audio.play('plateOn');
      if (at) d.fx.burst(0xc98f4f, at.x, at.y, at.z, 8, 1.6, 0.4);
      break;
    case 'drop':
      d.audio.play('land');
      break;
    case 'grabDeny':
      d.audio.play('deny');
      d.hud.banner(d.held >= 0 ? t('前面放不下') : t('附近沒有箱子'));
      break;
  }
}
