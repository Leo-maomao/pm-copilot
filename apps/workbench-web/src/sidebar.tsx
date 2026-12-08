import { Input } from '@pm-copilot/ui';
import {
  type Conversation,
  categories,
  type Project,
} from '@pm-copilot/workbench-domain';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  CircleDot,
  FileText,
  Folder,
  FolderInput,
  Link,
  MessageSquare,
  PanelLeftClose,
  Pencil,
  Plus,
  Settings2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { IconButton } from './controls';
import type { ProjectView } from './state';
import { showError } from './state';

interface SidebarProps {
  projects: Project[];
  project?: Project | undefined;
  view: ProjectView;
  documentId?: string | undefined;
  conversationId?: string | undefined;
  onProject: (id: string) => void;
  onDocument: (id: string) => void;
  onConversation: (id: string) => void;
  onFolder: (category: string, open: boolean) => void;
  onNewProject: () => void;
  onNewDocument: () => void;
  onNewConversation: () => void;
  onRenameConversation: (id: string, title: string) => Promise<void>;
  onCollapse?: (() => void) | undefined;
  onImport: () => void;
  onSettings: () => void;
}

function projectShareUrl(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (
      url.protocol === 'https:' &&
      (url.hostname === 'feishu.cn' || url.hostname.endsWith('.feishu.cn')) &&
      !url.port &&
      !url.username &&
      !url.password &&
      /^\/(?:docx|wiki)\/[a-zA-Z0-9_-]{1,128}\/?$/.test(url.pathname)
    )
      return `${url.origin}${url.pathname}`;
  } catch {
    // Invalid or unsupported links are not rendered.
  }
  return undefined;
}

