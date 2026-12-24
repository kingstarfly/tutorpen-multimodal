import { describe, expect, it } from 'vitest';
import { demoScript } from '../src/shared/demo';
import {
  LESSON,
  MISCONCEPTION_IDS,
  mentionsMaths,
  checkAnswer,
  reduce,
  praiseOnly,
  safeToSay,
  SKETCHES,
  splitSketch,
  tutorLine,
  soundsLikeSelfCorrection,
  spokenMisconceptions,
} from '../src/shared/lesson';
import {
  inkAt,
  PAUSE_MS,
  TUTOR_TURN_MS,
  pauses,
  phaseAt,
  radar,
  transfer,
  type Stroke,
  type TimelineEvent,
} from '../src/shared/replay';
import { lineOf, tutorDrawing, tutorStateAt } from '../src/shared/tutorPen';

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
  it('does not flag sound unit reasoning or multiplying', () => {
    for (const text of [
      'Each quarter is 2 units so 3 units plus 3 units is 6 units',
      'I add up the shaded parts',
      'Take away the unshaded units and 3 units are left for Arun',
      'I multiply the tops and multiply the bottoms',
      'three quarters times a half',
    ])
      expect(spokenMisconceptions(text)).toEqual([]);
    expect(spokenMisconceptions('I add the tops and add the bottoms')).toEqual([
      'topsAndBottoms',
    ]);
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
    const events = [ev({ kind: 'retryStarted', atMs: 12000, phase: 'retry' })];
    expect(pauses([{ ...stroke, erasedAtMs: undefined }], [], events)).toEqual([
      { startMs: 2000, endMs: 12000 },
    ]);
    // Rubbing out is activity, so it splits the silence.
    expect(pauses([{ ...stroke, erasedAtMs: 4000 }], [], events)).toEqual([
      { startMs: 4000, endMs: 12000 },
    ]);
    // Waiting for the tutor's reply after speaking is not a pause.
    const spoke = {
      phase: 'guided' as const,
      startMs: 2000,
      endMs: 3000,
      text: 'do I add them',
      source: 'typed' as const,
    };
    expect(pauses([], [spoke], events)).toEqual([]);
    expect(
      pauses([], [spoke], [{ ...events[0], atMs: 3000 + 2 * PAUSE_MS }]),
    ).toEqual([{ startMs: 3000 + TUTOR_TURN_MS, endMs: 3000 + 2 * PAUSE_MS }]);
    const hint = ev({ kind: 'hint', atMs: 4000 });
    expect(pauses([], [], [hint, events[0]])).toEqual([]);
    expect(phaseAt(events, 11999)).toBe('guided');
    expect(phaseAt(events, 12000)).toBe('retry');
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
    // A nudge about a spoken misconception on the retry is tutor help.
    expect(
      transfer([
        ev({
          kind: 'misconception',
          atMs: 40,
          phase: 'retry',
          misconception: 'adds',
          source: 'spoken',
        }),
        ev({
          kind: 'answer',
          atMs: 50,
          correct: true,
          phase: 'retry',
          text: '1/6',
        }),
      ]),
    ).toBe('withSupport');
    expect(
      transfer([ev({ kind: 'coaching', atMs: 40, phase: 'retry' }), right]),
    ).toBe('withSupport');
    // The same nudge on the first question does not count against the retry.
    expect(
      transfer([
        ev({ kind: 'misconception', atMs: 4, misconception: 'adds' }),
        right,
      ]),
    ).toBe('independent');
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
    const answer = steps.find((s) => s.type === 'answer')!;
    const hint = steps.find((s) => s.type === 'hint')!;
    expect(hint.at - answer.at).toBeGreaterThanOrEqual(
      PAUSE_MS + TUTOR_TURN_MS,
    );
  });
});

describe('tutor pen', () => {
  const stroke = (x: number, y: number) => [
    { x, y },
    { x: x + 40, y: y + 60 },
  ];
  const ink = [stroke(100, 100), stroke(200, 110), stroke(100, 300)];

  it('circles only the line with the slip and leaves the ink alone', () => {
    expect(lineOf(ink, 1)).toEqual({ x: 100, y: 100, w: 140, h: 70 });
    const before = JSON.stringify(ink);
    const drawing = tutorDrawing(
      ink,
      { slipAt: 1, stage: 0, solved: false },
      LESSON.guided.model,
    );
    expect(drawing.strokes.map((s) => s.key)).toEqual(['circle-1']);
    expect(drawing.labels.map((l) => l.text)).toEqual(['look here']);
    expect(JSON.stringify(ink)).toBe(before);
    for (const p of drawing.strokes.flatMap((s) => s.points)) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(1000);
      expect(p.y).toBeLessThanOrEqual(700);
    }
  });

  it('draws nothing for a line that was rubbed out, and ticks a solved page', () => {
    const none = { slipAt: 5, stage: 0, solved: false };
    expect(tutorDrawing(ink, none, LESSON.guided.model).strokes).toEqual([]);
    const solved = { slipAt: 1, stage: 2, solved: true };
    expect(
      tutorDrawing(ink, solved, LESSON.guided.model).strokes.map((s) => s.key),
    ).toEqual(['tick']);
  });

  it('sketches the bar on a hint and cuts it on the next', () => {
    const keys = (stage: number) =>
      tutorDrawing(
        ink,
        { slipAt: null, stage, solved: false },
        LESSON.retry.model,
      ).strokes.map((s) => s.key);
    expect(keys(1)).toEqual(['bar', 'part-1', 'part-2', 'shade']);
    expect(keys(2)).toEqual([...keys(1), 'cut-1', 'cut-2', 'cut-3']);
  });

  it('replays the tutor pen from stored events', () => {
    const strokes = [
      { phase: 'guided' as const, startMs: 100, endMs: 200, points: [] },
      {
        phase: 'guided' as const,
        startMs: 300,
        endMs: 400,
        points: [],
        erasedAtMs: 900,
      },
    ];
    const events = [
      {
        phase: 'guided' as const,
        atMs: 500,
        kind: 'answer' as const,
        text: '5/4',
        correct: false,
      },
      { phase: 'guided' as const, atMs: 700, kind: 'hint' as const, text: '' },
    ];
    expect(tutorStateAt(strokes, events, 'guided', 400).slipAt).toBeNull();
    expect(tutorStateAt(strokes, events, 'guided', 800)).toEqual({
      slipAt: 1,
      stage: 1,
      solved: false,
    });
    expect(tutorStateAt(strokes, events, 'guided', 1000).slipAt).toBeNull();
    // A slip after the rub-out lands on the working that is still there.
    const later = [{ ...events[0], atMs: 950 }];
    expect(tutorStateAt(strokes, later, 'guided', 1000).slipAt).toBe(0);
  });
});

