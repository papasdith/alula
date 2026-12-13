# Alula 交更紙（Handoff Notes）

> 更新時間：2026-12-14 00:47（HKT）  
> 線上正式網址：`https://alula-hk.vercel.app`  
> GitHub Repo：`https://github.com/papasdith/alula.git`  
> Supabase Project：`https://kcxlkugsixtazwjkysve.supabase.co`（本機 `.env.local` 與 Vercel Production 環境變數已對齊）

---

## 1. 今輪已完成項目（Phase 4A ＋ Phase 4B/5 ＋ Phase 5A）

### A. 品牌與部署（Alula 上線）
- 正式更名為 **Alula**，換上雀仔沾水筆 Logo（`public/alula-logo.jpg`），同步設為 Favicon 及 iPad 主畫面 App Icon。
- 全站統一為 **Alula 溫潤宣紙風**（`#F6F2EA` / `#FAF6EE` 宣紙底、`#E7DFD1` 暖邊框、`#1C1917` 墨炭黑、`#CE8461` 暖陶紅點綴、`#D9381E` 批改硃砂紅）。
- 支援真網址路由：`/`、`/lesson/:lessonId/prep`、`/lesson/:lessonId/grading`、`/l/:workCode`、`/l/:workCode/:studentKey`——**F5 重整停留在原頁，瀏覽器「上一頁」真正回到上一頁**。

### B. 學生端作答頁（`/l/:workCode` → `/l/:workCode/:studentKey`）
- 學生輸入班號（選填）＋姓名即可入座並取得個人專屬連結（同機記憶上次身份一鍵續寫）。
- 精簡學生工具列（零批改字眼）：**書寫筆**（7 色無紅＋彩虹自訂調色盤）、**螢光筆**（與老師共用 6 色透亮螢光＋自訂調色盤）、**文字輸入**（照顧未帶 Apple Pencil 學生）、**橡皮擦**、**捲動**、**復原／重做**、**防誤觸**。
- **分色每題得分顯示**：老師未給分前保持純淨紙張；老師一給分即免 F5 自動顯示分色唯讀得分框（🟢 滿分／🟠 部份／🔴 0 分）與頂部總分膠囊（點擊展開各題得分）。
- 支援舉手求助、複製個人連結與**學生自行匯出個人 PDF**（供交上 Google Classroom）。

### C. Supabase 雲端同步與老師帳號
- 完整雲端資料表、RLS 權限、`GRANT` 授權與安全入座／續寫 RPC 已整合於 `supabase/schema.sql`。
- 老師端支援 Email 登入、註冊、**忘記密碼重設**與登出；學生端自動使用 Anonymous Sign-In（免註冊）。
- **Supabase Realtime 免 F5 雙向即時同步**（學生新入座、舉手、筆跡、老師母版解題、紅筆批改與分數），並配合切回分頁自動補拉與無學生 5 秒輪詢雙重保險。

### D. 老師批改與備課操作升級
- **老師畫筆與螢光筆色盤徹底分離**（9 色高對比畫筆＋6 色透亮螢光筆＋彩虹自訂調色盤，絕無黑色螢光筆）。
- **老師批改頁多選項高清 PDF 匯出**（`TeacherExportPdfModal.tsx`）：自選範圍（全份功課／僅目前文件／僅目前頁）、圖層（學生、紅筆、貼紙、每題分色得分框、母版）、頁首「總分＋姓名＋本頁得分」、右側得分邊欄與匿名範文模式。
- **「文件與功課設定管理」彈窗內置學生 Link 與 QR Code**，免退回總覽頁即可派發。
- **清爽分色小徽章（無大框）與智慧單一版 PDF**：老師給分後，學生頁與學生匯出 PDF 自動出現清爽分色小徽章（🟢 滿分／🟠 部份／🔴 0 分，不畫礙眼大框）與頁首總分摘要；學生端統一智慧單一版本一鍵匯出（免交錯版）。
- **批改頁浮動膠囊手感升級**：`100% 縮放` 移至左下角，`上一題／下一題（頁）` 移至右下角，**輕點中間 `Q3 3/3` 或頁碼彈出快速跳題／跳頁選單**，左右掣亦支援長按連跳。

