import {
  createCommand,
  type Stroke,
  type TextBox,
} from '@/core';
import { documentRepo } from '@/services/documentRepo';
import {
  createBlankPageImage,
  loadWorksheetFiles,
  type PdfLoadProgress,
} from '@/services/pdfLoader';
import { useTeacherStore } from '@/store/useTeacherStore';
import {
  getMasterScopeKey,
  masterHistoryManager,
  reloadCurrentWorkspace,
  syncActiveHistorySnapshot,
} from './masterHistory';

export type { PdfLoadProgress };
export { syncActiveHistorySnapshot } from './masterHistory';
export {
  applyBatchMarkingSchemes,
  createAnswerZoneWithHistory,
  deleteAnswerZoneWithHistory,
  updateAnswerZoneDetails,
} from './zoneWorkspaceFlow';

export async function uploadNewDocument(
  files: FileList | File[],
  customTitle: string,
  onProgress?: (progress: PdfLoadProgress) => void,
): Promise<boolean> {
  const store = useTeacherStore.getState();
  if (!store.activeLesson) return false;

  try {
    const images = await loadWorksheetFiles(files, onProgress);
    if (images.length === 0) {
      store.showToast('未找到可支援的 PDF、JPG 或 PNG 檔案。', 'error');
      return false;
    }
    const firstName = Array.from(files)[0]?.name.replace(/\.[^.]+$/, '') ?? '新文件';
    const doc = await documentRepo.addDocument(
      store.activeLesson.id,
      customTitle.trim() || firstName,
      images,
    );
    await reloadCurrentWorkspace();
    useTeacherStore.getState().setActiveDocId(doc.id);
    store.showToast(`已新增文件「${doc.title}」（共 ${images.length} 頁）`, 'success');
    return true;
  } catch (err) {
    store.showToast(err instanceof Error ? err.message : '上載檔案失敗', 'error');
    return false;
  }
}

export async function appendFilesToDocument(
  documentId: string,
  files: FileList | File[],
  onProgress?: (progress: PdfLoadProgress) => void,
): Promise<boolean> {
  const store = useTeacherStore.getState();
  try {
    const images = await loadWorksheetFiles(files, onProgress);
    if (images.length === 0) {
      store.showToast('請選擇 PDF、JPG 或 PNG 檔案。', 'error');
      return false;
    }
    const created = await documentRepo.appendPages(documentId, images);
    await reloadCurrentWorkspace();
    if (created[0]) {
      useTeacherStore.getState().setActivePageId(created[0].id);
    }
    store.showToast(`已追加 ${created.length} 頁`, 'success');
    return true;
  } catch (err) {
    store.showToast(err instanceof Error ? err.message : '追加頁面失敗', 'error');
    return false;
  }
}

export async function addBlankPageToActiveDoc(style: 'lined' | 'plain' = 'lined'): Promise<void> {
  const store = useTeacherStore.getState();
  const docId = store.activeDocId;

  if (!docId && store.activeLesson) {
    const doc = await documentRepo.addDocument(store.activeLesson.id, '空白工作紙', [
      createBlankPageImage(style),
    ]);
    await reloadCurrentWorkspace();
    useTeacherStore.getState().setActiveDocId(doc.id);
    store.showToast('已建立空白工作紙', 'success');
    return;
  }

  if (!docId) return;
  const created = await documentRepo.appendPages(docId, [createBlankPageImage(style)]);
  await reloadCurrentWorkspace();
  if (created[0]) {
    useTeacherStore.getState().setActivePageId(created[0].id);
  }
  store.showToast('已新增空白頁', 'success');
}

export async function renameWorkspaceDocument(documentId: string, newTitle: string): Promise<void> {
  const store = useTeacherStore.getState();
  try {
    await documentRepo.renameDocument(documentId, newTitle);
    await reloadCurrentWorkspace();
    store.showToast('已更新文件名稱', 'success');
  } catch (err) {
    store.showToast(err instanceof Error ? err.message : '改名失敗', 'error');
  }
}

export async function deleteWorkspaceDocument(documentId: string): Promise<void> {
  await documentRepo.deleteDocument(documentId);
  await reloadCurrentWorkspace();
  useTeacherStore.getState().showToast('已刪除整份文件', 'info');
}

export async function reorderWorkspacePage(pageId: string, delta: -1 | 1): Promise<void> {
  await documentRepo.movePageOrder(pageId, delta);
  await reloadCurrentWorkspace();
}

export async function deleteWorkspacePage(pageId: string): Promise<void> {
  await documentRepo.deletePage(pageId);
  await reloadCurrentWorkspace();
  useTeacherStore.getState().showToast('已刪除該頁', 'info');
}

function applyPageMasterLocally(pageId: string, strokes: Stroke[], texts: TextBox[]): void {
  useTeacherStore.setState((state) => ({
    pages: state.pages.map((p) =>
      p.id === pageId ? { ...p, masterStrokes: strokes, masterTexts: texts } : p,
    ),
  }));
  void documentRepo.saveMasterLayer(pageId, strokes, texts);
}

export function commitMasterLayerChange(params: {
  pageId: string;
  label: string;
  kind: 'stroke:add' | 'stroke:erase' | 'text:add' | 'text:move' | 'text:update' | 'text:delete';
  prevStrokes: Stroke[];
  nextStrokes: Stroke[];
  prevTexts: TextBox[];
  nextTexts: TextBox[];
}): void {
  const scopeKey = getMasterScopeKey();
  const stack = masterHistoryManager.getStack(scopeKey);
  const cmd = createCommand({
    kind: params.kind,
    label: params.label,
    scopeKey,
    execute: () => applyPageMasterLocally(params.pageId, params.nextStrokes, params.nextTexts),
    undo: () => applyPageMasterLocally(params.pageId, params.prevStrokes, params.prevTexts),
  });
  stack.push(cmd, { runExecute: true });
  syncActiveHistorySnapshot();
}

export function performMasterUndo(): void {
  const stack = masterHistoryManager.getStack(getMasterScopeKey());
  const undone = stack.undo();
  syncActiveHistorySnapshot();
  if (undone) {
    useTeacherStore.getState().showToast(`已復原：${undone.label}`, 'info');
  }
}

export function performMasterRedo(): void {
  const stack = masterHistoryManager.getStack(getMasterScopeKey());
  const redone = stack.redo();
  syncActiveHistorySnapshot();
  if (redone) {
    useTeacherStore.getState().showToast(`已重做：${redone.label}`, 'info');
  }
}
