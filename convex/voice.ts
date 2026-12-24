import { v } from 'convex/values';
import { internal } from './_generated/api';
import { action, internalMutation } from './_generated/server';
import { MAX_VOICE_TOKENS, spend, spendSession } from './limits';

export const countToken = internalMutation({
  args: { sessionId: v.id('sessions'), token: v.string() },
  handler: async (ctx, { sessionId, token }) =>
    (await spendSession(
      ctx,
      sessionId,
      token,
      'voiceTokens',
      MAX_VOICE_TOKENS,
    )) && (await spend(ctx, 'assemblyaiTokens', 150)),
});

/**
 * Mints a one-minute AssemblyAI streaming token so the browser can open the
 * Think Aloud socket without ever seeing the API key.
 */
export const thinkAloudToken = action({
  args: { sessionId: v.id('sessions'), token: v.string() },
  returns: v.union(
    v.object({ ok: v.literal(true), token: v.string() }),
    v.object({ ok: v.literal(false), reason: v.string() }),
  ),
  handler: async (ctx, args) => {
    const key = process.env.ASSEMBLYAI_API_KEY;
    if (!key)
      return { ok: false as const, reason: 'Live voice is not set up here.' };
    if (!(await ctx.runMutation(internal.voice.countToken, args)))
      return {
        ok: false as const,
        reason: 'Live voice has reached its limit for now.',
      };
    const response = await fetch('https://token.assemblyai.com/v1/token', {
      method: 'POST',
      headers: { Authorization: key, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        product: 'streaming',
        expires_in_seconds: 60,
        max_session_duration_seconds: 600,
        access: {
          tts: { enabled: false },
          speech_to_speech: { enabled: false },
          llm_gateway: { enabled: false },
        },
      }),
    });
    if (!response.ok) {
      console.error('AssemblyAI token request failed', response.status);
      return { ok: false as const, reason: 'Live voice is unavailable.' };
    }
    const { token } = (await response.json()) as { token: string };
    return { ok: true as const, token };
  },
});
