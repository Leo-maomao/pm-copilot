import { Input } from '@pm-copilot/ui';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { EditorMatrixRain } from './editor-matrix-rain.js';
import { RequirementRequestError, unlockEditor } from './requirement-source.js';
import { useModalDialog } from './use-modal-dialog.js';

const typingPauseMs = 900;
const messages = {
  invalid: '口令错误，请重新输入。',
  limited: '尝试次数过多，请稍后重试。',
  unavailable: '管理器暂时无法保存登录状态，请稍后重试。',
  offline: '无法连接管理器，请检查连接后重试。',
  unknown: '解锁失败，请刷新页面后重试。',
} as const;

function getFailure(error: unknown): keyof typeof messages {
  switch (error instanceof RequirementRequestError ? error.status : undefined) {
    case 401:
      return 'invalid';
    case 429:
      return 'limited';
    case 503:
      return 'unavailable';
    case undefined:
      return 'offline';
    default:
      return 'unknown';
  }
}

export function EditorUnlockDialog({
  onClose,
  onUnlocked,
}: {
  onClose: () => void;
  onUnlocked: () => void;
}): React.JSX.Element {
  const [passcode, setPasscode] = useState('');
  const [failure, setFailure] = useState<keyof typeof messages>();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const dialogRef = useModalDialog(true);
  const inputRef = useRef<HTMLInputElement>(null);
  const cellsRef = useRef<HTMLDivElement>(null);
  const active = useRef(false);
  const composing = useRef(false);
  const verifying = useRef<string | undefined>(undefined);
  const queued = useRef<string | undefined>(undefined);
  const currentValue = useRef('');
  const inputVersion = useRef(0);
  const timer = useRef<number | undefined>(undefined);

  useLayoutEffect(() => {
    active.current = true;
    inputRef.current?.focus();
    return () => {
      active.current = false;
      window.clearTimeout(timer.current);
    };
  }, []);

  useEffect(() => {
    const cells = cellsRef.current;
    if (cells && passcode.length > 4) cells.scrollLeft = cells.scrollWidth;
  }, [passcode]);

  function close(): void {
    active.current = false;
    window.clearTimeout(timer.current);
    onClose();
  }

  async function verify(candidate: string): Promise<void> {
    if (!active.current || composing.current || !candidate) return;
    if (verifying.current !== undefined) {
      if (verifying.current !== candidate) queued.current = candidate;
      return;
    }
    verifying.current = candidate;
    const submittedVersion = inputVersion.current;
    setIsSubmitting(true);
    setFailure(undefined);
    try {
      await unlockEditor(candidate);
      if (active.current) close();
      // The server may have set the session even after the dialog was dismissed.
      // Apply it to the page, without closing a newer dialog.
      onUnlocked();
    } catch (error) {
      if (
        active.current &&
        !composing.current &&
        inputVersion.current === submittedVersion
      ) {
        const failure = getFailure(error);
        setFailure(failure);
        if (
          failure === 'invalid' &&
          inputRef.current &&
          document.activeElement === inputRef.current
        )
          inputRef.current.select();
      }
    } finally {
      verifying.current = undefined;
      const next = queued.current;
      queued.current = undefined;
      if (active.current) {
        setIsSubmitting(false);
        if (next !== undefined && next === currentValue.current)
          void verify(next);
      }
    }
  }

  function change(value: string, isComposing = false): void {
    inputVersion.current += 1;
    currentValue.current = value;
    setPasscode(value);
    setFailure(undefined);
    queued.current = undefined;
    window.clearTimeout(timer.current);
    if (value && !composing.current && !isComposing)
      timer.current = window.setTimeout(
        () => void verify(value),
        typingPauseMs,
      );
  }

  const invalid = failure === 'invalid';
  const cellCount = Math.max(4, passcode.length);

  return (
    <dialog
      ref={dialogRef}
      aria-label="进入编辑状态"
      className={`editor-unlock-dialog ${invalid ? 'editor-unlock-dialog--invalid' : ''}`}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
      onKeyDown={(event) => {
        if (
          event.key === 'Escape' &&
          !composing.current &&
          !event.nativeEvent.isComposing
        ) {
          event.preventDefault();
          close();
        }
      }}
    >
      <EditorMatrixRain />
      <form
        className="editor-unlock-form"
        onSubmit={(event) => {
          event.preventDefault();
          window.clearTimeout(timer.current);
          void verify(currentValue.current);
        }}
      >
        <label className="visually-hidden" htmlFor="editor-passcode">
          编辑口令
        </label>
        <div className="editor-unlock-field">
          <div
            aria-hidden="true"
            className="editor-unlock-cells"
            ref={cellsRef}
          >
            {Array.from({ length: cellCount }, (_, index) => (
              <span
                className={`editor-unlock-cell ${index === Math.min(passcode.length, cellCount - 1) ? 'editor-unlock-cell--active' : ''}`}
                // biome-ignore lint/suspicious/noArrayIndexKey: slots have stable positions
                key={index}
              >
                {index < passcode.length ? '•' : ''}
              </span>
            ))}
          </div>
          <Input
            aria-describedby={failure ? 'editor-unlock-feedback' : undefined}
            aria-invalid={invalid || undefined}
            autoComplete="current-password"
            id="editor-passcode"
            name="password"
            onChange={(event) => {
              const nativeEvent = event.nativeEvent;
              change(
                event.target.value,
                nativeEvent instanceof InputEvent && nativeEvent.isComposing,
              );
            }}
            onCompositionStart={() => {
              composing.current = true;
              inputVersion.current += 1;
              queued.current = undefined;
              window.clearTimeout(timer.current);
            }}
            onCompositionEnd={(event) => {
              composing.current = false;
              change(event.currentTarget.value);
            }}
            onPaste={(event) => {
              const input = event.currentTarget;
              if (
                composing.current ||
                input.selectionStart !== 0 ||
                input.selectionEnd !== input.value.length
              )
                return;
              const pasted = event.clipboardData
                .getData('text/plain')
                .replace(/[\r\n]/g, '');
              if (!pasted) return;
              event.preventDefault();
              change(pasted);
              window.clearTimeout(timer.current);
              void verify(pasted);
            }}
            ref={inputRef}
            spellCheck={false}
            type="password"
            value={passcode}
          />
        </div>
        {failure ? (
          <p id="editor-unlock-feedback" role="alert">
            {messages[failure]}
          </p>
        ) : (
          isSubmitting && <p role="status">正在验证身份</p>
        )}
      </form>
    </dialog>
  );
}
