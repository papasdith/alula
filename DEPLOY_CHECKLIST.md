# Alula 上線與雲端安全設定備忘（Vercel ＋ Supabase）

本文件整理 Alula 部署至 `https://alula-hk.vercel.app` 後的兩項可選雲端安全與查簿設定，隨時可按需要啟用。

---

## 1. 封鎖陌生人進入老師後台（老師白名單）

同時保護 **前端介面** 與 **Supabase 資料庫**，學生仍可正常經功課代碼／Google 帳號作答，不會受影響。

### 步驟 A：Vercel 前端白名單（必要）
1. 打開 **Vercel Dashboard** → 進入你的 **Alula** 專案 → **Settings** → **Environment Variables**。
2. 新增變數：
   - **Key**：`VITE_TEACHER_EMAIL_ALLOWLIST`
   - **Value**：填入允許登入老師後台的電郵地址（多個電郵用半形逗號分隔，例如 `teacher1@school.edu.hk,teacher2@gmail.com`）。
3. 儲存後，到 **Deployments** 頁面按 **Redeploy**（或 `git push` 觸發重新部署）即生效。

> **本地測試同步**：如想在本地 `localhost` 測試白名單，可在專案根目錄 `.env.local` 加上同一行 `VITE_TEACHER_EMAIL_ALLOWLIST=...`。

### 步驟 B：Supabase 資料庫層鎖死（建議，雙重保險）
1. 打開 **Supabase Dashboard** → 左側選單 **SQL Editor** → **New query**。
2. 打開專案內的 [supabase/teacher_whitelist.sql](supabase/teacher_whitelist.sql)，將 SQL 內示例電郵改成你的老師電郵清單後，整段貼入 SQL Editor 按 **Run**。
3. 之後如需新增合作老師或收費訂閱老師，只需在 Supabase **Table Editor → `teacher_whitelist`** 直接新增一列電郵（設 `active = true`），免改程式碼、即時生效。

---

## 2. 科主任免登入「一條連結全班查簿專頁」（`/inspect/...`）

讓科主任／副主任只需點一條唯讀連結，毋須註冊或登入，即可翻閱全班學生已批改卷面、得分、氣泡評語並下載單生或全班 PDF。

### 設定步驟
1. 打開 **Supabase Dashboard** → 左側選單 **SQL Editor** → **New query**。
2. 打開專案內的 [supabase/class_inspection_rpc.sql](supabase/class_inspection_rpc.sql)，整段複製貼入 SQL Editor 按 **Run**。
3. 完成後，於 Alula 任何功課的 **全班總覽** 按 **「全班查簿連結」** 複製連結（格式為 `https://alula-hk.vercel.app/inspect/<WorkCode>/<8碼安全存取碼>`），直接發送給科主任即可使用。

---

## 3. Google OAuth 登入網址核對（已完成備忘）
- **Supabase → Authentication → URL Configuration**：
  - **Site URL**：`https://alula-hk.vercel.app`
  - **Redirect URLs**：包含 `https://alula-hk.vercel.app/**` 與 `http://localhost:5173/**`
- **Google Cloud Console → OAuth 2.0 用戶端 → 已授權的重新導向 URI**：
  - `https://<你的Supabase專案ID>.supabase.co/auth/v1/callback`

---

## 4. 語音氣泡評語雲端儲存開放（建議）

系統已內置自動回退機制（即使未開放亦能直接錄音與播放），但如希望長錄音（最長 5 分鐘）直接存放於 Supabase Storage 而非資料庫欄位：
1. 打開 **Supabase Dashboard** → **SQL Editor** → **New query**。
2. 貼上 [supabase/voice_storage_mime.sql](supabase/voice_storage_mime.sql) 並按 **Run**，即開放 `lesson-pages` bucket 接受 `audio/mp4`、`audio/webm`、`audio/ogg`、`audio/mpeg`。

---

## 5. 🚉 9¾ 月台（管理員主密碼 × 私人 Google Drive Apps Script）

讓系統擁有者將重磅 5 分鐘語音評語分流至免費 15 GB 私人 Google Drive，保護 Supabase 1 GB Storage；其他新老師帳號一律預設使用 Supabase，無法進入 9¾ 月台。

### Vercel 環境變數（更改管理員主密碼）
1. 打開 **Vercel Dashboard → `alula` 專案 → Settings → Environment Variables → Add Environment Variable**。
2. 新增：
   - **Key**：`VITE_ADMIN_PASSCODE`
   - **Value**：你自訂嘅管理員主密碼（未設定時預設為 `9340`）
3. 儲存後 **Redeploy**（或 `git push`）即生效。

### 進入與設定步驟
- **進入方式**：喺分流首頁或後台側欄，連點左上角 **`Alula` 字樣 5 下**（或按 `Cmd/Ctrl + Shift + 9`），輸入管理員主密碼解鎖。
- **Google Apps Script 腳本檔**：[docs/google_drive_archive.gs](docs/google_drive_archive.gs)（用私人 `@gmail.com` 部署做 Web App，**「誰可以存取」務必揀最底「所有人（Anyone）」**）。
- **跨裝置自動同步**：設定好嘅 `/exec` 網址與儲存路由會自動綁定你嘅老師登入帳號（嚴格按帳號隔離，Mac ↔ iPad 免重貼）。
- **詳細操作與離線封存清空間說明**：見 [PLATFORM_9_3_4_GUIDE.md](PLATFORM_9_3_4_GUIDE.md)。
