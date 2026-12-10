import { Input } from '@pm-copilot/ui';
import type { Doc } from '@pm-copilot/workbench-domain';
import {
  AlertCircle,
  ArrowUpRight,
  FilePlus2,
  FileText,
  LoaderCircle,
  MessageSquare,
  PanelTopClose,
  RotateCw,
  Send,
} from 'lucide-react';
import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { IconButton, PanelFullscreenButton } from './controls';
import {
  DocumentBody,
  type RichBodyDraft,
  renameMirroredHeading,
} from './document-editor';
import { inlineMarkdownText, sectionId } from './markdown';
import { showError } from './state';
import './document-pane.css';

export interface Jump {
  token: number;
  section?: string | undefined;
}
type DocumentDraft = Pick<
  Doc,
  'title' | 'category' | 'body' | 'revision' | 'status' | 'priority'
>;

function startDocumentDraft(doc: Doc): DocumentDraft {
  const { title, category, body, revision, status, priority } = doc;
  return { title, category, body, revision, status, priority };
}

function sameDraft(first: DocumentDraft, second: DocumentDraft) {
  return (Object.keys(first) as (keyof DocumentDraft)[]).every(
    (key) => first[key] === second[key],
  );
}

type DocumentOperation = 'save' | 'refresh';

export interface DocumentEditorView {
  draft?: DocumentDraft;
  base?: DocumentDraft;
  editorRevision?: string;
  richBody?: RichBodyDraft;
  operation?: DocumentOperation;
  error?: string;
}

interface DocumentPaneProps {
  projectId?: string | undefined;
  doc?: Doc | undefined;
  enabled: boolean;
  feishuConnected?: boolean;
  focused: boolean;
  jump?: Jump | undefined;
  newDocumentKey?: string | undefined;
  onNewDocumentOpened: () => void;
  editorViews: Record<string, DocumentEditorView>;
  setEditorViews: Dispatch<SetStateAction<Record<string, DocumentEditorView>>>;
  insertImageRef?: RefObject<
    ((path: string, alt: string) => boolean) | undefined
  >;
  readPositions: Map<string, number>;
  onReadPosition: () => void;
  onCollapse?: (() => void) | undefined;
  onFocus: () => void;
  onNewDocument: () => void;
  onPublish: () => void;
  onReviewComments?: (() => void) | undefined;
  onRefresh?: (() => Promise<Doc | undefined>) | undefined;
  onNotice: (message: string) => void;
  onSave: (draft: DocumentDraft) => Promise<Doc>;
}

