/**
 * MODULE: main
 * Purpose: Boots the game and runs the fixed-timestep loop: input → sim → render.
 * Use case: Entry point referenced by index.html.
 *
 * Loop shape (Gaffer "fix your timestep"): real time accumulates, the sim consumes it in
 * exact 1/60 s ticks, and the renderer interpolates between the last two snapshots.
 */

import * as THREE from 'three/webgpu';
import { Audio } from './audio/audio';
import { type Command, Input } from './core/input';
import { CameraRig } from './render/camera-rig';
import { Fx } from './render/fx';
import { LevelView } from './render/level-view';
import { PALETTE, Stage } from './render/stage';
import { type CustomLevel, compile, decodeLevel, problems } from './sim/custom';
import { LEVELS, type LevelDef } from './sim/levels';
import {
  type InputLog,
  InputRecorder,
  ReplayDriver,
  type ReplayAction,
  type ReplayResult,
  analyseReplay,
  applyAction,
  decodeReplay,
  encodeReplay,
  levelOf,
} from './sim/replay';
import { DT, Sim, initPhysics } from './sim/sim';
import type { ActorPose, SimEvent, Snapshot } from './sim/types';
import { Editor } from './ui/editor';
import { Hud } from './ui/hud';
import { LevelSelect } from './ui/level-select';
import { Progress } from './ui/progress';

const MAX_FRAME = 0.25; // seconds; avoids a spiral of death after a background tab

type Phase = 'title' | 'playing' | 'complete' | 'menu' | 'editor';

/** A friend's verified clear, opened from a share link. */
interface Challenge {
  log: InputLog;
  result: ReplayResult;
  levelIndex: number;
}

const $ = (id: string) => document.getElementById(id) as HTMLElement;

class Game {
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
  private readonly target = new THREE.Vector3();
  private loading = false;
  /** Every live session is logged so a clear can be shared as a link. */
  private rec!: InputRecorder;
  /** Set while watching a friend's replay instead of playing. */
  private driver: ReplayDriver | null = null;
  challenge: Challenge | null = null;
  private nextAction: () => void = () => undefined;
  private shareAction: () => void = () => undefined;
  /** Set while playing a player-made level: from the editor (test run) or from a friend's link. */
  private custom: { lv: CustomLevel; source: 'editor' | 'link' } | null = null;
  /** Where to go back to when the editor closes. */
  private beforeEditor: Phase = 'title';
  /** A level from a link, waiting on its intro card. */
  private offered: CustomLevel | null = null;

