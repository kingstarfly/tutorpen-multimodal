import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';

export const phase = v.union(v.literal('guided'), v.literal('retry'));
export const point = v.object({ x: v.number(), y: v.number(), t: v.number() });
export const misconception = v.union(
  v.literal('adds'),
  v.literal('subtracts'),
  v.literal('topsAndBottoms'),
  v.literal('wholeNotPart'),
);

// All `*Ms` fields are milliseconds from the start of the session, so ink,
// speech and actions share one clock and can be replayed together.
export default defineSchema({
  sessions: defineTable({
    lessonId: v.string(),
    mode: v.union(v.literal('live'), v.literal('demo')),
    startedAt: v.number(),
    endedAtMs: v.optional(v.number()),
    audio: v.optional(v.id('_storage')),
    archive: v.optional(v.id('_storage')),
    // SHA-256 of the capability token handed to the browser that started it.
    tokenHash: v.optional(v.string()),
    tutorSays: v.optional(v.number()),
    voiceTokens: v.optional(v.number()),
  }).index('by_mode_started', ['mode', 'startedAt']),

  strokes: defineTable({
    sessionId: v.id('sessions'),
    phase,
    startMs: v.number(),
    endMs: v.number(),
    points: v.array(point),
    erasedAtMs: v.optional(v.number()),
  }).index('by_session_time', ['sessionId', 'startMs']),

  utterances: defineTable({
    sessionId: v.id('sessions'),
    phase,
    startMs: v.number(),
    endMs: v.number(),
    text: v.string(),
    source: v.union(
      v.literal('assemblyai'),
      v.literal('typed'),
      v.literal('demo'),
    ),
  }).index('by_session_time', ['sessionId', 'startMs']),

  events: defineTable({
    sessionId: v.id('sessions'),
    phase,
    atMs: v.number(),
    kind: v.union(
      v.literal('hint'),
      v.literal('selfCorrection'),
      v.literal('misconception'),
      v.literal('answer'),
      v.literal('retryStarted'),
      v.literal('explainer'),
      v.literal('coaching'),
      v.literal('misread'),
      v.literal('sketch'),
    ),
    text: v.string(),
    misconception: v.optional(misconception),
    source: v.optional(v.union(v.literal('spoken'), v.literal('written'))),
    correct: v.optional(v.boolean()),
  }).index('by_session_time', ['sessionId', 'atMs']),

  parentNotices: defineTable({
    sessionId: v.id('sessions'),
    channel: v.union(v.literal('photon'), v.literal('inApp')),
    status: v.union(v.literal('sent'), v.literal('failed')),
    summary: v.string(),
    writtenBy: v.union(v.literal('claude'), v.literal('template')),
    detail: v.optional(v.string()),
  }).index('by_session', ['sessionId']),

  // Daily counters that cap what an anonymous visitor can spend.
  usage: defineTable({
    key: v.string(),
    day: v.string(),
    count: v.number(),
  }).index('by_key_day', ['key', 'day']),
});
