# MarkingBoard 系統架構地圖（ARCHITECTURE.md）

> **核心原則：架構隔離（改外觀絕不影響邏輯與資料）**
> 本專案為日校中文科老師日常教學與 iPad 批改設計。日後微調配色、字體、工具列位置或畫面質感時，只需修改 `src/components/` 或 `src/pages/`，絕不會改壞計分公式、座標定位或本機／雲端存檔。

---

## 目錄分工地圖

```text
src/
├── core/                         # 【鎖死保護區：核心大腦】純邏輯，絕不包含任何 UI 樣式或 React
│   ├── types.ts                  # 全域領域型別（Lesson, Document, Page, AnswerZone, MarkingScheme, Stroke, TextBox, StickerItem, StudentDoc, ScoreRecord）
│   ├── constants.ts              # 紙張與墨水色盤、貼紙庫（符號／分數／書籤嚴格分離）、Work Code 正規化
│   ├── coords.ts                 # 歸一化百分比 (0..1) <-> 畫布像素 / PDF 座標雙向轉換、高清匯出尺寸
│   ├── hitTest.ts                # 長寬比修正距離、筆畫命中（真橡皮擦）、貼紙命中、矩形相交判定
│   ├── history.ts                # 通用 Undo / Redo Command Stack（依頁與學生作用域隔離）
│   ├── filters.ts                # Class View 篩選邏輯與書籤 Tag 抽取
│   ├── scoreCalculator.ts        # 單題／單份文件／單生總分計分引擎（數字分數優先，與書籤分離）
│   ├── classReport.ts            # 全班多工作表成績分析彙總（供 UI 與 Phase 6 Excel 共用）
│   ├── markingScheme.ts          # 評分準則 JSON 批次貼上解析與自動配對
│   ├── index.ts                  # 統一純邏輯匯出入口
│   └── storage/                  # 本地 IndexedDB 與 PDF 分頁解析層（Phase 5 將無縫替換為 Supabase）
│       ├── localDb.ts            # IndexedDB 封裝（支援多頁高清 PDF 底圖，不受 localStorage 5MB 限制）
│       ├── localWorkspaceStorage.ts
│       ├── pdfLoader.ts          # pdfjs-dist 逐頁拆解 PDF 為獨立單頁底圖 + JPG/PNG 匯入 + 空白頁
│       ├── demoSeed.ts           # 中文科示範功課《背影》＋ 4 位示範學生手寫模擬卷面
│       ├── lessonRepo.ts         # 功課 CRUD、複製與 Work Code 唯一性檢查
│       ├── documentRepo.ts       # 多文件與單頁排序／刪頁／母版層存檔
│       ├── zoneRepo.ts           # 答題區（AnswerZone）與 Marking Scheme 讀寫及批次配對
│       └── studentRepo.ts        # 學生作答頁、老師批改層、貼紙與單題分數讀寫
│
├── canvas/                       # 【獨立手感區：畫布引擎】iPad 手勢、5 層疊加畫布、真全螢幕與蘋果筆防誤觸
│   ├── LayerRenderer.ts          # 獨立渲染底圖／母版／學生／批改筆跡層（二次貝茲曲線平滑＋壓感）
│   ├── StrokeEraser.ts           # 真橡皮擦（僅從目標圖層資料移除筆畫，絕不擦花底層，零黑影）
│   ├── ViewportGestureController.ts  # 真佈局寬度雙指捏合縮放（50%–300%）、焦點捲動平移與 Mac 觸控板支援
│   ├── fullscreenHelper.ts       # 瀏覽器原生 Fullscreen API 整合＋iPad Safari 100dvh 滿版退回機制
│   ├── AnswerZoneOverlay.tsx     # 嚴格綁定紙張 0%–100% 邊界的答題框選與左上角不遮字標籤
│   ├── TextBoxLayer.tsx          # 清晰文字框（框體平移、左右拉闊自動換行不變形、A-/A+ 改字級、支援中文 IME）
│   ├── StickerLayer.tsx          # 連續蓋印貼紙、選取拖曳搬移、雙擊（Double Click/Tap）快速刪除
│   └── WorksheetBoard.tsx        # 單頁 Fit-to-Width (85%–90%) 5 層整合畫布容器
│
├── store/                        # 【狀態管理層】Zustand 輕量狀態容器
│   ├── useWorkspaceStore.ts      # 功課列表、當前頁、學生切換、全螢幕沉浸模式（Zen Mode）與彈窗開關
│   └── useToolStore.ts           # 工具選擇、墨水色盤、貼紙 Stamp Mode、Apple Pencil 防誤觸與 Undo/Redo 狀態
│
├── components/                   # 【隨時換裝區：純 UI 與互動積木】只透過 props 接收資料，可隨時微調美感
│   ├── FloatingToolDock.tsx      # Apple 磨砂玻璃分層懸浮膠囊工具列（點選才上方彈出色盤／貼紙盤）
│   ├── MarkingSchemeCard.tsx     # 評分準則浮動卡（含一鍵給分按鈕、直接數字打分、可收合不阻寫字）
│   ├── StudentSwitcherBar.tsx    # 學生切換器（含左右極速換人浮動鈕、舉手提示與綠色分數徽章）
│   ├── StickerPalettePopover.tsx # 符號／分數／書籤 Tag 分區貼紙庫
│   ├── LessonCard.tsx            # 首頁功課卡片（備課／進入批改工作台／一鍵複製學生連結）
│   ├── LessonFormModal.tsx       # 新建與修改功課名稱／Work Code 彈窗
│   ├── LessonFilesModal.tsx      # 文件管理彈窗（多頁 PDF 獨立分頁上載、改名、追加頁、刪檔）
│   ├── BatchMarkingSchemeModal.tsx # 批次貼上外部 AI 整理之 Marking Scheme JSON 配對視窗
│   ├── PageGridModal.tsx         # 全功課按文件分組頁面總覽彈窗（支援 40+ 頁快速跳頁）
│   ├── PageOrganizerView.tsx     # 📑 頁面整理全頁視圖（前移／後移排序、刪頁、加空白頁）
│   └── ToastBanner.tsx           # 輕量浮動狀態提示條
│
└── pages/                        # 【頁面組裝層】只負責把 core + canvas + components 串接成畫面
    ├── DashboardPage.tsx         # 老師總管理後台（所有 Classwork Code 功課一覽）
    ├── PrepPage.tsx              # 同頁備課與母版解題頁（母版解題＋框選答題區＋Marking Scheme）
    └── GradingPage.tsx           # Phase 3 單人批改工作台（雙指縮放、全螢幕沉浸模式、紅筆批改與浮動評分卡）
```

