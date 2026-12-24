import { useMutation } from 'convex/react';
import {
  Eraser,
  Lightbulb,
  Mic,
  MicOff,
  Play,
  Presentation,
  Send,
  Undo2,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { api } from '../convex/_generated/api';
import type { Id } from '../convex/_generated/dataModel';
import { Explainer } from './Explainer';
import { rememberSession } from './mine';
import { InkCanvas } from './InkCanvas';
import { demoScript } from './shared/demo';
import { LESSON, type Phase } from './shared/lesson';
import type { Point } from './shared/replay';
import { useThinkAloud } from './useThinkAloud';

type Caption = { text: string; flagged: boolean };
type Coach = { tone: 'nudge' | 'good' | 'hint' | 'plain'; text: string };
type Run = {
  id: Id<'sessions'>;
  mode: 'live' | 'demo';
};

const WELCOME: Coach = {
  tone: 'plain',
  text: 'Write your working on the page and say what you are thinking. I listen to both.',
};

export function Studio({
  onFinished,
}: {
  onFinished: (id: Id<'sessions'>) => void;
}) {
  const startSession = useMutation(api.sessions.start);
  const finishSession = useMutation(api.sessions.finish);
  const addStroke = useMutation(api.studio.addStroke);
  const undoStrokes = useMutation(api.studio.undo);
  const addUtterance = useMutation(api.studio.addUtterance);
  const submitAnswer = useMutation(api.studio.submitAnswer);
  const openHint = useMutation(api.studio.openHint);
  const openExplainer = useMutation(api.studio.openExplainer);
  const startRetry = useMutation(api.studio.startRetry);
  const uploadUrl = useMutation(api.sessions.generateAudioUploadUrl);
  const attachAudio = useMutation(api.sessions.attachAudio);

  const run = useRef<Run | null>(null);
  const starting = useRef<Promise<Run> | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const demoClock = useRef(0);
  const clock = useRef<{ t0: number | null; demo: boolean }>({
    t0: null,
    demo: false,
  });
  const timers = useRef<number[]>([]);

  const [mode, setMode] = useState<'idle' | 'live' | 'demo'>('idle');
  const [phase, setPhase] = useState<Phase>('guided');
  const [ink, setInk] = useState<Point[][]>([]);
  const [captions, setCaptions] = useState<Caption[]>([]);
  const [coach, setCoach] = useState<Coach>(WELCOME);
  const [answer, setAnswer] = useState('');
  const [typed, setTyped] = useState('');
  const [solved, setSolved] = useState(false);
  const [wrongs, setWrongs] = useState(0);
  const [hintsLeft, setHintsLeft] = useState(LESSON.guided.hints.length);
  const [explaining, setExplaining] = useState(false);
  const [finished, setFinished] = useState<Id<'sessions'> | null>(null);
  const [problem, setProblem] = useState('');

  /** The session clock. It starts with the pupil's first mark or word. */
  const now = useCallback(() => {
    if (clock.current.demo) return demoClock.current;
    clock.current.t0 ??= performance.now();
    return performance.now() - clock.current.t0;
  }, []);
  const voice = useThinkAloud(now);

  /** Runs writes one at a time so Convex sees them in the order they happened. */
  const send = useCallback(
    <T,>(job: (r: Run) => Promise<T>): Promise<T | undefined> => {
      const next = queue.current.then(async () => {
        try {
          return await job(await starting.current!);
        } catch (error) {
          console.error(error);
          setProblem('That did not save. Check the connection and try again.');
          return undefined;
        }
      });
      queue.current = next;
      return next;
    },
    [],
  );

  const begin = useCallback(
    (kind: 'live' | 'demo') => {
      if (starting.current) return;
      setMode(kind);
      clock.current.demo = kind === 'demo';
      starting.current = startSession({ mode: kind }).then((id) => {
        rememberSession(id);
        run.current = { id, mode: kind };
        return run.current;
      });
      starting.current.catch(() =>
        setProblem('TutorPen could not start a session. Reload and try again.'),
      );
    },
    [startSession],
  );

  const stroke = useCallback(
    (points: Point[]) => {
      setInk((all) => [...all, points]);
      void send((r) => addStroke({ sessionId: r.id, points }));
    },
    [addStroke, send],
  );

  const undo = useCallback(
    (count: number, atMs: number) => {
      setInk((all) => all.slice(0, Math.max(0, all.length - count)));
      void send((r) => undoStrokes({ sessionId: r.id, atMs, count }));
    },
    [send, undoStrokes],
  );

  const say = useCallback(
    async (
      text: string,
      startMs: number,
      endMs: number,
      source: 'assemblyai' | 'typed' | 'demo',
    ) => {
      const found = await send((r) =>
        addUtterance({ sessionId: r.id, startMs, endMs, text, source }),
      );
      if (!found) return;
      setCaptions((all) => [
        ...all.slice(-5),
        { text, flagged: found.length > 0 },
      ]);
      if (found.length > 0) setCoach({ tone: 'nudge', text: found[0].nudge });
    },
    [addUtterance, send],
  );

  const check = useCallback(
    async (text: string, atMs: number) => {
      const result = await send((r) =>
        submitAnswer({ sessionId: r.id, atMs, answer: text }),
      );
      if (!result) return;
      if (result.status === 'unreadable')
        return setCoach({
          tone: 'plain',
          text: 'Write your answer as a fraction, like 2/5.',
        });
      if (result.status === 'wrong') {
        setWrongs((n) => n + 1);
        return setCoach({ tone: 'nudge', text: result.nudge });
      }
      setSolved(true);
      setAnswer('');
      setCoach({
        tone: 'good',
        text:
          phase === 'guided'
            ? 'That is right. Now try one on your own, with no hints.'
            : 'That is right. Your grown-up can replay how you got there.',
      });
    },
    [phase, send, submitAnswer],
  );

  const hint = useCallback(
    async (atMs: number) => {
      const text = await send((r) => openHint({ sessionId: r.id, atMs }));
      if (!text) return;
      setHintsLeft((n) => n - 1);
      setCoach({ tone: 'hint', text });
    },
    [openHint, send],
  );

  const retry = useCallback(
    async (atMs: number) => {
      await send((r) => startRetry({ sessionId: r.id, atMs }));
      setPhase('retry');
      setInk([]);
      setSolved(false);
      setWrongs(0);
      setHintsLeft(LESSON.retry.hints.length);
      setCoach({
        tone: 'plain',
        text: 'A new question. Think aloud as you go.',
      });
    },
    [send, startRetry],
  );

  const finish = useCallback(
    async (atMs: number) => {
      const audio = await voice.stop();
      const id = await send(async (r) => {
        if (audio && audio.size > 0) {
          // The replay matters more than the recording: finish without it.
          try {
            const response = await fetch(await uploadUrl({ sessionId: r.id }), {
              method: 'POST',
              headers: { 'Content-Type': audio.type || 'audio/webm' },
              body: audio,
            });
            const { storageId } = (await response.json()) as {
              storageId: Id<'_storage'>;
            };
            await attachAudio({ sessionId: r.id, audio: storageId });
          } catch (error) {
            console.error(error);
          }
        }
        await finishSession({ sessionId: r.id, atMs });
        return r.id;
      });
      if (id) setFinished(id);
    },
    [attachAudio, finishSession, send, uploadUrl, voice],
  );

  const playDemo = useCallback(() => {
    if (mode !== 'idle') return;
    begin('demo');
    setCoach({
      tone: 'plain',
      text: 'Judge demo: a fictional pupil thinks aloud while writing.',
    });
    const speed =
      Number(new URLSearchParams(location.search).get('speed')) || 1;
    for (const step of demoScript()) {
      timers.current.push(
        window.setTimeout(() => {
          demoClock.current = step.at;
          if (step.type === 'stroke') stroke(step.points);
          else if (step.type === 'say')
            void say(step.text, step.at, step.endMs, 'demo');
          else if (step.type === 'answer') {
            setAnswer(step.text);
            void check(step.text, step.at);
          } else if (step.type === 'undo') undo(step.count, step.at);
          else if (step.type === 'hint') void hint(step.at);
          else if (step.type === 'retry') void retry(step.at);
          else void finish(step.at);
        }, step.at / speed),
      );
    }
  }, [begin, check, finish, hint, mode, retry, say, stroke, undo]);

  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  useEffect(() => {
    if (new URLSearchParams(location.search).has('demo')) playDemo();
    // Only on first load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const question = LESSON[phase];
  const busy = mode === 'demo';
  const live = () => {
    if (mode === 'idle') begin('live');
  };
  const stuck = wrongs >= 2 || hintsLeft === 0;

  const onAnswer = (e: FormEvent) => {
    e.preventDefault();
    if (!answer.trim() || busy) return;
    live();
    void check(answer, now());
  };
  const onTyped = (e: FormEvent) => {
    e.preventDefault();
    if (!typed.trim() || busy) return;
    live();
    const at = now();
    void say(typed, at, at + 400, 'typed');
    setTyped('');
  };
  const toggleMic = () => {
    if (voice.state === 'on') return void voice.stop();
    live();
    void starting.current?.then(() =>
      voice.start(
        (heard) =>
          void say(heard.text, heard.startMs, heard.endMs, 'assemblyai'),
      ),
    );
  };

  return (
    <main className="book">
      <section className="page page-left" aria-label="Question and coach">
        <p className="eyebrow">
          {phase === 'guided'
            ? 'Question 1 · with your coach'
            : 'Question 2 · on your own'}
        </p>
        <h1 className="question">{question.prompt}</h1>

        <div
          className={`coach coach-${coach.tone}`}
          role="status"
          aria-live="polite"
        >
          <span className="coach-who">TutorPen</span>
          <p>{coach.text}</p>
        </div>

        <div className="voice" aria-label="Think aloud">
          <div className="voice-head">
            <button
              className={voice.state === 'on' ? 'chip chip-on' : 'chip'}
              onClick={toggleMic}
              disabled={busy || voice.state === 'starting' || finished !== null}
            >
              {voice.state === 'on' ? <MicOff size={16} /> : <Mic size={16} />}
              {voice.state === 'on'
                ? 'Stop listening'
                : voice.state === 'starting'
                  ? 'Starting…'
                  : 'Think aloud'}
            </button>
            {voice.state === 'on' && (
              <span className="pulse" aria-hidden="true" />
            )}
          </div>
          <ul className="captions" aria-label="What you said">
            {captions.map((c, i) => (
              <li key={i} className={c.flagged ? 'flagged' : ''}>
                {c.text}
              </li>
            ))}
            {voice.partial && <li className="partial">{voice.partial}</li>}
            {captions.length === 0 && !voice.partial && (
              <li className="muted">
                Your spoken thinking shows here, lined up with your ink.
              </li>
            )}
          </ul>
          {voice.problem && <p className="problem">{voice.problem}</p>}
          <form className="row" onSubmit={onTyped}>
            <input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder="No mic? Type your thinking"
              aria-label="Type your thinking"
              maxLength={300}
              disabled={busy || finished !== null}
            />
            <button
              className="icon-button"
              aria-label="Add thinking"
              disabled={busy || !typed.trim()}
            >
              <Send size={18} />
            </button>
          </form>
        </div>

        {mode === 'idle' && (
          <button className="demo-button" onClick={playDemo}>
            <Play size={18} /> Play the judge demo
          </button>
        )}
        {problem && <p className="problem">{problem}</p>}
      </section>

      <section className="page page-right" aria-label="Working page">
        <div className="paper">
          <InkCanvas
            ink={ink}
            label="Your working"
            now={busy || finished !== null ? undefined : now}
            onStroke={
              busy || finished !== null
                ? undefined
                : (points) => {
                    live();
                    stroke(points);
                  }
            }
          />
          {ink.length === 0 && (
            <p className="paper-empty handwriting">Write your working here</p>
          )}
        </div>

        <div className="tools">
          <button
            className="chip"
            onClick={() => undo(1, now())}
            disabled={busy || ink.length === 0 || finished !== null}
          >
            <Undo2 size={16} /> Undo
          </button>
          <button
            className="chip"
            onClick={() => undo(ink.length, now())}
            disabled={busy || ink.length === 0 || finished !== null}
          >
            <Eraser size={16} /> Clear
          </button>
          <button
            className="chip"
            onClick={() => {
              live();
              void hint(now());
            }}
            disabled={busy || hintsLeft === 0 || solved || finished !== null}
          >
            <Lightbulb size={16} /> Hint ({hintsLeft})
          </button>
          {stuck && !solved && (
            <button
              className="chip chip-accent"
              disabled={busy}
              onClick={() => {
                live();
                setExplaining(true);
                const atMs = now();
                void send((r) => openExplainer({ sessionId: r.id, atMs }));
              }}
            >
              <Presentation size={16} /> Show me a picture
            </button>
          )}
        </div>

        {finished ? (
          <button className="primary" onClick={() => onFinished(finished)}>
            Open the parent replay
          </button>
        ) : solved ? (
          <button
            className="primary"
            disabled={busy}
            onClick={() =>
              phase === 'guided' ? void retry(now()) : void finish(now())
            }
          >
            {phase === 'guided'
              ? 'Try one on your own'
              : 'Finish and share with my grown-up'}
          </button>
        ) : (
          <form className="row answer" onSubmit={onAnswer}>
            <label htmlFor="answer">My answer</label>
            <input
              id="answer"
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              placeholder="e.g. 2/5"
              inputMode="text"
              autoComplete="off"
              maxLength={12}
              disabled={busy}
            />
            <button className="primary" disabled={busy || !answer.trim()}>
              Check
            </button>
          </form>
        )}
      </section>
      {explaining && <Explainer onClose={() => setExplaining(false)} />}
    </main>
  );
}
