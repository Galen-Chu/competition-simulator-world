# 大國博弈即時量化引擎 v1.0 正式規格書（Scoring Engine & Schema Spec）

本規格書為 **路線 A 壓力測試驗收通過後** 之正式定案（v1.0），同時作為 **路線 B 互動世界地圖戰情面板** 與未來自動化新聞／硬數據管線的單一計算標準（Single Source of Truth）。

---

## 1. 系統架構與雙層狀態空間模型

```mermaid
flowchart TD
    News["高頻新聞流 / 歷史大事記"] --> LLM["AI 多視角結構化評分<br/>(美方 / 中蘇方 / 第三方客觀摘要)"]
    LLM --> Engine["v1.0 評分引擎<br/>(跨維度分攤 + 衰減 + 代理國單一通道)"]
    Hard["季／年度硬數據錨點 B(Tk)"] --> Engine
    Engine --> Abs["絕對國力視圖 (0–100)<br/>套用 P>88 飽和阻尼"]
    Engine --> Rel["相對消長視圖 (基期=100 / 淨差)<br/>無阻尼反映真實動能"]
    Engine --> Map["全球與代理國版圖<br/>(安全軸 × 經貿軸 雙光譜 + 對沖張力)"]
    Hard --> Calib["硬數據後設判定校正<br/>殘差 ε → 重錨 + 吸收折減 + 權重 w' 學習"]
    Engine --> Calib
    Calib -.->|"更新事件權重 w_type"| Engine
```

---

## 2. 六大一級國力維度定義（Dimensions）

| 代碼 | 維度名稱 | 核心子支柱 | 硬數據錨點（季／年） |
| :--- | :--- | :--- | :--- |
| **`D1`** | **前沿科技、太空與生技** | 理論物理／光通訊／量子、AI 與先進半導體、可重複使用火箭與深空能力、醫藥生技創新 | 先進製程市佔、頂尖 AI 與物理／量子論文專利、年度入軌有效載重（噸）、生技臨床與核准數 |
| **`D2`** | **經濟金融與戰略供應鏈** | GDP／貿易與金融結算霸權、無人機與軍民兩用硬體製造、原料藥（API）、商業海陸空運與造船 | 名目與 PPP GDP、SWIFT 結算佔比、全球造船完工噸位、關鍵製造與 API 出口份額、FDI |
| **`D3`** | **能源、資源與氣候規則** | 油氣定價權／核電與核融合、綠能儲能與特高壓電網、稀土／鋰／銅關鍵礦產、碳關稅與環保規則權 | 能源自給率、發電與綠能裝機增速、關鍵礦產精煉市佔、綠色貿易規則覆蓋率 |
| **`D4`** | **軍事與戰略威懾** | 傳統三軍與核三位一體、無人與機械軍團、海陸空戰略投送與航道控制、外太空軍事（星座／ASAT／導航）、網電與海纜 | 國防預算、海空與戰略空運投送噸位、在軌軍用與通訊衛星數、海外基地與關鍵海峽節點數 |
| **`D5`** | **外交與代理版圖** | 正式同盟條約、周邊與代理國雙軸位移、對外基建融資、國際組織話語權、人道救災外交 | 防衛條約網絡、UN 關鍵投票一致率、代理國加權親向總分、對外融資規模 |
| **`D6`** | **內部韌性與社會軟實力** | 媒體資通訊與短影音演算法外宣、對內認知整合與抗滲透、災害預警防治與復原力、人口與人才淨流入 | 全球社群／短影音 MAU 市佔、影視遊戲出海額、跨國好感度民調、重大災害經濟損失／復原週期、人才淨流入 |

---

## 3. v1.0 正式計分數學模型（納入 4 項驗收修正）

### 3.1 單則事件在維度 $d$ 的原始衝擊（無阻尼，用於「相對動量」）
$$\text{RawImpact}_{c,d}(e) = \text{Dir}_{c,d} \times S_{\text{level}} \times M_{\text{mag}} \times C_{\text{cred}} \times w_{\text{cat}} \times \gamma_d \times \sigma_{c,d}$$

