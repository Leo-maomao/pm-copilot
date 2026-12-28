export function wheelMovement(
  event: {
    deltaX: number;
    deltaY: number;
    deltaMode: number;
    shiftKey: boolean;
    ctrlKey: boolean;
    metaKey?: boolean;
  },
  viewportHeight: number,
  controlHeld = false,
) {
  const factor =
    event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewportHeight : 1;
  if (event.ctrlKey || event.metaKey || controlHeld)
    return { x: 0, y: 0, zoom: -event.deltaY * factor * 0.002 };
  // Chromium can already translate Shift+wheel to deltaX. Never count that twice.
  return event.shiftKey
    ? { x: -(event.deltaX || event.deltaY) * factor, y: 0, zoom: 0 }
    : {
        x: -event.deltaX * factor || 0,
        y: -event.deltaY * factor || 0,
        zoom: 0,
      };
}

/** Preserve small mouse/trackpad steps, including at low canvas zoom levels. */
export function wheelZoom(current: number, movement: number) {
  if (!movement) return current;
  const target = current * Math.exp(Math.max(-1, Math.min(1, movement)));
  const change =
    Math.sign(movement) * Math.max(0.01, Math.abs(target - current));
  return current + change;
}
