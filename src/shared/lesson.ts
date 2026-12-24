export type Phase = 'guided' | 'retry';

export const MISCONCEPTIONS = {
  adds: {
    label: 'Adds the fractions',
    nudge:
      'You are joining two amounts. Does “half of her piece” join two things, or take part of one?',
  },
  subtracts: {
    label: 'Takes one fraction away',
    nudge:
      'You are taking the fraction away from the piece. Is the question asking what is left, or what a part of the piece is?',
  },
  topsAndBottoms: {
    label: 'Combines tops and bottoms',
    nudge:
      'You joined the tops and joined the bottoms. Sketch the piece first: what happens to the size of each part when you split it?',
  },
  wholeNotPart: {
    label: 'Takes a part of the whole, not of the piece',
    nudge:
      'That is the fraction of a whole one. Which amount is being split here: the whole, or the piece already there?',
  },
} as const;

export type MisconceptionId = keyof typeof MISCONCEPTIONS;
export const MISCONCEPTION_IDS = Object.keys(
  MISCONCEPTIONS,
) as MisconceptionId[];

/** The bar the tutor sketches: `shaded` of `parts`, then each cut in `cuts`. */
export type BarModel = {
  parts: number;
  shaded: number;
  cuts: number;
  label: string;
};

export type Question = {
  prompt: string;
  answer: string;
  /** The answer as it is said aloud, so the tutor's voice never gives it away. */
  spoken: string;
  model: BarModel;
  hints: string[];
  wrong: Record<string, MisconceptionId>;
};

// Fictional examples only.
export const LESSON: {
  id: string;
  title: string;
  guided: Question;
  retry: Question;
} = {
  id: 'fraction-of-a-fraction',
  title: 'A fraction of a fraction',
  guided: {
    prompt:
      'Mei has 3/4 of a pizza. She gives 1/2 of her piece to Arun. What fraction of the whole pizza does Arun get?',
    answer: '3/8',
    spoken: 'three eighths',
    model: { parts: 4, shaded: 3, cuts: 2, label: 'Mei’s piece' },
    hints: [
      'Say the question in your own words. Whose piece is being split?',
      'Draw the pizza in quarters and shade Mei’s piece. Now cut every quarter in half.',
      '“Of” means taking a part of a part. How many small parts make the whole pizza now, and how many does Arun get?',
    ],
    wrong: {
      '5/4': 'adds',
      '1/4': 'subtracts',
      '2/3': 'topsAndBottoms',
      '1/2': 'wholeNotPart',
    },
  },
  retry: {
    prompt:
      'A ribbon is 2/3 m long. Jia uses 1/4 of the ribbon for a card. How long is the piece she uses?',
    answer: '1/6',
    spoken: 'one sixth',
    model: { parts: 3, shaded: 2, cuts: 4, label: 'the ribbon' },
    hints: [
      'Which amount is being split: a whole metre, or the ribbon?',
      'Draw the ribbon in thirds, then cut each third into four.',
    ],
    wrong: {
      '11/12': 'adds',
      '5/12': 'subtracts',
      '3/7': 'topsAndBottoms',
      '1/4': 'wholeNotPart',
    },
  },
};

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/** Reads "3/8", "6 / 16", "1 1/4" or "2" into lowest terms, else null. */
export function reduce(input: string): string | null {
  const m = input
    .trim()
    .replace(/\s*\/\s*/, '/')
    .match(/^(?:(\d{1,4})\s+)?(\d{1,4})(?:\/(\d{1,4}))?$/);
  if (!m) return null;
  const den = m[3] === undefined ? 1 : Number(m[3]);
  if (den === 0 || (m[1] !== undefined && m[3] === undefined)) return null;
  const num = Number(m[1] ?? 0) * den + Number(m[2]);
  const g = gcd(num, den) || 1;
  return `${num / g}/${den / g}`;
}

export type AnswerCheck =
  | { status: 'correct' }
  | { status: 'unreadable' }
  | { status: 'wrong'; misconception: MisconceptionId | null };

export function checkAnswer(question: Question, input: string): AnswerCheck {
  const value = reduce(input);
  if (value === null) return { status: 'unreadable' };
  if (value === reduce(question.answer)) return { status: 'correct' };
  return { status: 'wrong', misconception: question.wrong[value] ?? null };
}

const SPOKEN: [MisconceptionId, RegExp][] = [
  [
    'topsAndBottoms',
    /\b(add|adds|adding|added|plus|join|joins|joined)\b.*(\btops?\b.*\bbottoms?\b|\bnumerators?\b.*\bdenominators?\b)/,
  ],
  ['adds', /\b(add|adds|adding|added|plus)\b/],
  ['subtracts', /\b(take away|takes away|minus|subtract|subtracting)\b/],
];
// Counting equal units of a bar model, or multiplying, is sound reasoning even
// when it uses "add" or "take away": "3 units plus 3 units", "times the tops".
const SOUND =
  /\b(units?|parts?|boxes|box|slices?|blocks?|multiply|multiplying|multiplied|times)\b/;
