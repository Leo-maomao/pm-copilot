import { Input } from '@pm-copilot/ui';
import { categories, type Doc } from '@pm-copilot/workbench-domain';
import {
  ArrowUpRight,
  FilePlus2,
  FileText,
  MessageSquare,
  MessageSquareText,
  PanelTopClose,
  RotateCw,
  Send,
  SlidersHorizontal,
  TriangleAlert,
  X,
} from 'lucide-react';
import {
  type Dispatch,
  type SetStateAction,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { IconButton, Modal, PanelFullscreenButton } from './controls';
import {
  DocumentBody,
  type RichBodyDraft,
  renameMirroredHeading,
} from './document-editor';
import { inlineMarkdownText, sectionId } from './markdown';
import { SelectMenu } from './select-menu';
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
type DocumentOperation = 'save' | 'refresh';

export interface DocumentEditorView {
  draft?: DocumentDraft;
  base?: DocumentDraft;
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
  readPositions: Map<string, number>;
  onReadPosition: () => void;
  onCollapse?: (() => void) | undefined;
  onFocus: () => void;
  onNewDocument: () => void;
  onNewConversation: () => void;
  onPublish: () => void;
  onReviewComments?: (() => void) | undefined;
  onRefresh?: (() => Promise<Doc | undefined>) | undefined;
  onSave: (draft: DocumentDraft) => Promise<void>;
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
  readPositions,
  onReadPosition,
  onCollapse,
  onFocus,
  onNewDocument,
  onNewConversation,
  onPublish,
  onReviewComments,
  onRefresh,
  onSave,
}: DocumentPaneProps) {
  const reader = useRef<HTMLDivElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const validateBody = useRef<(() => boolean) | undefined>(undefined);
  const editorId = useId();
  const [toolbarHost, setToolbarHost] = useState<HTMLDivElement | null>(null);
  const [discardVersion, setDiscardVersion] = useState(0);
  const key = doc ? `${projectId ?? 'unknown'}/${doc.id}` : '';
  const { draft, base, richBody, operation, error } = editorViews[key] ?? {};
  const current = draft ?? doc;
  const saving = operation === 'save';
  const isDirty = Boolean(draft);
  const isFeishuBound = Boolean(doc?.publication || doc?.source?.owned);
  const canRefresh = Boolean(isFeishuBound && onRefresh);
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
  const publicationLabel = !feishuConnected
    ? '发布预览'
    : isFeishuBound
      ? '更新飞书'
      : '发布到飞书';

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

  function discardChanges() {
    setView({});
    setDiscardVersion((version) => version + 1);
  }

  function updateDraft(
    change:
      | { metadata: Partial<DocumentDraft> }
      | { richBody: RichBodyDraft | undefined },
  ) {
    if (!doc || operation) return;
    setEditorViews((previous) => {
      const prior = previous[key];
      const base = prior?.base ?? startDocumentDraft(doc);
      const richBody = 'richBody' in change ? change.richBody : prior?.richBody;
      const draft = {
        ...(prior?.draft ?? base),
        ...('metadata' in change
          ? change.metadata
          : { body: richBody?.markdown ?? base.body }),
      };
      if (
        !richBody &&
        Object.keys(base).every(
          (key) =>
            draft[key as keyof DocumentDraft] ===
            base[key as keyof DocumentDraft],
        )
      ) {
        if (!previous[key]) return previous;
        const next = { ...previous };
        delete next[key];
        return next;
      }
      return {
        ...previous,
        [key]: { base, draft, ...(richBody ? { richBody } : {}) },
      };
    });
  }

  async function save() {
    if (!doc || !base || !draft?.title.trim() || operation) return;
    const snapshot = { base, draft, ...(richBody ? { richBody } : {}) };
    if (richBody && !validateBody.current?.()) {
      setView({
        ...snapshot,
        error:
          '这次正文改动无法完整保存为 Markdown。请撤销不受支持的格式后重试；原文未被改写。',
      });
      return;
    }
    setView({ ...snapshot, operation: 'save' });
    try {
      await onSave({
        ...draft,
        body: renameMirroredHeading(draft.body, base.title, draft.title),
      });
      setView({});
    } catch (error) {
      setView({ ...snapshot, error: showError(error) });
    }
  }

  return (
    <section
      className="document-pane pane"
      id="panel-document"
      aria-label="文档"
    >
      <header className="pane-header">
        <div className="pane-title">
          <FileText size={16} aria-hidden="true" />
          <h2 className="doc-breadcrumb">
            文档
            {doc && (
              <span className="doc-breadcrumb-path">
                <span aria-hidden="true"> / </span>
                {current?.category}
              </span>
            )}
          </h2>
          {doc && current && (
            <DocumentProperties
              key={key}
              doc={current}
              needsSync={doc.needsSync}
              locked={Boolean(operation)}
              onChange={(metadata) => updateDraft({ metadata })}
            />
          )}
        </div>
        <div className="icon-row">
          {doc && (
            <>
              <div className="doc-header-actions">
                {isDirty ? (
                  <>
                    <button
                      type="button"
                      className="secondary-button"
                      disabled={saving}
                      onClick={discardChanges}
                    >
                      取消
                    </button>
                    <button
                      type="submit"
                      form={editorId}
                      className="primary-button"
                      disabled={saving || !draft?.title.trim()}
                    >
                      {saving ? '正在保存…' : '保存'}
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className="secondary-button doc-discuss-button"
                      aria-label="讨论此文档"
                      data-tooltip="新建 AI 会话，默认参考此文档"
                      disabled={Boolean(operation)}
                      onClick={onNewConversation}
                    >
                      <MessageSquareText size={14} aria-hidden="true" />
                      <span>讨论此文档</span>
                    </button>
                    <button
                      type="button"
                      className="primary-button doc-publish-button"
                      aria-label={publicationLabel}
                      data-tooltip={publicationLabel}
                      disabled={Boolean(operation)}
                      onClick={onPublish}
                    >
                      <Send size={13} aria-hidden="true" />
                      <span>{publicationLabel}</span>
                    </button>
                  </>
                )}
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
                readOnly={Boolean(operation)}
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
              {error && (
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
                key={`${base?.revision ?? doc.revision}/${discardVersion}`}
                body={base?.body ?? doc.body}
                title={base?.title ?? doc.title}
                snapshot={richBody}
                projectId={projectId}
                locked={Boolean(operation)}
                onChange={(richBody) => updateDraft({ richBody })}
                toolbarHost={toolbarHost}
                validator={validateBody}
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

function DocumentProperties({
  doc,
  needsSync,
  locked,
  onChange,
}: {
  doc: DocumentDraft;
  needsSync: Doc['needsSync'];
  locked: boolean;
  onChange: (update: Partial<DocumentDraft>) => void;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);

  function close() {
    setOpen(false);
    requestAnimationFrame(() =>
      trigger.current?.focus({ preventScroll: true }),
    );
  }

  return (
    <>
      <IconButton
        label="文档属性"
        ref={trigger}
        aria-haspopup="dialog"
        disabled={locked}
        onClick={() => setOpen(true)}
      >
        <SlidersHorizontal size={14} aria-hidden="true" />
      </IconButton>
      {needsSync && (
        <span className="badge doc-sync-warning" title="原型待同步">
          <TriangleAlert size={12} aria-hidden="true" />
          <span>原型待同步</span>
        </span>
      )}
      {open && (
        <Modal label="文档属性" onClose={close}>
          <header className="modal-header">
            <h2>文档属性</h2>
            <IconButton label="关闭" onClick={close}>
              <X size={18} aria-hidden="true" />
            </IconButton>
          </header>
          <div className="modal-body form-stack">
            <p className="muted">这些属性用于整理项目资料，随文档一起保存。</p>
            <div className="doc-property-field">
              <span className="form-field">文件类型</span>
              <SelectMenu
                label="文件类型"
                value={doc.category}
                disabled={locked}
                options={categories
                  .filter((item) => item !== '设计稿' || item === doc.category)
                  .map((item) => ({ value: item, label: item }))}
                onChange={(value) =>
                  onChange({ category: value as Doc['category'] })
                }
              />
            </div>
            {doc.category === '需求文档' && (
              <>
                <div className="doc-property-field">
                  <span className="form-field">进展</span>
                  <SelectMenu
                    label="进展"
                    value={doc.status}
                    disabled={locked}
                    options={[
                      ...new Set([
                        doc.status,
                        '规划中',
                        '讨论中',
                        '草稿',
                        '待评审',
                        '已确认',
                        '待开发',
                        '已上线',
                      ]),
                    ].map((status) => ({ value: status, label: status }))}
                    onChange={(status) => onChange({ status })}
                  />
                </div>
                <div className="doc-property-field">
                  <span className="form-field">优先级</span>
                  <SelectMenu
                    label="优先级"
                    value={doc.priority}
                    disabled={locked}
                    options={[
                      ...new Set([doc.priority, '普通', '高', '低']),
                    ].map((priority) => ({ value: priority, label: priority }))}
                    onChange={(priority) => onChange({ priority })}
                  />
                </div>
              </>
            )}
            {needsSync && (
              <p className="callout">
                <TriangleAlert size={14} aria-hidden="true" /> 原型待同步
              </p>
            )}
            <div className="form-actions">
              <button className="primary-button" type="button" onClick={close}>
                完成
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
