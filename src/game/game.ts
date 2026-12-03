/**
 * MODULE: game/game
 * Purpose: The Game: owns the sim, the view and the screens, and runs the fixed-timestep loop.
 * Use case: Constructed once by main.ts; drive it with requestAnimationFrame(game.frame).
 *
 * Loop shape (Gaffer "fix your timestep"): real time accumulates, the sim consumes it in
 * exact 1/60 s ticks, and the renderer interpolates between the last two snapshots.
 */

import * as THREE from 'three/webgpu';
import { Audio } from '../audio/audio';
import { FrameMonitor } from '../core/frame-monitor';
import { type Command, Input } from '../core/input';
import { CameraRig } from '../render/camera-rig';
import { Fx } from '../render/fx';
import { LevelView } from '../render/level-view';
import { PALETTE, Stage } from '../render/stage';
import { type CustomLevel, compile, decodeLevel } from '../sim/custom';
import { LEVELS, type LevelDef } from '../sim/levels';
import {
  type InputLog,
  InputRecorder,
  ReplayDriver,
  type ReplayAction,
  type ReplayResult,
  applyAction,
  decodeReplay,
  encodeReplay,
} from '../sim/replay';
import { DT, Sim, initPhysics } from '../sim/sim';
import type { ActorPose, SimEvent, Snapshot } from '../sim/types';
import { setCharacter } from '../render/characters';
import { CharacterSelect } from '../ui/character-select';
import { Editor } from '../ui/editor';
import type { GalleryScreen } from '../ui/gallery-screen';
import { Hud } from '../ui/hud';
import { LevelSelect } from '../ui/level-select';
import { Progress } from '../ui/progress';
import { starText, targetsFor } from '../sim/stars';
import { type Daily, DailyLog, dailyFor, shareText } from './daily';

export const TIER_KEY = 'echo-isles-quality-tier';
const MAX_FRAME = 0.25; // seconds; avoids a spiral of death after a background tab

type Phase = 'title' | 'playing' | 'complete' | 'menu' | 'editor';

/** A friend's verified clear, opened from a share link. */
interface Challenge {
  log: InputLog;
  result: ReplayResult;
  levelIndex: number;
}

export const $ = (id: string) => document.getElementById(id) as HTMLElement;

export class Game {
  private sim!: Sim;
  private view!: LevelView;
  private prev!: Snapshot;
  private curr!: Snapshot;
  private levelIndex = 0;
  private phase: Phase = 'title';
  private acc = 0;
  private time = 0;
  private last = performance.now();
  private trailTick = 0;
  private readonly rig: CameraRig;
  private readonly fx = new Fx();
  private readonly monitor = new FrameMonitor();
  private readonly target = new THREE.Vector3();
  private loading = false;
  /** Every live session is logged so a clear can be shared as a link. */
  private rec!: InputRecorder;
  /** Set while watching a friend's replay instead of playing. */
  private driver: ReplayDriver | null = null;
  /** What the driver is replaying: a friend's clear or the built-in solution. */
  private watchKind: 'friend' | 'solution' = 'friend';
  /** Resets and falls on the current level; the solution unlocks after a few. */
  private struggles = 0;
  private levelStartedAt = 0;
  challenge: Challenge | null = null;
  private nextAction: () => void = () => undefined;
  private shareAction: () => void = () => undefined;
  /** Set while playing a player-made level: from the editor (test run) or from a friend's link. */
  private custom: { lv: CustomLevel; source: 'editor' | 'link' } | null = null;
  /** Where to go back to when the editor closes. */
  private beforeEditor: Phase = 'title';
  /** A level from a link, waiting on its intro card. */
  private offered: CustomLevel | null = null;
  /** Set while playing today's daily challenge. */
  private daily: Daily | null = null;
  readonly dailyLog = DailyLog.load();

