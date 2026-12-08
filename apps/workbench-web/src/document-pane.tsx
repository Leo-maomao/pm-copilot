import type { Doc } from '@pm-copilot/workbench-domain';
import {
  ArrowUpRight,
  BadgeCheck,
  Edit3,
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
import { useLayoutEffect, useRef, useState } from 'react';
import { IconButton } from './controls';
import { Markdown, sectionId } from './markdown';
import { showError } from './state';

export interface Jump {
  token: number;
  section?: string | undefined;
}

type DocumentDraft = Pick<Doc, 'body' | 'revision' | 'status' | 'priority'>;

interface DocumentPaneProps {
  projectId?: string | undefined;
  doc?: Doc | undefined;
  enabled: boolean;
  focused: boolean;
  jump?: Jump | undefined;
  readPositions: Map<string, number>;
  onReadPosition: () => void;
  onCollapse: () => void;
  onFocus: () => void;
  onNewDocument: () => void;
  onReference: () => void;
  onNewConversation: () => void;
  onPublish: () => void;
  onRefresh?: (() => Promise<Doc | undefined>) | undefined;
  onSave: (draft: DocumentDraft) => Promise<void>;
}

export function DocumentPane({
  doc,
  projectId,
  enabled,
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
  onRefresh,
  onSave,
}: DocumentPaneProps) {
  const reader = useRef<HTMLDivElement>(null);
  const key = doc ? `${projectId ?? 'unknown'}/${doc.id}` : null;
  useLayoutEffect(() => {
    if (reader.current && key)
      reader.current.scrollTop = readPositions.get(key) ?? 0;
  }, [key, readPositions]);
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
              <IconButton label="在会话中引用当前文档" onClick={onReference}>
                <Link2 size={15} />
              </IconButton>
              <IconButton label="新建此文档的会话" onClick={onNewConversation}>
                <MessageSquarePlus size={15} />
              </IconButton>
              <span className="tool-rule" />
            </>
          )}
          <IconButton
            label={focused ? '退出文档聚焦' : '聚焦文档'}
            onClick={onFocus}
          >
            {focused ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </IconButton>
          <IconButton label="折叠文档栏" onClick={onCollapse}>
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
          <DocumentBody
            key={key}
            projectId={projectId}
            doc={doc}
            onPublish={onPublish}
            onRefresh={onRefresh}
            onSave={onSave}
          />
        </div>
      ) : (
        <div className="pane-empty">
          <div className="empty-mark">
            <FileText size={21} />
          </div>
          <strong>还没有打开文档</strong>
          <p>从左侧项目目录打开已有资料，或建一份新文档。</p>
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

function DocumentBody({
  doc,
  projectId,
  onPublish,
  onRefresh,
  onSave,
}: Pick<
  DocumentPaneProps,
  'onPublish' | 'onRefresh' | 'onSave' | 'projectId'
> & {
  doc: Doc;
}) {
  const [draft, setDraft] = useState<DocumentDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  async function refreshDocument() {
    if (!onRefresh) return;
    setSaving(true);
    setError('');
    try {
      await onRefresh();
    } catch (error) {
      setError(showError(error));
    } finally {
      setSaving(false);
    }
  }

  async function startEdit() {
    setSaving(true);
    setError('');
    try {
      const current =
        (doc.source?.owned || doc.publication) && onRefresh
          ? ((await onRefresh()) ?? doc)
          : doc;
      setDraft({
        body: current.body,
        revision: current.revision,
        status: current.status,
        priority: current.priority,
      });
    } catch (error) {
      setError(showError(error));
    } finally {
      setSaving(false);
    }
  }
  async function save() {
    if (!draft) return;
    setSaving(true);
    setError('');
    try {
      await onSave(draft);
      setDraft(null);
    } catch (error) {
      setError(showError(error));
    } finally {
      setSaving(false);
    }
  }
  return (
    <article className="document-article">
      <div className="document-toolbar">
        <div className="document-meta">
          {doc.status && (
            <span className="badge badge--status">
              <i />
              {doc.status}
            </span>
          )}
          {doc.priority && (
            <span className="badge badge--priority">{doc.priority}</span>
          )}
          {doc.needsSync && (
            <span className="badge badge--warning">
              <TriangleAlert size={12} />
              原型待同步
            </span>
          )}
        </div>
        <div className="document-actions">
          {!draft && (
            <button
              type="button"
              className="secondary-button"
              disabled={saving}
              onClick={() => void startEdit()}
            >
              <Edit3 size={13} /> 编辑
            </button>
          )}
          <button
            type="button"
            className="primary-button"
            onClick={onPublish}
            disabled={Boolean(draft)}
          >
            <Send size={13} /> 发布
          </button>
        </div>
      </div>
      <h1>{doc.title}</h1>
      <div className="document-detail">
        <span>
          <BadgeCheck size={13} /> 已在本地保存
        </span>
        {doc.source && (
          <a
            href={
              doc.source.url.startsWith('https://') ? doc.source.url : undefined
            }
            target="_blank"
            rel="noreferrer"
          >
            查看来源 <ArrowUpRight size={12} />
          </a>
        )}
        {onRefresh && !draft && (
          <button
            type="button"
            className="document-detail-action"
            disabled={saving}
            onClick={() => void refreshDocument()}
          >
            <RotateCw size={12} />
            读取飞书最新正文
          </button>
        )}
        {doc.publication && (
          <a
            href={
              doc.publication.url.startsWith('https://')
                ? doc.publication.url
                : undefined
            }
            target="_blank"
            rel="noreferrer"
          >
            打开飞书文档 <ArrowUpRight size={12} />
          </a>
        )}
      </div>
      {error && !draft && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
      {draft ? (
        <form
          className="doc-editor"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          {doc.category === '需求文档' && (
            <div className="editor-meta">
              <label>
                进展
                <select
                  value={draft.status}
                  onChange={(event) =>
                    setDraft({ ...draft, status: event.target.value })
                  }
                >
                  {[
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
                  ].map((status) => (
                    <option key={status} value={status}>
                      {status}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                优先级
                <select
                  value={draft.priority}
                  onChange={(event) =>
                    setDraft({ ...draft, priority: event.target.value })
                  }
                >
                  {[...new Set([draft.priority, '普通', '高', '低'])].map(
                    (priority) => (
                      <option key={priority} value={priority}>
                        {priority}
                      </option>
                    ),
                  )}
                </select>
              </label>
            </div>
          )}
          <label className="sr-only" htmlFor="document-edit">
            文档正文（Markdown）
          </label>
          <textarea
            id="document-edit"
            value={draft.body}
            onChange={(event) =>
              setDraft({ ...draft, body: event.target.value })
            }
            rows={12}
            placeholder="在此编辑文档正文（Markdown）"
            spellCheck={false}
          />
          {error && (
            <p className="inline-error" role="alert">
              {error}
            </p>
          )}
          <div className="form-actions">
            <button
              type="button"
              className="secondary-button"
              disabled={saving}
              onClick={() => {
                setDraft(null);
                setError('');
              }}
            >
              取消
            </button>
            <button type="submit" className="primary-button" disabled={saving}>
              {saving ? '正在保存…' : '保存正文'}
            </button>
          </div>
        </form>
      ) : (
        <Markdown text={doc.body} omitTitle projectId={projectId} />
      )}
    </article>
  );
}
