# 回聲島 Echo Isles

錄下自己的 8 秒，讓過去的你成為現在的你最好的夥伴。

一款第三人稱 3D 物理解謎遊戲：每座漂浮島都是一道謎題，一個人解不開。按下錄製，你的動作會被記錄下來；時間回溯後，這段動作化成半透明的「回聲」重播出來，替你踩住壓力板、讓你踩著它跳上懸崖、或守在岸邊讓浮橋開動。

![回聲成為踏腳石](docs/echo-stepping-stone.png)

## 試玩

- 線上版：合併後由 GitHub Pages 自動部署（網址見 repo 的 Pages 設定）。
- 本機：

```bash
npm ci
npm run dev        # http://localhost:5173
```

網址參數：`?level=3` 直接進第 3 關，`?autostart` 跳過標題，`?all` 解鎖全部關卡，`?touch` 強制顯示觸控按鈕，`?webgl` 強制使用 WebGL 2。

## 操作

| 動作 | 鍵盤滑鼠 | 手把 |
| --- | --- | --- |
| 移動 | WASD / 方向鍵 | 左搖桿 |
| 跳躍（按住跳更高） | 空白鍵 | A |
| 轉鏡頭 | 滑鼠（點畫面鎖定）、Q / E | 右搖桿 |
| 開始 / 停止錄製回聲 | R | X |
| 回溯到起點 | F | Y |
| 刪除上一個回聲 | X / Backspace | B |
| 重來本關 / 關卡選單 / 靜音 | K / L / M | |

觸控裝置：左半邊任意處按住拖曳是移動搖桿，右半邊拖曳轉鏡頭，右下角有「跳」「錄」「回溯」「刪除」按鈕。

## 目前內容（v0.2）

- 第一座島 · 微風草原（5 關）：初醒（壓力板與門）、踏腳石（踩回聲跳高）、雙重壓力（木箱也算重量）、浮橋（移動平台）、回聲合奏（兩個回聲串聯兩道門）。
- 第二座島 · 雲上石階（3 關，新機制彈跳墊）：彈跳、雲上石階（回聲先彈上去當台階）、接力（一個回聲開橋、一個回聲搭橋守對岸）。
- 關卡選單、通關進度與最佳時間（存在瀏覽器本機）、觸控操作。

## 技術架構

- **TypeScript + Vite**，**Three.js WebGPURenderer**（有 WebGPU 就用，沒有自動退回 WebGL 2），TSL 寫天空與選擇性 bloom。
- **Rapier**（deterministic 版 WASM）做物理與角色控制器。
- **模擬與渲染分離**：`src/sim/` 以固定 60Hz 前進，完全不引用 Three.js，所以能在 Node 裡 headless 測試；`src/render/` 只讀快照並在兩個 tick 間插值。
- **回聲 = 逐 tick 錄下的姿勢**，重播時驅動運動學剛體，因此重播必定與錄製時一致，不會因為浮點誤差走樣。
- 音效全部以 Web Audio 即時合成，沒有音檔。

```
src/
  sim/      模擬層：sim.ts（世界、玩家、機關）、echo.ts（錄製/重播）、levels.ts（關卡資料）
  render/   渲染層：stage（渲染器、天空、bloom）、level-view、actors、fx、camera-rig
  core/     輸入（鍵盤、滑鼠、手把）
  ui/       HUD 與畫面
  audio/    程序化音效
tests/      Vitest：確定性、回溯、回聲重播一致性、每一關都由腳本機器人實際破關
scripts/    Playwright headless 冒煙測試與截圖
```

## 測試

```bash
npm test            # 模擬層單元測試 + 5 關自動破關（也驗證不用回聲就過不了）
npm run build && npm run shot   # headless Chromium 冒煙測試，截圖到 screenshots/
```

CI（`.github/workflows/ci.yml`）在每個 PR 跑型別檢查、測試、建置與冒煙測試，並上傳截圖。
