import { Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Id } from '../convex/_generated/dataModel';
import { tokenOf } from './mine';
import { Parent } from './Parent';
import { Studio } from './Studio';

type Route =
  | { view: 'pupil' }
  | { view: 'parent'; session: Id<'sessions'> | null; token?: string };

function read(): Route {
  const [path, query] = location.hash.replace(/^#\/?/, '').split('?');
  if (path !== 'parent') return { view: 'pupil' };
  const params = new URLSearchParams(query);
  // `k` is the session's token, so the link can be opened on a grown-up's phone.
  return {
    view: 'parent',
    session: params.get('s') as Id<'sessions'> | null,
    token: params.get('k') ?? undefined,
  };
}

export function App() {
  const [route, setRoute] = useState(read);
  // The studio is remounted for a fresh session; the parent tab keeps it alive.
  const [studio, setStudio] = useState(0);
  useEffect(() => {
    const change = () => setRoute(read());
    addEventListener('hashchange', change);
    return () => removeEventListener('hashchange', change);
  }, []);
  const openParent = (id: Id<'sessions'> | null) => {
    const token = id && tokenOf(id);
    location.hash = id
      ? `#/parent?s=${id}${token ? `&k=${token}` : ''}`
      : '#/parent';
  };

  return (
    <div className="app">
      <header className="top">
        <a className="brand handwriting" href="#/">
          TutorPen
        </a>
        <a
          className="top-link"
          href={route.view === 'pupil' ? '#/parent' : '#/'}
        >
          {route.view === 'pupil' ? 'For parents' : 'Back to the studio'}
        </a>
        <button
          className="icon-button new"
          aria-label="New session"
          onClick={() => {
            history.replaceState(null, '', location.pathname);
            setStudio((n) => n + 1);
            location.hash = '#/';
          }}
        >
          <Plus size={18} />
        </button>
      </header>
      <div hidden={route.view !== 'pupil'} className="view">
        <Studio key={studio} onFinished={openParent} />
      </div>
      {route.view === 'parent' && (
        <div className="view">
          <Parent
            sessionId={route.session}
            token={route.token}
            onPick={openParent}
          />
        </div>
      )}
    </div>
  );
}
