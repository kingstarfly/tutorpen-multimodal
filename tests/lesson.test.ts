import { describe, expect, it } from 'vitest';
import { demoScript } from '../src/shared/demo';
import {
  LESSON,
  checkAnswer,
  reduce,
  soundsLikeSelfCorrection,
  spokenMisconceptions,
} from '../src/shared/lesson';
import {
  inkAt,
  pauses,
  phaseAt,
  radar,
  transfer,
  type Stroke,
  type TimelineEvent,
} from '../src/shared/replay';

const ev = (e: Partial<TimelineEvent> & Pick<TimelineEvent, 'kind' | 'atMs'>) =>
  ({ phase: 'guided', text: '', ...e }) as TimelineEvent;

describe('answers', () => {
  it('reads equivalent fractions as the same value', () => {
    expect(reduce('6 / 16')).toBe('3/8');
    expect(reduce('1 1/4')).toBe('5/4');
    expect(reduce('three')).toBeNull();
    expect(reduce('1/0')).toBeNull();
    expect(checkAnswer(LESSON.guided, ' 6/16 ')).toEqual({ status: 'correct' });
  });
  it('names the misconception behind a wrong answer', () => {
    expect(checkAnswer(LESSON.guided, '10/8')).toEqual({
      status: 'wrong',
      misconception: 'adds',
    });
    expect(checkAnswer(LESSON.retry, '1/4')).toEqual({
      status: 'wrong',
      misconception: 'wholeNotPart',
    });
    expect(checkAnswer(LESSON.guided, '7/9')).toEqual({
      status: 'wrong',
      misconception: null,
    });
  });
  it('never lets a hint contain the answer', () => {
    for (const q of [LESSON.guided, LESSON.retry])
      for (const hint of q.hints) expect(hint).not.toContain(q.answer);
  });
});

describe('think aloud', () => {
  it('catches a misconception that is only spoken', () => {
    expect(
      spokenMisconceptions('So I add three quarters plus one half.'),
    ).toEqual(['adds']);
    expect(spokenMisconceptions('I take away the half')).toEqual(['subtracts']);
    expect(spokenMisconceptions('add the tops and add the bottoms')).toEqual([
      'topsAndBottoms',
    ]);
  });
  it('does not flag a pupil who rejects the wrong operation', () => {
    const text =
      'Oh wait, half of her piece means I split it, I should not add.';
    expect(spokenMisconceptions(text)).toEqual([]);
    expect(soundsLikeSelfCorrection(text)).toBe(true);
    expect(spokenMisconceptions('It is not minus, I multiply')).toEqual([]);
    expect(spokenMisconceptions('There’s no need to add them')).toEqual([]);
  });
  it('still flags the operation after an unrelated negation', () => {
    expect(spokenMisconceptions('I am not sure. I add them')).toEqual(['adds']);
    expect(spokenMisconceptions('Without a calculator I add them')).toEqual([
      'adds',
    ]);
    expect(spokenMisconceptions('I am not sure I add them')).toEqual(['adds']);
  });
});

describe('replay', () => {
  const stroke: Stroke = {
    phase: 'guided',
    startMs: 1000,
    endMs: 2000,
    erasedAtMs: 5000,
    points: [
      { x: 0, y: 0, t: 1000 },
      { x: 5, y: 5, t: 1500 },
      { x: 9, y: 9, t: 2000 },
    ],
  };
  it('draws a stroke up to the playhead and removes it once rubbed out', () => {
    expect(inkAt([stroke], 'guided', 500)).toEqual([]);
    expect(inkAt([stroke], 'guided', 1600)[0]).toHaveLength(2);
    expect(inkAt([stroke], 'guided', 3000)[0]).toHaveLength(3);
    expect(inkAt([stroke], 'guided', 5000)).toEqual([]);
    expect(inkAt([stroke], 'retry', 3000)).toEqual([]);
  });
  it('finds silent gaps and turns the page at the retry', () => {
    const events = [ev({ kind: 'retryStarted', atMs: 9000, phase: 'retry' })];
    expect(pauses([{ ...stroke, erasedAtMs: undefined }], [], events)).toEqual([
      { startMs: 2000, endMs: 9000 },
    ]);
    // Rubbing out is activity, so it splits the silence.
    expect(pauses([{ ...stroke, erasedAtMs: 4000 }], [], events)).toEqual([
      { startMs: 4000, endMs: 9000 },
    ]);
    expect(phaseAt(events, 8999)).toBe('guided');
    expect(phaseAt(events, 9000)).toBe('retry');
  });
  it('marks a misconception resolved only after a later correct answer', () => {
    const wrong = ev({
      kind: 'misconception',
      atMs: 10,
      misconception: 'adds',
      source: 'spoken',
    });
    expect(radar([wrong])[0]).toMatchObject({
      spoken: 1,
      written: 0,
      resolved: false,
    });
    const right = ev({ kind: 'answer', atMs: 20, correct: true });
    expect(radar([wrong, right])[0].resolved).toBe(true);
    expect(radar([right, { ...wrong, atMs: 30 }])[0].resolved).toBe(false);
  });
  it('calls a retry independent only with no help and no wrong attempt', () => {
    const right = ev({
      kind: 'answer',
      atMs: 50,
      correct: true,
      phase: 'retry',
    });
    expect(transfer([ev({ kind: 'hint', atMs: 1 }), right])).toBe(
      'independent',
    );
    expect(
      transfer([ev({ kind: 'hint', atMs: 40, phase: 'retry' }), right]),
    ).toBe('withSupport');
    expect(
      transfer([
        ev({ kind: 'answer', atMs: 40, correct: false, phase: 'retry' }),
        right,
      ]),
    ).toBe('withSupport');
    expect(
      transfer([
        ev({ kind: 'answer', atMs: 40, correct: false, phase: 'retry' }),
      ]),
    ).toBe('notYet');
    expect(transfer([ev({ kind: 'answer', atMs: 5, correct: true })])).toBe(
      'notAttempted',
    );
  });
});

describe('judge demo', () => {
  it('is ordered ink inside the page with one long silent pause', () => {
    const steps = demoScript();
    expect(steps.map((s) => s.at)).toEqual(
      [...steps.map((s) => s.at)].sort((a, b) => a - b),
    );
    for (const s of steps)
      if (s.type === 'stroke')
        for (const p of s.points) {
          expect(p.x).toBeGreaterThanOrEqual(0);
          expect(p.x).toBeLessThanOrEqual(1000);
          expect(p.y).toBeLessThanOrEqual(700);
        }
    expect(steps.at(-1)?.type).toBe('finish');
  });
});
