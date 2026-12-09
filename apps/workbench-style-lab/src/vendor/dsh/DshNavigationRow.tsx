import type { ReactNode } from 'react';
import './DshNavigationRow.css';

interface DshNavigationRowProps {
  icon: ReactNode;
  children: ReactNode;
  active: boolean;
  onClick: () => void;
}

export function DshNavigationRow({
  icon,
  children,
  active,
  onClick,
}: DshNavigationRowProps) {
  return (
    <button
      type="button"
      className="dsh-navigation-row"
      aria-pressed={active}
      onClick={onClick}
    >
      <span className="dsh-navigation-row__icon" aria-hidden="true">
        {icon}
      </span>
      <span className="dsh-navigation-row__label">{children}</span>
    </button>
  );
}
