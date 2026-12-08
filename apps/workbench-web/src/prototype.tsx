import type { Project } from '@pm-copilot/workbench-domain';
import {
  AppWindow,
  ArrowUpRight,
  ChevronDown,
  Columns2,
  Crosshair,
  Expand,
  History,
  Maximize2,
  Minimize2,
  Monitor,
  PanelRightClose,
  RotateCcw,
  Smartphone,
  Tablet,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { IconButton, PreviewSize } from './controls';
import type { ProjectView } from './state';

type Surface = Project['prototype']['surfaces'][number];
type Page = Surface['pages'][number];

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
                最新版本{' '}
                {prototype && !selectedHistory && <small>当前查看</small>}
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
              {!project?.history.length && <p>已确认的历史版本会留在这里。</p>}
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
            <fieldset className="segmented device-tabs">
              <legend className="sr-only">原型演示端</legend>
              {surfaces.map((item) => {
                const Device =
                  item.width <= 500
                    ? Smartphone
                    : item.width < 900
                      ? Tablet
                      : Monitor;
                return (
                  <button
                    type="button"
                    key={item.id}
                    title={item.name}
                    aria-pressed={item.id === surface.id}
                    onClick={() =>
                      onView({
                        surfaceId: item.id,
                        pageId: undefined,
                        previewState: undefined,
                        comparingSurface:
                          comparison?.id !== item.id
                            ? comparison?.id
                            : undefined,
                      })
                    }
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
            <label className="inline-select" title="选择页面">
              <span className="sr-only">原型页面</span>
              <select
                value={page?.id ?? ''}
                onChange={(event) =>
                  onView({
                    pageId: event.target.value,
                    previewState: undefined,
                  })
                }
              >
                {surface.pages.map((item) => (
                  <option value={item.id} key={item.id}>
                    {item.title}
                  </option>
                ))}
              </select>
              <ChevronDown size={12} />
            </label>
            {page && page.states.length > 0 && (
              <label
                className="inline-select variant-select"
                title="选择演示状态"
              >
                <span className="sr-only">演示状态</span>
                <select
                  value={state ?? ''}
                  onChange={(event) =>
                    onView({ previewState: event.target.value || undefined })
                  }
                >
                  <option value="">默认状态</option>
                  {page.states.map((item) => (
                    <option value={item} key={item}>
                      {item}
                    </option>
                  ))}
                </select>
                <ChevronDown size={12} />
              </label>
            )}
            <span className="prototype-stamp">
              <i /> 仅本地预览
            </span>
          </footer>
        </>
      ) : (
        <div className="prototype-board prototype-board--empty">
          <div className="prototype-empty">
            <div className="empty-mark">
              <Expand size={21} />
            </div>
            <strong>还没有可预览的原型</strong>
            <p>在会话中确认核心流程后，让 AI 生成交互原型。</p>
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
  page,
  state,
  historyId,
  revision,
  onFrameNavigate,
  onSelect,
}: DeviceProps) {
  const wrap = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [available, setAvailable] = useState(420);
  const [reload, setReload] = useState(0);
  const [localPageId, setLocalPageId] = useState<string>();
  const currentPage = onFrameNavigate
    ? page
    : (surface.pages.find((item) => item.id === localPageId) ?? page);
  useEffect(() => {
    const element = wrap.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setAvailable(entry.contentRect.width);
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
  const size = PreviewSize({ viewport: surface, available });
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
    <div
      ref={wrap}
      className={`device-card ${surface.width <= 500 ? 'device-card--mobile' : ''}`}
      style={{ maxWidth: surface.width + 2 }}
    >
      <div className="device-chrome">
        <span className="window-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span className="device-chrome-title">{surface.name}</span>
        <IconButton
          label="重新加载原型画面"
          onClick={() => setReload((value) => value + 1)}
        >
          <RotateCcw size={12} />
        </IconButton>
      </div>
      <div className="device-scaled" style={size}>
        <iframe
          ref={frame}
          key={`${path}:${reload}`}
          src={path}
          title={`${surface.name}交互原型`}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          width={surface.width}
          height={surface.height}
        />
      </div>
      <div className="device-caption">
        <span>
          {surface.width} × {surface.height}
        </span>
        <span>
          {Math.round(
            Number((size as Record<string, unknown>)['--preview-scale']) * 100,
          )}
          %
        </span>
      </div>
    </div>
  );
}