---

## 2. 驗證狀態
- `npx tsc -b`：0 errors
- `npm test`：9/9 tests passed（`studentRoute.test.ts` + `markingScheme.test.ts`）
- `npm run build`：成功（`pdf-lib` 已改動態載入，主包精簡）
- 注意：推上 GitHub 後，Vercel 會自動部署至 `https://alula-hk.vercel.app`。

---

## 3. 聽日做咩（Tomorrow's Plan）
1. **iPad 真機實戰測試（第一步）**：
   - 用 iPad 開 `https://alula-hk.vercel.app` 實測老師備課、派 QR、學生 iPad 手寫＋打字、跨機免 F5 即時同步、老師紅筆給分、學生匯出含分數 PDF，記錄所有真機手感微調。
2. **開工做 Phase 5B（依優先次序）**：
   - **Classkick 風格全班批改總覽（`VIEW WORK` 矩陣）**：學生 × 頁數即時縮圖、頂部每頁得分率色條、每行直接有「匯出 PDF」同「複製純預覽唯讀 Link」掣、撳格即跳改卷。
   - **氣泡註解（Pin Comment）雙軌評語系統**：紙面釘編號小氣泡（`①`、`②`）寫長評語零遮字，匯出 PDF 自動整齊排入右側備註欄。
   - **純預覽唯讀連結（`/v/:workCode/:studentKey`）**：鎖死防誤改，支援檢視開關，供查簿與 Excel 成績表引用。
   - **Google 帳號登入（含每份功課老師開關 `requireGoogleLogin`）**：學生一鍵以學校 Google 登入（自動帶出學校顯示名稱與電郵 `/l/:workCode/:email`，右上角附登出掣），老師可逐份功課開關是否強制 Google 登入（關閉時保留手動輸入作後備）；老師端同時支援 Google 與 Email/密碼登入（白名單保護防學生誤入）。
   - **彈性計分與自由公式（借鏡《呼吸片語》）**：支援無框直接打總分＋自訂滿分（如 `/100`），並可自由設定折算／加權公式（Equation）或分項給分。
3. **🎨 網頁裝修（UI/UX 大執備註）**：
   - 目前外觀只完成基礎宣紙色統一，**尚未係老師最鍾意嘅風格**；之後會安排專門一輪「網頁大裝修」，參考姊妹作《呼吸片語 The Full Cup》嘅紙張微噪點、手作文具與書卷留白質感，全面重新打磨總覽頁（Dashboard）、工作台與整體視覺細節。

---

## 4. 後續待辦（Phase 6A → 6B）
2. **Phase 6A — 純預覽唯讀頁、查簿清單與成績分析表**：
   - **學生 PDF 統一智慧單一版本**（不給學生揀選項免交錯版；自動依批改／氣泡備註狀態加上總分頁首、分色得分框與右側備註欄）。
   - **純預覽唯讀連結（`/v/:workCode/:studentKey`）**：徹底鎖死防誤改，支援檢視模式切換（分色得分框／紅筆貼紙／右側備註欄／老師母版）。
   - 查簿用 Link 清單（PDF / Word `.docx`）＋ **全班多工作表 Excel（`.xlsx`）成績表**（每位學生列附可點擊之唯讀卷面 Link，方便學校／科主任查簿）。
3. **Phase 6B（最後收尾）— 雙批改模式入口分流與模式 B（30 份已做卷批次匯入）**：
   - 老師總覽表模式 A／模式 B 入口分流；30 份已做卷 PDF 批次上傳、認卷改名、基準卷一鍵比例套框與整頁位移微調（資料結構已預留 `Lesson.mode`、`customBaseImageUrl`、`pageOffsetX/Y`）。
