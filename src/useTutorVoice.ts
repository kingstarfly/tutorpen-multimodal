import { useCallback, useEffect, useRef, useState } from 'react';

/** Speaks the tutor's words aloud with the browser's own voice. */
export function useTutorVoice() {
  const [muted, setMuted] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const state = useRef({ muted: false, speaking: false, timer: 0, echo: 0 });
  const synth = typeof speechSynthesis === 'undefined' ? null : speechSynthesis;

  const speak = useCallback(
    (text: string) => {
      if (!synth || state.current.muted) return;
      synth.cancel();
      const words = new SpeechSynthesisUtterance(text);
      words.lang = 'en-GB';
      words.rate = 0.98;
      words.pitch = 1.08;
      // Deaf from the moment speech is asked for: some browsers start the
      // sound before they report it.
      state.current.speaking = true;
      const set = (on: boolean) => {
        clearTimeout(state.current.timer);
        clearTimeout(state.current.echo);
        setSpeaking(on);
        // The room still carries the tutor's last word for a moment.
        if (on) state.current.speaking = true;
        else
          state.current.echo = window.setTimeout(
            () => (state.current.speaking = false),
            300,
          );
      };
      words.onstart = () => {
        set(true);
        // Some browsers never report the end of speech.
        state.current.timer = window.setTimeout(
          () => set(false),
          2500 + text.length * 90,
        );
      };
      words.onend = words.onerror = () => set(false);
      // If speech never starts (blocked until a tap), stop being deaf.
      state.current.timer = window.setTimeout(() => set(false), 4000);
      synth.speak(words);
    },
    [synth],
  );
  const isSpeaking = useCallback(() => state.current.speaking, []);
  const toggle = useCallback(() => {
    state.current.muted = !state.current.muted;
    if (state.current.muted) synth?.cancel();
    setMuted(state.current.muted);
  }, [synth]);
  useEffect(() => () => synth?.cancel(), [synth]);

  return {
    muted,
    speaking,
    /** True while the tutor is talking, so its voice is not heard as the pupil's. */
    isSpeaking,
    speak,
    toggle,
  };
}
