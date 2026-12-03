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
import { LEVELS } from './sim/levels';
import { DT, Sim, initPhysics } from './sim/sim';
import type { SimEvent, Snapshot } from './sim/types';
import { Hud } from './ui/hud';
import { LevelSelect } from './ui/level-select';
import { Progress } from './ui/progress';

const MAX_FRAME = 0.25; // seconds; avoids a spiral of death after a background tab

type Phase = 'title' | 'playing' | 'complete' | 'menu';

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

  constructor(
    private readonly stage: Stage,
    private readonly input: Input,
    private readonly hud: Hud,
    private readonly audio: Audio,
    private readonly progress: Progress,
    private readonly levels: LevelSelect,
  ) {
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

  async loadLevel(index: number): Promise<void> {
    if (this.loading) return;
    this.loading = true;
    try {
      this.levelIndex = (index + LEVELS.length) % LEVELS.length;
      const def = LEVELS[this.levelIndex]!;
      this.sim?.dispose();
      this.stage.clearLevel();
      this.fx.clear();
      await initPhysics();
      this.sim = new Sim(def);
      this.view = new LevelView(this.stage, def);
      this.curr = this.sim.snapshot();
      this.prev = this.curr;
      this.acc = 0;
      this.target.set(def.spawn.x, def.spawn.y, def.spawn.z);
      this.rig.reset(this.target, def.spawnYaw);
      this.hud.setLevel(def, this.levelIndex, LEVELS.length);
      this.hud.update(this.curr, def.maxEchoes);
      (document.getElementById('complete-screen') as HTMLElement).hidden = true;
      if (this.phase !== 'title') this.phase = 'playing';
      const url = new URL(location.href);
      url.searchParams.set('level', String(this.levelIndex + 1));
      history.replaceState(null, '', url);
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
    this.hud.banner(LEVELS[this.levelIndex]!.name);
  }

  frame = (now: number): void => {
    const dt = Math.min(MAX_FRAME, (now - this.last) / 1000);
    this.last = now;
    this.time += dt;

    if (this.sim && !this.loading) {
      if (this.phase === 'playing') {
        this.acc += dt;
        while (this.acc >= DT) {
          this.handleCommands(this.input.takeCommands());
          if (this.loading) break;
          this.sim.step(this.input.frame(this.rig.yaw));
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
      if (this.levels.isOpen) continue;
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
          if (this.phase !== 'playing') break;
          if (this.sim.isRecording) this.sim.stopRecording();
          else this.sim.startRecording();
          break;
        case 'rewind':
          if (this.phase === 'playing') this.sim.rewind();
          break;
        case 'deleteEcho':
          if (this.phase === 'playing') this.sim.deleteLastEcho();
          break;
        case 'restartLevel':
          void this.loadLevel(this.levelIndex);
          break;
        case 'next':
          if (this.phase === 'complete') void this.loadLevel(this.levelIndex + 1);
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

  private onComplete(): void {
    this.phase = 'complete';
    this.audio.play('complete');
    const g = this.view.goalPosition();
    this.fx.burst(0xffd27a, g.x, g.y, g.z, 60, 6, 1.4, 1.2);
    this.fx.burst(PALETTE.echo, g.x, g.y, g.z, 30, 4, 1.2, 1);
    const def = this.sim.level;
    const secs = this.curr.tick / 60;
    const rec = this.progress.record(def.id, secs);
    const nextDef = LEVELS[this.levelIndex + 1];
    const last = nextDef === undefined;
    const islandDone = last || nextDef.island !== def.island;
    const used = this.curr.echoes.length;
    window.setTimeout(() => {
      const best = rec.improved ? '新紀錄！' : `最佳 ${rec.best.toFixed(1)} 秒`;
      (document.getElementById('complete-kicker') as HTMLElement).textContent = islandDone ? '島嶼完成' : '通關';
      (document.getElementById('complete-title') as HTMLElement).textContent = def.name;
      (document.getElementById('complete-stats') as HTMLElement).textContent = last
        ? `你走完了全部 ${LEVELS.length} 關！最後一輪 ${secs.toFixed(1)} 秒（${best}）。更多島嶼正在路上。`
        : `用了 ${used} 個回聲，最後一輪 ${secs.toFixed(1)} 秒（${best}）。`;
      (document.getElementById('next-btn') as HTMLElement).textContent = last ? '從頭再玩' : islandDone ? '前往下一座島' : '下一關';
      (document.getElementById('complete-screen') as HTMLElement).hidden = false;
      document.exitPointerLock?.();
    }, 900);
  }

  next(): void {
    if (this.phase === 'complete') void this.loadLevel(this.levelIndex + 1);
  }

  debugState() {
    return { phase: this.phase, level: this.levelIndex, snapshot: this.curr, backend: this.stage.backend };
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
    hud.setTech(`${stage.backend} · v0.3`);
    hud.setTouch(input.isTouch);
    const game = new Game(stage, input, hud, audio, progress, levels);

    const params = new URLSearchParams(location.search);
    const fromUrl = params.has('level') ? Number(params.get('level')) - 1 : progress.firstOpen();
    await game.loadLevel(Number.isFinite(fromUrl) ? Math.max(0, Math.min(LEVELS.length - 1, fromUrl)) : 0);

    document.getElementById('start-btn')?.addEventListener('click', () => {
      game.start();
      canvas.requestPointerLock?.()?.catch?.(() => undefined);
    });
    document.getElementById('next-btn')?.addEventListener('click', () => game.next());
    document.getElementById('levels-btn')?.addEventListener('click', () => game.openLevels());
    document.getElementById('menu-btn')?.addEventListener('click', () => game.openLevels());
    canvas.addEventListener('pointerdown', () => hud.setTouch(input.isTouch));
    if (params.has('autostart')) game.start();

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
