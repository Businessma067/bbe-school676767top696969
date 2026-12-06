import { test, expect } from 'bun:test';
import { economicsChapterIds, economicsRevisionCount, summarizeEconomicsChapter } from '../src/lib/economics-progress';
import { loadEconomicsChapterTasks } from '../src/data/economics-chapters';
import { loadWisoEconomicsChapterTasks } from '../src/data/wiso-economics-chapters';

test('saved BBE chapter results appear without loading a bank', () => {
  const ids = economicsChapterIds('bbe', 2);
  const result = summarizeEconomicsChapter(ids, { passed: ['CASE 2.1.02'], revision: [] });
  expect(result.done).toBe(1);
  expect(result.total).toBe(146);
  expect(result.pct).toBe(1);
});
test('saved WiSo chapter results appear without loading a bank', () => {
  const result = summarizeEconomicsChapter(economicsChapterIds('wiso', 1), { passed: ['WISO 1.1.01'], revision: [] });
  expect(result.done).toBe(1);
  expect(result.total).toBe(208);
});
test('revision counts every saved chapter rather than the active bank', () => {
  expect(economicsRevisionCount({ passed: [], revision: ['WISO 1.1.01', 'WISO 3.1.01', 'WISO 1.1.01'] })).toBe(2);
});
test('demo unanswered count includes only its first eight unlocked tasks', () => {
  const ids = economicsChapterIds('wiso', 1);
  const first = ids[0];
  if (!first) throw new Error('catalog missing');
  expect(summarizeEconomicsChapter(ids, { passed: [first], revision: [] }, 8).unanswered).toBe(7);
});
test('catalog exactly matches every lazy BBE and WiSo bank in order', async () => {
  for (const num of [2, 3, 4, 5, 6]) {
    expect(economicsChapterIds('bbe', num)).toEqual((await loadEconomicsChapterTasks(num)).map(row => row.id));
  }
  for (const num of [1, 2, 3, 4]) {
    expect(economicsChapterIds('wiso', num)).toEqual((await loadWisoEconomicsChapterTasks(num)).map(row => row.id));
  }
});