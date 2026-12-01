import { memo, useEffect, useRef } from 'react';

const depths = [
  {
    count: 38,
    size: [9, 15],
    speed: [55, 85],
    opacity: [0.32, 0.62],
    colors: ['#247948', '#2e9156', '#37895a'],
    glow: '0 0 5px #23995745',
  },
  {
    count: 24,
    size: [15, 25],
    speed: [145, 235],
    opacity: [0.37, 0.68],
    colors: ['#34ac63', '#40c574', '#5ad588'],
    glow: '0 0 8px #30d87570',
  },
  {
    count: 10,
    size: [25, 38],
    speed: [480, 660],
    opacity: [0.53, 0.87],
    colors: ['#59ec8e', '#7ef5a8', '#a6ffbf'],
    glow: '0 0 8px #43f887a0, 0 0 22px #27ba5465',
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

export const EditorMatrixRain = memo(function EditorMatrixRain() {
  const rainRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const rain = rainRef.current;
    if (!rain) return;
    const nodes = Array.from(rain.querySelectorAll<HTMLSpanElement>('span'));
    const readWidth = () => rain.clientWidth;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const flights = new Map<HTMLSpanElement, Animation>();

    function clearFlights(): void {
      for (const animation of flights.values()) animation.cancel();
      flights.clear();
    }

    function launch(
      node: HTMLSpanElement,
      depth: (typeof depths)[number],
      layerWidth: number,
      initialPhase?: number,
    ): void {
      const opacity = randomBetween(depth.opacity[0], depth.opacity[1]);

      node.textContent = String(Math.floor(Math.random() * 10));
      node.style.color =
        depth.colors[Math.floor(Math.random() * depth.colors.length)] ??
        depth.colors[0];
      node.style.fontSize = `${randomBetween(depth.size[0], depth.size[1])}px`;
      node.style.textShadow = depth.glow;
      if (reducedMotion.matches) {
        node.style.transform = `translate(${randomBetween(2, 96)}vw, ${randomBetween(4, 93)}dvh)`;
        node.style.opacity = String(opacity * 0.65);
        return;
      }

      const toRight = Math.random() < 0.68;
      const startX = '-64px';
      const endX = 'calc(100vw + 64px)';
      const startY = randomBetween(2, 96);
      const endY = Math.min(97, Math.max(1, startY + randomBetween(-11, 11)));
      const duration =
        ((layerWidth + 128) / randomBetween(depth.speed[0], depth.speed[1])) *
        1000;
      // The digit is already transparent when it reaches either edge; the next
      // flight can start somewhere entirely different without a visible jump.
      const flight = node.animate(
        [
          {
            opacity: 0,
            transform: `translate3d(${toRight ? startX : endX}, ${startY}dvh, 0)`,
          },
          { opacity, offset: 0.14 },
          { opacity, offset: 0.83 },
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
        launch(node, depth, readWidth());
      };
    }

    function resetFlights(): void {
      clearFlights();
      const layerWidth = readWidth();
      nodes.forEach((node, index) => {
        const digit = digits[index];
        if (!digit) return;
        // Spread initial phases to fill the screen immediately without a wave of
        // characters spawning together. Later flights redraw their own paths.
        launch(
          node,
          digit.depth,
          layerWidth,
          (digit.index + Math.random()) / digit.depth.count,
        );
      });
    }

    resetFlights();
    reducedMotion.addEventListener('change', resetFlights);
    return () => {
      reducedMotion.removeEventListener('change', resetFlights);
      clearFlights();
    };
  }, []);

  return (
    <div aria-hidden="true" className="editor-matrix-rain" ref={rainRef}>
      {digits.map(({ id }) => (
        <span className="editor-matrix-digit" key={id} />
      ))}
    </div>
  );
});
