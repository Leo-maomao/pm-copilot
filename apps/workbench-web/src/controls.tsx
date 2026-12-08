import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from 'react';
import { useEffect, useRef } from 'react';

type IconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
};

export function IconButton({
  label,
  children,
  type = 'button',
  className = '',
  ...props
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={`icon-button ${className}`}
      {...props}
    >
      {children}
    </button>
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
}: {
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (!element.open) element.showModal();
    return () => element.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-label={label}
      className="modal"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      {children}
    </dialog>
  );
}

export interface Size {
  width: number;
  height: number;
}

export function PreviewSize({
  viewport,
  available,
}: {
  viewport: Size;
  available: number;
}): CSSProperties {
  const scale = Math.max(0.01, Math.min(1, available / viewport.width));
  return {
    width: viewport.width * scale,
    height: viewport.height * scale,
    '--preview-scale': scale,
  } as CSSProperties;
}