describe('tutor voice', () => {
  it('tells encouragement apart from maths help', () => {
    expect(mentionsMaths('You are doing well, keep going.')).toBe(false);
    expect(mentionsMaths('I can see a blue line on your page.')).toBe(false);
    expect(mentionsMaths('Think about which amount is being split.')).toBe(
      true,
    );
    expect(mentionsMaths('Try drawing the ribbon in thirds.')).toBe(true);
  });
  it('reads the drawing a model reply asks for and keeps it out of the speech', () => {
    expect(
      splitSketch('Let me sketch it. What do you notice?\nDRAW: bar'),
    ).toEqual({ text: 'Let me sketch it. What do you notice?', draw: 'bar' });
    expect(splitSketch('Look again here. draw: Circle')).toEqual({
      text: 'Look again here.',
      draw: 'circle',
    });
    expect(
      splitSketch('I will cut it. DRAW: cuts What do you notice?'),
    ).toEqual({
      text: 'I will cut it. What do you notice?',
      draw: 'cuts',
    });
    expect(splitSketch('Keep going.\nDRAW: pizza').draw).toBeNull();
    expect(splitSketch('You could draw a square.').draw).toBeNull();
  });
  it('replays a drawing the tutor chose to make, and counts it as support', () => {
    const strokes = [
      {
        phase: 'guided' as const,
        startMs: 100,
        points: [{ x: 1, y: 1, t: 100 }],
      },
    ] as Parameters<typeof tutorStateAt>[0];
    const sketch = (text: string, atMs: number) =>
      ev({ kind: 'sketch', atMs, text });
    const events = [
      sketch(SKETCHES.circle, 200),
      sketch(SKETCHES.bar, 300),
      sketch(SKETCHES.cuts, 400),
    ];
    expect(tutorStateAt(strokes, events, 'guided', 250)).toEqual({
      slipAt: 0,
      stage: 0,
      solved: false,
    });
    expect(tutorStateAt(strokes, events, 'guided', 350).stage).toBe(1);
    expect(tutorStateAt(strokes, events, 'guided', 450).stage).toBe(2);
    // A hint after the tutor's own bar adds the cuts, as it does live.
    expect(
      tutorStateAt(
        strokes,
        [
          sketch(`${SKETCHES.bar} Tutor said: “Look at the bar.”`, 300),
          ev({ kind: 'hint', atMs: 350 }),
        ],
        'guided',
        400,
      ).stage,
    ).toBe(2);
    expect(
      transfer([
        ev({ kind: 'sketch', atMs: 40, phase: 'retry', text: SKETCHES.bar }),
        ev({ kind: 'answer', atMs: 50, correct: true, phase: 'retry' }),
      ]),
    ).toBe('withSupport');
  });
  it('refuses a model reply that gives the answer away or is not plain speech', () => {
    const q = LESSON.guided;
    expect(
      safeToSay('Look at the line I circled. What is being split?', q),
    ).toBe(true);
    expect(safeToSay('It is 3/8.', q)).toBe(false);
    expect(safeToSay('So you get three eighths!', q)).toBe(false);
    expect(safeToSay('That makes 6 / 16 of it.', q)).toBe(false);
    expect(safeToSay('**Look** here', q)).toBe(false);
    expect(safeToSay('Mei has 3/4 of a pizza, look again.', q)).toBe(true);
    for (const id of MISCONCEPTION_IDS)
      for (const phase of ['guided', 'retry'] as const)
        expect(
          safeToSay(
            tutorLine({ kind: 'slip', misconception: id }, phase),
            LESSON[phase],
          ),
        ).toBe(true);
  });
});

describe('praise after a right answer', () => {
  it('holds back a reply that sets its own next question', () => {
    expect(praiseOnly('Yes, that’s it. Now try one on your own.')).toBe(true);
    expect(
      praiseOnly(
        'Well done. Now try one on your own: Sam has 2/3 of a cake and gives 1/2 of his piece to Lily.',
      ),
    ).toBe(false);
    expect(praiseOnly('Well done! What fraction does Lily get?')).toBe(false);
    expect(
      praiseOnly(
        'Well done. Sam has two thirds of a cake and gives half to Lily. Work out her share.',
      ),
    ).toBe(false);
  });
});
