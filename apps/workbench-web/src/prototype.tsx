import type { Project } from '@pm-copilot/workbench-domain';
import {
  AppWindow,
  Camera,
  Crosshair,
  Expand,
  FileText,
  LoaderCircle,
  Monitor,
  MoreHorizontal,
  PanelRightClose,
  ScanLine,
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
import { IconButton, PanelFullscreenButton } from './controls';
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
  focused: boolean;
  onView: (change: Partial<ProjectView>) => void;
  onCollapse?: (() => void) | undefined;
  onFocus: () => void;
  onReference: (label: string) => void;
  onCapture: (snapshot: PreviewSnapshot) => Promise<void>;
}

export interface PreviewSnapshot {
  surfaceId: string;
  title: string;
  width: number;
  height: number;
  pageId: string;
  state: string;
  fields: { label: string; value: string }[];
  clicked: string[];
  result: string;
  scrollY: number;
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
  focused,
  onView,
  onCollapse,
  onFocus,
  onReference,
  onCapture,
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
    if (capturing || !surface || !captureCurrent.current) return;
    setCapturing(true);
    setCaptureMessage('');
    try {
      const snapshot = await captureCurrent.current();
      await onCapture({
        ...snapshot,
        surfaceId: surface.id,
        title: surface.name,
      });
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
        <div className="pane-title">
          <AppWindow size={16} />
          <h2>交互原型</h2>
        </div>
        <div className="icon-row">
          <PanelFullscreenButton active={focused} onToggle={onFocus} />
          <IconButton
            label="折叠原型栏"
            onClick={onCollapse}
            disabled={!onCollapse}
          >
            <PanelRightClose size={16} />
          </IconButton>
        </div>
      </header>
      {surface ? (
        <>
          {surfaces.length > 1 && (
            <div className="prototype-toolbar">
              <fieldset className="device-tabs">
                <legend className="sr-only">原型演示端</legend>
                {surfaces.map((item) => {
                  const Device = iconFor(deviceKind(item));
                  return (
                    <button
                      type="button"
                      key={item.id}
                      title={item.name}
                      aria-pressed={item.id === surface.id}
                      onClick={() => changePlatform(item)}
                    >
                      <Device size={13} />
                      <span>{item.name}</span>
                    </button>
                  );
                })}
              </fieldset>
            </div>
          )}
          <div className="prototype-board">{renderFrame(surface)}</div>
        </>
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
  revision?: string | number | undefined;
  onFrameNavigate: (nextPage: string, nextState?: string | undefined) => void;
  captureRef: { current: (() => Promise<PreviewSnapshot>) | undefined };
  onCapture: () => void;
  capturing: boolean;
  captureMessage: string;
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
    if (!viewport) return;
    const captureViewport = viewport;
    captureRef.current = () =>
      new Promise<PreviewSnapshot>((resolve, reject) => {
        const target = frame.current?.contentWindow;
        if (!target) {
          reject(new Error('原型画面尚未加载完成'));
          return;
        }
        const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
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
          const fields = Array.isArray(event.data.fields)
            ? event.data.fields
                .filter(
                  (field: unknown): field is { label: string; value: string } =>
                    Boolean(
                      field &&
                        typeof field === 'object' &&
                        'label' in field &&
                        'value' in field &&
                        typeof field.label === 'string' &&
                        typeof field.value === 'string',
                    ),
                )
                .slice(0, 30)
            : [];
          resolve({
            surfaceId: surface.id,
            title: surface.name,
            width: captureViewport.width,
            height: captureViewport.height,
            pageId:
              typeof event.data.pageId === 'string'
                ? event.data.pageId
                : (page?.id ?? ''),
            state:
              typeof event.data.state === 'string'
                ? event.data.state
                : (state ?? page?.states[0] ?? ''),
            fields,
            clicked: Array.isArray(event.data.clicked)
              ? event.data.clicked
                  .filter(
                    (item: unknown): item is string => typeof item === 'string',
                  )
                  .slice(0, 20)
              : [],
            result:
              typeof event.data.result === 'string'
                ? event.data.result.slice(0, 1000)
                : '',
            scrollY:
              typeof event.data.scrollY === 'number' &&
              Number.isFinite(event.data.scrollY)
                ? Math.max(0, Math.round(event.data.scrollY))
                : 0,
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
    page?.id,
    page?.states,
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
      <div className="preview-controls">
        <div className="preview-page-controls">
          {surface.pages.length > 1 ? (
            <SelectMenu
              label="原型页面"
              value={page?.id ?? ''}
              options={surface.pages.map((item) => ({
                value: item.id,
                label: item.title,
              }))}
              onChange={(id) => {
                if (id !== page?.id) onFrameNavigate(id);
              }}
              icon={<FileText size={14} />}
            />
          ) : (
            <span className="preview-page-name" title={page?.title}>
              <FileText size={14} />
              <span>{page?.title}</span>
            </span>
          )}
          {page && page.states.length > 1 && (
            <SelectMenu
              label="演示状态"
              value={state ?? page.states[0] ?? ''}
              options={page.states.map((value, index) => ({
                value,
                label: index === 0 ? '默认状态' : value,
              }))}
              onChange={(next) => onFrameNavigate(page.id, next)}
            />
          )}
        </div>
        <div className="preview-device-bar">
          <SelectMenu
            label="设备分辨率"
            value={viewport.id}
            options={options.map((preset) => ({
              value: preset.id,
              label: `${resolutionLabel(preset)} · ${preset.label}`,
            }))}
            onChange={resize}
            icon={<ScanLine size={13} />}
          />
          <div className="preview-device-tools">
            <button
              type="button"
              className="preview-capture-button"
              disabled={capturing}
              onClick={onCapture}
            >
              {capturing ? (
                <LoaderCircle className="preview-spinner" size={14} />
              ) : (
                <Camera size={14} />
              )}
              <span>{capturing ? '生成中…' : '截图插入'}</span>
            </button>
            <details className="preview-more">
              <summary aria-label="更多原型操作">
                <MoreHorizontal size={15} />
              </summary>
              <div>
                <button
                  type="button"
                  onClick={() => onSelect(state, page?.title)}
                >
                  <Crosshair size={14} />
                  引用当前画面
                </button>
              </div>
            </details>
          </div>
        </div>
        {captureMessage && (
          <p
            className={`preview-capture-state${captureMessage === '已插入文档' ? ' is-success' : ''}`}
            role="status"
          >
            {captureMessage}
          </p>
        )}
      </div>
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