* **層級基礎能量 $S_{\text{level}}$ 與半衰期 $H_{\text{level}}$**：
  * `L1`（敘事／表態）：$S = 0.3$，$H = 7\text{ 天}$
  * `L2`（戰術／摩擦／提案）：$S = 1.2$，$H = 30\text{ 天}$
  * `L3`（制度／契約／技術里程碑）：$S = 3.0$，$H = 90\text{ 天}$
  * `L4`（歷史結構轉折／戰爭／體制崩潰）：$S = 7.0$，$H = 180\text{ 天}$
  * 半衰期依真實緊張度消退的速度設定：`L4` 以 1947–1968 年的冷戰 GPR 數據挑選（120–270 天差異不大）；`L3` 只依據中美數據，`L2` 配合縮短，兩者依據較弱。長期後果應反映在長期實力，不靠延長半衰期。
* **跨維度能量守恆**：$\sum_d \gamma_d = 1.0$。
* **時間衰減**：事件在觀測時間 $t \ge t_e$ 的留存率為 $\text{decay}(e, t) = 2^{-(t - t_e) / H_{\text{level}}}$。

### 3.2 修正 1：飽和阻尼門檻延後至 `88` 且雙軌解耦
* **相對動量軌（Relative Momentum / Base=100）**：直接使用 $\text{RawImpact}_{c,d}(e)$，**不套用阻尼**，確保強國擴大領先時動能完整呈現。
* **絕對國力軌（Absolute Score, `0–100`）**：套用溫和邊界阻尼 $f_{\text{sat}}$ 防止爆破上限：
  $$f_{\text{sat}}(P, \text{Dir}) = \begin{cases} \max\!\left(0.45,\; \dfrac{100 - P}{12}\right), & \text{if } \text{Dir} > 0 \text{ and } P > 88 \\[6pt] \max\!\left(0.45,\; \dfrac{P}{12}\right), & \text{if } \text{Dir} < 0 \text{ and } P < 12 \\[6pt] 1.0, & \text{otherwise} \end{cases}$$

* **長期實力與新聞衝擊**：絕對分數同時拆成兩部分回傳。長期實力＝基準分加上劇本的 `trend`（推估趨勢，用年度數據檢驗）或 `history`（當年的歷史數據）；新聞衝擊＝絕對分數減長期實力，代表事件造成的短期壓力，不是國力預測。

### 3.3 修正 2：賽局型態標籤（Regime Tagging）防雙輸誤判
每則事件在系統中強制標註 `regime`：
* `zero_sum`（此消彼長：`+ / -`）
* `lose_lose`（雙輸消耗：`- / -`，前端強制亮起雙輸警示，禁止單獨顯示綠色淨差距）
* `win_win`（雙贏競速：`+ / +`，比較增速差）
* `unilateral`（單邊事件：如單國重大天災或內政事件）

### 3.4 修正 3：代理國雙軸光譜與「單一計分通道」互斥規則
每個周邊／代理國 $k$ 維護雙軸狀態（`-100 極親中/蘇` ↔ `0 中立` ↔ `+100 極親美`）：
* **安全軸** $A^{\text{sec}}_k$、**經貿軸** $A^{\text{eco}}_k$
* **綜合親向度**：$A_k = 0.5\,A^{\text{sec}}_k + 0.5\,A^{\text{eco}}_k$
* **對沖張力指數**：$T_k = \left|A^{\text{sec}}_k - A^{\text{eco}}_k\right|$（$T_k \ge 55$ 時於地圖標註「高度對沖張力外框」）
* **嚴格互斥規則**：當事件屬於「代理國陣營位移」時，其對中美本體 `D5`（外交）與相關 `D4/D2` 的影響**僅透過代理國位移乘以戰略槓桿** $\Delta P_{c,d} = \pm \Delta A_k \cdot L_{k,d}$ 單一管道計入，事件主體不再重複加計同一維度。

