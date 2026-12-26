import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ActionTooltip } from './action-tooltip';
import '@pm-copilot/ui/styles.css';
import './styles.css';
import './anime-theme.css';

const Whiteboard = lazy(() => import('./whiteboard'));
const isWhiteboard = /^\/canvas(?:\/|$)/.test(window.location.pathname);

const root = document.getElementById('root');
if (!root) throw new Error('Missing app root');

createRoot(root).render(
  <StrictMode>
    <Suspense fallback={null}>
      {isWhiteboard ? <Whiteboard /> : <App />}
    </Suspense>
    <ActionTooltip />
  </StrictMode>,
);
