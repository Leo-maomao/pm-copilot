import { categories, type Project } from '@pm-copilot/workbench-domain';
import {
  ArrowUpRight,
  BookOpenText,
  ChevronDown,
  ChevronRight,
  CircleDot,
  FileText,
  Folder,
  GitBranch,
  LayoutGrid,
  Link,
  MessageSquare,
  Plus,
  Settings2,
  ShoppingBag,
} from 'lucide-react';
import { IconButton } from './controls';
import type { ProjectView } from './state';

export function ProjectMark({ index }: { index: number }) {
  const Mark =
    index === 0 ? ShoppingBag : index === 1 ? BookOpenText : LayoutGrid;
  return (
    <span className={`project-mark project-mark--${index % 3}`}>
      <Mark size={14} />
    </span>
  );
}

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
  onImport,
  onSettings,
}: SidebarProps) {
  const shareUrl = projectShareUrl(project?.index?.url);
  return (
    <aside className="sidebar" id="panel-files" aria-label="项目与资料">
      <div className="sidebar-scroll">
        <div className="side-heading">
          <h2>项目</h2>
          <IconButton label="新建项目" onClick={onNewProject}>
            <Plus size={16} />
          </IconButton>
        </div>
        <div className="side-projects">
          {projects.map((item, index) => (
            <button
              type="button"
              key={item.id}
              className={`side-project ${item.id === project?.id ? 'is-active' : ''}`}
              aria-current={item.id === project?.id ? 'true' : undefined}
              onClick={() => onProject(item.id)}
            >
              <ProjectMark index={index} />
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
                    <Link size={14} />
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
                        {docs.length === 0 && (
                          <span className="folder-empty">暂无资料</span>
                        )}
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
                <IconButton label="新建项目会话" onClick={onNewConversation}>
                  <Plus size={16} />
                </IconButton>
              </div>
              <div className="side-chats">
                {project.conversations.length === 0 && (
                  <span className="folder-empty">暂无会话</span>
                )}
                {project.conversations.map((chat) => (
                  <button
                    type="button"
                    key={chat.id}
                    className={`tree-row side-chat ${chat.id === conversationId ? 'is-active' : ''}`}
                    aria-current={
                      chat.id === conversationId ? 'true' : undefined
                    }
                    title={chat.title}
                    onClick={() => onConversation(chat.id)}
                  >
                    <MessageSquare size={14} />
                    <span>{chat.title}</span>
                    {chat.status === 'running' && (
                      <span
                        className="running-dot"
                        role="img"
                        aria-label="正在执行"
                      />
                    )}
                    {chat.status === 'waiting' && (
                      <CircleDot
                        size={13}
                        className="task-await"
                        aria-label="等待你回答"
                      />
                    )}
                  </button>
                ))}
              </div>
            </section>
          </>
        )}
      </div>
      <div className="side-footer">
        {project && (
          <div
            className="repo-state"
            title={project.repository ? '关联仓库只读' : '项目没有关联业务仓库'}
          >
            <GitBranch size={14} />
            {project.repository ? (
              <span>已关联业务仓库 · 只读</span>
            ) : (
              <span>未关联业务仓库</span>
            )}
          </div>
        )}
        <button className="connections-link" type="button" onClick={onSettings}>
          <Settings2 size={15} />
          <span>连接与本地存储</span>
          <ArrowUpRight size={13} />
        </button>
      </div>
    </aside>
  );
}
