# CompetitionSimulatorGeopoliticworld · 多極與雙極地緣政治競爭模擬架構 (`v2.1`)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22.6-339933.svg)](package.json)
[![Python](https://img.shields.io/badge/Python-%3E%3D3.10-3776ab.svg)](scripts/requirements.txt)

一個**純邏輯與視圖解耦（UI-agnostic）**、可插拔劇本的**多極／雙極大國競爭數據模型與模擬引擎**。

同時面向三大應用場景：
1. **真實世界即時新聞與歷史回測（方向 A ＋ v2.1）**：追蹤「中美博弈（2022–2030）」、「美蘇冷戰 1.0（1947–1991）」與「美日半導體貿易戰（1980–1995）」，內建 **每日 GDELT 2.0 ＋ 跨立場 RSS 即時新聞掃描、雙模式評分（`GEMINI_API_KEY`／零金鑰規則降級）與自動審查 PR**，以及**無洩漏閉環後設校正（冷戰 RMSE `-5.95%`、美日 `-1.20%`，錨點為編製值）**。
2. **可玩策略遊戲模組與跨引擎 SDK（方向 B）**：內建 [`SimulationSession`](packages/core/src/session.ts) 回合狀態機、**7 張行動點（AP）戰略卡牌與 5 種終局勝利條件（[`game_rules.ts`](packages/core/src/game_rules.ts)）**、網頁端 **「大戰略對決模式」**，以及供 Python / Unity / Godot 串接的 **JSON-Lines Stdio RPC 橋接器（[`scripts/engine_bridge.mjs`](scripts/engine_bridge.mjs)）**。
3. **多極板塊、二階供應鏈傳導與 2026–2030 多分支情境樹（v2.0 方向 C）**：支援歐盟／東協／全球南方 **第三勢力自主指數（`evaluateRegionalBlocs`）**、代理國 **二階供應鏈外溢網路（`networkLinks`）**，以及可一鍵載入對決模式續玩的 **2026–2030 三分支推演樹（基準／科技躍遷／第一島鏈危機）**。

> **English Summary:** A zero-dependency, UI-agnostic multipolar & bipolar geopolitical rivalry engine and playable strategy game-mod SDK featuring daily real-time news ingestion (GDELT 2.0 + multi-perspective RSS + dual-mode Gemini/heuristic scoring + Live News Inbox), six power dimensions (`D1–D6`), 2nd-order supply-chain contagion (`networkLinks`), Third-Pole regional bloc autonomy, 2026–2030 multi-branch scenario trees, walk-forward closed-loop Meta-Calibration (`-5.95%` / `-1.20%` RMSE against curated anchors), AP-budgeted Playable Turn Mode, JSON-Lines stdio RPC bridge, and a unified 2D Equal Earth + 3D Globe web dashboard (`web/index.html`).

---

## 核心特色 · Key Features

- **單一資料來源與統一核心（v1.1 P0）**：
  - `scripts/build_web.mjs` 使用 Node 22 原生型別剝離將 `packages/core/src/*.ts` 轉譯為瀏覽器 ESM（`web/core/*.js`，共 25 個匯出 API），並同步 `scenarios/*.json`、`manifest.json` 與 `web/news/latest_candidates.json`。
- **每日即時新聞擷取與雙模式評分（v2.1）**：
  - [`scripts/ingest_news.py`](scripts/ingest_news.py)：抓取免金鑰 GDELT 2.0 與跨立場 RSS，執行 36h 事件叢集去重、既有劇本重複過濾與跨來源可信度計算。標題本身須與中美競爭有關；每日最多 3 則候選，依「方向明確、已簽署或生效、來源較多」的順序挑選。同主題、同類措施的報導視為同一事件；同一篇通訊社稿的轉載只算一個來源；媒體立場依所在國判定，無法判定者標為 `unknown`，不增加可信度。
  - **尚未生效的法案與措施**（審議中、待簽署、威脅或考慮中）列入候選檔的 `watchlist`，顯示在收件匣與 PR 預覽中但不計分；出現已簽署或生效的報導後才成為候選事件。判定依英文標題的關鍵詞，仍可能誤判，需人工覆核。
  - [`scripts/score_news_events.py`](scripts/score_news_events.py)：**雙模式自動切換** — 於 GitHub Repository Secrets 設定 `GEMINI_API_KEY` 即啟用 Gemini API 結構化 JSON 三視角評分；未設定金鑰時自動使用零依賴規則引擎降級（並自動過濾 `L1` 口水雜訊、強制 `gamma=1` 與 Fix 3 單一管道防呆）。
  - [`.github/workflows/ingest-news.yml`](.github/workflows/ingest-news.yml) ＋ [`scripts/preview_news_impact.mjs`](scripts/preview_news_impact.mjs)：每日 10:00（台灣時間）自動掃描，僅在出現 `L2+` 新事件時開立附「美中六維分數變化預覽表」的審查 PR，並同步至網頁端 **「即時情報收件匣」** 供一鍵試算注入。
- **真實資料管線、季度排程與閉環回測（v1.2–v1.4 方向 A）**：
  - [`evaluateClosedLoopTimeline`](packages/core/src/calibration.ts) 與 [`runBacktestBenchmark`](packages/core/src/calibration.ts)：冷戰（7 錨點）與美日半導體戰（5 錨點）走步前向回測分別降低 RMSE **5.95%**（4.15 → 3.90）與 **1.20%**（2.50 → 2.47）。
    - 這兩組錨點是編製的 0–100 分數，專案內只記錄來源名稱，沒有原始數值與換算過程，改善幅度無法回溯查證。部分錨點與真實數據方向相反：錨點認為蘇聯軍事在 1972、1979 年低於起始分，軍費數據則顯示蘇聯追上並超過美國。長期實力以真實數據為準，冷戰的靜態誤差因此由 1.94 升為 3.16；縮短半衰期後再升為 4.15，因為這組錨點假設衝擊會維持多年。
  - **長期實力與新聞衝擊分開計分**：每個快照同時回傳長期實力（`totalStrengthA/B`，基準分加長期趨勢）、新聞衝擊（`totalShockA/B`，事件造成的短期局勢壓力）與兩者合計（`totalAbsA/B`）。只有長期實力以年度數據檢驗；新聞衝擊不代表國力預測。遊戲對戰使用合計分數。
  - **中美真實數據基準**：[`runRelativeBenchmark`](packages/core/src/benchmark.ts) 以 World Bank 與 Our World in Data 的年度數據，比對 2022 年以來中美差距的變化（D1–D4，取每年年底分數）。**長期實力 RMSE 0.43，優於「分數不變」對照的 0.75，10 個比較點中 8 個方向正確；** 但 D4（軍費）單獨看仍輸給對照。新聞衝擊單獨計為 0.98，比「分數不變」差；合計為 0.47，略遜於只用長期實力。比較點很少，且換算比例（比值約變 10% 計 1 分）為假設值。
  - **新聞衝擊基準**：[`runTensionBenchmark`](packages/core/src/tension.ts) 把「新聞壓力」（事件強度依半衰期衰減後的總和）與逐月的地緣政治風險指數（GPR，Caldara & Iacoviello 2022，CC BY）比較，並以錯開事件日期當對照。**高低水準只有微弱關聯：相關係數為冷戰 0.24（6% 的錯開日期也能一樣好）、中美 0.15（17%，還不能確定）。** 現行半衰期（L2 30 天、L3 90 天、L4 180 天）就是參考這項比較縮短的，舊值 45／270／1800 天的相關係數為 -0.01 與 -0.07；因此這裡的改善不是獨立驗證，冷戰 1969 年後的檢驗也只有 0.12。 時間點方面，冷戰事件前後緊張度 +63%（一般月份 +9%），中美 +14%（一般月份 +6%），但中美只有 36 種錯開方式可比，其中 3% 也能一樣好，屬於邊緣結果，證據薄弱。GPR 衡量戰爭與軍事風險，看不出哪一方得利，因此不驗證新聞衝擊的方向，也不用於美日劇本。
  - **歷史數據**：冷戰與美日劇本以可選欄位 `history` 記錄當年真實數據換算的長期實力變化，是紀錄而非預測。冷戰為 D2 GDP（1947–1991）、D3 能源（1965–1991）、D4 軍費（1947–1988）；美日為 D1 專利、D2 GDP、D3 能源、D4 軍費（1980–1995）。範圍外維持不變，其他維度沒有合適數據，維持基準分。蘇聯軍費為估計值，1989 年起疑似更換估算方法，因此只用到 1988 年。不採用趨勢外推，因為測試中冷戰輸給「差距不變」，美日只略勝。
  - **長期趨勢**：劇本可選欄位 `trend` 依日期加上新聞未反映的緩慢變化，與新聞影響分開回傳（`trendGap`）。中美劇本的 D1–D4 以 2017–2022 年數據估計，不使用之後的數據；D5、D6 無合適數據，不加趨勢。2026–2030 推演會外推同一趨勢，超出已檢驗的 2023–2025 年範圍。更新基準資料後若趨勢改變，測試會提示同步修改劇本。
  - [`scripts/fetch_open_data.py`](scripts/fetch_open_data.py) ＋ [`.github/workflows/update-anchors.yml`](.github/workflows/update-anchors.yml)：每季自動抓取公開免金鑰 World Bank WDI 指標並發起審查 PR。
- **可玩大戰略模式與跨引擎橋接 SDK（v1.3–v1.5 方向 B）**：
  - [`game_rules.ts`](packages/core/src/game_rules.ts)：7 張平衡策略卡（每回合 3 AP）與 5 種終局判定；[`scripts/engine_bridge.mjs`](scripts/engine_bridge.mjs) 供 Python、Unity C# 與 Godot GDScript 直接呼叫。
- **多極板塊、二階傳導與 2026–2030 分支推演樹（v2.0 方向 C）**：
  - [`multipolar.ts`](packages/core/src/multipolar.ts) ＋ [`scripts/run_branches.mjs`](scripts/run_branches.mjs)：比較 2026–2030 三條推演路徑與第三極自主度，並支援網頁一鍵「載入續玩」銜接至大戰略對決模式。

---

## 專案架構 · Repository Structure

```text
CompetitionSimulatorGeopoliticworld/
├── packages/core/
│   ├── src/
│   │   ├── types.ts            # 完整 TypeScript 資料型別 (含 v2.0 networkLinks / regionalBlocs / branches)
│   │   ├── engine.ts           # 純邏輯評分引擎 + 二階供應鏈／區域網路傳導
│   │   ├── calibration.ts      # 後設校正、線上閉環校正與 RMSE 回測
│   │   ├── benchmark.ts        # 以真實年度數據檢驗中美差距變化，並與「分數不變」對照
│   │   ├── tension.ts          # 比較新聞壓力與每月緊張度指數
│   │   ├── comparison.ts       # 跨時代結構對照與餘弦相似度
│   │   ├── session.ts          # 回合制遊戲模組狀態機 (SimulationSession, 觸發器, undo, save/load)
│   │   ├── bots.ts             # 策略 AI (SwingProxyBot, WeakestDimensionBot, runAutoMatch)
│   │   ├── game_rules.ts       # 行動點戰略卡 (ACTION_CARDS) 與多結局勝利判定 (evaluateGameOutcome)
│   │   ├── multipolar.ts       # 第三勢力板塊自主度與 2026-2030 多分支情境樹引擎
│   │   └── index.ts            # Barrel export
│   └── test/
│       ├── engine.test.ts      # Node 22 原生測試套件 (29 項完整測試)
│       └── safe_html.test.mjs  # 網頁外部文字跳脫與 HTML 產生方式檢查
├── schemas/
│   └── scenario.schema.json    # JSON Schema (Draft 2020-12) 劇本驗證規範
├── scenarios/
│   ├── us_cn_2022_2026.json    # 中美博弈 (12 事件 × 37 國 × 8 傳導走廊 × 3 第三極板塊 × 2026-2030 三分支)
│   ├── cold_war_1947_1991.json # 美蘇冷戰 1.0 (16 事件 × 7 基準錨點)
│   ├── us_jp_1980_1995.json    # 美日半導體貿易戰 (8 事件 × 5 基準錨點 + 觸發器)
│   └── game_mod_template.json  # 策略遊戲模組範本 (含 triggers 與 3D visualLayers)
├── examples/
│   └── python_bridge_demo.py   # Python 透過 stdio JSON-Lines 驅動核心引擎範例
├── data/
│   ├── anchors/latest_us_cn_anchors.json # 公開硬數據錨點快照 (每季自動更新)
│   ├── benchmarks/us_cn_2022_2026.json   # 中美基準原始數值與來源
│   ├── benchmarks/tension_*.json         # 每月 GPR 緊張度指數（CC BY，含引用來源）
│   ├── history/*.json                    # 冷戰與美日歷史數據原始數值與來源
│   └── news/latest_candidates.json       # 每日自動擷取之中美 L2+ 候選事件收件匣
├── scripts/
│   ├── build_web.mjs           # 零依賴編譯 packages/core -> web/core/ 並同步劇本與新聞收件匣
│   ├── ingest_news.py          # 即時新聞抓取 (GDELT 2.0 + 跨立場 RSS) 與叢集去重 CLI
│   ├── score_news_events.py    # 雙模式評分引擎 (Gemini REST API / 零金鑰規則降級 + Fix 1-4 防呆)
│   ├── news_direction.py       # 由標題判定行動方與行動類型；無法判定時方向設 0 並標示人工判定
│   ├── test_ingest_news.py     # 新聞分群、媒體立場與觀察名單測試 (npm run test:data)
│   ├── test_news_direction.py  # 新聞方向判定與規則評分測試 (npm run test:data)
│   ├── promote_news.py         # 將審核後的新聞寫入正式劇本（檢查格式、重複、方向與資料來源）
│   ├── test_promote_news.py    # 新聞寫入劇本測試 (npm run test:data)
│   ├── count_new_candidates.py # 比對既有收件匣與歷次每日新聞分支，避免重複開立審查 PR
│   ├── preview_news_impact.mjs # 以 TS 核心試算候選新聞合入前後美中分數 Diff 報告
│   ├── engine_bridge.mjs       # 跨語言 JSON-Lines Stdio RPC 橋接器 (Unity/Godot/Python)
│   ├── run_branches.mjs        # 2026-2030 多分支推演樹與第三極自主度 CLI
│   ├── validate_scenarios.py   # 驗證所有 scenarios/*.json 規則與參照完整性
│   ├── calibrate_weights.py    # Python 後設校正 CLI
│   ├── run_backtest.mjs        # 閉環校正 RMSE / MAE 回測基準 CLI
│   ├── fetch_benchmark.py      # 抓取中美基準的原始年度數據（失敗時不覆寫、不使用替代資料）
│   ├── fetch_history.py        # 抓取冷戰與美日的歷史年度數據（不使用替代資料）
│   ├── apply_history.mjs       # 將歷史數據換算後寫入劇本 (npm run history:apply)
│   ├── test_fetch_history.py   # 歷史資料解析測試 (npm run test:data)
│   ├── test_fetch_benchmark.py # 基準資料解析測試 (npm run test:data)
│   ├── run_benchmark.mjs       # 中美真實數據基準報告 CLI
│   ├── fetch_tension.py        # 抓取 GPR 指數（需 pip install xlrd）
│   ├── test_fetch_tension.py   # GPR 資料解析測試 (npm run test:data)
│   ├── run_tension.mjs         # 新聞壓力與真實緊張度比較 CLI
│   ├── fetch_open_data.py      # 公開硬數據抓取與正規化 CLI
│   ├── draft_event.py          # 新聞轉標準事件草稿與 LLM 提示詞生成器
│   └── run_bot_match.mjs       # AI vs AI 回合制對戰沙盤 CLI
├── web/
│   ├── index.html              # 統一核心版 2D Equal Earth + 3D 地球儀 + 大戰略對決 + 多極分支 + 即時情報收件匣
│   ├── core/                   # 自動同步自 packages/core/src 的瀏覽器 ESM 模組
│   ├── scenarios/              # 自動同步自 scenarios/ 的 JSON 與 manifest.json
│   └── news/                   # 自動同步自 data/news/latest_candidates.json
├── .github/workflows/
│   ├── ci.yml                  # 自動執行 npm run check 與型別檢查
│   ├── pages.yml               # 部署 web/ 至 GitHub Pages
│   ├── ingest-news.yml         # 每日 10:00 (台北時間) 自動掃描中美即時新聞並開立帶影響預覽之審查 PR
│   └── update-anchors.yml      # 每季自動抓取公開硬數據並發送更新 PR
└── docs/
    ├── game_engine_sdk.md      # 跨引擎串接指南 (TypeScript / Python / Unity / Godot)
    ├── v1_scoring_spec.md
    ├── route_a_scoring_stress_test.md
    └── cold_war_comparison_model.md
```

---

## 快速開始 · Quick Start

環境需求：**Node.js >= 22.6** 與 **Python >= 3.10**（零外部套件依賴，無需 `npm install`）。型別檢查 `npm run typecheck` 為開發選用，需先執行 `npm ci`。

```bash
# 1. 一鍵驗證全部流程（前核心同步 + 單元測試 + 劇本驗證 + 後設校正 + 冷戰 RMSE 回測 + 硬數據正規化 + AI 對戰）
npm run check

# 2. 修改 packages/core/src/ 或 scenarios/ 後重新建置瀏覽器包
npm run build:web

# 3. 執行冷戰 1947-1991 走步前向閉環校正回測（RMSE / MAE）
npm run backtest

# 3b. 中美真實數據基準（更新資料後需重新執行 npm run build:web）
npm run benchmark:uscn
python3 scripts/fetch_benchmark.py

# 新聞壓力與 GPR 緊張度比較
npm run benchmark:tension

# 3c. 更新冷戰與美日的歷史數據
python3 scripts/fetch_history.py && npm run history:apply && npm run build:web

# 4. 抓取公開硬數據（離線展示 / 即時 World Bank WDI API）
python3 scripts/fetch_open_data.py --offline-demo
python3 scripts/fetch_open_data.py --live --out /tmp/us_cn_anchors.json

# 5. 新聞轉標準事件 JSON（或輸出 LLM 結構化擷取提示詞）
python3 scripts/draft_event.py --print-llm-prompt

# 5b. 將審核後的新聞寫入正式劇本（先列出候選，再寫入；--dry-run 只檢查）
npm run news:promote -- --list
npm run news:promote -- NEWS_CL_1234ABCD
npm run news:promote -- NEWS_CL_1234ABCD --regime unilateral --dirs D4=0,1  # 方向待判定時自行指定「美方,中方」

# 6. 執行策略遊戲模組 AI 對戰沙盤（含門檻連鎖事件觸發）
npm run sim:bots

# 7. 本機啟動互動戰情面板（支援 Equal Earth 2D / 3D 地球 / 拖曳載入自訂 JSON 劇本）
python3 -m http.server 8080 --directory web
```

---

## 作為遊戲模組使用 · Authoring a Custom Game Mod

```ts
import { readFileSync } from "node:fs";
import {
  SimulationSession,
  SwingProxyBot,
  WeakestDimensionBot,
  runAutoMatch,
} from "./packages/core/src/index.ts";

const mod = JSON.parse(readFileSync("./scenarios/game_mod_template.json", "utf8"));
const session = new SimulationSession(mod, { seed: 2026, daysPerTurn: 30 });

// 玩家或遊戲系統注入決策，自動檢核 triggers 連鎖事件
const turn1 = session.applyAction({
  actor: "A",
  title: "Sol Forward Fleet Patrol",
  dim: "D4",
  targetProxyIso: "MRS",
  dSec: 8,
  dEco: 5,
});
console.log("Fired Triggers:", turn1.firedTriggers);

// 支援存檔／讀檔與撤銷，或直接跑 AI 對戰沙盤
const savedJson = JSON.stringify(session.saveState());
const match = runAutoMatch(mod, SwingProxyBot, WeakestDimensionBot, 5, { seed: 2026 });
console.log("AI Match Winner:", match.winner, "Final Spread:", match.finalSpread.toFixed(2));
```

---

## 授權條款 · License

[MIT License](LICENSE)
