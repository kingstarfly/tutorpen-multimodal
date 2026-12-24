import { useRef, useState, type PointerEvent } from 'react';
import type { Point } from './shared/replay';
import type { TutorDrawing } from './shared/tutorPen';

export const PAGE_W = 1000;
export const PAGE_H = 700;

export function inkPath(points: { x: number; y: number }[]): string {
  if (points.length === 1) return `M${points[0].x} ${points[0].y}l0.01 0`;
  let d = `M${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    d += `Q${a.x.toFixed(1)} ${a.y.toFixed(1)} ${((a.x + b.x) / 2).toFixed(1)} ${((a.y + b.y) / 2).toFixed(1)}`;
  }
  const last = points[points.length - 1];
  return `${d}L${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
}

/** A small picture of the page for the tutor model: blue ink, orange pen. */
export function pagePng(
  ink: Point[][],
  tutor: TutorDrawing,
): string | undefined {
  const scale = 0.6;
  const canvas = document.createElement('canvas');
  canvas.width = PAGE_W * scale;
  canvas.height = PAGE_H * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(scale, scale);
  ctx.lineCap = ctx.lineJoin = 'round';
  const draw = (strokes: { x: number; y: number }[][], colour: string) => {
    ctx.strokeStyle = colour;
    ctx.lineWidth = 5;
    for (const points of strokes)
      if (points.length > 0) ctx.stroke(new Path2D(inkPath(points)));
  };
  draw(ink, '#1d3a8a');
  draw(
    tutor.strokes.map((s) => s.points),
    '#e2582d',
  );
  ctx.fillStyle = '#e2582d';
  ctx.font = '28px sans-serif';
  for (const l of tutor.labels) ctx.fillText(l.text, l.x, l.y);
  return canvas.toDataURL('image/png').split(',')[1];
}

export function InkCanvas({
  ink,
  label,
  tutor,
  now,
  onStroke,
}: {
  ink: Point[][];
  label: string;
  /** The tutor's own pen, drawn over the page without touching the ink. */
  tutor?: TutorDrawing;
  /** Session clock. Leave out, with `onStroke`, for a read-only page. */
  now?: () => number;
  onStroke?: (points: Point[]) => void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const drawing = useRef<{ id: number; points: Point[] } | null>(null);
  const [live, setLive] = useState<Point[]>([]);

  const at = (e: PointerEvent): Point => {
    // The page is letterboxed inside the element, so map through the SVG's own
    // transform rather than the element's box.
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(
      svg.current!.getScreenCTM()!.inverse(),
    );
    const clamp = (n: number, max: number) => Math.max(0, Math.min(max, n));
    return {
      x: clamp(p.x, PAGE_W),
      y: clamp(p.y, PAGE_H),
      t: Math.round(now!()),
    };
  };
  const down = (e: PointerEvent) => {
    if (!onStroke || !now || drawing.current || !e.isPrimary) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = { id: e.pointerId, points: [at(e)] };
    setLive(drawing.current.points);
  };
  const move = (e: PointerEvent) => {
    const d = drawing.current;
    if (!d || d.id !== e.pointerId || d.points.length >= 1400) return;
    d.points.push(at(e));
    setLive([...d.points]);
  };
  const up = (e: PointerEvent) => {
    const d = drawing.current;
    if (!d || d.id !== e.pointerId) return;
    drawing.current = null;
    setLive([]);
    onStroke?.(d.points);
  };

  return (
    <svg
      ref={svg}
      className={onStroke ? 'ink ink-live' : 'ink'}
      viewBox={`0 0 ${PAGE_W} ${PAGE_H}`}
      role="img"
      aria-label={label}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
    >
      {ink.map((points, i) => (
        <path key={i} d={inkPath(points)} />
      ))}
      {live.length > 0 && <path d={inkPath(live)} />}
      {tutor && (
        <g className="tutor-ink" aria-label="Tutor’s drawing">
          {tutor.strokes.map((s) => (
            <path
              key={s.key}
              d={inkPath(s.points)}
              pathLength={1}
              style={{ animationDelay: `${s.order * 180}ms` }}
            />
          ))}
          {tutor.labels.map((l) => (
            <text
              key={l.key}
              x={l.x}
              y={l.y}
              className="handwriting"
              style={{ animationDelay: `${l.order * 180}ms` }}
            >
              {l.text}
            </text>
          ))}
        </g>
      )}
    </svg>
  );
}
