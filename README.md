# 買房好艱難！─ 北北桃竹房市心電圖（網頁版）

把 Power BI 報表改成純網頁，放在 GitHub Pages 免費公開，任何人打開網址就能互動。

## 資料夾結構

```
dataset/            原始資料（Excel），從 Power BI 用的那份來
scripts/
  build_data.py     把 dataset/ 的 Excel 轉成網頁用的資料檔
docs/               ← GitHub Pages 發佈的就是這個資料夾
  index.html        網頁入口
  config.js         ★ 設定檔：頁面、圖表、量值都在這裡改
  app.js            報表引擎（一般不用動）
  style.css         外觀
  data/data.js      由 build_data.py 產生，不要手動改
  lib/echarts.min.js 圖表函式庫（已內建，不用連外部網路）
```

## 第一次發佈到 GitHub Pages

1. 把這些檔案推上 GitHub（main 分支）
2. 到 repo 的 **Settings → Pages**
3. **Source** 選 `Deploy from a branch`，Branch 選 `main`、資料夾選 `/docs`，按 Save
4. 等一兩分鐘，網址會是 `https://<你的帳號>.github.io/<repo 名稱>/`

## 本機預覽

直接雙擊 `docs/index.html` 就能開（不用架伺服器）。

## 之後要改東西

| 想做的事 | 改哪裡 |
|---|---|
| 資料更新 | 把新的 xlsx 覆蓋到 `dataset/` → 執行 `python scripts/build_data.py` |
| 新增資料檔 | 放進 `dataset/` → 在 `build_data.py` 的 `TABLES` 加一行 → 重跑 |
| 新增/修改量值（含 DAX 公式） | `config.js` 的 `MEASURES` |
| 新增頁面、新增或修改圖表、調整位置 | `config.js` 的 `PAGES` |
| 顏色 | `config.js` 的 `THEME` |

`config.js` 裡每一段都有中文註解，說明每種圖表要填哪些欄位。
版面座標沿用 Power BI 的 1920×1080 畫布，可以直接參考 Power BI 裡的位置數字。

## 互動功能

- 縣市篩選器（可複選，全部不勾 = 全選）、年份區間滑桿
- 點長條、折線或泡泡 → 交叉篩選其他圖表；再點一次或點空白處取消
- 第 3 頁泡泡圖可按左下角 ▶ 逐年播放
- 「一鍵清除篩選」、「回首頁」按鈕和底部頁籤