  constructor(
    private readonly stage: Stage,
    private readonly input: Input,
    private readonly hud: Hud,
    private readonly audio: Audio,
    private readonly progress: Progress,
    private readonly levels: LevelSelect,
    private readonly editor: Editor,
    private readonly characters: CharacterSelect,
    private readonly gallery: GalleryScreen,
  ) {
    gallery.onPlay = (code) => void this.playFromGallery(code);
    gallery.onMake = () => {
      if (this.phase === 'menu') this.phase = 'playing';
      this.openEditor();
    };
    gallery.onClose = () => {
      if (this.phase === 'title') $('title-screen').hidden = false;
      if (this.phase === 'menu') this.phase = this.sim.status === 'complete' ? 'complete' : 'playing';
    };
    characters.onPick = (id) => {
      setCharacter(id);
      this.view.refreshCharacter();
    };
    characters.onClose = () => {
      if (this.phase === 'title') $('title-screen').hidden = false;
      if (this.phase === 'menu') this.phase = this.sim.status === 'complete' ? 'complete' : 'playing';
    };
    editor.onPlay = (lv) => {
      if (this.beforeEditor === 'title') this.start();
      this.phase = 'playing';
      this.hud.show();
      void this.playCustom(lv, 'editor');
    };
    editor.onExit = () => this.closeEditor();
    levels.onPick = (i) => {
      if (this.phase === 'title') this.start();
      this.phase = 'playing';
      void this.loadLevel(i);
    };
    levels.onClose = () => {
      if (this.phase === 'title') (document.getElementById('title-screen') as HTMLElement).hidden = false;
      if (this.phase === 'menu') this.phase = this.sim.status === 'complete' ? 'complete' : 'playing';
    };
    this.rig = new CameraRig(stage.camera);
    stage.scene.add(this.fx.group);
    window.addEventListener('resize', () => stage.resize());
  }

  async loadLevel(index: number, watch: InputLog | null = null, kind: 'friend' | 'solution' = 'friend', daily: Daily | null = null): Promise<void> {
    if (this.loading) return;
    this.custom = null;
    this.daily = watch ? null : daily;
    const next = (index + LEVELS.length) % LEVELS.length;
    if (next !== this.levelIndex || this.levelStartedAt === 0) {
      this.struggles = 0;
      this.levelStartedAt = performance.now();
    } else if (!watch) this.struggles++; // restarting the same level counts as being stuck
    this.levelIndex = next;
    this.watchKind = kind;
    await this.loadDef(LEVELS[this.levelIndex]!, watch);
  }

  /** Plays a player-made level. Its def is rebuilt from the grid each time. */
  async playCustom(lv: CustomLevel, source: 'editor' | 'link'): Promise<void> {
    if (this.loading) return;
    this.custom = { lv, source };
    await this.loadDef(compile(lv), null);
    this.hud.banner(source === 'editor' ? '試玩中：通關後就能分享' : lv.name, 2400);
  }

  private async loadDef(def: LevelDef, watch: InputLog | null): Promise<void> {
    this.loading = true;
    try {
      this.sim?.dispose();
      this.stage.clearLevel();
      this.fx.clear();
      await initPhysics();
      this.sim = new Sim(def);
      this.rec = new InputRecorder(def.id);
      this.driver = watch ? new ReplayDriver(watch) : null;
      this.view = new LevelView(this.stage, def);
      this.curr = this.sim.snapshot();
      this.prev = this.curr;
      this.acc = 0;
      this.monitor.reset();
      this.target.set(def.spawn.x, def.spawn.y, def.spawn.z);
      this.rig.reset(this.target, def.spawnYaw);
      document.body.classList.toggle('has-boxes', def.boxes.length > 0);
      this.hud.setLevel(def, this.levelIndex, LEVELS.length);
      this.hud.setGoals(this.custom || watch ? null : (this.daily ? `每日挑戰 #${this.daily.day}　` : '') + this.goalLine(def.id));
      this.hud.update(this.curr, def.maxEchoes);
      $('complete-screen').hidden = true;
      if (this.phase !== 'title') this.phase = 'playing';
      if (this.driver) this.hud.banner(this.watchKind === 'solution' ? '解法回放：看回聲怎麼分工' : '回放中：朋友的通關', 2400);
      else if (this.daily) this.hud.banner(`每日挑戰 #${this.daily.day}：${def.name}`, 2400);
      else if (this.ghostFor(this.levelIndex)) this.hud.banner(`挑戰：${this.challengeSecs()} 秒內到終點`, 2200);
      if (!this.custom) {
        const url = new URL(location.href);
        url.searchParams.set('level', String(this.levelIndex + 1));
        history.replaceState(null, '', url);
      }
    } finally {
      this.loading = false;
    }
  }