export function DocumentPane({
  doc,
  projectId,
  enabled,
  feishuConnected = false,
  focused,
  jump,
  newDocumentKey,
  onNewDocumentOpened,
  editorViews,
  setEditorViews,
  insertImageRef,
  readPositions,
  onReadPosition,
  onCollapse,
  onFocus,
  onNewDocument,
  onPublish,
  onReviewComments,
  onRefresh,
  onNotice,
  onSave,
}: DocumentPaneProps) {
  const reader = useRef<HTMLDivElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const validateBody = useRef<(() => boolean) | undefined>(undefined);
  const editorId = useId();
  const [toolbarHost, setToolbarHost] = useState<HTMLDivElement | null>(null);
  const key = doc ? `${projectId ?? 'unknown'}/${doc.id}` : '';
  const { draft, base, editorRevision, richBody, operation, error } =
    editorViews[key] ?? {};
  const saveRef = useRef<() => Promise<void>>(async () => {});
  const savingDocuments = useRef(new Set<string>());
  const current = draft ?? doc;
  const isFeishuBound = Boolean(doc?.publication || doc?.source?.owned);
  const canRefresh = Boolean(isFeishuBound && onRefresh);
  const publicationLabel = !feishuConnected
    ? '发布预览'
    : isFeishuBound
      ? '更新飞书'
      : '发布到飞书';
  const publishButtonLabel =
    operation === 'save'
      ? '保存中…'
      : error && draft
        ? '保存失败 · 重试'
        : draft
          ? '保存中…'
          : publicationLabel;
  const automaticRefresh = useRef({
    key: '',
    canRefresh: false,
    pending: false,
  });
  if (
    automaticRefresh.current.key !== key ||
    automaticRefresh.current.canRefresh !== canRefresh
  ) {
    automaticRefresh.current = {
      key,
      canRefresh,
      pending: Boolean(key && canRefresh && !draft),
    };
  }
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
      automaticRefresh.current.pending ||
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
  }, [jump, key, operation]);

  const refreshRef = useRef(onRefresh);
  refreshRef.current = onRefresh;
  const viewsRef = useRef(editorViews);
  viewsRef.current = editorViews;
  useEffect(() => {
    if (!key || !canRefresh || viewsRef.current[key]?.draft) return;
    let active = true;
    setEditorViews((previous) => ({
      ...previous,
      [key]: { operation: 'refresh' },
    }));
    void refreshRef
      .current?.()
      .then(() => {
        if (active) {
          automaticRefresh.current.pending = false;
          setEditorViews((previous) => ({ ...previous, [key]: {} }));
        }
      })
      .catch((error: unknown) => {
        if (active) {
          automaticRefresh.current.pending = false;
          setEditorViews((previous) => ({
            ...previous,
            [key]: { error: showError(error) },
          }));
        }
      });
    return () => {
      active = false;
      setEditorViews((previous) => {
        if (previous[key]?.operation !== 'refresh') return previous;
        const next = { ...previous };
        delete next[key];
        return next;
      });
    };
  }, [key, canRefresh, setEditorViews]);

  function setView(view: DocumentEditorView) {
    if (!key) return;
    setEditorViews((previous) => {
      const next = { ...previous };
      if (view.draft || view.operation || view.error) next[key] = view;
      else delete next[key];
      return next;
    });
  }

  async function refreshDocument() {
    if (!onRefresh || operation || draft) return;
    setView({ operation: 'refresh' });
    try {
      await onRefresh();
      setView({});
    } catch (error) {
      setView({ error: showError(error) });
    }
  }

  function updateDraft(
    change:
      | { metadata: Partial<DocumentDraft> }
      | { richBody: RichBodyDraft | undefined },
  ) {
    if (!doc) return;
    setEditorViews((previous) => {
      const prior = previous[key];
      if (prior?.operation === 'refresh') return previous;
      const base = prior?.base ?? startDocumentDraft(doc);
      const richBody = 'richBody' in change ? change.richBody : prior?.richBody;
      const draft = {
        ...(prior?.draft ?? base),
        ...('metadata' in change
          ? change.metadata
          : { body: change.richBody?.markdown ?? base.body }),
      };
      if (!prior?.operation && sameDraft(draft, base)) {
        if (!previous[key]) return previous;
        const next = { ...previous };
        delete next[key];
        return next;
      }
      return {
        ...previous,
        [key]: {
          base,
          draft,
          editorRevision: prior?.editorRevision ?? base.revision,
          ...(prior?.operation ? { operation: prior.operation } : {}),
          ...(richBody && (draft.body !== base.body || prior?.operation)
            ? { richBody }
            : {}),
        },
      };
    });
  }

  async function save() {
    if (
      !doc ||
      !base ||
      !draft?.title.trim() ||
      operation ||
      savingDocuments.current.has(key)
    )
      return;
    const snapshot = { base, draft, ...(richBody ? { richBody } : {}) };
    if (richBody && !validateBody.current?.()) {
      setView({
        ...snapshot,
        error:
          '这次正文改动无法完整保存为 Markdown。请撤销不受支持的格式后重试；原文未被改写。',
      });
      return;
    }
    savingDocuments.current.add(key);
    setView({ ...snapshot, operation: 'save' });
    try {
      const saved = await onSave({
        ...draft,
        body: renameMirroredHeading(draft.body, base.title, draft.title),
      });
      setEditorViews((previous) => {
        const latest = previous[key];
        if (latest?.operation !== 'save' || !latest.draft) return previous;
        const next = { ...previous };
        delete next[key];
        const sameSavedDraft =
          latest.draft.title === draft.title &&
          latest.draft.category === draft.category &&
          latest.draft.body === draft.body &&
          latest.draft.status === draft.status &&
          latest.draft.priority === draft.priority;
        if (sameSavedDraft) return next;

        const savedBase = startDocumentDraft(saved);
        const body = renameMirroredHeading(
          latest.draft.body,
          base.title,
          savedBase.title,
        );
        const rebased = { ...latest.draft, body, revision: savedBase.revision };
        if (!sameDraft(rebased, savedBase))
          next[key] = {
            base: savedBase,
            draft: rebased,
            editorRevision: latest.editorRevision ?? snapshot.base.revision,
            ...(latest.richBody && body !== savedBase.body
              ? { richBody: { ...latest.richBody, markdown: body } }
              : {}),
          };
        return next;
      });
    } catch (error) {
      const message = showError(error);
      setEditorViews((previous) => {
        const latest = previous[key];
        if (latest?.operation !== 'save') return previous;
        const { operation: _operation, ...pending } = latest;
        return { ...previous, [key]: { ...pending, error: message } };
      });
    } finally {
      savingDocuments.current.delete(key);
    }
  }

  saveRef.current = save;

  useEffect(() => {
    if (!draft || !base || operation || error) return;
    const timeout = window.setTimeout(() => void saveRef.current(), 700);
    return () => window.clearTimeout(timeout);
  }, [draft, base, operation, error]);

  return (
    <section
      className="document-pane pane"
      id="panel-document"
      aria-label="文档"
    >
      <header className="pane-header">
        <div className="pane-title">
          <FileText size={16} aria-hidden="true" />
          <h2 className="doc-breadcrumb-path">
            <span className="doc-breadcrumb">资料</span>
            {current && (
              <>
                <span aria-hidden="true">/</span>
                <span className="doc-breadcrumb">{current.category}</span>
                <span aria-hidden="true">/</span>
                <span
                  className="doc-breadcrumb doc-breadcrumb--current"
                  title={current.title}
                >
                  {current.title || '未命名文档'}
                </span>
              </>
            )}
          </h2>
        </div>
        <div className="icon-row">
          {doc && (
            <>
              <div className="doc-header-actions">
                <button
                  type="button"
                  className={`primary-button doc-publish-button${draft ? ' is-saving-state' : ''}`}
                  aria-label={publishButtonLabel}
                  data-tooltip={publishButtonLabel}
                  disabled={operation === 'save' || operation === 'refresh'}
                  onClick={() => {
                    if (draft) void save();
                    else onPublish();
                  }}
                >
                  {operation === 'save' ? (
                    <LoaderCircle
                      className="doc-save-spinner"
                      size={14}
                      aria-hidden="true"
                    />
                  ) : error && draft ? (
                    <AlertCircle size={14} aria-hidden="true" />
                  ) : draft ? (
                    <FileText size={13} aria-hidden="true" />
                  ) : (
                    <Send size={13} aria-hidden="true" />
                  )}
                  <span
                    className="doc-publish-button-label"
                    key={publishButtonLabel}
                  >
                    {publishButtonLabel}
                  </span>
                </button>
              </div>
              <span className="tool-rule" aria-hidden="true" />
            </>
          )}
          <PanelFullscreenButton active={focused} onToggle={onFocus} />
          <IconButton
            label="折叠文档栏"
            onClick={onCollapse}
            disabled={!onCollapse}
          >
            <PanelTopClose size={16} />
          </IconButton>
        </div>
      </header>
      {doc && <div className="doc-formatting-host" ref={setToolbarHost} />}
      {doc && current ? (
        <div
          className="document-scroll"
          ref={reader}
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
                  void save();
                }
              }}
              onSubmit={(event) => {
                event.preventDefault();
                void save();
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
                onRefresh={onRefresh ? () => void refreshDocument() : undefined}
                onReviewComments={onReviewComments}
              />
              {error && !draft && (
                <p className="inline-error doc-notice" role="alert">
                  {error}
                </p>
              )}
              {operation === 'refresh' && (
                <p className="doc-notice muted" role="status">
                  正在读取飞书正文…
                </p>
              )}
              <DocumentBody
                revision={editorRevision ?? base?.revision ?? doc.revision}
                body={base?.body ?? doc.body}
                title={base?.title ?? doc.title}
                snapshot={richBody}
                projectId={projectId}
                onNotice={onNotice}
                locked={operation === 'refresh'}
                onChange={(richBody) => updateDraft({ richBody })}
                toolbarHost={toolbarHost}
                validator={validateBody}
                {...(insertImageRef ? { insertImageRef } : {})}
              />
            </form>
          </article>
        </div>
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
