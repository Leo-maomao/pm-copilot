import { Input } from '@pm-copilot/ui';
import type { Doc } from '@pm-copilot/workbench-domain';
import {
  AlertTriangle,
  Check,
  FilePlus2,
  FileText,
  Link,
  X,
} from 'lucide-react';
import {
  type Ref,
  useCallback,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  DocumentBody,
  type PrepareImageInsertion,
  type RichBodyDraft,
} from './document-editor';
import type { DocumentEdits } from './document-edits';
import { documentEditKey } from './document-save-queue';
import { ImageViewer } from './image-viewer';
import { headingElement, scrollToHeading } from './markdown';
import { SelectMenu } from './select-menu';
import { showError } from './state';
import './document-pane.css';

export { useDocumentEdits } from './document-edits';

export interface Jump {
  token: number;
  section?: string | undefined;
}
export interface DocumentPaneHandle {
  prepareImageInsertion: PrepareImageInsertion;
}

interface DocumentPaneProps {
  projectId?: string | undefined;
  projectName?: string | undefined;
  doc?: Doc | undefined;
  enabled: boolean;
  readOnly?: boolean | undefined;
  onCopyLink?: (() => Promise<void>) | undefined;
  jump?: Jump | undefined;
  newDocumentKey?: string | undefined;
  onNewDocumentOpened: () => void;
  ref?: Ref<DocumentPaneHandle>;
  edits: DocumentEdits;
  onImageAvailabilityChange?: (available: boolean) => void;
  readPositions: Map<string, number>;
  onReadPosition: () => void;
  onNewDocument: () => void;
  onNotice: (message: string) => void;
  prototypeSurfaces?: readonly PrototypeSurfaceChoice[] | undefined;
  htmlPrototypeSurfaces?: readonly { id: string; name: string }[] | undefined;
  onPrototypeRoute?: ((route: Doc['prototypeRoute']) => void) | undefined;
}

export interface PrototypeSurfaceChoice {
  id: string;
  name: string;
  pages: readonly {
    id: string;
    title: string;
    states: readonly string[];
  }[];
}