  /** "★ 最多 1 個回聲 · ☆ 25 秒內" with earned targets filled in. */
  private goalLine(id: string): string | null {
    const t = targetsFor(id);
    if (!t) return null;
    const s = this.progress.stars(id);
    const echoGoal = t.echoes === 0 ? '不用回聲' : `最多 ${t.echoes} 個回聲`;
    return `${s.echoStar ? '★' : '☆'} ${echoGoal}　${s.timeStar ? '★' : '☆'} ${t.seconds} 秒內`;
  }

  /** Today's level, same for everyone; playable even if not yet unlocked. */
  playDaily(): void {
    if (this.phase === 'editor') return;
    const d = dailyFor(new Date());
    this.levels.close();
    for (const id of ['complete-screen', 'custom-screen', 'challenge-screen']) $(id).hidden = true;
    if (this.phase === 'title') this.start();
    this.phase = 'playing';
    void this.loadLevel(d.levelIndex, null, 'friend', d);
  }

  /** One line for the title card: today's daily and the streak. */
  dailySummary(): string {
    const d = dailyFor(new Date());
    const r = this.dailyLog.get(d.day);
    const streak = this.dailyLog.streak(d.day);
    const def = LEVELS[d.levelIndex]!;
    const head = `今日挑戰 #${d.day}：第 ${def.id} 關「${def.name}」`;
    const done = r ? `，已完成 ${starText(r.stars)}` : '';
    return head + done + (streak > 1 ? `，連續 ${streak} 天` : '');
  }

  openGallery(): void {
    if (this.phase === 'editor') return;
    if (this.phase === 'playing') this.phase = 'menu';
    this.levels.close();
    $('title-screen').hidden = true;
    this.gallery.open();
  }

  private async playFromGallery(code: string): Promise<void> {
    try {
      const lv = await decodeLevel(code);
      if (this.phase === 'title') this.start();
      this.phase = 'playing';
      $('complete-screen').hidden = true;
      await this.playCustom(lv, 'link');
    } catch (err) {
      console.warn('gallery level rejected', err);
      this.hud.banner('這一關的資料壞掉了，換一關試試');
      this.openGallery();
    }
  }

  openCharacters(): void {
    if (this.phase === 'editor') return;
    if (this.phase === 'playing') this.phase = 'menu';
    $('title-screen').hidden = true;
    this.characters.open();
  }

  openLevels(): void {
    if (this.phase === 'playing') this.phase = 'menu';
    (document.getElementById('title-screen') as HTMLElement).hidden = true;
    this.levels.open(this.levelIndex);
  }

  start(): void {
    if (this.phase !== 'title') return;
    this.phase = 'playing';
    this.audio.unlock();
    (document.getElementById('title-screen') as HTMLElement).hidden = true;
    this.hud.show();
    this.hud.banner(this.sim?.level.name ?? LEVELS[this.levelIndex]!.name);
  }

  openEditor(): void {
    if (this.phase === 'editor') return;
    this.beforeEditor = this.phase === 'title' ? 'title' : 'playing';
    this.phase = 'editor';
    this.levels.close();
    for (const id of ['title-screen', 'complete-screen', 'custom-screen', 'challenge-screen']) $(id).hidden = true;
    this.hud.hide();
    this.editor.open();
  }

  /** Remix: open the level being played in the editor as a new draft. */
  remixCustom(): void {
    const lv = this.custom?.lv ?? this.offered;
    this.openEditor();
    if (lv) this.editor.open(lv);
  }

  private closeEditor(): void {
    if (this.beforeEditor === 'title') {
      this.phase = 'title';
      $('title-screen').hidden = false;
    } else {
      this.phase = this.sim?.status === 'complete' ? 'complete' : 'playing';
      if (this.phase === 'complete') $('complete-screen').hidden = false;
      this.hud.show();
    }
  }

