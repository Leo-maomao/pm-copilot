export function wheelMovement(
  event: {
    deltaX: number;
    deltaY: number;
    deltaMode: number;
    shiftKey: boolean;
    ctrlKey: boolean;
  },
  viewportHeight: number,
) {
  const factor =
    event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewportHeight : 1;
  if (event.ctrlKey)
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
