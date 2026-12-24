import { useAction, useMutation } from 'convex/react';
import {
  ArrowUp,
  Eraser,
  Lightbulb,
  Mic,
  Play,
  Square,
  Undo2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { api } from '../convex/_generated/api';
import type { Id } from '../convex/_generated/dataModel';
import { Explainer } from './Explainer';
import { rememberSession } from './mine';
import { InkCanvas, pagePng } from './InkCanvas';
import { demoScript } from './shared/demo';
import {
  LESSON,
  LISTENING,
  NEW_QUESTION,
  WELCOME,
  checkAnswer,
  reduce,
  soundsLikeSelfCorrection,
  tutorLine,
  type Cue,
  type Phase,
  type Turn,
} from './shared/lesson';
import type { Point } from './shared/replay';
import { tutorDrawing, type TutorDrawing } from './shared/tutorPen';
import { useThinkAloud } from './useThinkAloud';
import { useTutorVoice } from './useTutorVoice';

/** What the tutor is saying now. `cue` names why, for tests and styling. */
type Saying = { text: string; cue: string };
type Run = {
  id: Id<'sessions'>;
  token: string;
  mode: 'live' | 'demo';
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
  const reportMisread = useMutation(api.studio.misread);
  const uploadUrl = useMutation(api.sessions.generateAudioUploadUrl);
  const attachAudio = useMutation(api.sessions.attachAudio);
  const tutorSay = useAction(api.tutor.say);

  const run = useRef<Run | null>(null);
  const stagePane = useRef<HTMLElement>(null);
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
  const [heard, setHeard] = useState('');
  const [saying, setSaying] = useState<Saying>({
    text: WELCOME,
    cue: 'welcome',
  });
  const [thinking, setThinking] = useState(false);
  const [typed, setTyped] = useState('');
  // The tutor's pen: where the slip is, and how much of the bar is drawn.
  const [slipAt, setSlipAt] = useState<number | null>(null);
  const [stage, setStage] = useState(0);
  const inkCount = useRef(0);
  const phaseNow = useRef<Phase>('guided');
  const turn = useRef(0);
  const acks = useRef(0);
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
  const tutorVoice = useTutorVoice();
  const { speak, isSpeaking } = tutorVoice;
  const said = useRef(WELCOME);
  // What Claude is shown: the conversation so far and the page as it is now.
  const turns = useRef<Turn[]>([]);
  const pageNow = useRef<{ ink: Point[][]; drawing: TutorDrawing }>({
    ink: [],
    drawing: { strokes: [], labels: [] },
  });

  /** The tutor says one thing at a time: on the page, and aloud. */
  const tell = useCallback(
    (text: string, cue: string) => {
      turn.current++;
      setThinking(false);
      if (said.current !== text || !isSpeaking()) speak(text);
      said.current = text;
      turns.current = [...turns.current, { who: 'tutor' as const, text }].slice(
        -8,
      );
      setSaying({ text, cue });
    },
    [isSpeaking, speak],
  );

  /**
   * The tutor reacts: its pen moves at once, then it speaks. A live session
   * asks Claude for the wording and falls back to the authored line.
   */
  const react = useCallback(
    async (cue: Cue, saidNow?: string) => {
      const phase = phaseNow.current;
      const tag =
        cue.kind === 'slip'
          ? `slip:${cue.misconception ?? 'unknown'}`
          : cue.kind === 'chat'
            ? 'listening'
            : cue.kind;
      if (cue.kind === 'slip')
        setSlipAt(inkCount.current > 0 ? inkCount.current - 1 : null);
      const authored =
        cue.kind === 'chat'
          ? LISTENING[acks.current++ % LISTENING.length]
          : tutorLine(cue, phase);
      const session = run.current;
      if (session?.mode !== 'live') return tell(authored, tag);
      const mine = ++turn.current;
      setThinking(true);
      const history = turns.current;
      // Let the circle land on the page before the picture is taken.
      await new Promise((r) => setTimeout(r, 0));
      const { ink, drawing } = pageNow.current;
      const worded = await Promise.race([
        tutorSay({
          sessionId: session.id,
          token: session.token,
          atMs: Math.round(now()),
          phase,
          kind: cue.kind,
          misconception:
            cue.kind === 'slip' ? (cue.misconception ?? undefined) : undefined,
          said: saidNow,
          turns: history,
          drawn:
            [
              drawing.strokes.some((s) => s.key.startsWith('circle')) &&
                'a circle round one line of their working, labelled look here',
              drawing.strokes.some((s) => s.key === 'bar') &&
                'a bar model of the question',
              drawing.strokes.some((s) => s.key.startsWith('cut')) &&
                'cuts across the bar',
              drawing.strokes.some((s) => s.key === 'tick') &&
                'a tick beside their working',
            ]
              .filter(Boolean)
              .join('; ') || 'nothing yet',
          page:
            ink.length + drawing.strokes.length > 0
              ? pagePng(ink, drawing)
              : undefined,
        }).catch(() => null),
        new Promise<null>((r) => setTimeout(() => r(null), 7500)),
      ]);
      if (turn.current !== mine) return;
      // The tutor chose to draw: its pen moves as it starts to speak.
      if (worded?.draw === 'circle' && inkCount.current > 0)
        setSlipAt(inkCount.current - 1);
      if (worded?.draw === 'bar') setStage((n) => Math.max(n, 1));
      if (worded?.draw === 'cuts') setStage(2);
      tell(worded?.text ?? authored, tag);
    },
    [now, tell, tutorSay],
  );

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
      starting.current = startSession({ mode: kind }).then(({ id, token }) => {
        rememberSession(id, token);
        run.current = { id, token, mode: kind };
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
      inkCount.current++;
      setInk((all) => [...all, points]);
      void send((r) => addStroke({ sessionId: r.id, token: r.token, points }));
    },
    [addStroke, send],
  );

  const undo = useCallback(
    (count: number, atMs: number) => {
      inkCount.current = Math.max(0, inkCount.current - count);
      setInk((all) => all.slice(0, Math.max(0, all.length - count)));
      // Rubbing out the circled line rubs out the tutor's circle with it.
      setSlipAt((at) => (at !== null && at >= inkCount.current ? null : at));
      void send((r) =>
        undoStrokes({ sessionId: r.id, token: r.token, atMs, count }),
      );
    },
    [send, undoStrokes],
  );

  /** The pupil says the tutor's circle is on something they did not write. */
  const misread = useCallback(
    (atMs: number) => {
      setSlipAt(null);
      void send((r) =>
        reportMisread({ sessionId: r.id, token: r.token, atMs }),
      );
      tell(
        'Sorry, I read that wrong. Tell me what you wrote there.',
        'misread',
      );
    },
    [reportMisread, send, tell],
  );

  const say = useCallback(
    async (
      text: string,
      startMs: number,
      endMs: number,
      source: 'assemblyai' | 'typed' | 'demo',
    ) => {
      const found = await send((r) =>
        addUtterance({
          sessionId: r.id,
          token: r.token,
          startMs,
          endMs,
          text,
          source,
        }),
      );
      if (!found) return;
      setHeard(text);
      turns.current = [...turns.current, { who: 'pupil' as const, text }].slice(
        -8,
      );
      if (found.length > 0)
        return react({ kind: 'slip', misconception: found[0].id }, text);
      if (soundsLikeSelfCorrection(text)) return react({ kind: 'fixed' }, text);
      return react({ kind: 'chat' }, text);
    },
    [addUtterance, react, send],
  );

  const check = useCallback(
    async (text: string, atMs: number) => {
      const result = await send((r) =>
        submitAnswer({ sessionId: r.id, token: r.token, atMs, answer: text }),
      );
      if (!result || result.status === 'unreadable') return;
      const answered = `My answer is ${text}`;
      setHeard(answered);
      turns.current = [
        ...turns.current,
        { who: 'pupil' as const, text: answered },
      ].slice(-8);
      if (result.status === 'correct') {
        setSolved(true);
        return react({ kind: 'correct' });
      }
      setWrongs((n) => n + 1);
      const local = checkAnswer(LESSON[phaseNow.current], text);
      return react({
        kind: 'slip',
        misconception: local.status === 'wrong' ? local.misconception : null,
      });
    },
    [react, send, submitAnswer],
  );

  const hint = useCallback(
    async (atMs: number) => {
      const text = await send((r) =>
        openHint({ sessionId: r.id, token: r.token, atMs }),
      );
      if (!text) return;
      setHintsLeft((n) => n - 1);
      // Each hint adds to the tutor's sketch: the bar, then the cuts.
      setStage((n) => Math.min(2, n + 1));
      tell(text, 'hint');
    },
    [openHint, send, tell],
  );

  const retry = useCallback(
    async (atMs: number) => {
      await send((r) => startRetry({ sessionId: r.id, token: r.token, atMs }));
      phaseNow.current = 'retry';
      inkCount.current = 0;
      setPhase('retry');
      setInk([]);
      setSlipAt(null);
      setStage(0);
      setHeard('');
      setSolved(false);
      setWrongs(0);
      setHintsLeft(LESSON.retry.hints.length);
      stagePane.current?.scrollTo(0, 0);
      tell(NEW_QUESTION, 'retry');
    },
    [send, startRetry, tell],
  );

  const finish = useCallback(
    async (atMs: number) => {
      const audio = await voice.stop();
      const id = await send(async (r) => {
        if (audio && audio.size > 0) {
          // The replay matters more than the recording: finish without it.
          try {
            const response = await fetch(
              await uploadUrl({ sessionId: r.id, token: r.token }),
              {
                method: 'POST',
                headers: { 'Content-Type': audio.type || 'audio/webm' },
                body: audio,
              },
            );
            const { storageId } = (await response.json()) as {
              storageId: Id<'_storage'>;
            };
            await attachAudio({
              sessionId: r.id,
              token: r.token,
              audio: storageId,
            });
          } catch (error) {
            console.error(error);
          }
        }
        await finishSession({ sessionId: r.id, token: r.token, atMs });
        return r.id;
      });
      if (id) setFinished(id);
    },
    [attachAudio, finishSession, send, uploadUrl, voice],
  );

  const playDemo = useCallback(() => {
    if (mode !== 'idle') return;
    begin('demo');
    tell('Watch: a pupil thinks aloud while writing, and I answer.', 'demo');
    const speed =
      Number(new URLSearchParams(location.search).get('speed')) || 1;
    for (const step of demoScript()) {
      timers.current.push(
        window.setTimeout(
          () => {
            demoClock.current = step.at;
            if (step.type === 'stroke') stroke(step.points);
            else if (step.type === 'say')
              void say(step.text, step.at, step.endMs, 'demo');
            else if (step.type === 'answer') void check(step.text, step.at);
            else if (step.type === 'undo') undo(step.count, step.at);
            else if (step.type === 'hint') void hint(step.at);
            else if (step.type === 'retry') void retry(step.at);
            else void finish(step.at);
          },
          // The tutor answers once the pupil has finished the sentence.
          (step.type === 'say' ? step.endMs : step.at) / speed,
        ),
      );
    }
  }, [begin, check, finish, hint, mode, retry, say, stroke, tell, undo]);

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

  /** One box: a fraction is an answer, anything else is thinking aloud. */
  const onTyped = (e: FormEvent) => {
    e.preventDefault();
    const text = typed.trim();
    if (!text || busy) return;
    live();
    const at = now();
    setTyped('');
    if (reduce(text) !== null && !solved) return void check(text, at);
    if (/^[\d\s/]+$/.test(text))
      return tell('Write your answer as a fraction, like 2/5.', 'unreadable');
    void say(text, at, at + 400, 'typed');
  };
  const toggleMic = () => {
    if (voice.state === 'on') return void voice.stop();
    live();
    void starting.current?.then((r) =>
      voice.start(
        { sessionId: r.id, token: r.token },
        (heard) =>
          void say(heard.text, heard.startMs, heard.endMs, 'assemblyai'),
        // The microphone also hears the tutor's voice; that is not the pupil.
        isSpeaking,
      ),
    );
  };

  const drawing = useMemo(
    () => tutorDrawing(ink, { slipAt, stage, solved }, question.model),
    [ink, question, slipAt, solved, stage],
  );
  useEffect(() => {
    pageNow.current = { ink, drawing };
  }, [ink, drawing]);
  const done = finished !== null;
  const listening = voice.state === 'on';

  return (
    <main className="studio">
      <section
        className="stage"
        ref={stagePane}
        aria-label="Question and tutor"
        tabIndex={0}
      >
        <p className="eyebrow">
          {phase === 'guided' ? 'Question 1 of 2' : 'Question 2 · on your own'}
        </p>
        <h1 className="question">{question.prompt}</h1>

        <div className="tutor" data-cue={saying.cue}>
          <span
            className={`orb${tutorVoice.speaking ? ' orb-speaking' : ''}${thinking ? ' orb-thinking' : ''}${listening ? ' orb-listening' : ''}`}
            aria-hidden="true"
          />
          <p
            className="tutor-says"
            data-long={saying.text.length > 90 || undefined}
            role="status"
            aria-live="polite"
            key={saying.text}
          >
            {saying.text.split(' ').map((word, i) => (
              <span key={i} style={{ animationDelay: `${i * 70}ms` }}>
                {word}{' '}
              </span>
            ))}
          </p>
          <button
            className="mute"
            onClick={tutorVoice.toggle}
            aria-label={
              tutorVoice.muted ? 'Turn the tutor’s voice on' : 'Mute the tutor'
            }
            aria-pressed={tutorVoice.muted}
          >
            {tutorVoice.muted ? <VolumeX size={20} /> : <Volume2 size={20} />}
          </button>
        </div>

        {stuck && !solved && !busy && (
          <button
            className="quiet"
            onClick={() => {
              live();
              setExplaining(true);
              setStage(2);
              const atMs = now();
              void send((r) =>
                openExplainer({ sessionId: r.id, token: r.token, atMs }),
              );
            }}
          >
            Show me a picture
          </button>
        )}
        {mode === 'idle' && (
          <button className="quiet demo" onClick={playDemo}>
            <Play size={16} /> Play the judge demo
          </button>
        )}
      </section>

      <section className="desk" aria-label="Working page">
        <div className="paper">
          <InkCanvas
            ink={ink}
            tutor={drawing}
            label="Your working"
            now={busy || done ? undefined : now}
            onStroke={
              busy || done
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
          {!busy && !done && (ink.length > 0 || slipAt !== null) && (
            <div className="paper-tools">
              {slipAt !== null && !solved && (
                <button className="chip-button" onClick={() => misread(now())}>
                  Not what I wrote
                </button>
              )}
              {ink.length > 0 && (
                <>
                  <button
                    className="icon-button"
                    onClick={() => undo(1, now())}
                    aria-label="Undo"
                  >
                    <Undo2 size={18} />
                  </button>
                  <button
                    className="icon-button"
                    onClick={() => undo(ink.length, now())}
                    aria-label="Clear the page"
                  >
                    <Eraser size={18} />
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {done ? (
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
          <form className="dock" onSubmit={onTyped}>
            <button
              type="button"
              className={listening ? 'mic mic-on' : 'mic'}
              onClick={toggleMic}
              disabled={busy || voice.state === 'starting'}
              aria-label={listening ? 'Stop listening' : 'Talk to your tutor'}
            >
              {listening ? <Square size={20} /> : <Mic size={24} />}
            </button>
            <input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder="Answer or thinking"
              aria-label="Answer or thinking"
              autoComplete="off"
              maxLength={300}
              disabled={busy}
            />
            <button
              className="icon-button send"
              aria-label="Send"
              disabled={busy || !typed.trim()}
            >
              <ArrowUp size={20} />
            </button>
            <button
              type="button"
              className="icon-button"
              onClick={() => {
                live();
                void hint(now());
              }}
              disabled={busy || hintsLeft === 0}
              aria-label="Hint"
            >
              <Lightbulb size={20} />
            </button>
          </form>
        )}
        {(voice.partial || heard) && !done && (
          <p className="heard">“{voice.partial || heard}”</p>
        )}
        {(problem || voice.problem) && (
          <p className="problem">{problem || voice.problem}</p>
        )}
      </section>
      {explaining && <Explainer onClose={() => setExplaining(false)} />}
    </main>
  );
}
