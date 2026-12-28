import type { ComponentPropsWithRef, ReactNode, RefObject } from 'react';
import { Children, isValidElement, useLayoutEffect, useRef } from 'react';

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
