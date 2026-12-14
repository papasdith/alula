import { normalizeZoneLabelKey, type ParsedSchemeEntry } from '../markingScheme';
import type { AnswerZone, MarkingScheme, NormalizedRect } from '../types';
import {
  createLocalId,
  loadLocalWorkspaceData,
  saveLocalWorkspaceData,
} from './localWorkspaceStorage';
import { isSupabaseConfigured } from './supabaseClient';
import { cloudZoneRepo } from './supabaseRepos';

export const zoneRepo = {
  async createZone(params: {
    pageId: string;
    documentId: string;
    rect: NormalizedRect;
    label?: string;
    maxScore?: number;
    markingScheme?: MarkingScheme | null;
  }): Promise<AnswerZone> {
    if (isSupabaseConfigured()) return cloudZoneRepo.createZone(params);
    const data = await loadLocalWorkspaceData();
    const targetDoc = data.documents.find((d) => d.id === params.documentId);
    const lessonDocIds = new Set(
      targetDoc
        ? data.documents.filter((d) => d.lessonId === targetDoc.lessonId).map((d) => d.id)
        : [params.documentId],
    );
    const lessonPageIds = new Set(
      data.pages.filter((p) => lessonDocIds.has(p.documentId)).map((p) => p.id),
    );
    const lessonZones = data.zones.filter((z) => lessonPageIds.has(z.pageId));
    const usedKeys = new Set(lessonZones.map((z) => normalizeZoneLabelKey(z.label)));

    // 確保全功課題號唯一不重複（跨文件亦不會撞出兩個 Q1）
    const pickUniqueLabel = (preferred?: string): string => {
      const cleaned = preferred?.trim();
      if (cleaned && !usedKeys.has(normalizeZoneLabelKey(cleaned))) {
        return cleaned;
      }
      let num = lessonZones.length + 1;
      while (usedKeys.has(`Q${num}`)) num += 1;
      return `Q${num}`;
    };

    const zone: AnswerZone = {
      id: createLocalId('zone'),
      pageId: params.pageId,
      documentId: params.documentId,
      label: pickUniqueLabel(params.label),
      maxScore: params.maxScore ?? 4,
      x: params.rect.x,
      y: params.rect.y,
      w: params.rect.w,
      h: params.rect.h,
      sortOrder: lessonZones.length,
      markingScheme: params.markingScheme ?? null,
    };
    data.zones.push(zone);
    await saveLocalWorkspaceData(data);
    return zone;
  },

  async restoreZone(zone: AnswerZone): Promise<void> {
    if (isSupabaseConfigured()) return cloudZoneRepo.restoreZone(zone);
    const data = await loadLocalWorkspaceData();
    if (!data.zones.some((z) => z.id === zone.id)) {
      data.zones.push({ ...zone });
      await saveLocalWorkspaceData(data);
    }
  },

  async updateZone(
    zoneId: string,
    patch: Partial<Pick<AnswerZone, 'label' | 'maxScore' | 'x' | 'y' | 'w' | 'h' | 'markingScheme'>>,
  ): Promise<AnswerZone | null> {
    if (isSupabaseConfigured()) return cloudZoneRepo.updateZone(zoneId, patch);
    const data = await loadLocalWorkspaceData();
    const zone = data.zones.find((z) => z.id === zoneId);
    if (!zone) return null;
    Object.assign(zone, patch);
    await saveLocalWorkspaceData(data);
    return { ...zone };
  },

  async deleteZone(zoneId: string): Promise<void> {
    if (isSupabaseConfigured()) return cloudZoneRepo.deleteZone(zoneId);
    const data = await loadLocalWorkspaceData();
    data.zones = data.zones.filter((z) => z.id !== zoneId);
    await saveLocalWorkspaceData(data);
  },

  async reorderZones(orderedZoneIds: readonly string[]): Promise<void> {
    if (orderedZoneIds.length === 0) return;
    if (isSupabaseConfigured()) return cloudZoneRepo.reorderZones(orderedZoneIds);
    const data = await loadLocalWorkspaceData();
    const orderMap = new Map(orderedZoneIds.map((id, idx) => [id, idx]));
    for (const z of data.zones) {
      const nextOrder = orderMap.get(z.id);
      if (nextOrder !== undefined) {
        z.sortOrder = nextOrder;
      }
    }
    await saveLocalWorkspaceData(data);
  },

  async batchApplyMarkingSchemes(
    lessonId: string,
    entries: readonly ParsedSchemeEntry[],
  ): Promise<{ updatedCount: number; unmatchedLabels: string[] }> {
    if (isSupabaseConfigured()) return cloudZoneRepo.batchApplyMarkingSchemes(lessonId, entries);
    const data = await loadLocalWorkspaceData();
    const docIds = new Set(data.documents.filter((d) => d.lessonId === lessonId).map((d) => d.id));
    const pageIds = new Set(data.pages.filter((p) => docIds.has(p.documentId)).map((p) => p.id));
    const lessonZones = data.zones.filter((z) => pageIds.has(z.pageId));

    const zoneByKey = new Map<string, AnswerZone>();
    for (const z of lessonZones) {
      zoneByKey.set(normalizeZoneLabelKey(z.label), z);
    }

    let updatedCount = 0;
    const unmatchedLabels: string[] = [];

    for (const entry of entries) {
      const target = zoneByKey.get(normalizeZoneLabelKey(entry.label));
      if (!target) {
        unmatchedLabels.push(entry.label);
        continue;
      }
      target.markingScheme = { ...entry.scheme };
      if (entry.maxScore !== undefined) {
        target.maxScore = entry.maxScore;
      }
      updatedCount += 1;
    }

    if (updatedCount > 0) {
      await saveLocalWorkspaceData(data);
    }
    return { updatedCount, unmatchedLabels };
  },
};
