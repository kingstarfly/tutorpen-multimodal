import { useQuery } from 'convex/react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../convex/_generated/api';
import type { Id } from '../convex/_generated/dataModel';
import { mySessions, tokenOf } from './mine';
import { InkCanvas } from './InkCanvas';
import { tutorDrawing, tutorStateAt } from './shared/tutorPen';
import { LESSON, MISCONCEPTIONS } from './shared/lesson';
import {
  TRANSFER_COPY,
  inkAt,
  pauses,
  phaseAt,
  radar,
  sessionLength,
  transfer,
  type RadarRow,
  type TimelineEvent,
} from './shared/replay';

const clock = (ms: number) =>
  `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

const MOMENT: Record<TimelineEvent['kind'], string> = {
  hint: 'Hint',
  selfCorrection: 'Self-correction',
  misconception: 'Misconception',
  answer: 'Answer',
  retryStarted: 'Retry question',
  explainer: 'Explanation',
  coaching: 'Tutor help',
  misread: 'Tutor misread',
  sketch: 'Tutor drew',
};

function Radar({ rows }: { rows: RadarRow[] }) {
  const size = 220;
  const mid = size / 2;
  const reach = 78;
  const spot = (i: number, value: number) => {
    const angle = (Math.PI * 2 * i) / rows.length - Math.PI / 2;
    const r = (Math.min(value, 3) / 3) * reach;
    return [mid + Math.cos(angle) * r, mid + Math.sin(angle) * r] as const;
  };
  const shape = (key: 'spoken' | 'written') =>
    rows.map((row, i) => spot(i, row[key]).join(',')).join(' ');
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      className="radar"
      role="img"
      aria-label="Misconception radar chart"
    >
      {[1, 2, 3].map((ring) => (
        <polygon
          key={ring}
          className="radar-ring"
          points={rows.map((_, i) => spot(i, ring).join(',')).join(' ')}
        />
      ))}
      {rows.map((_, i) => {
        const [x, y] = spot(i, 3);
        return (
          <line
            key={i}
            className="radar-ring"
            x1={mid}
            y1={mid}
            x2={x}
            y2={y}
          />
        );
      })}
      <polygon className="radar-written" points={shape('written')} />
      <polygon className="radar-spoken" points={shape('spoken')} />
      {rows.map((row, i) =>
        (['written', 'spoken'] as const).map((key) => {
          if (row[key] === 0) return null;
          const [x, y] = spot(i, row[key]);
          return (
            <circle
              key={key + i}
              className={`radar-dot-${key}`}
              cx={x}
              cy={y}
              r="5"
            />
          );
        }),
      )}
    </svg>
  );
}

export function Parent({
  sessionId,
  token,
  onPick,
}: {
  sessionId: Id<'sessions'> | null;
  token?: string;
  onPick: (id: Id<'sessions'>) => void;
}) {
  const [mine] = useState(mySessions);
  const recent = useQuery(api.sessions.recent, { mine });
  const chosen = sessionId ?? recent?.[0]?._id ?? null;
  const data = useQuery(
    api.sessions.timeline,
    chosen ? { sessionId: chosen, token: token ?? tokenOf(chosen) } : 'skip',
  );

  const length = useMemo(
    () =>
      data
        ? (data.session.endedAtMs ??
          sessionLength(data.strokes, data.utterances, data.events))
        : 0,
    [data],
  );
  const isLive = data ? data.session.endedAtMs === undefined : false;
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(2);
  const [following, setFollowing] = useState(true);
  const frame = useRef(0);

  // A new session starts at its end, showing the finished page.
  useEffect(() => {
    setFollowing(true);
    setPlaying(false);
  }, [chosen]);
  useEffect(() => {
    if (following) setT(length);
  }, [following, length]);
  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    const tick = (at: number) => {
      const step = (at - last) * speed;
      last = at;
      setT((now) => {
        const next = Math.min(length, now + step);
        if (next >= length) setPlaying(false);
        return next;
      });
      frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame.current);
  }, [playing, speed, length]);

  if (recent === undefined || (chosen && data === undefined))
    return (
      <main className="book">
        <p className="empty">Loading the replay…</p>
      </main>
    );
  if (!chosen || !data)
    return (
      <main className="book">
        <p className="empty">
          No sessions yet. Open the studio and play the judge demo.
        </p>
      </main>
    );

  const { strokes, utterances, events } = data;
  const phase = phaseAt(events, t);
  const page = inkAt(strokes, phase, t);
  const stops = pauses(strokes, utterances, events);
  const rows = radar(events);
  const verdict = transfer(events);
  const speaking = utterances.findLast(
    (u) => u.startMs <= t && t <= u.endMs + 1500,
  );
  const thinking = stops.some((p) => p.startMs <= t && t < p.endMs);
  const pct = (ms: number) =>
    `${length ? Math.min(100, (ms / length) * 100) : 0}%`;
  const seek = (ms: number) => {
    setFollowing(false);
    setPlaying(false);
    setT(ms);
  };
  const play = () => {
    setFollowing(false);
    if (!playing && t >= length) setT(0);
    setPlaying(!playing);
  };
  const moments = [
    ...events.map((e) => ({
      atMs: e.atMs,
      kind: e.kind as string,
      label: MOMENT[e.kind],
      text:
        e.kind === 'answer'
          ? `${e.text} · ${e.correct ? 'correct' : 'not yet'}`
          : e.kind === 'misconception' && e.misconception
            ? `${MISCONCEPTIONS[e.misconception].label} (${e.source})`
            : e.text,
    })),
    ...stops.map((p) => ({
      atMs: p.startMs,
      kind: 'pause',
      label: 'Pause',
      text: `Stopped to think for ${Math.round((p.endMs - p.startMs) / 1000)} s`,
    })),
  ].sort((a, b) => a.atMs - b.atMs);
  const count = (kind: TimelineEvent['kind']) =>
    events.filter((e) => e.kind === kind).length;

  return (
    <main className="book">
      <section className="page page-left" aria-label="Ink replay">
        <div className="replay-head">
          <p className="eyebrow">
            Ink replay ·{' '}
            {phase === 'guided' ? 'Question 1' : 'Question 2 (retry)'}
            {isLive && <span className="live-badge">Live</span>}
          </p>
          <select
            aria-label="Session"
            value={chosen}
            onChange={(e) => onPick(e.target.value as Id<'sessions'>)}
          >
            {!recent?.some((s) => s._id === chosen) && (
              <option value={chosen}>Shared session</option>
            )}
            {(recent ?? []).map((s) => (
              <option key={s._id} value={s._id}>
                {s.mode === 'demo' ? 'Judge demo' : 'Live session'} ·{' '}
                {new Date(s.startedAt).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
                {s.live ? ' · live' : ''}
              </option>
            ))}
          </select>
        </div>
        <p className="replay-question">{LESSON[phase].prompt}</p>
        <div className="paper">
          <InkCanvas
            ink={page}
            tutor={tutorDrawing(
              page,
              tutorStateAt(strokes, events, phase, t),
              LESSON[phase].model,
            )}
            label="Replay of the pupil’s working"
          />
          <p className="spoken" hidden={!speaking && !thinking}>
            {speaking ? `“${speaking.text}”` : 'Thinking quietly…'}
          </p>
        </div>

        <div className="transport">
          <button
            className="icon-button"
            onClick={play}
            aria-label={playing ? 'Pause replay' : 'Play replay'}
          >
            {playing ? <Pause size={20} /> : <Play size={20} />}
          </button>
          <button
            className="icon-button"
            onClick={() => seek(0)}
            aria-label="Back to start"
          >
            <RotateCcw size={18} />
          </button>
          <span className="time">
            {clock(t)} / {clock(length)}
          </span>
          <div className="speeds" role="group" aria-label="Replay speed">
            {[1, 2, 4].map((s) => (
              <button
                key={s}
                className={s === speed ? 'chip chip-on' : 'chip'}
                onClick={() => setSpeed(s)}
                aria-pressed={s === speed}
              >
                {s}×
              </button>
            ))}
          </div>
        </div>

        <div className="track" aria-hidden="true">
          <div className="lanes">
            <div className="lane">
              <span className="lane-name">Ink</span>
              {strokes.map((s) => (
                <i
                  key={s._id}
                  className={
                    s.erasedAtMs === undefined
                      ? 'bit bit-ink'
                      : 'bit bit-erased'
                  }
                  style={{
                    left: pct(s.startMs),
                    width: pct(Math.max(250, s.endMs - s.startMs)),
                  }}
                />
              ))}
            </div>
            <div className="lane">
              <span className="lane-name">Voice</span>
              {utterances.map((u) => (
                <i
                  key={u._id}
                  className="bit bit-voice"
                  style={{
                    left: pct(u.startMs),
                    width: pct(Math.max(400, u.endMs - u.startMs)),
                  }}
                />
              ))}
            </div>
            <div className="lane">
              <span className="lane-name">Moments</span>
              {stops.map((p) => (
                <i
                  key={p.startMs}
                  className="bit bit-pause"
                  style={{
                    left: pct(p.startMs),
                    width: pct(p.endMs - p.startMs),
                  }}
                />
              ))}
              {events.map((e) => (
                <i
                  key={e._id}
                  className={`dot dot-${e.kind}${e.kind === 'answer' && e.correct ? ' dot-correct' : ''}`}
                  style={{ left: pct(e.atMs) }}
                />
              ))}
            </div>
            <i className="playhead" style={{ left: pct(t) }} />
          </div>
        </div>
        <input
          className="scrub"
          type="range"
          min={0}
          max={Math.max(1, Math.round(length))}
          value={Math.round(t)}
          onChange={(e) => seek(Number(e.target.value))}
          aria-label="Replay position"
          aria-valuetext={clock(t)}
        />
      </section>

      <section className="page page-right" aria-label="Evidence">
        <p className="eyebrow">Misconception radar</p>
        <div className="radar-wrap">
          <Radar rows={rows} />
          <ul className="radar-list">
            {rows.map((row) => (
              <li
                key={row.id}
                className={row.spoken + row.written ? '' : 'muted'}
              >
                <strong>{MISCONCEPTIONS[row.id].label}</strong>
                <span>
                  {row.spoken + row.written === 0
                    ? 'not seen'
                    : `said ${row.spoken}× · wrote ${row.written}× · ${row.resolved ? 'corrected later' : 'still open'}`}
                </span>
              </li>
            ))}
          </ul>
        </div>
        <p className="legend">
          <i className="key key-spoken" /> spoken{' '}
          <i className="key key-written" /> written
        </p>

        <p className="eyebrow">What the session shows</p>
        <div className="stats">
          <div>
            <b>{count('hint')}</b>hints opened
          </div>
          <div>
            <b>{stops.length}</b>long pauses
          </div>
          <div>
            <b>{count('selfCorrection')}</b>self-corrections
          </div>
        </div>
        <div className={`verdict verdict-${verdict}`}>
          <strong>Independent retry</strong>
          <p>{TRANSFER_COPY[verdict]}</p>
        </div>

        {data.notice && (
          <div className="notice">
            <strong>
              Note to parent ·{' '}
              {data.notice.channel === 'photon'
                ? data.notice.status === 'sent'
                  ? 'sent by Photon message'
                  : 'Photon message failed'
                : 'shown in app'}
            </strong>
            <p>{data.notice.summary}</p>
            <span className="muted">
              Written by{' '}
              {data.notice.writtenBy === 'claude'
                ? 'Claude from session counts only'
                : 'a fixed template'}
              .
            </span>
          </div>
        )}

        <p className="eyebrow">Moments</p>
        <ol className="moments">
          {moments.map((m, i) => (
            <li key={i}>
              <button
                onClick={() => seek(m.atMs)}
                className={m.atMs <= t ? 'moment moment-past' : 'moment'}
              >
                <span className="time">{clock(m.atMs)}</span>
                <span className={`tag tag-${m.kind}`}>{m.label}</span>
                <span className="moment-text">{m.text}</span>
              </button>
            </li>
          ))}
          {moments.length === 0 && <li className="muted">Nothing yet.</li>}
        </ol>
        {(data.session.audioUrl || data.session.archiveUrl) && (
          <p className="files">
            {data.session.audioUrl && (
              <a href={data.session.audioUrl}>Voice recording</a>
            )}
            {data.session.archiveUrl && (
              <a href={data.session.archiveUrl}>Replay file</a>
            )}
            <span className="muted">stored in Convex File Storage</span>
          </p>
        )}
      </section>
    </main>
  );
}
