import { ConvexError, v } from 'convex/values';
import { internal } from './_generated/api';
import {
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from './_generated/server';
import { LESSON } from '../src/shared/lesson';
import { MAX_SESSION_MS, openSession, rowsOf, spend } from './limits';

export const start = mutation({
  args: { mode: v.union(v.literal('live'), v.literal('demo')) },
  handler: async (ctx, { mode }) => {
    if (!(await spend(ctx, 'sessions', 2000)))
      throw new ConvexError('TutorPen is busy today. Please try again later.');
    return await ctx.db.insert('sessions', {
      lessonId: LESSON.id,
      mode,
      startedAt: Date.now(),
    });
  },
});

export const finish = mutation({
  args: { sessionId: v.id('sessions'), atMs: v.number() },
  handler: async (ctx, { sessionId, atMs }) => {
    await openSession(ctx, sessionId, atMs);
    await ctx.db.patch(sessionId, { endedAtMs: atMs });
    await ctx.scheduler.runAfter(0, internal.sessions.archive, { sessionId });
    await ctx.scheduler.runAfter(0, internal.parent.notify, { sessionId });
  },
});

export const recent = query({
  args: {},
  handler: async (ctx) => {
    const sessions = await ctx.db
      .query('sessions')
      .withIndex('by_started')
      .order('desc')
      .take(12);
    return sessions.map((s) => ({
      _id: s._id,
      mode: s.mode,
      startedAt: s.startedAt,
      live: s.endedAtMs === undefined,
    }));
  },
});

/** Everything the parent replay needs. Reactive, so a live session streams. */
export const timeline = query({
  args: { sessionId: v.id('sessions') },
  handler: async (ctx, { sessionId }) => {
    const session = await ctx.db.get(sessionId);
    if (!session) return null;
    const [[strokes, utterances, events], notice] = await Promise.all([
      rowsOf(ctx, sessionId),
      ctx.db
        .query('parentNotices')
        .withIndex('by_session', (q) => q.eq('sessionId', sessionId))
        .first(),
    ]);
    return {
      session: {
        _id: session._id,
        mode: session.mode,
        startedAt: session.startedAt,
        endedAtMs: session.endedAtMs,
        audioUrl: session.audio
          ? await ctx.storage.getUrl(session.audio)
          : null,
        archiveUrl: session.archive
          ? await ctx.storage.getUrl(session.archive)
          : null,
      },
      strokes,
      utterances,
      events,
      notice,
    };
  },
});

export const generateAudioUploadUrl = mutation({
  args: { sessionId: v.id('sessions') },
  handler: async (ctx, { sessionId }) => {
    const session = await ctx.db.get(sessionId);
    if (!session || session.audio) throw new ConvexError('Not available');
    if (!(await spend(ctx, 'audioUploads', 300)))
      throw new ConvexError('Recording storage is full for today.');
    return await ctx.storage.generateUploadUrl();
  },
});

export const attachAudio = mutation({
  args: { sessionId: v.id('sessions'), audio: v.id('_storage') },
  handler: async (ctx, { sessionId, audio }) => {
    const session = await ctx.db.get(sessionId);
    const file = await ctx.db.system.get(audio);
    if (!session || session.audio || !file)
      throw new ConvexError('Not available');
    // Fifteen minutes of Opus is well under this.
    if (
      file.size > 12_000_000 ||
      Date.now() - session.startedAt > 2 * MAX_SESSION_MS
    ) {
      await ctx.storage.delete(audio);
      throw new ConvexError('Recording is too large');
    }
    await ctx.db.patch(sessionId, { audio });
  },
});

export const snapshot = internalQuery({
  args: { sessionId: v.id('sessions') },
  handler: async (ctx, { sessionId }) => {
    const session = await ctx.db.get(sessionId);
    if (!session) return null;
    const [strokes, utterances, events] = await rowsOf(ctx, sessionId);
    return { session, strokes, utterances, events };
  },
});

/** Freezes the finished session as one replay file in Convex File Storage. */
export const archive = internalAction({
  args: { sessionId: v.id('sessions') },
  handler: async (ctx, { sessionId }) => {
    const data = await ctx.runQuery(internal.sessions.snapshot, { sessionId });
    if (!data) return;
    const strip = <T extends object>(rows: T[]) =>
      rows.map((row) =>
        Object.fromEntries(
          Object.entries(row).filter(
            ([key]) => !key.startsWith('_') && key !== 'sessionId',
          ),
        ),
      );
    const file = new Blob(
      [
        JSON.stringify({
          version: 1,
          lessonId: data.session.lessonId,
          mode: data.session.mode,
          endedAtMs: data.session.endedAtMs,
          strokes: strip(data.strokes),
          utterances: strip(data.utterances),
          events: strip(data.events),
        }),
      ],
      { type: 'application/json' },
    );
    const storageId = await ctx.storage.store(file);
    await ctx.runMutation(internal.sessions.setArchive, {
      sessionId,
      archive: storageId,
    });
  },
});

export const setArchive = internalMutation({
  args: { sessionId: v.id('sessions'), archive: v.id('_storage') },
  handler: async (ctx, { sessionId, archive }) => {
    await ctx.db.patch(sessionId, { archive });
  },
});
