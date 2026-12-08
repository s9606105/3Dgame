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
  applyRelay,
  decodeReplay,
  encodeReplay,
} from '../sim/replay';
import { DT, Sim, initPhysics } from '../sim/sim';
import type { ActorPose, SimEvent, Snapshot } from '../sim/types';
import { setCharacter } from '../render/characters';
import { CharacterSelect } from '../ui/character-select';
import { Editor } from '../ui/editor';
import { playFeedback } from './feedback';
import type { GalleryScreen } from '../ui/gallery-screen';
import type { BoardScreen } from '../ui/board-screen';
import { scoreSubmitUrl, solutionSecs, submissionRef, vsSolutionText } from './leaderboard';
import { SubmitScreen } from '../ui/submit-screen';
import { Coach } from './coach';
import { PlaytestLog } from './playtest';
import type { PlaytestScreen } from '../ui/playtest-screen';
import { Hud } from '../ui/hud';
import { LevelSelect } from '../ui/level-select';
import { Progress } from '../ui/progress';
import { runGoalsText, scoreRun, starText, targetsFor } from '../sim/stars';
import { ResultCard } from '../ui/result-card';
import { type Daily, DailyLog, dailyFor, pickGalleryDaily, shareText } from './daily';
import { loadGallery } from './gallery';
import { levelHint, levelName, t } from '../i18n/i18n';

export const TIER_KEY = 'echo-isles-quality-tier';
const MAX_FRAME = 0.25; // seconds; avoids a spiral of death after a background tab

