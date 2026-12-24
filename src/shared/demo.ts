import type { Point } from './replay';

// A tiny single-line handwriting font: each glyph is a list of pen strokes in a
// unit box, so the judge demo writes real timestamped ink instead of a video.
const G: Record<string, number[][][]> = {
  '1': [
    [
      [0.3, 0.25],
      [0.5, 0.05],
      [0.5, 1],
    ],
  ],
  '2': [
    [
      [0.15, 0.25],
      [0.3, 0.05],
      [0.65, 0.05],
      [0.8, 0.25],
      [0.7, 0.5],
      [0.15, 1],
      [0.85, 1],
    ],
  ],
  '3': [
    [
      [0.15, 0.15],
      [0.4, 0.03],
      [0.7, 0.12],
      [0.75, 0.3],
      [0.45, 0.48],
      [0.75, 0.62],
      [0.8, 0.82],
      [0.5, 1],
      [0.15, 0.88],
    ],
  ],
  '4': [
    [
      [0.65, 1],
      [0.65, 0.03],
      [0.1, 0.68],
      [0.9, 0.68],
    ],
  ],
  '5': [
    [
      [0.8, 0.05],
      [0.25, 0.05],
      [0.2, 0.45],
      [0.5, 0.38],
      [0.78, 0.55],
      [0.78, 0.82],
      [0.5, 1],
      [0.15, 0.9],
    ],
  ],
  '6': [
    [
      [0.75, 0.08],
      [0.4, 0.2],
      [0.2, 0.55],
      [0.22, 0.85],
      [0.5, 1],
      [0.75, 0.85],
      [0.75, 0.62],
      [0.5, 0.5],
      [0.22, 0.65],
    ],
  ],
  '8': [
    [
      [0.5, 0.48],
      [0.25, 0.3],
      [0.3, 0.08],
      [0.5, 0.02],
      [0.7, 0.08],
      [0.75, 0.3],
      [0.5, 0.48],
      [0.2, 0.72],
      [0.3, 0.95],
      [0.5, 1],
      [0.7, 0.95],
      [0.8, 0.72],
      [0.5, 0.48],
    ],
  ],
  '/': [
    [
      [0.85, 0],
      [0.15, 1],
    ],
  ],
  '+': [
    [
      [0.5, 0.3],
      [0.5, 0.8],
    ],
    [
      [0.2, 0.55],
      [0.8, 0.55],
    ],
  ],
  '=': [
    [
      [0.2, 0.42],
      [0.8, 0.42],
    ],
    [
      [0.2, 0.68],
      [0.8, 0.68],
    ],
  ],
  x: [
    [
      [0.25, 0.35],
      [0.75, 0.8],
    ],
    [
      [0.75, 0.35],
      [0.25, 0.8],
    ],
  ],
};

export type DemoStep =
  | { at: number; type: 'stroke'; points: Point[] }
  | { at: number; type: 'say'; text: string; endMs: number }
  | { at: number; type: 'answer'; text: string }
  | { at: number; type: 'undo'; count: number }
  | { at: number; type: 'hint' | 'retry' | 'finish' };

const STROKE_MS = 190;
const LIFT_MS = 90;

/** Deterministic wobble so the ink looks hand-drawn and tests stay stable. */
const wobble = (n: number) => (Math.sin(n * 12.9898) * 43758.5453) % 1;

function write(
  text: string,
  x: number,
  y: number,
  at: number,
  size = 78,
): { steps: DemoStep[]; end: number; strokes: number } {
  const steps: DemoStep[] = [];
  let t = at;
  let seed = x + y;
  for (const char of text) {
    if (char === ' ') {
      x += size * 0.3;
      continue;
    }
    for (const stroke of G[char] ?? []) {
      const points: Point[] = [];
      const segments = stroke.length - 1;
      for (let i = 0; i < segments; i++) {
        for (let k = 0; k < 4; k++) {
          const f = k / 4;
          const a = stroke[i];
          const b = stroke[i + 1];
          points.push({
            x:
              x +
              (a[0] + (b[0] - a[0]) * f) * size * 0.62 +
              wobble(seed++) * 1.6,
            y: y + (a[1] + (b[1] - a[1]) * f) * size + wobble(seed++) * 1.6,
            t: Math.round(t + ((i + f) / segments) * STROKE_MS),
          });
        }
      }
      const last = stroke[segments];
      points.push({
        x: x + last[0] * size * 0.62,
        y: y + last[1] * size,
        t: t + STROKE_MS,
      });
      steps.push({ at: t + STROKE_MS, type: 'stroke', points });
      t += STROKE_MS + LIFT_MS;
    }
    x += size * 0.72;
  }
  return { steps, end: t, strokes: steps.length };
}

/**
 * The judge demo: a fictional pupil thinks aloud, adds where the question asks
 * for a part of a part, pauses, takes a hint, corrects it, then solves the
 * retry question unaided.
 */
export function demoScript(): DemoStep[] {
  const steps: DemoStep[] = [];
  const say = (at: number, text: string, endMs: number) =>
    steps.push({ at, type: 'say', text, endMs });

  say(600, 'Mei has three quarters, and Arun gets half.', 2400);
  const first = write('3/4 + 1/2', 90, 120, 2700);
  steps.push(...first.steps);
  say(5200, 'So I add three quarters plus one half.', 7200);
  const sum = write('= 5/4', 620, 120, 7500);
  steps.push(...sum.steps);
  steps.push({ at: 9600, type: 'answer', text: '5/4' });
  // A long, silent think. The parent replay shows this as a hesitation.
  steps.push({ at: 21800, type: 'hint' });
  say(
    22900,
    'Oh wait, half of her piece means I split it, I should not add.',
    25900,
  );
  steps.push({ at: 26200, type: 'undo', count: first.strokes + sum.strokes });
  const second = write('3/4 x 1/2 = 3/8', 90, 330, 26800);
  steps.push(...second.steps);
  say(
    second.end + 200,
    'Three times one is three, four times two is eight. Three eighths.',
    second.end + 3000,
  );
  steps.push({ at: second.end + 3400, type: 'answer', text: '3/8' });

  const turn = second.end + 5200;
  steps.push({ at: turn, type: 'retry' });
  say(
    turn + 700,
    'Now the ribbon. A quarter of two thirds means I multiply.',
    turn + 3400,
  );
  const third = write('2/3 x 1/4 = 2/12', 90, 150, turn + 3600);
  steps.push(...third.steps);
  say(
    third.end + 200,
    'Two twelfths is the same as one sixth.',
    third.end + 2300,
  );
  const simple = write('= 1/6', 620, 330, third.end + 2500);
  steps.push(...simple.steps);
  steps.push({ at: simple.end + 600, type: 'answer', text: '1/6' });
  steps.push({ at: simple.end + 1800, type: 'finish' });
  return steps.sort((a, b) => a.at - b.at);
}
