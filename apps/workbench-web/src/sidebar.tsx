import { Input } from '@pm-copilot/ui';
import {
  type Conversation,
  type Doc,
  type Project,
  projectCategories,
} from '@pm-copilot/workbench-domain';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  CircleDot,
  FileText,
  Folder,
  FolderKanban,
  FolderOpen,
  Link,
  MessageSquare,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { type ReactNode, type Ref, useEffect, useRef, useState } from 'react';
import { IconButton } from './controls';
import type { ProjectView } from './state';
import { showError } from './state';
import './sidebar.css';

interface SidebarProps {
  projects: Project[];
  project?: Project | undefined;
  view: ProjectView;
  documentId?: string | undefined;
  documents: Doc[];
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
  onRenameDocument: (id: string, title: string) => Promise<void>;
  onMoveDocument: (id: string, category: Doc['category']) => Promise<void>;
  onRenameCategory: (from: string, to: string) => Promise<void>;
  onDeleteCategory: (name: string) => Promise<void>;
  onNewConversation: () => void;
  onDeleteConversation: (id: string) => void;
  onRenameConversation: (id: string, title: string) => Promise<void>;
  onError: (message: string) => void;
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
  documents,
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
  onRenameDocument,
  onMoveDocument,
  onRenameCategory,
  onDeleteCategory,
  onNewConversation,
  onDeleteConversation,
  onRenameConversation,
  onError,
}: SidebarProps) {
  const [dropCategory, setDropCategory] = useState<string>();
  const [draggingDocumentId, setDraggingDocumentId] = useState<string>();
  const [editingCategory, setEditingCategory] = useState<string>();
  const [categoryName, setCategoryName] = useState('');
  const [savingCategory, setSavingCategory] = useState(false);
  const [categoryError, setCategoryError] = useState('');
  const shareUrl = projectShareUrl(project?.index?.url);
  const links = [
    ...new Set([
      ...(project?.links ?? []),
      ...(project?.repository ? [project.repository] : []),
    ]),
  ];
  const documentCategories = project ? projectCategories(project) : [];

  function startCategoryEdit(name: string) {
    setEditingCategory(name);
    setCategoryName(name);
    setCategoryError('');
  }

  function closeCategoryEdit() {
    setEditingCategory(undefined);
    setCategoryError('');
  }

  async function saveCategory() {
    if (!editingCategory || savingCategory) return;
    const next = categoryName.trim();
    if (!next) {
      setCategoryError('请输入目录名称');
      return;
    }
    setSavingCategory(true);
    setCategoryError('');
    try {
      await onRenameCategory(editingCategory, next);
      closeCategoryEdit();
    } catch (error) {
      setCategoryError(showError(error));
    } finally {
      setSavingCategory(false);
    }
  }

  return (
    <aside className="sidebar" id="panel-files" aria-label="项目与资料">
      <div className="sidebar-sections">
        <SidebarSection
          title="项目"
          actions={
            <IconButton label="新建项目" onClick={onNewProject}>
              <Plus size={16} />
            </IconButton>
          }
        >
          {projects.length === 0 && <p className="side-empty">还没有项目</p>}
          {projects.map((item) => (
            <SidebarRow
              key={item.id}
              name={item.name}
              icon={<FolderKanban size={16} aria-hidden="true" />}
              active={item.id === project?.id}
              onSelect={() => onProject(item.id)}
              status={<ProjectStatus project={item} />}
              actions={
                <>
                  <IconButton
                    label={`编辑项目：${item.name}`}
                    title="编辑"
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
              title="文档"
              actions={
                <IconButton label="新建文档" onClick={onNewDocument}>
                  <Plus size={16} />
                </IconButton>
              }
            >
              {documentCategories.map((category) => {
                const docs = project.documents.filter(
                  (doc) => doc.category === category,
                );
                const expanded =
                  view.folderVisibility[category] ??
                  docs.some((doc) => doc.id === documentId);
                const Chevron = expanded ? ChevronDown : ChevronRight;
                const FolderIcon = expanded ? FolderOpen : Folder;
                return (
                  <fieldset
                    key={category}
                    className={`file-folder${dropCategory === category ? ' is-drop-target' : ''}`}
                    onDragOver={(event) => {
                      if (!event.dataTransfer.types.includes('text/plain'))
                        return;
                      event.preventDefault();
                      event.dataTransfer.dropEffect = 'move';
                      setDropCategory(category);
                    }}
                    onDragLeave={(event) => {
                      const rect = event.currentTarget.getBoundingClientRect();
                      if (
                        event.clientX <= rect.left ||
                        event.clientX >= rect.right ||
                        event.clientY <= rect.top ||
                        event.clientY >= rect.bottom
                      ) {
                        setDropCategory(undefined);
                      }
                    }}
                    onDrop={(event) => {
                      event.preventDefault();
                      setDropCategory(undefined);
                      const id = event.dataTransfer.getData('text/plain');
                      if (!documents.some((doc) => doc.id === id)) return;
                      void onMoveDocument(id, category).catch((error) =>
                        onError(showError(error)),
                      );
                    }}
                  >
                    {editingCategory === category ? (
                      <form
                        className="side-chat-edit side-category-edit"
                        autoComplete="off"
                        onSubmit={(event) => {
                          event.preventDefault();
                          void saveCategory();
                        }}
                      >
                        <Input
                          aria-label="目录名称"
                          autoFocus
                          autoComplete="off"
                          maxLength={80}
                          value={categoryName}
                          disabled={savingCategory}
                          onChange={(event) =>
                            setCategoryName(event.target.value)
                          }
                          onKeyDown={(event) => {
                            if (event.key === 'Escape' && !savingCategory) {
                              event.preventDefault();
                              closeCategoryEdit();
                            }
                          }}
                        />
                        <div className="side-chat-edit-actions">
                          <button type="submit" disabled={savingCategory}>
                            保存
                          </button>
                          <button
                            type="button"
                            disabled={savingCategory}
                            onClick={closeCategoryEdit}
                          >
                            取消
                          </button>
                        </div>
                        {categoryError && (
                          <p className="inline-error" role="alert">
                            {categoryError}
                          </p>
                        )}
                      </form>
                    ) : (
                      <div className="side-item side-category-item">
                        <button
                          className="tree-row tree-folder"
                          type="button"
                          aria-expanded={expanded}
                          onClick={() => onFolder(category, !expanded)}
                        >
                          <Chevron size={13} aria-hidden="true" />
                          <FolderIcon size={15} aria-hidden="true" />
                          <span>{category}</span>
                          <span className="folder-count">{docs.length}</span>
                        </button>
                        <div className="side-item-actions">
                          <IconButton
                            label={`重命名目录：${category}`}
                            title="编辑"
                            onClick={() => startCategoryEdit(category)}
                          >
                            <Pencil size={13} aria-hidden="true" />
                          </IconButton>
                          <DeleteAction
                            label={`删除目录：${category}`}
                            onClick={() => {
                              void onDeleteCategory(category).catch((error) =>
                                onError(showError(error)),
                              );
                            }}
                          />
                        </div>
                      </div>
                    )}
                    {expanded && docs.length > 0 && (
                      <div className="folder-content">
                        {docs.map((doc) => {
                          const title = documentTitles?.[doc.id] ?? doc.title;
                          return (
                            <DocumentRow
                              key={doc.id}
                              doc={doc}
                              title={title}
                              active={doc.id === documentId}
                              onSelect={() => onDocument(doc.id)}
                              onRename={(next) =>
                                onRenameDocument(doc.id, next)
                              }
                              onDelete={() => onDeleteDocument(doc.id)}
                              dragging={draggingDocumentId === doc.id}
                              onDragStart={() => setDraggingDocumentId(doc.id)}
                              onDragEnd={() => {
                                setDraggingDocumentId(undefined);
                                setDropCategory(undefined);
                              }}
                            />
                          );
                        })}
                      </div>
                    )}
                    {draggingDocumentId && (
                      <div className="folder-drop-cover" aria-hidden="true" />
                    )}
                  </fieldset>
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
                  onDelete={() => onDeleteConversation(chat.id)}
                />
              ))}
            </SidebarSection>
          </>
        )}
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

function DocumentRow({
  doc,
  title: displayTitle,
  active,
  onSelect,
  onRename,
  onDelete,
  dragging,
  onDragStart,
  onDragEnd,
}: {
  doc: Doc;
  title: string;
  active: boolean;
  onSelect: () => void;
  onRename: (title: string) => Promise<void>;
  onDelete: () => void;
  dragging: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(displayTitle);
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
      setError('请输入文档名称');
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
          aria-label="文档名称"
          autoComplete="off"
          ref={input}
          maxLength={180}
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
    <fieldset
      className={`side-item${active ? ' is-active' : ''}${dragging ? ' is-dragging' : ''}`}
      draggable
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', doc.id);
        onDragStart();
      }}
      onDragEnd={onDragEnd}
    >
      <button
        type="button"
        className="tree-row side-item-open"
        aria-current={active ? 'true' : undefined}
        onClick={onSelect}
        ref={openButton}
      >
        <FileText size={14} aria-hidden="true" />
        <span>{displayTitle}</span>
      </button>
      <div className="side-item-actions">
        <IconButton
          label={`重命名文档：${displayTitle}`}
          title="编辑"
          onClick={() => {
            setTitle(displayTitle);
            setError('');
            setEditing(true);
          }}
        >
          <Pencil size={13} aria-hidden="true" />
        </IconButton>
        <DeleteAction label={`删除文档：${displayTitle}`} onClick={onDelete} />
      </div>
    </fieldset>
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
    <IconButton
      className="side-delete"
      label={label}
      title="删除"
      onClick={onClick}
    >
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
  onDelete,
}: {
  chat: Conversation;
  active: boolean;
  onSelect: () => void;
  onRename: (title: string) => Promise<void>;
  onDelete: () => void;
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
        <>
          <IconButton
            label={`重命名会话：${chat.title}`}
            title="编辑"
            onClick={() => {
              setTitle(chat.title);
              setError('');
              setEditing(true);
            }}
          >
            <Pencil size={13} aria-hidden="true" />
          </IconButton>
          <DeleteAction label={`删除会话：${chat.title}`} onClick={onDelete} />
        </>
      }
    />
  );
}
