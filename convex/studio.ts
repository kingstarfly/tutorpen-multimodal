import { ConvexError, v } from 'convex/values';
import type { Id } from './_generated/dataModel';
import { mutation, type QueryCtx } from './_generated/server';
import {
  LESSON,
  MISCONCEPTIONS,
  checkAnswer,
  soundsLikeSelfCorrection,
  spokenMisconceptions,
} from '../src/shared/lesson';
import {
  MAX_STROKES,
  MAX_UTTERANCES,
  currentPhase,
  openSession,
} from './limits';
import { point } from './schema';

const strokesOf = (ctx: QueryCtx, sessionId: Id<'sessions'>) =>
  ctx.db
    .query('strokes')
    .withIndex('by_session_time', (q) => q.eq('sessionId', sessionId));

export const addStroke = mutation({
  args: {
    sessionId: v.id('sessions'),
    token: v.string(),
    points: v.array(point),
  },
  handler: async (ctx, { sessionId, token, points }) => {
    if (points.length === 0 || points.length > 1500)
      throw new ConvexError('Stroke is empty or too long');
    const startMs = points[0].t;
    const endMs = points[points.length - 1].t;
    await openSession(ctx, sessionId, token, startMs);
    await openSession(ctx, sessionId, token, endMs);
    if (
      points.some(
        (p, i) =>
          !(p.x >= 0 && p.x <= 1000 && p.y >= 0 && p.y <= 1000) ||
          !(p.t >= (points[i - 1]?.t ?? startMs)),
      )
    )
      throw new ConvexError('Stroke is malformed');
    const existing = await strokesOf(ctx, sessionId).take(MAX_STROKES + 1);
    if (existing.length > MAX_STROKES) throw new ConvexError('Page is full');
    const { phase } = await currentPhase(ctx, sessionId);
    await ctx.db.insert('strokes', {
      sessionId,
      phase,
      startMs,
      endMs,
      points,
    });
  },
});

/** Rubs out the newest strokes. A rub-out is evidence of self-correction. */
export const undo = mutation({
  args: {
    sessionId: v.id('sessions'),
    token: v.string(),
    atMs: v.number(),
    count: v.number(),
  },
  handler: async (ctx, { sessionId, token, atMs, count }) => {
    await openSession(ctx, sessionId, token, atMs);
    const { phase, events } = await currentPhase(ctx, sessionId);
    const strokes = await strokesOf(ctx, sessionId)
      .order('desc')
      .take(MAX_STROKES);
    const targets = strokes
      .filter((s) => s.phase === phase && s.erasedAtMs === undefined)
      .slice(0, Math.max(1, count));
    for (const s of targets) await ctx.db.patch(s._id, { erasedAtMs: atMs });
    const recent = events.some(
      (e) => e.kind === 'selfCorrection' && Math.abs(atMs - e.atMs) < 4000,
    );
    if (targets.length > 0 && !recent)
      await ctx.db.insert('events', {
        sessionId,
        phase,
        atMs,
        kind: 'selfCorrection',
        source: 'written',
        text: 'Rubbed out working and tried again',
      });
    return targets.length;
  },
});

export const addUtterance = mutation({
  args: {
    sessionId: v.id('sessions'),
    token: v.string(),
    startMs: v.number(),
    endMs: v.number(),
    text: v.string(),
    source: v.union(
      v.literal('assemblyai'),
      v.literal('typed'),
      v.literal('demo'),
    ),
  },
  handler: async (
    ctx,
    { sessionId, token, startMs, endMs, source, ...args },
  ) => {
    const text = args.text.trim().slice(0, 400);
    if (!text || endMs < startMs) throw new ConvexError('Nothing was said');
    await openSession(ctx, sessionId, token, startMs);
    await openSession(ctx, sessionId, token, endMs);
    const said = await ctx.db
      .query('utterances')
      .withIndex('by_session_time', (q) => q.eq('sessionId', sessionId))
      .take(MAX_UTTERANCES + 1);
    if (said.length > MAX_UTTERANCES) throw new ConvexError('Session is full');
    const { phase } = await currentPhase(ctx, sessionId);
    await ctx.db.insert('utterances', {
      sessionId,
      phase,
      startMs,
      endMs,
      text,
      source,
    });
    const found = spokenMisconceptions(text);
    for (const id of found)
      await ctx.db.insert('events', {
        sessionId,
        phase,
        atMs: endMs,
        kind: 'misconception',
        source: 'spoken',
        misconception: id,
        text: `Said: “${text}”`,
      });
    if (found.length === 0 && soundsLikeSelfCorrection(text))
      await ctx.db.insert('events', {
        sessionId,
        phase,
        atMs: endMs,
        kind: 'selfCorrection',
        source: 'spoken',
        text: `Said: “${text}”`,
      });
    return found.map((id) => ({ id, nudge: MISCONCEPTIONS[id].nudge }));
  },
});

