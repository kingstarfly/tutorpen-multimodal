import { v } from 'convex/values';
import { internal } from './_generated/api';
import { internalAction, internalMutation } from './_generated/server';
import { MISCONCEPTIONS } from '../src/shared/lesson';
import { TRANSFER_COPY, pauses, radar, transfer } from '../src/shared/replay';
import { spend } from './limits';

export const CLAUDE_MODEL = 'claude-sonnet-5-6';

export const record = internalMutation({
  args: {
    sessionId: v.id('sessions'),
    channel: v.union(v.literal('photon'), v.literal('inApp')),
    status: v.union(v.literal('sent'), v.literal('failed')),
    summary: v.string(),
    writtenBy: v.union(v.literal('claude'), v.literal('template')),
    detail: v.optional(v.string()),
  },
  handler: async (ctx, notice) => {
    await ctx.db.insert('parentNotices', notice);
  },
});

export const countClaude = internalMutation({
  args: {},
  handler: (ctx) => spend(ctx, 'claudeSummaries', 60),
});

/**
 * Only counts and labels leave Convex. The pupil's words and ink never go to
 * the model.
 */
async function claudeSummary(facts: string): Promise<string | null> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return null;
  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: CLAUDE_MODEL,
      max_tokens: 160,
      system:
        'You write a short note to a parent about one maths practice session. Use only the facts given. Two or three plain sentences, under 60 words. No praise words, no exclamation marks, no advice beyond one concrete next step. Never claim the child has mastered anything, and do not promise future lessons. Plain text only: no heading, no markdown.',
      messages: [{ role: 'user', content: facts }],
    }),
  });
  if (!response.ok) {
    console.error('Claude summary failed', response.status);
    return null;
  }
  const body = (await response.json()) as {
    content?: { type: string; text?: string }[];
  };
  const text = body.content?.find((c) => c.type === 'text')?.text?.trim();
  return text && text.length <= 600 && !/master|[*#]/i.test(text) ? text : null;
}

/** Closes the loop with the parent once the retry question has been tried. */
export const notify = internalAction({
  args: { sessionId: v.id('sessions') },
  handler: async (ctx, { sessionId }) => {
    const data = await ctx.runQuery(internal.sessions.snapshot, { sessionId });
    if (!data) return;
    const verdict = transfer(data.events);
    if (verdict === 'notAttempted') return;

    const seen = radar(data.events).filter((r) => r.spoken + r.written > 0);
    const hints = data.events.filter((e) => e.kind === 'hint').length;
    const fixes = data.events.filter((e) => e.kind === 'selfCorrection').length;
    const stops = pauses(data.strokes, data.utterances, data.events).length;
    const facts = [
      'Topic: a fraction of a fraction.',
      seen.length
        ? `Misconceptions seen: ${seen
            .map(
              (r) =>
                `${MISCONCEPTIONS[r.id].label} (spoken ${r.spoken}, written ${r.written}, ${r.resolved ? 'later corrected' : 'not corrected'})`,
            )
            .join('; ')}.`
        : 'No misconceptions seen.',
      `Hints opened: ${hints}. Self-corrections: ${fixes}. Long pauses: ${stops}.`,
      `Retry question: ${TRANSFER_COPY[verdict]}`,
    ].join('\n');

    const template = [
      seen.length
        ? `Today’s sticking point: ${seen.map((r) => MISCONCEPTIONS[r.id].label.toLowerCase()).join(', ')}.`
        : 'No misconceptions showed today.',
      `${hints} hint${hints === 1 ? '' : 's'} opened, ${fixes} self-correction${fixes === 1 ? '' : 's'}.`,
      TRANSFER_COPY[verdict],
    ].join(' ');

    const written = (await ctx.runMutation(internal.parent.countClaude, {}))
      ? await claudeSummary(facts).catch(() => null)
      : null;
    const summary = written ?? template;
    const writtenBy = written ? ('claude' as const) : ('template' as const);

    const {
      PHOTON_API_KEY,
      PHOTON_PROJECT_ID,
      PHOTON_SPACE_ID,
      PHOTON_SENDER_ID,
    } = process.env;
    // The demo never messages a real person; it shows the note in the app.
    if (
      data.session.mode === 'demo' ||
      !PHOTON_API_KEY ||
      !PHOTON_PROJECT_ID ||
      !PHOTON_SPACE_ID ||
      !PHOTON_SENDER_ID
    ) {
      await ctx.runMutation(internal.parent.record, {
        sessionId,
        channel: 'inApp',
        status: 'sent',
        summary,
        writtenBy,
      });
      return;
    }
    const response = await fetch(
      `https://api.photon.codes/v1/projects/${PHOTON_PROJECT_ID}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${PHOTON_API_KEY}`,
          'Photon-Version': '2026-07-01',
          'Content-Type': 'application/json',
          'Idempotency-Key': `tutorpen-${sessionId}`,
        },
        body: JSON.stringify({
          spaceId: PHOTON_SPACE_ID,
          senderId: PHOTON_SENDER_ID,
          content: {
            type: 'text',
            format: 'plain',
            text: `TutorPen: ${summary}`,
          },
        }),
      },
    );
    await ctx.runMutation(internal.parent.record, {
      sessionId,
      channel: 'photon',
      status: response.ok ? 'sent' : 'failed',
      summary,
      writtenBy,
      detail: response.ok ? undefined : `Photon returned ${response.status}`,
    });
  },
});