  frame = (now: number): void => {
    const dt = Math.min(MAX_FRAME, (now - this.last) / 1000);
    this.last = now;
    this.time += dt;

    if (this.phase === 'editor') {
      this.input.takeCommands(); // typing in the editor must not queue game commands
      requestAnimationFrame(this.frame);
      return; // the editor covers the view; skip rendering to save battery
    }
    if (this.sim && !this.loading) {
      if (this.phase === 'playing') {
        if (this.monitor.tick(dt) && this.stage.downgrade()) {
          try {
            localStorage.setItem(TIER_KEY, String(this.stage.tier));
          } catch {
            /* not remembered; the monitor will find the same tier next time */
          }
          this.hud.banner('畫面不夠流暢，已自動降低畫質', 2600);
        }
        this.acc += dt;
        while (this.acc >= DT) {
          this.handleCommands(this.input.takeCommands());
          if (this.loading || this.phase !== 'playing') break;
          if (this.driver) {
            this.input.frame(this.rig.yaw); // keep input state fresh; the replay ignores it
            if (!this.driver.step(this.sim)) {
              this.onReplayEnd();
              break;
            }
          } else {
            this.sim.step(this.rec.frame(this.input.frame(this.rig.yaw)));
          }
          this.prev = this.curr;
          this.curr = this.sim.snapshot();
          this.handleEvents(this.sim.drainEvents());
          this.acc -= DT;
        }
      } else {
        this.handleCommands(this.input.takeCommands());
      }
      if (!this.loading) this.draw(dt);
    }
    this.stage.render();
    requestAnimationFrame(this.frame);
  };

  private draw(dt: number): void {
    const alpha = this.acc / DT;
    this.view.update(this.prev, this.curr, alpha, this.time, dt);
    const p = this.view.player.root.position;
    this.target.copy(p);
    const orbit = this.input.takeOrbit(dt);
    if (this.phase === 'title') orbit.yaw += dt * 0.15; // slow showcase orbit behind the title card
    this.rig.update(dt, this.target, orbit, this.view.cameraBlockers);
    this.stage.followShadow(p.x, p.z);
    this.hud.update(this.curr, this.sim.level.maxEchoes);
    this.hud.setSolution(this.solutionAvailable);
    this.view.setGhost(this.ghostPose(alpha), this.time);

    // Ambient particles: echo trails and goal sparkles.
    if (++this.trailTick % 3 === 0) {
      for (const e of this.curr.echoes) {
        if (e.playing && e.speed > 0.5) {
          this.fx.emit(PALETTE.echo, e.x + (Math.random() - 0.5) * 0.3, e.y + 0.3 + Math.random() * 0.8, e.z + (Math.random() - 0.5) * 0.3, 0, 0.3, 0, 0.7, 0.8);
        }
      }
      const g = this.view.goalPosition();
      const a = Math.random() * Math.PI * 2;
      this.fx.emit(0xffd27a, g.x + Math.cos(a) * 0.95, g.y + Math.sin(a) * 0.95, g.z, 0, 0.5, 0, 1.2, 0.7);
    }
    if (this.curr.recording && this.trailTick % 2 === 0) {
      const pl = this.curr.player;
      this.fx.emit(0xff5d7a, pl.x + (Math.random() - 0.5) * 0.4, pl.y + 0.2, pl.z + (Math.random() - 0.5) * 0.4, 0, 0.8, 0, 0.6, 0.7);
    }
    this.fx.update(dt);
  }

  private handleCommands(cmds: Command[]): void {
    for (const c of cmds) {
      if (c === 'levels') {
        if (this.levels.isOpen) this.levels.close();
        else this.openLevels();
        continue;
      }
      if (this.levels.isOpen || this.characters.isOpen || this.gallery.isOpen || !$('challenge-screen').hidden || !$('custom-screen').hidden) continue;
      if (this.phase === 'title') {
        this.start();
        continue;
      }
      if (typeof c === 'object') {
        if (c.level < LEVELS.length) void this.loadLevel(c.level);
        continue;
      }
      switch (c) {
        case 'record':
        case 'rewind':
        case 'deleteEcho':
          this.act(c);
          break;
        case 'restartLevel':
          if (this.custom) void this.playCustom(this.custom.lv, this.custom.source);
          else void this.loadLevel(this.levelIndex, null, 'friend', this.daily);
          break;
        case 'next':
          this.next();
          break;
        case 'mute':
          this.hud.banner(this.audio.toggleMute() ? '已靜音' : '音效開啟');
          break;
      }
    }
    // Commands change the world immediately: refresh the snapshot so the view does not lag.
    if (cmds.length && this.sim && !this.loading) {
      this.handleEvents(this.sim.drainEvents());
      this.curr = this.sim.snapshot();
    }
  }

