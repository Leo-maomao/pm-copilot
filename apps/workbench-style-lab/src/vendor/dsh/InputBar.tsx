import { type FormEvent, type KeyboardEvent, useRef } from 'react';
import css from './InputBar.module.css';

interface DshInputBarProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

export function DshInputBar({ value, onChange, onSubmit }: DshInputBarProps) {
  const input = useRef<HTMLTextAreaElement>(null);
  const composing = useRef(false);
  const composingUntil = useRef(0);
  const empty = value.trim() === '';

  function recentlyComposing() {
    return composing.current || Date.now() < composingUntil.current;
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (empty || recentlyComposing()) return;
    onSubmit(event);
    if (event.currentTarget.contains(document.activeElement)) {
      input.current?.focus({ preventScroll: true });
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (
      event.key !== 'Enter' ||
      event.shiftKey ||
      event.altKey ||
      event.getModifierState('AltGraph') ||
      (event.ctrlKey && event.metaKey) ||
      event.nativeEvent.isComposing ||
      event.keyCode === 229 ||
      recentlyComposing()
    )
      return;

    event.preventDefault();
    if (!event.repeat && !empty) event.currentTarget.form?.requestSubmit();
  }

  return (
    <form className={css.root} onSubmit={submit}>
      <div className={css.card} data-composer-card>
        <div className={css.scroll}>
          <textarea
            ref={input}
            className={css.input}
            data-input-scroll
            aria-label="会话输入"
            name="message"
            autoComplete="off"
            rows={1}
            value={value}
            placeholder="输入消息…"
            onChange={(event) => onChange(event.currentTarget.value)}
            onCompositionStart={() => {
              composing.current = true;
            }}
            onCompositionEnd={() => {
              composing.current = false;
              composingUntil.current = Date.now() + 10;
            }}
            onBlur={() => {
              composing.current = false;
            }}
            onKeyDown={onKeyDown}
          />
        </div>
        <div className={css.row}>
          <div className={css.trailing}>
            <button
              type="submit"
              className={css.primary}
              aria-label="发送消息"
              disabled={empty}
              onMouseDown={(event) => {
                if (event.button !== 0) return;
                event.preventDefault();
                input.current?.focus({ preventScroll: true });
              }}
            >
              <svg
                viewBox="0 0 16 16"
                width="16"
                height="16"
                aria-hidden="true"
              >
                <path
                  d="M8.3125 0.980183C8.66767 1.0531 8.97902 1.20418 9.2627 1.43233C9.48724 1.61297 9.73029 1.85793 9.97949 2.10714L14.707 6.83468L13.293 8.24874L9 3.95577V15.0417H7V3.95577L2.70703 8.24874L1.29297 6.83468L6.02051 2.10714C6.26971 1.85793 6.51277 1.61297 6.7373 1.43233C6.97662 1.23986 7.28445 1.04402 7.6875 0.980183C7.8973 0.947006 8.1031 0.95516 8.3125 0.980183Z"
                  fill="currentColor"
                />
              </svg>
            </button>
          </div>
        </div>
      </div>
    </form>
  );
}
