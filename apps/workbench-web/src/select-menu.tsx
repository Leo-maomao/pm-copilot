import { Check, ChevronDown } from 'lucide-react';
import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { useLiquidGlassRefraction } from './liquid-glass';
import './select-menu.css';

interface SelectOption {
  value: string;
  label: string;
}

interface OptionPopupProps {
  id: string;
  anchor: RefObject<HTMLElement | null>;
  label: string;
  options: readonly SelectOption[];
  active: number;
  selectedIndex?: number;
  minWidth?: number;
  maxWidth?: number;
  placement: 'above' | 'below';
  optionIcon?: ReactNode;
  emptyMessage?: string | undefined;
  onHighlight: (index: number) => void;
  onChoose: (index: number) => void;
  onDismiss: () => void;
}

export function OptionPopup({
  id,
  anchor,
  label,
  options,
  active,
  selectedIndex,
  minWidth = 180,
  maxWidth = Number.POSITIVE_INFINITY,
  placement,
  optionIcon,
  emptyMessage,
  onHighlight,
  onChoose,
  onDismiss,
}: OptionPopupProps) {
  const list = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<CSSProperties>();
  useLiquidGlassRefraction(list, {
    active: Boolean(position),
    band: 20,
    radius: 18,
    strength: 10,
  });
  const optionWidth = useMemo(() => {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) return 0;
    context.font =
      '12px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    return (
      Math.ceil(
        Math.max(
          0,
          ...options.map((option) => context.measureText(option.label).width),
        ),
      ) + 52
    );
  }, [options]);

  useLayoutEffect(() => {
    function positionList() {
      const element = anchor.current;
      if (!element) return;
      const box = element.getBoundingClientRect();
      if (!box.width || !box.height) {
        setPosition(undefined);
        return;
      }
      const margin = 8;
      const gap = 5;
      const style = getComputedStyle(element);
      const width = Math.min(
        Math.max(minWidth, box.width, optionWidth),
        maxWidth,
        window.innerWidth - margin * 2,
      );
      const above = box.top - gap - margin;
      const below = window.innerHeight - box.bottom - gap - margin;
      const maxMenuHeight = 320;
      const needed = Math.min(maxMenuHeight, options.length * 30 + 20);
      const showAbove =
        placement === 'above'
          ? above >= needed || above >= below
          : below < needed && above > below;
      const theme = style.colorScheme;
      const next = {
        colorScheme: theme,
        width,
        left: Math.min(
          Math.max(margin, box.left),
          window.innerWidth - width - margin,
        ),
        maxHeight: Math.min(
          maxMenuHeight,
          Math.max(32, showAbove ? above : below),
        ),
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
    if (anchor.current) observer.observe(anchor.current);
    window.addEventListener('resize', positionList);
    document.addEventListener('scroll', captureScroll, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', positionList);
      document.removeEventListener('scroll', captureScroll, true);
    };
  }, [anchor, optionWidth, options.length, placement, minWidth, maxWidth]);

  useEffect(() => {
    function dismiss(event: PointerEvent) {
      if (!(event.target instanceof Node)) return;
      if (
        anchor.current?.contains(event.target) ||
        list.current?.contains(event.target)
      )
        return;
      onDismiss();
    }
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [anchor, onDismiss]);

  useEffect(() => {
    if (!position || active < 0) return;
    const menu = list.current;
    const entry = menu?.children[active];
    if (!(entry instanceof HTMLElement) || !menu) return;
    const top = entry.offsetTop;
    const bottom = top + entry.offsetHeight;
    if (top < menu.scrollTop) menu.scrollTop = top;
    else if (bottom > menu.scrollTop + menu.clientHeight)
      menu.scrollTop = bottom - menu.clientHeight;
  }, [position, active]);

  if (!position) return null;
  const anchorElement = anchor.current;
  const theme = anchorElement?.closest('.app--anime') ? 'anime' : undefined;
  return createPortal(
    options.length === 0 ? (
      <div
        ref={list}
        id={id}
        role="status"
        className="select-menu-list"
        data-theme={theme}
        style={position}
      >
        <p className="select-menu-empty">{emptyMessage}</p>
      </div>
    ) : (
      <div
        ref={list}
        id={id}
        role="listbox"
        aria-label={label}
        className="select-menu-list"
        data-theme={theme}
        style={position}
      >
        {options.map((option, index) => (
          <button
            key={option.value}
            type="button"
            role="option"
            tabIndex={-1}
            id={`${id}-${index}`}
            aria-selected={index === (selectedIndex ?? active)}
            data-selected={index === selectedIndex}
            data-highlighted={index === active}
            onPointerMove={() => onHighlight(index)}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onChoose(index)}
          >
            {optionIcon}
            <span>{option.label}</span>
            {index === selectedIndex && <Check size={13} aria-hidden="true" />}
          </button>
        ))}
      </div>
    ),
    anchorElement?.closest('dialog') ?? document.body,
  );
}

interface SelectMenuProps {
  label: string;
  value: string;
  valueLabel?: string;
  options: readonly SelectOption[];
  onChange: (value: string) => void;
  className?: string;
  disabled?: boolean;
  placement?: 'above' | 'below';
  icon?: ReactNode;
  placeholder?: string;
  emptyMessage?: string | undefined;
  minWidth?: number;
}

export function SelectMenu({
  label,
  value,
  valueLabel,
  options,
  onChange,
  className = '',
  disabled = false,
  placement = 'below',
  icon,
  placeholder,
  emptyMessage,
  minWidth = 180,
}: SelectMenuProps) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const query = useRef({ text: '', at: 0 });
  const selectedIndex = options.findIndex((option) => option.value === value);
  const selectedLabel = options[selectedIndex]?.label;
  const active = Math.min(activeIndex, options.length - 1);
  const open =
    expanded && !disabled && (options.length > 0 || Boolean(emptyMessage));

  const dismiss = useCallback(() => setExpanded(false), []);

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
    if (disabled) return;
    if (!options.length) {
      if (event.key === 'Escape' && open) {
        event.preventDefault();
        event.stopPropagation();
        setExpanded(false);
        return;
      }
      if (event.key === 'Tab') setExpanded(false);
      if (['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(event.key)) {
        event.preventDefault();
        setExpanded((previous) => !previous);
      }
      return;
    }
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
        aria-expanded={open}
        aria-controls={open && options.length > 0 ? id : undefined}
        aria-describedby={open && options.length === 0 ? id : undefined}
        aria-activedescendant={
          open && active >= 0 ? `${id}-${active}` : undefined
        }
        data-value={value}
        disabled={disabled || (!options.length && !emptyMessage)}
        onClick={() => {
          if (open) setExpanded(false);
          else {
            trigger.current?.focus();
            start(Math.max(0, selectedIndex));
          }
        }}
        onBlur={dismiss}
        onKeyDown={keyDown}
      >
        {icon && (
          <span className="select-menu-icon" aria-hidden="true">
            {icon}
          </span>
        )}
        <span className="select-menu-value">
          {valueLabel ?? selectedLabel ?? placeholder ?? label}
        </span>
        <ChevronDown
          className="select-menu-chevron"
          size={12}
          aria-hidden="true"
        />
      </button>
      {open && (
        <OptionPopup
          id={id}
          anchor={trigger}
          label={label}
          options={options}
          active={active}
          selectedIndex={selectedIndex}
          minWidth={minWidth}
          placement={placement}
          emptyMessage={emptyMessage}
          onHighlight={setActiveIndex}
          onChoose={choose}
          onDismiss={dismiss}
        />
      )}
    </div>
  );
}
