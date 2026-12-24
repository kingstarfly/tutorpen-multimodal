import type { Id } from '../convex/_generated/dataModel';

const KEY = 'tutorpen.sessions';

/** Sessions started in this browser, newest first. Only their ids are kept. */
export function mySessions(): Id<'sessions'>[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(ids)
      ? (ids.filter((id) => typeof id === 'string') as Id<'sessions'>[])
      : [];
  } catch {
    return [];
  }
}

export function rememberSession(id: Id<'sessions'>) {
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify([id, ...mySessions()].slice(0, 12)),
    );
  } catch {
    // Private browsing: the replay link still works.
  }
}
