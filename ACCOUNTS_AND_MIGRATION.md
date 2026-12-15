# Alula 帳號歸屬紀錄與未來遷移備忘

本文件紀錄 Alula 目前綁定的雲端平台帳號，以及日後統一遷移至專用 **`alulaboard` Google 帳號** 的步驟備忘，避免日後忘記登入哪個帳號。

---

## 1. 目前使用帳號（現況）

| 服務平台 | 目前使用帳號／專案 | 備註 |
|---|---|---|
| **GitHub** | **`papasdith`** | 本機專案資料夾：`/Users/hss-lut/Documents/GitHub/alula` |
| **Vercel** | 連結 **`papasdith`**（團隊 `alu-la` / 專案 `alula`） | 正式網址：`https://alula-hk.vercel.app` |
| **Supabase** | 目前綁定之 Supabase 專案 | 連線金鑰存於 Vercel Environment Variables（`VITE_SUPABASE_URL`、`VITE_SUPABASE_ANON_KEY`） |
| **Google Apps Script（錄音儲存）** | 私人 Gmail（`Alula_永久封存`） | 透過 **🚉 9¾ 月台** 填入 `/exec` 網址並綁定老師帳號同步 |

---

## 2. 將來規劃目標（統一收歸 `alulaboard`）

日後如希望將 Alula 正式獨立運作（例如開放其他老師白名單／訂閱使用、與個人帳號徹底分家），目標係統一使用 **`alulaboard` Google 帳號** 管理以下全部平台：
- **GitHub**：`alulaboard`
- **Supabase**：`alulaboard`
- **Vercel**：`alulaboard`
- （選配）**Google Cloud Console OAuth** ＋ **Google Drive Apps Script**：亦可用同一個 `alulaboard` Google 帳號統一管理

---

## 3. 日後遷移至 `alulaboard` 四步清單（無痛搬家）

### 步驟 1：轉移 GitHub 程式碼倉庫
1. 用 `alulaboard` Google 帳號註冊／登入 GitHub。
2. 登入原本的 **`papasdith`** GitHub → 進入 `alula` 專案 → **Settings → General → 最底 Danger Zone → Transfer ownership**，將專案轉移給 `alulaboard`（或直接 `git remote set-url origin <新網址>` 推上新 repo）。

### 步驟 2：切換 Vercel 專案
1. 用 `alulaboard` 登入 Vercel → Import 新 GitHub 下的 `alula` 專案。
2. 將原本 Vercel 嘅 Environment Variables 抄過去：
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - `VITE_TEACHER_EMAIL_ALLOWLIST`（老師白名單電郵）
   - `VITE_ADMIN_PASSCODE`（9¾ 月台管理員主密碼）
3. 綁定正式網址（可先從舊 Vercel 釋放 `alula-hk.vercel.app`，或直接換成自訂網域）。

### 步驟 3：建立 `alulaboard` 專屬 Supabase（如要連資料庫都搬）
1. 用 `alulaboard` 登入 Supabase 建立新專案。
2. 於新 Supabase **SQL Editor** 依序執行專案內的建表與權限腳本：
   - 基礎資料表與 Storage bucket（`lesson-pages`）
   - [supabase/teacher_whitelist.sql](supabase/teacher_whitelist.sql)
   - [supabase/class_inspection_rpc.sql](supabase/class_inspection_rpc.sql)
   - [supabase/voice_storage_mime.sql](supabase/voice_storage_mime.sql)
3. 於 **Authentication → Providers → Google** 啟用 Google OAuth，並於 Google Cloud Console 加入新 Supabase 專案的 Callback URI（`https://<新專案ID>.supabase.co/auth/v1/callback`）。
4. 更新 Vercel 內的 `VITE_SUPABASE_URL` 與 `VITE_SUPABASE_ANON_KEY` 並 **Redeploy**。

### 步驟 4：搬移重要舊功課（如有需要）
1. 遷移前喺舊站對需要保留嘅功課按 **`↓` → 下載 `.json` 備份（或離線封存 ZIP）**。
2. 登入新站後，按右上角 **`⚙️` →「匯入還原備份（.json）」** 即可完整還原功課、題框、學生筆跡與批改紀錄。
