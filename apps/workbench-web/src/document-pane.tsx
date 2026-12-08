import { Input, Textarea } from '@pm-copilot/ui';
import { categories, type Doc } from '@pm-copilot/workbench-domain';
import {
  ArrowUpRight,
  Ellipsis,
  FilePlus2,
  FileText,
  Link2,
  Maximize2,
  MessageSquarePlus,
  Minimize2,
  PanelTopClose,
  RotateCw,
  Send,
  TriangleAlert,
} from 'lucide-react';
import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
} from 'react';
import { IconButton } from './controls';
import { Markdown } from './markdown';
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
type DocumentOperation = 'save' | 'refresh';

export interface DocumentEditorView {
  draft?: DocumentDraft;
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
  editorViews: Record<string, DocumentEditorView>;
  setEditorViews: Dispatch<SetStateAction<Record<string, DocumentEditorView>>>;
  readPositions: Map<string, number>;
  onReadPosition: () => void;
  onCollapse?: (() => void) | undefined;
  onFocus: () => void;
  onNewDocument: () => void;
  onReference: () => void;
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
  editorViews,
  setEditorViews,
  readPositions,
  onReadPosition,
  onCollapse,
  onFocus,
  onNewDocument,
  onReference,
  onNewConversation,
  onPublish,
  onReviewComments,
  onRefresh,
  onSave,
}: DocumentPaneProps) {
  const reader = useRef<HTMLDivElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const editorId = useId();
  const key = doc ? `${projectId ?? 'unknown'}/${doc.id}` : '';
  const { draft: changedDraft, operation, error } = editorViews[key] ?? {};
  const draft =
    changedDraft ??
    (doc
      ? {
          title: doc.title,
          category: doc.category,
          body: doc.body,
          revision: doc.revision,
          status: doc.status,
          priority: doc.priority,
        }
      : undefined);
  const editing = Boolean(changedDraft);
  const saving = operation === 'save';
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
      pending: Boolean(key && canRefresh && !changedDraft),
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
  const completedJump = useRef<Jump | undefined>(undefined);
  useLayoutEffect(() => {
    if (
      !jump ||
      completedJump.current === jump ||
      !textarea.current ||
      automaticRefresh.current.pending ||
      operation
    )
      return;
    const field = textarea.current;
    if (field.disabled) return;
    completedJump.current = jump;
    const position = jump.section ? field.value.indexOf(jump.section) : 0;
    if (position >= 0) {
      field.focus({ preventScroll: true });
      field.setSelectionRange(position, position);
      const container = reader.current;
      if (!container) return;
      const style = getComputedStyle(field);
      const mirror = document.createElement('div');
      Object.assign(mirror.style, {
        position: 'fixed',
        visibility: 'hidden',
        top: '0',
        left: '0',
        boxSizing: style.boxSizing,
        width: `${field.getBoundingClientRect().width}px`,
        padding: style.padding,
        border: style.border,
        font: style.font,
        letterSpacing: style.letterSpacing,
        lineHeight: style.lineHeight,
        whiteSpace: 'pre-wrap',
        overflowWrap: 'break-word',
      });
      mirror.textContent = field.value.slice(0, position);
      const marker = document.createElement('span');
      marker.textContent = '\u200b';
      mirror.appendChild(marker);
      document.body.appendChild(mirror);
      const offset =
        marker.getBoundingClientRect().top - mirror.getBoundingClientRect().top;
      mirror.remove();
      container.scrollTop +=
        field.getBoundingClientRect().top -
        container.getBoundingClientRect().top +
        offset -
        20;
    }
  }, [jump, operation]);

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
    if (!onRefresh || operation || changedDraft) return;
    setView({ operation: 'refresh' });
    try {
      await onRefresh();
      setView({});
    } catch (error) {
      setView({ error: showError(error) });
    }
  }

  function closeEditor() {
    setView({});
  }

  async function save() {
    if (!changedDraft || operation) return;
    setView({ draft: changedDraft, operation: 'save' });
    try {
      await onSave(changedDraft);
      closeEditor();
    } catch (error) {
      setView({ draft: changedDraft, error: showError(error) });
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
          <FileText size={16} />
          <h2>文档</h2>
          {doc && (
            <>
              <span className="path-divider">/</span>
              <span className="pane-breadcrumb">{doc.category}</span>
            </>
          )}
        </div>
        <div className="icon-row">
          {doc && (
            <>
              <div className="doc-header-actions">
                {editing ? (
                  <>
                    <button
                      type="button"
                      className="secondary-button"
                      disabled={saving}
                      onClick={closeEditor}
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
                      className="primary-button"
                      disabled={Boolean(operation)}
                      onClick={onPublish}
                    >
                      <Send size={13} aria-hidden="true" /> {publicationLabel}
                    </button>
                    <DocumentActionMenu
                      key={key}
                      doc={doc}
                      disabled={Boolean(operation)}
                      onReference={onReference}
                      onNewConversation={onNewConversation}
                      onRefresh={
                        onRefresh ? () => void refreshDocument() : undefined
                      }
                      onReviewComments={onReviewComments}
                    />
                  </>
                )}
              </div>
              <span className="tool-rule" aria-hidden="true" />
            </>
          )}
          <IconButton
            label={focused ? '退出文档聚焦' : '聚焦文档'}
            aria-pressed={focused}
            onClick={onFocus}
          >
            {focused ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </IconButton>
          <IconButton
            label="折叠文档栏"
            onClick={onCollapse}
            disabled={!onCollapse}
          >
            <PanelTopClose size={16} />
          </IconButton>
        </div>
      </header>
      {doc ? (
        <div
          className="document-scroll"
          ref={reader}
          onScroll={(event) => {
            if (!key) return;
            readPositions.set(key, event.currentTarget.scrollTop);
            onReadPosition();
          }}
        >
          <article className="document-article">
            <h1 className="doc-heading" aria-label={draft?.title ?? doc.title}>
              <Input
                className="document-title-input ui-input--borderless"
                aria-label="文档标题"
                autoComplete="off"
                value={draft?.title ?? doc.title}
                maxLength={180}
                disabled={Boolean(
                  operation || (error && canRefresh && !changedDraft),
                )}
                onChange={(event) =>
                  draft &&
                  setView({ draft: { ...draft, title: event.target.value } })
                }
                onKeyDown={(event) => {
                  if (
                    event.key === 'Enter' &&
                    !event.nativeEvent.isComposing &&
                    changedDraft?.title.trim()
                  ) {
                    event.preventDefault();
                    void save();
                  }
                }}
              />
            </h1>
            {draft && (
              <div className="editor-field document-category">
                <span>文件类型</span>
                <SelectMenu
                  label="文件类型"
                  value={draft.category}
                  disabled={Boolean(operation)}
                  options={categories
                    .filter(
                      (item) => item !== '设计稿' || item === draft.category,
                    )
                    .map((item) => ({ value: item, label: item }))}
                  onChange={(value) =>
                    setView({
                      draft: { ...draft, category: value as Doc['category'] },
                    })
                  }
                />
              </div>
            )}
            <DocumentMetadata doc={doc} />
            {error && (
              <p className="inline-error" role="alert">
                {error}
              </p>
            )}
            {operation === 'refresh' ? (
              <p className="doc-reading-status muted" role="status">
                正在读取飞书正文…
              </p>
            ) : null}
            {draft ? (
              <DocumentEditor
                id={editorId}
                textarea={textarea}
                metadata={draft.category === '需求文档'}
                draft={draft}
                saving={Boolean(
                  operation || (error && canRefresh && !changedDraft),
                )}
                onChange={(draft) => setView({ draft })}
                onSave={() => void save()}
              />
            ) : null}
            {draft && /!\[[^\]]*\]\([^)]+\)/.test(draft.body) && (
              <section className="document-image-preview" aria-label="正文图片">
                <Markdown
                  text={
                    draft.body.match(/!\[[^\]]*\]\([^)]+\)/g)?.join('\n\n') ??
                    ''
                  }
                  projectId={projectId}
                />
              </section>
            )}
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

function DocumentActionMenu({
  doc,
  disabled,
  onReference,
  onNewConversation,
  onRefresh,
  onReviewComments,
}: {
  doc: Doc;
  disabled: boolean;
  onReference: () => void;
  onNewConversation: () => void;
  onRefresh: (() => void) | undefined;
  onReviewComments: (() => void) | undefined;
}) {
  const menu = useRef<HTMLFieldSetElement>(null);
  const menuId = useId();
  const publishedUrl = httpsUrl(doc.publication?.url);
  const sourceUrl = httpsUrl(doc.source?.url);
  const reviewComments = doc.publication ? onReviewComments : undefined;
  function dismiss() {
    menu.current?.hidePopover();
  }

  return (
    <>
      <button
        type="button"
        className="icon-button doc-more-trigger"
        data-tooltip="更多文档操作"
        aria-label="更多文档操作"
        popoverTarget={menuId}
        disabled={disabled}
      >
        <Ellipsis size={16} aria-hidden="true" />
      </button>
      <fieldset
        id={menuId}
        popover="auto"
        ref={menu}
        className="doc-action-menu"
        aria-label="更多文档操作"
      >
        <button
          type="button"
          onClick={() => {
            dismiss();
            onReference();
          }}
        >
          <Link2 size={14} aria-hidden="true" /> 引用到当前会话
        </button>
        <button
          type="button"
          onClick={() => {
            dismiss();
            onNewConversation();
          }}
        >
          <MessageSquarePlus size={14} aria-hidden="true" /> 为此文档新建会话
        </button>
        {(publishedUrl || sourceUrl || onRefresh || reviewComments) && <hr />}
        {publishedUrl && (
          <a
            href={publishedUrl}
            target="_blank"
            rel="noreferrer"
            onClick={dismiss}
          >
            <ArrowUpRight size={14} aria-hidden="true" /> 打开飞书文档
          </a>
        )}
        {sourceUrl && sourceUrl !== publishedUrl && (
          <a
            href={sourceUrl}
            target="_blank"
            rel="noreferrer"
            onClick={dismiss}
          >
            <ArrowUpRight size={14} aria-hidden="true" />
            {doc.source?.owned && !publishedUrl
              ? '打开飞书文档'
              : '查看原始来源'}
          </a>
        )}
        {onRefresh && (
          <button
            type="button"
            onClick={() => {
              dismiss();
              onRefresh();
            }}
          >
            <RotateCw size={14} aria-hidden="true" /> 读取飞书正文
          </button>
        )}
        {reviewComments && (
          <button
            type="button"
            onClick={() => {
              dismiss();
              reviewComments();
            }}
          >
            <MessageSquarePlus size={14} aria-hidden="true" /> 飞书评论
          </button>
        )}
      </fieldset>
    </>
  );
}

function DocumentMetadata({ doc }: { doc: Doc }) {
  return (
    <div className="document-meta">
      {doc.status && (
        <span className="badge badge--status">
          <i />
          {doc.status}
        </span>
      )}
      {doc.priority && doc.priority !== '普通' && (
        <span className="badge badge--priority">{doc.priority}</span>
      )}
      {doc.needsSync && (
        <span className="badge badge--warning">
          <TriangleAlert size={12} />
          原型待同步
        </span>
      )}
    </div>
  );
}

function DocumentEditor({
  id,
  textarea,
  metadata,
  draft,
  saving,
  onChange,
  onSave,
}: {
  id: string;
  textarea: RefObject<HTMLTextAreaElement | null>;
  metadata: boolean;
  draft: DocumentDraft;
  saving: boolean;
  onChange: (draft: DocumentDraft) => void;
  onSave: () => void;
}) {
  const textareaId = useId();
  return (
    <form
      id={id}
      className="doc-editor"
      autoComplete="off"
      onSubmit={(event) => {
        event.preventDefault();
        onSave();
      }}
    >
      {metadata && (
        <div className="editor-meta">
          <div className="editor-field">
            <span>进展</span>
            <SelectMenu
              label="进展"
              value={draft.status}
              disabled={saving}
              onChange={(status) => onChange({ ...draft, status })}
              options={[
                ...new Set([
                  draft.status,
                  '规划中',
                  '讨论中',
                  '草稿',
                  '待评审',
                  '已确认',
                  '待开发',
                  '已上线',
                ]),
              ].map((status) => ({ value: status, label: status }))}
            />
          </div>
          <div className="editor-field">
            <span>优先级</span>
            <SelectMenu
              label="优先级"
              value={draft.priority}
              disabled={saving}
              onChange={(priority) => onChange({ ...draft, priority })}
              options={[...new Set([draft.priority, '普通', '高', '低'])].map(
                (priority) => ({ value: priority, label: priority }),
              )}
            />
          </div>
        </div>
      )}
      <label className="sr-only" htmlFor={textareaId}>
        文档正文（Markdown）
      </label>
      <Textarea
        className="ui-textarea--borderless"
        ref={textarea}
        id={textareaId}
        name="body"
        autoComplete="off"
        value={draft.body}
        disabled={saving}
        onChange={(event) => onChange({ ...draft, body: event.target.value })}
        rows={12}
        spellCheck={false}
      />
    </form>
  );
}