  private handleEvents(events: SimEvent[]): void {
    for (const e of events) {
      const at = e.at;
      switch (e.type) {
        case 'jump':
          this.audio.play('jump');
          break;
        case 'bounce':
          this.audio.play('bounce');
          if (at) {
            this.view.bouncePad(at.x, at.z);
            this.fx.burst(0x5df2a0, at.x, at.y + 0.3, at.z, 22, 4, 0.7);
          }
          break;
        case 'land':
          this.audio.play('land');
          if (at) this.fx.burst(0xfff1d6, at.x, at.y + 0.05, at.z, 8, 2.2, 0.4, 0.8);
          break;
        case 'recordStart':
          this.audio.play('recordStart');
          this.hud.banner('● 錄製開始：8 秒');
          break;
        case 'recordEnd':
          this.audio.play('recordEnd');
          this.hud.banner('回聲誕生了');
          break;
        case 'recordCancel':
          this.hud.banner('錄製取消');
          break;
        case 'rewind':
          this.struggles++;
          this.audio.play('rewind');
          this.hud.flash();
          this.prev = this.curr = this.sim.snapshot();
          this.rig.kick(0.12);
          for (const ec of this.curr.echoes) this.fx.burst(PALETTE.echo, ec.x, ec.y + 0.8, ec.z, 18, 3);
          break;
        case 'echoFull':
          this.audio.play('deny');
          this.hud.banner('這一關最多 ' + this.sim.level.maxEchoes + ' 個回聲，按 X 刪除');
          break;
        case 'echoDelete':
          this.hud.banner('已刪除上一個回聲');
          break;
        case 'platePress':
          this.audio.play('plateOn');
          if (at) this.fx.burst(PALETTE.links[this.sim.level.plates[e.index ?? 0]!.link % 4]!, at.x, at.y + 0.15, at.z, 12, 2.5, 0.6);
          break;
        case 'plateRelease':
          this.audio.play('plateOff');
          break;
        case 'fanOn':
          this.audio.play('fanOn');
          if (at) this.fx.burst(PALETTE.links[this.sim.level.fans[e.index ?? 0]!.link % 4]!, at.x, at.y + 0.3, at.z, 16, 4, 0.8);
          break;
        case 'teleport':
          this.audio.play('teleport');
          if (at) this.fx.burst(PALETTE.links[this.sim.level.portals[e.index ?? 0]!.link % 4]!, at.x, at.y + 0.6, at.z, 24, 4, 0.8);
          this.rig.kick(0.08);
          break;
        case 'crumble':
          this.audio.play('crumble');
          if (at) this.fx.burst(0xd9b98a, at.x, at.y + 0.3, at.z, 10, 1.6, 0.6);
          break;
        case 'fanOff':
          this.audio.play('fanOff');
          break;
        case 'doorOpen':
        case 'doorClose':
          this.audio.play('door');
          break;
        case 'fall':
          this.hud.banner('掉下去了，回到起點');
          break;
        case 'grab':
          this.audio.play('plateOn');
          if (at) this.fx.burst(0xc98f4f, at.x, at.y, at.z, 8, 1.6, 0.4);
          break;
        case 'drop':
          this.audio.play('land');
          break;
        case 'grabDeny':
          this.audio.play('deny');
          this.hud.banner(this.curr.player.held !== undefined && this.curr.player.held >= 0 ? '前面放不下' : '附近沒有箱子');
          break;
        case 'complete':
          this.onComplete();
          break;
      }
    }
  }

  /** Applies a session action to the live sim and logs it for sharing. Ignored while watching. */
  private act(a: ReplayAction): void {
    if (this.phase !== 'playing' || this.driver) return;
    this.rec.action(a);
    applyAction(this.sim, a);
  }

  private ghostFor(index: number): ActorPose[] | null {
    const c = this.challenge;
    return c && c.levelIndex === index && !this.driver && !this.custom ? c.result.ghost : null;
  }

  private challengeSecs(): string {
    return ((this.challenge?.result.ticks ?? 0) / 60).toFixed(1);
  }

