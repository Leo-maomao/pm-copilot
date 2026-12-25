import type { ComponentPropsWithRef, ReactNode } from 'react';

export function UserMessageBubble({
  className,
  children,
  ...props
}: ComponentPropsWithRef<'div'> & { children: ReactNode }) {
  return (
    <div
      {...props}
      className={`dsh-user-bubble${className ? ` ${className}` : ''}`}
    >
      {children}
    </div>
  );
}