export function Sidebar({
  projects,
  project,
  view,
  documentId,
  conversationId,
  onProject,
  onDocument,
  onConversation,
  onFolder,
  onNewProject,
  onNewDocument,
  onNewConversation,
  onRenameConversation,
  onCollapse,
  onImport,
  onSettings,
}: SidebarProps) {
  const shareUrl = projectShareUrl(project?.index?.url);
  return (
    <aside className="sidebar" id="panel-files" aria-label="项目与资料">
      <div className="sidebar-scroll">
        <div className="side-heading">
          <h2>项目</h2>
          <div className="icon-row">
            <IconButton label="新建项目" onClick={onNewProject}>
              <Plus size={16} />
            </IconButton>
            {onCollapse && (
              <IconButton label="收起项目" onClick={onCollapse}>
                <PanelLeftClose size={15} />
              </IconButton>
            )}
          </div>
        </div>
        <div className="side-projects">
          {projects.map((item) => (
            <button
              type="button"
              key={item.id}
              className={`side-project ${item.id === project?.id ? 'is-active' : ''}`}
              aria-current={item.id === project?.id ? 'true' : undefined}
              onClick={() => onProject(item.id)}
            >
              <Folder size={16} aria-hidden="true" />
              <span className="side-project-name">{item.name}</span>
              {item.conversations.some((chat) => chat.status === 'waiting') && (
                <CircleDot
                  size={13}
                  className="task-await"
                  aria-label="有会话等待你回答"
                />
              )}
              {item.conversations.some((chat) => chat.status === 'running') && (
                <span
                  className="running-dot"
                  role="img"
                  aria-label="有任务正在执行"
                />
              )}
            </button>
          ))}
        </div>
        {project && (
          <>
            <section className="side-group" aria-label="项目资料">
              <div className="side-heading">
                <h2>项目资料</h2>
                <div className="icon-row">
                  <IconButton label="导入项目资料" onClick={onImport}>
                    <FolderInput size={15} aria-hidden="true" />
                  </IconButton>
                  <IconButton label="新建文档" onClick={onNewDocument}>
                    <Plus size={16} />
                  </IconButton>
                </div>
              </div>
              {categories.map((category) => {
                const docs = project.documents.filter(
                  (doc) => doc.category === category,
                );
                const expanded =
                  view.folderVisibility[category] ??
                  docs.some((doc) => doc.id === documentId);
                const Chevron = expanded ? ChevronDown : ChevronRight;
                return (
                  <div key={category} className="file-folder">
                    <button
                      className="tree-row tree-folder"
                      type="button"
                      aria-expanded={expanded}
                      onClick={() => onFolder(category, !expanded)}
                    >
                      <Chevron size={13} />
                      <Folder size={15} />
                      <span>{category}</span>
                      <span className="folder-count">{docs.length}</span>
                    </button>
                    {expanded && (
                      <div className="folder-content">
                        {docs.map((doc) => (
                          <button
                            type="button"
                            key={doc.id}
                            className={`tree-row tree-document ${doc.id === documentId ? 'is-active' : ''}`}
                            aria-current={
                              doc.id === documentId ? 'true' : undefined
                            }
                            title={doc.title}
                            onClick={() => onDocument(doc.id)}
                          >
                            <FileText size={14} />
                            <span>{doc.title}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
              {shareUrl && (
                <a
                  className="tree-row side-share"
                  href={shareUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  <Link size={14} aria-hidden="true" />
                  <span>项目分享目录</span>
                  <ArrowUpRight size={13} aria-hidden="true" />
                </a>
              )}
            </section>
            <section className="side-group" aria-label="项目会话">
              <div className="side-heading">
                <h2>会话</h2>
                <IconButton label="新建会话" onClick={onNewConversation}>
                  <Plus size={16} />
                </IconButton>
              </div>
              <div className="side-chats">
                {project.conversations.map((chat) => (
                  <ConversationRow
                    key={chat.id}
                    chat={chat}
                    active={chat.id === conversationId}
                    onSelect={() => onConversation(chat.id)}
                    onRename={(title) => onRenameConversation(chat.id, title)}
                  />
                ))}
              </div>
            </section>
          </>
        )}
      </div>
      <div className="side-footer">
        {[
          ...new Set([
            ...(project?.links ?? []),
            ...(project?.repository ? [project.repository] : []),
          ]),
        ].map((url) => (
          <a
            className="repo-state"
            key={url}
            href={url}
            target="_blank"
            rel="noreferrer"
            title={url}
          >
            <Link size={14} />
            <span>{url}</span>
            <ArrowUpRight size={12} />
          </a>
        ))}
        <button className="connections-link" type="button" onClick={onSettings}>
          <Settings2 size={15} />
          <span>连接设置</span>
        </button>
      </div>
    </aside>
  );
}

function ConversationRow({
  chat,
  active,
  onSelect,
  onRename,
}: {
  chat: Conversation;
  active: boolean;
  onSelect: () => void;
  onRename: (title: string) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(chat.title);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (editing) input.current?.focus();
  }, [editing]);
  async function save() {
    if (saving) return;
    if (!title.trim()) {
      setError('请输入会话名称');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onRename(title.trim());
      setEditing(false);
    } catch (reason) {
      setError(showError(reason));
    } finally {
      setSaving(false);
    }
  }
  if (editing)
    return (
      <form
        className="side-chat-edit"
        autoComplete="off"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <Input
          aria-label="会话名称"
          autoComplete="off"
          ref={input}
          maxLength={150}
          value={title}
          disabled={saving}
          onChange={(event) => setTitle(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !saving) setEditing(false);
          }}
        />
        <div className="side-chat-edit-actions">
          <button type="submit" disabled={saving}>
            保存
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => setEditing(false)}
          >
            取消
          </button>
        </div>
        {error && (
          <p className="inline-error" role="alert">
            {error}
          </p>
        )}
      </form>
    );
  return (
    <div className={`side-chat-row ${active ? 'is-active' : ''}`}>
      <button
        type="button"
        className="tree-row side-chat"
        aria-current={active ? 'true' : undefined}
        title={chat.title}
        onClick={onSelect}
      >
        <MessageSquare size={14} />
        <span>{chat.title}</span>
        {chat.status === 'running' && (
          <span className="running-dot" role="img" aria-label="正在执行" />
        )}
        {chat.status === 'waiting' && (
          <CircleDot size={13} className="task-await" aria-label="等待你回答" />
        )}
      </button>
      <IconButton
        label={`重命名会话：${chat.title}`}
        onClick={() => {
          setTitle(chat.title);
          setError('');
          setEditing(true);
        }}
      >
        <Pencil size={13} />
      </IconButton>
    </div>
  );
}
