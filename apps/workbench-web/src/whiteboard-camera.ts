import { type Camera, clampZoom } from './whiteboard-view';
import { wheelMovement, wheelZoom } from './whiteboard-wheel';

const interactive =
  'button, input, select, textarea, a, [contenteditable], [data-board-text], [data-board-selectable]';
export function mountCamera(
  view: HTMLElement,
  world: HTMLElement,
  zoomField: HTMLInputElement,
  initial: Camera | undefined,
  save: (camera: Camera) => void,
) {
  let camera = initial ?? { x: 40, y: 86, zoom: 100 };
  const lifecycle = new AbortController();
  const { signal } = lifecycle;
  let dragging:
    | { id: number; x: number; y: number; origin: Camera; moved: boolean }
    | undefined;
  let space = false;
  let zoomModifierHeld = false;
  let pending = 0;
  let saved = camera;
  function paint() {
    const scale = camera.zoom / 100;
    world.style.transform = `translate(${camera.x}px, ${camera.y}px) scale(${scale})`;
    // Repeat the pattern independently from the world size.
    const step = Math.max(8, 24 * scale);
    view.style.backgroundSize = `${step}px ${step}px`;
    view.style.backgroundPosition = `${camera.x % step}px ${camera.y % step}px`;
  }
  function set(next: Camera) {
    camera = next;
    paint();
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(() => {
      saved = camera;
      save(camera);
    });
  }
  function zoom(value: number, x = innerWidth / 2, y = innerHeight / 2) {
    const level = clampZoom(value);
    const ratio = level / camera.zoom;
    set({
      x: x - (x - camera.x) * ratio,
      y: y - (y - camera.y) * ratio,
      zoom: level,
    });
    zoomField.value = String(level);
  }
  function fit(insetLeft = 0) {
    const width = world.offsetWidth;
    const height = world.offsetHeight;
    if (!width || !height) return;
    const available = Math.max(160, innerWidth - insetLeft);
    const level = clampZoom(
      Math.min(
        100,
        Math.floor(
          100 *
            Math.min((available - 64) / width, (innerHeight - 132) / height),
        ),
      ),
    );
    set({
      x: insetLeft + (available - (width * level) / 100) / 2,
      y: Math.max(70, (innerHeight - (height * level) / 100) / 2),
      zoom: level,
    });
    zoomField.value = String(level);
  }
  function end(event: PointerEvent) {
    if (dragging?.id !== event.pointerId) return;
    dragging = undefined;
    view.classList.remove('is-panning');
  }
  view.addEventListener(
    'pointerdown',
    (event) => {
      if (!event.isPrimary || dragging || !(event.target instanceof Element))
        return;
      if (event.button !== 0 && event.button !== 2) return;
      if (!space && event.button === 0 && event.target.closest(interactive))
        return;
      dragging = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        origin: camera,
        moved: false,
      };
      if (space) event.preventDefault();
    },
    { signal },
  );
  window.addEventListener(
    'pointermove',
    (event) => {
      if (dragging?.id !== event.pointerId) return;
      const dx = event.clientX - dragging.x;
      const dy = event.clientY - dragging.y;
      if (!dragging.moved) {
        if (Math.hypot(dx, dy) < 4) return;
        dragging.moved = true;
        view.setPointerCapture(event.pointerId);
        view.classList.add('is-panning');
      }
      set({ ...camera, x: dragging.origin.x + dx, y: dragging.origin.y + dy });
    },
    { signal },
  );
  window.addEventListener('pointerup', end, { signal });
  window.addEventListener('pointercancel', end, { signal });
  view.addEventListener('lostpointercapture', end, { signal });
  view.addEventListener(
    'contextmenu',
    (event) => {
      // Some platforms dispatch contextmenu on button-down, before the drag threshold.
      if (event.button === 2) event.preventDefault();
      else if (
        !(
          event.target instanceof Element &&
          event.target.closest('[data-board-text]')
        )
      )
        event.preventDefault();
    },
    { signal },
  );
  window.addEventListener(
    'wheel',
    (event) => {
      if (
        event.target instanceof Element &&
        event.target.closest('.whiteboard-library, .whiteboard-zoom')
      )
        return;
      const movement = wheelMovement(
        event,
        view.clientHeight,
        event.ctrlKey ||
          event.metaKey ||
          event.getModifierState('Control') ||
          event.getModifierState('Meta') ||
          zoomModifierHeld,
      );
      if (!movement.x && !movement.y && !movement.zoom) return;
      event.preventDefault();
      if (movement.zoom) {
        zoom(
          wheelZoom(camera.zoom, movement.zoom),
          event.clientX,
          event.clientY,
        );
      } else {
        set({ ...camera, x: camera.x + movement.x, y: camera.y + movement.y });
      }
    },
    { signal, passive: false, capture: true },
  );
  window.addEventListener(
    'keydown',
    (event) => {
      if (
        event.key === 'Control' ||
        event.key === 'Meta' ||
        event.code === 'ControlLeft' ||
        event.code === 'ControlRight' ||
        event.code === 'MetaLeft' ||
        event.code === 'MetaRight'
      )
        zoomModifierHeld = true;
    },
    { signal, capture: true },
  );
  window.addEventListener(
    'keyup',
    (event) => {
      if (
        event.key === 'Control' ||
        event.key === 'Meta' ||
        event.code === 'ControlLeft' ||
        event.code === 'ControlRight' ||
        event.code === 'MetaLeft' ||
        event.code === 'MetaRight'
      )
        zoomModifierHeld = false;
    },
    { signal, capture: true },
  );
  window.addEventListener(
    'blur',
    () => {
      zoomModifierHeld = false;
    },
    { signal },
  );
  function clearSpace() {
    space = false;
    view.classList.remove('is-hand');
  }
  window.addEventListener(
    'keydown',
    (event) => {
      if (
        event.key !== ' ' ||
        event.defaultPrevented ||
        (event.target instanceof Element &&
          event.target.closest(
            'input, textarea, select, button, a, [contenteditable]',
          ))
      )
        return;
      event.preventDefault();
      space = true;
      view.classList.add('is-hand');
    },
    { signal },
  );
  window.addEventListener(
    'keyup',
    (event) => {
      if (event.key === ' ') clearSpace();
    },
    { signal },
  );
  window.addEventListener('blur', clearSpace, { signal });
  window.addEventListener('pagehide', () => save(camera), { signal });
  view.addEventListener(
    'keydown',
    (event) => {
      if (event.target !== view) return;
      const moves: Record<string, number[]> = {
        ArrowLeft: [80, 0],
        ArrowRight: [-80, 0],
        ArrowUp: [0, 80],
        ArrowDown: [0, -80],
      };
      const delta = moves[event.key];
      if (delta)
        set({
          ...camera,
          x: camera.x + (delta[0] ?? 0),
          y: camera.y + (delta[1] ?? 0),
        });
      else if (event.key === '0') fit();
      else return;
      event.preventDefault();
    },
    { signal },
  );
  paint();
  zoomField.value = String(camera.zoom);
  return {
    fit,
    step: (dir: number) => zoom(camera.zoom + dir * 10),
    apply: () => {
      const raw = zoomField.value.trim().replace(/[%％]$/, '');
      if (/^\d+(?:\.\d+)?$/.test(raw) && Number.isFinite(Number(raw)))
        zoom(Number(raw));
      else zoomField.value = String(camera.zoom);
    },
    cancelInput: () => {
      zoomField.value = String(camera.zoom);
    },
    dispose: () => {
      lifecycle.abort();
      cancelAnimationFrame(pending);
      if (camera !== saved) save(camera);
      clearSpace();
      view.classList.remove('is-panning');
    },
  };
}
