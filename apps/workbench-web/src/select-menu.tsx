import { Check, ChevronDown } from 'lucide-react';
import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import './select-menu.css';

interface SelectOption {
  value: string;
  label: string;
}

interface SelectMenuProps {
  label: string;
  value: string;
  options: readonly SelectOption[];
  onChange: (value: string) => void;
  className?: string;
  disabled?: boolean;
  placement?: 'above' | 'below';
  icon?: ReactNode;
  placeholder?: string;
}

export function SelectMenu({
  label,
  value,
  options,
  onChange,
  className = '',
  disabled = false,
  placement = 'below',
  icon,
  placeholder,
}: SelectMenuProps) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [position, setPosition] = useState<CSSProperties>();
  const query = useRef({ text: '', at: 0 });
  const selectedIndex = options.findIndex((option) => option.value === value);
  const active = Math.min(activeIndex, options.length - 1);
  const open = expanded && !disabled && options.length > 0;

  useLayoutEffect(() => {
    if (!open) return;
    function positionList() {
      const button = trigger.current;
      if (!button) return;
      const box = button.getBoundingClientRect();
      if (!box.width || !box.height) {
        setExpanded(false);
        return;
      }
      const margin = 8;
      const gap = 5;
      const width = Math.min(
        Math.max(180, box.width),
        window.innerWidth - margin * 2,
      );
      const above = box.top - gap - margin;
      const below = window.innerHeight - box.bottom - gap - margin;
      const needed = Math.min(248, options.length * 30 + 8);
      const showAbove =
        placement === 'above'
          ? above >= needed || above >= below
          : below < needed && above > below;
      const theme = getComputedStyle(button).colorScheme;
      const next = {
        colorScheme: theme,
        width,
        left: Math.min(
          Math.max(margin, box.left),
          window.innerWidth - width - margin,
        ),
        maxHeight: Math.min(248, Math.max(32, showAbove ? above : below)),
        ...(showAbove
          ? { bottom: window.innerHeight - box.top + gap }
          : { top: box.bottom + gap }),
      };
      setPosition(next);
    }
    function captureScroll(event: Event) {
      if (event.target !== list.current) positionList();
    }
    positionList();
    const observer = new ResizeObserver(positionList);
    if (trigger.current) observer.observe(trigger.current);
    window.addEventListener('resize', positionList);
    document.addEventListener('scroll', captureScroll, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', positionList);
      document.removeEventListener('scroll', captureScroll, true);
    };
  }, [open, options.length, placement]);

  useEffect(() => {
    if (!open) return;
    function dismiss(event: PointerEvent) {
      if (!(event.target instanceof Node)) return;
      if (
        trigger.current?.contains(event.target) ||
        list.current?.contains(event.target)
      )
        return;
      setExpanded(false);
    }
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);

  useEffect(() => {
    if (!open || !position || active < 0) return;
    const menu = list.current;
    const entry = menu?.children[active];
    if (!(entry instanceof HTMLElement) || !menu) return;
    const top = entry.offsetTop;
    const bottom = top + entry.offsetHeight;
    if (top < menu.scrollTop) menu.scrollTop = top;
    else if (bottom > menu.scrollTop + menu.clientHeight)
      menu.scrollTop = bottom - menu.clientHeight;
  }, [open, position, active]);

  function start(index: number) {
    setActiveIndex(index);
    setExpanded(true);
    query.current = { text: '', at: 0 };
  }

  function choose(index: number) {
    const option = options[index];
    if (option) onChange(option.value);
    setExpanded(false);
    trigger.current?.focus();
  }

  function keyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (disabled || !options.length) return;
    switch (event.key) {
      case 'Enter':
      case ' ':
        event.preventDefault();
        if (open) choose(active);
        else start(Math.max(0, selectedIndex));
        return;
      case 'ArrowDown':
      case 'ArrowUp': {
        event.preventDefault();
        const direction = event.key === 'ArrowDown' ? 1 : -1;
        if (!open)
          start(
            selectedIndex >= 0
              ? selectedIndex
              : direction > 0
                ? 0
                : options.length - 1,
          );
        else
          setActiveIndex((index) =>
            Math.max(0, Math.min(index + direction, options.length - 1)),
          );
        return;
      }
      case 'Home':
      case 'End': {
        event.preventDefault();
        const index = event.key === 'Home' ? 0 : options.length - 1;
        if (!open) start(index);
        else setActiveIndex(index);
        return;
      }
      case 'Escape':
        if (!open) return;
        event.preventDefault();
        event.stopPropagation();
        setExpanded(false);
        return;
      case 'Tab':
        setExpanded(false);
        return;
    }
    if (
      event.key.length !== 1 ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    const now = Date.now();
    const character = event.key.toLocaleLowerCase();
    const text =
      now - query.current.at < 700 ? query.current.text + character : character;
    const prefix = [...text].every((key) => key === character)
      ? character
      : text;
    const from = open ? active : selectedIndex;
    for (let step = 1; step <= options.length; step++) {
      const index = (from + step) % options.length;
      if (options[index]?.label.toLocaleLowerCase().startsWith(prefix)) {
        if (open) setActiveIndex(index);
        else start(index);
        break;
      }
    }
    query.current = { text, at: now };
  }

  return (
    <div className={`select-menu ${className}`}>
      <button
        ref={trigger}
        type="button"
        role="combobox"
        className="select-menu-trigger"
        aria-label={label}
        title={label}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-activedescendant={
          open && active >= 0 ? `${id}-${active}` : undefined
        }
        data-value={value}
        disabled={disabled || !options.length}
        onClick={() => {
          if (open) setExpanded(false);
          else {
            trigger.current?.focus();
            start(Math.max(0, selectedIndex));
          }
        }}
        onBlur={(event) => {
          if (!list.current?.contains(event.relatedTarget)) setExpanded(false);
        }}
        onKeyDown={keyDown}
      >
        {icon && (
          <span className="select-menu-icon" aria-hidden="true">
            {icon}
          </span>
        )}
        <span className="select-menu-value">
          {options[selectedIndex]?.label ?? placeholder ?? label}
        </span>
        <ChevronDown
          className="select-menu-chevron"
          size={12}
          aria-hidden="true"
        />
      </button>
      {open &&
        position &&
        createPortal(
          <div
            ref={list}
            id={id}
            role="listbox"
            aria-label={label}
            className="select-menu-list"
            style={position}
          >
            {options.map((option, index) => (
              <button
                key={option.value}
                type="button"
                role="option"
                tabIndex={-1}
                id={`${id}-${index}`}
                aria-selected={index === selectedIndex}
                data-highlighted={index === active}
                onPointerMove={() => setActiveIndex(index)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(index)}
              >
                <span>{option.label}</span>
                {index === selectedIndex && (
                  <Check size={13} aria-hidden="true" />
                )}
              </button>
            ))}
          </div>,
          trigger.current?.closest('dialog') ?? document.body,
        )}
    </div>
  );
}
