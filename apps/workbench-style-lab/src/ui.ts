import type {
  ButtonHTMLAttributes,
  ComponentType,
  FormEvent,
  ReactElement,
  ReactNode,
  Ref,
} from 'react';

export interface ActionProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'color' | 'ref'> {
  tone?: 'primary' | 'quiet' | 'danger';
  active?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

export interface ChoiceProps {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}

export interface MenuAction {
  label: string;
  onSelect: () => void;
  danger?: boolean;
}

export interface UiKit {
  Field: ComponentType<{
    label: string;
    value: string;
    onChange: (value: string) => void;
    placeholder?: string;
    multiline?: boolean;
  }>;
  Message?: ComponentType<{ role: 'user' | 'assistant'; children: ReactNode }>;
  Composer?: ComponentType<{
    value: string;
    onChange: (value: string) => void;
    onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  }>;
  NavigationRow?: ComponentType<{
    active: boolean;
    icon: ReactNode;
    children: ReactNode;
    onClick: () => void;
  }>;
  Action: ComponentType<ActionProps>;
  Choice: ComponentType<ChoiceProps>;
  Menu: ComponentType<{ label: string; items: MenuAction[] }>;
  Dialog: ComponentType<{
    open: boolean;
    onOpenChange: (open: boolean) => void;
    title: string;
    children: ReactNode;
  }>;
  Tooltip: ComponentType<{ label: string; children: ReactElement }>;
  Split: ComponentType<{
    direction: 'horizontal' | 'vertical';
    sizes: number[];
    collapsed?: boolean[];
    children: ReactNode[];
  }>;
  Editor: ComponentType<{
    content: string;
    onChange: (html: string) => void;
  }>;
  Frame?: ComponentType<{
    sidebar: ReactNode;
    sidebarOpen: boolean;
    children: ReactNode;
    rightbar: ReactNode;
    rightbarOpen: boolean;
  }>;
}

export type VariantId = 'editorial' | 'console' | 'studio';
