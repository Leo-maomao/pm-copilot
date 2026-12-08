import type { Project } from '@pm-copilot/workbench-domain';
import {
  AppWindow,
  ArrowUpRight,
  Columns2,
  Crosshair,
  Expand,
  FileText,
  History,
  Maximize2,
  Minimize2,
  Monitor,
  PanelRightClose,
  RotateCcw,
  ScanLine,
  Smartphone,
  Tablet,
  X,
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
  focused: boolean;
  onView: (change: Partial<ProjectView>) => void;
  onCollapse: () => void;
  onFocus: () => void;
  onReference: (label: string) => void;
}

export function PrototypePane({
  project,
  view,
  focused,
  onView,
  onCollapse,
  onFocus,
  onReference,
}: PrototypeProps) {
  const selectedHistory = project?.history.find(
    (entry) => entry.id === view.historyId,
  );
  const prototype = selectedHistory?.prototype ?? project?.prototype;
  const surfaces = prototype?.surfaces ?? [];
  const surface =
    surfaces.find((item) => item.id === view.surfaceId) ?? surfaces[0];
  const comparison = surfaces.find(
    (item) => item.id === view.comparingSurface && item.id !== surface?.id,
  );
  const page =
    surface?.pages.find((item) => item.id === view.pageId) ?? surface?.pages[0];
  const state = page?.states.includes(view.previewState ?? '')
    ? view.previewState
    : undefined;
  const [controls, setControls] = useState<'history' | 'compare' | null>(null);
  const previewPath =
    project &&
    surface &&
    getPreviewPath(
      project.id,
      surface.id,
      page?.id,
      state,
      selectedHistory?.id,
      prototype?.revision,
    );
  const canCompare = surfaces.length > 1;
  function resizeSurface(surfaceId: string, viewportId: string) {
    onView({ viewportIds: { ...view.viewportIds, [surfaceId]: viewportId } });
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
          <IconButton
            label="原型版本历史"
            aria-expanded={controls === 'history'}
            className={controls === 'history' ? 'is-active' : ''}
            onClick={() =>
              setControls((value) => (value === 'history' ? null : 'history'))
            }
          >
            <History size={16} />
          </IconButton>
          <IconButton
            label="并排比较不同端"
            disabled={!canCompare}
            aria-expanded={controls === 'compare'}
            className={comparison || controls === 'compare' ? 'is-active' : ''}
            onClick={() =>
              setControls((value) => (value === 'compare' ? null : 'compare'))
            }
          >
            <Columns2 size={15} />
          </IconButton>
          <span className="tool-rule" />
          <IconButton
            label={focused ? '退出原型聚焦' : '聚焦原型'}
            onClick={onFocus}
          >
            {focused ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </IconButton>
          <IconButton label="折叠原型栏" onClick={onCollapse}>
            <PanelRightClose size={16} />
          </IconButton>
        </div>
      </header>
      {controls && (
        <div className="prototype-popover">
          <div className="popover-heading">
            <strong>{controls === 'history' ? '原型版本' : '临时对比'}</strong>
            <IconButton label="收起原型操作" onClick={() => setControls(null)}>
              <X size={14} />
            </IconButton>
          </div>
          {controls === 'history' ? (
            <div className="popover-list">
              <button
                type="button"
                aria-pressed={!selectedHistory}
                onClick={() => {
                  onView({ historyId: undefined });
                  setControls(null);
                }}
              >
                最新版本
              </button>
              {project?.history.map((entry) => (
                <button
                  type="button"
                  key={entry.id}
                  aria-pressed={entry.id === selectedHistory?.id}
                  onClick={() => {
                    onView({ historyId: entry.id });
                    setControls(null);
                  }}
                >
                  <span>{entry.label}</span>
                  <small>
                    {new Date(entry.at).toLocaleDateString('zh-CN')}
                  </small>
                </button>
              ))}
              {!project?.history.length && <p>暂无历史</p>}
            </div>
          ) : (
            <div className="popover-list">
              {surfaces
                .filter((item) => item.id !== surface?.id)
                .map((item) => (
                  <button
                    type="button"
                    key={item.id}
                    aria-pressed={item.id === comparison?.id}
                    onClick={() => {
                      onView({ comparingSurface: item.id });
                      setControls(null);
                    }}
                  >
                    {item.name}
                  </button>
                ))}
              {comparison && (
                <button
                  type="button"
                  onClick={() => {
                    onView({ comparingSurface: undefined });
                    setControls(null);
                  }}
                >
                  结束对比
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {surface && project ? (
        <>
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
                    onClick={() => {
                      if (item.id === surface.id) return;
                      onView({
                        surfaceId: item.id,
                        pageId: undefined,
                        previewState: undefined,
                        comparingSurface:
                          comparison?.id === item.id
                            ? undefined
                            : comparison?.id,
                      });
                    }}
                  >
                    <Device size={13} />
                    <span>{item.name}</span>
                  </button>
                );
              })}
            </fieldset>
            <div className="icon-row">
              <IconButton
                label="引用当前原型画面（按住 Alt 点选画面中的区域）"
                onClick={() =>
                  onReference(
                    [surface.name, page?.title, state]
                      .filter(Boolean)
                      .join(' / '),
                  )
                }
              >
                <Crosshair size={15} />
              </IconButton>
              {previewPath && (
                <a
                  className="icon-button"
                  href={previewPath}
                  aria-label="在新标签页打开原型"
                  title="在新标签页打开原型"
                  target="_blank"
                  rel="noreferrer"
                >
                  <ArrowUpRight size={16} />
                </a>
              )}
            </div>
          </div>
          {selectedHistory && (
            <div className="history-banner">
              <History size={13} />
              <span>历史回看：{selectedHistory.label}</span>
              <button
                type="button"
                onClick={() => onView({ historyId: undefined })}
              >
                返回最新
              </button>
            </div>
          )}
          <div
            className={`prototype-board ${comparison ? 'prototype-board--compare' : ''}`}
          >
            <DeviceFrame
              projectId={project.id}
              surface={surface}
              showSurfaceName={!!comparison}
              viewportId={view.viewportIds?.[surface.id]}
              resize={(next) => resizeSurface(surface.id, next)}
              page={page}
              state={state}
              historyId={selectedHistory?.id}
              revision={prototype?.revision}
              onFrameNavigate={(nextPage, nextState) =>
                onView({ pageId: nextPage, previewState: nextState })
              }
              onSelect={(label, location) =>
                onReference(
                  [surface.name, location ?? page?.title, label]
                    .filter(Boolean)
                    .join(' / '),
                )
              }
            />
            {comparison && (
              <DeviceFrame
                key={JSON.stringify([
                  project.id,
                  comparison.id,
                  page?.id,
                  selectedHistory?.id,
                  prototype?.revision,
                ])}
                projectId={project.id}
                surface={comparison}
                showSurfaceName
                viewportId={view.viewportIds?.[comparison.id]}
                resize={(next) => resizeSurface(comparison.id, next)}
                page={
                  comparison.pages.find((item) => item.id === page?.id) ??
                  comparison.pages[0]
                }
                historyId={selectedHistory?.id}
                revision={prototype?.revision}
                onSelect={(label, location) =>
                  onReference(
                    [comparison.name, location, label]
                      .filter(Boolean)
                      .join(' / '),
                  )
                }
              />
            )}
          </div>
          <footer className="prototype-footer">
            <SelectMenu
              label="原型页面"
              value={page?.id ?? ''}
              options={surface.pages.map((item) => ({
                value: item.id,
                label: item.title,
              }))}
              onChange={(next) =>
                onView({ pageId: next, previewState: undefined })
              }
              placement="above"
              icon={<FileText size={14} />}
            />
            {page && page.states.length > 0 && (
              <SelectMenu
                label="演示状态"
                value={state ?? ''}
                options={[
                  { value: '', label: '默认状态' },
                  ...page.states.map((value) => ({ value, label: value })),
                ]}
                onChange={(next) => onView({ previewState: next || undefined })}
                placement="above"
              />
            )}
          </footer>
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
  onSelect?: (label: string, location?: string | undefined) => void;
  projectId: string;
  surface: Surface;
  showSurfaceName?: boolean;
  viewportId?: string | undefined;
  resize: (id: string) => void;
  page?: Page | undefined;
  state?: string | undefined;
  historyId?: string | undefined;
  revision?: string | number | undefined;
  onFrameNavigate?: (
    nextPage?: string | undefined,
    nextState?: string | undefined,
  ) => void;
}

function DeviceFrame({
  projectId,
  surface,
  showSurfaceName = false,
  viewportId,
  resize,
  page,
  state,
  historyId,
  revision,
  onFrameNavigate,
  onSelect,
}: DeviceProps) {
  const slot = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [available, setAvailable] = useState<{
    width: number;
    height: number;
  }>();
  const [reload, setReload] = useState(0);
  const [localPageId, setLocalPageId] = useState<string>();
  const kind = deviceKind(surface);
  const options = viewportOptions(surface);
  const viewport = options.find(({ id }) => id === viewportId) ?? options[0];
  const currentPage = onFrameNavigate
    ? page
    : (surface.pages.find((item) => item.id === localPageId) ?? page);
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
        if (text) onSelect?.(text, location);
        return;
      }
      if (event.data?.type !== 'pm-workbench-navigate') return;
      const nextPage = surface.pages.find(
        (item) => item.id === event.data.pageId,
      );
      if (!nextPage) return;
      if (onFrameNavigate) onFrameNavigate(nextPage.id, undefined);
      else setLocalPageId(nextPage.id);
    }
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [onFrameNavigate, onSelect, surface.pages]);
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
    currentPage?.id,
    state,
    historyId,
    revision,
    true,
  );
  return (
    <div className="preview-column" data-device-kind={kind}>
      <div className="preview-device-bar">
        {showSurfaceName && (
          <span className="preview-device-platform">{surface.name}</span>
        )}
        <SelectMenu
          label={onFrameNavigate ? '设备分辨率' : `${surface.name}设备分辨率`}
          value={viewport.id}
          options={options.map((preset) => ({
            value: preset.id,
            label: `${preset.label} · ${resolutionLabel(preset)}`,
          }))}
          onChange={resize}
          icon={<ScanLine size={13} />}
        />
        <div className="preview-device-tools">
          <span className="preview-device-scale">
            {Math.round(scale * 100)}%
          </span>
          <IconButton
            label={
              onFrameNavigate ? '重新加载原型画面' : `重新加载${surface.name}`
            }
            onClick={() => setReload((value) => value + 1)}
          >
            <RotateCcw size={13} />
          </IconButton>
        </div>
      </div>
      <div className="preview-slot" ref={slot}>
        {scale > 0 && (
          <div className="preview-device">
            <div className="device-scaled" style={size}>
              <iframe
                ref={frame}
                key={`${path}:${reload}`}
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