  /** Ghost pose for the current loop tick; it waits at the goal once it has arrived. */
  private ghostPose(alpha: number): ActorPose | null {
    const g = this.ghostFor(this.levelIndex);
    if (!g || g.length === 0) return null;
    const at = (t: number) => g[Math.min(g.length - 1, Math.max(0, t))]!;
    const a = this.prev.epoch === this.curr.epoch ? alpha : 1;
    const p = at(this.prev.tick);
    const c = at(this.curr.tick);
    return {
      x: p.x + (c.x - p.x) * a,
      y: p.y + (c.y - p.y) * a,
      z: p.z + (c.z - p.z) * a,
      yaw: c.yaw,
      speed: c.speed,
      grounded: c.grounded,
    };
  }

  /**
   * The solution button shows once the player has a reason to want it: the level is already
   * cleared, or they have reset / fallen 3 times, or spent 2 minutes on it. Showing it from the
   * first second would turn a puzzle game into a video.
   */
  get solutionAvailable(): boolean {
    if (this.custom || this.driver || this.phase !== 'playing') return false;
    const id = LEVELS[this.levelIndex]!.id;
    return this.progress.best(id) !== undefined || this.struggles >= 3 || performance.now() - this.levelStartedAt > 120_000;
  }

  async watchSolution(): Promise<void> {
    if (!this.solutionAvailable) return;
    try {
      const { default: solutions } = (await import('../sim/solutions.json')) as { default: Record<string, string> };
      const code = solutions[LEVELS[this.levelIndex]!.id];
      if (!code) throw new Error('no solution');
      await this.loadLevel(this.levelIndex, await decodeReplay(code), 'solution');
    } catch (err) {
      console.warn(err);
      this.hud.banner('這一關的解法暫時無法載入');
    }
  }

  /** Replay ran out of input without reaching the goal (should not happen for verified links). */
  private onReplayEnd(): void {
    this.phase = 'complete';
    this.showComplete('回放', this.sim.level.name, '回放結束。', '換我挑戰', () => this.acceptChallenge(), false);
  }

  private showComplete(kicker: string, title: string, stats: string, nextLabel: string, next: () => void, share: boolean): void {
    $('complete-kicker').textContent = kicker;
    $('complete-title').textContent = title;
    $('complete-stats').textContent = stats;
    $('next-btn').textContent = nextLabel;
    $('share-btn').hidden = !share;
    $('complete-stars').hidden = true;
    $('complete-goals').hidden = true;
    $('share-btn').textContent = '分享挑戰連結';
    $('share-url').hidden = true;
    this.nextAction = next;
    this.shareAction = () => void this.share();
    $('complete-screen').hidden = false;
    document.exitPointerLock?.();
  }

  /** A verified friend's clear from a share link: show the challenge card. */
  offerChallenge(log: InputLog, result: ReplayResult, levelIndex: number): void {
    const def = LEVELS[levelIndex]!;
    this.challenge = { log, result, levelIndex };
    $('title-screen').hidden = true;
    $('challenge-title').textContent = `挑戰：${def.name}`;
    $('challenge-text').textContent = `朋友用了 ${(result.ticks / 60).toFixed(1)} 秒、${result.echoes} 個回聲通過第 ${def.id} 關「${def.name}」。你能更快嗎？`;
    $('challenge-screen').hidden = false;
  }

  acceptChallenge(): void {
    const c = this.challenge;
    if (!c) return;
    $('challenge-screen').hidden = true;
    this.start();
    this.phase = 'playing';
    void this.loadLevel(c.levelIndex);
  }

  watchChallenge(): void {
    const c = this.challenge;
    if (!c) return;
    $('challenge-screen').hidden = true;
    this.start();
    this.phase = 'playing';
    void this.loadLevel(c.levelIndex, c.log);
  }

  /**
   * Encodes this session as a link and hands it to the share sheet or the clipboard.
   * Falls back to showing the link in a text box when neither is allowed.
   */
  async share(customText?: string): Promise<void> {
    if (!this.rec.shareable) {
      this.hud.banner('這一輪太長了，無法做成連結');
      return;
    }
    const code = await encodeReplay(this.rec.snapshot());
    const url = `${location.origin}${location.pathname}?level=${this.levelIndex + 1}#r=${code}`;
    const def = this.sim.level;
    const text = customText ?? `我用 ${(this.curr.tick / 60).toFixed(1)} 秒通過了回聲島「${def.name}」，來挑戰我！`;
    try {
      if (this.input.isTouch && navigator.share) {
        await navigator.share({ title: '回聲島挑戰', text, url });
        return;
      }
      // Desktop: text and link together, so a paste into a chat carries both.
      await navigator.clipboard.writeText(customText ? `${text}\n${url}` : url);
      this.hud.banner(customText ? '成績和挑戰連結已複製，貼給朋友吧' : '挑戰連結已複製，貼給朋友吧');
    } catch {
      const box = $('share-url') as HTMLInputElement;
      box.value = url;
      box.hidden = false;
      box.select();
    }
  }

