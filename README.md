# Craftometry — 工匠幾何

用直尺、圓規與鉛筆在左右兩根木條上作圖、裁切，再合併成密合的木工接頭。接縫怎麼走不限，只看合起來的外形與縫隙（斜口、榫接與內、外牆角斜接，以及繞過管線的牆角）。

線上遊玩：<https://battlefield6348.github.io/cut-to-fit/>

## 種子碼

關卡由種子碼決定，格式為 `難度-種子`（例如 `3-7F3A9C`）。同一種子碼永遠產生同一關。

- 主選單或「設定」可輸入種子碼
- 網址 `?seed=3-7F3A9C` 可直接開啟並分享該關卡

更動生成器（`src/level/`）會改變既有種子碼對應的關卡。

## 開發

```bash
npm install
npm run dev        # 開發伺服器
npm test           # 單元、整合與 12 類 × 1,000 組種子測試
npx playwright install chromium && npm run test:e2e
npm run build
```

推送至 `main` 後，GitHub Actions 會執行測試並部署到 GitHub Pages。

## 架構

| 目錄 | 職責 |
| --- | --- |
| `src/geometry` | 幾何引擎：向量、線段與圓弧、交點、多邊形布林運算（Clipper2） |
| `src/level` | 關卡生成、種子亂數、合法性驗證 |
| `src/tools` | 直尺、圓規、畫線、吸附、材料擺放、裁切（純函式） |
| `src/game` | 遊戲狀態、指標操作、評分、紀錄、音效 |
| `src/render` | PixiJS 渲染與瀏覽器輸入換算 |
| `src/ui` | React 介面 |

- 世界座標單位為公分，與畫面解析度無關；幾何與評分不依賴渲染。
- 畫線以材料局部座標保存，並保留原始圓弧參數，只在布林運算時轉為弦高誤差 0.001 公分的多邊形。
- `tests/play/artisan.ts` 是只使用指標操作的虛擬工匠，實際以三種工具解完各難度關卡，用來驗證關卡可由玩家完成。
