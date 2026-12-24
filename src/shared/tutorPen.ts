import { SKETCHES, type BarModel, type Phase, type Sketch } from './lesson';
import type { Stroke, TimelineEvent } from './replay';

type XY = { x: number; y: number };
export type Box = { x: number; y: number; w: number; h: number };
/** One pen movement by the tutor. `order` staggers the draw-on animation. */
export type TutorStroke = { key: string; order: number; points: XY[] };
export type TutorLabel = {
  key: string;
  order: number;
  x: number;
  y: number;
  text: string;
};
export type TutorDrawing = { strokes: TutorStroke[]; labels: TutorLabel[] };
export type TutorState = {
  /** Index, in the visible ink, of the stroke where the slip showed. */
  slipAt: number | null;
  /** 0 nothing, 1 the bar with the piece shaded, 2 the piece cut up. */
  stage: number;
  solved: boolean;
};

const PAGE_W = 1000;
const PAGE_H = 700;

const boxOf = (points: XY[]): Box => {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
};

/**
 * The written line that holds stroke `index`: every stroke whose middle sits
 * inside that line's height.
 */
export function lineOf(ink: XY[][], index: number): Box | null {
  if (!ink[index]?.length) return null;
  const boxes = ink.map(boxOf);
  let top = boxes[index].y;
  let bottom = top + boxes[index].h;
  const inLine = new Set([index]);
  for (let grew = true; grew; ) {
    grew = false;
    boxes.forEach((b, i) => {
      const mid = b.y + b.h / 2;
      if (inLine.has(i) || mid < top - 6 || mid > bottom + 6) return;
      inLine.add(i);
      top = Math.min(top, b.y);
      bottom = Math.max(bottom, b.y + b.h);
      grew = true;
    });
  }
  return boxOf(
    [...inLine].flatMap((i) => [
      { x: boxes[i].x, y: boxes[i].y },
      { x: boxes[i].x + boxes[i].w, y: boxes[i].y + boxes[i].h },
    ]),
  );
}

/** Deterministic wobble: a steady hand-drawn look and stable tests. */
const wobble = (n: number) => ((Math.sin(n * 12.9898) * 43758.5453) % 1) * 2.4;

function line(a: XY, b: XY, seed: number): XY[] {
  const steps = 6;
  return Array.from({ length: steps + 1 }, (_, i) => ({
    x: a.x + ((b.x - a.x) * i) / steps + wobble(seed + i),
    y: a.y + ((b.y - a.y) * i) / steps + wobble(seed + i + 50),
  }));
}

function circle(box: Box): XY[] {
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  // Wide of the writing, so the oval never cuts across a numeral.
  const rx = box.w / 2 + 44;
  const ry = box.h / 2 + 36;
  const steps = 44;
  // Overshoots the start a little, as a quick circle by hand does.
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = -2.4 + (i / steps) * (Math.PI * 2 + 0.5);
    const grow = 1 + (i / steps) * 0.05;
    return {
      x: Math.max(4, Math.min(PAGE_W - 4, cx + Math.cos(a) * rx * grow)),
      y: Math.max(4, Math.min(PAGE_H - 4, cy + Math.sin(a) * ry * grow)),
    };
  });
}

/**
 * What the tutor's own pen has on the page: a circle round the line with the
 * slip, a bar model sketched in free space, and a tick once it is solved. The
 * pupil's ink is only read, never changed.
 */
