import { v } from 'convex/values';
import { internal } from './_generated/api';
import { action, internalMutation } from './_generated/server';
import {
  LESSON,
  MISCONCEPTIONS,
  safeToSay,
  tutorLine,
  type Cue,
} from '../src/shared/lesson';
import { spend } from './limits';
import { misconception, phase } from './schema';

export const TUTOR_MODEL = 'claude-haiku-5-5';

export const countReply = internalMutation({
  args: {},
  handler: (ctx) => spend(ctx, 'claudeTutor', 400),
});

const SYSTEM =
  'You are TutorPen, a warm maths tutor speaking aloud to a ten-year-old who is writing their working on paper. Reply with only the words you say next: one or two short spoken sentences, under 30 words. When the event is a slip you have just circled that line on their page in your own pen, so point to it ("the line I circled"). Never state the answer, never do the calculation and never name the operation to use. After a slip, end with one question that makes them look again. Plain spoken words only: no markdown, no emoji, no lists.';

/**
 * Words what the tutor says next. Claude gets the question and a label for
 * what happened; the pupil's words and ink stay in Convex. Returns null when
 * the caller should speak the authored line instead.
 */
export const say = action({
  args: {
    phase,
    kind: v.union(v.literal('slip'), v.literal('fixed'), v.literal('correct')),
    misconception: v.optional(misconception),
  },
  returns: v.union(v.string(), v.null()),
  handler: async (ctx, args) => {
    const key = process.env.ANTHROPIC_API_KEY;
    if (!key || !(await ctx.runMutation(internal.tutor.countReply, {})))
      return null;
    const question = LESSON[args.phase];
    const cue: Cue =
      args.kind === 'slip'
        ? { kind: 'slip', misconception: args.misconception ?? null }
        : { kind: args.kind };
    const happened =
      cue.kind === 'slip'
        ? `A slip${cue.misconception ? `: ${MISCONCEPTIONS[cue.misconception].label.toLowerCase()}` : ', kind unknown'}.`
        : cue.kind === 'fixed'
          ? 'The pupil noticed their own slip and is correcting it.'
          : `The pupil answered correctly. ${args.phase === 'guided' ? 'Next they try a new question alone with no hints.' : 'They are finished; their grown-up can replay the session.'}`;
    try {
      const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        signal: AbortSignal.timeout(4000),
        headers: {
          'x-api-key': key,
          'anthropic-version': '2023-06-01',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          model: TUTOR_MODEL,
          max_tokens: 90,
          system: SYSTEM,
          messages: [
            {
              role: 'user',
              content: `Question: ${question.prompt}\nEvent: ${happened}\nPoint to get across: ${tutorLine(cue, args.phase)}`,
            },
          ],
        }),
      });
      if (!response.ok) {
        console.error('Claude tutor reply failed', response.status);
        return null;
      }
      const body = (await response.json()) as {
        content?: { type: string; text?: string }[];
      };
      const text = body.content?.find((c) => c.type === 'text')?.text?.trim();
      return text && safeToSay(text, question) ? text : null;
    } catch (error) {
      console.error('Claude tutor reply failed', String(error));
      return null;
    }
  },
});
