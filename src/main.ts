/**
 * MODULE: main
 * Purpose: Boots the game: renderer, input, UI, then wires the menu buttons and incoming links.
 * Use case: Entry point referenced by index.html. The game itself lives in game/game.ts.
 */

import { Audio } from './audio/audio';
import { Input } from './core/input';
import { $, Game, TIER_KEY } from './game/game';
import { handleLinks } from './game/links';
import { Stage } from './render/stage';
import { LEVELS } from './sim/levels';
import { Editor } from './ui/editor';
import { Hud } from './ui/hud';
import { LevelSelect } from './ui/level-select';
import { Progress } from './ui/progress';

async function boot(): Promise<void> {
  const canvas = document.getElementById('view') as HTMLCanvasElement;
  try {
    let savedTier = 0;
    try {
      savedTier = Number(localStorage.getItem(TIER_KEY) ?? 0) || 0;
    } catch {
      /* storage blocked: start at full quality */
    }
    const stage = await Stage.create(canvas, savedTier);
    const input = new Input(canvas);
    const hud = new Hud();
    const audio = new Audio();
    const progress = Progress.load();
    const levels = new LevelSelect(progress);
    const editor = new Editor();
    hud.setTech(`${stage.backend} · v1.0`);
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
    document.getElementById('progress-backup')?.addEventListener('click', async () => {
      const url = `${location.origin}${location.pathname}#p=${progress.exportCode()}`;
      const box = $('progress-url') as HTMLInputElement;
      box.value = url;
      box.hidden = false;
      box.select();
      try {
        await navigator.clipboard.writeText(url);
        $('progress-note').textContent = `已複製 ${progress.clearedCount} 關的進度連結。存到記事本或傳給自己，之後打開就能還原。`;
      } catch {
        $('progress-note').textContent = '請手動複製下面的連結保存。';
      }
    });
    document.getElementById('solution-btn')?.addEventListener('click', () => void game.watchSolution());
    document.getElementById('custom-play')?.addEventListener('click', () => game.playOffered());
    document.getElementById('custom-make')?.addEventListener('click', () => game.remixCustom());
    document.getElementById('challenge-accept')?.addEventListener('click', () => game.acceptChallenge());
    document.getElementById('challenge-watch')?.addEventListener('click', () => game.watchChallenge());
    document.getElementById('levels-btn')?.addEventListener('click', () => game.openLevels());
    document.getElementById('menu-btn')?.addEventListener('click', () => game.openLevels());
    canvas.addEventListener('pointerdown', () => hud.setTouch(input.isTouch));
    if (params.has('autostart')) game.start();
    if (params.has('editor')) game.openEditor();

    await handleLinks(game, hud, progress);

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
