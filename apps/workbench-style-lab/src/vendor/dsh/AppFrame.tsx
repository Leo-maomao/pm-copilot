/**
 * DSH AppFrame geometry adapted for the style lab.
 *
 * Source: DeepSeek Harness packages/client/ui-layout/src/client/AppFrame.tsx
 * at commit da0d9842537f4ce472691d53ad9467eaa5a0b0a8. This keeps the source
 * frame's three-column track model and pointer/keyboard resizing while using
 * ordinary React children instead of DSH slots, stores, and platform hooks.
 */

import type {
  CSSProperties,
  KeyboardEvent,
  PointerEvent,
  ReactNode,
} from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import './AppFrame.css';

const SIDEBAR_DEFAULT = 280;
const SIDEBAR_MIN = 240;
const SIDEBAR_MAX = 420;
const RIGHTBAR_DEFAULT_RATIO = 0.45;
const RIGHTBAR_MIN = 220;
const RIGHTBAR_MAX_RATIO = 0.7;
const CENTER_MIN = 320;
const NARROW_BREAKPOINT = 820;

interface DshAppFrameProps {
  /** Sidebar content, such as project navigation. */
  sidebar: ReactNode;
  /** Main work area. */
  children: ReactNode;
  /** Optional right-side work area. */
  rightbar?: ReactNode;
  /** Whether the right-side work area reserves a column. Defaults to true when supplied. */
  rightbarOpen?: boolean;
  /** Allow the caller's sidebar toggle to collapse the column. */
  sidebarOpen?: boolean;
  /** Accessible names for the two resize handles. */
  sidebarResizeLabel?: string;
  rightbarResizeLabel?: string;
  className?: string;
}

interface FrameWidths {
  sidebar: number;
  rightbar: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

/**
 * Source-adapted DSH three-column frame with independently resizable sidebar
 * and right panel. The frame owns geometry only. Callers own panel contents,
 * panel visibility controls, persistence, and application behavior.
 */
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
  const frameRef = useRef<HTMLDivElement>(null);
  const [viewportWidth, setViewportWidth] = useState(0);
  const [widths, setWidths] = useState<FrameWidths>({
    sidebar: SIDEBAR_DEFAULT,
    rightbar: 0,
  });
  const [dragging, setDragging] = useState(false);
  const dragOrigin = useRef({
    x: 0,
    width: 0,
    side: 'sidebar' as 'sidebar' | 'rightbar',
  });

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setViewportWidth(entry.contentRect.width);
    });
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  const sidebarCollapsed =
    !sidebarOpen || (viewportWidth > 0 && viewportWidth < NARROW_BREAKPOINT);
  const preferredRightbar =
    widths.rightbar || Math.round(viewportWidth * RIGHTBAR_DEFAULT_RATIO);
  const rightbarMax = Math.min(
    viewportWidth * RIGHTBAR_MAX_RATIO,
    viewportWidth - CENTER_MIN - (sidebarCollapsed ? 0 : widths.sidebar),
  );
  const showRightbar =
    Boolean(rightbar) && rightbarOpen && rightbarMax >= RIGHTBAR_MIN;
  const rightbarWidth = showRightbar
    ? clamp(preferredRightbar, RIGHTBAR_MIN, rightbarMax)
    : 0;
  const sidebarWidth = sidebarCollapsed ? 0 : widths.sidebar;
  const frameStyle = {
    gridTemplateColumns: `${sidebarWidth}px minmax(0, 1fr) ${rightbarWidth}px`,
    '--dsh-frame-sidebar-width': `${sidebarWidth}px`,
    '--dsh-frame-rightbar-width': `${rightbarWidth}px`,
  } as CSSProperties;

  const startDrag = useCallback(
    (side: 'sidebar' | 'rightbar', event: PointerEvent<HTMLElement>) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      dragOrigin.current = {
        x: event.clientX,
        width: side === 'sidebar' ? sidebarWidth : rightbarWidth,
        side,
      };
      setDragging(true);
    },
    [rightbarWidth, sidebarWidth],
  );

  const moveDrag = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      if (!dragging) return;
      const { x, width, side } = dragOrigin.current;
      const delta = event.clientX - x;
      if (side === 'sidebar') {
        setWidths((current) => ({
          ...current,
          sidebar: clamp(width + delta, SIDEBAR_MIN, SIDEBAR_MAX),
        }));
        return;
      }
      const max = Math.min(
        viewportWidth * RIGHTBAR_MAX_RATIO,
        viewportWidth - CENTER_MIN - sidebarWidth,
      );
      setWidths((current) => ({
        ...current,
        rightbar: clamp(width - delta, RIGHTBAR_MIN, max),
      }));
    },
    [dragging, sidebarWidth, viewportWidth],
  );

  const endDrag = useCallback(() => setDragging(false), []);

  const resizeByKeyboard = useCallback(
    (side: 'sidebar' | 'rightbar', event: KeyboardEvent<HTMLElement>) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      const direction = event.key === 'ArrowRight' ? 1 : -1;
      if (side === 'sidebar') {
        setWidths((current) => ({
          ...current,
          sidebar: clamp(
            current.sidebar + direction * 16,
            SIDEBAR_MIN,
            SIDEBAR_MAX,
          ),
        }));
        return;
      }
      const max = Math.min(
        viewportWidth * RIGHTBAR_MAX_RATIO,
        viewportWidth - CENTER_MIN - sidebarWidth,
      );
      setWidths((current) => ({
        ...current,
        rightbar: clamp(
          (current.rightbar || rightbarWidth) - direction * 16,
          RIGHTBAR_MIN,
          max,
        ),
      }));
    },
    [rightbarWidth, sidebarWidth, viewportWidth],
  );

  return (
    <div
      ref={frameRef}
      className={['dsh-app-frame', className].filter(Boolean).join(' ')}
      style={frameStyle}
      data-sidebar-collapsed={sidebarCollapsed || undefined}
      data-rightbar-collapsed={!showRightbar || undefined}
      data-dragging={dragging || undefined}
    >
      <div className="dsh-app-frame__sidebar" inert={sidebarCollapsed}>
        {sidebar}
      </div>
      <div className="dsh-app-frame__main">{children}</div>
      {rightbar ? (
        <div className="dsh-app-frame__rightbar" inert={!showRightbar}>
          {rightbar}
        </div>
      ) : null}
      {!sidebarCollapsed ? (
        <hr
          className="dsh-app-frame__handle dsh-app-frame__handle--sidebar"
          aria-label={sidebarResizeLabel}
          aria-orientation="vertical"
          aria-valuemin={SIDEBAR_MIN}
          aria-valuemax={SIDEBAR_MAX}
          aria-valuenow={sidebarWidth}
          tabIndex={0}
          onPointerDown={(event) => startDrag('sidebar', event)}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onLostPointerCapture={endDrag}
          onKeyDown={(event) => resizeByKeyboard('sidebar', event)}
        />
      ) : null}
      {showRightbar ? (
        <hr
          className="dsh-app-frame__handle dsh-app-frame__handle--rightbar"
          aria-label={rightbarResizeLabel}
          aria-orientation="vertical"
          aria-valuemin={RIGHTBAR_MIN}
          aria-valuemax={Math.floor(rightbarMax)}
          aria-valuenow={rightbarWidth}
          tabIndex={0}
          onPointerDown={(event) => startDrag('rightbar', event)}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onLostPointerCapture={endDrag}
          onKeyDown={(event) => resizeByKeyboard('rightbar', event)}
        />
      ) : null}
    </div>
  );
}
