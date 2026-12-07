import { ScopedHistoryManager } from '@/core';
import { lessonRepo } from '@/services/lessonRepo';
import { useTeacherStore } from '@/store/useTeacherStore';
import { useToolStore } from '@/store/useToolStore';

export const masterHistoryManager = new ScopedHistoryManager(80);

export function getMasterScopeKey(): string {
  const { activeLesson, activePageId } = useTeacherStore.getState();
  return `${activeLesson?.id ?? 'none'}:${activePageId ?? 'none'}:master`;
}

export function syncActiveHistorySnapshot(): void {
  const stack = masterHistoryManager.getStack(getMasterScopeKey());
  useToolStore.getState().syncHistoryState(stack.getSnapshot());
}

export async function reloadCurrentWorkspace(): Promise<void> {
  const { activeLesson } = useTeacherStore.getState();
  if (!activeLesson) return;
  const bundle = await lessonRepo.getLessonWorkspace(activeLesson.id);
  if (bundle) {
    useTeacherStore.getState().setWorkspaceBundle(bundle);
  }
}