---

## 嚴格依賴規則（單向不倒流）

```text
src/pages/  ──▶  src/components/  ──▶  src/core/ (只讀型別與常數)
    │
    ├──▶  src/canvas/  ──▶  src/core/
    └──▶  src/store/   ──▶  src/core/
```

1. **`src/core/`**：純邏輯與資料存取，**禁止 import 任何 React 元件或 Tailwind 樣式**。
2. **`src/components/`**：純外觀與互動積木，**只透過 `props` 接收資料與回呼函式**，不直接存取資料庫。
3. **`src/canvas/`**：只專注於單頁紙張渲染、手寫筆跡、縮放手勢與物件操作；紙張容器（Paper Container）與圖片 1:1 嚴格對齊，確保答題框與筆跡在任何縮放比例與螢幕寬度下都不會漂移。
4. **單檔精簡**：單一檔案維持在 ~250–300 行以內，保持清晰好維護。

---

## 色彩視覺系統：「紙張與墨水（Paper & Ink）」

| 用途 | 色碼 | 說明 |
| :--- | :--- | :--- |
| 畫布底色 | `#F2F2F7` | 柔和冷灰底，襯托白色工作紙邊界 |
| 主色（墨藍） | `#1E3A5F` | 深靛墨藍，穩重耐看，取代刺眼高飽和紫藍 |
| 批改紅（硃砂） | `#D9381E` | 溫潤高級硃砂紅，用於老師批註、得分與重點標示 |
| 紙張表面 | `#FFFFFF` | 純淨紙面，搭配輕量陰影凸顯真實紙張層次 |
| 懸浮工具列 | `rgba(255,255,255,0.86)` + `backdrop-filter: blur(18px)` | Apple 磨砂玻璃質感 |

---

## 永久必備核心功能規格（已鎖定，日後改版絕不可遺漏）

1. **雙軌常用評語（方式 A 評分準則卡內 ＋ 方式 B 底部貼紙庫內）全班即時同步（Shared Class Sticker Bank）**：
   - 預設必須為**乾淨空白**（絕不預塞假評語）。
   - 老師於批改任何一位學生時新增的評語／短句，即時存入該功課共用庫 `lesson.customComments`，切換至下一位學生即可一鍵蓋印／貼上，亦支援連續蓋印與雙擊刪除。
   - 方式 B「🏷️ 貼紙」抽屜僅保留精簡符號／分數／書籤 Tag（佳句、錯別字、需跟進）＋ 老師自訂短句貼紙，與方式 A「💬 常用評語」共享同一份同步資料。
2. **評分準則完整 Markdown（含 DSE 給分表格）＋ AirPlay 課堂全螢幕講解模式**：
   - 支援標準 Markdown 表格（`| 得分 | 評分準則 |`）、粗體、項目符號與參考答案（`modelAnswer`）。
   - 評分準則浮動卡右上角設「⛶ 放大全螢幕（AirPlay 講解）」按鈕，一鍵切換高清大字體全螢幕檢視（隱藏多餘工具），並可於全螢幕內直接切換題號（Q1 / Q2...）及切換「評分標準 / 老師參考答案」。
3. **備課評分與示例答案「先匯入、後框題 Match-Up」流程（已納入路線圖）**：
   - 老師備課時可先透過「批量匯入評分準則／參考答案」（貼上整份 Markdown 或 Word 文字），由系統按題號自動解析為待配對題目卡（`unassignedSchemes`：題號、滿分、評分標準、老師參考答案）。
   - 進入「🔲 框選答題區」在工作紙畫出答題框後，直接點選「待配對題目卡」一鍵 Match-Up 綁定（自動帶入題號、滿分、評分標準與示例答案），省去逐題剪貼步驟。
   - 亦保留「先框題、再於右側填寫或批量對應」的反向流程，兩種備課習慣皆順暢支援。
