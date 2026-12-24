import { useAction } from 'convex/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../convex/_generated/api';
import type { Id } from '../convex/_generated/dataModel';

const WORKLET = `class Pcm extends AudioWorkletProcessor{constructor(){super();this.b=[];this.n=0}
process(i){const c=i[0][0];if(c){this.b.push(new Float32Array(c));this.n+=c.length;if(this.n>=1600){const o=new Int16Array(this.n);let k=0;for(const a of this.b)for(const s of a)o[k++]=Math.max(-1,Math.min(1,s))*32767;this.port.postMessage(o.buffer,[o.buffer]);this.b=[];this.n=0}}return true}}
registerProcessor('pcm',Pcm)`;

type Turn = {
  type: string;
  transcript?: string;
  end_of_turn?: boolean;
  words?: { start: number; end: number }[];
};

export type Heard = { text: string; startMs: number; endMs: number };

/**
 * Streams the microphone to AssemblyAI and reports each finished turn on the
 * session clock, so speech lines up with the ink written at the same moment.
 */
export function useThinkAloud(now: () => number) {
  const mintToken = useAction(api.voice.thinkAloudToken);
  const [state, setState] = useState<'off' | 'starting' | 'on'>('off');
  const [partial, setPartial] = useState('');
  const [problem, setProblem] = useState('');
  /** The latest recording, kept when listening stops before the session ends. */
  const saved = useRef<Blob | null>(null);
  const live = useRef<{ stop: () => Promise<Blob | null> } | null>(null);

  const start = useCallback(
    async (
      session: { sessionId: Id<'sessions'>; token: string },
      onHeard: (heard: Heard) => void,
      /** True while the tutor is talking: the microphone then sends silence. */
      deaf: () => boolean,
    ) => {
      if (live.current) return;
      setState('starting');
      setProblem('');
      let stream: MediaStream | null = null;
      try {
        const minted = await mintToken(session);
        if (!minted.ok) throw new Error(minted.reason);
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true },
        });
        const audio = new AudioContext({ sampleRate: 16000 });
        const module = URL.createObjectURL(
          new Blob([WORKLET], { type: 'text/javascript' }),
        );
        await audio.audioWorklet.addModule(module);
        URL.revokeObjectURL(module);
        const socket = new WebSocket(
          `wss://streaming.assemblyai.com/v3/ws?sample_rate=16000&format_turns=true&token=${encodeURIComponent(minted.token)}`,
        );
        socket.binaryType = 'arraybuffer';
        await new Promise<void>((resolve, reject) => {
          socket.onopen = () => resolve();
          socket.onerror = () =>
            reject(new Error('Live voice is unavailable.'));
        });
        // AssemblyAI times words from the first audio frame it receives.
        const offset = now();
        socket.onmessage = (message) => {
          const turn = JSON.parse(String(message.data)) as Turn;
          if (turn.type !== 'Turn' || !turn.transcript) return;
          if (!turn.end_of_turn)
            return deaf() ? undefined : setPartial(turn.transcript);
          setPartial('');
          const words = turn.words ?? [];
          onHeard({
            text: turn.transcript,
            startMs: Math.round(offset + (words[0]?.start ?? 0)),
            endMs: Math.round(offset + (words.at(-1)?.end ?? 0)),
          });
        };
        const source = audio.createMediaStreamSource(stream);
        const pcm = new AudioWorkletNode(audio, 'pcm');
        pcm.port.onmessage = (e) => {
          if (socket.readyState !== WebSocket.OPEN) return;
          // Silence of the same length keeps the transcript's clock in step,
          // and the tutor's own voice never reaches the transcriber.
          socket.send(
            deaf()
              ? new ArrayBuffer((e.data as ArrayBuffer).byteLength)
              : e.data,
          );
        };
        source.connect(pcm);

        const chunks: Blob[] = [];
        const recorder =
          typeof MediaRecorder === 'undefined'
            ? null
            : new MediaRecorder(stream);
        recorder?.addEventListener('dataavailable', (e) => chunks.push(e.data));
        recorder?.start();

        const tracks = stream.getTracks();
        const stop = async () => {
          live.current = null;
          setState('off');
          setPartial('');
          if (socket.readyState === WebSocket.OPEN)
            socket.send(JSON.stringify({ type: 'Terminate' }));
          const done = recorder
            ? new Promise<void>((r) =>
                recorder.addEventListener('stop', () => r(), { once: true }),
              )
            : Promise.resolve();
          recorder?.stop();
          await done;
          tracks.forEach((t) => t.stop());
          await audio.close();
          if (chunks.length)
            saved.current = new Blob(chunks, { type: recorder?.mimeType });
          return saved.current;
        };
        socket.onclose = () => {
          if (live.current) void stop();
        };
        live.current = { stop };
        setState('on');
      } catch (error) {
        stream?.getTracks().forEach((t) => t.stop());
        setState('off');
        setProblem(
          error instanceof DOMException
            ? 'The microphone is blocked. Type your thinking instead.'
            : error instanceof Error
              ? error.message
              : 'Live voice is unavailable.',
        );
      }
    },
    [mintToken, now],
  );

  const stop = useCallback(
    async () => (await live.current?.stop()) ?? saved.current,
    [],
  );
  // Leaving the studio must release the microphone.
  useEffect(() => () => void live.current?.stop(), []);
  return { state, partial, problem, start, stop };
}
