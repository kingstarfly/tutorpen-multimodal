import type { Id } from '../convex/_generated/dataModel';

const KEY = 'tutorpen.sessions.v2';

export type Mine = { sessionId: Id<'sessions'>; token: string };

/** Sessions started in this browser, newest first, each with its token. */
export function mySessions(): Mine[] {
  try {
    const rows: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(rows)
      ? rows.filter(
          (r): r is Mine =>
            typeof r?.sessionId === 'string' && typeof r?.token === 'string',
        )
      : [];
  } catch {
    return [];
  }
}

export const tokenOf = (id: Id<'sessions'>) =>
  mySessions().find((m) => m.sessionId === id)?.token;

export function rememberSession(sessionId: Id<'sessions'>, token: string) {
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify([{ sessionId, token }, ...mySessions()].slice(0, 12)),
    );
  } catch {
    // Private browsing: the replay link still works.
  }
}