export function DocumentPane({
  doc,
  projectId,
  projectName,
  enabled,
  readOnly = false,
  onCopyLink,
  jump,
  newDocumentKey,
  onNewDocumentOpened,
  ref,
  edits,
  onImageAvailabilityChange,
  readPositions,
  onReadPosition,
  onNewDocument,
  onNotice,
  prototypeSurfaces,
  htmlPrototypeSurfaces,
  onPrototypeRoute,
}: DocumentPaneProps) {
  const reader = useRef<HTMLDivElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const imageInsertion = useRef<PrepareImageInsertion>(undefined);
  const registerInsertion = useCallback(
    (prepare?: PrepareImageInsertion) => {
      imageInsertion.current = prepare;
      onImageAvailabilityChange?.(Boolean(prepare));
    },
    [onImageAvailabilityChange],
  );
  useImperativeHandle(
    ref,
    () => ({ prepareImageInsertion: () => imageInsertion.current?.() }),
    [],
  );
  const editorId = useId();
  const [toolbarHost, setToolbarHost] = useState<HTMLDivElement | null>(null);
  const [viewerImage, setViewerImage] = useState<{
    src: string;
    alt: string;
  }>();
  const docId = doc?.id;
  const key = documentEditKey(projectId, docId);
  const { pauseAutoSave, resumeAutoSave } = edits;
  const setBodyComposing = useCallback(
    (isComposing: boolean) => {
      if (!projectId || !docId) return;
      if (isComposing) pauseAutoSave(projectId, docId);
      else resumeAutoSave(projectId, docId);
    },
    [docId, pauseAutoSave, projectId, resumeAutoSave],
  );
  useLayoutEffect(
    () => () => {
      if (projectId && docId) resumeAutoSave(projectId, docId);
    },
    [docId, projectId, resumeAutoSave],
  );
  const { draft, base, richBody, operation, error } = edits.views[key] ?? {};
  const current = draft ?? doc;
  const currentRoute = current?.prototypeRoute ?? undefined;
  const [copied, setCopied] = useState(false);
  useLayoutEffect(() => {
    if (reader.current && key)
      reader.current.scrollTop = readPositions.get(key) ?? 0;
  }, [key, readPositions]);

  useLayoutEffect(() => {
    if (!key || key !== newDocumentKey || !titleInput.current) return;
    titleInput.current.focus({ preventScroll: true });
    titleInput.current.select();
    onNewDocumentOpened();
  }, [key, newDocumentKey, onNewDocumentOpened]);

  const completedJump = useRef<Jump | undefined>(undefined);
  useLayoutEffect(() => {
    const container = reader.current;
    if (
      !container ||
      !key ||
      !jump ||
      completedJump.current === jump ||
      operation
    )
      return;
    const section = jump.section;
    if (!section) {
      completedJump.current = jump;
      container.scrollTop = 0;
      titleInput.current?.focus({ preventScroll: true });
      return;
    }
    let frame = 0;
    const started = performance.now();
    const attempt = () => {
      const heading = headingElement(container, section);
      if (heading) {
        completedJump.current = jump;
        scrollToHeading(container, heading);
        container.tabIndex = -1;
        container.focus({ preventScroll: true });
        return;
      }
      if (performance.now() - started < 1200) {
        frame = requestAnimationFrame(attempt);
      } else {
        // The anchor may refer to content that no longer exists. Keep the
        // reader's current position instead of jumping to the document top.
        completedJump.current = jump;
      }
    };
    attempt();
    return () => cancelAnimationFrame(frame);
  }, [jump, key, operation]);

  function save() {
    if (projectId && docId)
      void edits.flush(projectId, docId).catch(() => {
        // The queue exposes the error in the document header and keeps the draft.
      });
  }

  function updateDraft(
    change:
      | { metadata: { title: string } }
      | { richBody: RichBodyDraft | undefined },
  ) {
    if (projectId && doc) edits.edit(projectId, doc, change);
  }

  return (
    <section
      className="document-pane pane"
      id="panel-document"
      aria-label="文档"
    >
      <header className="pane-header">
        <nav className="pane-title doc-breadcrumb-path" aria-label="文档路径">
          <FileText size={16} aria-hidden="true" />
          {current ? (
            <ol>
              <li className="doc-breadcrumb-root">{projectName ?? '资料'}</li>
              <li className="doc-breadcrumb-category">{current.category}</li>
              <li className="doc-breadcrumb-title" aria-current="page">
                {current.title || '未命名文档'}
              </li>
            </ol>
          ) : (
            <span className="doc-breadcrumb-empty">文档</span>
          )}
        </nav>
        <div className="icon-row">
          {doc && onCopyLink && (
            <div className="doc-header-actions">
              <button
                type="button"
                className="secondary-button glass-container doc-publish-button"
                aria-label={copied ? '已复制分享链接' : '分享链接'}
                onClick={() => {
                  setCopied(false);
                  void onCopyLink().then(
                    () => {
                      setCopied(true);
                      window.setTimeout(() => setCopied(false), 2200);
                    },
                    (reason: unknown) => onNotice(showError(reason)),
                  );
                }}
              >
                <span className="doc-publish-icon" aria-hidden="true">
                  {copied ? <Check size={13} /> : <Link size={13} />}
                </span>
                <span className="doc-publish-label">
                  {copied ? '已复制链接' : '分享链接'}
                </span>
              </button>
            </div>
          )}
        </div>
      </header>
      {error && !readOnly && (
        <div className="doc-save-alert" role="alert">
          <AlertTriangle size={15} aria-hidden="true" />
          <span className="doc-save-alert-text">{error}</span>
          <button className="doc-retry-link" type="button" onClick={save}>
            重试保存
          </button>
        </div>
      )}
      {doc && !readOnly && (
        <div className="doc-formatting-host" ref={setToolbarHost} />
      )}
      {doc && current ? (
        <section
          className="document-scroll"
          aria-label="文档内容"
          ref={reader}
          onClickCapture={(event) => {
            if (
              event.button !== 0 ||
              event.metaKey ||
              event.ctrlKey ||
              event.shiftKey ||
              event.altKey
            )
              return;
            const anchor =
              event.target instanceof Element
                ? event.target.closest<HTMLAnchorElement>('a[href]')
                : null;
            const href = anchor?.getAttribute('href');
            if (
              !anchor ||
              !event.currentTarget.contains(anchor) ||
              !href?.startsWith('#') ||
              href.length < 2
            )
              return;
            const heading = headingElement(event.currentTarget, href.slice(1));
            if (!heading) return;
            event.preventDefault();
            event.stopPropagation();
            scrollToHeading(event.currentTarget, heading);
            event.currentTarget.tabIndex = -1;
            event.currentTarget.focus({ preventScroll: true });
          }}
          onDoubleClick={(event) => {
            const image =
              event.target instanceof HTMLImageElement ? event.target : null;
            if (!image) return;
            event.preventDefault();
            setViewerImage({
              src: image.currentSrc || image.src,
              alt: image.alt || '文档图片',
            });
          }}
          onScroll={(event) => {
            if (!key) return;
            readPositions.set(key, event.currentTarget.scrollTop);
            onReadPosition();
          }}
        >
          <article className="document-article" key={key}>
            <form
              id={editorId}
              autoComplete="off"
              onKeyDownCapture={(event) => {
                if (
                  event.key.toLowerCase() === 's' &&
                  (event.metaKey || event.ctrlKey)
                ) {
                  event.preventDefault();
                  event.stopPropagation();
                  save();
                }
              }}
              onSubmit={(event) => {
                event.preventDefault();
                save();
              }}
            >
              <Input
                className="document-title-input ui-input--borderless"
                aria-label="文档标题"
                autoComplete="off"
                ref={titleInput}
                value={current.title}
                placeholder="未命名文档"
                maxLength={180}
                readOnly={readOnly}
                onCompositionStart={() => setBodyComposing(true)}
                onCompositionEnd={() => setBodyComposing(false)}
                onChange={(event) => {
                  if (readOnly) return;
                  updateDraft({ metadata: { title: event.target.value } });
                }}
                onKeyDown={(event) => {
                  if (
                    event.key !== 'Enter' ||
                    event.nativeEvent.isComposing ||
                    event.keyCode === 229
                  )
                    return;
                  event.preventDefault();
                  reader.current
                    ?.querySelector<HTMLElement>('.doc-rich-body')
                    ?.focus();
                }}
              />
              {(onPrototypeRoute || currentRoute) && (
                <DocumentPrototypeRoute
                  readOnly={readOnly}
                  route={currentRoute}
                  surfaces={prototypeSurfaces}
                  htmlSurfaces={htmlPrototypeSurfaces}
                  onCommit={onPrototypeRoute}
                />
              )}
              <DocumentBody
                revision={base?.revision ?? doc.revision}
                preserveDraft={Boolean(draft)}
                body={base?.body ?? doc.body}
                title={base?.title ?? doc.title}
                draftBody={draft?.body}
                snapshot={richBody}
                projectId={projectId}
                onNotice={onNotice}
                locked={readOnly}
                onChange={(richBody) => {
                  if (readOnly) return;
                  updateDraft({ richBody });
                }}
                onCompositionChange={setBodyComposing}
                toolbarHost={toolbarHost}
                onImageInsertionChange={registerInsertion}
              />
            </form>
          </article>
        </section>
      ) : (
        <div className="pane-empty">
          <div className="empty-mark">
            <FileText size={21} />
          </div>
          <strong>未打开文档</strong>
          {enabled && !readOnly && (
            <button
              className="secondary-button"
              type="button"
              onClick={onNewDocument}
            >
              <FilePlus2 size={14} />
              新建文档
            </button>
          )}
        </div>
      )}
      {viewerImage && (
        <ImageViewer
          src={viewerImage.src}
          alt={viewerImage.alt}
          onClose={() => setViewerImage(undefined)}
        />
      )}
    </section>
  );
}

