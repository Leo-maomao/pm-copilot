import { type CSSVariablesResolver, createTheme } from '@mantine/core';
import { Bot } from 'lucide-react';
import type { ReactNode } from 'react';
import { foregroundFor, rampFor } from '../vendor/dsh/everforest-palette.js';
import { UserMessageBubble } from '../vendor/dsh/UserMessageBubble';
import './everforest.css';

const bg = rampFor('dark', 'soft');
const fg = foregroundFor('dark');
// Dark Soft secondary label from upstream tokens.js, lifted for 11–13px labels on raised surfaces.
const secondaryInk = '#b4b5a3';

export const everforestTheme = createTheme({
  primaryColor: 'everforest',
  primaryShade: 6,
  colors: {
    dark: [
      fg.fg,
      fg.fg,
      secondaryInk,
      bg.bg5,
      bg.bg4,
      bg.bg3,
      bg.bg2,
      bg.bg1,
      bg.bg0,
      bg.bgDim,
    ],
    everforest: [
      fg.fg,
      fg.fg,
      fg.statusline1,
      fg.statusline1,
      fg.statusline1,
      fg.statusline1,
      fg.statusline1,
      fg.green,
      bg.bg1,
      bg.bg0,
    ],
  },
  autoContrast: true,
  black: bg.bg0,
  cursorType: 'pointer',
});

export const everforestVariablesResolver: CSSVariablesResolver = () => ({
  variables: {
    '--everforest-canvas': bg.bg0,
    '--everforest-inset': bg.bgDim,
    '--everforest-layer': bg.bg1,
    '--everforest-raised': bg.bg2,
    '--everforest-hover': bg.bg4,
    '--everforest-border': bg.bg5,
    '--everforest-selection': bg.bgVisual,
    '--everforest-ink': fg.fg,
    '--everforest-muted': secondaryInk,
    '--everforest-accent': fg.statusline1,
    '--everforest-red': fg.red,
    '--everforest-orange': fg.orange,
    '--everforest-yellow': fg.yellow,
    '--everforest-green': fg.green,
    '--everforest-blue': fg.blue,
    '--everforest-purple': fg.purple,
  },
  light: {},
  dark: {
    '--mantine-color-body': bg.bg0,
    '--mantine-color-text': fg.fg,
    '--mantine-color-placeholder': secondaryInk,
  },
});

export function EverforestMessage({
  role,
  children,
}: {
  role: 'user' | 'assistant';
  children: ReactNode;
}) {
  if (role === 'user') {
    return (
      <article className="everforest-user-turn" aria-label="你">
        <UserMessageBubble>{children}</UserMessageBubble>
      </article>
    );
  }

  return (
    <article className="everforest-assistant-turn" aria-label="产品助手">
      <header>
        <Bot size={14} /> 产品助手
      </header>
      <p>{children}</p>
    </article>
  );
}
