import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import './AppFrame.css';

const SIDEBAR_DEFAULT_RATIO = 0.18;
const SIDEBAR_DEFAULT_MAX = 280;
const SIDEBAR_MIN = 208;
const SIDEBAR_MAX = 420;
const RIGHTBAR_DEFAULT_RATIO = 0.36;
const RIGHTBAR_DEFAULT_MAX = 480;
const RIGHTBAR_MIN = 220;
const RIGHTBAR_MAX_RATIO = 0.7;
const CENTER_MIN = 360;
const KEYBOARD_STEP = 16;

interface DshAppFrameProps {
  sidebar: ReactNode;
  children: ReactNode;
  rightbar?: ReactNode;
  rightbarOpen?: boolean;
  sidebarOpen?: boolean;
  sidebarResizeLabel?: string;
  rightbarResizeLabel?: string;
  className?: string;
}

type Panel = 'sidebar' | 'rightbar';

interface PanelBounds {
  min: number;
  max: number;
  width: number;
}

interface DragOrigin {
  x: number;
  width: number;
  pointerId: number;
  side: Panel;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function DshAppFrame({
  sidebar,
  children,
  rightbar,
  rightbarOpen = rightbar !== undefined,
  sidebarOpen = true,
  sidebarResizeLabel = '调整项目侧栏宽度',
  rightbarResizeLabel = '调整右侧面板宽度',
  className,
}: DshAppFrameProps) {
  const sidebarId = useId();
  const rightbarId = useId();
  const viewportRef = useRef<HTMLDivElement>(null);
  const [viewportWidth, setViewportWidth] = useState(0);
  const [preferredWidths, setPreferredWidths] = useState<
    Partial<Record<Panel, number>>
  >({});
  const [dragging, setDragging] = useState<Panel | null>(null);
  const dragOrigin = useRef<DragOrigin | null>(null);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const measure = () => setViewportWidth(viewport.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, []);

  const showRightbar = rightbar !== undefined && rightbarOpen;
  const minWidth =
    CENTER_MIN +
    (sidebarOpen ? SIDEBAR_MIN : 0) +
    (showRightbar ? RIGHTBAR_MIN : 0);
  const frameWidth = Math.max(viewportWidth, minWidth);
  const sidebarMax = Math.min(
    SIDEBAR_MAX,
    frameWidth - CENTER_MIN - (showRightbar ? RIGHTBAR_MIN : 0),
  );
  const sidebarWidth = sidebarOpen
    ? clamp(
        preferredWidths.sidebar ??
          Math.min(frameWidth * SIDEBAR_DEFAULT_RATIO, SIDEBAR_DEFAULT_MAX),
        SIDEBAR_MIN,
        sidebarMax,
      )
    : 0;
  const rightbarMax = Math.min(
    Math.floor(frameWidth * RIGHTBAR_MAX_RATIO),
    frameWidth - CENTER_MIN - sidebarWidth,
  );
  const rightbarWidth = showRightbar
    ? clamp(
        preferredWidths.rightbar ??
          Math.min(
            (frameWidth - sidebarWidth) * RIGHTBAR_DEFAULT_RATIO,
            RIGHTBAR_DEFAULT_MAX,
          ),
        RIGHTBAR_MIN,
        rightbarMax,
      )
    : 0;
  const bounds: Record<Panel, PanelBounds> = {
    sidebar: { min: SIDEBAR_MIN, max: sidebarMax, width: sidebarWidth },
    rightbar: { min: RIGHTBAR_MIN, max: rightbarMax, width: rightbarWidth },
  };
  const frameStyle = {
    minWidth,
    gridTemplateColumns: `${sidebarWidth}px minmax(0, 1fr) ${rightbarWidth}px`,
    '--dsh-frame-sidebar-width': `${sidebarWidth}px`,
    '--dsh-frame-rightbar-width': `${rightbarWidth}px`,
  } as CSSProperties;

  function startDrag(side: Panel, event: PointerEvent<HTMLElement>) {
    if (event.button !== 0 || dragOrigin.current) return;
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    dragOrigin.current = {
      x: event.clientX,
      width: bounds[side].width,
      pointerId: event.pointerId,
      side,
    };
    setDragging(side);
  }

  function moveDrag(event: PointerEvent<HTMLElement>) {
    const origin = dragOrigin.current;
    if (!origin || event.pointerId !== origin.pointerId) return;
    const { side, x, width } = origin;
    const { min, max } = bounds[side];
    const direction = side === 'sidebar' ? 1 : -1;
    const nextWidth = clamp(width + direction * (event.clientX - x), min, max);
    setPreferredWidths((current) =>
      current[side] === nextWidth ? current : { ...current, [side]: nextWidth },
    );
  }

  function endDrag(event: PointerEvent<HTMLElement>) {
    if (dragOrigin.current?.pointerId !== event.pointerId) return;
    dragOrigin.current = null;
    setDragging(null);
  }

  function resizeByKeyboard(side: Panel, event: KeyboardEvent<HTMLElement>) {
    const { key } = event;
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key)) return;
    event.preventDefault();
    const { min, max, width } = bounds[side];
    setPreferredWidths((current) => {
      const renderedWidth = clamp(current[side] ?? width, min, max);
      const direction =
        (key === 'ArrowRight') === (side === 'sidebar') ? 1 : -1;
      const nextWidth =
        key === 'Home'
          ? min
          : key === 'End'
            ? max
            : clamp(renderedWidth + direction * KEYBOARD_STEP, min, max);
      return renderedWidth === nextWidth
        ? current
        : { ...current, [side]: nextWidth };
    });
  }

  function renderSeparator(side: Panel, label: string, controls: string) {
    const { min, max, width } = bounds[side];
    if (max <= min) return null;
    return (
      <hr
        className={`dsh-app-frame__handle dsh-app-frame__handle--${side}`}
        aria-label={label}
        aria-controls={controls}
        aria-orientation="vertical"
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={width}
        aria-valuetext={`${width} 像素`}
        data-dragging={dragging === side || undefined}
        tabIndex={0}
        onPointerDown={(event) => startDrag(side, event)}
        onPointerMove={moveDrag}
        onPointerUp={(event) => {
          if (event.clientX !== dragOrigin.current?.x) moveDrag(event);
          endDrag(event);
        }}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
        onKeyDown={(event) => resizeByKeyboard(side, event)}
      />
    );
  }

  return (
    <div ref={viewportRef} className="dsh-app-frame-viewport">
      <div
        className={['dsh-app-frame', className].filter(Boolean).join(' ')}
        style={frameStyle}
        data-sidebar-collapsed={!sidebarOpen || undefined}
        data-rightbar-collapsed={!showRightbar || undefined}
        data-dragging={dragging ? true : undefined}
      >
        <div
          id={sidebarId}
          className="dsh-app-frame__sidebar"
          inert={!sidebarOpen}
        >
          {sidebar}
        </div>
        {sidebarOpen
          ? renderSeparator('sidebar', sidebarResizeLabel, sidebarId)
          : null}
        <div className="dsh-app-frame__main">{children}</div>
        {showRightbar
          ? renderSeparator('rightbar', rightbarResizeLabel, rightbarId)
          : null}
        {rightbar !== undefined ? (
          <div
            id={rightbarId}
            className="dsh-app-frame__rightbar"
            inert={!showRightbar}
          >
            {rightbar}
          </div>
        ) : null}
      </div>
    </div>
  );
}