4. **左撇子友善雙層懸浮文具箱 ＋ 框選刪除 ＋ 左右並排長駐評分**：
   - 懸浮工具列採兩層設計：點選畫筆／螢光筆／文字時，顏色與粗幼條直接浮於正上方；支援「左／中／右」停靠切換並自動記憶（照顧左撇子老師）。
   - 選取模式支援拖曳「框選範圍」一次批次刪除多物件（筆跡、貼紙、文字），並提供「清空全頁」（單步可復原）。
   - 評分準則面板支援「— 縮小（Minimize 膠囊）」、「左右並排長駐模式（Split View，換學生／換頁不關閉、內建 Q1/Q2/Q3 快速切換、支援拖曳分隔條調整闊度）」與「左／右換邊」。
   - 紙面上的文字評語貼紙與書籤標籤皆採純淨無多餘 emoji 排版，視覺簡潔俐落。

---

## 最新開發進度與功能狀態（已同步更新）

### 已完成（Phase 1–3 ＋ 第一批 iPad 精修 ＋ 第二批 AI 評分準則庫）
- **架構與部署**：嚴格分層（`core/` 零 DOM/React、`canvas/` 紙張手勢、`components/` 純 UI、`pages/` 組裝），已配好 `vercel.json` SPA 動態路由重寫（支援 `/l/:workCode` 及 `/l/:workCode/:studentKey`）。
- **iPad 批改核心手感**：
  - 懸浮工具箱「再撳取消＝免誤觸瀏覽模式（全部工具未選中）」，安心捲動縮放 PDF 不誤劃。
  - 貼紙「同類別速選條」＋ 長按貼紙掣秒切同類符號／分數／書籤／評語。
  - 全模式精準單點任何貼紙彈出紅色「×」掣、雙擊即時刪除並支援 Undo；書籤分色（佳句綠／錯別字紅／需跟進琥珀／自訂墨藍）；文字評語採 86% 柔白底＋淺灰框＋左硃砂紅細邊，自動貼於答題框底線外側打橫向左排（零遮字）。
  - 跨平台螢幕手勢：雙指輕點復原（Undo）、三指輕點重做（Redo）、防誤觸時單指快點兩下優先切批改筆↔橡皮擦（可開關）。
  - 評分卡：單人模式底部「← 上一題／下一題 →」＋「點分後自動跳下一題」＋ 左下角浮動跳題膠囊（自動跳頁並平滑捲動對準答題框）；「含 0.5 分」開關；退出 AirPlay 講解全螢幕自動還原原本左右欄／浮動模式；左右欄支援拖曳中間分隔條調闊度；全螢幕右上角支援文件下拉切換；無填寫參考答案時自動隱藏分頁保持投屏純淨。
  - iPad PWA 修復：移除 `viewport-fit=cover` 解決最頂狀態列模糊重疊，左右浮動學生名字以原生 `non-passive touchstart` 根治長按反白選字／Copy。
- **備課頁 AI 評分準則庫（先匯入 → 拉框自動順序配對）**：
  - 1-2-3 清晰分頁（`1. 匯入 AI 評分` → `2. 編輯各題` → `3. 全卷總覽`），支援全螢幕大視窗、一鍵複製全題型 AI 提示詞、自動轉換 Tab 分隔表格、撞題號警告、全部取代二次確認。
  - Word 級即見即所得編輯器（`RichSchemeEditor.tsx`）：支援 `Cmd/Ctrl+Z` 復原與重做、乾淨貼上不移位、一鍵插 DSE 2 欄表或 6×6 格仔自訂表格、光標所在處上下插列／左右插欄／刪列／刪欄／刪表格、`Tab` 跳下一格、格仔拖拉寬高、一鍵放大全螢幕編輯。
  - 右側欄顯示全功課所有已框題目（附文件與頁碼標籤），一撳自動跨頁捲動對準答題框；拉框自動按次序綁定待配對題目，亦支援單題貼上 Markdown 局部更新。

### 待推進路線圖（Phase 4–6）
- **Phase 4（下一步）**：正式啟用「全班逐頁」與「全班逐題」批改視圖（含篩選、點擊 1.5 秒脈衝跳轉、評分卡底部自動切換為「下一位學生 →」）＋ 學生端作答頁面（掃 QR Code 入 `/l/:workCode` → 輸入學號與姓名 → 跳轉個人專屬連結 `/l/:workCode/:studentKey`）。
- **Phase 5**：接入 Supabase 雲端同步（Postgres / Storage / Realtime / 老師登入）。
- **Phase 6**：高清批改卷面 PDF 匯出（合併 PDF / 按學生拆檔 ZIP，基準寬度 ≥ 2000px）＋ 全班多工作表 Excel（`.xlsx`）成績分析報表。




