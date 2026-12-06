import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

const EventInput = z.object({
  eventType: z.enum(['page_view', 'task_start', 'task_submit', 'mock_start', 'mock_submit', 'mock_abandon', 'practice_start', 'practice_complete', 'theory_open', 'theory_complete', 'flashcard_rate', 'login']),
  subject: z.string().optional(), entityType: z.string().optional(), entityId: z.string().optional(),
  metadata: z.record(z.string(), z.unknown()).optional(), durationMs: z.number().optional(),
});
const PresenceInput = z.object({ path: z.string(), userAgent: z.string().optional(), displayName: z.string().optional() });
const TaskInput = z.object({
  subject: z.string(), chapter: z.string(), taskKey: z.string(), taskTitle: z.string().nullable().optional(),
  correctCount: z.number(), statementCount: z.number(), durationSeconds: z.number().nullable().optional(),
  statementResults: z.array(z.object({ statement_index: z.number(), correct: z.boolean() })).nullable().optional(),
  source: z.string().optional(), isPassed: z.boolean(),
});
const FlashcardInput = z.object({ subjectId: z.string(), cardId: z.string(), knowledge: z.enum(['known', 'unknown']) });
const TheoryInput = z.object({
  subject: z.string(), chapterId: z.string(), sectionId: z.string().optional(),
  timeSeconds: z.number().int().min(0), scrollPct: z.number().int().min(0).max(100), completed: z.boolean().optional(),
});

export const syncMyDataToAdminStore = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { readProgressCounts } = await import('@/lib/progress-persistence.server');
    return readProgressCounts(context.supabase, context.userId);
  });

export const trackPresenceLocal = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth]).inputValidator((d: unknown) => PresenceInput.parse(d))
  .handler(async ({ context, data }) => {
    const { persistPresence } = await import('@/lib/progress-persistence.server');
    await persistPresence(context.supabase, context.userId, data.path, data.userAgent);
  });

export const trackEventLocal = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth]).inputValidator((d: unknown) => EventInput.parse(d))
  .handler(async ({ context, data }) => {
    const { persistEvent } = await import('@/lib/progress-persistence.server');
    await persistEvent(context.supabase, context.userId, data);
  });

/** Compatibility endpoint: task_attempts already receives the sole durable write. */
export const mirrorTaskAttemptLocal = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth]).inputValidator((d: unknown) => TaskInput.parse(d))
  .handler(async () => ({ ok: true }));

export const mirrorFlashcardLocal = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth]).inputValidator((d: unknown) => FlashcardInput.parse(d))
  .handler(async ({ context, data }) => {
    const { persistFlashcard } = await import('@/lib/progress-persistence.server');
    await persistFlashcard(context.supabase, context.userId, data);
  });

export const mirrorTheoryLocal = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth]).inputValidator((d: unknown) => TheoryInput.parse(d))
  .handler(async ({ context, data }) => {
    const { persistTheory } = await import('@/lib/progress-persistence.server');
    await persistTheory(context.supabase, context.userId, data);
  });
