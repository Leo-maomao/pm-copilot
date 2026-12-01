import { memo, useEffect, useRef } from 'react';

const depths = [
  {
    name: 'far',
    count: 106,
    compactCount: 62,
    size: [6, 13],
    speed: [55, 94],
    opacity: [0.18, 0.65],
    colors: ['#3da561', '#56dc84', '#65bd7d'],
  },
  {
    name: 'middle',
    count: 48,
    compactCount: 28,
    size: [14, 35],
    speed: [155, 260],
    opacity: [0.3, 0.81],
    colors: ['#34b966', '#53e082', '#69dc90'],
  },
  {
    name: 'near',
    count: 18,
    compactCount: 10,
    size: [42, 86],
    speed: [480, 710],
    opacity: [0.42, 0.96],
    colors: ['#50eb7c', '#81ffa2', '#c2ffd0'],
  },
] as const;

const digits = depths.flatMap((depth, tier) =>
  Array.from({ length: depth.count }, (_, index) => ({
    id: `${tier}-${index}`,
    depth,
    index,
  })),
);

function randomBetween(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

const flightInset = 96;

export const EditorMatrixRain = memo(function EditorMatrixRain() {
  const rainRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const rain = rainRef.current;
    if (!rain) return;
    const nodes = Array.from(rain.querySelectorAll<HTMLSpanElement>('span'));
    let layerWidth = rain.clientWidth;
    const resize = new ResizeObserver(() => {
      layerWidth = rain.clientWidth;
    });
    resize.observe(rain);
    const compact = window.matchMedia('(max-width: 640px)');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const flights = new Map<HTMLSpanElement, Animation>();

    function clearFlights(): void {
      for (const animation of flights.values()) animation.cancel();
      flights.clear();
    }

    function launch(
      node: HTMLSpanElement,
      depth: (typeof depths)[number],
      initialPhase?: number,
    ): void {
      const opacity = randomBetween(depth.opacity[0], depth.opacity[1]);

      node.textContent = String(Math.floor(Math.random() * 10));
      node.style.color =
        depth.colors[Math.floor(Math.random() * depth.colors.length)] ??
        depth.colors[0];
      const scale = compact.matches ? 0.68 : 1;
      node.style.fontSize = `${Math.max(6, randomBetween(depth.size[0], depth.size[1]) * scale)}px`;
      if (reducedMotion.matches) {
        node.style.transform = `translate(${randomBetween(2, 96)}vw, ${randomBetween(4, 93)}dvh)`;
        node.style.opacity = String(opacity * 0.65);
        return;
      }

      const toRight = Math.random() < 0.68;
      const startX = `-${flightInset}px`;
      const endX = `calc(100vw + ${flightInset}px)`;
      const startY = randomBetween(2, 96);
      const endY = Math.min(97, Math.max(1, startY + randomBetween(-11, 11)));
      const duration =
        ((layerWidth + flightInset * 2) /
          randomBetween(depth.speed[0], depth.speed[1])) *
        1000;
      // The digit is already transparent when it reaches either edge; the next
      // flight can start somewhere entirely different without a visible jump.
      const flight = node.animate(
        [
          {
            opacity: 0,
            transform: `translate3d(${toRight ? startX : endX}, ${startY}dvh, 0)`,
          },
          { opacity, offset: 0.13 },
          { opacity: opacity * randomBetween(0.4, 0.76), offset: 0.46 },
          { opacity: opacity * randomBetween(0.76, 1), offset: 0.75 },
          {
            opacity: 0,
            transform: `translate3d(${toRight ? endX : startX}, ${endY}dvh, 0)`,
          },
        ],
        { duration, fill: 'both' },
      );
      if (initialPhase !== undefined)
        flight.currentTime = duration * initialPhase;
      flights.set(node, flight);
      flight.onfinish = () => {
        if (flights.get(node) !== flight) return;
        flight.cancel();
        launch(node, depth);
      };
    }

    function resetFlights(): void {
      clearFlights();
      nodes.forEach((node, index) => {
        const digit = digits[index];
        if (!digit) return;
        const count = compact.matches
          ? digit.depth.compactCount
          : digit.depth.count;
        node.hidden = digit.index >= count;
        if (node.hidden) return;
        // Spread initial phases to fill the screen immediately without a wave of
        // characters spawning together. Later flights redraw their own paths.
        launch(node, digit.depth, (digit.index + Math.random()) / count);
      });
    }

    resetFlights();
    reducedMotion.addEventListener('change', resetFlights);
    compact.addEventListener('change', resetFlights);
    return () => {
      reducedMotion.removeEventListener('change', resetFlights);
      compact.removeEventListener('change', resetFlights);
      resize.disconnect();
      clearFlights();
    };
  }, []);

  return (
    <div aria-hidden="true" className="editor-matrix-rain" ref={rainRef}>
      {digits.map(({ id, depth }) => (
        <span
          className={`editor-matrix-digit editor-matrix-digit--${depth.name}`}
          key={id}
        />
      ))}
    </div>
  );
});
