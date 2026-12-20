# Alula × Cloudflare R2 零流量大檔儲存設定指南

完成以下 4 步（約 5 分鐘）後，Alula 上載的所有 **工作紙底圖、Batch 掃描 PDF、以及未走 Google Drive 的語音檔**，都會自動直傳到你的 **Cloudflare R2**（免費 10 GB ＋ **永久無限免費下載流量**），徹底避免 Supabase 5 GB Egress 超標！

> **未完成設定前完全唔會報錯**：如果 Vercel 尚未填入以下環境變數，Alula 會自動無縫沿用 Supabase Storage。

---

## 步驟 1：在 Cloudflare 建立 R2 Bucket
1. 登入 [Cloudflare Dashboard](https://dash.cloudflare.com/) → 左側選 **R2 Object Storage** → 按 **Create bucket**。
2. Bucket 名稱填例如：`alula-assets`，Location 選 **Automatic** → 按 **Create bucket**。

---

## 步驟 2：開啟公開讀取網址（`r2.dev`）與設定 CORS
1. 進入 `alula-assets` → **Settings** 分頁：
   - **Public Development URL**（或自訂網域）：按 **Enable**，記低這條網址（例如 `https://pub-xxxxxxxxxxxx.r2.dev`，**結尾不要加 `/`**）。
   - **CORS Policy**：按 **Add CORS policy**，貼上以下 JSON 並按 **Save**（容許瀏覽器直接安全 PUT 上載與 GET 讀取 PDF／圖片）：

```json
[
  {
    "AllowedOrigins": [
      "https://alula-hk.vercel.app",
      "http://localhost:5173"
    ],
    "AllowedMethods": ["GET", "PUT", "HEAD"],
    "AllowedHeaders": ["Content-Type"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 86400
  }
]
```

*(如日後更換自訂網域，記得把新網域也加入 `AllowedOrigins`。)*

---

## 步驟 3：建立 R2 API Token
1. 回到 **R2 Object Storage → Overview**，記低右側的 **Account ID**。
2. 按右上角 **Manage R2 API Tokens** → **Create API token**：
   - **Token name**：`alula-vercel-upload`
   - **Permissions**：選 **Object Read & Write**
   - **Specify bucket(s)**：選 **Apply to specific buckets only** → 勾選 `alula-assets`
   - 按 **Create API Token**，複製並妥善記低：
     - **Access Key ID**
     - **Secret Access Key**

---

## 步驟 4：在 Vercel 填入 5 條環境變數並 Redeploy
前往你的 Vercel 專案 → **Settings → Environment Variables**，新增以下 5 條變數（Production & Preview 皆勾選）：

| Name | Value 範例 |
|---|---|
| `R2_ACCOUNT_ID` | 你的 Cloudflare Account ID |
| `R2_ACCESS_KEY_ID` | 步驟 3 的 Access Key ID |
| `R2_SECRET_ACCESS_KEY` | 步驟 3 的 Secret Access Key |
| `R2_BUCKET_NAME` | `alula-assets` |
| `R2_PUBLIC_URL` | `https://pub-xxxxxxxxxxxx.r2.dev`（結尾不加 `/`） |

儲存後到 Vercel **Deployments** 按一次 **Redeploy**，即時生效！

---

## 安全機制說明
- **白名單老師鎖定**：前端只會透過 `/api/r2-presign` 申請 5 分鐘有效、限單一檔案的預簽名網址，伺服器端會先向 Supabase 驗證老師 JWT 登入狀態與 `VITE_TEACHER_EMAIL_ALLOWLIST`，未登入或陌生人絕對無法寫入任何檔案到你的 R2。
- **9¾ 月台語音優先權**：如果老師在「9¾ 月台」已啟用私人 Google Drive 存語音，語音檔仍優先存進私人 Google Drive；工作紙底圖與 Batch 掃描 PDF 則全自動走 Cloudflare R2。
- **建議開啟用量警報**：可於 Cloudflare Dashboard → **Notifications** 設定 R2 用量電郵通知，安心長期免費使用。
