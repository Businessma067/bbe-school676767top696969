import catalog from '@/data/economics-task-catalog.json';

export type EconomicsProgress = { passed: string[]; revision: string[] };
export function economicsChapterIds(track: 'bbe' | 'wiso', chapter: number): string[] {
  const chapters: Record<string, string[]> = catalog[track];
  return chapters[String(chapter)] ?? [];
}
export function summarizeEconomicsChapter(ids: string[], progress: EconomicsProgress, freeLimit = Infinity) {
  const passed = new Set(progress.passed);
  const revision = new Set(progress.revision);
  const done = ids.filter(id => passed.has(id)).length;
  const retry = ids.filter(id => revision.has(id)).length;
  const total = ids.length;
  const unanswered = ids.slice(0, freeLimit).filter(id => !passed.has(id) && !revision.has(id)).length;
  return { done, retry, total, unanswered, pct: total ? Math.round(done / total * 100) : 0 };
}
export function economicsRevisionCount(progress: EconomicsProgress): number {
  return new Set(progress.revision).size;
}