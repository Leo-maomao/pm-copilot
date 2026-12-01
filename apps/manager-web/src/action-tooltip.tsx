import {
  type ComponentPropsWithRef,
  createContext,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

type Hint = { anchor: HTMLButtonElement; text: string };
type TooltipControls = {
  enter: (hint: Hint, source: 'pointer' | 'focus') => void;
  leave: (
    anchor: HTMLButtonElement,
    source: 'pointer' | 'focus',
    point?: { x: number; y: number },
  ) => void;
  dismiss: () => void;
};

const TooltipContext = createContext<TooltipControls | null>(null);
const tooltipId = 'requirement-action-tooltip';
const tooltipGap = 6;

export function ActionTooltipProvider({ children }: { children: ReactNode }) {
  const hovered = useRef<Hint | null>(null);
  const focused = useRef<Hint | null>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const [hint, setHint] = useState<Hint | null>(null);
  const [controls] = useState<TooltipControls>(() => ({
    enter(next, source) {
      if (source === 'pointer') hovered.current = next;
      if (source === 'focus') focused.current = next;
      setHint(next);
    },
    leave(anchor, source, point) {
      const active = source === 'pointer' ? hovered : focused;
      const activeHint = active.current;
      if (activeHint?.anchor !== anchor) return;
      if (source === 'pointer') {
        const box = tooltipRef.current?.getBoundingClientRect();
        if (
          point &&
          box &&
          point.x >= box.left &&
          point.x <= box.right &&
          point.y >= box.top - tooltipGap &&
          point.y <= box.bottom + tooltipGap
        )
          return;
        hovered.current = null;
        const fallback = focused.current;
        setHint((current) => (current === activeHint ? fallback : current));
      } else {
        focused.current = null;
        setHint(hovered.current);
      }
    },
    dismiss() {
      hovered.current = null;
      focused.current = null;
      setHint(null);
    },
  }));
  const { dismiss } = controls;

  useLayoutEffect(() => {
    const tooltip = tooltipRef.current;
    if (!hint || !tooltip) return;
    const { anchor } = hint;
    const margin = 8;
    const rect = anchor.getBoundingClientRect();
    const { width, height } = tooltip.getBoundingClientRect();
    const flip =
      rect.bottom + tooltipGap + height > window.innerHeight - margin;
    tooltip.style.top = `${flip ? rect.top - tooltipGap - height : rect.bottom + tooltipGap}px`;
    tooltip.style.left = `${Math.max(
      margin,
      Math.min(
        rect.left + (rect.width - width) / 2,
        window.innerWidth - width - margin,
      ),
    )}px`;
    anchor.setAttribute('aria-describedby', tooltipId);

    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') dismiss();
    };
    // Keep hovered help readable without covering the controls underneath it.
    const trackPointer = (event: PointerEvent) => {
      if (
        hovered.current?.anchor !== anchor ||
        anchor.contains(event.target as Node)
      )
        return;
      controls.leave(anchor, 'pointer', { x: event.clientX, y: event.clientY });
    };
    window.addEventListener('keydown', onEscape);
    window.addEventListener('pointermove', trackPointer, { passive: true });
    window.addEventListener('scroll', dismiss, {
      capture: true,
      passive: true,
    });
    window.addEventListener('resize', dismiss);

    // A click may remove its anchor without firing pointerleave or blur.
    const results = anchor.closest('.requirement-results');
    const observer = new MutationObserver(() => {
      if (!anchor.isConnected) dismiss();
    });
    if (results) observer.observe(results, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      anchor.removeAttribute('aria-describedby');
      window.removeEventListener('keydown', onEscape);
      window.removeEventListener('pointermove', trackPointer);
      window.removeEventListener('scroll', dismiss, true);
      window.removeEventListener('resize', dismiss);
    };
  }, [controls, dismiss, hint]);

  return (
    <TooltipContext.Provider value={controls}>
      {children}
      {hint &&
        createPortal(
          <div
            className="requirement-action-tooltip"
            id={tooltipId}
            ref={tooltipRef}
            role="tooltip"
          >
            {hint.text}
          </div>,
          document.body,
        )}
    </TooltipContext.Provider>
  );
}

export function ActionTooltipButton({
  tooltip,
  onClick,
  ...props
}: Omit<ComponentPropsWithRef<'button'>, 'title' | 'type'> & {
  tooltip: string;
}) {
  const controls = useContext(TooltipContext);

  return (
    <button
      {...props}
      onBlur={(event) => controls?.leave(event.currentTarget, 'focus')}
      onClick={(event) => {
        controls?.dismiss();
        onClick?.(event);
      }}
      onFocus={(event) => {
        if (event.currentTarget.matches(':focus-visible')) {
          controls?.enter(
            { anchor: event.currentTarget, text: tooltip },
            'focus',
          );
        }
      }}
      onPointerEnter={(event) => {
        if (event.pointerType !== 'touch') {
          controls?.enter(
            { anchor: event.currentTarget, text: tooltip },
            'pointer',
          );
        }
      }}
      onPointerLeave={(event) =>
        controls?.leave(event.currentTarget, 'pointer', {
          x: event.clientX,
          y: event.clientY,
        })
      }
      type="button"
    />
  );
}
