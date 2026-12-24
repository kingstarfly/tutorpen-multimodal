import * as Sentry from '@sentry/react';
import { ConvexProvider, ConvexReactClient } from 'convex/react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';

const dsn = import.meta.env.VITE_SENTRY_DSN as string | undefined;
if (dsn)
  Sentry.init({
    dsn,
    environment: import.meta.env.MODE,
    // Errors only: no session replay, no pupil ink or speech in events.
    sendDefaultPii: false,
    tracesSampleRate: 0,
  });

const convex = new ConvexReactClient(import.meta.env.VITE_CONVEX_URL as string);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Sentry.ErrorBoundary
      fallback={
        <p className="empty">
          TutorPen hit a problem. Reload the page to carry on.
        </p>
      }
    >
      <ConvexProvider client={convex}>
        <App />
      </ConvexProvider>
    </Sentry.ErrorBoundary>
  </StrictMode>,
);
