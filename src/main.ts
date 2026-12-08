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
import { initPhysics } from './sim/sim';
import { LEVELS } from './sim/levels';
import { CharacterSelect } from './ui/character-select';
import { Editor } from './ui/editor';
import { GalleryScreen } from './ui/gallery-screen';
import { BoardScreen } from './ui/board-screen';
import { PlaytestScreen } from './ui/playtest-screen';
import { PlaytestLog } from './game/playtest';
import { Hud } from './ui/hud';
import { LevelSelect } from './ui/level-select';
import { Progress } from './ui/progress';
import { lang, switchLang, t, translateDom } from './i18n/i18n';

async function boot(): Promise<void> {
  translateDom(document.body);
  for (const id of ['lang-btn', 'lang-hud-btn']) {
    const b = document.getElementById(id);
    if (!b) continue;
    // Each button names the *other* language in that language, so it reads right to whoever needs it.
    b.textContent = lang() === 'zh' ? 'English' : '中文';
    b.setAttribute('lang', lang() === 'zh' ? 'en' : 'zh-Hant');
    b.addEventListener('click', () => switchLang(lang() === 'zh' ? 'en' : 'zh'));
  }
  const canvas = document.getElementById('view') as HTMLCanvasElement;
  // The title card is plain HTML and shows at once; keep its buttons honest until the game is ready.
  const startBtn = document.getElementById('start-btn') as HTMLButtonElement | null;
  if (startBtn) {
    startBtn.disabled = true;
    startBtn.textContent = t('載入中…');
  }
  // Start the physics WASM download now, in parallel with renderer setup (it is the largest file).
  const physics = initPhysics();
  physics.catch(() => undefined); // surfaced below when awaited
  try {
    let savedTier = 0;
    try {
      savedTier = Number(localStorage.getItem(TIER_KEY) ?? 0) || 0;
    } catch {
      /* storage blocked: start at full quality */
    }
    const stage = await Stage.create(canvas, savedTier);
    try {
      await physics;
    } catch (err) {
      throw Object.assign(new Error('physics failed to load'), { cause: err, network: true });
    }
    const input = new Input(canvas);
    const hud = new Hud();
    const audio = new Audio();
    const progress = Progress.load();
    const levels = new LevelSelect(progress);
    const editor = new Editor();
    const characters = new CharacterSelect();
    const gallery = new GalleryScreen();
    const board = new BoardScreen(progress);
    const playtest = PlaytestLog.load();
    const playtestScreen = new PlaytestScreen(playtest, 'v1.4');
    hud.setTech(`${stage.backend} · v1.4`);
    hud.setTouch(input.isTouch);
    const game = new Game(stage, input, hud, audio, progress, levels, editor, characters, gallery, board, playtest, playtestScreen);

    const params = new URLSearchParams(location.search);
    const fromUrl = params.has('level') ? Number(params.get('level')) - 1 : progress.firstOpen();
    await game.loadLevel(Number.isFinite(fromUrl) ? Math.max(0, Math.min(LEVELS.length - 1, fromUrl)) : 0);

    if (startBtn) {
      startBtn.disabled = false;
      startBtn.textContent = t('開始遊戲');
    }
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
        $('progress-note').textContent = t('已複製 {n} 關的進度連結。存到記事本或傳給自己，之後打開就能還原。', { n: progress.clearedCount });
      } catch {
        $('progress-note').textContent = t('請手動複製下面的連結保存。');
      }
    });
    for (const id of ['gallery-btn', 'gallery-hud-btn']) {
      document.getElementById(id)?.addEventListener('click', () => game.openGallery());
    }
    for (const id of ['board-btn', 'board-hud-btn']) {
      document.getElementById(id)?.addEventListener('click', () => game.openBoard());
    }
    const musicBtn = $('music-hud-btn');
    const showMusic = (on: boolean) => {
      musicBtn.textContent = on ? t('音樂：開') : t('音樂：關');
      musicBtn.setAttribute('aria-pressed', String(on));
    };
    showMusic(audio.musicEnabled);
    musicBtn.addEventListener('click', () => {
      audio.unlock();
      showMusic(audio.toggleMusic());
    });
    document.getElementById('playtest-hud-btn')?.addEventListener('click', () => game.openPlaytest());
    document.getElementById('relay-hud-btn')?.addEventListener('click', () => void game.shareRelay());
    document.getElementById('relay-accept')?.addEventListener('click', () => void game.acceptRelay());
    document.getElementById('submit-btn')?.addEventListener('click', () => game.submitFromCard());
    for (const id of ['daily-btn', 'daily-hud-btn']) {
      document.getElementById(id)?.addEventListener('click', () => game.playDaily());
    }
    $('daily-note').textContent = game.dailySummary();
    for (const id of ['character-btn', 'character-hud-btn']) {
      document.getElementById(id)?.addEventListener('click', () => game.openCharacters());
    }
    document.getElementById('solution-btn')?.addEventListener('click', () => void game.watchSolution());
    document.getElementById('custom-play')?.addEventListener('click', () => game.playOffered());
    document.getElementById('custom-make')?.addEventListener('click', () => game.remixCustom());
    document.getElementById('challenge-accept')?.addEventListener('click', () => game.acceptChallenge());
    document.getElementById('challenge-watch')?.addEventListener('click', () => game.watchChallenge());
    document.getElementById('levels-btn')?.addEventListener('click', () => game.openLevels());
    document.getElementById('menu-btn')?.addEventListener('click', () => game.openLevels());
    canvas.addEventListener('pointerdown', () => hud.setTouch(input.isTouch));
    // Phone menu drop-down: toggled by 選單, closed by picking an item or touching the game.
    const bar = $('hud-bar');
    const more = $('hud-more');
    const setMenu = (open: boolean) => {
      bar.classList.toggle('open', open);
      more.setAttribute('aria-expanded', String(open));
    };
    more.addEventListener('click', () => setMenu(!bar.classList.contains('open')));
    $('hud-menu').addEventListener('click', () => setMenu(false));
    canvas.addEventListener('pointerdown', () => setMenu(false));
    if (params.has('autostart')) game.start();
    if (params.has('editor')) game.openEditor();
    if (params.has('daily')) game.playDaily();

    await handleLinks(game, hud, progress);

    (window as unknown as { __echo: unknown }).__echo = { game };
    requestAnimationFrame(game.frame);
  } catch (err) {
    console.error(err);
    const screen = document.getElementById('error-screen') as HTMLElement;
    (document.getElementById('title-screen') as HTMLElement).hidden = true;
    (document.getElementById('error-text') as HTMLElement).textContent = (err as { network?: boolean }).network
      ? t('物理引擎下載失敗，可能是網路不穩。請重新整理頁面再試一次。')
      : t('你的瀏覽器無法建立 3D 畫面（需要 WebGPU 或 WebGL 2）。請改用最新版 Chrome、Edge、Firefox 或 Safari。');
    screen.hidden = false;
  }
}

void boot();

// Offline + instant repeat visits (production builds only; the dev server must not be cached).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((err: unknown) => console.warn('service worker not registered', err));
  });
}