/**
 * Screen state. The sim only steps in 'playing'.
 *   title    → playing (start / pick a level / daily / gallery play)
 *   playing ⇄ menu     (levels, characters, gallery sheets: see enterMenu / leaveMenu)
 *   playing  → complete (goal reached or replay ended) → playing (next / retry)
 *   any      → editor   → back to where it came from (beforeEditor)
 */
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
  private coach!: Coach;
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
  private readonly card = new ResultCard();
  private readonly submitScreen = new SubmitScreen();
  /** Set while playing a player-made level: from the editor (test run) or from a friend's link. */
  private custom: { lv: CustomLevel; source: 'editor' | 'link' } | null = null;
  /** Where to go back to when the editor closes. */
  private beforeEditor: Phase = 'title';
  /** A level from a link, waiting on its intro card. */
  private offered: CustomLevel | null = null;
  /** A relay link waiting on its card. */
  private relay: { log: InputLog; levelIndex: number } | null = null;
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
    private readonly board: BoardScreen,
    private readonly playtest: PlaytestLog,
    private readonly playtestScreen: PlaytestScreen,
  ) {
    board.onClose = () => this.leaveMenu();
    playtestScreen.onClose = () => this.leaveMenu();
    document.addEventListener('visibilitychange', () => document.hidden && playtest.flushTime());
    window.addEventListener('pagehide', () => playtest.end());
    gallery.onPlay = (code) => void this.playFromGallery(code);
    gallery.onMake = () => {
      if (this.phase === 'menu') this.phase = 'playing';
      this.openEditor();
    };
    gallery.onClose = () => this.leaveMenu();
    characters.onPick = (id) => {
      setCharacter(id);
      this.view.refreshCharacter();
    };
    characters.onClose = () => this.leaveMenu();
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
    levels.onClose = () => this.leaveMenu();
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
    if (watch) this.playtest.end();
    else this.playtest.begin(LEVELS[next]!.id);
    await this.loadDef(LEVELS[this.levelIndex]!, watch);
  }

  /** Plays a player-made level. Its def is rebuilt from the grid each time. */
  async playCustom(lv: CustomLevel, source: 'editor' | 'link', daily: Daily | null = null): Promise<void> {
    if (this.loading) return;
    this.custom = { lv, source };
    this.daily = daily;
    this.playtest.end();
    await this.loadDef(compile(lv), null);
    this.hud.banner(daily ? t('每日挑戰 #{day}・週六玩家關卡：{name}', { day: daily.day, name: lv.name }) : source === 'editor' ? t('試玩中：通關後就能分享') : lv.name, 2600);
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
      this.coach = new Coach(def);
      this.curr = this.sim.snapshot();
      this.prev = this.curr;
      this.acc = 0;
      this.monitor.reset();
      this.target.set(def.spawn.x, def.spawn.y, def.spawn.z);
      this.rig.reset(this.target, def.spawnYaw);
      document.body.classList.toggle('has-boxes', def.boxes.length > 0);
      this.audio.setIsland(def.island);
      this.hud.setLevel(def, this.levelIndex, LEVELS.length);
      this.hud.setGoals(this.custom || watch ? null : (this.daily ? t('每日挑戰 #{day}　', { day: this.daily.day }) : '') + this.goalLine(def.id));
      this.hud.update(this.curr, def.maxEchoes);
      this.card.hide();
      if (this.phase !== 'title') this.phase = 'playing';
      if (this.driver) this.hud.banner(this.watchKind === 'solution' ? t('解法回放：看回聲怎麼分工') : t('回放中：朋友的通關'), 2400);
      else if (this.daily) this.hud.banner(t('每日挑戰 #{day}：{name}', { day: this.daily.day, name: levelName(def) }), 2400);
      else if (this.ghostFor(this.levelIndex)) this.hud.banner(t('挑戰：{s} 秒內到終點', { s: this.challengeSecs() }), 2200);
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
    const tg = targetsFor(id);
    if (!tg) return null;
    const s = this.progress.stars(id);
    const echoGoal = tg.echoes === 0 ? t('不用回聲') : t('最多 {n} 個回聲', { n: tg.echoes });
    return `${s.echoStar ? '★' : '☆'} ${echoGoal}　${s.timeStar ? '★' : '☆'} ${t('{s} 秒內', { s: tg.seconds })}`;
  }

  /** Today's level, same for everyone; playable even if not yet unlocked. */
  playDaily(): void {
    if (this.phase === 'editor') return;
    const d = dailyFor(new Date());
    for (const m of [this.levels, this.characters, this.gallery, this.board, this.playtestScreen]) if (m.isOpen) m.close();
    for (const id of ['complete-screen', 'custom-screen', 'challenge-screen', 'relay-screen']) $(id).hidden = true;
    if (this.phase === 'title') this.start();
    this.phase = 'playing';
    if (d.gallery) void this.playGalleryDaily(d);
    else void this.loadLevel(d.levelIndex, null, 'friend', d);
  }

  /** Saturday: a player level. Unreachable gallery or a broken level → the built-in daily. */
  private async playGalleryDaily(d: Daily): Promise<void> {
    const g = await loadGallery();
    const all = [...g.curated, ...g.live].map((e) => ({ ...e, n: e.number ?? 0, created: e.created ?? 0 }));
    const pick = pickGalleryDaily(all, d);
    try {
      if (!pick) throw new Error('empty gallery');
      await this.playCustom(await decodeLevel(pick.code), 'link', d);
    } catch {
      await this.loadLevel(d.levelIndex, null, 'friend', { ...d, gallery: false });
    }
  }

  /** One line for the title card: today's daily and the streak. */
  dailySummary(): string {
    const d = dailyFor(new Date());
    const r = this.dailyLog.get(d.day);
    const streak = this.dailyLog.streak(d.day);
    const def = LEVELS[d.levelIndex]!;
    const head = d.gallery ? t('今日挑戰 #{day}：週六玩家關卡', { day: d.day }) : t('今日挑戰 #{day}：第 {id} 關「{name}」', { day: d.day, id: def.id, name: levelName(def) });
    const done = r ? t('，已完成 {stars}', { stars: starText(r.stars) }) : '';
    return head + done + (streak > 1 ? t('，連續 {n} 天', { n: streak }) : '');
  }

  // ------------------------------------------------------------------ menus
  //
  // Phase rules for every menu sheet (levels, characters, gallery, leaderboard):
  //   title   → menu stays 'title' with the title card hidden; closing shows the card again.
  //   playing → 'menu' (the sim pauses); closing resumes 'playing', or 'complete' if it was won.
  //   editor  → menus are not reachable.

  /** True while any menu sheet covers the game; game commands are ignored then. */
  private get menuOpen(): boolean {
    return this.levels.isOpen || this.characters.isOpen || this.gallery.isOpen || this.board.isOpen || this.playtestScreen.isOpen;
  }

  private enterMenu(open: () => void): void {
    if (this.phase === 'editor') return;
    // Close a sheet that is already up first: its onClose may resume play, which we then pause.
    for (const m of [this.levels, this.characters, this.gallery, this.board, this.playtestScreen]) if (m.isOpen) m.close();
    if (this.phase === 'playing') this.phase = 'menu';
    $('title-screen').hidden = true;
    open();
  }

  private leaveMenu(): void {
    if (this.menuOpen) return; // switching straight to another sheet
    if (this.phase === 'title') $('title-screen').hidden = false;
    if (this.phase === 'menu') this.phase = this.sim.status === 'complete' ? 'complete' : 'playing';
  }

  openPlaytest(): void {
    this.enterMenu(() => this.playtestScreen.open());
  }

  openBoard(): void {
    const id = this.custom ? LEVELS[0]!.id : this.sim.level.id;
    this.enterMenu(() => this.board.open(id));
  }

  /** 上榜: the clear card's replay link goes into a prefilled issue; a workflow verifies it. */
  async submitRun(): Promise<void> {
    if (!this.rec.shareable) {
      this.hud.banner(t('這一輪太長了，無法上榜'));
      return;
    }
    const def = this.sim.level;
    const secs = this.curr.tick / 60;
    const code = await encodeReplay(this.rec.snapshot());
    const replay = `https://s9606105.github.io/3Dgame/?level=${this.levelIndex + 1}#r=${code}`;
    const ref = submissionRef(code);
    const url = scoreSubmitUrl(def.id, levelName(def), replay, secs, ref);
    // GitHub's issue form accepts long URLs, but browsers cap around 8 KB on some platforms.
    if (url.length > 8000) {
      this.hud.banner(t('這段重播太長，無法直接上榜，請縮短錄製次數再試'));
      return;
    }
    this.submitScreen.open({ ref, levelId: def.id, secs, url });
  }

  openGallery(): void {
    this.enterMenu(() => this.gallery.open());
  }

  private async playFromGallery(code: string): Promise<void> {
    try {
      const lv = await decodeLevel(code);
      if (this.phase === 'title') this.start();
      this.phase = 'playing';
      this.card.hide();
      await this.playCustom(lv, 'link');
    } catch (err) {
      console.warn('gallery level rejected', err);
      this.hud.banner(t('這一關的資料壞掉了，換一關試試'));
      this.openGallery();
    }
  }

  openCharacters(): void {
    this.enterMenu(() => this.characters.open());
  }

  openLevels(): void {
    this.enterMenu(() => this.levels.open(this.levelIndex));
  }

  start(): void {
    if (this.phase !== 'title') return;
    this.phase = 'playing';
    this.audio.unlock();
    (document.getElementById('title-screen') as HTMLElement).hidden = true;
    this.hud.show();
    this.hud.banner(levelName(this.sim?.level ?? LEVELS[this.levelIndex]!));
  }

  openEditor(): void {
    if (this.phase === 'editor') return;
    this.beforeEditor = this.phase === 'title' ? 'title' : 'playing';
    this.phase = 'editor';
    this.levels.close();
    for (const id of ['title-screen', 'complete-screen', 'custom-screen', 'challenge-screen', 'relay-screen']) $(id).hidden = true;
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
      this.audio.setMusicState({ recording: false, echoes: 0, muffled: true });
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
          this.hud.banner(t('畫面不夠流暢，已自動降低畫質'), 2600);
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
      {
        this.audio.setMusicState({
          recording: this.curr.recording !== null,
          echoes: this.curr.echoes.length,
          muffled: this.phase !== 'playing',
        });
      }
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
    const tip = this.custom || this.driver ? null : this.coach.next(this.curr, this.input.isTouch);
    this.hud.setHint(tip ?? levelHint(this.sim.level), tip !== null);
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
      if (this.menuOpen || !$('challenge-screen').hidden || !$('relay-screen').hidden || !$('custom-screen').hidden) continue;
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
          if (this.custom) void this.playCustom(this.custom.lv, this.custom.source, this.daily);
          else void this.loadLevel(this.levelIndex, null, 'friend', this.daily);
          break;
        case 'next':
          this.next();
          break;
        case 'mute':
          this.hud.banner(this.audio.toggleMute() ? t('已靜音') : t('音效開啟'));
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
      if (e.type === 'rewind') {
        this.struggles++;
        this.prev = this.curr = this.sim.snapshot();
        this.audio.play('rewind');
        this.hud.flash();
        this.rig.kick(0.12);
        for (const ec of this.curr.echoes) this.fx.burst(PALETTE.echo, ec.x, ec.y + 0.8, ec.z, 18, 3);
      } else if (e.type === 'complete') {
        if (!this.driver && !this.custom) this.playtest.clear(this.sim.level.id);
        this.onComplete();
      } else {
        if (e.type === 'fall' && !this.driver && !this.custom) this.playtest.count(this.sim.level.id, 'falls');
        playFeedback(e, { audio: this.audio, hud: this.hud, fx: this.fx, view: this.view, rig: this.rig, level: this.sim.level, held: this.curr.player.held ?? -1 });
      }
    }
  }

  /** Applies a session action to the live sim and logs it for sharing. Ignored while watching. */
  private act(a: ReplayAction): void {
    if (this.phase !== 'playing' || this.driver) return;
    if (!this.custom) {
      const id = this.sim.level.id;
      if (a === 'rewind') this.playtest.count(id, 'rewinds');
      else if (a === 'deleteEcho') this.playtest.count(id, 'deletes');
      else if (!this.sim.isRecording) this.playtest.count(id, 'records');
    }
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
      this.playtest.count(LEVELS[this.levelIndex]!.id, 'solutions');
      await this.loadLevel(this.levelIndex, await decodeReplay(code), 'solution');
    } catch (err) {
      console.warn(err);
      this.hud.banner(t('這一關的解法暫時無法載入'));
    }
  }

  /** Replay ran out of input without reaching the goal (should not happen for verified links). */
  private onReplayEnd(): void {
    this.phase = 'complete';
    this.card.show({ kicker: t('回放'), title: levelName(this.sim.level), stats: t('回放結束。'), nextLabel: t('換我挑戰'), next: () => this.acceptChallenge() });
  }

  /** The usual share button: this run as a challenge link. */
  private readonly shareRun = { label: t('分享挑戰連結'), action: () => void this.share() };

  /** A verified friend's clear from a share link: show the challenge card. */
  offerChallenge(log: InputLog, result: ReplayResult, levelIndex: number): void {
    const def = LEVELS[levelIndex]!;
    this.challenge = { log, result, levelIndex };
    $('title-screen').hidden = true;
    $('challenge-title').textContent = t('挑戰：{name}', { name: levelName(def) });
    $('challenge-text').textContent = t('朋友用了 {s} 秒、{e} 個回聲通過第 {id} 關「{name}」。你能更快嗎？', { s: (result.ticks / 60).toFixed(1), e: result.echoes, id: def.id, name: levelName(def) });
    $('challenge-screen').hidden = false;
  }

  /** A friend's relay link (already checked by links.ts): show its card. */
  offerRelay(log: InputLog, levelIndex: number, echoes: number): void {
    const def = LEVELS[levelIndex]!;
    this.relay = { log, levelIndex };
    $('title-screen').hidden = true;
    $('relay-title').textContent = t('接力：{name}', { name: levelName(def) });
    $('relay-text').textContent = t('朋友在第 {id} 關留下了 {n} 個回聲（這關最多 {max} 個）。接下去，把這一關完成！', { id: def.id, n: echoes, max: def.maxEchoes });
    $('relay-screen').hidden = false;
  }

  async acceptRelay(): Promise<void> {
    const r = this.relay;
    if (!r) return;
    $('relay-screen').hidden = true;
    this.start();
    this.phase = 'playing';
    await this.loadLevel(r.levelIndex);
    // Continue the friend's session: same inputs, then our own on top, so a clear made from a
    // relay still replays (and verifies on the leaderboard) from a fresh sim.
    const extra = applyRelay(this.sim, r.log);
    this.rec = InputRecorder.from(r.log);
    for (const a of extra) this.rec.action(a);
    this.curr = this.sim.snapshot();
    this.prev = this.curr;
    this.acc = 0;
    this.sim.drainEvents();
    this.hud.update(this.curr, this.sim.level.maxEchoes);
    this.hud.banner(t('接棒！場上有 {n} 個朋友的回聲', { n: this.curr.echoes.length }), 2600);
  }

  /** 接力: pass this session's echoes on as a link. */
  async shareRelay(): Promise<void> {
    if (this.phase !== 'playing' && this.phase !== 'complete' && this.phase !== 'menu') return;
    if (this.custom || this.driver) {
      this.hud.banner(this.driver ? t('回放中不能接力') : t('自訂關卡暫時不能接力'));
      return;
    }
    if (this.sim.isRecording) {
      this.hud.banner(t('先按 R 結束錄製，再傳給朋友'));
      return;
    }
    if (this.sim.echoCount < 1) {
      this.hud.banner(t('先錄至少一個回聲，才有東西可以接力'));
      return;
    }
    if (!this.rec.shareable) {
      this.hud.banner(t('這一輪太長了，無法做成連結'));
      return;
    }
    const code = await encodeReplay(this.rec.snapshot());
    const def = this.sim.level;
    const url = `${location.origin}${location.pathname}?level=${this.levelIndex + 1}#R=${code}`;
    await this.shareLink(t('我在回聲島第 {id} 關「{name}」留下了 {n} 個回聲，換你接棒完成它！', { id: def.id, name: levelName(def), n: this.sim.echoCount }), url);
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
      this.hud.banner(t('這一輪太長了，無法做成連結'));
      return;
    }
    const code = await encodeReplay(this.rec.snapshot());
    const url = `${location.origin}${location.pathname}?level=${this.levelIndex + 1}#r=${code}`;
    const def = this.sim.level;
    const text = customText ?? t('我用 {s} 秒通過了回聲島「{name}」，來挑戰我！', { s: (this.curr.tick / 60).toFixed(1), name: levelName(def) });
    try {
      if (this.input.isTouch && navigator.share) {
        await navigator.share({ title: t('回聲島挑戰'), text, url });
        return;
      }
      // Desktop: text and link together, so a paste into a chat carries both.
      await navigator.clipboard.writeText(customText ? `${text}\n${url}` : url);
      this.hud.banner(customText ? t('成績和挑戰連結已複製，貼給朋友吧') : t('挑戰連結已複製，貼給朋友吧'));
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
      if (this.daily) this.onDailyComplete(this.daily, secs);
      else this.onCustomComplete(secs);
      return;
    }
    if (this.driver && this.watchKind === 'solution') {
      window.setTimeout(
        () =>
          this.card.show({
            kicker: t('解法'),
            title: levelName(def),
            stats: t('這是一種解法：{n} 個回聲、最後一輪 {s} 秒。換你試試看？', { n: this.curr.echoes.length, s: secs.toFixed(1) }),
            nextLabel: t('換我試試'),
            next: () => void this.loadLevel(this.levelIndex),
          }),
        900,
      );
      return;
    }
    if (this.driver) {
      window.setTimeout(
        () =>
          this.card.show({
            kicker: t('回放結束'),
            title: levelName(def),
            stats: t('朋友最後一輪用了 {s} 秒、{n} 個回聲。看懂了嗎？', { s: secs.toFixed(1), n: this.curr.echoes.length }),
            nextLabel: t('換我挑戰'),
            next: () => this.acceptChallenge(),
          }),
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
    const tg = targetsFor(def.id);
    // This run's stars, so a slow retry does not look like it earned the star from last time.
    const run = scoreRun(tg, this.curr.echoes.length, secs);
    const vs = this.ghostFor(this.levelIndex) ? this.challenge!.result.ticks / 60 : null;
    const nextDef = LEVELS[this.levelIndex + 1];
    const last = nextDef === undefined;
    const islandDone = last || nextDef.island !== def.island;
    const used = this.curr.echoes.length;
    window.setTimeout(() => {
      const best = rec.improved ? t('新紀錄！') : t('最佳 {s} 秒', { s: rec.best.toFixed(1) });
      let stats = last
        ? t('你走完了全部 {n} 關！最後一輪 {s} 秒（{best}）。更多島嶼正在路上。', { n: LEVELS.length, s: secs.toFixed(1), best })
        : t('用了 {n} 個回聲，最後一輪 {s} 秒（{best}）。', { n: used, s: secs.toFixed(1), best });
      // Account-free yardstick: the built-in solution's final run (par.json), local only.
      const sol = solutionSecs(def.id);
      if (sol !== undefined) stats += ' ' + vsSolutionText(secs, sol);
      let kicker = islandDone ? t('島嶼完成') : t('通關');
      if (vs !== null) {
        const d = Math.abs(secs - vs).toFixed(1);
        kicker = secs < vs ? t('挑戰成功') : secs === vs ? t('平手') : t('差一點');
        stats = t('你 {a} 秒，朋友 {b} 秒。', { a: secs.toFixed(1), b: vs.toFixed(1) }) + (secs < vs ? t('快了 {d} 秒！', { d }) : secs === vs ? t('分毫不差！') : t('慢了 {d} 秒，再試一次？', { d }));
      }
      const gained = after.count - before.count;
      this.card.show({
        kicker,
        title: levelName(def),
        stats,
        nextLabel: last ? t('從頭再玩') : islandDone ? t('前往下一座島') : t('下一關'),
        next: () => void this.loadLevel(this.levelIndex + 1),
        share: this.shareRun,
        ...(vs === null ? { submit: () => void this.submitRun() } : {}),
        ...(tg
          ? {
              stars: run.count,
              goals:
                runGoalsText(tg, run, used) +
                (gained > 0 ? t('　·　這關新拿到 {n} 顆星，目前 {stars}', { n: gained, stars: starText(after.count) }) : t('　·　這關最佳 {stars}', { stars: starText(after.count) })),
            }
          : {}),
      });
      this.hud.setGoals(this.goalLine(def.id));
    }, 900);
  }

  /**
   * Daily clears go to the daily log, not to level progress: the daily can be a level the player
   * has not unlocked, and clearing it there must not skip the islands before it.
   */
  private onDailyComplete(d: Daily, secs: number): void {
    const def = this.sim.level;
    const used = this.curr.echoes.length;
    const tg = targetsFor(def.id);
    const run = scoreRun(tg, used, secs);
    const result = { secs, echoes: used, stars: run.count };
    const improved = this.dailyLog.record(d.day, result);
    const best = this.dailyLog.get(d.day)!;
    const streak = this.dailyLog.streak(d.day);
    const player = this.custom ? this.custom.lv.name || t('玩家關卡') : undefined;
    window.setTimeout(() => {
      const bestText = (tg ? `${starText(best.stars)} ` : '') + t('{s} 秒', { s: best.secs.toFixed(1) });
      const stats =
        t('{n} 個回聲、{s} 秒。', { n: used, s: secs.toFixed(1) }) +
        (improved ? '' : t('今天最佳 {best}。', { best: bestText })) +
        (streak > 1 ? t('連續 {n} 天！', { n: streak }) : t('明天會換一關。'));
      const text = shareText(d, def.id, best, streak, player);
      this.card.show({
        kicker: player ? t('每日挑戰 #{day} · 週六玩家關卡', { day: d.day }) : t('每日挑戰 #{day}', { day: d.day }),
        title: player ?? levelName(def),
        stats,
        nextLabel: t('再挑戰一次'),
        next: () => this.playDaily(),
        // A player level has no replay link of its own: share the text and the daily link.
        share: { label: t('分享成績'), action: () => void (player ? this.shareLink(text, `${location.origin}${location.pathname}?daily`) : this.share(text)) },
        ...(tg ? { stars: run.count, goals: runGoalsText(tg, run, used) } : {}),
      });
    }, 900);
  }

  private async shareLink(text: string, url: string): Promise<void> {
    try {
      if (this.input.isTouch && navigator.share) {
        await navigator.share({ title: t('回聲島'), text, url });
        return;
      }
      await navigator.clipboard.writeText(`${text}\n${url}`);
      this.hud.banner(t('成績已複製，貼給朋友吧'));
    } catch {
      const box = $('share-url') as HTMLInputElement;
      box.value = url;
      box.hidden = false;
      box.select();
    }
  }


  private onCustomComplete(secs: number): void {
    const { lv, source } = this.custom!;
    const used = this.curr.echoes.length;
    window.setTimeout(() => {
      if (source === 'editor') {
        this.editor.markCleared(lv);
        this.card.show({
          kicker: t('試玩通關'),
          title: lv.name,
          stats: t('用了 {n} 個回聲、{s} 秒。這一關確定過得了，現在可以分享了！', { n: used, s: secs.toFixed(1) }),
          nextLabel: t('回編輯器'),
          next: () => this.openEditor(),
          share: {
            label: t('分享這一關'),
            action: () => {
              this.openEditor();
              void this.editor.share();
            },
          },
        });
      } else {
        this.card.show({
          kicker: t('自訂關卡通關'),
          title: lv.name,
          stats: t('用了 {n} 個回聲、{s} 秒。', { n: used, s: secs.toFixed(1) }),
          nextLabel: t('再玩一次'),
          next: () => void this.playCustom(lv, 'link'),
          share: { label: t('改編這一關'), action: () => this.remixCustom() },
        });
      }
    }, 900);
  }

  /** A friend's level link: show its card; play or open the editor from there. */
  offerCustom(lv: CustomLevel): void {
    this.offered = lv;
    $('title-screen').hidden = true;
    $('custom-title').textContent = lv.name || t('自訂關卡');
    $('custom-text').textContent = `${lv.hint ? lv.hint + ' ' : ''}${t('最多 {n} 個回聲。', { n: lv.echoes })}`;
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
    this.card.share();
  }

  submitFromCard(): void {
    this.card.submit();
  }

  next(): void {
    if (this.submitScreen.isOpen) return; // Enter on the 上榜 sheet must not skip to the next level
    if (this.phase === 'complete') this.card.next();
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
