import { Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Id } from '../convex/_generated/dataModel';
import { Parent } from './Parent';
import { Studio } from './Studio';

type Route =
  | { view: 'pupil' }
  | { view: 'parent'; session: Id<'sessions'> | null };

function read(): Route {
  const [path, query] = location.hash.replace(/^#\/?/, '').split('?');
  if (path !== 'parent') return { view: 'pupil' };
  const session = new URLSearchParams(query).get('s');
  return { view: 'parent', session: session as Id<'sessions'> | null };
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
    location.hash = id ? `#/parent?s=${id}` : '#/parent';
  };

  return (
    <div className="app">
      <header className="top">
        <a className="brand handwriting" href="#/">
          TutorPen
        </a>
        <nav aria-label="View">
          <a
            href="#/"
            className={route.view === 'pupil' ? 'tab tab-on' : 'tab'}
            aria-current={route.view === 'pupil' ? 'page' : undefined}
          >
            Pupil
          </a>
          <a
            href="#/parent"
            className={route.view === 'parent' ? 'tab tab-on' : 'tab'}
            aria-current={route.view === 'parent' ? 'page' : undefined}
          >
            Parent
          </a>
        </nav>
        <button
          className="chip new"
          aria-label="New session"
          onClick={() => {
            history.replaceState(null, '', location.pathname);
            setStudio((n) => n + 1);
            location.hash = '#/';
          }}
        >
          <Plus size={16} />
          <span>New session</span>
        </button>
      </header>
      <div hidden={route.view !== 'pupil'} className="view">
        <Studio key={studio} onFinished={openParent} />
      </div>
      {route.view === 'parent' && (
        <div className="view">
          <Parent sessionId={route.session} onPick={openParent} />
        </div>
      )}
    </div>
  );
}