function DocumentPrototypeRoute({
  readOnly,
  route,
  surfaces,
  htmlSurfaces,
  onCommit,
}: {
  readOnly: boolean;
  route: Doc['prototypeRoute'] | undefined;
  surfaces: readonly PrototypeSurfaceChoice[] | undefined;
  htmlSurfaces: readonly { id: string; name: string }[] | undefined;
  onCommit?: ((route: Doc['prototypeRoute']) => void) | undefined;
}) {
  const html = htmlSurfaces !== undefined;
  const htmlSurface =
    htmlSurfaces?.find((item) => item.id === route?.surfaceId) ??
    htmlSurfaces?.[0];
  const surface =
    surfaces?.find((item) => item.id === route?.surfaceId) ?? surfaces?.[0];
  const page =
    surface?.pages.find((item) => item.id === route?.pageId) ??
    (route?.pageId ? undefined : surface?.pages[0]);
  const states = page?.states ?? [];
  const state =
    route?.state && states.includes(route.state) ? route.state : undefined;
  const routeValue = route?.route ?? '';
  const summary = html
    ? [htmlSurface?.name, routeValue]
    : [surface?.name, page?.title, state, routeValue];
  function commit(
    change: Partial<{
      [K in keyof NonNullable<Doc['prototypeRoute']>]:
        | NonNullable<Doc['prototypeRoute']>[K]
        | undefined;
    }>,
  ) {
    if (!onCommit) return;
    const next: NonNullable<Doc['prototypeRoute']> = {};
    for (const key of ['surfaceId', 'pageId', 'state', 'route'] as const) {
      const value = key in change ? change[key] : route?.[key];
      if (value !== undefined) next[key] = value;
    }
    onCommit(Object.keys(next).length ? next : undefined);
  }
  if (readOnly) {
    return (
      <p className="doc-prototype-route">
        <span>默认原型</span>
        {summary.filter(Boolean).join(' · ') || '未绑定，沿用当前原型状态'}
      </p>
    );
  }
  if (html) {
    return (
      <div className="doc-prototype-route">
        <span className="doc-route-label">默认原型</span>
        {htmlSurfaces && htmlSurfaces.length > 1 && (
          <SelectMenu
            className="doc-route-surface"
            label="默认原型端"
            value={htmlSurface?.id ?? ''}
            valueLabel={htmlSurface?.name ?? '默认端'}
            options={htmlSurfaces.map((item) => ({
              value: item.id,
              label: item.name,
            }))}
            onChange={(surfaceId) =>
              commit({ surfaceId: surfaceId || undefined })
            }
          />
        )}
        <div className="doc-route-input">
          <Input
            aria-label="需求默认 HTML 原型路由"
            placeholder="例如 /membership"
            defaultValue={routeValue}
            key={`${routeValue}:${htmlSurface?.id ?? ''}`}
            maxLength={500}
            onBlur={(event) => {
              commit({ route: event.currentTarget.value.trim() || undefined });
            }}
          />
        </div>
        {route && (
          <button
            type="button"
            className="doc-route-clear"
            aria-label="清除需求默认原型路由"
            onClick={() => onCommit?.(undefined)}
          >
            <X size={12} aria-hidden="true" />
            清除
          </button>
        )}
      </div>
    );
  }
  if (!surfaces?.length) return null;
  return (
    <div className="doc-prototype-route">
      <span className="doc-route-label">默认原型</span>
      <SelectMenu
        className="doc-route-surface"
        label="默认原型端"
        value={surface?.id ?? ''}
        valueLabel={surface?.name ?? '选择原型端'}
        options={surfaces.map((item) => ({
          value: item.id,
          label: item.name,
        }))}
        onChange={(surfaceId) =>
          commit({ surfaceId, pageId: undefined, state: undefined })
        }
      />
      <SelectMenu
        className="doc-route-page"
        label="默认原型页面"
        value={page?.id ?? ''}
        valueLabel={page?.title ?? '选择页面'}
        options={(surface?.pages ?? []).map((item) => ({
          value: item.id,
          label: item.title,
        }))}
        onChange={(pageId) =>
          commit({ surfaceId: surface?.id, pageId, state: undefined })
        }
      />
      {states.length > 1 && (
        <SelectMenu
          className="doc-route-state"
          label="默认演示状态"
          value={state ?? ''}
          valueLabel={state ?? '默认状态'}
          options={[
            { value: '', label: '默认状态' },
            ...states.map((value) => ({ value, label: value })),
          ]}
          onChange={(value) =>
            commit({
              surfaceId: surface?.id,
              pageId: page?.id,
              state: value || undefined,
            })
          }
        />
      )}
      {route && (
        <button
          type="button"
          className="doc-route-clear"
          aria-label="清除需求默认原型路由"
          onClick={() => onCommit?.(undefined)}
        >
          <X size={12} aria-hidden="true" />
          清除
        </button>
      )}
    </div>
  );
}
