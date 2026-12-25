import type { ComponentPropsWithRef } from 'react';

function classes(base: string, className = ''): string {
  return className ? `${base} ${className}` : base;
}

export function Input({ className, ...props }: ComponentPropsWithRef<'input'>) {
  return <input className={classes('ui-input', className)} {...props} />;
}

export function Textarea({
  className,
  ...props
}: ComponentPropsWithRef<'textarea'>) {
  return <textarea className={classes('ui-textarea', className)} {...props} />;
}

export function SelectField({
  className,
  ...props
}: ComponentPropsWithRef<'select'>) {
  return <select className={classes('ui-select', className)} {...props} />;
}