export function tutorDrawing(
  ink: XY[][],
  state: TutorState,
  model: BarModel,
): TutorDrawing {
  const strokes: TutorStroke[] = [];
  const labels: TutorLabel[] = [];
  const slip =
    state.slipAt === null || state.solved ? null : lineOf(ink, state.slipAt);

  if (slip) {
    strokes.push({
      key: `circle-${state.slipAt}`,
      order: 0,
      points: circle(slip),
    });
    const right = slip.x + slip.w + 70;
    labels.push({
      key: `look-${state.slipAt}`,
      order: 2,
      text: 'look here',
      ...(right < PAGE_W - 170
        ? { x: right, y: slip.y + slip.h / 2 + 12 }
        : { x: slip.x, y: Math.min(PAGE_H - 12, slip.y + slip.h + 84) }),
    });
  }

  if (state.stage >= 1 && !state.solved) {
    const w = 420;
    const h = 110;
    const x = (PAGE_W - w) / 2;
    // Low on the page, clear of the first lines of working.
    const y = PAGE_H - h - 90;
    const part = w / model.parts;
    if (slip) {
      const from = { x: slip.x + slip.w / 2, y: slip.y + slip.h + 44 };
      const to = { x: x + w / 2, y: y - 44 };
      const aim = Math.atan2(to.y - from.y, to.x - from.x);
      strokes.push(
        { key: 'arrow', order: 3, points: line(from, to, 7) },
        {
          key: 'arrow-head',
          order: 4,
          points: [0.45, 0, -0.45].map((turn) =>
            turn === 0
              ? to
              : {
                  x: to.x - Math.cos(aim + turn) * 22,
                  y: to.y - Math.sin(aim + turn) * 22,
                },
          ),
        },
      );
    }
    strokes.push({
      key: 'bar',
      order: 5,
      points: [
        ...line({ x, y }, { x: x + w, y }, 11),
        ...line({ x: x + w, y }, { x: x + w, y: y + h }, 23),
        ...line({ x: x + w, y: y + h }, { x, y: y + h }, 37),
        ...line({ x, y: y + h }, { x, y: y - 2 }, 41),
      ],
    });
    for (let i = 1; i < model.parts; i++)
      strokes.push({
        key: `part-${i}`,
        order: 5 + i,
        points: line(
          { x: x + part * i, y },
          { x: x + part * i, y: y + h },
          i * 9,
        ),
      });
    // A quick zigzag shades the piece the question starts from.
    const shadeW = part * model.shaded;
    const zigs = Math.round(shadeW / 26);
    strokes.push({
      key: 'shade',
      order: 5 + model.parts,
      points: Array.from({ length: zigs + 1 }, (_, i) => ({
        x: x + 6 + ((shadeW - 12) * i) / zigs + wobble(i),
        y: (i % 2 ? y + h - 8 : y + 8) + wobble(i + 9),
      })),
    });
    labels.push({
      key: 'bar-label',
      order: 6 + model.parts,
      x: x + shadeW / 2 - model.label.length * 7,
      y: y - 12,
      text: model.label,
    });
    if (state.stage >= 2)
      for (let i = 1; i < model.cuts; i++) {
        const cut = y + (h * i) / model.cuts;
        strokes.push({
          key: `cut-${i}`,
          order: i,
          points: line(
            { x: x - 14, y: cut },
            { x: x + w + 14, y: cut },
            i * 13,
          ),
        });
      }
  }

  const last = state.solved ? lineOf(ink, ink.length - 1) : null;
  if (last) {
    const x = Math.min(PAGE_W - 70, last.x + last.w + 34);
    const y = last.y + last.h / 2;
    strokes.push({
      key: 'tick',
      order: 0,
      points: [
        { x, y },
        { x: x + 18, y: y + 24 },
        { x: x + 56, y: y - 34 },
      ],
    });
  }
  return { strokes, labels };
}

const drew = (e: TimelineEvent, sketch: Sketch) =>
  e.kind === 'sketch' && e.text.startsWith(SKETCHES[sketch]);

/** The tutor's pen at time `t` of a stored session, for the parent replay. */
export function tutorStateAt(
  strokes: Stroke[],
  events: TimelineEvent[],
  phase: Phase,
  t: number,
): TutorState {
  const seen = events.filter((e) => e.phase === phase && e.atMs <= t);
  const slip = seen.findLast(
    (e) =>
      e.kind === 'misconception' ||
      (e.kind === 'answer' && !e.correct) ||
      drew(e, 'circle'),
  );
  const visible = strokes.filter(
    (s) =>
      s.phase === phase &&
      s.startMs <= t &&
      (s.erasedAtMs === undefined || s.erasedAtMs > t),
  );
  const disputed =
    slip && seen.some((e) => e.kind === 'misread' && e.atMs >= slip.atMs);
  const target =
    slip &&
    !disputed &&
    strokes.findLast(
      (s) =>
        s.phase === phase &&
        s.startMs <= slip.atMs &&
        (s.erasedAtMs === undefined || s.erasedAtMs > slip.atMs),
    );
  return {
    slipAt: target && visible.includes(target) ? visible.indexOf(target) : null,
    // In order, as the live pen moved: a hint adds a step, a sketch sets one.
    stage: seen.reduce(
      (n, e) =>
        e.kind === 'explainer' || drew(e, 'cuts')
          ? 2
          : e.kind === 'hint'
            ? Math.min(2, n + 1)
            : drew(e, 'bar')
              ? Math.max(n, 1)
              : n,
      0,
    ),
    solved: seen.some((e) => e.kind === 'answer' && e.correct),
  };
}
