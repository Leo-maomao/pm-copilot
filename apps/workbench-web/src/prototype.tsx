import type { Project } from '@pm-copilot/workbench-domain';
import {
  Expand,
  Maximize2,
  Minimize2,
  Monitor,
  Smartphone,
  Tablet,
} from 'lucide-react';
import {
  type CSSProperties,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { IconButton } from './controls';
import { SelectMenu } from './select-menu';
import type { ProjectView } from './state';
import './prototype.css';

type Surface = Project['prototype']['surfaces'][number];
type Page = Surface['pages'][number];
type DeviceKind = 'phone' | 'tablet' | 'desktop' | 'web';
type Viewport = {
  id: string;
  label: string;
  width: number;
  height: number;
  /** Device profile used when the viewport is the authored canvas size. */
  deviceId?: string | undefined;
};

type DeviceShape =
  | 'plain'
  | 'notch'
  | 'island'
  | 'punch-hole'
  | 'home-button'
  | 'tablet'
  | 'laptop'
  | 'monitor';

interface DeviceProfile {
  shape: DeviceShape;
  bezel: number;
  top: number;
  bottom: number;
  radius: number;
  screenRadius: number;
  extraBottom: number;
  extraWidth: number;
  indicator: boolean;
  /** Front camera embedded in the bezel (tablets and laptops). */
  camera?: 'top' | 'left' | 'right' | undefined;
  /** Camera cutout that overlaps the display. */
  cutout?: 'island' | 'notch' | 'punch' | 'lid' | undefined;
  cutoutWidth?: number | undefined;
  cutoutHeight?: number | undefined;
  cutoutTop?: number | undefined;
}

/**
 * Prototype frames use the design-mockup style chosen on 2026-12-11:
 * one 6–8 px black frame plus a 1 px outer hairline. This is a presentation
 * shell, not a millimetre-accurate device render; only the cutout
 * (notch / island / punch), home button, base and stand are device-specific.
 */
const deviceProfiles: Record<string, DeviceProfile> = {
  'iphone-se': {
    shape: 'home-button',
    bezel: 8,
    top: 24,
    bottom: 60,
    radius: 34,
    screenRadius: 2,
    extraBottom: 0,
    extraWidth: 0,
    indicator: false,
  },
  'iphone-17e': {
    shape: 'notch',
    bezel: 6,
    top: 6,
    bottom: 6,
    radius: 50,
    screenRadius: 44,
    extraBottom: 0,
    extraWidth: 0,
    indicator: true,
    cutout: 'notch',
    cutoutWidth: 158,
    cutoutHeight: 31,
  },
  'iphone-18-pro-max': {
    shape: 'island',
    bezel: 6,
    top: 6,
    bottom: 6,
    radius: 56,
    screenRadius: 50,
    extraBottom: 0,
    extraWidth: 0,
    indicator: true,
    cutout: 'island',
    cutoutWidth: 126,
    cutoutHeight: 37,
    cutoutTop: 9,
  },
  'galaxy-s26': {
    shape: 'punch-hole',
    bezel: 6,
    top: 6,
    bottom: 6,
    radius: 38,
    screenRadius: 32,
    extraBottom: 0,
    extraWidth: 0,
    indicator: true,
    cutout: 'punch',
    cutoutWidth: 9,
    cutoutHeight: 9,
    cutoutTop: 8,
  },
  'ipad-mini': {
    shape: 'tablet',
    bezel: 8,
    top: 8,
    bottom: 8,
    radius: 30,
    screenRadius: 24,
    extraBottom: 0,
    extraWidth: 0,
    indicator: false,
    camera: 'top',
  },
  'ipad-air-13': {
    shape: 'tablet',
    bezel: 8,
    top: 8,
    bottom: 8,
    radius: 34,
    screenRadius: 28,
    extraBottom: 0,
    extraWidth: 0,
    indicator: false,
    camera: 'top',
  },
  'macbook-air': {
    shape: 'laptop',
    bezel: 8,
    top: 8,
    bottom: 10,
    radius: 12,
    screenRadius: 4,
    extraBottom: 18,
    extraWidth: 22,
    indicator: false,
    cutout: 'lid',
    cutoutWidth: 76,
    cutoutHeight: 9,
  },
  'full-hd': {
    shape: 'monitor',
    bezel: 6,
    top: 6,
    bottom: 16,
    radius: 8,
    screenRadius: 4,
    extraBottom: 46,
    extraWidth: 0,
    indicator: false,
  },
};
const plainProfile: DeviceProfile = {
  shape: 'plain',
  bezel: 0,
  top: 0,
  bottom: 0,
  radius: 8,
  screenRadius: 7,
  extraBottom: 0,
  extraWidth: 0,
  indicator: false,
};

function deviceProfile(viewport: Viewport): DeviceProfile {
  const known = deviceProfiles[viewport.deviceId ?? viewport.id];
  if (known) return known;
  if (viewport.width >= 900) return plainProfile;
  if (viewport.width >= 560) {
    const bezel = 8;
    return {
      ...plainProfile,
      shape: 'tablet',
      bezel,
      top: bezel,
      bottom: bezel,
      radius: Math.round(viewport.width * 0.04),
      screenRadius: Math.round(viewport.width * 0.03),
      camera: 'top',
    };
  }
  const bezel = 6;
  const tall = viewport.height / Math.max(1, viewport.width) > 1.92;
  return {
    ...plainProfile,
    shape: tall ? 'island' : 'notch',
    bezel,
    top: bezel,
    bottom: bezel,
    radius: Math.round(viewport.width * 0.13),
    screenRadius: Math.round(viewport.width * 0.115),
    indicator: true,
    cutout: tall ? 'island' : 'notch',
    cutoutWidth: tall ? 120 : 158,
    cutoutHeight: tall ? 35 : 31,
    cutoutTop: tall ? 9 : 0,
  };
}

const kindLabels: Record<DeviceKind, string> = {
  phone: '手机',
  tablet: '平板',
  desktop: '桌面客户端',
  web: 'Web',
};

function deviceKind(surface: Surface): DeviceKind {
  const name = `${surface.id} ${surface.name}`;
  if (/\b(?:tablet|ipad)\b|平板/i.test(name)) return 'tablet';
  if (
    /\b(?:macos|windows|linux)\b|桌面端|桌面客户端|桌面应用|windows客户端|mac客户端/i.test(
      name,
    )
  )
    return 'desktop';
  if (/\b(?:web|admin|pc|h5)\b|后台|网页|浏览器|网站/i.test(name)) return 'web';
  if (
    /\b(?:mobile|phone|android|ios|app|miniapp)\b|移动端|手机|小程序|客户端/i.test(
      name,
    )
  )
    return 'phone';
  if (/\bdesktop\b/.test(name)) return 'desktop';
  return surface.width < 600 ? 'phone' : surface.width < 900 ? 'tablet' : 'web';
}

function authoredViewport(surface: Surface): Viewport {
  const kind = deviceKind(surface);
  return {
    id: 'default',
    label: surface.name,
    width: surface.width,
    height: surface.height,
    deviceId: kind === 'phone' ? 'iphone-17e' : undefined,
  };
}

function iconFor(kind: DeviceKind) {
  return kind === 'phone' ? Smartphone : kind === 'tablet' ? Tablet : Monitor;
}

export function getPreviewPath(
  projectId: string,
  surfaceId: string,
  pageId?: string | undefined,
  state?: string | undefined,
  historyId?: string | undefined,
  revision?: string | number | undefined,
  embedded = false,
) {
  const query = new URLSearchParams();
  if (pageId) query.set('page', pageId);
  if (state) query.set('state', state);
  if (historyId) query.set('history', historyId);
  if (revision !== undefined) query.set('rev', String(revision));
  if (embedded) query.set('embedded', '1');
  const queryString = query.toString();
  return `/preview/${encodeURIComponent(projectId)}/${encodeURIComponent(surfaceId)}${queryString ? `?${queryString}` : ''}`;
}

interface PrototypeProps {
  project?: Project | undefined;
  view: ProjectView;
  routeSurfaceId?: string | undefined;
  routePageId?: string | undefined;
  routeState?: string | undefined;
  routeDocId?: string | undefined;
  onView: (change: Partial<ProjectView>) => void;
  focused?: boolean | undefined;
  onToggleFocus?: (() => void) | undefined;
}

type Location = Pick<ProjectView, 'pageId' | 'previewState'>;

function getLocation(surface: Surface, selection?: Location) {
  const page =
    surface.pages.find((item) => item.id === selection?.pageId) ??
    surface.pages[0];
  const state = page?.states.includes(selection?.previewState ?? '')
    ? selection?.previewState
    : undefined;
  return { page, state };
}

export function PrototypePane({
  project,
  view,
  routeSurfaceId,
  routePageId,
  routeState,
  routeDocId,
  onView,
  focused = false,
  onToggleFocus,
}: PrototypeProps) {
  const prototype = project?.prototype;
  const surfaces =
    prototype?.surfaces.filter((item) => item.pages.length) ?? [];
  const [locations, setLocations] = useState<Record<string, Location>>({});
  useEffect(() => {
    if (!focused || !onToggleFocus) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      onToggleFocus?.();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [focused, onToggleFocus]);
  const surface =
    surfaces.find((item) => item.id === view.surfaceId) ?? surfaces[0];
  const location = surface ? getLocation(surface, view) : undefined;
  const page = location?.page;
  const state = location?.state;

  const appliedRoute = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!prototype) return;
    if (!routeSurfaceId) {
      appliedRoute.current = undefined;
      return;
    }
    const signature = JSON.stringify([
      routeDocId,
      routeSurfaceId,
      routePageId,
      routeState,
    ]);
    if (appliedRoute.current === signature) return;
    appliedRoute.current = signature;
    const nextSurface = prototype.surfaces.find(
      (item) => item.id === routeSurfaceId && item.pages.length,
    );
    const nextPage =
      routePageId === undefined
        ? nextSurface?.pages[0]
        : nextSurface?.pages.find((item) => item.id === routePageId);
    if (!nextSurface || !nextPage) return;
    const nextState =
      routeState && nextPage.states.includes(routeState)
        ? routeState
        : undefined;
    onView({
      surfaceId: nextSurface.id,
      pageId: nextPage.id,
      previewState: nextState,
    });
  }, [onView, prototype, routeDocId, routePageId, routeState, routeSurfaceId]);

  function changePlatform(next: Surface) {
    if (!surface || next.id === surface.id) return;
    const { page, state } = getLocation(surface, view);
    setLocations((previous) => ({
      ...previous,
      [surface.id]: { pageId: page?.id, previewState: state },
    }));
    const nextLocation = locations[next.id];
    onView({
      surfaceId: next.id,
      pageId: nextLocation?.pageId,
      previewState: nextLocation?.previewState,
    });
  }

  function changeState(next: string) {
    if (!surface || !page) return;
    onView({ surfaceId: surface.id, pageId: page.id, previewState: next });
  }

  function renderFrame(item: Surface) {
    if (!project) return null;
    const { page, state } = getLocation(item, view);
    return (
      <DeviceFrame
        key={item.id}
        projectId={project.id}
        surface={item}
        page={page}
        state={state}
        revision={prototype?.revision}
        onFrameNavigate={(pageId, previewState) =>
          onView({ pageId, previewState, surfaceId: item.id })
        }
      />
    );
  }

  return (
    <section
      className="prototype pane"
      id="panel-prototype"
      aria-label="交互原型"
    >
      <header className="pane-header prototype-header">
        <div className="prototype-context">
          {surfaces.length > 1 ? (
            <SelectMenu
              className="prototype-surface-choice"
              label="原型端"
              value={surface?.id ?? ''}
              valueLabel={surface?.name ?? ''}
              icon={
                surface
                  ? (() => {
                      const Device = iconFor(deviceKind(surface));
                      return <Device size={13} aria-hidden="true" />;
                    })()
                  : undefined
              }
              options={surfaces.map((item) => ({
                value: item.id,
                label: `${item.name} · ${kindLabels[deviceKind(item)]}`,
              }))}
              onChange={(id) => {
                const next = surfaces.find((item) => item.id === id);
                if (next) changePlatform(next);
              }}
            />
          ) : surface ? (
            <div className="prototype-surface-single">
              {(() => {
                const Device = iconFor(deviceKind(surface));
                return <Device size={13} aria-hidden="true" />;
              })()}
              <span>{surface.name}</span>
            </div>
          ) : null}
          {page && page.states.length > 1 && (
            <SelectMenu
              className="prototype-state-choice"
              label="演示状态"
              value={state ?? page.states[0] ?? ''}
              valueLabel={
                state && state !== page.states[0] ? state : '默认状态'
              }
              options={page.states.map((value, index) => ({
                value,
                label: index === 0 ? '默认状态' : value,
              }))}
              onChange={changeState}
            />
          )}
        </div>
        <div className="icon-row">
          {onToggleFocus && (
            <IconButton
              label={focused ? '退出全屏' : '全屏'}
              title={focused ? '退出全屏' : '全屏'}
              onClick={onToggleFocus}
            >
              {focused ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </IconButton>
          )}
        </div>
      </header>
      {surface ? (
        <div className="prototype-board">{renderFrame(surface)}</div>
      ) : (
        <div className="prototype-board prototype-board--empty">
          <div className="prototype-empty">
            <div className="empty-mark">
              <Expand size={21} />
            </div>
            <strong>还没有可预览的原型</strong>
          </div>
        </div>
      )}
    </section>
  );
}

