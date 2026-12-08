import type { Doc } from '@pm-copilot/workbench-domain';
import {
  ArrowUpRight,
  Edit3,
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
  type RefObject,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { IconButton } from './controls';
import { Markdown, sectionId } from './markdown';
import { SelectMenu } from './select-menu';
import { showError } from './state';
import './document-pane.css';

export interface Jump {
  token: number;
  section?: string | undefined;
}

type DocumentDraft = Pick<Doc, 'body' | 'revision' | 'status' | 'priority'>;
type DocumentOperation = 'edit' | 'save' | 'refresh';

interface DocumentEditorView {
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
  const editButton = useRef<HTMLButtonElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const editorId = useId();
  const key = doc ? `${projectId ?? 'unknown'}/${doc.id}` : '';
  const focusRequest = useRef<{ key: string; target: 'edit' | 'body' }>(null);
  const [editorViews, setEditorViews] = useState<
    Record<string, DocumentEditorView>
  >({});
  const { draft, operation, error } = editorViews[key] ?? {};
  const editing = Boolean(draft);
  const saving = operation === 'save';
  const isFeishuBound = Boolean(doc?.publication || doc?.source?.owned);
  const publicationLabel = !feishuConnected
    ? '发布预览'
    : isFeishuBound
      ? '更新飞书'
      : '发布到飞书';

  useLayoutEffect(() => {
    if (reader.current && key)
      reader.current.scrollTop = editing ? 0 : (readPositions.get(key) ?? 0);
  }, [editing, key, readPositions]);
  useLayoutEffect(() => {
    const element = reader.current;
    if (!jump || !element) return;
    const block =
      jump.section &&
      element.querySelector(`#${CSS.escape(sectionId(jump.section))}`);
    if (block && element.contains(block))
      block.scrollIntoView({ block: 'start', behavior: 'instant' });
    else element.scrollTop = 0;
  }, [jump]);
  useLayoutEffect(() => {
    const request = focusRequest.current;
    if (!request || request.key !== key || operation) return;
    if (editing !== (request.target === 'body')) return;
    const control = editing ? textarea.current : editButton.current;
    if (control && !control.disabled) {
      focusRequest.current = null;
      control.focus({ preventScroll: true });
    }
  }, [key, editing, operation]);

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

  async function startEdit() {
    if (!doc || operation || draft) return;
    setView({ operation: 'edit' });
    try {
      const current = isFeishuBound && onRefresh ? await onRefresh() : doc;
      if (!current) throw new Error('未能读取最新正文，请重试。');
      focusRequest.current = { key, target: 'body' };
      setView({
        draft: {
          body: current.body,
          revision: current.revision,
          status: current.status,
          priority: current.priority,
        },
      });
    } catch (error) {
      focusRequest.current = { key, target: 'edit' };
      setView({ error: showError(error) });
    }
  }

  function closeEditor() {
    focusRequest.current = { key, target: 'edit' };
    setView({});
  }

  async function save() {
    if (!draft || operation) return;
    setView({ draft, operation: 'save' });
    try {
      await onSave(draft);
      closeEditor();
    } catch (error) {
      setView({ draft, error: showError(error) });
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
                      disabled={saving}
                    >
                      {saving ? '正在保存…' : '保存正文'}
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      ref={editButton}
                      className="secondary-button"
                      disabled={Boolean(operation)}
                      onClick={() => void startEdit()}
                    >
                      <Edit3 size={13} aria-hidden="true" /> 编辑
                    </button>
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
            if (!key || editing) return;
            readPositions.set(key, event.currentTarget.scrollTop);
            onReadPosition();
          }}
        >
          <article className="document-article">
            <h1 className="doc-heading">{doc.title}</h1>
            {!draft && <DocumentMetadata doc={doc} />}
            {error && (
              <p className="inline-error" role="alert">
                {error}
              </p>
            )}
            {operation === 'refresh' ||
            (operation === 'edit' && isFeishuBound && onRefresh) ? (
              <p className="doc-reading-status muted" role="status">
                正在读取飞书正文…
              </p>
            ) : null}
            {draft ? (
              <DocumentEditor
                id={editorId}
                textarea={textarea}
                metadata={doc.category === '需求文档'}
                draft={draft}
                saving={saving}
                onChange={(draft) => setView({ draft })}
                onSave={() => void save()}
              />
            ) : (
              <Markdown text={doc.body} omitTitle projectId={projectId} />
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
        title="更多文档操作"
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
      <textarea
        ref={textarea}
        id={textareaId}
        name="body"
        value={draft.body}
        disabled={saving}
        onChange={(event) => onChange({ ...draft, body: event.target.value })}
        rows={12}
        spellCheck={false}
      />
    </form>
  );
}