  private onComplete(): void {
    this.phase = 'complete';
    this.audio.play('complete');
    const g = this.view.goalPosition();
    this.fx.burst(0xffd27a, g.x, g.y, g.z, 60, 6, 1.4, 1.2);
    this.fx.burst(PALETTE.echo, g.x, g.y, g.z, 30, 4, 1.2, 1);
    const def = this.sim.level;
    const secs = this.curr.tick / 60;
    if (this.custom) {
      this.onCustomComplete(secs);
      return;
    }
    if (this.driver && this.watchKind === 'solution') {
      window.setTimeout(
        () => this.showComplete('解法', def.name, `這是一種解法：${this.curr.echoes.length} 個回聲、最後一輪 ${secs.toFixed(1)} 秒。換你試試看？`, '換我試試', () => void this.loadLevel(this.levelIndex), false),
        900,
      );
      return;
    }
    if (this.driver) {
      window.setTimeout(
        () =>
          this.showComplete(
            '回放結束',
            def.name,
            `朋友最後一輪用了 ${secs.toFixed(1)} 秒、${this.curr.echoes.length} 個回聲。看懂了嗎？`,
            '換我挑戰',
            () => this.acceptChallenge(),
            false,
          ),
        900,
      );
      return;
    }
    if (this.daily) {
      this.onDailyComplete(this.daily, secs);
      return;
    }
    const before = this.progress.stars(def.id);
    const rec = this.progress.record(def.id, secs, this.curr.echoes.length);
    const after = this.progress.stars(def.id);
    const t = targetsFor(def.id);
    const run = {
      echo: t !== null && this.curr.echoes.length <= t.echoes,
      time: t !== null && Math.round(secs * 10) / 10 <= t.seconds,
    };
    const vs = this.ghostFor(this.levelIndex) ? this.challenge!.result.ticks / 60 : null;
    const nextDef = LEVELS[this.levelIndex + 1];
    const last = nextDef === undefined;
    const islandDone = last || nextDef.island !== def.island;
    const used = this.curr.echoes.length;
    window.setTimeout(() => {
      const best = rec.improved ? '新紀錄！' : `最佳 ${rec.best.toFixed(1)} 秒`;
      let stats = last
        ? `你走完了全部 ${LEVELS.length} 關！最後一輪 ${secs.toFixed(1)} 秒（${best}）。更多島嶼正在路上。`
        : `用了 ${used} 個回聲，最後一輪 ${secs.toFixed(1)} 秒（${best}）。`;
      let kicker = islandDone ? '島嶼完成' : '通關';
      if (vs !== null) {
        const d = Math.abs(secs - vs).toFixed(1);
        kicker = secs < vs ? '挑戰成功' : secs === vs ? '平手' : '差一點';
        stats = `你 ${secs.toFixed(1)} 秒，朋友 ${vs.toFixed(1)} 秒。${secs < vs ? `快了 ${d} 秒！` : secs === vs ? '分毫不差！' : `慢了 ${d} 秒，再試一次？`}`;
      }
      this.showComplete(kicker, def.name, stats, last ? '從頭再玩' : islandDone ? '前往下一座島' : '下一關', () => void this.loadLevel(this.levelIndex + 1), true);
      if (t) {
        // This run's stars, so a slow retry does not look like it earned the star from last time.
        const got = 1 + (run.echo ? 1 : 0) + (run.time ? 1 : 0);
        const el = $('complete-stars');
        el.replaceChildren(document.createTextNode('★'.repeat(got)), Object.assign(document.createElement('span'), { className: 'miss', textContent: '★'.repeat(3 - got) }));
        el.hidden = false;
        const gained = after.count - before.count;
        $('complete-goals').textContent =
          `${run.echo ? '✓' : '✗'} 最多 ${t.echoes} 個回聲（你用了 ${used} 個）　${run.time ? '✓' : '✗'} ${t.seconds} 秒內` +
          (gained > 0 ? `　·　這關新拿到 ${gained} 顆星，目前 ${starText(after.count)}` : `　·　這關最佳 ${starText(after.count)}`);
        $('complete-goals').hidden = false;
        this.hud.setGoals(this.goalLine(def.id));
      }
    }, 900);
  }

