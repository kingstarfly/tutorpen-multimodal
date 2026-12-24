# TutorPen Multimodal: Build Break submission map

**Problem.** A child gets a maths question wrong and nobody sees where the
thinking slipped: the answer is marked, the working is not, and the parent only
hears "I don't get it".

**Solution.** TutorPen is a tutor that sits beside the page. The pupil writes
working and thinks aloud; the tutor listens to both and answers out loud.

**Wow.** The moment a slip is said or written, the tutor picks up its own
orange pen, circles that exact line on the pupil's page and sketches a bar
model next to it while it speaks, without touching the pupil's ink or giving
the answer. A parent can then scrub the whole session, ink, voice and the
tutor's pen together, with honest evidence about the independent retry.

Live: <https://tutorpen-multimodal.xingxiang-personal.workers.dev>

Judges need no login and no microphone: open the site and press **Play the judge
demo**. The demo writes a scripted fictional session through the same Convex
mutations a live pupil uses, so the parent replay it produces is real stored data.

## Partner map

| Partner        | What it does here                                                                                                                                                                                                                                                                                                            | Source                                                                    |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| **Convex**     | Schema for sessions, timestamped strokes, utterances, events, parent notices                                                                                                                                                                                                                                                 | `convex/schema.ts`                                                        |
| Convex         | Mutations that record each stroke, utterance, answer, hint and self-correction, with server-side answer checking                                                                                                                                                                                                             | `convex/studio.ts`                                                        |
| Convex         | Reactive queries: `sessions.timeline` streams a session to the parent view while the pupil is still writing                                                                                                                                                                                                                  | `convex/sessions.ts`, `src/Parent.tsx`                                    |
| Convex         | File Storage: the voice recording upload and an immutable JSON replay archive written by an action                                                                                                                                                                                                                           | `convex/sessions.ts` (`generateAudioUploadUrl`, `attachAudio`, `archive`) |
| Convex         | Actions and scheduler: token minting, archive, parent notice after the retry                                                                                                                                                                                                                                                 | `convex/voice.ts`, `convex/sessions.ts`, `convex/parent.ts`               |
| Convex         | Per-day caps on every paid call                                                                                                                                                                                                                                                                                              | `convex/limits.ts`                                                        |
| **AssemblyAI** | Universal-Streaming speech to text. A Convex action mints a short-lived token; the key never reaches the browser                                                                                                                                                                                                             | `convex/voice.ts`                                                         |
| AssemblyAI     | Browser microphone → 16 kHz PCM → streaming WebSocket; each final turn is stamped on the same clock as the ink                                                                                                                                                                                                               | `src/useThinkAloud.ts`                                                    |
| **Photon**     | Sends the parent a message outside the app when the retry is finished; falls back to an in-app note                                                                                                                                                                                                                          | `convex/parent.ts` (`notify`)                                             |
| **Sentry**     | Browser error monitoring with an error boundary; errors only, no replay and no pupil content                                                                                                                                                                                                                                 | `src/main.tsx`                                                            |
| **Anthropic**  | Claude Haiku 5.5 words what the tutor says aloud after a slip, a self-correction or a correct answer, from the question, what the pupil just said, the last few turns and a picture of the page, so it can answer questions like "what is on the page?"; replies that give the answer away are dropped for the authored line | `convex/tutor.ts` (`say`), `src/shared/lesson.ts` (`safeToSay`)           |
| Anthropic      | Claude Sonnet 5.6 writes the two-sentence parent note from counts and labels only, with a fixed-template fallback                                                                                                                                                                                                            | `convex/parent.ts` (`claudeSummary`)                                      |

Hedra is not used. The "stuck" explanation is a local animated diagram in
`src/Explainer.tsx`; nothing in this repository calls Hedra.

## Where the teaching logic lives

| Behaviour                                                             | Source                   | Tests                  |
| --------------------------------------------------------------------- | ------------------------ | ---------------------- |
| Answer checking, misconception naming, spoken misconception detection | `src/shared/lesson.ts`   | `tests/lesson.test.ts` |
| Ink at a point in time, pauses, radar, independent-transfer verdict   | `src/shared/replay.ts`   | `tests/lesson.test.ts` |
| The tutor's pen: circled line, bar model, tick, and its replay        | `src/shared/tutorPen.ts` | `tests/lesson.test.ts` |
| Scripted judge demo                                                   | `src/shared/demo.ts`     | `tests/lesson.test.ts` |
| Whole flow at 1440×900 and 320×568 (Chromium and WebKit)              | `src/`                   | `tests/e2e/`           |

The misconception detector is a small set of rules for one fictional lesson
(a fraction of a fraction), not a general model. The parent view never says a
skill is mastered: one correct retry with no hints is reported as one
independent success on one question.

## Run it

```sh
pnpm install
pnpm convex:local   # local Convex backend, no account needed
pnpm dev
pnpm test && pnpm test:e2e
```

Server-side settings (set with `convex env set`, never in Git):
`ASSEMBLYAI_API_KEY`, `ANTHROPIC_API_KEY`, `PHOTON_API_KEY`, `PHOTON_PROJECT_ID`,
`PHOTON_SPACE_ID`, `PHOTON_SENDER_ID`. Browser build setting: `VITE_SENTRY_DSN`.
Each is optional; without it that feature falls back (typed thinking, authored
tutor lines, template note, in-app notice, no monitoring) and the judge demo still works.

Deploy: `convex deploy`, then build with `VITE_CONVEX_URL` (and optionally
`VITE_SENTRY_DSN`) set and run `wrangler deploy`. `LIVE_URL=<site> pnpm test:e2e`
runs the browser suite against the deployed site. Run it only while
the `PHOTON_*` settings are unset there: the suite finishes a fictional live
session, which would otherwise be sent to the real parent space.

All data in the demo is fictional. Do not enter a real child's details.
