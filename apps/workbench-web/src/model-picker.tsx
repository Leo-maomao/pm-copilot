import type { ModelOption } from '@pm-copilot/workbench-domain';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import {
  type KeyboardEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useLiquidGlassRefraction } from './liquid-glass';
import './model-picker.css';

interface ModelPickerChange {
  model?: string;
  effort?: string;
}

interface ModelPickerProps {
  models: ModelOption[];
  model: string;
  effort: string;
  status: 'demo' | 'connected' | 'unavailable';
  disabled: boolean;
  onChange: (change: ModelPickerChange) => void;
}

export function ModelPicker({
  models,
  model,
  effort,
  status,
  disabled,
  onChange,
}: ModelPickerProps) {
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const modelList = useRef<HTMLDivElement>(null);
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const [view, setView] = useState<'main' | 'models'>('main');
  const [highlightedModel, setHighlightedModel] = useState('');
  const open = expanded && !disabled;
  const selectedModel = models.find((item) => item.id === model);
  const efforts = selectedModel?.efforts ?? [];
  const effortIndex = Math.max(
    0,
    efforts.findIndex((item) => item.id === effort),
  );
  const selectedEffort = efforts[effortIndex];
  const effortPercent =
    efforts.length > 1 ? (effortIndex / (efforts.length - 1)) * 100 : 0;
  const modelLabel = selectedModel?.label ?? '';
  const effortLabel = selectedEffort?.label ?? '';
  const placeholder = status === 'demo' ? '模拟回复' : '未连接模型';

  function moveModelFocus(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    const last = models.length - 1;
    let next: number;
    switch (event.key) {
      case 'ArrowUp':
        next = Math.max(0, index - 1);
        break;
      case 'ArrowDown':
        next = Math.min(last, index + 1);
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = last;
        break;
      default:
        return;
    }
    event.preventDefault();
    const option = modelList.current?.children[next];
    if (option instanceof HTMLButtonElement) option.focus();
  }

  useEffect(() => {
    if (disabled) setExpanded(false);
  }, [disabled]);

  useLayoutEffect(() => {
    const anchor = trigger.current;
    const popup = panel.current;
    if (!open || !anchor || !popup) return;
    const composer = anchor.closest('.composer') ?? anchor;

    const place = () => {
      const { right } = anchor.getBoundingClientRect();
      const { top } = composer.getBoundingClientRect();
      const margin = 8;
      const gap = 7;
      const width = Math.min(300, window.innerWidth - margin * 2);
      const left = Math.max(
        margin,
        Math.min(right - width, window.innerWidth - width - margin),
      );
      popup.style.width = `${width}px`;
      popup.style.left = `${left}px`;
      popup.style.bottom = `${window.innerHeight - top + gap}px`;
      popup.style.maxHeight = `${Math.max(0, top - gap - margin)}px`;
    };

    place();
    popup.showPopover();
    const observer = new ResizeObserver(place);
    observer.observe(anchor);
    observer.observe(composer);
    window.addEventListener('resize', place);
    return () => {
      if (popup.matches(':popover-open')) popup.hidePopover();
      observer.disconnect();
      window.removeEventListener('resize', place);
    };
  }, [open]);

  useLiquidGlassRefraction(panel, {
    active: open,
    band: 24,
    radius: 18,
    strength: 12,
  });

  useEffect(() => {
    if (!open) return;
    function dismiss(event: Event) {
      if (!(event.target instanceof Node)) return;
      if (
        trigger.current?.contains(event.target) ||
        panel.current?.contains(event.target)
      )
        return;
      setExpanded(false);
    }
    function keydown(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setExpanded(false);
      trigger.current?.focus({ preventScroll: true });
    }
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    document.addEventListener('keydown', keydown);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
      document.removeEventListener('keydown', keydown);
    };
  }, [open]);

  useLayoutEffect(() => {
    const popup = panel.current;
    if (!open || !popup) return;
    const target =
      view === 'models'
        ? popup.querySelector<HTMLElement>('.model-picker-option[tabindex="0"]')
        : (popup.querySelector<HTMLElement>(
            '.model-picker-range:not(:disabled)',
          ) ?? popup.querySelector<HTMLElement>('.model-picker-model-row'));
    (target ?? popup).focus();
  }, [open, view]);

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="model-picker-trigger"
        aria-label="选择模型和推理强度"
        aria-describedby={
          selectedModel ? `${id}-model ${id}-effort` : `${id}-status`
        }
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        disabled={disabled}
        onClick={() => {
          setView('main');
          setExpanded(!open);
        }}
      >
        <Sparkles size={13} aria-hidden="true" />
        {selectedModel ? (
          <>
            <span id={`${id}-effort`} className="model-picker-trigger-effort">
              {effortLabel}
            </span>
            <span
              id={`${id}-model`}
              className="model-picker-trigger-model"
              translate="no"
            >
              {modelLabel}
            </span>
          </>
        ) : (
          <span
            id={`${id}-status`}
            className="model-picker-trigger-placeholder"
          >
            {placeholder}
          </span>
        )}
        <ChevronDown size={13} aria-hidden="true" />
      </button>
      {open && (
        <div
          ref={panel}
          id={id}
          popover="manual"
          role="dialog"
          aria-label="选择模型和推理强度"
          tabIndex={-1}
          className="model-picker-panel"
        >
          {view === 'models' ? (
            <div className="model-picker-models">
              <div className="model-picker-list-head">
                <button
                  type="button"
                  className="model-picker-back"
                  aria-label="返回模型和推理强度"
                  onClick={() => setView('main')}
                >
                  <ChevronLeft size={15} aria-hidden="true" />
                </button>
                <span>选择模型</span>
              </div>
              {models.length ? (
                <div
                  ref={modelList}
                  className="model-picker-options"
                  role="listbox"
                  aria-label="选择模型"
                >
                  {models.map((item, index) => (
                    <button
                      key={item.id}
                      type="button"
                      role="option"
                      tabIndex={item.id === highlightedModel ? 0 : -1}
                      aria-selected={item.id === selectedModel?.id}
                      className="model-picker-option"
                      onFocus={() => setHighlightedModel(item.id)}
                      onKeyDown={(event) => moveModelFocus(event, index)}
                      onClick={() => {
                        if (item.id !== model) {
                          onChange({
                            model: item.id,
                            effort: item.defaultEffort,
                          });
                        }
                        setView('main');
                      }}
                    >
                      <span translate="no">{item.label}</span>
                      {item.id === selectedModel?.id && (
                        <Check size={14} aria-hidden="true" />
                      )}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="model-picker-empty">
                  暂无可用模型，请先配置模型连接
                </p>
              )}
            </div>
          ) : selectedModel ? (
            <div className="model-picker-settings">
              <input
                className="model-picker-range"
                type="range"
                name="effort"
                min={0}
                max={Math.max(0, efforts.length - 1)}
                step={1}
                value={effortIndex}
                aria-label="推理强度"
                aria-valuetext={effortLabel}
                disabled={efforts.length < 2}
                style={{
                  backgroundImage: `linear-gradient(to right, var(--accent) ${effortPercent}%, var(--control-border) ${effortPercent}%)`,
                }}
                onChange={(event) => {
                  const next = efforts[Number(event.currentTarget.value)];
                  if (next) onChange({ effort: next.id });
                }}
              />
              <div className="model-picker-effort-head">
                <span className="model-picker-effort-value" aria-hidden="true">
                  {effortLabel || '—'}
                </span>
                <button
                  type="button"
                  className="model-picker-reset"
                  aria-label="恢复默认推理强度"
                  data-tooltip="恢复默认推理强度"
                  disabled={effort === selectedModel.defaultEffort}
                  onClick={() => {
                    onChange({ effort: selectedModel.defaultEffort });
                    panel.current
                      ?.querySelector<HTMLInputElement>('.model-picker-range')
                      ?.focus();
                  }}
                >
                  <RotateCcw size={15} aria-hidden="true" />
                </button>
              </div>
              <button
                type="button"
                className="model-picker-model-row"
                aria-label={`切换模型，当前 ${modelLabel}`}
                onClick={() => {
                  setHighlightedModel(selectedModel.id);
                  setView('models');
                }}
              >
                <span translate="no">{modelLabel}</span>
                <ChevronRight size={15} aria-hidden="true" />
              </button>
            </div>
          ) : (
            <p className="model-picker-empty">暂无可用模型，请先配置模型连接</p>
          )}
        </div>
      )}
    </>
  );
}
