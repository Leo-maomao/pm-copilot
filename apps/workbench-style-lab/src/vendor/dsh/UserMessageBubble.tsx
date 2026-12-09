// Adapted from DeepSeek Harness ui-primitives. See THIRD_PARTY_NOTICES.md.
import type { ComponentPropsWithoutRef } from 'react';
import css from './UserMessageBubble.module.css';

export function UserMessageBubble({
  className,
  ...props
}: ComponentPropsWithoutRef<'div'>) {
  return (
    <div
      {...props}
      className={className ? `${css.bubble} ${className}` : css.bubble}
    />
  );
}
