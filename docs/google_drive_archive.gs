/**
 * Alula × 學校 Google Drive 自動歸檔腳本（Google Apps Script — Step 2 測試範本）
 *
 * 使用步驟（只需 1 分鐘測試學校 Google Workspace 有無限制）：
 * 1. 用學校 Google 帳號打開 https://script.google.com → 按「新專案」。
 * 2. 將本檔全部程式碼貼上取代原本的 myFunction()。
 * 3. 在自己學校 Google Drive 建立一個資料夾（例如 `Alula_永久封存`），複製資料夾網址尾端的 Folder ID 填入下方 ROOT_FOLDER_ID（或留空自動於根目錄建立）。
 * 4. 右上角按「部署」→「新增部署作業」→ 類型選「網頁應用程式（Web app）」：
 *    - 執行身分：「我（你的學校電郵）」
 *    - 誰可以存取：「所有人（Anyone）」或「貴校網域內的所有人」
 * 5. 按「部署」並授權後，會得到一條 `https://script.google.com/macros/s/.../exec` 網址。
 * 6. 只要能成功部署並於瀏覽器打開該網址看到 `{"ok":true,"service":"Alula Drive Archive"}`，
 *    即代表學校帳號完全支援，我可以即時把此網址接進 Alula 做「一鍵備份到學校 Google Drive＋自動替換永久錄音連結」！
 */

const ROOT_FOLDER_ID = ''; // 選填：指定目標資料夾 ID；留空會自動於雲端硬碟建立「Alula_永久封存」資料夾

function getOrCreateRootFolder_() {
  if (ROOT_FOLDER_ID) {
    return DriveApp.getFolderById(ROOT_FOLDER_ID);
  }
  const iter = DriveApp.getFoldersByName('Alula_永久封存');
  if (iter.hasNext()) return iter.next();
  return DriveApp.createFolder('Alula_永久封存');
}

function getOrCreateSubFolder_(parent, name) {
  const safeName = String(name || '未命名功課').replace(/[\\/:*?"<>|]/g, '_').slice(0, 80);
  const iter = parent.getFoldersByName(safeName);
  if (iter.hasNext()) return iter.next();
  return parent.createFolder(safeName);
}

function doGet(e) {
  try {
    const action = e && e.parameter ? e.parameter.action : '';
    const fileId = e && e.parameter ? e.parameter.id : '';

    // 支援 Alula 自訂播放器跨網域串流讀取已公開分享的錄音檔（僅允許 ANYONE / ANYONE_WITH_LINK 檔案，確保私密雲端硬碟檔案絕對安全）
    if (action === 'audio' && fileId) {
      const file = DriveApp.getFileById(String(fileId).trim());
      const access = file.getSharingAccess();
      if (
        access !== DriveApp.Access.ANYONE_WITH_LINK &&
        access !== DriveApp.Access.ANYONE
      ) {
        return ContentService.createTextOutput(
          JSON.stringify({ ok: false, error: 'File is not publicly shared' }),
        ).setMimeType(ContentService.MimeType.JSON);
      }
      const blob = file.getBlob();
      return ContentService.createTextOutput(
        JSON.stringify({
          ok: true,
          mimeType: blob.getContentType() || 'audio/webm',
          base64: Utilities.base64Encode(blob.getBytes()),
        }),
      ).setMimeType(ContentService.MimeType.JSON);
    }

    return ContentService.createTextOutput(
      JSON.stringify({ ok: true, service: 'Alula Drive Archive', audioStream: true }),
    ).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(
      JSON.stringify({ ok: false, error: String(err) }),
    ).setMimeType(ContentService.MimeType.JSON);
  }
}

/**
 * 接收來自 Alula 的單一檔案上載（語音 m4a/webm 或 PDF），存進學校 Google Drive 並回傳永久檢視連結
 * POST JSON: { lessonFolder: string, subFolder?: 'pdfs'|'audio', fileName: string, mimeType: string, base64: string }
 */
function doPost(e) {
  try {
    const payload = JSON.parse(e.postData.contents || '{}');
    const root = getOrCreateRootFolder_();
    const lessonDir = getOrCreateSubFolder_(root, payload.lessonFolder || 'Alula_課業');
    const targetDir = payload.subFolder
      ? getOrCreateSubFolder_(lessonDir, payload.subFolder)
      : lessonDir;

    const bytes = Utilities.base64Decode(payload.base64 || '');
    const blob = Utilities.newBlob(
      bytes,
      payload.mimeType || 'application/octet-stream',
      payload.fileName || 'alula_file',
    );
    const file = targetDir.createFile(blob);
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

    return ContentService.createTextOutput(
      JSON.stringify({
        ok: true,
        fileId: file.getId(),
        viewUrl: file.getUrl(),
        directUrl: 'https://drive.google.com/uc?export=download&id=' + file.getId(),
      }),
    ).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(
      JSON.stringify({ ok: false, error: String(err) }),
    ).setMimeType(ContentService.MimeType.JSON);
  }
}
