import { Maximize2, Minimize2 } from 'lucide-react';
import type { ComponentPropsWithRef, ReactNode, RefObject } from 'react';
import { Children, isValidElement, useLayoutEffect, useRef } from 'react';
import { useLiquidGlassRefraction } from './liquid-glass';

type IconButtonProps = ComponentPropsWithRef<'button'> & {
  label: string;
};

function hasVisibleText(node: ReactNode): boolean {
  return Children.toArray(node).some((child) => {
    if (typeof child === 'string' || typeof child === 'number')
      return String(child).trim().length > 0;
    return (
      isValidElement<{ children?: ReactNode }>(child) &&
      hasVisibleText(child.props.children)
    );
  });
}

export function IconButton({
  label,
  children,
  type = 'button',
  className = '',
  title,
  ...props
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      className={`icon-button ${className}`}
      {...props}
      data-tooltip={hasVisibleText(children) ? undefined : (title ?? label)}
    >
      {children}
    </button>
  );
}

export function PanelFullscreenButton({
  active,
  panel,
  onToggle,
}: {
  active: boolean;
  panel: string;
  onToggle: () => void;
}) {
  return (
    <IconButton
      label={active ? `退出${panel}全屏` : `全屏${panel}`}
      onClick={onToggle}
    >
      {active ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
    </IconButton>
  );
}

interface DividerProps {
  label: string;
  orientation: 'vertical' | 'horizontal';
  primary: string;
  value: number;
  min: number;
  max: number;
  multiplier?: number;
  onChange: (value: number) => void;
}

export function Divider({
  label,
  orientation,
  primary,
  value,
  min,
  max,
  multiplier = 1,
  onChange,
}: DividerProps) {
  const origin = useRef<{ point: number; value: number } | null>(null);
  const vertical = orientation === 'vertical';
  function resize(next: number) {
    onChange(Math.max(min, Math.min(max, Math.round(next))));
  }

  return (
    <hr
      className={`divider divider--${orientation}`}
      aria-label={label}
      aria-orientation={orientation}
      aria-controls={primary}
      aria-valuemin={min}
      aria-valuemax={Math.max(max, min)}
      aria-valuenow={Math.min(max, Math.max(min, value))}
      tabIndex={0}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 32 : 12;
        const before = vertical ? 'ArrowLeft' : 'ArrowUp';
        const after = vertical ? 'ArrowRight' : 'ArrowDown';
        if (event.key === before || event.key === after) {
          resize(value + (event.key === after ? step : -step) * multiplier);
        } else if (event.key === 'Home') {
          resize(min);
        } else if (event.key === 'End') {
          resize(max);
        } else {
          return;
        }
        event.preventDefault();
      }}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        origin.current = {
          point: vertical ? event.clientX : event.clientY,
          value,
        };
      }}
      onPointerMove={(event) => {
        if (!origin.current) return;
        const point = vertical ? event.clientX : event.clientY;
        resize(
          origin.current.value + (point - origin.current.point) * multiplier,
        );
      }}
      onLostPointerCapture={() => {
        origin.current = null;
      }}
    />
  );
}

export function Modal({
  label,
  onClose,
  children,
  initialFocus,
  className = '',
  closeOnBackdrop = false,
}: {
  label: string;
  onClose: () => void;
  children: ReactNode;
  initialFocus?: RefObject<HTMLElement | null>;
  className?: string;
  closeOnBackdrop?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (!element.open) element.showModal();
    // showModal() focuses the first focusable child, which paints a keyboard
    // focus ring on a dialog's only button the moment it opens. Focus the
    // dialog itself instead; Tab still reaches the button when asked for.
    if (initialFocus?.current) initialFocus.current.focus();
    else element.focus({ preventScroll: true });
    return () => element.close();
  }, [initialFocus]);
  useLiquidGlassRefraction(dialog, {
    band: 28,
    radius: 22,
    strength: 14,
  });

  return (
    <dialog
      ref={dialog}
      tabIndex={-1}
      aria-label={label}
      className={`modal ${className}`}
      onPointerDown={(event) => {
        if (!closeOnBackdrop || event.target !== event.currentTarget) return;
        const rect = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < rect.left ||
          event.clientX > rect.right ||
          event.clientY < rect.top ||
          event.clientY > rect.bottom
        )
          onClose();
      }}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      {children}
    </dialog>
  );
}
