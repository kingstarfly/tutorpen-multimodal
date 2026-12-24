import { ConvexError } from 'convex/values';
import type { Id } from './_generated/dataModel';
import type { MutationCtx, QueryCtx } from './_generated/server';

export const MAX_SESSION_MS = 15 * 60 * 1000;
export const MAX_STROKES = 600;
export const MAX_UTTERANCES = 200;
export const MAX_EVENTS = 200;

/** Counts one use of `key` today and refuses once the daily cap is reached. */
export async function spend(ctx: MutationCtx, key: string, cap: number) {
  const day = new Date().toISOString().slice(0, 10);
  const row = await ctx.db
    .query('usage')
    .withIndex('by_key_day', (q) => q.eq('key', key).eq('day', day))
    .unique();
  if (row && row.count >= cap) return false;
  if (row) await ctx.db.patch(row._id, { count: row.count + 1 });
  else await ctx.db.insert('usage', { key, day, count: 1 });
  return true;
}

export async function openSession(
  ctx: QueryCtx,
  sessionId: Id<'sessions'>,
  atMs: number,
) {
  const session = await ctx.db.get(sessionId);
  if (!session) throw new ConvexError('Session not found');
  if (session.endedAtMs !== undefined)
    throw new ConvexError('Session has ended');
  if (!(atMs >= 0 && atMs <= MAX_SESSION_MS))
    throw new ConvexError('Time is outside the session');
  return session;
}

export async function currentPhase(ctx: QueryCtx, sessionId: Id<'sessions'>) {
  const events = await ctx.db
    .query('events')
    .withIndex('by_session_time', (q) => q.eq('sessionId', sessionId))
    .take(MAX_EVENTS + 1);
  if (events.length > MAX_EVENTS) throw new ConvexError('Session is full');
  return {
    events,
    phase: events.some((e) => e.kind === 'retryStarted')
      ? ('retry' as const)
      : ('guided' as const),
  };
}

export const rowsOf = (ctx: QueryCtx, sessionId: Id<'sessions'>) =>
  Promise.all([
    ctx.db
      .query('strokes')
      .withIndex('by_session_time', (q) => q.eq('sessionId', sessionId))
      .take(1000),
    ctx.db
      .query('utterances')
      .withIndex('by_session_time', (q) => q.eq('sessionId', sessionId))
      .take(1000),
    ctx.db
      .query('events')
      .withIndex('by_session_time', (q) => q.eq('sessionId', sessionId))
      .take(1000),
  ]);
