import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ActionTooltip } from './action-tooltip';
import Whiteboard from './whiteboard';
import '@pm-copilot/ui/styles.css';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing app root');

createRoot(root).render(
  <StrictMode>
    <Whiteboard />
    <ActionTooltip />
  </StrictMode>,
);
