import { test, expect } from 'bun:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../src/integrations/supabase/types';
import { persistPresence, persistEvent, persistFlashcard, persistTheory, readProgressCounts } from '../src/lib/progress-persistence.server';

function fakeDb(failure = false) {
  const writes: { table: string; values: Record<string, unknown>; conflict?: string }[] = [];
  const reads: { table: string; user: string }[] = [];
  const error = failure ? { message: 'write failed' } : null;
  const db = { from: (table: string) => ({
    upsert: async (values: Record<string, unknown>, options: { onConflict: string }) => {
      writes.push({ table, values, conflict: options.onConflict }); return { error };
    },
    insert: async (values: Record<string, unknown>) => { writes.push({ table, values }); return { error }; },
    select: () => ({ eq: async (_key: string, user: string) => { reads.push({ table, user }); return { count: 3, error }; } }),
  }) } as unknown as SupabaseClient<Database>;
  return { db, writes, reads };
}

test('presence is durably upserted only for the authenticated owner', async () => {
  const { db, writes } = fakeDb();
  await persistPresence(db, 'owner', '/demo-practice', 'browser');
  expect(writes[0]?.table).toBe('user_presence');
  expect(writes[0]?.values['user_id']).toBe('owner');
  expect(writes[0]?.values['last_path']).toBe('/demo-practice');
  expect(writes[0]?.conflict).toBe('user_id');
});
test('activity is persisted in the table admin analytics reads', async () => {
  const { db, writes } = fakeDb();
  await persistEvent(db, 'owner', { eventType: 'task_submit', subject: 'economics' });
  expect(writes[0]?.table).toBe('activity_events');
  expect(writes[0]?.values['event_type']).toBe('task_submit');
  expect(writes[0]?.values['user_id']).toBe('owner');
});
test('flashcards use the owner/deck/card identity instead of appending copies', async () => {
  const { db, writes } = fakeDb();
  await persistFlashcard(db, 'owner', { subjectId: 'math', cardId: 'one', knowledge: 'known' });
  expect(writes[0]?.conflict).toBe('user_id,subject_id,card_id');
  expect(writes[0]?.values['knowledge']).toBe('known');
});
test('theory persists time, completion and section identity', async () => {
  const { db, writes } = fakeDb();
  await persistTheory(db, 'owner', { subject: 'math', chapterId: '1', timeSeconds: 42, scrollPct: 80, completed: true });
  expect(writes[0]?.table).toBe('theory_progress');
  expect(writes[0]?.values['time_seconds']).toBe(42);
  expect(writes[0]?.values['completed']).toBe(true);
  expect(writes[0]?.conflict).toBe('user_id,subject,chapter_id,section_id');
});
test('login reads owner counts without rewriting existing attempts', async () => {
  const { db, writes, reads } = fakeDb();
  const result = await readProgressCounts(db, 'owner');
  expect(writes).toHaveLength(0);
  expect(reads).toHaveLength(5);
  expect(reads.every(row => row.user === 'owner')).toBe(true);
  expect(result.syncedTasks).toBe(3);
});
test('failed persistence is reported, not acknowledged as saved', async () => {
  const { db } = fakeDb(true);
  await expect(persistPresence(db, 'owner', '/')).rejects.toThrow('write failed');
});