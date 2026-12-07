import {
  normalizeZoneLabelKey,
  type AnswerZone,
  type MarkingScheme,
  type NormalizedRect,
  type ParsedSchemeEntry,
} from '@/core';
import {
  createLocalId,
  loadLocalWorkspaceData,
  saveLocalWorkspaceData,
} from './localWorkspaceStorage';

export const zoneRepo = {
  async createZone(params: {
    pageId: string;
    documentId: string;
    rect: NormalizedRect;
    label?: string;
    maxScore?: number;
    markingScheme?: MarkingScheme | null;
  }): Promise<AnswerZone> {
    const data = await loadLocalWorkspaceData();
    const docPageIds = new Set(
      data.pages.filter((p) => p.documentId === params.documentId).map((p) => p.id),
    );
    const docZones = data.zones.filter((z) => docPageIds.has(z.pageId));

    const zone: AnswerZone = {
      id: createLocalId('zone'),
      pageId: params.pageId,
      documentId: params.documentId,
      label: params.label?.trim() || `Q${docZones.length + 1}`,
      maxScore: params.maxScore ?? 4,
      x: params.rect.x,
      y: params.rect.y,
      w: params.rect.w,
      h: params.rect.h,
      sortOrder: docZones.length,
      markingScheme: params.markingScheme ?? null,
    };
    data.zones.push(zone);
    await saveLocalWorkspaceData(data);
    return zone;
  },

  async restoreZone(zone: AnswerZone): Promise<void> {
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
    const data = await loadLocalWorkspaceData();
    const zone = data.zones.find((z) => z.id === zoneId);
    if (!zone) return null;
    Object.assign(zone, patch);
    await saveLocalWorkspaceData(data);
    return { ...zone };
  },

  async deleteZone(zoneId: string): Promise<void> {
    const data = await loadLocalWorkspaceData();
    data.zones = data.zones.filter((z) => z.id !== zoneId);
    await saveLocalWorkspaceData(data);
  },

  /** 批次套用由外部 AI 整理並貼上的 Marking Scheme JSON */
  async batchApplyMarkingSchemes(
    lessonId: string,
    entries: readonly ParsedSchemeEntry[],
  ): Promise<{ updatedCount: number; unmatchedLabels: string[] }> {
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
