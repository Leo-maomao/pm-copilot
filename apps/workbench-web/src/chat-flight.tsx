import { Input } from '@pm-copilot/ui';
import { type Question, questionContent } from '@pm-copilot/workbench-domain';
import { ArrowRight, ArrowUp, FileText, LoaderCircle } from 'lucide-react';
import type { CSSProperties, KeyboardEvent, MouseEvent } from 'react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { IconButton } from './controls';
import { UserMessageBubble } from './dsh/UserMessageBubble';
import { Markdown } from './markdown';

export interface ChatFlight {
  id: string;
  text: string;
  seed: number;
  landed?: boolean;
  origin: { x: number; y: number };
}

export interface ChatReplyLink {
  documentId: string;
  title: string;
  heading?: string | undefined;
}

export interface ChatReply {
  id: string;
  text: string;
  status: 'idle' | 'running' | 'waiting' | 'failed';
  links?: ChatReplyLink[] | undefined;
  question?: Question | undefined;
  animate: boolean;
}

interface BubbleMetrics {
  width: number;
  distance: number;
  duration: number;
}

interface SoapFragment {
  id: number;
  x: number;
  y: number;
  size: number;
  dx: number;
  dy: number;
  drift: number;
  duration: number;
  delay: number;
  hue: number;
  bubble: boolean;
  atPuncture: boolean;
}

interface BubblePop {
  fragments: SoapFragment[];
  duration: number;
}

function bubbleLocalPoint(
  element: HTMLElement,
  point: { x: number; y: number },
) {
  const rect = element.getBoundingClientRect();
  const style = getComputedStyle(element);
  // The entrance rotates and scales around the center. Invert only its linear
  // part: the viewport rect's center already includes the translation.
  const transform = new DOMMatrixReadOnly(style.transform);
  const local = new DOMMatrixReadOnly([
    transform.a,
    transform.b,
    transform.c,
    transform.d,
    0,
    0,
  ])
    .inverse()
    .transformPoint({
      x: point.x - (rect.left + rect.width / 2),
      y: point.y - (rect.top + rect.height / 2),
    });
  // The particle layer starts at the padding edge, inside the bubble border.
  return {
    x: parseFloat(style.width) / 2 + local.x - element.clientLeft,
    y: parseFloat(style.height) / 2 + local.y - element.clientTop,
  };
}

function makeBubblePop(
  element: HTMLElement,
  point?: { x: number; y: number },
): BubblePop {
  const width = element.clientWidth;
  const height = element.clientHeight;
  const area = Math.max(0, Math.min(1, (Math.sqrt(width * height) - 55) / 355));
  const origin = point ?? { x: width / 2, y: height / 2 };
  const wind = (Math.random() < 0.5 ? -1 : 1) * (20 + Math.random() * 56);
  const bubbles = Math.round(4 + area * (15 + Math.random() * 6));
  const drops = Math.round(9 + area * (10 + Math.random() * 6));
  const punctureBubbles = Math.round(bubbles * 0.38);
  const sprayAngle = Math.random() * Math.PI * 2;
  const fragments = Array.from({ length: bubbles + drops }, (_, id) => {
    const bubble = id < bubbles;
    const atPuncture =
      point !== undefined && (bubble ? id < punctureBubbles : id - bubbles < 4);
    const x = atPuncture
      ? origin.x
      : width * (0.06 + ((id % 2) + Math.random()) * 0.44);
    const y = atPuncture
      ? origin.y
      : height * (0.06 + ((Math.floor(id / 2) % 2) + Math.random()) * 0.44);
    const fromX = x - origin.x;
    const fromY = y - origin.y;
    const travel = Math.hypot(fromX, fromY);
    const distance = Math.min(1, travel / Math.hypot(width, height));
    const angle = atPuncture
      ? sprayAngle + (Math.random() - 0.5) * Math.PI * 1.6
      : Math.random() * Math.PI * 2;
    const impulse = (24 + Math.random() * 85) * (0.78 + area * 0.36);
    const push = point && !atPuncture ? 28 / Math.max(30, travel) : 0;
    const duration = bubble
      ? 640 + area * 650 + Math.random() * (790 + area * 1150)
      : 260 + Math.random() * (550 + area * 420);
    return {
      id,
      x,
      y,
      bubble,
      atPuncture,
      duration,
      size: bubble
        ? 8 + area * 5 + Math.random() ** 1.45 * (12 + area * 18)
        : 1.5 + Math.random() * 3.5,
      dx: Math.cos(angle) * impulse + wind + fromX * push,
      dy:
        Math.sin(angle) * impulse +
        fromY * push +
        (bubble ? -23 - Math.random() * 50 : 14 + Math.random() * 58),
      drift: (Math.random() - 0.5) * (32 + area * 64),
      delay: atPuncture
        ? 0
        : point
          ? 55 + distance * (160 + area * 130) + Math.random() * 65
          : id < 4
            ? 0
            : id < bubbles * 0.62 || !bubble
              ? distance * 28 + Math.random() * 42
              : 54 + distance * 100 + Math.random() * (36 + area * 62),
      hue: 168 + Math.random() * 165,
    };
  });
  return {
    fragments,
    duration:
      Math.max(...fragments.map(({ delay, duration }) => delay + duration)) +
      70,
  };
}

