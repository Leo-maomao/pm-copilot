import type { ReactNode } from 'react';
import css from './AssistantResponse.module.css';

export function AssistantResponse({ children }: { children: ReactNode }) {
  return (
    <article
      aria-label="产品助手"
      className={css.root}
      data-chat-group-part="response"
    >
      <div className={css.body}>{children}</div>
    </article>
  );
}