### 3.5 修正 4：硬數據重錨、吸收折減與後設權重學習
當結算點 $T_{k+1}$ 的新硬數據 $B_{c,d}(T_{k+1})$ 公布時：
1. **計算殘差**：$\epsilon = \big(B_{c,d}(T_{k+1}) - B_{c,d}(T_k)\big) - \Delta N_{\text{pred}}$
2. **權重回饋更新**（學習率 $\eta = 0.20$，權重鎖定 `[0.70, 1.30]`）：
   $$w'_{\text{cat}} = \text{clip}\!\left(w_{\text{cat}} \cdot \left(1 + \eta \cdot \frac{\epsilon}{\sum_j |N_j|} \cdot \text{sgn}(N_{\text{cat}}) \cdot \frac{|N_{\text{cat}}|}{\overline{|N|}}\right),\; 0.70,\; 1.30\right)$$
3. **吸收折減（Absorption Reset）**：重錨至 $B_{c,d}(T_{k+1})$ 後，該期間內已被硬數據反映的短週期事件（關稅、貿易、災害損失）吸收率 $\alpha_{\text{abs}} = 1.0$（歸零不重複計算）；具長尾延遲發酵特性的結構事件（量子、新簽基地、軍艦開工）保留未發酵殘餘（$\alpha_{\text{abs}} = 0.6$，僅留 `40%` 延續至下期）。

---

## 4. 標準資料結構（JSON Schema）

以下結構同時驅動前端戰情面板與未來後端自動化抓取／AI 評分管線：

```json
{
  "GeopoliticalEvent": {
    "id": "M1_2023_CHIP_EXPORT",
    "era": "us_cn | cold_war",
    "date": "2023-01-28",
    "title": "美荷日擴大先進半導體與光刻機出口管制",
    "level": "L3",
    "category": "export_control_sanction",
    "regime": "zero_sum | lose_lose | win_win | unilateral",
    "magnitude": 1.5,
    "credibility": 1.0,
    "absorption_rate": 0.6,
    "location": { "iso": "NLD", "lat": 52.1, "lon": 5.3, "arc_to": ["USA", "CHN", "TWN", "JPN"] },
    "impacts": [
      { "dim": "D1", "gamma": 0.50, "dir_a": 1, "sigma_a": 0.70, "dir_b": -1, "sigma_b": 1.00 },
      { "dim": "D2", "gamma": 0.30, "dir_a": -1, "sigma_a": 0.30, "dir_b": -1, "sigma_b": 0.90 }
    ],
    "proxy_shifts": [
      { "iso": "NLD", "d_sec": 8, "d_eco": 6 },
      { "iso": "JPN", "d_sec": 6, "d_eco": 5 }
    ],
    "perspectives": {
      "side_a": "美國視角：結合盟友卡住先進製程瓶頸，延緩對手 AI 與軍用晶片追趕。",
      "side_b": "中方視角：科技圍堵加速國產替代決心，但短期先進製程擴產受阻。",
      "neutral": "客觀拆解：科技差距短期擴大，但美荷日設備商同時承擔中國營收流失。"
    },
    "sources": ["Reuters", "Nikkei Asia", "CSIS"]
  },
  "ProxyCountryState": {
    "iso": "PHL",
    "name": "菲律賓",
    "region": "第一島鏈／南海",
    "a_sec": 72,
    "a_eco": -15,
    "leverage": { "D1": 0.00, "D2": 0.008, "D3": 0.005, "D4": 0.025, "D5": 0.030, "D6": 0.005 }
  },
  "CalibrationRecord": {
    "period": "2023 Q1 → 2024 Q1",
    "actor": "CHN",
    "dim": "D2",
    "b_start": 84.0,
    "dn_pred": -0.60,
    "b_obs": 84.8,
    "residual": 1.40,
    "weight_updates": [
      { "category": "rhetoric_l1", "w_old": 1.00, "w_new": 0.974 },
      { "category": "export_control_sanction", "w_old": 1.00, "w_new": 0.940 },
      { "category": "industrial_capacity", "w_old": 1.00, "w_new": 1.069 }
    ]
  }
}
```
