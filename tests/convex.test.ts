// @vitest-environment edge-runtime
/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { describe, expect, it } from 'vitest';
import { api, internal } from '../convex/_generated/api';
import { MAX_TUTOR_SAYS, MAX_VOICE_TOKENS } from '../convex/limits';
import schema from '../convex/schema';

const modules = import.meta.glob('../convex/**/*.ts');
const stroke = [
  { x: 10, y: 10, t: 5 },
  { x: 20, y: 20, t: 9 },
];

describe('session capability token', () => {
  it('lets the browser that started a session write to it and read it', async () => {
    const t = convexTest(schema, modules);
    const { id, token } = await t.mutation(api.sessions.start, {
      mode: 'live',
    });
    await t.mutation(api.studio.addStroke, {
      sessionId: id,
      token,
      points: stroke,
    });
    const seen = await t.query(api.sessions.timeline, { sessionId: id, token });
    expect(seen?.strokes).toHaveLength(1);
    // Only the hash is stored.
    const row = await t.run((ctx) => ctx.db.get(id));
    expect(row?.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(row)).not.toContain(token);
  });

  it('rejects a missing or wrong token on writes, reads and paid calls', async () => {
    const t = convexTest(schema, modules);
    const { id } = await t.mutation(api.sessions.start, { mode: 'live' });
    const other = await t.mutation(api.sessions.start, { mode: 'live' });
    for (const token of ['', 'guess', other.token]) {
      const who = { sessionId: id, token };
      await expect(
        t.mutation(api.studio.addStroke, { ...who, points: stroke }),
      ).rejects.toThrow('Not allowed');
      await expect(
        t.mutation(api.studio.submitAnswer, { ...who, atMs: 1, answer: '1/4' }),
      ).rejects.toThrow('Not allowed');
      await expect(
        t.mutation(api.studio.addUtterance, {
          ...who,
          startMs: 1,
          endMs: 2,
          text: 'hello',
          source: 'typed',
        }),
      ).rejects.toThrow('Not allowed');
      await expect(
        t.mutation(api.sessions.finish, { ...who, atMs: 1 }),
      ).rejects.toThrow('Not allowed');
      await expect(t.query(api.sessions.timeline, who)).rejects.toThrow(
        'Not allowed',
      );
      await expect(t.mutation(internal.tutor.countReply, who)).rejects.toThrow(
        'Not allowed',
      );
      await expect(t.mutation(internal.voice.countToken, who)).rejects.toThrow(
        'Not allowed',
      );
    }
    await expect(
      t.query(api.sessions.timeline, { sessionId: id }),
    ).rejects.toThrow('Not allowed');
    expect(
      await t.query(api.sessions.recent, {
        mine: [{ sessionId: id, token: 'guess' }],
      }),
    ).toEqual([]);
    const rows = await t.run((ctx) => ctx.db.query('strokes').collect());
    expect(rows).toHaveLength(0);
  });

  it('keeps a judge demo open to read, but not to write, without a token', async () => {
    const t = convexTest(schema, modules);
    const { id } = await t.mutation(api.sessions.start, { mode: 'demo' });
    expect(
      await t.query(api.sessions.timeline, { sessionId: id }),
    ).not.toBeNull();
    await expect(
      t.mutation(api.studio.addStroke, {
        sessionId: id,
        token: '',
        points: stroke,
      }),
    ).rejects.toThrow('Not allowed');
  });
});

describe('per-session caps', () => {
  it('stops tutor replies and voice tokens at the session allowance', async () => {
    const t = convexTest(schema, modules);
    const who = await t
      .mutation(api.sessions.start, { mode: 'live' })
      .then(({ id, token }) => ({ sessionId: id, token }));
    for (let i = 0; i < MAX_TUTOR_SAYS; i++)
      expect(await t.mutation(internal.tutor.countReply, who)).toBe(true);
    expect(await t.mutation(internal.tutor.countReply, who)).toBe(false);
    for (let i = 0; i < MAX_VOICE_TOKENS; i++)
      expect(await t.mutation(internal.voice.countToken, who)).toBe(true);
    expect(await t.mutation(internal.voice.countToken, who)).toBe(false);

    // One session running out leaves another session's allowance alone.
    const next = await t
      .mutation(api.sessions.start, { mode: 'live' })
      .then(({ id, token }) => ({ sessionId: id, token }));
    expect(await t.mutation(internal.tutor.countReply, next)).toBe(true);
    // The public actions refuse without calling a provider.
    expect(
      await t
        .action(api.voice.thinkAloudToken, who)
        .catch(() => ({ ok: false })),
    ).toMatchObject({ ok: false });
  });
});