export const submitAnswer = mutation({
  args: {
    sessionId: v.id('sessions'),
    token: v.string(),
    atMs: v.number(),
    answer: v.string(),
  },
  handler: async (ctx, { sessionId, token, atMs, ...args }) => {
    await openSession(ctx, sessionId, token, atMs);
    const answer = args.answer.trim().slice(0, 20);
    const { phase } = await currentPhase(ctx, sessionId);
    const result = checkAnswer(LESSON[phase], answer);
    if (result.status === 'unreadable')
      return { status: 'unreadable' as const };
    await ctx.db.insert('events', {
      sessionId,
      phase,
      atMs,
      kind: 'answer',
      text: answer,
      correct: result.status === 'correct',
    });
    if (result.status === 'correct') return { status: 'correct' as const };
    if (result.misconception)
      await ctx.db.insert('events', {
        sessionId,
        phase,
        atMs,
        kind: 'misconception',
        source: 'written',
        misconception: result.misconception,
        text: `Answered ${answer}`,
      });
    return {
      status: 'wrong' as const,
      nudge: result.misconception
        ? MISCONCEPTIONS[result.misconception].nudge
        : 'Not yet. Read the question again and say what is being split.',
    };
  },
});

export const openHint = mutation({
  args: { sessionId: v.id('sessions'), token: v.string(), atMs: v.number() },
  handler: async (ctx, { sessionId, token, atMs }) => {
    await openSession(ctx, sessionId, token, atMs);
    const { phase, events } = await currentPhase(ctx, sessionId);
    const hints = LESSON[phase].hints;
    const opened = events.filter(
      (e) => e.kind === 'hint' && e.phase === phase,
    ).length;
    if (opened >= hints.length) return null;
    await ctx.db.insert('events', {
      sessionId,
      phase,
      atMs,
      kind: 'hint',
      text: `Opened hint ${opened + 1} of ${hints.length}`,
    });
    return hints[opened];
  },
});

export const openExplainer = mutation({
  args: { sessionId: v.id('sessions'), token: v.string(), atMs: v.number() },
  handler: async (ctx, { sessionId, token, atMs }) => {
    await openSession(ctx, sessionId, token, atMs);
    const { phase } = await currentPhase(ctx, sessionId);
    await ctx.db.insert('events', {
      sessionId,
      phase,
      atMs,
      kind: 'explainer',
      text: 'Watched the animated explanation',
    });
  },
});

/** Turns the page to the retry question, once the guided one is solved. */
export const startRetry = mutation({
  args: { sessionId: v.id('sessions'), token: v.string(), atMs: v.number() },
  handler: async (ctx, { sessionId, token, atMs }) => {
    await openSession(ctx, sessionId, token, atMs);
    const { phase, events } = await currentPhase(ctx, sessionId);
    if (phase === 'retry') return;
    if (!events.some((e) => e.kind === 'answer' && e.correct))
      throw new ConvexError('Solve the first question before the retry');
    await ctx.db.insert('events', {
      sessionId,
      phase: 'retry',
      atMs,
      kind: 'retryStarted',
      text: 'Started the retry question',
    });
  },
});

/** The pupil says the tutor marked something they did not write. */
export const misread = mutation({
  args: { sessionId: v.id('sessions'), token: v.string(), atMs: v.number() },
  handler: async (ctx, { sessionId, token, atMs }) => {
    await openSession(ctx, sessionId, token, atMs);
    const { phase } = await currentPhase(ctx, sessionId);
    await ctx.db.insert('events', {
      sessionId,
      phase,
      atMs,
      kind: 'misread',
      text: 'Told the tutor “that’s not what I wrote”',
    });
  },
});
