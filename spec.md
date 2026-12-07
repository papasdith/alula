# 中文科互動工作紙與實時課堂批改系統 — 正式開發規格書

## 0. 開發者背景與核心鐵律（MUST FOLLOW）
- **使用場景**：日校中文科老師於 iPad / 電腦日常教學使用（類似 Goodnotes Education + Classkick 核心體驗）。
- **技術棧**：Vite + React + TypeScript + Tailwind CSS + Supabase（Postgres / Storage / Realtime / Auth）+ `pdfjs-dist` + `pdf-lib` + `jszip` + `xlsx` (SheetJS)。
- **明確不做**：**不需要 AI 批改 / OCR 功能**（成本考量，完全不納入）。
- **⚠️ 嚴格反 Spaghetti Code 鐵律（絕對禁止貪方便）**：
  1. **嚴禁單一巨型檔案**：任何元件或模組超過 ~250–300 行必須拆分子模組。
  2. **嚴格單向分層依賴**：`ui/` → `features/` → `store/sync/` & `canvas/` & `pdf/` → `core/`。`core/` 絕對不可 import DOM、React 或任何第三方 UI 庫。
  3. **畫布引擎與 React UI 完全解耦**：筆畫繪製、PointerEvent、縮放、裁切、橡皮擦邏輯全部封裝於 `src/canvas/`，React 只負責派發指令與渲染工具列，不可在每次筆畫移動 (`pointermove`) 時觸發 React 整頁 re-render。
  4. **禁止「直接覆蓋塗白」式假橡皮擦**：所有圖層獨立管理，橡皮擦必須從資料層移除對應筆畫物件並觸發該層重繪。
  5. **分階段開發**：必須按本文第 6 節的 Phase 1 → Phase 6 逐步交付，每次只做一個 Phase，等我驗收後才進下一步。

---

## 1. 系統資料層級架構（5 層結構）
```text
Teacher Dashboard（老師總管理後台：管理所有 Classwork Code 功課）
 └── Lesson（單一堂課／功課，具備獨立 Classwork Code，如 CHI-2026、標題、建立日期、狀態）
      └── Document（功課內的多份文件，如「閱讀材料」、「答題紙」，支援獨立上載 PDF/JPG/PNG、改名、刪除）
           └── Page（每份文件內的頁面，支援自由排序、個別刪除、加空白頁）
                ├── AnswerZones（框選答題區：Q1, Q2...，歸一化座標 0..1，可設滿分）
                ├── MasterLayer（老師母版解題層：筆跡＋文字，即時同步給全班學生唯讀顯示）
                └── StudentDocs（每位學生的獨立作答紀錄，按 Code + 名字/學號綁定）
                     ├── StudentLayer（學生筆跡＋文字）
                     ├── FeedbackLayer（老師批改筆跡＋文字）
                     ├── Stickers（符號貼紙／分數貼紙／書籤 Tag 貼紙）
                     └── Scores（每題／每份文件的數字分數紀錄）