// A rejection sits right before the operation: "not add", "no need to add".
const NEGATION =
  /\b(not|no|never|won't|instead of|rather than|shouldn't|don't|doesn't|isn't|can't)\s+((need|have|going|want|supposed|meant)\s+)?(to\s+)?((just|really|be)\s+)?$/;

/**
 * Misconceptions a pupil voices while thinking aloud. A clause that rejects the
 * operation ("not add") is reasoning, not a misconception.
 */
export function spokenMisconceptions(text: string): MisconceptionId[] {
  const found = new Set<MisconceptionId>();
  for (const clause of text.toLowerCase().split(/[,.;!?]|\bbut\b|\bso\b/)) {
    if (SOUND.test(clause)) continue;
    for (const [id, pattern] of SPOKEN) {
      const hit = clause.match(pattern);
      if (!hit || hit.index === undefined) continue;
      if (NEGATION.test(clause.slice(0, hit.index))) continue;
      found.add(id);
      break;
    }
  }
  return [...found];
}

export const soundsLikeSelfCorrection = (text: string) =>
  /\b(wait|oops|actually|no no|i mean|that's wrong|that is wrong)\b/i.test(
    text,
  );

/**
 * Whether a tutor reply carries maths help rather than only encouragement.
 * Deliberately broad: on the retry, any such reply counts as support.
 */
export const mentionsMaths = (text: string) =>
  /\d|\b(half|halves|third|quarter|fifth|sixth|eighth|twelfth|fraction|whole|parts?|pieces?|units?|split|cut|share|divide|multiply|times|add|subtract|take away|bar|draw|sketch|shade|numerator|denominator|bigger|smaller|of the|metres?|ribbon)\b/i.test(
    text,
  );

/** What the tutor reacts to. `chat` is anything else the pupil says. */
export type Cue =
  | { kind: 'slip'; misconception: MisconceptionId | null }
  | { kind: 'fixed' }
  | { kind: 'correct' }
  | { kind: 'chat' };

/** One line of the conversation so far, as the model hears it. */
export type Turn = { who: 'pupil' | 'tutor'; text: string };

export const WELCOME =
  'Hi, I’m your tutor. Write your working on the page and tell me what you’re thinking.';
export const NEW_QUESTION =
  'A new question, on your own this time. Talk me through it as you write.';
export const LISTENING = [
  'Mm-hm. Keep going.',
  'Okay. What comes next?',
  'I’m with you. Show me on the page.',
];

/** The tutor's authored line for a cue: the fallback, and the brief for Claude. */
export function tutorLine(cue: Cue, phase: Phase): string {
  if (cue.kind === 'chat') return LISTENING[0];
  if (cue.kind === 'fixed') return 'Good catch. Show me the new working.';
  if (cue.kind === 'correct')
    return phase === 'guided'
      ? 'Yes, that’s it. Now try one on your own.'
      : 'Yes, that’s right. Your grown-up can replay how you got there.';
  return cue.misconception
    ? MISCONCEPTIONS[cue.misconception].nudge
    : 'Not yet. Read the question again and say what is being split.';
}

/** What the tutor can draw on the page when it chooses to in conversation. */
export const SKETCHES = {
  bar: 'Tutor sketched a bar model of the question.',
  cuts: 'Tutor cut the bar model into equal pieces.',
  circle: 'Tutor circled the last line of working.',
} as const;
export type Sketch = keyof typeof SKETCHES;

/** Splits a model reply into its spoken words and the drawing it asked for. */
export function splitSketch(reply: string): {
  text: string;
  draw: Sketch | null;
} {
  const asked = reply.match(/\bDRAW:\s*(\w+)/i);
  const draw = asked?.[1].toLowerCase();
  return {
    // The model sometimes puts the line mid-reply; the words after it stay.
    text: reply.replace(/\s*\bDRAW:\s*\w*\s*/gi, ' ').trim(),
    draw: draw && draw in SKETCHES ? (draw as Sketch) : null,
  };
}

/** A model reply is spoken only if it is short, plain and keeps the answer back. */
export function safeToSay(text: string, question: Question): boolean {
  const said = text.toLowerCase();
  return (
    text.length > 0 &&
    text.length <= 340 &&
    !/[*#_`<>]/.test(text) &&
    !said.includes(question.spoken) &&
    // Any fraction worth the same as the answer, such as 6/16 or "3 / 8".
    !(said.match(/\d+\s*\/\s*\d+/g) ?? []).some(
      (f) => reduce(f) === reduce(question.answer),
    )
  );
}

/** Praise after a right answer must not set a question of its own: the app shows the next one. */
export function praiseOnly(text: string): boolean {
  return (
    !/[\d?]/.test(text) &&
    !/\b(hal(f|ves)|thirds?|quarters?|fifths?|sixths?|eighths?|tenths?|twelfths?)\b/i.test(
      text,
    ) &&
    text.trim().split(/\s+/).length <= 24
  );
}
