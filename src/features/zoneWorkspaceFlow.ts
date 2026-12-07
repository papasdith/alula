import {
  createCommand,
  type AnswerZone,
  type NormalizedRect,
  type ParsedSchemeEntry,
} from '@/core';
import { zoneRepo } from '@/services/zoneRepo';
import { useTeacherStore } from '@/store/useTeacherStore';
import {
  getMasterScopeKey,
  masterHistoryManager,
  reloadCurrentWorkspace,
  syncActiveHistorySnapshot,
} from './masterHistory';

/** 框選建立新答題區（支援 Undo/Redo） */
export async function createAnswerZoneWithHistory(rect: NormalizedRect): Promise<AnswerZone | null> {
  const { activePageId, activeDocId } = useTeacherStore.getState();
  if (!activePageId || !activeDocId) return null;

  const created = await zoneRepo.createZone({
    pageId: activePageId,
    documentId: activeDocId,
    rect,
  });

  const scopeKey = getMasterScopeKey();
  const stack = masterHistoryManager.getStack(scopeKey);
  const cmd = createCommand({
    kind: 'zone:add',
    label: `框選答題區 ${created.label}`,
    scopeKey,
    execute: () => {
      useTeacherStore.setState((s) => ({
        zones: s.zones.some((z) => z.id === created.id) ? s.zones : [...s.zones, created],
        selectedZoneId: created.id,
        isRightInspectorOpen: true,
      }));
      void zoneRepo.restoreZone(created);
    },
    undo: () => {
      useTeacherStore.setState((s) => ({
        zones: s.zones.filter((z) => z.id !== created.id),
        selectedZoneId: s.selectedZoneId === created.id ? null : s.selectedZoneId,
      }));
      void zoneRepo.deleteZone(created.id);
    },
  });

  useTeacherStore.setState((s) => ({
    zones: [...s.zones, created],
    selectedZoneId: created.id,
    isRightInspectorOpen: true,
  }));
  stack.push(cmd, { runExecute: false });
  syncActiveHistorySnapshot();
  return created;
}

export async function updateAnswerZoneDetails(
  zoneId: string,
  patch: Partial<Pick<AnswerZone, 'label' | 'maxScore' | 'markingScheme'>>,
): Promise<void> {
  useTeacherStore.setState((s) => ({
    zones: s.zones.map((z) => (z.id === zoneId ? { ...z, ...patch } : z)),
  }));
  await zoneRepo.updateZone(zoneId, patch);
}

export async function deleteAnswerZoneWithHistory(zoneId: string): Promise<void> {
  const existing = useTeacherStore.getState().zones.find((z) => z.id === zoneId);
  if (!existing) return;

  const scopeKey = getMasterScopeKey();
  const stack = masterHistoryManager.getStack(scopeKey);
  const cmd = createCommand({
    kind: 'zone:delete',
    label: `刪除答題區 ${existing.label}`,
    scopeKey,
    execute: () => {
      useTeacherStore.setState((s) => ({
        zones: s.zones.filter((z) => z.id !== zoneId),
        selectedZoneId: s.selectedZoneId === zoneId ? null : s.selectedZoneId,
        viewingSchemeZoneId: s.viewingSchemeZoneId === zoneId ? null : s.viewingSchemeZoneId,
      }));
      void zoneRepo.deleteZone(zoneId);
    },
    undo: () => {
      useTeacherStore.setState((s) => ({
        zones: s.zones.some((z) => z.id === existing.id) ? s.zones : [...s.zones, existing],
        selectedZoneId: existing.id,
      }));
      void zoneRepo.restoreZone(existing);
    },
  });

  stack.push(cmd, { runExecute: true });
  syncActiveHistorySnapshot();
}

export async function applyBatchMarkingSchemes(entries: readonly ParsedSchemeEntry[]): Promise<void> {
  const store = useTeacherStore.getState();
  if (!store.activeLesson) return;

  const result = await zoneRepo.batchApplyMarkingSchemes(store.activeLesson.id, entries);
  await reloadCurrentWorkspace();

  if (result.updatedCount === 0) {
    store.showToast('未配對到任何答題區，請確認題號（如 Q1、Q2）是否一致。', 'error');
    return;
  }
  const extra =
    result.unmatchedLabels.length > 0
      ? `（另有 ${result.unmatchedLabels.length} 題未配對：${result.unmatchedLabels.join('、')}）`
      : '';
  store.showToast(`已成功套用 ${result.updatedCount} 題評分準則${extra}`, 'success');
}
