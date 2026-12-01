import { Minus, Plus, X } from 'lucide-react';
import {
  type PointerEvent,
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
} from 'react';
import type { PreviewImage } from './manager-types.js';
import { useModalDialog } from './use-modal-dialog.js';

const maxZoom = 8;
const zoomStep = 1.25;
const fitView = { scale: 1, x: 0, y: 0 };
const panKeys: Readonly<Record<string, { x: number; y: number }>> = {
  ArrowDown: { x: 0, y: -48 },
  ArrowLeft: { x: 48, y: 0 },
  ArrowRight: { x: -48, y: 0 },
  ArrowUp: { x: 0, y: 48 },
};

type View = typeof fitView;
type Size = { width: number; height: number };
type Bounds = { viewport: Size; image: Size };

function constrainView(view: View, { viewport, image }: Bounds): View {
  const maxX = Math.max(0, (image.width * view.scale - viewport.width) / 2);
  const maxY = Math.max(0, (image.height * view.scale - viewport.height) / 2);
  return {
    scale: view.scale,
    x: Math.max(-maxX, Math.min(maxX, view.x)),
    y: Math.max(-maxY, Math.min(maxY, view.y)),
  };
}

function ImagePreviewCanvas({ image }: { image: PreviewImage }) {
  const viewportRef = useRef<HTMLElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const instructionsId = useId();
  const [bounds, setBounds] = useState<Bounds>();
  const [view, setView] = useState(fitView);
  const [dragging, setDragging] = useState(false);
  const [failed, setFailed] = useState(false);

  const measure = useCallback(() => {
    const viewport = viewportRef.current;
    const image = imageRef.current;
    if (!viewport || !image?.naturalWidth || !image.naturalHeight) return;
    const { clientWidth: width, clientHeight: height } = viewport;
    const fit = Math.min(
      width / image.naturalWidth,
      height / image.naturalHeight,
    );
    const next = {
      viewport: { width, height },
      image: {
        width: image.naturalWidth * fit,
        height: image.naturalHeight * fit,
      },
    };
    setBounds(next);
    setView((current) => constrainView(current, next));
  }, []);

  function zoom(factor: number, anchor = { x: 0, y: 0 }) {
    if (!bounds) return;
    setView((current) => {
      const scale = Math.max(1, Math.min(maxZoom, current.scale * factor));
      if (scale === 1) return fitView;
      if (scale === current.scale) return current;
      const ratio = scale / current.scale;
      return constrainView(
        {
          scale,
          x: anchor.x + (current.x - anchor.x) * ratio,
          y: anchor.y + (current.y - anchor.y) * ratio,
        },
        bounds,
      );
    });
  }

  const handleWheel = useEffectEvent(
    (event: WheelEvent, viewport: HTMLElement) => {
      if (event.ctrlKey || !bounds) return;
      const mode = event.deltaMode;
      const delta =
        event.deltaY *
        (mode === 1 ? 16 : mode === 2 ? bounds.viewport.height : 1);
      if (!delta) return;
      event.preventDefault();
      const { left, top, width, height } = viewport.getBoundingClientRect();
      zoom(Math.exp(-0.002 * delta), {
        x: event.clientX - left - width / 2,
        y: event.clientY - top - height / 2,
      });
    },
  );

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const resize = new ResizeObserver(measure);
    resize.observe(viewport);

    // React's delegated wheel listener is passive; only the preview consumes the wheel.
    const onWheel = (event: WheelEvent) => handleWheel(event, viewport);
    viewport.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      resize.disconnect();
      viewport.removeEventListener('wheel', onWheel);
    };
  }, [measure]);

  const canPan = Boolean(
    bounds &&
      (bounds.image.width * view.scale - bounds.viewport.width > 0.5 ||
        bounds.image.height * view.scale - bounds.viewport.height > 0.5),
  );

  function pan(x: number, y: number) {
    if (!bounds) return;
    setView((current) =>
      constrainView({ ...current, x: current.x + x, y: current.y + y }, bounds),
    );
  }

  function handlePointerDown(event: PointerEvent<HTMLElement>) {
    if (
      !canPan ||
      !event.isPrimary ||
      event.button !== 0 ||
      event.target !== imageRef.current
    ) {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    setDragging(true);
  }

  function handlePointerMove(event: PointerEvent<HTMLElement>) {
    const start = drag.current;
    if (start?.id !== event.pointerId) return;
    pan(event.clientX - start.x, event.clientY - start.y);
    drag.current = { id: start.id, x: event.clientX, y: event.clientY };
  }

  return (
    <>
      <section
        aria-describedby={instructionsId}
        aria-label="图示查看区域"
        className="image-preview-viewport"
        data-pan={dragging ? 'dragging' : canPan ? 'available' : undefined}
        onKeyDown={(event) => {
          const direction = panKeys[event.key];
          if (
            !canPan ||
            !direction ||
            event.altKey ||
            event.ctrlKey ||
            event.metaKey
          )
            return;
          event.preventDefault();
          pan(direction.x, direction.y);
        }}
        onLostPointerCapture={(event) => {
          if (drag.current?.id !== event.pointerId) return;
          drag.current = null;
          setDragging(false);
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        ref={viewportRef}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: The viewport supports arrow-key panning.
        tabIndex={0}
      >
        {failed ? (
          <p role="alert">图示加载失败</p>
        ) : (
          <img
            alt={image.alt}
            draggable={false}
            hidden={!bounds}
            onError={() => setFailed(true)}
            onLoad={measure}
            ref={imageRef}
            src={image.src}
            style={{
              ...bounds?.image,
              transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
            }}
          />
        )}
      </section>
      <footer className="image-preview-footer">
        <fieldset aria-label="图示缩放" className="image-preview-controls">
          <button
            aria-label="缩小"
            disabled={!bounds || view.scale <= 1}
            onClick={() => zoom(1 / zoomStep)}
            title="缩小"
            type="button"
          >
            <Minus aria-hidden="true" size={18} />
          </button>
          <output>{Math.round(view.scale * 100)}%</output>
          <button
            aria-label="放大"
            disabled={!bounds || view.scale >= maxZoom}
            onClick={() => zoom(zoomStep)}
            title="放大"
            type="button"
          >
            <Plus aria-hidden="true" size={18} />
          </button>
          <button
            className="image-preview-fit"
            disabled={!bounds}
            onClick={() => setView(fitView)}
            type="button"
          >
            适应窗口
          </button>
        </fieldset>
        <p id={instructionsId}>
          滚轮缩放，放大后拖动查看
          <span className="visually-hidden">，也可使用方向键移动图示</span>
        </p>
      </footer>
    </>
  );
}

export function ImagePreview({
  image,
  onClose,
}: {
  image: PreviewImage | undefined;
  onClose: () => void;
}): React.JSX.Element | null {
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const pointerDownTarget = useRef<EventTarget | null>(null);
  const isOpen = Boolean(image);
  const dialogRef = useModalDialog(isOpen);

  useEffect(() => {
    if (isOpen) closeButtonRef.current?.focus();
  }, [isOpen]);

  if (!image) return null;

  return (
    <dialog
      aria-label={`图示预览：${image.alt}`}
      className="image-preview"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        // A captured drag can produce a click on the viewport even if it began on the image.
        if (
          event.target === pointerDownTarget.current &&
          (event.target === event.currentTarget ||
            (event.target instanceof HTMLElement &&
              event.target.classList.contains('image-preview-viewport')))
        )
          onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }
      }}
      onPointerDownCapture={(event) => {
        if (event.isPrimary) pointerDownTarget.current = event.target;
      }}
      ref={dialogRef}
    >
      <button
        aria-label="关闭图示预览"
        className="image-preview-close"
        onClick={onClose}
        ref={closeButtonRef}
        type="button"
      >
        <X aria-hidden="true" size={20} />
      </button>
      <ImagePreviewCanvas image={image} key={image.src} />
    </dialog>
  );
}
