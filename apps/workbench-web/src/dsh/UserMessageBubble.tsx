import type { ComponentPropsWithoutRef, ReactNode } from 'react';

export function UserMessageBubble({
  className,
  children,
  ...props
}: ComponentPropsWithoutRef<'div'> & { children: ReactNode }) {
  return (
    <div
      {...props}
      className={`dsh-user-bubble${className ? ` ${className}` : ''}`}
    >
      {children}
    </div>
  );
}
