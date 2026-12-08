/**
 * MODULE: scripts/screenshot
 * Purpose: Headless smoke test + screenshots of the built game.
 * Use case: `npm run build && npm run shot` (CI runs it too). Fails on any page error.
 *
 * Usage: node scripts/screenshot.mjs [outDir]
 */
import { preview } from 'vite';
import { chromium } from 'playwright';
import { mkdirSync, readFileSync } from 'node:fs';

const out = process.argv[2] ?? 'screenshots';
mkdirSync(out, { recursive: true });

const server = await preview({ preview: { port: 4317, strictPort: true }, logLevel: 'error' });
const base = 'http://localhost:4317/';
// CI runners render with a slow software GPU: SHOT_QUALITY=low skips bloom and shadows there.
const q = process.env.SHOT_QUALITY ? `&quality=${process.env.SHOT_QUALITY}` : '';
// Pin Chinese for the main run (headless Chromium reports en-US); the English pass sets lang=en.
const url = (query) => `${base}?${query}&lang=zh${q}`;
const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: Number(process.env.DPR ?? 1) });
  page.setDefaultTimeout(120000);
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });

  const state = () => page.evaluate(() => window.__echo?.game.debugState());
  const hold = async (key, ms) => {
    await page.keyboard.down(key);
    await page.waitForTimeout(ms);
    await page.keyboard.up(key);
  };

  // Title screen.
  await page.goto(url('level=1'));
  await page.waitForFunction(() => window.__echo, null, { timeout: 30000 });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/0-title.png` });

  // Character picker from the title bar: pick the fox, see it live, close back to the title.
  await page.click('#character-btn');
  await page.click('#character-list .char-card:nth-child(2)');
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${out}/characters.png` });
  await page.click('#character-close');
  if (await page.isHidden('#title-screen')) throw new Error('title screen not restored after character picker');
  await page.evaluate(() => localStorage.removeItem('echo-isles-character'));

  // Level 1: record an echo on the plate, then walk through the open door.
  await page.goto(url('level=1&autostart'));
  await page.waitForFunction(() => window.__echo, null, { timeout: 30000 });
  await page.waitForTimeout(800);
  await page.keyboard.press('KeyR');
  await page.keyboard.down('KeyA');
  await page.waitForTimeout(450);
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(150);
  await page.keyboard.up('KeyA');
  await page.keyboard.up('KeyW');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/1-recording.png` });
  // Wait for the 8 s recording to finish and rewind.
  await page.waitForFunction(() => window.__echo.game.debugState().snapshot.recording === null, null, { timeout: 15000 });
  await page.waitForTimeout(1200);
  await hold('KeyW', 1200);
  await page.screenshot({ path: `${out}/2-echo-holds-door.png` });
  const s1 = await state();
  console.log('after level-1 run:', JSON.stringify({ phase: s1.phase, echoes: s1.snapshot.echoes.length, plates: s1.snapshot.plates, doors: s1.snapshot.doors, backend: s1.backend }));

  // Level 2: the echo walks to the cliff and becomes a stepping stone.
  await page.goto(url('level=2&autostart'));
  await page.waitForFunction(() => window.__echo, null, { timeout: 30000 });
  await page.waitForTimeout(800);
  await page.keyboard.press('KeyR');
  await hold('KeyW', 2300);
  await page.keyboard.press('KeyR'); // stop early: echo is born and the loop rewinds
  await page.waitForTimeout(1700);
  await page.screenshot({ path: `${out}/3-echo-stepping-stone.png` });

  // Island 2, level 2-1: mid-bounce off the jump pad.
  await page.goto(url('level=6&autostart'));
  await page.waitForFunction(() => window.__echo, null, { timeout: 30000 });
  await page.waitForTimeout(800);
  await page.keyboard.down('KeyW');
  await page.waitForFunction(() => window.__echo.game.debugState().snapshot.player.y > 2.2, null, { timeout: 8000 });
  await page.keyboard.up('KeyW');
  await page.screenshot({ path: `${out}/4-jump-pad.png` });

  // Island 3, level 3-1: standing on the plate spins the fan up.
  await page.goto(url('level=11&autostart'));
  await page.waitForFunction(() => window.__echo, null, { timeout: 30000 });
  await page.waitForTimeout(800);
  // Hold keys until the sim reaches a state, not for a fixed time: a slow software GPU
  // advances fewer ticks per wall-clock second (this flaked on CI as a timeout).
  await page.keyboard.down('KeyD');
  await page.waitForFunction(() => window.__echo.game.debugState().snapshot.player.x > 3.1, null, { timeout: 60000 });
  await page.keyboard.up('KeyD');
  await page.keyboard.down('KeyW');
  await page.waitForFunction(() => window.__echo.game.debugState().snapshot.fans[0] === true, null, { timeout: 60000 });
  await page.keyboard.up('KeyW');
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${out}/7-fan.png` });

  // Share link: challenge card, then racing the gold ghost, then watching the replay.
  const shareCode = readFileSync(new URL('../tests/fixtures/share-3-1.txt', import.meta.url), 'utf8').trim();
  await page.goto(`${url('level=11')}#r=${shareCode}`);
  await page.waitForFunction(() => window.__echo?.game.debugState().challenge !== null, null, { timeout: 30000 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${out}/8-challenge.png` });
  await page.click('#challenge-accept');
  // Stand still and let the gold ghost walk ahead toward the fan.
  await page.waitForFunction(() => window.__echo.game.debugState().snapshot.tick > 100, null, { timeout: 60000 });
  await page.screenshot({ path: `${out}/9-ghost.png` });
  // A different query string forces a real navigation (a hash-only change would not reload).
  await page.goto(`${url('level=11&watch')}#r=${shareCode}`);
  await page.waitForFunction(() => window.__echo?.game.debugState().challenge !== null, null, { timeout: 30000 });
  await page.click('#challenge-watch');
  await page.waitForFunction(() => window.__echo.game.debugState().phase === 'complete', null, { timeout: 60000 });
  await page.waitForSelector('#complete-screen:not([hidden])');
  await page.screenshot({ path: `${out}/10-replay-done.png` });

  // Level select (all unlocked via ?all).
  await page.goto(url('level=1&all'));
  await page.waitForFunction(() => window.__echo, null, { timeout: 30000 });
  await page.click('#levels-btn');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/5-level-select.png` });

  // Phone: touch controls visible, joystick drives the player.
  const phone = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const mp = await phone.newPage();
  mp.setDefaultTimeout(120000);
  mp.on('pageerror', (e) => errors.push(`mobile pageerror: ${e.message}`));
  await mp.goto(url('level=8&autostart&touch'));
  await mp.waitForFunction(() => window.__echo, null, { timeout: 30000 });
  await mp.waitForTimeout(1500);
  await mp.screenshot({ path: `${out}/6-phone.png` });
  // Crate level: the 拿 button only shows where there are crates.
  await mp.goto(url('level=51&autostart&touch'));
  await mp.waitForFunction(() => window.__echo, null, { timeout: 30000 });
  await mp.waitForTimeout(1500);
  if (await mp.isHidden('.btn-grab')) errors.push('touch: grab button hidden on a crate level');
  await mp.screenshot({ path: `${out}/6-phone-crates.png` });
  // Phone menu: one 選單 button opens the feature list.
  if (await mp.isVisible('#daily-hud-btn')) errors.push('phone: menu items should be folded into 選單');
  await mp.click('#hud-more');
  await mp.waitForSelector('#daily-hud-btn', { state: 'visible' });
  await mp.screenshot({ path: `${out}/6-phone-menu.png` });
  await mp.click('#character-hud-btn');
  await mp.waitForSelector('#character-screen:not([hidden])');
  if (await mp.isVisible('#daily-hud-btn')) errors.push('phone: menu should close after picking an item');
  await phone.close();

  // Community gallery: GitHub answered with one approved level (stubbed, so the test does not
  // depend on the network); play it from the list.
  const gallery = JSON.parse(readFileSync(new URL('../src/game/gallery.json', import.meta.url), 'utf8'));
  await page.route('https://api.github.com/**', (r) =>
    r.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([{ title: '[關卡] 測試投稿', body: `#L=${gallery[0].code}`, html_url: 'https://github.com/s9606105/3Dgame/issues/1', user: { login: 'tester' } }]),
    }),
  );
  await page.goto(url('level=1'));
  await page.waitForFunction(() => window.__echo, null, { timeout: 30000 });
  await page.evaluate(() => localStorage.removeItem('echo-isles:gallery:v1'));
  await page.click('#gallery-btn');
  await page.waitForSelector('#gallery-list .level-grid button');
  const galleryNames = await page.locator('#gallery-list .g-name').allTextContents();
  if (!galleryNames.includes('測試投稿') || galleryNames.length !== gallery.length + 1) errors.push(`gallery: unexpected list ${galleryNames}`);
  await page.screenshot({ path: `${out}/gallery.png` });
  await page.locator('#gallery-list button').first().click();
  await page.waitForFunction(() => window.__echo.game.debugState().custom === 'link', null, { timeout: 30000 });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${out}/gallery-play.png` });

  // Daily challenge from the link; it plays even though the level is not unlocked.
  await page.goto(url('daily'));
  await page.waitForFunction(() => window.__echo?.game.debugState().daily >= 1, null, { timeout: 30000 });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${out}/daily.png` });

  // Relay: leave an echo, pass it on, and the receiver starts with it on the field.
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
  await page.goto(url('level=1&autostart'));
  await page.waitForFunction(() => window.__echo, null, { timeout: 30000 });
  await page.waitForTimeout(600);
  await page.keyboard.press('KeyR');
  await hold('KeyA', 500);
  await page.keyboard.press('KeyR');
  await page.waitForFunction(() => window.__echo.game.debugState().snapshot.echoes.length === 1);
  await page.click('#relay-hud-btn');
  await page.waitForTimeout(500);
  const relayText = await page.evaluate(() => navigator.clipboard.readText());
  const relayUrl = /https?:\S+#R=\S+/.exec(relayText)?.[0];
  if (!relayUrl) errors.push(`relay: no link copied (${relayText.slice(0, 80)})`);
  else {
    await page.goto(relayUrl);
    await page.waitForSelector('#relay-screen:not([hidden])', { timeout: 30000 });
    await page.screenshot({ path: `${out}/relay-card.png` });
    await page.click('#relay-accept');
    await page.waitForFunction(() => window.__echo.game.debugState().snapshot.echoes.length === 1, null, { timeout: 30000 });
    const st = await state();
    if (st.snapshot.tick > 240) errors.push(`relay: expected a fresh loop, tick ${st.snapshot.tick}`);
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${out}/relay-play.png` });
  }
  // Island 12: a reversed (pink) echo starts where the recording ended.
  await page.goto(url('level=56&autostart'));
  await page.waitForFunction(() => window.__echo, null, { timeout: 30000 });
  await page.waitForTimeout(600);
  await page.keyboard.press('KeyR');
  await hold('KeyA', 900);
  await page.keyboard.press('KeyR');
  await page.waitForFunction(() => window.__echo.game.debugState().snapshot.echoes[0]?.reverse === true);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/island12-reverse.png` });

  // Music toggle in the menu bar.
  await page.click('#music-hud-btn');
  if ((await page.textContent('#music-hud-btn')) !== '音樂：關') errors.push('music: toggle label did not change');
  await page.click('#music-hud-btn');

  // Saturday: the daily is a player level from the (stubbed) gallery.
  const sat = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  sat.setDefaultTimeout(120000); // CI renders with a slow software GPU, like the main page
  sat.on('pageerror', (e) => errors.push(`saturday pageerror: ${e.message}`));
  await sat.clock.setFixedTime(new Date('2026-12-12T12:00:00+08:00'));
  await sat.route('https://api.github.com/**', (r) =>
    r.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([{ number: 5, created_at: '2026-12-08T00:00:00Z', title: '[關卡] 週六測試', body: `#L=${gallery[0].code}`, html_url: 'https://github.com/s9606105/3Dgame/issues/5', user: { login: 'tester' } }]),
    }),
  );
  await sat.goto(url('daily'));
  await sat.waitForFunction(() => window.__echo?.game.debugState().custom === 'link' && window.__echo.game.debugState().daily >= 1, null, { timeout: 30000 });
  await sat.waitForTimeout(1200);
  await sat.screenshot({ path: `${out}/daily-saturday.png` });
  await sat.close();

  // Leaderboard: stubbed board from the data branch, opened on the current level.
  await page.route('https://raw.githubusercontent.com/**', (r) =>
    r.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ v: 1, levels: { '1-1': [{ name: 'speedy', ticks: 301, echoes: 0, issue: 7, at: '2026-12-03' }, { name: '<b>x</b>', ticks: 402, echoes: 1, issue: 8, at: '2026-12-03' }] } }),
    }),
  );
  await page.goto(url('level=1'));
  await page.waitForFunction(() => window.__echo, null, { timeout: 30000 });
  await page.evaluate(() => localStorage.removeItem('echo-isles:board:v1'));
  // 上傳到排行榜: the sheet explains the steps and carries a ready link (no pop-up to block).
  await page.evaluate(() => window.__echo.game.submitRun());
  await page.waitForSelector('#submit-screen:not([hidden])');
  const go = await page.getAttribute('#submit-go', 'href');
  if (!/^https:\/\/github\.com\/s9606105\/3Dgame\/issues\/new\?[\s\S]*EI[0-9a-z]{7}/.test(decodeURIComponent(go ?? ''))) errors.push(`submit: bad link ${go?.slice(0, 120)}`);
  await page.screenshot({ path: `${out}/submit-sheet.png` });
  await page.click('#submit-close');
  await page.evaluate((u) => localStorage.setItem('echo-isles:submissions:v1', JSON.stringify([{ ref: 'EI0000abc', levelId: '1-1', secs: 9.5, at: Date.now(), url: u }])), go);
  // A local best (no account) shows as its own row, compared with the built-in solution.
  await page.evaluate(() => localStorage.setItem('echo-isles:progress:v1', JSON.stringify({ best: { '1-1': 4.4 }, echoes: { '1-1': 1 } })));
  await page.reload();
  await page.waitForFunction(() => window.__echo, null, { timeout: 30000 });
  await page.click('#board-btn');
  await page.waitForSelector('#board-list ol.board li');
  const you = await page.textContent('#board-list li.you .time');
  if (you !== '4.4 秒 · +0.5') errors.push(`board: unexpected local best row ${you}`);
  if (!(await page.isVisible('#board-mine ul.mine li'))) errors.push('board: pending submission not listed');
  const who = await page.locator('#board-list li:not(.ref) .who').allTextContents();
  if (who.join('|') !== 'speedy|<b>x</b>') errors.push(`board: unexpected rows ${who}`);
  await page.screenshot({ path: `${out}/board.png` });
  await page.click('#board-close');

  // Stuck → the solution button appears → watch the built-in solution to the end.
  await page.goto(url('level=2&autostart'));
  await page.waitForFunction(() => window.__echo, null, { timeout: 30000 });
  await page.waitForTimeout(500);
  // Each K reloads the level; a press that lands while the previous reload is still running is
  // ignored (loadLevel guards on `loading`), so wait it out — CI's software GPU loads slowly.
  const idle = () => page.waitForFunction(() => !window.__echo.game.loading && window.__echo.game.debugState().phase === 'playing', null, { timeout: 30000 });
  for (let i = 0; i < 3; i++) {
    await idle();
    await page.keyboard.press('KeyK');
    await page.waitForTimeout(400);
  }
  await idle();
  await page.waitForSelector('#solution-btn:not([hidden])', { timeout: 30000 });
  await page.click('#solution-btn');
  await page.waitForFunction(() => window.__echo.game.debugState().watching, null, { timeout: 10000 });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${out}/solution.png` });
  await page.waitForFunction(() => window.__echo.game.debugState().phase === 'complete', null, { timeout: 120000 });

  // Level editor: open from the title bar, place a plate, test-run the starter map to the
  // goal, share it, then open the link as a friend would.
  await page.goto(url('level=1'));
  await page.waitForFunction(() => window.__echo, null, { timeout: 30000 });
  await page.evaluate(() => localStorage.removeItem('echo-isles-editor-draft'));
  await page.click('#editor-btn');
  const grid = await page.locator('#ed-canvas').boundingBox();
  const cellAt = (x, z) => ({ x: grid.x + ((x + 0.5) * grid.width) / 14, y: grid.y + ((z + 0.5) * grid.height) / 14 });
  await page.click('[data-tool=plate]');
  const pc = cellAt(5, 9);
  await page.mouse.click(pc.x, pc.y);
  await page.screenshot({ path: `${out}/editor.png` });
  await page.click('#ed-play');
  await page.waitForFunction(() => window.__echo.game.debugState().custom === 'editor');
  await page.keyboard.down('KeyW');
  await page.waitForFunction(() => window.__echo.game.debugState().phase === 'complete', null, { timeout: 30000 });
  await page.keyboard.up('KeyW');
  await page.waitForSelector('#complete-screen:not([hidden])');
  await page.click('#share-btn');
  await page.waitForSelector('#ed-share-url:not([hidden])');
  const levelLink = await page.inputValue('#ed-share-url');
  if (!levelLink.includes('#L=')) errors.push(`editor: bad share link ${levelLink}`);
  const friend = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  friend.on('pageerror', (e) => errors.push(`friend pageerror: ${e.message}`));
  await friend.goto(levelLink.replace(/^https?:\/\/[^/]+\//, base).replace('#', `?x${q}#`));
  await friend.waitForSelector('#custom-screen:not([hidden])', { timeout: 30000 });
  await friend.click('#custom-play');
  await friend.waitForFunction(() => window.__echo.game.debugState().custom === 'link');
  await friend.waitForTimeout(1500);
  await friend.screenshot({ path: `${out}/editor-friend.png` });
  await friend.close();

  // English: title, the 1-1 coach, the play diary, then the menu switch back to Chinese.
  await page.goto(`${base}?level=1&lang=en${q}`);
  await page.waitForFunction(() => window.__echo, null, { timeout: 30000 });
  if ((await page.textContent('#start-btn')) !== 'Start') errors.push('en: start button not translated');
  if ((await page.getAttribute('html', 'lang')) !== 'en') errors.push('en: html lang not set');
  await page.screenshot({ path: `${out}/en-title.png` });
  await page.goto(`${base}?level=1&autostart&lang=en${q}`);
  await page.waitForFunction(() => window.__echo, null, { timeout: 30000 });
  await page.waitForTimeout(800);
  const coach = await page.textContent('#hud-hint.coach');
  if (!coach?.startsWith('First, walk onto the yellow plate')) errors.push(`en: unexpected coach text ${coach}`);
  if ((await page.textContent('#hud-title')) !== 'Awakening') errors.push('en: level name not translated');
  await page.screenshot({ path: `${out}/en-coach.png` });
  await page.click('#playtest-hud-btn');
  await page.waitForSelector('#playtest-screen:not([hidden]) #playtest-list li');
  await page.screenshot({ path: `${out}/en-playtest.png` });
  await page.click('#playtest-close');
  await Promise.all([page.waitForURL(/lang=zh/), page.click('#lang-hud-btn')]);
  await page.waitForFunction(() => window.__echo, null, { timeout: 30000 });
  if ((await page.textContent('#lang-btn')) !== 'English') errors.push('lang: switch back to Chinese failed');

  for (const lvl of [3, 9, 15, 19, 25, 30, 35, 36, 38, 40, 43, 45, 46, 49, 50, 51, 52, 53, 54, 55]) {
    await page.goto(url(`level=${lvl}&autostart`));
    await page.waitForFunction(() => window.__echo, null, { timeout: 30000 });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${out}/level-${lvl}.png` });
  }
} finally {
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
}

if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log('smoke OK');
