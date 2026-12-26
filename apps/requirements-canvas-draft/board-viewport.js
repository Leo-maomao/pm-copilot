// Keep the whiteboard camera independent of the requirement and its page layout.
globalThis.installBoardViewport = function installBoardViewport(
  viewport,
  world,
  { input, zoomIn, zoomOut, fit },
) {
  const minZoom = 10;
  const maxZoom = 500;
  const camera = { x: 0, y: 0, zoom: 100 };
  let activeZoom = 100;
  let spaceHeld = false;
  let drag = null;

  function paint() {
    const scale = camera.zoom / 100;
    world.style.transform = `translate(${camera.x}px, ${camera.y}px) scale(${scale})`;
    viewport.style.backgroundPosition = `${camera.x}px ${camera.y}px`;
    viewport.style.backgroundSize = `${24 * scale}px ${24 * scale}px`;
  }

  function setCamera(x, y, zoom = camera.zoom, syncInput = false) {
    Object.assign(camera, { x, y, zoom });
    activeZoom = zoom;
    paint();
    if (syncInput) input.value = String(zoom);
    zoomIn.disabled = zoom === maxZoom;
    zoomOut.disabled = zoom === minZoom;
  }

  function zoomAt(
    value,
    x = viewport.clientWidth / 2,
    y = viewport.clientHeight / 2,
    syncInput = false,
  ) {
    const zoom = Math.max(minZoom, Math.min(maxZoom, Math.round(value)));
    if (zoom === camera.zoom) {
      if (syncInput) input.value = String(zoom);
      return;
    }
    const ratio = zoom / camera.zoom;
    setCamera(
      x - (x - camera.x) * ratio,
      y - (y - camera.y) * ratio,
      zoom,
      syncInput,
    );
  }

  function frameBoard(fitHeight) {
    const side = Math.min(38, Math.round(viewport.clientWidth * 0.03));
    const top = 88;
    const bottom = 56;
    const availableWidth = viewport.clientWidth - side * 2;
    const availableHeight = viewport.clientHeight - top - bottom;
    if (
      viewport.clientWidth <= 0 ||
      viewport.clientHeight <= 0 ||
      world.offsetWidth <= 0 ||
      world.offsetHeight <= 0
    )
      return;
    const zoom = fitHeight
      ? Math.max(
          minZoom,
          Math.min(
            100,
            Math.floor(
              100 *
                Math.min(
                  availableWidth / world.offsetWidth,
                  availableHeight / world.offsetHeight,
                ),
            ),
          ),
        )
      : camera.zoom;
    const width = (world.offsetWidth * zoom) / 100;
    const height = (world.offsetHeight * zoom) / 100;
    setCamera(
      Math.max(side, (viewport.clientWidth - width) / 2),
      fitHeight ? Math.max(12, top + (availableHeight - height) / 2) : top,
      zoom,
      fitHeight,
    );
  }

  viewport.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || drag || (event.button !== 0 && event.button !== 1))
      return;
    const freePan =
      spaceHeld || event.button === 1 || event.pointerType === 'touch';
    if (
      !freePan &&
      event.target.closest(
        'button, textarea, input, select, a, [contenteditable], .logic-groups',
      )
    )
      return;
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
      if (!event.ctrlKey) return;
      event.preventDefault();
      if (event.deltaY === 0) return;
      const unit =
        event.deltaMode === 1
          ? 16
          : event.deltaMode === 2
            ? viewport.clientHeight
            : 1;
      const rect = viewport.getBoundingClientRect();
      const delta = -event.deltaY * unit * 0.28;
      zoomAt(
        camera.zoom + Math.sign(delta) * Math.max(1, Math.abs(delta)),
        event.clientX - rect.left,
        event.clientY - rect.top,
        true,
      );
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

  zoomIn.addEventListener('click', () =>
    zoomAt(camera.zoom + 10, undefined, undefined, true),
  );
  zoomOut.addEventListener('click', () =>
    zoomAt(camera.zoom - 10, undefined, undefined, true),
  );
  input.addEventListener('focus', () => input.select());
  input.addEventListener('input', () => {
    input.value = input.value
      .replace(/[^0-9.]/g, '')
      .replace(/(\..*)\./g, '$1');
  });
  function applyInput() {
    const value = Number(input.value);
    if (!Number.isFinite(value)) {
      input.value = String(activeZoom);
      return;
    }
    zoomAt(
      Math.max(minZoom, Math.min(maxZoom, value)),
      undefined,
      undefined,
      true,
    );
  }
  input.addEventListener('change', applyInput);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      applyInput();
      input.blur();
    }
    if (event.key === 'Escape') {
      input.value = String(activeZoom);
      input.blur();
    }
  });
  fit.addEventListener('click', () => frameBoard(true));

  return {
    reset: () => {
      const zoom = camera.zoom;
      frameBoard(false);
      setCamera(camera.x, camera.y, zoom, false);
    },
  };
};
