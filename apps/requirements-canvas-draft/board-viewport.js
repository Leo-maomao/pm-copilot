// Keep the whiteboard camera independent of the requirement and its page layout.
globalThis.installBoardViewport = function installBoardViewport(
  viewport,
  world,
  { output, zoomIn, zoomOut, fit },
) {
  const minZoom = 25;
  const maxZoom = 200;
  const camera = { x: 0, y: 0, zoom: 100 };
  let spaceHeld = false;
  let drag = null;

  function paint() {
    const scale = camera.zoom / 100;
    world.style.transform = `translate(${camera.x}px, ${camera.y}px) scale(${scale})`;
    viewport.style.backgroundPosition = `${camera.x}px ${camera.y}px`;
    viewport.style.backgroundSize = `${24 * scale}px ${24 * scale}px`;
  }

  function setCamera(x, y, zoom = camera.zoom) {
    Object.assign(camera, { x, y, zoom });
    paint();
    if (output.value !== `${zoom}%`) output.value = `${zoom}%`;
    zoomIn.disabled = zoom === maxZoom;
    zoomOut.disabled = zoom === minZoom;
  }

  function zoomAt(
    value,
    x = viewport.clientWidth / 2,
    y = viewport.clientHeight / 2,
  ) {
    const zoom = Math.max(minZoom, Math.min(maxZoom, Math.round(value)));
    if (zoom === camera.zoom) return;
    const ratio = zoom / camera.zoom;
    setCamera(x - (x - camera.x) * ratio, y - (y - camera.y) * ratio, zoom);
  }

  function frameBoard(fitHeight) {
    const side = Math.min(38, Math.round(viewport.clientWidth * 0.03));
    const top = 78;
    const bottom = 56;
    const availableWidth = viewport.clientWidth - side * 2;
    const availableHeight = viewport.clientHeight - top - bottom;
    const zoom = Math.max(
      minZoom,
      Math.floor(
        100 *
          Math.min(
            1,
            availableWidth / world.offsetWidth,
            fitHeight ? availableHeight / world.offsetHeight : 1,
          ),
      ),
    );
    const width = (world.offsetWidth * zoom) / 100;
    const height = (world.offsetHeight * zoom) / 100;
    setCamera(
      Math.max(side, (viewport.clientWidth - width) / 2),
      fitHeight ? top + Math.max(0, (availableHeight - height) / 2) : top,
      zoom,
    );
  }

  viewport.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || drag || (event.button !== 0 && event.button !== 1))
      return;
    const freePan =
      spaceHeld || event.button === 1 || event.pointerType === 'touch';
    if (!freePan && event.target.closest('button, .rule-note')) return;
    if (event.button === 1) event.preventDefault();
    drag = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      startX: camera.x,
      startY: camera.y,
      moved: false,
    };
  });

  window.addEventListener('pointermove', (event) => {
    if (drag?.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved) {
      if (Math.hypot(dx, dy) < 4) return;
      drag.moved = true;
      viewport.setPointerCapture(event.pointerId);
      viewport.classList.add('is-panning');
      window.getSelection()?.removeAllRanges();
    }
    camera.x = drag.startX + dx;
    camera.y = drag.startY + dy;
    paint();
  });

  function endDrag(event) {
    if (drag?.id !== event.pointerId) return;
    drag = null;
    viewport.classList.remove('is-panning');
  }

  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);
  viewport.addEventListener('lostpointercapture', endDrag);

  viewport.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      const unit =
        event.deltaMode === 1
          ? 16
          : event.deltaMode === 2
            ? viewport.clientHeight
            : 1;
      if (event.ctrlKey || event.metaKey) {
        if (event.deltaY === 0) return;
        const rect = viewport.getBoundingClientRect();
        const delta = -event.deltaY * unit * 0.28;
        zoomAt(
          camera.zoom + Math.sign(delta) * Math.max(1, Math.abs(delta)),
          event.clientX - rect.left,
          event.clientY - rect.top,
        );
      } else {
        camera.x -=
          (event.shiftKey && event.deltaX === 0 ? event.deltaY : event.deltaX) *
          unit;
        camera.y -=
          (event.shiftKey && event.deltaX === 0 ? 0 : event.deltaY) * unit;
        paint();
      }
    },
    { passive: false },
  );

  function clearSpace() {
    spaceHeld = false;
    viewport.classList.remove('is-hand');
  }

  document.addEventListener('keydown', (event) => {
    if (event.key !== ' ' || document.querySelector('dialog[open]')) return;
    if (
      event.target.closest(
        'button, a, input, textarea, select, [contenteditable]',
      )
    )
      return;
    event.preventDefault();
    spaceHeld = true;
    viewport.classList.add('is-hand');
  });
  document.addEventListener('keyup', (event) => {
    if (event.key === ' ') clearSpace();
  });
  window.addEventListener('blur', clearSpace);

  viewport.addEventListener('keydown', (event) => {
    if (event.target !== viewport) return;
    const step = event.shiftKey ? 200 : 80;
    switch (event.key) {
      case 'ArrowLeft':
        camera.x += step;
        break;
      case 'ArrowRight':
        camera.x -= step;
        break;
      case 'ArrowUp':
        camera.y += step;
        break;
      case 'ArrowDown':
        camera.y -= step;
        break;
      case '+':
      case '=':
        zoomAt(camera.zoom + 10);
        break;
      case '-':
        zoomAt(camera.zoom - 10);
        break;
      case '0':
        frameBoard(true);
        break;
      default:
        return;
    }
    event.preventDefault();
    paint();
  });

  // When tabbing to an off-screen preview, move the camera rather than the document.
  viewport.addEventListener('focusin', (event) => {
    if (!event.target.matches('button:focus-visible')) return;
    const bounds = viewport.getBoundingClientRect();
    const target = event.target.getBoundingClientRect();
    const offset = (start, end, min, max) =>
      start < min ? min - start : end > max ? max - end : 0;
    camera.x += offset(
      target.left,
      target.right,
      bounds.left + 16,
      bounds.right - 16,
    );
    camera.y += offset(
      target.top,
      target.bottom,
      bounds.top + 64,
      bounds.bottom - 64,
    );
    paint();
  });

  zoomIn.addEventListener('click', () => zoomAt(camera.zoom + 10));
  zoomOut.addEventListener('click', () => zoomAt(camera.zoom - 10));
  fit.addEventListener('click', () => frameBoard(true));

  return { reset: () => frameBoard(false) };
};