function BubblePopEffect({ pop }: { pop: BubblePop }) {
  const [finished, setFinished] = useState<Set<number>>(() => new Set());
  return (
    <span className="chat-pop-effect" aria-hidden="true">
      {pop.fragments
        .filter(({ id }) => !finished.has(id))
        .map((fragment) => (
          <span
            key={fragment.id}
            className={`chat-pop-drop${fragment.bubble ? ' is-bubble' : ''}${fragment.atPuncture ? ' is-puncture' : ''}`}
            onAnimationEnd={(event) => {
              if (event.target === event.currentTarget)
                setFinished((previous) => new Set([...previous, fragment.id]));
            }}
            style={
              {
                left: fragment.x,
                top: fragment.y,
                width: fragment.size,
                height: fragment.size,
                '--dx': `${fragment.dx}px`,
                '--dy': `${fragment.dy}px`,
                '--drift': `${fragment.drift}px`,
                '--duration': `${fragment.duration}ms`,
                '--delay': `${fragment.delay}ms`,
                '--hue': fragment.hue,
              } as CSSProperties
            }
          />
        ))}
    </span>
  );
}

function mulberry32(seed: number) {
  let value = seed >>> 0;
  return () => {
    value = (value + 0x6d2b79f5) | 0;
    let next = Math.imul(value ^ (value >>> 15), 1 | value);
    next = (next + Math.imul(next ^ (next >>> 7), 61 | next)) ^ next;
    return ((next ^ (next >>> 14)) >>> 0) / 4294967296;
  };
}

function seeded(seed: number) {
  return mulberry32(Math.floor(seed * 0xffffffff) >>> 0);
}

