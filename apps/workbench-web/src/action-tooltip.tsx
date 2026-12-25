import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './action-tooltip.css';

type Hint = { anchor: HTMLElement; text: string };
const tooltipId = 'workbench-action-tooltip';

export function ActionTooltip() {
  const [hint, setHint] = useState<Hint | null>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let hovered: HTMLElement | null = null;
    let focused: HTMLElement | null = null;
    const show = (anchor: HTMLElement | null) => {
      const text = anchor?.dataset.tooltip;
      setHint(anchor && text ? { anchor, text } : null);
    };
    const findAnchor = (target: EventTarget | null) =>
      target instanceof Element
        ? target.closest<HTMLElement>('[data-tooltip]')
        : null;
    const pointerOver = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      const anchor = findAnchor(event.target);
      if (anchor) {
        hovered = anchor;
        show(anchor);
      }
    };
    const pointerOut = (event: PointerEvent) => {
      if (!hovered || hovered.contains(event.relatedTarget as Node | null))
        return;
      if (tooltipRef.current?.contains(event.relatedTarget as Node | null))
        return;
      const box = tooltipRef.current?.getBoundingClientRect();
      if (
        box &&
        event.clientX >= box.left &&
        event.clientX <= box.right &&
        event.clientY >= box.top - 6 &&
        event.clientY <= box.bottom + 6
      )
        return;
      hovered = null;
      show(focused);
    };
    const pointerMove = (event: PointerEvent) => {
      if (hovered && !hovered.contains(event.target as Node)) pointerOut(event);
    };
    const focusIn = (event: FocusEvent) => {
      const anchor = findAnchor(event.target);
      if (anchor?.matches(':focus-visible')) {
        focused = anchor;
        show(anchor);
      }
    };
    const focusOut = (event: FocusEvent) => {
      if (focused?.contains(event.relatedTarget as Node | null)) return;
      focused = null;
      show(hovered);
    };
    const dismiss = () => {
      hovered = null;
      focused = null;
      setHint(null);
    };
    const keyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') dismiss();
    };
    document.addEventListener('pointerover', pointerOver);
    document.addEventListener('pointerout', pointerOut);
    document.addEventListener('pointermove', pointerMove, { passive: true });
    document.addEventListener('focusin', focusIn);
    document.addEventListener('focusout', focusOut);
    document.addEventListener('click', dismiss);
    window.addEventListener('keydown', keyDown);
    window.addEventListener('scroll', dismiss, true);
    window.addEventListener('resize', dismiss);
    return () => {
      document.removeEventListener('pointerover', pointerOver);
      document.removeEventListener('pointerout', pointerOut);
      document.removeEventListener('pointermove', pointerMove);
      document.removeEventListener('focusin', focusIn);
      document.removeEventListener('focusout', focusOut);
      document.removeEventListener('click', dismiss);
      window.removeEventListener('keydown', keyDown);
      window.removeEventListener('scroll', dismiss, true);
      window.removeEventListener('resize', dismiss);
    };
  }, []);

  useLayoutEffect(() => {
    const tooltip = tooltipRef.current;
    if (!hint || !tooltip) return;
    const { anchor } = hint;
    const previousDescription = anchor.getAttribute('aria-describedby');
    anchor.setAttribute(
      'aria-describedby',
      [previousDescription, tooltipId].filter(Boolean).join(' '),
    );
    const rect = anchor.getBoundingClientRect();
    const box = tooltip.getBoundingClientRect();
    const top =
      rect.bottom + 6 + box.height > window.innerHeight - 8
        ? rect.top - 6 - box.height
        : rect.bottom + 6;
    tooltip.style.top = `${Math.max(8, top)}px`;
    tooltip.style.left = `${Math.max(8, Math.min(rect.left + (rect.width - box.width) / 2, window.innerWidth - box.width - 8))}px`;
    const observer = new MutationObserver(() => {
      if (!anchor.isConnected) setHint(null);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      if (previousDescription)
        anchor.setAttribute('aria-describedby', previousDescription);
      else anchor.removeAttribute('aria-describedby');
    };
  }, [hint]);

  // The anchor's hint may change while it stays hovered (slider value, counts).
  useEffect(() => {
    if (!hint) return;
    const { anchor, text } = hint;
    const observer = new MutationObserver(() => {
      const next = anchor.dataset.tooltip;
      if (next && next !== text) setHint({ anchor, text: next });
    });
    observer.observe(anchor, {
      attributes: true,
      attributeFilter: ['data-tooltip'],
    });
    return () => observer.disconnect();
  }, [hint]);

  if (!hint) return null;
  return createPortal(
    <div
      id={tooltipId}
      className="action-tooltip"
      role="tooltip"
      ref={tooltipRef}
    >
      {hint.text}
    </div>,
    document.body,
  );
}
