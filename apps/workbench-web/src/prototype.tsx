import type { Project } from '@pm-copilot/workbench-domain';
import {
  Camera,
  Expand,
  FileText,
  LoaderCircle,
  Maximize2,
  Minimize2,
  Monitor,
  PanelRightClose,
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
};

const devices: Record<Exclude<DeviceKind, 'desktop'>, readonly Viewport[]> = {
  phone: [
    { id: 'iphone-se', label: 'iPhone SE', width: 375, height: 667 },
    { id: 'iphone-15', label: 'iPhone 15', width: 393, height: 852 },
    { id: 'iphone-15-plus', label: 'iPhone 15 Plus', width: 430, height: 932 },
    { id: 'pixel-8', label: 'Pixel 8', width: 412, height: 915 },
  ],
  tablet: [
    { id: 'ipad-mini', label: 'iPad mini', width: 744, height: 1133 },
    { id: 'ipad-air', label: 'iPad Air', width: 820, height: 1180 },
    { id: 'ipad-landscape', label: 'iPad Air 横屏', width: 1180, height: 820 },
  ],
  web: [
    { id: 'laptop', label: '笔记本', width: 1366, height: 768 },
    { id: 'desktop', label: '桌面', width: 1440, height: 900 },
    { id: 'full-hd', label: '全高清', width: 1920, height: 1080 },
  ],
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

function viewportOptions(surface: Surface) {
  const original: Viewport = {
    id: 'default',
    label: '原始尺寸',
    width: surface.width,
    height: surface.height,
  };
  const kind = deviceKind(surface);
  return [original, ...devices[kind === 'desktop' ? 'web' : kind]];
}

function resolutionLabel(viewport: Viewport) {
  return `${viewport.width} × ${viewport.height}`;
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
  onView: (change: Partial<ProjectView>) => void;
  onCollapse?: (() => void) | undefined;
  onReference: (label: string) => void;
  onCapture: (snapshot: Promise<PreviewSnapshot>) => Promise<void>;
  captureDisabledReason?: string | undefined;
}

export interface PreviewSnapshot {
  surfaceId: string;
  prototypeRevision: string;
  title: string;
  width: number;
  height: number;
  pageId: string;
  state: string;
  fields: string[];
  clicked: number[];
  lastClicked: number | null;
  scrollX: number;
  scrollY: number;
  tableX: number;
  navX: number;
  clip: { x: number; y: number; width: number; height: number };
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
  onView,
  onCollapse,
  onReference,
  onCapture,
  captureDisabledReason,
}: PrototypeProps) {
  const prototype = project?.prototype;
  const surfaces =
    prototype?.surfaces.filter((item) => item.pages.length) ?? [];
  const [locations, setLocations] = useState<Record<string, Location>>({});
  const [capturing, setCapturing] = useState(false);
  const [captureMessage, setCaptureMessage] = useState('');
  const captureCurrent = useRef<(() => Promise<PreviewSnapshot>) | undefined>(
    undefined,
  );
  const surface =
    surfaces.find((item) => item.id === view.surfaceId) ?? surfaces[0];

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

  function resizeSurface(surfaceId: string, viewportId: string) {
    onView({ viewportIds: { ...view.viewportIds, [surfaceId]: viewportId } });
  }

  async function captureSurface() {
    if (
      capturing ||
      captureDisabledReason ||
      !surface ||
      !captureCurrent.current
    )
      return;
    setCapturing(true);
    setCaptureMessage('');
    try {
      const snapshot = captureCurrent.current();
      try {
        await onCapture(snapshot);
      } catch (error) {
        // The document might reject capture before awaiting the iframe reply.
        void snapshot.catch(() => {});
        throw error;
      }
      setCaptureMessage('已插入文档');
      window.setTimeout(() => setCaptureMessage(''), 2600);
    } catch (error) {
      setCaptureMessage(
        error instanceof Error ? error.message : '截图失败，请重试',
      );
    } finally {
      setCapturing(false);
    }
  }

  function renderFrame(item: Surface) {
    if (!project) return null;
    const { page, state } = getLocation(item, view);
    return (
      <DeviceFrame
        key={item.id}
        projectId={project.id}
        surface={item}
        viewportId={view.viewportIds?.[item.id]}
        resize={(next) => resizeSurface(item.id, next)}
        page={page}
        state={state}
        revision={prototype?.revision}
        onFrameNavigate={(pageId, previewState) =>
          onView({ pageId, previewState, surfaceId: item.id })
        }
        onSelect={(label, location) =>
          onReference([item.name, location, label].filter(Boolean).join(' / '))
        }
        captureRef={captureCurrent}
        onCapture={captureSurface}
        capturing={capturing}
        captureMessage={captureMessage}
        captureDisabledReason={captureDisabledReason}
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
        {surfaces.length > 1 ? (
          <fieldset className="device-tabs prototype-device-tabs">
            <legend className="sr-only">原型演示端</legend>
            {surfaces.map((item) => {
              const Device = iconFor(deviceKind(item));
              return (
                <button
                  type="button"
                  key={item.id}
                  aria-pressed={item.id === surface?.id}
                  onClick={() => changePlatform(item)}
                >
                  <Device size={13} />
                  <span>{item.name}</span>
                </button>
              );
            })}
          </fieldset>
        ) : surface ? (
          <div className="prototype-surface-single">
            {(() => {
              const Device = iconFor(deviceKind(surface));
              return <Device size={13} aria-hidden="true" />;
            })()}
            <span>{surface.name}</span>
          </div>
        ) : (
          <span />
        )}
        <div className="icon-row">
          <IconButton
            label="折叠原型栏"
            title="收起"
            onClick={onCollapse}
            disabled={!onCollapse}
            data-panel-collapse
            aria-controls="panel-prototype"
            aria-expanded="true"
          >
            <PanelRightClose size={16} />
          </IconButton>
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
  onSelect: (label?: string, location?: string | undefined) => void;
  projectId: string;
  surface: Surface;
  viewportId?: string | undefined;
  resize: (id: string) => void;
  page?: Page | undefined;
  state?: string | undefined;
  revision?: string | undefined;
  onFrameNavigate: (nextPage: string, nextState?: string | undefined) => void;
  captureRef: { current: (() => Promise<PreviewSnapshot>) | undefined };
  onCapture: () => void;
  capturing: boolean;
  captureMessage: string;
  captureDisabledReason?: string | undefined;
}

function DeviceFrame({
  projectId,
  surface,
  viewportId,
  resize,
  page,
  state,
  revision,
  onFrameNavigate,
  onSelect,
  captureRef,
  onCapture,
  capturing,
  captureMessage,
  captureDisabledReason,
}: DeviceProps) {
  const slot = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [available, setAvailable] = useState<{
    width: number;
    height: number;
  }>();
  const kind = deviceKind(surface);
  const options = viewportOptions(surface);
  const viewport = options.find(({ id }) => id === viewportId) ?? options[0];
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
      if (event.data?.type === 'pm-workbench-select') {
        const text =
          typeof event.data.text === 'string'
            ? event.data.text.trim().slice(0, 120)
            : '';
        const location = surface.pages.find(
          (item) => item.id === event.data.pageId,
        )?.title;
        if (text) onSelect(text, location);
        return;
      }
      if (event.data?.type !== 'pm-workbench-navigate') return;
      const nextPage = surface.pages.find(
        (item) => item.id === event.data.pageId,
      );
      if (!nextPage) return;
      onFrameNavigate(nextPage.id);
    }
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [onFrameNavigate, onSelect, surface.pages]);
  useLayoutEffect(() => {
    if (!viewport || !page || !revision) return;
    const captureViewport = viewport;
    const captureRevision = revision;
    const pageId = page.id;
    const expectedState = state ?? page.states[0] ?? '默认';
    captureRef.current = () =>
      new Promise<PreviewSnapshot>((resolve, reject) => {
        const iframe = frame.current;
        const target = iframe?.contentWindow;
        const host = slot.current;
        if (!target || !iframe || !host) {
          reject(new Error('原型画面尚未加载完成'));
          return;
        }
        const box = iframe.getBoundingClientRect();
        const bounds = host.getBoundingClientRect();
        const scaleX = box.width / captureViewport.width;
        const scaleY = box.height / captureViewport.height;
        const roundIn = (point: number) => Math.ceil(point - 0.0001);
        const roundOut = (point: number) => Math.floor(point + 0.0001);
        const x = roundIn(Math.max(0, bounds.left - box.left) / scaleX);
        const y = roundIn(Math.max(0, bounds.top - box.top) / scaleY);
        const right = roundOut(
          Math.min(box.width, bounds.left + host.clientWidth - box.left) /
            scaleX,
        );
        const bottom = roundOut(
          Math.min(box.height, bounds.top + host.clientHeight - box.top) /
            scaleY,
        );
        if (!(right > x && bottom > y)) {
          reject(new Error('原型预览不在可见范围内'));
          return;
        }
        const clip = { x, y, width: right - x, height: bottom - y };
        const requestId = crypto.randomUUID();
        const timeout = window.setTimeout(() => {
          window.removeEventListener('message', receive);
          reject(new Error('原型画面没有响应，请稍后重试'));
        }, 1800);
        function receive(event: MessageEvent) {
          if (
            event.origin !== 'null' ||
            event.source !== target ||
            event.data?.type !== 'pm-workbench-capture-state' ||
            event.data.requestId !== requestId
          )
            return;
          window.clearTimeout(timeout);
          window.removeEventListener('message', receive);
          const payload = event.data;
          if (
            frame.current !== iframe ||
            payload.projectId !== projectId ||
            payload.prototypeRevision !== captureRevision ||
            payload.surfaceId !== surface.id ||
            payload.pageId !== pageId ||
            payload.state !== expectedState
          ) {
            reject(new Error('原型画面已变化，请重新截图'));
            return;
          }
          resolve({
            surfaceId: surface.id,
            prototypeRevision: captureRevision,
            title: surface.name,
            width: captureViewport.width,
            height: captureViewport.height,
            pageId,
            state: expectedState,
            fields: payload.fields,
            clicked: payload.clicked,
            lastClicked: payload.lastClicked,
            scrollX: payload.scrollX,
            scrollY: payload.scrollY,
            tableX: payload.tableX,
            navX: payload.navX,
            clip,
          });
        }
        window.addEventListener('message', receive);
        target.postMessage(
          { type: 'pm-workbench-capture-request', requestId },
          '*',
        );
      });
    return () => {
      captureRef.current = undefined;
    };
  }, [
    captureRef,
    page,
    projectId,
    revision,
    state,
    surface.id,
    surface.name,
    viewport,
  ]);
  if (!viewport) return null;
  const rim = kind === 'phone' ? 12 : kind === 'tablet' ? 14 : 2;
  const scale = Math.max(
    0,
    Math.min(
      1,
      ((available?.width ?? 0) - rim) / viewport.width,
      kind === 'web' ? 1 : ((available?.height ?? 0) - rim) / viewport.height,
    ),
  );
  const size = {
    width: viewport.width * scale,
    height: viewport.height * scale,
    '--preview-scale': scale,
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
      <fieldset className="preview-controls">
        <legend className="sr-only">原型参数</legend>
        {surface.pages.length > 1 ? (
          <PreviewTabs
            label="原型页面"
            value={page?.id ?? ''}
            options={surface.pages.map((item) => ({
              value: item.id,
              label: item.title,
            }))}
            onChange={(id) => {
              if (id !== page?.id) onFrameNavigate(id);
            }}
          />
        ) : (
          <span className="preview-value">
            <FileText size={14} />
            <span>{page?.title}</span>
          </span>
        )}
        {page &&
          (page.states.length > 1 ? (
            <PreviewTabs
              label="演示状态"
              value={state ?? page.states[0] ?? ''}
              options={page.states.map((value, index) => ({
                value,
                label: index === 0 ? '默认状态' : value,
              }))}
              onChange={(next) => onFrameNavigate(page.id, next)}
            />
          ) : (
            <span className="preview-value preview-state-value">
              {state ?? page.states[0] ?? '默认状态'}
            </span>
          ))}
        <SelectMenu
          className="preview-resolution-choice"
          label="设备分辨率"
          value={viewport.id}
          valueLabel={resolutionLabel(viewport)}
          options={options.map((preset) => ({
            value: preset.id,
            label: `${resolutionLabel(preset)} · ${preset.label}`,
          }))}
          onChange={resize}
        />
        <IconButton
          className="preview-capture-action"
          label={capturing ? '正在生成截图' : '截图插入'}
          title="截图"
          disabled={capturing || Boolean(captureDisabledReason)}
          onClick={onCapture}
        >
          {capturing ? (
            <LoaderCircle
              className="preview-spinner"
              size={14}
              aria-hidden="true"
            />
          ) : (
            <Camera size={14} aria-hidden="true" />
          )}
        </IconButton>
      </fieldset>
      {captureMessage && (
        <p
          className={`preview-capture-state${captureMessage === '已插入文档' ? ' is-success' : ''}`}
          role="status"
        >
          {captureMessage}
        </p>
      )}
      <div className="preview-slot" ref={slot}>
        {scale > 0 && (
          <div className="preview-device">
            <div className="device-scaled" style={size}>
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
          </div>
        )}
      </div>
    </div>
  );
}

