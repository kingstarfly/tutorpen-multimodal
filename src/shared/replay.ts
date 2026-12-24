import type { MisconceptionId, Phase } from './lesson';
import { MISCONCEPTION_IDS } from './lesson';

export type Point = { x: number; y: number; t: number };
export type Stroke = {
  phase: Phase;
  startMs: number;
  endMs: number;
  points: Point[];
  erasedAtMs?: number;
};
export type Utterance = { startMs: number; endMs: number; text: string };
export type EventKind =
  | 'hint'
  | 'selfCorrection'
  | 'misconception'
  | 'answer'
  | 'retryStarted'
  | 'explainer'
  | 'coaching'
  | 'misread'
  | 'sketch';
export type TimelineEvent = {
  phase: Phase;
  atMs: number;
  kind: EventKind;
  text: string;
  misconception?: MisconceptionId;
  source?: 'spoken' | 'written';
  correct?: boolean;
};

export function phaseAt(events: TimelineEvent[], t: number): Phase {
  return events.some((e) => e.kind === 'retryStarted' && e.atMs <= t)
    ? 'retry'
    : 'guided';
}

/** The ink on the page at time `t`, with the stroke in progress cut short. */
export function inkAt(strokes: Stroke[], phase: Phase, t: number): Point[][] {
  return strokes
    .filter(
      (s) =>
        s.phase === phase &&
        s.startMs <= t &&
        (s.erasedAtMs === undefined || s.erasedAtMs > t),
    )
    .map((s) => (s.endMs <= t ? s.points : s.points.filter((p) => p.t <= t)))
    .filter((points) => points.length > 0);
}

export function sessionLength(
  strokes: Stroke[],
  utterances: Utterance[],
  events: TimelineEvent[],
): number {
  return Math.max(
    0,
    ...strokes.map((s) => Math.max(s.endMs, s.erasedAtMs ?? 0)),
    ...utterances.map((u) => u.endMs),
    ...events.map((e) => e.atMs),
  );
}

export const PAUSE_MS = 6000;
/** After the pupil speaks, answers or asks for a hint, the tutor replies: that wait is not the pupil's pause. */
export const TUTOR_TURN_MS = 6000;

/** Stretches with no ink, speech or action: where the pupil stopped to think. */
export function pauses(
  strokes: Stroke[],
  utterances: Utterance[],
  events: TimelineEvent[],
  minGap = PAUSE_MS,
): { startMs: number; endMs: number }[] {
  const busy = [
    ...strokes.map((s) => [s.startMs, s.endMs]),
    ...strokes.flatMap((s) =>
      s.erasedAtMs === undefined ? [] : [[s.erasedAtMs, s.erasedAtMs]],
    ),
    ...utterances.map((u) => [u.startMs, u.endMs + TUTOR_TURN_MS]),
    ...events.map((e) => [
      e.atMs,
      e.kind === 'answer' || e.kind === 'hint'
        ? e.atMs + TUTOR_TURN_MS
        : e.atMs,
    ]),
  ].sort((a, b) => a[0] - b[0]);
  const gaps: { startMs: number; endMs: number }[] = [];
  let head = 0;
  for (const [start, end] of busy) {
    if (start - head >= minGap) gaps.push({ startMs: head, endMs: start });
    head = Math.max(head, end);
  }
  return gaps;
}

export type RadarRow = {
  id: MisconceptionId;
  spoken: number;
  written: number;
  resolved: boolean;
};

/**
 * Counts each misconception by how it showed. It is resolved only when a
 * correct answer follows its last appearance.
 */
export function radar(events: TimelineEvent[]): RadarRow[] {
  const lastCorrect = Math.max(
    -1,
    ...events
      .filter((e) => e.kind === 'answer' && e.correct)
      .map((e) => e.atMs),
  );
  return MISCONCEPTION_IDS.map((id) => {
    const hits = events.filter(
      (e) => e.kind === 'misconception' && e.misconception === id,
    );
    return {
      id,
      spoken: hits.filter((e) => e.source === 'spoken').length,
      written: hits.filter((e) => e.source === 'written').length,
      resolved: hits.length > 0 && hits.every((e) => e.atMs < lastCorrect),
    };
  });
}

export type Transfer =
  | 'notAttempted'
  | 'notYet'
  | 'withSupport'
  | 'independent';

/**
 * What the retry question shows. Independent means a correct answer with no
 * maths help from the tutor on the retry itself: no hint, explainer, nudge
 * about a misconception, coaching in conversation, or wrong attempt.
 */
export function transfer(events: TimelineEvent[]): Transfer {
  const retry = events.filter((e) => e.phase === 'retry');
  const answers = retry.filter((e) => e.kind === 'answer');
  if (answers.length === 0) return 'notAttempted';
  if (!answers.some((e) => e.correct)) return 'notYet';
  const helped =
    retry.some(
      (e) =>
        e.kind === 'hint' ||
        e.kind === 'explainer' ||
        e.kind === 'misconception' ||
        e.kind === 'coaching' ||
        e.kind === 'sketch',
    ) || answers.some((e) => !e.correct);
  return helped ? 'withSupport' : 'independent';
}

export const TRANSFER_COPY: Record<Transfer, string> = {
  notAttempted: 'The retry question has not been attempted yet.',
  notYet: 'The retry question was attempted but not yet answered correctly.',
  withSupport:
    'The retry question was answered correctly, with help from the tutor or after a wrong attempt. That is progress, not yet independent.',
  independent:
    'The retry question was answered correctly first time with no hints and no maths help from the tutor. One independent success on one question; it does not yet show the skill is secure.',
};