function replySeed(id: string) {
  let hash = 2166136261;
  for (let index = 0; index < id.length; index += 1) {
    hash ^= id.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 4294967296;
}

function bubbleMetrics(text: string, seed: number): BubbleMetrics {
  const length = Math.max(1, Array.from(text.trim()).length);
  const width = Math.round(Math.min(304, 104 + Math.sqrt(length) * 19));
  const distance = Math.min(390, 92 + length * 2.4);
  const random = seeded(seed + 0.17);
  return {
    width,
    distance,
    duration: Math.round(1450 + distance * 2.1 + random() * 320),
  };
}

function previewText(text: string) {
  const characters = Array.from(text.trim());
  return characters.length > 150
    ? `${characters.slice(0, 150).join('')}…`
    : characters.join('');
}

function flightKeyframes(metrics: BubbleMetrics, seed: number): Keyframe[] {
  const random = seeded(seed + 3.1);
  const direction = random() < 0.5 ? -1 : 1;
  const endX =
    direction * (34 + random() * 92) * (0.5 + metrics.distance / 620);
  const endY = -metrics.distance;
  const controlOneX = endX * 0.08 + (random() - 0.5) * metrics.distance * 0.26;
  const controlOneY = -metrics.distance * 0.28;
  const controlTwoX = endX * 0.76 + (random() - 0.5) * metrics.distance * 0.3;
  const controlTwoY = -metrics.distance * 0.66;
  const wobble = (random() - 0.5) * 9;
  const turn = (random() - 0.5) * 13;
  const offsets = [0, 0.08, 0.2, 0.36, 0.54, 0.72, 0.88, 1];

  return offsets.map((offset) => {
    const inverse = 1 - offset;
    const x =
      3 * inverse * inverse * offset * controlOneX +
      3 * inverse * offset * offset * controlTwoX +
      offset * offset * offset * endX +
      Math.sin(offset * Math.PI * 2.4) * wobble * (1 - offset);
    const y =
      3 * inverse * inverse * offset * controlOneY +
      3 * inverse * offset * offset * controlTwoY +
      offset * offset * offset * endY;
    const rotate =
      Math.sin(offset * Math.PI * 1.8) * turn * (1 - offset * 0.35);
    const scale =
      offset === 0 ? 0.42 : offset === 0.08 ? 1.06 : offset === 0.2 ? 0.97 : 1;

    return {
      offset,
      opacity: offset === 0 ? 0 : 1,
      transform: `translate(-50%, -50%) translate3d(${x}px, ${y}px, 0) rotate(${rotate}deg) scale(${scale})`,
    };
  });
}

export function ChatFlightLayer({
  flights,
  onLand,
  onDone,
}: {
  flights: ChatFlight[];
  onLand: (id: string) => void;
  onDone: (id: string) => void;
}) {
  return (
    <div className="chat-flight-layer" aria-hidden="true">
      {flights.map((flight) => (
        <ChatFlightBubble
          key={flight.id}
          flight={flight}
          onLand={onLand}
          onDone={onDone}
        />
      ))}
    </div>
  );
}

function ChatFlightBubble({
  flight,
  onLand,
  onDone,
}: {
  flight: ChatFlight;
  onLand: (id: string) => void;
  onDone: (id: string) => void;
}) {
  const bubble = useRef<HTMLDivElement>(null);
  const [burst, setBurst] = useState(false);
  const [popEffect, setPopEffect] = useState<BubblePop | null>(null);
  const metrics = useMemo(
    () => bubbleMetrics(flight.text, flight.seed),
    [flight.seed, flight.text],
  );
  const preview = useMemo(() => previewText(flight.text), [flight.text]);

  useLayoutEffect(() => {
    const element = bubble.current;
    if (!element) return;
    const reduced = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;

    if (reduced) {
      const animation = element.animate(
        [
          {
            opacity: 0,
            transform:
              'translate(-50%, -50%) translate3d(0, 6px, 0) scale(0.94)',
          },
          {
            offset: 0.18,
            opacity: 1,
            transform:
              'translate(-50%, -50%) translate3d(0, -18px, 0) scale(1)',
          },
          {
            offset: 0.72,
            opacity: 1,
            transform:
              'translate(-50%, -50%) translate3d(0, -26px, 0) scale(1)',
          },
          {
            opacity: 0,
            transform:
              'translate(-50%, -50%) translate3d(0, -36px, 0) scale(0.98)',
          },
        ],
        { duration: 1700, easing: 'ease-out', fill: 'forwards' },
      );
      animation.onfinish = () => onDone(flight.id);
      return () => animation.cancel();
    }

    const animation = element.animate(flightKeyframes(metrics, flight.seed), {
      duration: metrics.duration,
      easing: 'linear',
      fill: 'forwards',
    });
    animation.onfinish = () => {
      setPopEffect(makeBubblePop(element));
      setBurst(true);
      onLand(flight.id);
    };
    return () => animation.cancel();
  }, [flight.id, flight.seed, metrics, onDone, onLand]);

  useEffect(() => {
    if (!burst) return;
    const timer = window.setTimeout(
      () => onDone(flight.id),
      popEffect?.duration ?? 100,
    );
    return () => window.clearTimeout(timer);
  }, [burst, flight.id, onDone, popEffect]);

  return (
    <UserMessageBubble
      ref={bubble}
      className={`chat-flight-bubble${burst ? ' is-bursting' : ''}`}
      style={{
        left: flight.origin.x,
        top: flight.origin.y,
        maxWidth: metrics.width,
      }}
    >
      <div className="chat-flight-content">
        <span className="chat-flight-text">{preview}</span>
      </div>
      {burst && popEffect && <BubblePopEffect pop={popEffect} />}
    </UserMessageBubble>
  );
}

export function ChatReplyLayer({
  reply,
  onDismiss,
  onJump,
  onAnswer,
  sending,
  disabled,
  error,
}: {
  reply: ChatReply | null;
  onDismiss: () => void;
  onAnswer: (text: string, option?: string) => Promise<void>;
  sending: boolean;
  disabled: boolean;
  error?: string | undefined;
  onJump: (documentId: string, section?: string | undefined) => void;
}) {
  if (!reply) return null;
  return createPortal(
    <div className="chat-reply-layer">
      <ChatReplyBubble
        key={reply.id}
        reply={reply}
        onDismiss={onDismiss}
        onJump={onJump}
        onAnswer={onAnswer}
        sending={sending}
        disabled={disabled}
        error={error}
      />
    </div>,
    document.querySelector('.app') ?? document.body,
  );
}

function ChatReplyBubble({
  reply,
  onDismiss,
  onJump,
  onAnswer,
  sending,
  disabled,
  error,
}: {
  reply: ChatReply;
  onDismiss: () => void;
  onAnswer: (text: string, option?: string) => Promise<void>;
  sending: boolean;
  disabled: boolean;
  error?: string | undefined;
  onJump: (documentId: string, section?: string | undefined) => void;
}) {
  const bubble = useRef<HTMLElement>(null);
  const [answer, setAnswer] = useState('');
  const waiting = reply.status === 'waiting';
  const content = waiting ? questionContent(reply) : { text: reply.text };
  const [burst, setBurst] = useState(false);
  const [popEffect, setPopEffect] = useState<BubblePop | null>(null);
  const seed = useMemo(() => replySeed(reply.id), [reply.id]);
  const side = seed < 0.5 ? 'left' : 'right';

  useLayoutEffect(() => {
    const element = bubble.current;
    if (!element) return;
    const docPane = document.querySelector<HTMLElement>('.document-pane');
    const reduced = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;
    let animation: Animation | undefined;
    let first = true;

    function place() {
      if (!element || element.classList.contains('is-bursting')) return;
      const paneBox = docPane?.getBoundingClientRect();
      const box = paneBox?.width
        ? paneBox
        : document
            .querySelector<HTMLElement>('.workspace-center')
            ?.getBoundingClientRect();
      if (!box?.width) return;
      element.style.maxWidth = `${Math.max(160, Math.min(reply.status === 'waiting' ? 320 : 252, box.width - 16))}px`;
      element.style.maxHeight = `${Math.max(120, Math.min(window.innerHeight * 0.62, box.height - 24))}px`;
      const article = docPane
        ?.querySelector<HTMLElement>('.document-article')
        ?.getBoundingClientRect();
      const text = docPane
        ?.querySelector<HTMLElement>('.doc-body')
        ?.getBoundingClientRect();
      const half = element.offsetWidth / 2;
      const height = element.offsetHeight;
      const margin = 8;
      const minX = box.left + margin + half;
      const maxX = Math.max(minX, box.right - margin - half);
      const articleLeft = article?.width
        ? article.left
        : box.left + box.width * 0.2;
      const articleRight = article?.width
        ? article.right
        : box.right - box.width * 0.2;
      const textLeft = text?.width ? text.left : articleLeft;
      const textRight = text?.width ? text.right : articleRight;
      const desired =
        side === 'left' ? textLeft - 14 - half : textRight + 14 + half;
      const x = Math.min(maxX, Math.max(minX, desired));
      const random = seeded(seed + 11.3);
      const topInset = Math.min(
        96,
        Math.max(margin, box.height - height - margin),
      );
      const minY = box.top + topInset + height / 2;
      const maxY = Math.max(minY, box.bottom - height / 2 - margin);
      const y = Math.min(
        maxY,
        Math.max(minY, box.top + box.height * (0.3 + random() * 0.18)),
      );

      element.style.left = `${Math.round(x)}px`;
      element.style.top = `${Math.round(y)}px`;
      element.style.visibility = 'visible';
      if (!first) return;
      first = false;
      if (!reply.animate) return;

      if (reduced) {
        animation = element.animate(
          [
            {
              opacity: 0,
              transform:
                'translate(-50%, -50%) translate3d(0, -10px, 0) scale(0.97)',
            },
            { opacity: 1, transform: 'translate(-50%, -50%)' },
          ],
          { duration: 240, easing: 'ease-out', fill: 'forwards' },
        );
        return;
      }

      const startX = x + (side === 'left' ? 70 : -70);
      const startY = box.top - height / 2 - 22;
      const dx = startX - x;
      const dy = startY - y;
      const sway = 1.3 + random() * 1.3;
      const wobble = 24 + random() * 36;
      const phase = random() * Math.PI * 2;
      const tilt = 2 + random() * 2.6;
      const duration = Math.round(
        2200 + Math.min(800, Math.abs(dy) * 1.5) + random() * 350,
      );
      const steps = 16;
      const easeInOutSine = (value: number) =>
        -(Math.cos(Math.PI * value) - 1) / 2;
      const frames: Keyframe[] = [];
      for (let index = 0; index <= steps; index += 1) {
        const progress = index / steps;
        const descent =
          progress < 0.74
            ? easeInOutSine(progress / 0.74) * 0.86
            : 0.86 + (1 - (1 - (progress - 0.74) / 0.26) ** 2) * 0.14;
        const drift =
          dx * (1 - progress) +
          wobble *
            (1 - progress) *
            (Math.sin(progress * Math.PI * sway + phase) - Math.sin(phase)) +
          wobble *
            0.35 *
            (1 - progress) *
            (Math.sin(progress * Math.PI * sway * 2.3 + phase * 1.7) -
              Math.sin(phase * 1.7));
        const lift =
          dy * (1 - descent) +
          Math.sin(progress * Math.PI * 3 + phase) * 3.2 * (1 - progress);
        const rotate =
          Math.sin(progress * Math.PI * (1.1 + sway * 0.4) + phase) *
          tilt *
          (1 - progress);
        const scale =
          0.9 +
          0.1 * Math.min(1, progress * 2.4) +
          Math.sin(progress * Math.PI * 2 + phase) * 0.01 * (1 - progress);
        frames.push({
          offset: progress,
          opacity: Math.min(1, progress / 0.07),
          transform: `translate(-50%, -50%) translate3d(${drift}px, ${lift}px, 0) rotate(${rotate}deg) scale(${scale})`,
        });
      }
      animation = element.animate(frames, {
        duration,
        easing: 'linear',
        fill: 'forwards',
      });
    }

    place();
    window.addEventListener('resize', place);
    const observer = docPane ? new ResizeObserver(place) : null;
    if (docPane) {
      observer?.observe(docPane);
      observer?.observe(element);
    }
    return () => {
      window.removeEventListener('resize', place);
      observer?.disconnect();
      animation?.cancel();
    };
  }, [reply.animate, reply.status, seed, side]);

  useEffect(() => {
    if (!burst) return;
    const timer = window.setTimeout(onDismiss, popEffect?.duration ?? 100);
    return () => window.clearTimeout(timer);
  }, [burst, onDismiss, popEffect]);

  const pop = useCallback(
    (point?: { x: number; y: number }) => {
      if (burst) return;
      const element = bubble.current;
      if (element) {
        // A reply can be popped before its entrance animation has finished.
        for (const animation of element.getAnimations()) animation.pause();
        if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches)
          setPopEffect(
            makeBubblePop(element, point && bubbleLocalPoint(element, point)),
          );
      }
      setBurst(true);
    },
    [burst],
  );

  function handleClick(event: MouseEvent<HTMLElement>) {
    if (
      (event.target as HTMLElement).closest(
        'a, button, input, textarea, .chat-question-custom',
      )
    )
      return;
    pop(event.detail > 0 ? { x: event.clientX, y: event.clientY } : undefined);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.target !== bubble.current) return;
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    pop();
  }

  return (
    <article
      ref={bubble}
      className={`chat-reply-bubble${waiting ? ' is-question' : ''}${burst ? ' is-bursting' : ''}`}
      data-restored={!reply.animate}
      aria-label="AI 最新回复"
      aria-live="polite"
      onClick={handleClick}
      onKeyDown={handleKeyDown}
    >
      <div className="chat-reply-content" inert={burst}>
        {reply.status === 'failed' && (
          <p className="chat-reply-failure" role="status">
            上轮未完成
          </p>
        )}
        <div className="chat-reply-body">
          <Markdown text={content.text} />
          {waiting && content.question?.prompt && (
            <p className="chat-question-prompt">{content.question.prompt}</p>
          )}
          {reply.links?.map((link) => (
            <button
              type="button"
              className="chat-attachment"
              key={`${link.documentId}-${link.title}`}
              onClick={(event) => {
                event.stopPropagation();
                onJump(link.documentId, link.heading);
                if (!waiting) pop();
              }}
            >
              <FileText size={13} aria-hidden="true" />
              <span>{link.title}</span>
              <ArrowRight size={12} aria-hidden="true" />
            </button>
          ))}
          {waiting && (
            <form
              className="chat-question-actions"
              onSubmit={(event) => {
                event.preventDefault();
                if (answer.trim() && !sending && !disabled)
                  void onAnswer(answer.trim());
              }}
            >
              {content.question?.options.map((option) => (
                <button
                  key={option}
                  type="button"
                  className="chat-attachment chat-question-option"
                  disabled={sending || disabled}
                  onClick={() => void onAnswer(option, option)}
                >
                  {option}
                </button>
              ))}
              <div className="chat-question-custom">
                <Input
                  aria-label="回答这个问题"
                  placeholder="其他回答或补充说明…"
                  className="chat-question-input ui-input--borderless"
                  value={answer}
                  maxLength={20000}
                  disabled={sending || disabled}
                  onChange={(event) => setAnswer(event.currentTarget.value)}
                  onKeyDown={(event) => {
                    if (
                      event.key === 'Enter' &&
                      (event.nativeEvent.isComposing || event.keyCode === 229)
                    )
                      event.preventDefault();
                  }}
                />
                <IconButton
                  className="chat-question-submit"
                  label={sending ? '正在提交回答' : '提交回答'}
                  type="submit"
                  disabled={sending || disabled || !answer.trim()}
                >
                  {sending ? (
                    <LoaderCircle
                      size={15}
                      className="chat-question-spinner"
                      aria-hidden="true"
                    />
                  ) : (
                    <ArrowUp size={15} aria-hidden="true" />
                  )}
                </IconButton>
              </div>
              {error && (
                <p className="inline-error" role="alert">
                  {error}
                </p>
              )}
            </form>
          )}
        </div>
      </div>
      {burst && popEffect && <BubblePopEffect pop={popEffect} />}
    </article>
  );
}