function PreviewTabs({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <fieldset className="preview-tabs">
      <legend className="sr-only">{label}</legend>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </fieldset>
  );
}

interface HtmlPrototypeProps {
  project: Project;
  surfaceId?: string | undefined;
  onSurfaceChange: (id: string) => void;
  onCollapse?: (() => void) | undefined;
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
  onSurfaceChange,
  onCollapse,
  focused = false,
  onToggleFocus,
}: HtmlPrototypeProps) {
  const defaultFrame = project.htmlPrototype;
  const surfaces = defaultFrame?.surfaces ?? [];
  const selected = surfaces.find((surface) => surface.id === surfaceId);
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
              onChange={onSurfaceChange}
            />
          ) : (
            <div className="prototype-surface-single">
              <Device size={13} aria-hidden="true" />
              <span>{html.label}</span>
            </div>
          )}
          <span className="html-prototype-badge">离线原型</span>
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
          {!focused && (
            <IconButton
              label="折叠原型栏"
              title="收起"
              onClick={onCollapse}
              disabled={!onCollapse}
              data-panel-collapse
              aria-controls="panel-prototype"
              aria-expanded="true"
            >
              <PanelRightClose size={16} />
            </IconButton>
          )}
        </div>
      </header>
      <div className="prototype-board html-prototype-board" ref={stage}>
        <div className="html-prototype-stage">
          <div className="html-prototype-scaler" style={{ width, height }}>
            <iframe
              key={query.toString()}
              title={`${project.name} · ${html.label}`}
              src={`/api/projects/${encodeURIComponent(project.id)}/prototype?${query}`}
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