  /**
   * Daily clears go to the daily log, not to level progress: the daily can be a level the player
   * has not unlocked, and clearing it there must not skip the islands before it.
   */
  private onDailyComplete(d: Daily, secs: number): void {
    const def = this.sim.level;
    const used = this.curr.echoes.length;
    const t = targetsFor(def.id);
    const stars = 1 + (t && used <= t.echoes ? 1 : 0) + (t && Math.round(secs * 10) / 10 <= t.seconds ? 1 : 0);
    const result = { secs, echoes: used, stars };
    const improved = this.dailyLog.record(d.day, result);
    const best = this.dailyLog.get(d.day)!;
    const streak = this.dailyLog.streak(d.day);
    window.setTimeout(() => {
      const stats = `${used} 個回聲、${secs.toFixed(1)} 秒。${improved ? '' : `今天最佳 ${starText(best.stars)} ${best.secs.toFixed(1)} 秒。`}${streak > 1 ? `連續 ${streak} 天！` : '明天會換一關。'}`;
      this.showComplete(`每日挑戰 #${d.day}`, def.name, stats, '再挑戰一次', () => this.playDaily(), true);
      const el = $('complete-stars');
      el.replaceChildren(document.createTextNode('★'.repeat(stars)), Object.assign(document.createElement('span'), { className: 'miss', textContent: '★'.repeat(3 - stars) }));
      el.hidden = false;
      if (t) {
        $('complete-goals').textContent = `${t && used <= t.echoes ? '✓' : '✗'} 最多 ${t.echoes} 個回聲　${Math.round(secs * 10) / 10 <= t.seconds ? '✓' : '✗'} ${t.seconds} 秒內`;
        $('complete-goals').hidden = false;
      }
      $('share-btn').textContent = '分享成績';
      const text = shareText(d, def.id, best, streak);
      this.shareAction = () => void this.share(text);
    }, 900);
  }

  private onCustomComplete(secs: number): void {
    const { lv, source } = this.custom!;
    const used = this.curr.echoes.length;
    window.setTimeout(() => {
      if (source === 'editor') {
        this.editor.markCleared(lv);
        this.showComplete('試玩通關', lv.name, `用了 ${used} 個回聲、${secs.toFixed(1)} 秒。這一關確定過得了，現在可以分享了！`, '回編輯器', () => this.openEditor(), true);
        $('share-btn').textContent = '分享這一關';
        this.shareAction = () => {
          this.openEditor();
          void this.editor.share();
        };
      } else {
        this.showComplete('自訂關卡通關', lv.name, `用了 ${used} 個回聲、${secs.toFixed(1)} 秒。`, '再玩一次', () => void this.playCustom(lv, 'link'), true);
        $('share-btn').textContent = '改編這一關';
        this.shareAction = () => this.remixCustom();
      }
    }, 900);
  }

  /** A friend's level link: show its card; play or open the editor from there. */
  offerCustom(lv: CustomLevel): void {
    this.offered = lv;
    $('title-screen').hidden = true;
    $('custom-title').textContent = lv.name || '自訂關卡';
    $('custom-text').textContent = `${lv.hint ? lv.hint + ' ' : ''}最多 ${lv.echoes} 個回聲。`;
    $('custom-screen').hidden = false;
  }

  playOffered(): void {
    const lv = this.offered;
    if (!lv) return;
    $('custom-screen').hidden = true;
    this.start();
    this.phase = 'playing';
    void this.playCustom(lv, 'link');
  }

  shareClicked(): void {
    this.shareAction();
  }

  next(): void {
    if (this.phase === 'complete') this.nextAction();
  }

  debugState() {
    return {
      phase: this.phase,
      level: this.levelIndex,
      snapshot: this.curr,
      backend: this.stage.backend,
      watching: this.driver !== null,
      challenge: this.challenge ? { level: this.challenge.levelIndex, ticks: this.challenge.result.ticks } : null,
      custom: this.custom ? this.custom.source : null,
      daily: this.daily?.day ?? null,
    };
  }
}
