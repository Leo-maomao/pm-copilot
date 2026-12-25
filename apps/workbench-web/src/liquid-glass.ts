import { type RefObject, useLayoutEffect } from 'react';

const SVG_NS = 'http://www.w3.org/2000/svg';
const MAX_MAP_EDGE = 512;

interface LiquidGlassRefractionOptions {
  active?: boolean;
  band?: number;
  curve?: number;
  radius?: number;
  strength?: number;
}

let defs: SVGSVGElement | undefined;
let filterSequence = 0;

function svgNode<K extends keyof SVGElementTagNameMap>(
  name: K,
): SVGElementTagNameMap[K] {
  return document.createElementNS(SVG_NS, name);
}

function getDefs() {
  if (defs?.isConnected) return defs;
  const svg = svgNode('svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText =
    'position:fixed;left:0;top:0;width:0;height:0;overflow:hidden;pointer-events:none';
  document.body.append(svg);
  defs = svg;
  return svg;
}

function createRefractionMap(
  width: number,
  height: number,
  radius: number,
  band: number,
  strength: number,
  curve: number,
) {
  const resolution = Math.min(1, MAX_MAP_EDGE / Math.max(width, height));
  const mapWidth = Math.max(2, Math.round(width * resolution));
  const mapHeight = Math.max(2, Math.round(height * resolution));
  const canvas = document.createElement('canvas');
  canvas.width = mapWidth;
  canvas.height = mapHeight;
  const context = canvas.getContext('2d');
  if (!context) return null;

  const image = context.createImageData(mapWidth, mapHeight);
  const halfWidth = width / 2;
  const halfHeight = height / 2;
  const cornerRadius = Math.max(0, Math.min(radius, halfWidth, halfHeight));
  const bendWidth = Math.max(1, Math.min(band, halfWidth, halfHeight));
  const displacementScale = Math.max(1, strength * 2);

  for (let y = 0; y < mapHeight; y += 1) {
    for (let x = 0; x < mapWidth; x += 1) {
      const px = ((x + 0.5) / mapWidth) * width - halfWidth;
      const py = ((y + 0.5) / mapHeight) * height - halfHeight;
      const edgeX = Math.abs(px) - (halfWidth - cornerRadius);
      const edgeY = Math.abs(py) - (halfHeight - cornerRadius);
      const distance =
        Math.hypot(Math.max(edgeX, 0), Math.max(edgeY, 0)) +
        Math.min(Math.max(edgeX, edgeY), 0) -
        cornerRadius;
      const depth = Math.max(0, -distance);
      const falloff = Math.max(0, 1 - Math.min(depth / bendWidth, 1)) ** curve;
      const length = Math.hypot(px, py);
      const amount = length > 0.0001 ? (falloff * strength) / length : 0;
      const offsetX = -px * amount;
      const offsetY = -py * amount;
      const index = (y * mapWidth + x) * 4;
      image.data[index] = Math.round((offsetX / displacementScale + 0.5) * 255);
      image.data[index + 1] = Math.round(
        (offsetY / displacementScale + 0.5) * 255,
      );
      image.data[index + 2] = 128;
      image.data[index + 3] = 255;
    }
  }

  context.putImageData(image, 0, 0);
  return { href: canvas.toDataURL(), scale: displacementScale };
}

/**
 * Adds an SVG displacement map to a glass surface's backdrop-filter edge.
 * The map is regenerated only when the surface changes size; if SVG backdrop
 * filters are unavailable, the CSS blur fallback remains in place.
 */
export function useLiquidGlassRefraction(
  targetRef: RefObject<HTMLElement | null>,
  {
    active = true,
    band = 24,
    curve = 2.2,
    radius = 18,
    strength = 12,
  }: LiquidGlassRefractionOptions = {},
) {
  useLayoutEffect(() => {
    const target = targetRef.current;
    if (!active || !target) return;

    filterSequence += 1;
    const filterId = `wb-liquid-glass-${filterSequence}`;
    const root = getDefs();
    const filter = svgNode('filter');
    filter.id = filterId;
    filter.setAttribute('x', '0');
    filter.setAttribute('y', '0');
    filter.setAttribute('width', '100%');
    filter.setAttribute('height', '100%');
    filter.setAttribute('color-interpolation-filters', 'sRGB');

    const mapImage = svgNode('feImage');
    mapImage.setAttribute('x', '0');
    mapImage.setAttribute('y', '0');
    mapImage.setAttribute('preserveAspectRatio', 'none');
    mapImage.setAttribute('result', 'map');

    const displacement = svgNode('feDisplacementMap');
    displacement.setAttribute('in', 'SourceGraphic');
    displacement.setAttribute('in2', 'map');
    displacement.setAttribute('xChannelSelector', 'R');
    displacement.setAttribute('yChannelSelector', 'G');

    filter.append(mapImage, displacement);
    root.append(filter);
    target.dataset.liquidGlass = 'refracting';
    target.style.setProperty('--liquid-glass-refraction', `url(#${filterId})`);

    let frame = 0;
    let lastHeight = 0;
    let lastWidth = 0;

    const update = () => {
      frame = 0;
      if (!target.isConnected) return;
      const rect = target.getBoundingClientRect();
      const width = Math.round(rect.width);
      const height = Math.round(rect.height);
      if (!width || !height) return;
      if (width === lastWidth && height === lastHeight) return;
      const map = createRefractionMap(
        width,
        height,
        radius,
        band,
        strength,
        curve,
      );
      if (!map) return;
      lastWidth = width;
      lastHeight = height;
      mapImage.setAttribute('href', map.href);
      mapImage.setAttribute('width', String(width));
      mapImage.setAttribute('height', String(height));
      displacement.setAttribute('scale', String(map.scale));
    };

    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };

    update();
    const observer = new ResizeObserver(schedule);
    observer.observe(target);

    return () => {
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
      filter.remove();
      if (target.dataset.liquidGlass === 'refracting')
        delete target.dataset.liquidGlass;
      target.style.removeProperty('--liquid-glass-refraction');
      if (!root.childElementCount) {
        root.remove();
        if (defs === root) defs = undefined;
      }
    };
  }, [active, band, curve, radius, strength, targetRef]);
}
