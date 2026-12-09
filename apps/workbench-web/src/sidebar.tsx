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
  Trash2,
} from 'lucide-react';
import { type ReactNode, type Ref, useEffect, useRef, useState } from 'react';
import { IconButton } from './controls';
import { MomoMark, MomoPortrait } from './momo-mark';
import type { ProjectView } from './state';
import { showError } from './state';
import './sidebar.css';

interface SidebarProps {
  projects: Project[];
  project?: Project | undefined;
  view: ProjectView;
  documentId?: string | undefined;
  documentTitles?: Readonly<Record<string, string | undefined>> | undefined;
  conversationId?: string | undefined;
  onProject: (id: string) => void;
  onDocument: (id: string) => void;
  onConversation: (id: string) => void;
  onFolder: (category: string, open: boolean) => void;
  onNewProject: () => void;
  onEditProject: (id: string) => void;
  onDeleteProject: (id: string) => void;
  onNewDocument: () => void;
  onDeleteDocument: (id: string) => void;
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
  documentTitles,
  conversationId,
  onProject,
  onDocument,
  onConversation,
  onFolder,
  onNewProject,
  onEditProject,
  onDeleteProject,
  onNewDocument,
  onDeleteDocument,
  onNewConversation,
  onRenameConversation,
  onCollapse,
  onImport,
  onSettings,
}: SidebarProps) {
  const shareUrl = projectShareUrl(project?.index?.url);
  const links = [
    ...new Set([
      ...(project?.links ?? []),
      ...(project?.repository ? [project.repository] : []),
    ]),
  ];

  return (
    <aside className="sidebar" id="panel-files" aria-label="项目与资料">
      <MomoPortrait className="sidebar-watermark" />
      <div className="sidebar-sections">
        <SidebarSection
          title="项目"
          actions={
            <>
              <IconButton label="新建项目" onClick={onNewProject}>
                <Plus size={16} />
              </IconButton>
              {onCollapse && (
                <IconButton label="收起项目" onClick={onCollapse}>
                  <PanelLeftClose size={15} />
                </IconButton>
              )}
            </>
          }
        >
          {projects.length === 0 && <p className="side-empty">还没有项目</p>}
          {projects.map((item) => (
            <SidebarRow
              key={item.id}
              name={item.name}
              icon={<Folder size={16} aria-hidden="true" />}
              active={item.id === project?.id}
              onSelect={() => onProject(item.id)}
              status={<ProjectStatus project={item} />}
              actions={
                <>
                  <IconButton
                    label={`编辑项目：${item.name}`}
                    onClick={() => onEditProject(item.id)}
                  >
                    <Pencil size={13} aria-hidden="true" />
                  </IconButton>
                  <DeleteAction
                    label={`删除项目：${item.name}`}
                    onClick={() => onDeleteProject(item.id)}
                  />
                </>
              }
            />
          ))}
        </SidebarSection>
        {project && (
          <>
            <SidebarSection
              title="项目资料"
              actions={
                <>
                  <IconButton label="导入项目资料" onClick={onImport}>
                    <FolderInput size={15} aria-hidden="true" />
                  </IconButton>
                  <IconButton label="新建文档" onClick={onNewDocument}>
                    <Plus size={16} />
                  </IconButton>
                </>
              }
            >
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
                      <Chevron size={13} aria-hidden="true" />
                      <Folder size={15} aria-hidden="true" />
                      <span>{category}</span>
                      <span className="folder-count">{docs.length}</span>
                    </button>
                    {expanded && docs.length > 0 && (
                      <div className="folder-content">
                        {docs.map((doc) => {
                          const title = documentTitles?.[doc.id] ?? doc.title;
                          return (
                            <SidebarRow
                              key={doc.id}
                              name={title}
                              icon={<FileText size={14} aria-hidden="true" />}
                              active={doc.id === documentId}
                              onSelect={() => onDocument(doc.id)}
                              actions={
                                <DeleteAction
                                  label={`删除文档：${title}`}
                                  onClick={() => onDeleteDocument(doc.id)}
                                />
                              }
                            />
                          );
                        })}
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
              {links.map((url) => (
                <a
                  className="tree-row side-link"
                  key={url}
                  href={url}
                  target="_blank"
                  rel="noreferrer"
                  title={url}
                >
                  <Link size={14} aria-hidden="true" />
                  <span>{url}</span>
                  <ArrowUpRight size={12} aria-hidden="true" />
                </a>
              ))}
            </SidebarSection>
            <SidebarSection
              title="会话"
              label="项目会话"
              actions={
                <IconButton label="新建会话" onClick={onNewConversation}>
                  <Plus size={16} />
                </IconButton>
              }
            >
              {project.conversations.length === 0 && (
                <p className="side-empty">还没有会话</p>
              )}
              {project.conversations.map((chat) => (
                <ConversationRow
                  key={chat.id}
                  chat={chat}
                  active={chat.id === conversationId}
                  onSelect={() => onConversation(chat.id)}
                  onRename={(title) => onRenameConversation(chat.id, title)}
                />
              ))}
            </SidebarSection>
          </>
        )}
      </div>
      <div className="side-footer">
        <div className="side-profile">
          <span className="side-profile-mark">
            <MomoMark size={44} />
          </span>
          <span className="side-profile-copy">
            <strong>桃桃</strong>
            <span>你的 AI 产品搭子</span>
          </span>
        </div>
        <button className="connections-link" type="button" onClick={onSettings}>
          <Settings2 size={15} aria-hidden="true" />
          <span>连接设置</span>
        </button>
      </div>
    </aside>
  );
}

function SidebarSection({
  title,
  label = title,
  actions,
  children,
}: {
  title: string;
  label?: string;
  actions: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="side-section" aria-label={label}>
      <div className="side-heading">
        <h2>{title}</h2>
        <div className="icon-row">{actions}</div>
      </div>
      <div className="side-list">{children}</div>
    </section>
  );
}

function SidebarRow({
  name,
  icon,
  active,
  status,
  actions,
  onSelect,
  selectRef,
}: {
  name: string;
  icon: ReactNode;
  active: boolean;
  status?: ReactNode;
  actions: ReactNode;
  onSelect: () => void;
  selectRef?: Ref<HTMLButtonElement>;
}) {
  return (
    <div className={`side-item${active ? ' is-active' : ''}`}>
      <button
        type="button"
        className="tree-row side-item-open"
        aria-current={active ? 'true' : undefined}
        title={name}
        onClick={onSelect}
        ref={selectRef}
      >
        {icon}
        <span>{name}</span>
        {status}
      </button>
      <div className="side-item-actions">{actions}</div>
    </div>
  );
}

function DeleteAction({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) {
  return (
    <IconButton className="side-delete" label={label} onClick={onClick}>
      <Trash2 size={13} aria-hidden="true" />
    </IconButton>
  );
}

function ProjectStatus({ project }: { project: Project }) {
  return (
    <>
      {project.conversations.some((chat) => chat.status === 'waiting') && (
        <CircleDot
          size={13}
          className="task-await"
          aria-label="有会话等待你回答"
        />
      )}
      {project.conversations.some((chat) => chat.status === 'running') && (
        <span className="running-dot" role="img" aria-label="有任务正在执行" />
      )}
    </>
  );
}

function ConversationStatus({ chat }: { chat: Conversation }) {
  if (chat.status === 'waiting')
    return (
      <CircleDot size={13} className="task-await" aria-label="等待你回答" />
    );
  if (chat.status === 'running')
    return <span className="running-dot" role="img" aria-label="正在执行" />;
  return null;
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
  const openButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  useEffect(() => {
    if (editing) {
      input.current?.focus();
      input.current?.select();
    } else if (restoreFocus.current) {
      openButton.current?.focus();
      restoreFocus.current = false;
    }
  }, [editing]);
  function closeEditor() {
    restoreFocus.current = true;
    setEditing(false);
  }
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
      closeEditor();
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
            if (
              event.key === 'Escape' &&
              !event.nativeEvent.isComposing &&
              !saving
            ) {
              event.preventDefault();
              closeEditor();
            }
          }}
        />
        <div className="side-chat-edit-actions">
          <button type="submit" disabled={saving}>
            保存
          </button>
          <button type="button" disabled={saving} onClick={closeEditor}>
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
    <SidebarRow
      name={chat.title}
      icon={<MessageSquare size={14} aria-hidden="true" />}
      active={active}
      onSelect={onSelect}
      status={<ConversationStatus chat={chat} />}
      selectRef={openButton}
      actions={
        <IconButton
          label={`重命名会话：${chat.title}`}
          onClick={() => {
            setTitle(chat.title);
            setError('');
            setEditing(true);
          }}
        >
          <Pencil size={13} aria-hidden="true" />
        </IconButton>
      }
    />
  );
}
