import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';

type Db = SupabaseClient<Database>;
function check(error: { message: string } | null): void {
  if (error) throw new Error(error.message);
}

export async function persistPresence(db: Db, userId: string, path: string, userAgent?: string) {
  const now = new Date().toISOString();
  const { error } = await db.from('user_presence').upsert({
    user_id: userId, last_seen_at: now, last_path: path,
    user_agent: userAgent ?? null, updated_at: now,
  }, { onConflict: 'user_id' });
  check(error);
}

export async function persistEvent(db: Db, userId: string, input: {
  eventType: Database['public']['Enums']['activity_event_type'];
  subject?: string; entityType?: string; entityId?: string;
  metadata?: Record<string, unknown>; durationMs?: number;
}) {
  const { error } = await db.from('activity_events').insert({
    user_id: userId, event_type: input.eventType, subject: input.subject ?? null,
    entity_type: input.entityType ?? null, entity_id: input.entityId ?? null,
    metadata: (input.metadata ?? {}) as Database['public']['Tables']['activity_events']['Insert']['metadata'],
    duration_ms: input.durationMs ?? null,
  });
  check(error);
}

export async function persistFlashcard(db: Db, userId: string, input: {
  subjectId: string; cardId: string; knowledge: 'known' | 'unknown';
}) {
  const { error } = await db.from('flashcard_progress').upsert({
    user_id: userId, subject_id: input.subjectId, card_id: input.cardId,
    knowledge: input.knowledge, updated_at: new Date().toISOString(),
  }, { onConflict: 'user_id,subject_id,card_id' });
  check(error);
}

export async function persistTheory(db: Db, userId: string, input: {
  subject: string; chapterId: string; sectionId?: string;
  timeSeconds: number; scrollPct: number; completed?: boolean;
}) {
  const { error } = await db.from('theory_progress').upsert({
    user_id: userId, subject: input.subject, chapter_id: input.chapterId,
    section_id: input.sectionId ?? '', time_seconds: input.timeSeconds,
    scroll_pct: input.scrollPct, completed: input.completed ?? false,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'user_id,subject,chapter_id,section_id' });
  check(error);
}

/** Login verifies database access; there is no second filesystem copy to synchronize. */
export async function readProgressCounts(db: Db, userId: string) {
  const count = async (table: 'task_attempts' | 'mock_attempts' | 'practice_sessions' | 'session_answers' | 'custom_mocks') => {
    const result = await db.from(table).select('id', { count: 'exact', head: true }).eq('user_id', userId);
    check(result.error);
    return result.count ?? 0;
  };
  const [syncedTasks, syncedMocks, syncedPractice, syncedAnswers, syncedCustomMocks] = await Promise.all([
    count('task_attempts'), count('mock_attempts'), count('practice_sessions'), count('session_answers'), count('custom_mocks'),
  ]);
  return { userId, syncedTasks, syncedMocks, syncedPractice, syncedAnswers, syncedCustomMocks };
}