  constructor(
    private readonly stage: Stage,
    private readonly input: Input,
    private readonly hud: Hud,
    private readonly audio: Audio,
    private readonly progress: Progress,
    private readonly levels: LevelSelect,
    private readonly editor: Editor,
  ) {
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

  async loadLevel(index: number, watch: InputLog | null = null): Promise<void> {
    if (this.loading) return;
    this.custom = null;
    this.levelIndex = (index + LEVELS.length) % LEVELS.length;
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
      this.target.set(def.spawn.x, def.spawn.y, def.spawn.z);
      this.rig.reset(this.target, def.spawnYaw);
      this.hud.setLevel(def, this.levelIndex, LEVELS.length);
      this.hud.update(this.curr, def.maxEchoes);
      $('complete-screen').hidden = true;
      if (this.phase !== 'title') this.phase = 'playing';
      if (this.driver) this.hud.banner('回放中：朋友的通關', 2200);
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
      if (this.levels.isOpen || !$('challenge-screen').hidden || !$('custom-screen').hidden) continue;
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
          else void this.loadLevel(this.levelIndex);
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
    $('share-btn').textContent = '分享挑戰連結';
    $('share-url').hidden = true;
    this.nextAction = next;
    this.shareAction = () => void this.share();
    $('complete-screen').hidden = false;
    document.exitPointerLock?.();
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
  async share(): Promise<void> {
    if (!this.rec.shareable) {
      this.hud.banner('這一輪太長了，無法做成連結');
      return;
    }
    const code = await encodeReplay(this.rec.snapshot());
    const url = `${location.origin}${location.pathname}?level=${this.levelIndex + 1}#r=${code}`;
    const def = this.sim.level;
    const text = `我用 ${(this.curr.tick / 60).toFixed(1)} 秒通過了回聲島「${def.name}」，來挑戰我！`;
    try {
      if (this.input.isTouch && navigator.share) {
        await navigator.share({ title: '回聲島挑戰', text, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      this.hud.banner('挑戰連結已複製，貼給朋友吧');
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
    const rec = this.progress.record(def.id, secs);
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
    };
  }
}

async function boot(): Promise<void> {
  const canvas = document.getElementById('view') as HTMLCanvasElement;
  try {
    const stage = await Stage.create(canvas);
    const input = new Input(canvas);
    const hud = new Hud();
    const audio = new Audio();
    const progress = Progress.load();
    const levels = new LevelSelect(progress);
    const editor = new Editor();
    hud.setTech(`${stage.backend} · v0.9`);
    hud.setTouch(input.isTouch);
    const game = new Game(stage, input, hud, audio, progress, levels, editor);

    const params = new URLSearchParams(location.search);
    const fromUrl = params.has('level') ? Number(params.get('level')) - 1 : progress.firstOpen();
    await game.loadLevel(Number.isFinite(fromUrl) ? Math.max(0, Math.min(LEVELS.length - 1, fromUrl)) : 0);

    document.getElementById('start-btn')?.addEventListener('click', () => {
      game.start();
      canvas.requestPointerLock?.()?.catch?.(() => undefined);
    });
    document.getElementById('next-btn')?.addEventListener('click', () => game.next());
    document.getElementById('share-btn')?.addEventListener('click', () => game.shareClicked());
    for (const id of ['editor-btn', 'editor-hud-btn', 'levels-editor']) {
      document.getElementById(id)?.addEventListener('click', () => game.openEditor());
    }
    document.getElementById('custom-play')?.addEventListener('click', () => game.playOffered());
    document.getElementById('custom-make')?.addEventListener('click', () => game.remixCustom());
    document.getElementById('challenge-accept')?.addEventListener('click', () => game.acceptChallenge());
    document.getElementById('challenge-watch')?.addEventListener('click', () => game.watchChallenge());
    document.getElementById('levels-btn')?.addEventListener('click', () => game.openLevels());
    document.getElementById('menu-btn')?.addEventListener('click', () => game.openLevels());
    canvas.addEventListener('pointerdown', () => hud.setTouch(input.isTouch));
    if (params.has('autostart')) game.start();
    if (params.has('editor')) game.openEditor();

    // Level link: a player-made level carried entirely in the URL.
    const levelCode = new URLSearchParams(location.hash.slice(1)).get('L');
    if (levelCode) {
      try {
        const lv = await decodeLevel(levelCode);
        if (problems(lv).length) throw new Error('level is not playable');
        game.offerCustom(lv);
      } catch (err) {
        console.warn('level link rejected', err);
        hud.banner('這個關卡連結無效或已損壞', 3000);
      }
    }

    // Share link: verify the friend's run by replaying it, then offer the challenge.
    const code = new URLSearchParams(location.hash.slice(1)).get('r');
    if (code) {
      try {
        const log = await decodeReplay(code);
        await initPhysics();
        const { def, index } = levelOf(log);
        const check = new Sim(def);
        const result = analyseReplay(check, log);
        check.dispose();
        if (!result.completed) throw new Error('replay does not reach the goal');
        game.challenge = { log, result, levelIndex: index };
        $('title-screen').hidden = true;
        $('challenge-title').textContent = `挑戰：${def.name}`;
        $('challenge-text').textContent = `朋友用了 ${(result.ticks / 60).toFixed(1)} 秒、${result.echoes} 個回聲通過第 ${def.id} 關「${def.name}」。你能更快嗎？`;
        $('challenge-screen').hidden = false;
      } catch (err) {
        console.warn('share link rejected', err);
        hud.banner('這個挑戰連結無效或已損壞', 3000);
      }
    }

    (window as unknown as { __echo: unknown }).__echo = { game };
    requestAnimationFrame(game.frame);
  } catch (err) {
    console.error(err);
    const screen = document.getElementById('error-screen') as HTMLElement;
    (document.getElementById('title-screen') as HTMLElement).hidden = true;
    (document.getElementById('error-text') as HTMLElement).textContent =
      '你的瀏覽器無法建立 3D 畫面（需要 WebGPU 或 WebGL 2）。請改用最新版 Chrome、Edge、Firefox 或 Safari。';
    screen.hidden = false;
  }
}

void boot();
