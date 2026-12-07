import { lessonRepo } from '@/services/lessonRepo';
import { useTeacherStore } from '@/store/useTeacherStore';

export async function suggestNewWorkCode(prefix = 'CHI'): Promise<string> {
  return lessonRepo.suggestUniqueWorkCode(prefix);
}

/** 載入老師總管理頁面所有功課清單 */
export async function refreshDashboardSummaries(): Promise<void> {
  const store = useTeacherStore.getState();
  store.setLoading(true);
  try {
    const summaries = await lessonRepo.listLessonSummaries();
    store.setLessonSummaries(summaries);
  } finally {
    store.setLoading(false);
  }
}

/** 進入指定功課的母版備課與解題工作區 */
export async function openLessonWorkspace(lessonId: string): Promise<void> {
  const store = useTeacherStore.getState();
  store.setLoading(true);
  try {
    const bundle = await lessonRepo.getLessonWorkspace(lessonId);
    if (!bundle) {
      store.showToast('找不到該功課，請重新整理。', 'error');
      return;
    }
    store.setWorkspaceBundle(bundle);
  } finally {
    store.setLoading(false);
  }
}

/** 建立新功課並可選擇直接進入工作區 */
export async function createNewLesson(params: {
  title: string;
  workCode: string;
  openImmediately?: boolean;
}): Promise<boolean> {
  const store = useTeacherStore.getState();
  try {
    const lesson = await lessonRepo.createLesson({
      title: params.title,
      workCode: params.workCode,
    });
    await refreshDashboardSummaries();
    store.showToast(`已建立功課「${lesson.title}」（${lesson.workCode}）`, 'success');
    if (params.openImmediately) {
      await openLessonWorkspace(lesson.id);
    }
    return true;
  } catch (err) {
    store.showToast(err instanceof Error ? err.message : '建立功課失敗', 'error');
    return false;
  }
}

/** 修改功課名稱或 Work Code */
export async function updateLessonMeta(
  lessonId: string,
  patch: { title?: string; workCode?: string },
): Promise<boolean> {
  const store = useTeacherStore.getState();
  try {
    await lessonRepo.updateLesson(lessonId, patch);
    await refreshDashboardSummaries();
    if (store.activeLesson?.id === lessonId) {
      const bundle = await lessonRepo.getLessonWorkspace(lessonId);
      if (bundle) store.setWorkspaceBundle(bundle);
    }
    store.showToast('已更新功課資料', 'success');
    return true;
  } catch (err) {
    store.showToast(err instanceof Error ? err.message : '更新功課失敗', 'error');
    return false;
  }
}

/** 複製功課（含全部文件、頁面、母版解題與評分準則） */
export async function duplicateExistingLesson(lessonId: string): Promise<void> {
  const store = useTeacherStore.getState();
  try {
    const copy = await lessonRepo.duplicateLesson(lessonId);
    await refreshDashboardSummaries();
    store.showToast(`已複製功課，新代碼：${copy.workCode}`, 'success');
  } catch (err) {
    store.showToast(err instanceof Error ? err.message : '複製功課失敗', 'error');
  }
}

/** 刪除功課 */
export async function deleteExistingLesson(lessonId: string): Promise<void> {
  const store = useTeacherStore.getState();
  try {
    await lessonRepo.deleteLesson(lessonId);
    await refreshDashboardSummaries();
    store.showToast('已刪除功課', 'info');
  } catch (err) {
    store.showToast(err instanceof Error ? err.message : '刪除功課失敗', 'error');
  }
}

/** 一鍵複製學生入座連結（/l/:code） */
export async function copyStudentJoinLink(workCode: string): Promise<void> {
  const store = useTeacherStore.getState();
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const url = `${origin}/l/${encodeURIComponent(workCode)}`;

  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(url);
    }
    store.showToast(`已複製學生入座連結：${workCode}`, 'success');
  } catch {
    store.showToast(`入座連結：${url}`, 'info');
  }
}
