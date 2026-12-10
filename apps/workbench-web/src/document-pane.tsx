import { Input } from '@pm-copilot/ui';
import type { Doc } from '@pm-copilot/workbench-domain';
import {
  ArrowUpRight,
  FilePlus2,
  FileText,
  LoaderCircle,
  MessageSquare,
  RotateCw,
  Send,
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
import { inlineMarkdownText, sectionId } from './markdown';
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
  feishuConnected?: boolean;
  jump?: Jump | undefined;
  newDocumentKey?: string | undefined;
  onNewDocumentOpened: () => void;
  ref?: Ref<DocumentPaneHandle>;
  edits: DocumentEdits;
  onImageAvailabilityChange?: (available: boolean) => void;
  readPositions: Map<string, number>;
  onReadPosition: () => void;
  onNewDocument: () => void;
  onPublish: () => void;
  onReviewComments?: (() => void) | undefined;
  onRefresh?: (() => Promise<Doc | undefined>) | undefined;
  onNotice: (message: string) => void;
}

export function DocumentPane({
  doc,
  projectId,
  projectName,
  enabled,
  feishuConnected = false,
  jump,
  newDocumentKey,
  onNewDocumentOpened,
  ref,
  edits,
  onImageAvailabilityChange,
  readPositions,
  onReadPosition,
  onNewDocument,
  onPublish,
  onReviewComments,
  onRefresh,
  onNotice,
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
  const isFeishuBound = Boolean(doc?.publication || doc?.source?.owned);
  const canRefresh = Boolean(isFeishuBound && onRefresh);
  const publicationLabel = !feishuConnected
    ? '发布预览'
    : isFeishuBound
      ? '更新飞书'
      : '发布到飞书';
  const saving = operation === 'save' || (Boolean(draft) && !error);
  const automaticRefresh = useRef('');
  const refreshRef = useRef(onRefresh);
  refreshRef.current = onRefresh;
  const refresh = edits.refresh;
  useLayoutEffect(() => {
    if (!canRefresh || !projectId || !docId || !refreshRef.current) {
      automaticRefresh.current = '';
      return;
    }
    if (automaticRefresh.current === key) return;
    automaticRefresh.current = key;
    void refresh(projectId, docId, refreshRef.current);
  }, [canRefresh, docId, key, projectId, refresh]);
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
      (automaticRefresh.current === key &&
        edits.getSnapshot()[key]?.operation === 'refresh') ||
      operation
    )
      return;
    completedJump.current = jump;
    const targetId = jump.section ? sectionId(jump.section) : undefined;
    const displayedId = jump.section
      ? sectionId(inlineMarkdownText(jump.section))
      : undefined;
    const heading = targetId
      ? Array.from(
          container.querySelectorAll<HTMLElement>(
            '.doc-body :is(h1, h2, h3, h4, h5, h6)',
          ),
        ).find(
          (candidate) =>
            candidate.id === targetId ||
            sectionId(candidate.textContent ?? '') === displayedId,
        )
      : undefined;
    container.scrollTop = heading
      ? container.scrollTop +
        heading.getBoundingClientRect().top -
        container.getBoundingClientRect().top -
        14
      : 0;
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    } else if (!jump.section) {
      titleInput.current?.focus({ preventScroll: true });
    }
  }, [edits.getSnapshot, jump, key, operation]);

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
          {doc && (
            <div className="doc-header-actions">
              <button
                type="button"
                className={`${feishuConnected ? 'primary-button' : 'secondary-button'} doc-publish-button`}
                data-saving={saving ? 'true' : 'false'}
                aria-label={saving ? '保存中' : publicationLabel}
                disabled={Boolean(operation || draft)}
                onClick={onPublish}
              >
                <span className="doc-publish-icon" aria-hidden="true">
                  <Send size={13} className="doc-action-publish" />
                  <LoaderCircle
                    size={14}
                    className="doc-action-save doc-save-spinner"
                  />
                </span>
                <span className="doc-publish-label">
                  <span className="doc-action-publish">{publicationLabel}</span>
                  <span className="doc-action-save">保存中…</span>
                </span>
              </button>
            </div>
          )}
        </div>
      </header>
      {doc && <div className="doc-formatting-host" ref={setToolbarHost} />}
      {doc && current ? (
        <section
          className="document-scroll"
          aria-label="文档内容"
          ref={reader}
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
                readOnly={operation === 'refresh'}
                onCompositionStart={() => setBodyComposing(true)}
                onCompositionEnd={() => setBodyComposing(false)}
                onChange={(event) =>
                  updateDraft({ metadata: { title: event.target.value } })
                }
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
              <DocumentSourceActions
                doc={doc}
                locked={Boolean(operation || draft)}
                onRefresh={
                  onRefresh && projectId
                    ? () => void edits.refresh(projectId, doc.id, onRefresh)
                    : undefined
                }
                onReviewComments={onReviewComments}
              />
              {error && (
                <p className="inline-error doc-notice" role="alert">
                  {error}{' '}
                  <button
                    className="doc-retry-link"
                    type="button"
                    onClick={save}
                  >
                    重试保存
                  </button>
                </p>
              )}
              {operation === 'refresh' && (
                <p className="doc-notice muted" role="status">
                  正在读取飞书正文…
                </p>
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
                locked={operation === 'refresh'}
                onChange={(richBody) => updateDraft({ richBody })}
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
          {enabled && (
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

function httpsUrl(url: string | undefined) {
  if (!url) return undefined;
  try {
    const link = new URL(url);
    return link.protocol === 'https:' && !link.username && !link.password
      ? url
      : undefined;
  } catch {
    return undefined;
  }
}

function DocumentSourceActions({
  doc,
  locked,
  onRefresh,
  onReviewComments,
}: {
  doc: Doc;
  locked: boolean;
  onRefresh: (() => void) | undefined;
  onReviewComments: (() => void) | undefined;
}) {
  const publishedUrl = httpsUrl(doc.publication?.url);
  const sourceUrl = httpsUrl(doc.source?.url);
  const reviewComments = doc.publication ? onReviewComments : undefined;
  if (!publishedUrl && !sourceUrl && !onRefresh && !reviewComments) return null;

  return (
    <fieldset className="doc-source-actions" aria-label="飞书文档操作">
      {publishedUrl && (
        <a href={publishedUrl} target="_blank" rel="noreferrer">
          <ArrowUpRight size={13} aria-hidden="true" /> 打开飞书文档
        </a>
      )}
      {sourceUrl && sourceUrl !== publishedUrl && (
        <a href={sourceUrl} target="_blank" rel="noreferrer">
          <ArrowUpRight size={13} aria-hidden="true" />
          {doc.source?.owned && !publishedUrl ? '打开飞书文档' : '查看原始来源'}
        </a>
      )}
      {onRefresh && (
        <button type="button" onClick={onRefresh} disabled={locked}>
          <RotateCw size={13} aria-hidden="true" /> 读取飞书正文
        </button>
      )}
      {reviewComments && (
        <button type="button" onClick={reviewComments}>
          <MessageSquare size={13} aria-hidden="true" /> 飞书评论
        </button>
      )}
    </fieldset>
  );
}