interface DeviceProps {
  projectId: string;
  surface: Surface;
  page?: Page | undefined;
  state?: string | undefined;
  revision?: string | undefined;
  onFrameNavigate: (nextPage: string, nextState?: string | undefined) => void;
}

function DeviceFrame({
  projectId,
  surface,
  page,
  state,
  revision,
  onFrameNavigate,
}: DeviceProps) {
  const slot = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [available, setAvailable] = useState<{
    width: number;
    height: number;
  }>();
  const kind = deviceKind(surface);
  const viewport = authoredViewport(surface);
  useLayoutEffect(() => {
    const element = slot.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) {
        const { width, height } = entry.contentRect;
        if (!width || !height) return;
        setAvailable((prev) =>
          prev?.width === width && prev.height === height
            ? prev
            : { width, height },
        );
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    function receive(event: MessageEvent) {
      if (
        event.origin !== 'null' ||
        !event.source ||
        event.source !== frame.current?.contentWindow
      )
        return;
      if (event.data?.type !== 'pm-workbench-navigate') return;
      const nextPage = surface.pages.find(
        (item) => item.id === event.data.pageId,
      );
      if (!nextPage) return;
      onFrameNavigate(nextPage.id);
    }
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [onFrameNavigate, surface.pages]);
  if (!viewport) return null;
  const profile = deviceProfile(viewport);
  const frameWidth = viewport.width + profile.bezel * 2;
  const screenHeight = profile.top + viewport.height + profile.bottom;
  const totalHeight = screenHeight + profile.extraBottom;
  const scale = Math.max(
    0,
    Math.min(
      1,
      ((available?.width ?? 0) - 6) / (frameWidth + profile.extraWidth),
      ((available?.height ?? 0) - 6) / totalHeight,
    ),
  );
  const shellStyle = {
    width: frameWidth * scale,
    height: totalHeight * scale,
  } as CSSProperties;
  const frameStyle = {
    width: frameWidth,
    height: screenHeight,
    padding: `${profile.top}px ${profile.bezel}px ${profile.bottom}px`,
    borderRadius: profile.radius,
    transform: `scale(${scale})`,
    '--bezel-top': `${profile.top}px`,
    '--bezel-bottom': `${profile.bottom}px`,
    '--screen-radius': `${profile.screenRadius}px`,
    '--cutout-width': `${profile.cutoutWidth ?? 0}px`,
    '--cutout-height': `${profile.cutoutHeight ?? 0}px`,
    '--cutout-top': `${profile.cutoutTop ?? 0}px`,
    '--extra-bottom': `${profile.extraBottom}px`,
  } as CSSProperties;
  const path = getPreviewPath(
    projectId,
    surface.id,
    page?.id,
    state,
    undefined,
    revision,
    true,
  );
  return (
    <div className="preview-column" data-device-kind={kind}>
      <div className="preview-slot" ref={slot}>
        {scale > 0 && (
          <div className="preview-device-shell" style={shellStyle}>
            <div
              className="preview-device"
              data-device={viewport.id}
              data-shape={profile.shape}
              style={frameStyle}
            >
              <div className="device-scaled">
                <iframe
                  ref={frame}
                  key={path}
                  src={path}
                  title={`${surface.name}交互原型`}
                  sandbox="allow-scripts"
                  referrerPolicy="no-referrer"
                  width={viewport.width}
                  height={viewport.height}
                />
              </div>
              {profile.cutout === 'notch' && (
                <span className="device-notch" aria-hidden="true" />
              )}
              {profile.cutout === 'island' && (
                <span className="device-island" aria-hidden="true" />
              )}
              {profile.cutout === 'punch' && (
                <span className="device-punch" aria-hidden="true" />
              )}
              {profile.cutout === 'lid' && (
                <span className="device-lid" aria-hidden="true" />
              )}
              {profile.shape === 'home-button' && (
                <>
                  <span className="device-home" aria-hidden="true" />
                  <span className="device-speaker" aria-hidden="true" />
                  <span className="device-front-camera" aria-hidden="true" />
                </>
              )}
              {profile.camera && (
                <span
                  className="device-camera"
                  data-edge={profile.camera}
                  aria-hidden="true"
                />
              )}
              {profile.indicator && (
                <span className="device-indicator" aria-hidden="true" />
              )}
              {profile.shape === 'laptop' && (
                <span className="device-base" aria-hidden="true" />
              )}
              {profile.shape === 'monitor' && (
                <>
                  <span className="device-neck" aria-hidden="true" />
                  <span className="device-foot" aria-hidden="true" />
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

interface HtmlPrototypeProps {
  project: Project;
  surfaceId?: string | undefined;
  routeSurfaceId?: string | undefined;
  route?: string | undefined;
  docId?: string | undefined;
  onSurfaceChange: (id: string) => void;
  focused?: boolean | undefined;
  onToggleFocus?: (() => void) | undefined;
}

/**
 * Offline prototypes are self-contained HTML documents stored beside the
 * project. They render in an opaque sandbox: scripts may run, but they cannot
 * read the workbench origin, call the local API, or navigate the parent page.
 */
export function HtmlPrototypePane({
  project,
  surfaceId,
  routeSurfaceId,
  route,
  docId,
  onSurfaceChange,
  focused = false,
  onToggleFocus,
}: HtmlPrototypeProps) {
  const defaultFrame = project.htmlPrototype;
  const surfaces = defaultFrame?.surfaces ?? [];
  const [activeSurfaceId, setActiveSurfaceId] = useState(
    routeSurfaceId ?? surfaceId ?? '',
  );
  const [activeRoute, setActiveRoute] = useState(route);
  const appliedRoute = useRef<string | undefined>(undefined);
  useEffect(() => {
    const signature = JSON.stringify([docId, routeSurfaceId, route]);
    if (appliedRoute.current === signature) return;
    appliedRoute.current = signature;
    if (routeSurfaceId !== undefined) setActiveSurfaceId(routeSurfaceId);
    setActiveRoute(route);
  }, [docId, route, routeSurfaceId]);
  const selected = surfaces.find((surface) => surface.id === activeSurfaceId);
  const html = selected ?? defaultFrame;
  const frameWidth = html?.width;
  const frameHeight = html?.height;
  const stage = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    if (!focused || !onToggleFocus) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      onToggleFocus?.();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [focused, onToggleFocus]);
  useLayoutEffect(() => {
    const element = stage.current;
    if (!element) return;
    function update() {
      if (!element || !frameWidth || !frameHeight) return;
      const rect = element.getBoundingClientRect();
      const width = Math.max(1, rect.width - 24);
      const height = Math.max(1, rect.height - 24);
      setScale(Math.min(1, width / frameWidth, height / frameHeight));
    }
    const observer = new ResizeObserver(update);
    observer.observe(element);
    update();
    return () => observer.disconnect();
  }, [frameWidth, frameHeight]);
  if (!html || !defaultFrame) return null;
  const Device = html.width < 600 ? Smartphone : Monitor;
  const width = html.width * scale;
  const height = html.height * scale;
  const query = new URLSearchParams({ v: html.revision });
  if (selected) query.set('surface', selected.id);
  const routeValue = activeRoute ?? '';
  if (routeValue) query.set('route', routeValue);
  const hash = routeValue.startsWith('#') ? routeValue : '';
  return (
    <section
      className="prototype pane html-prototype"
      id="panel-prototype"
      aria-label="静态交互原型"
    >
      <header className="pane-header prototype-header">
        <div className="prototype-context">
          {surfaces.length ? (
            <SelectMenu
              className="prototype-surface-choice"
              label="原型端"
              value={selected?.id ?? ''}
              valueLabel={html.label}
              icon={<Device size={13} aria-hidden="true" />}
              options={[
                { value: '', label: defaultFrame.label },
                ...surfaces.map(({ id, label }) => ({ value: id, label })),
              ]}
              onChange={(nextSurfaceId) => {
                setActiveSurfaceId(nextSurfaceId);
                setActiveRoute(undefined);
                onSurfaceChange(nextSurfaceId);
              }}
            />
          ) : (
            <div className="prototype-surface-single">
              <Device size={13} aria-hidden="true" />
              <span>{html.label}</span>
            </div>
          )}
        </div>
        <div className="icon-row">
          {onToggleFocus && (
            <IconButton
              label={focused ? '退出全屏' : '全屏'}
              title={focused ? '退出全屏' : '全屏'}
              onClick={onToggleFocus}
            >
              {focused ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </IconButton>
          )}
        </div>
      </header>
      <div className="prototype-board html-prototype-board" ref={stage}>
        <div className="html-prototype-stage">
          <div className="html-prototype-scaler" style={{ width, height }}>
            <iframe
              key={`${query.toString()}:${html.revision}:${hash}`}
              title={`${project.name} · ${html.label}`}
              src={`/api/projects/${encodeURIComponent(project.id)}/prototype?${query}${hash}`}
              sandbox="allow-scripts"
              style={{
                width: html.width,
                height: html.height,
                transform: `scale(${scale})`,
              }}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
