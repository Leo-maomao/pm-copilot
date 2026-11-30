import {
  createRequirementClipboardMarkdown,
  maskMarkdownCodeFences,
  normalizeRequirementDescription,
  type RequirementImage,
  type RequirementSection,
  type RequirementStatus,
  requirementStatuses,
} from '@pm-copilot/core';
import DOMPurify from 'dompurify';
import {
  ChevronDown,
  Copy,
  Ellipsis,
  ImagePlus,
  Link as LinkIcon,
  ListFilter,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { marked } from 'marked';
import {
  createContext,
  memo,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { copyTextToClipboard } from './clipboard.js';
import {
  createDraftSessionId,
  type RequirementDraftStore,
  useRequirementDraft,
  useRequirementDrafts,
} from './editing-state.js';
import { useLibraryIndex } from './library-index.js';
import type { DisplayRequirement, PreviewImage } from './manager-types.js';
import {
  clearPendingRequirementLink,
  findActiveRequirementKey,
  getRequirementCardId,
  getRequirementKey,
  getRequirementPath,
  getShareOrigin,
  managerRequirementHistoryStateKey,
  managerRequirementPathStorageKey,
  persistManagerView,
  readPersistedManagerView,
  readRequirementLink,
} from './reading-navigation.js';
import {
  addRequirementVisual,
  createProject,
  createRequirement,
  deleteProject,
  deleteRequirement,
  deleteRequirementVisual,
  getWriteError,
  type LoadedRequirement,
  PermissionChangedError,
  type ProjectRequirements,
  RequirementConflictError,
  RequirementRequestError,
  readImageUrl,
  refreshProjectCollection,
  renameProject,
  scanProjectCollection,
  unlockEditor,
  updateRequirementContent,
  updateRequirementStatus,
  updateRequirementTitle,
  updateRequirementVisualName,
  updateVisualGroups,
  updateVisualOrder,
} from './requirement-source.js';
import { useModalDialog } from './use-modal-dialog.js';
import { ImagePreview, VisualEditorDialog } from './visual-editor.js';

type DisplayProject = Readonly<{
  project: ProjectRequirements;
  items: readonly DisplayRequirement[];
}>;

const emptyDisplayRequirements: readonly DisplayRequirement[] = [];

function getStatusLabel(status: RequirementStatus): string {
  return (
    requirementStatuses.find((definition) => definition.id === status)?.label ??
    status
  );
}

function findDisplayRequirement(
  projects: readonly ProjectRequirements[],
  target: DisplayRequirement,
): DisplayRequirement {
  const requirement = projects
    .find((project) => project.projectName === target.projectName)
    ?.requirements.find(
      (item) => item.assetKey === target.requirement.assetKey,
    );
  if (!requirement) throw new Error('Updated requirement was not returned.');
  return { ...target, requirement };
}

const requirementSearchText = new WeakMap<LoadedRequirement, string>();

function matchesRequirement(
  item: DisplayRequirement,
  normalizedQuery: string,
): boolean {
  if (!normalizedQuery) return false;
  let text = requirementSearchText.get(item.requirement);
  if (text === undefined) {
    const { document } = item.requirement;
    text = [
      document.title,
      ...document.sections.map((section) => section.description),
    ]
      .join('\n')
      .toLocaleLowerCase();
    requirementSearchText.set(item.requirement, text);
  }
  return [text, item.projectName, getStatusLabel(item.status)].some((value) =>
    value.toLocaleLowerCase().includes(normalizedQuery),
  );
}

function RequirementTreeItem({
  isActive,
  item,
  onNavigate,
}: {
  isActive: boolean;
  item: DisplayRequirement;
  onNavigate: (item: DisplayRequirement) => void;
}): React.JSX.Element {
  return (
    <button
      aria-current={isActive ? 'true' : undefined}
      className={`tree-item ${isActive ? 'tree-item--active' : ''}`}
      onClick={() => onNavigate(item)}
      type="button"
    >
      <span className="tree-item-title">{item.requirement.document.title}</span>
      <span className={`tree-status tree-status--${item.status}`}>
        {getStatusLabel(item.status)}
      </span>
      <small>
        {new Date(item.requirement.document.updatedAt).toLocaleDateString(
          'zh-CN',
        )}
      </small>
    </button>
  );
}

/** Gap between a project row and its menu, and its smallest viewport margin. */
const menuOffset = 3;

/**
 * Where a project menu fits: beside its row, flipped to whichever side of the
 * row has room and clamped to the viewport.
 *
 * The tree body scrolls with `overflow: auto` and is only as tall as its
 * content, so a menu positioned inside it is clipped by that edge — losing its
 * first or last entry. Measured against the viewport instead, it always fits.
 */
function readMenuPlacement(
  actions: HTMLElement,
  menu: HTMLElement,
): Readonly<{ above: boolean; left: number; top: number }> {
  const rowBox = actions.getBoundingClientRect();
  const menuHeight = menu.offsetHeight;
  const roomBelow = window.innerHeight - rowBox.bottom;
  const above = roomBelow < menuHeight + menuOffset && rowBox.top > roomBelow;
  const top = above
    ? rowBox.top - menuHeight - menuOffset
    : rowBox.bottom + menuOffset;
  return {
    above,
    left: Math.max(menuOffset, rowBox.right - menu.offsetWidth),
    top: Math.max(
      menuOffset,
      Math.min(top, window.innerHeight - menuHeight - menuOffset),
    ),
  };
}

function RequirementTree({
  displayProjects,
  onNavigate,
  activeProjectName,
  activeRequirementKey,
  onSelectProject,
  collapsedProjects,
  onToggleProject,
  canCreate,
  onCreate,
  onCreateProject,
  onDeleteProject,
  onRenameProject,
  onRequestEditing,
  scrollContainerRef,
}: {
  displayProjects: readonly DisplayProject[];
  onNavigate: (item: DisplayRequirement) => void;
  activeProjectName: string | undefined;
  /** Selected in the tree because the detail pane is scrolled to it. */
  activeRequirementKey: string | undefined;
  onSelectProject: (projectName: string) => void;
  collapsedProjects: Readonly<Record<string, boolean>>;
  onToggleProject: (projectName: string, collapsed: boolean) => void;
  canCreate: boolean;
  onCreate: (projectName: string) => void;
  onCreateProject: () => void;
  onDeleteProject: (project: ProjectRequirements) => void;
  onRenameProject: (project: ProjectRequirements) => void;
  onRequestEditing: () => void;
  /** The scrolling tree body the project menus have to stay inside. */
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
}): React.JSX.Element {
  const [actionProjectName, setActionProjectName] = useState<string>();
  // The row whose menu is placed, and where that menu goes: hovering and
  // focusing both reveal a menu, and only one row can be under the pointer at a
  // time, so a single project decides for whichever menu is showing.
  const [menuPlacement, setMenuPlacement] =
    useState<
      Readonly<{
        above: boolean;
        left: number;
        projectName: string;
        top: number;
      }>
    >();
  const menuAnchorRef =
    useRef<Readonly<{ element: HTMLElement; projectName: string }>>(undefined);

  useEffect(() => {
    if (!actionProjectName) return;
    function closeOnOutsidePointer(event: PointerEvent): void {
      if (!menuAnchorRef.current?.element.contains(event.target as Node)) {
        setActionProjectName(undefined);
      }
    }
    document.addEventListener('pointerdown', closeOnOutsidePointer);
    return () =>
      document.removeEventListener('pointerdown', closeOnOutsidePointer);
  }, [actionProjectName]);

  function placeProjectMenu(projectName: string, actions: HTMLElement): void {
    const menu = actions.querySelector('.tree-project-action-menu');
    if (!(menu instanceof HTMLElement)) return;
    menuAnchorRef.current = { element: actions, projectName };
    const placement = readMenuPlacement(actions, menu);
    setMenuPlacement((current) =>
      current &&
      current.projectName === projectName &&
      current.above === placement.above &&
      current.left === placement.left &&
      current.top === placement.top
        ? current
        : { ...placement, projectName },
    );
  }

  // A viewport-fixed menu does not travel with the scrolling tree, so it is
  // re-anchored while the row under it moves.
  // biome-ignore lint/correctness/useExhaustiveDependencies: Re-anchoring only reads the DOM and the stable setters.
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    function reanchor(): void {
      const anchor = menuAnchorRef.current;
      if (!anchor) return;
      if (
        !anchor.element.matches(
          ':hover, :focus-within, .tree-project-actions--open',
        )
      ) {
        return;
      }
      placeProjectMenu(anchor.projectName, anchor.element);
    }
    container.addEventListener('scroll', reanchor);
    return () => container.removeEventListener('scroll', reanchor);
  }, [scrollContainerRef]);

  return (
    <nav aria-label="需求目录">
      {canCreate && (
        <button
          className="tree-create-project"
          onClick={onCreateProject}
          type="button"
        >
          <Plus aria-hidden="true" size={15} />
          <span>新增项目</span>
        </button>
      )}
      {displayProjects.map(({ project, items: projectItems }) => {
        return (
          <div
            className={`tree-project ${activeProjectName === project.projectName ? 'tree-project--active' : ''}`}
            key={project.projectName}
          >
            <details
              onToggle={(event) => {
                onToggleProject(project.projectName, !event.currentTarget.open);
              }}
              open={!collapsedProjects[project.projectName]}
            >
              {/* biome-ignore lint/a11y/noStaticElementInteractions: summary is the native keyboard-accessible toggle control. */}
              <summary onClick={() => onSelectProject(project.projectName)}>
                <ChevronDown aria-hidden="true" size={15} />
                <span>{project.projectName}</span>
                <small>{projectItems.length}</small>
              </summary>
              <div className="tree-project-content">
                {projectItems.map((item) => (
                  <RequirementTreeItem
                    isActive={
                      activeRequirementKey ===
                      getRequirementKey(
                        item.projectName,
                        item.requirement.document.id,
                      )
                    }
                    item={item}
                    key={item.requirement.document.id}
                    onNavigate={onNavigate}
                  />
                ))}
              </div>
            </details>
            {/* biome-ignore lint/a11y/noStaticElementInteractions: these only measure where to open the menu; the button inside stays the control. */}
            <div
              className={`tree-project-actions ${actionProjectName === project.projectName ? 'tree-project-actions--open' : ''}`}
              onFocus={(event) =>
                placeProjectMenu(project.projectName, event.currentTarget)
              }
              onKeyDown={(event) => {
                if (actionProjectName !== project.projectName) return;
                if (event.key === 'Escape') {
                  event.preventDefault();
                  setActionProjectName(undefined);
                  event.currentTarget
                    .querySelector<HTMLButtonElement>('.tree-project-more')
                    ?.focus();
                  return;
                }
                if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')
                  return;
                event.preventDefault();
                const items = Array.from(
                  event.currentTarget.querySelectorAll<HTMLButtonElement>(
                    '[role="menuitem"]',
                  ),
                );
                const current = items.indexOf(
                  document.activeElement as HTMLButtonElement,
                );
                const next =
                  event.key === 'ArrowDown'
                    ? (current + 1) % items.length
                    : current <= 0
                      ? items.length - 1
                      : current - 1;
                items[next]?.focus();
              }}
              onPointerEnter={(event) =>
                placeProjectMenu(project.projectName, event.currentTarget)
              }
            >
              <button
                aria-expanded={
                  canCreate && actionProjectName === project.projectName
                }
                aria-haspopup={canCreate ? 'menu' : undefined}
                aria-label={
                  canCreate ? `${project.projectName} 更多操作` : '进入编辑状态'
                }
                className="tree-project-more"
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  if (!canCreate) {
                    onRequestEditing();
                    return;
                  }
                  setActionProjectName((current) =>
                    current === project.projectName
                      ? undefined
                      : project.projectName,
                  );
                }}
                title={canCreate ? '更多操作' : '进入编辑状态'}
                type="button"
              >
                <Ellipsis aria-hidden="true" size={18} />
              </button>
              {canCreate && (
                <div
                  className={`tree-project-action-menu ${menuPlacement?.projectName === project.projectName && menuPlacement.above ? 'tree-project-action-menu--above' : ''}`}
                  role="menu"
                  style={
                    menuPlacement?.projectName === project.projectName
                      ? {
                          left: `${menuPlacement.left}px`,
                          top: `${menuPlacement.top}px`,
                        }
                      : undefined
                  }
                >
                  <button
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      setActionProjectName(undefined);
                      onCreate(project.projectName);
                    }}
                    role="menuitem"
                    title="新建需求"
                    type="button"
                  >
                    <Plus aria-hidden="true" size={15} />
                    <span>新建需求</span>
                  </button>
                  <button
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      setActionProjectName(undefined);
                      onRenameProject(project);
                    }}
                    role="menuitem"
                    title="重命名项目"
                    type="button"
                  >
                    <Pencil aria-hidden="true" size={14} />
                    <span>重命名</span>
                  </button>
                  <button
                    className="tree-project-action-menu-delete"
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      setActionProjectName(undefined);
                      onDeleteProject(project);
                    }}
                    role="menuitem"
                    title="删除项目"
                    type="button"
                  >
                    <Trash2 aria-hidden="true" size={14} />
                    <span>删除项目</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </nav>
  );
}

type RequirementTopic = Readonly<{
  content: string;
  label: string;
}>;

const sectionTopicsCache = new WeakMap<
  RequirementSection,
  readonly RequirementTopic[]
>();
const renderedTopicsCache = new WeakMap<
  readonly RequirementTopic[],
  Readonly<{ sectionLabel: string; html: readonly string[] }>
>();

function readSectionTopics(
  section: RequirementSection,
): readonly RequirementTopic[] {
  const cached = sectionTopicsCache.get(section);
  if (cached) return cached;
  const topics = splitRequirementTopics(section.description);
  sectionTopicsCache.set(section, topics);
  return topics;
}

function splitRequirementTopics(
  description: string,
): readonly RequirementTopic[] {
  const lines = normalizeRequirementDescription(description).split('\n');
  const groups: string[][] = [];
  let current: string[] = [];
  const proseLines = maskMarkdownCodeFences(lines.join('\n')).split('\n');
  for (const [lineIndex, line] of lines.entries()) {
    if (/^###\s+/u.test(proseLines[lineIndex] ?? '') && current.length > 0) {
      groups.push(current);
      current = [];
    }
    current.push(line);
  }
  if (current.length > 0 || groups.length === 0) groups.push(current);
  return groups.map((group) => {
    const content = group.join('\n').trim();
    const firstContentLine = group.find((line) => line.trim().length > 0);
    const heading = firstContentLine
      ? /^###\s+(.+)$/u.exec(firstContentLine)
      : undefined;
    return {
      content,
      label: heading?.[1]?.trim() ?? '',
    };
  });
}

function joinRequirementTopics(topics: readonly RequirementTopic[]): string {
  return topics
    .map((topic) => topic.content.trim())
    .filter(Boolean)
    .join('\n\n');
}

function stripTopicHeading(content: string, labels: readonly string[]): string {
  const markdownHeading = /^(?:#{2,3})\s+([^\n]+)\n?/u.exec(content);
  const htmlHeading =
    /^<h[1-3](?:\s[^>]*)?>\s*([\s\S]*?)\s*<\/h[1-3]>\s*/iu.exec(content);
  const heading = markdownHeading ?? htmlHeading;
  if (!heading) return content.trim();
  const headingText = heading[1]?.replace(/<[^>]+>/gu, '').trim();
  if (!headingText || !labels.some((label) => label.trim() === headingText)) {
    return content.trim();
  }
  return content.slice(heading[0].length).trim();
}

function getSectionDisplayTitle(section: RequirementSection): string {
  const title = section.title.trim();
  return section.images.length === 0 && /^图示 [1-9]\d*$/u.test(title)
    ? ''
    : title;
}

const imageRefreshContext = createContext(0);

function RequirementImageView({
  image,
  requirement,
  onPreview,
}: {
  image: RequirementImage;
  requirement: LoadedRequirement;
  onPreview: (image: PreviewImage) => void;
}): React.JSX.Element {
  const refreshVersion = useContext(imageRefreshContext);
  const [failedVersion, setFailedVersion] = useState<number | undefined>();
  const [attempt, setAttempt] = useState(0);
  const src = `${readImageUrl(requirement, image.path)}&refresh=${refreshVersion}&retry=${attempt}`;
  const failed = failedVersion === refreshVersion;

  if (failed) {
    return (
      <div className="requirement-image-error" role="status">
        <span>图示“{image.alt}”加载失败</span>
        <button
          onClick={() => {
            setAttempt((current) => current + 1);
            setFailedVersion(undefined);
          }}
          type="button"
        >
          重试
        </button>
      </div>
    );
  }

  return (
    <button
      aria-label={`查看图示：${image.alt}`}
      className="requirement-image-trigger"
      onClick={() => onPreview({ alt: image.alt, src })}
      type="button"
    >
      <img alt="" onError={() => setFailedVersion(refreshVersion)} src={src} />
    </button>
  );
}

function RequirementBody({
  images,
  requirement,
  topics,
  isChild,
  topicActions,
  topicDraft,
  topicEditing,
  onEditTopic,
  onTopicDraftChange,
  onPreview,
  sectionLabel,
  autoFocusTopicIndex,
}: {
  images: readonly RequirementImage[];
  requirement: LoadedRequirement;
  topics: readonly RequirementTopic[];
  isChild: boolean;
  topicActions: (topicIndex: number) => React.ReactNode;
  topicDraft: (topicIndex: number) => string | undefined;
  topicEditing: (topicIndex: number) => boolean;
  onEditTopic: ((topicIndex: number, trigger: HTMLElement) => void) | undefined;
  onTopicDraftChange: (topicIndex: number, next: string) => void;
  onPreview: (image: PreviewImage) => void;
  sectionLabel: string;
  autoFocusTopicIndex: number | undefined;
}): React.JSX.Element {
  const editorRefs = useRef<Array<HTMLTextAreaElement | null>>([]);

  useLayoutEffect(() => {
    topics.forEach((_, index) => {
      const editor = editorRefs.current[index];
      const draft = topicDraft(index);
      if (!editor || draft === undefined) return;
      editor.style.height = 'auto';
      const borders = editor.offsetHeight - editor.clientHeight;
      editor.style.height = `${editor.scrollHeight + borders}px`;
    });
  }, [topicDraft, topics]);

  useLayoutEffect(() => {
    if (autoFocusTopicIndex === undefined) return;
    const editor = editorRefs.current[autoFocusTopicIndex];
    if (!editor) return;
    editor.focus({ preventScroll: true });
    const end = editor.value.length;
    editor.setSelectionRange(end, end);
  }, [autoFocusTopicIndex]);

  const sectionTopicLabel = isChild
    ? sectionLabel
    : topics[0]?.label || sectionLabel;
  const showUntitledSectionActions =
    isChild &&
    !sectionLabel &&
    topics.length === 1 &&
    onEditTopic !== undefined;
  const showSectionHeader =
    isChild && (Boolean(sectionLabel) || showUntitledSectionActions);
  const renderedTopics = useMemo(() => {
    const cached = renderedTopicsCache.get(topics);
    if (cached?.sectionLabel === sectionLabel) return cached.html;
    const topicHeadingLabels = [
      sectionLabel,
      ...topics.map((topic) => topic.label),
    ];
    const html = topics.map((topic) => {
      const content = stripTopicHeading(topic.content, topicHeadingLabels);
      return DOMPurify.sanitize(
        marked.parse(content || '待补充需求内容。', {
          async: false,
        }),
      );
    });
    renderedTopicsCache.set(topics, { sectionLabel, html });
    return html;
  }, [sectionLabel, topics]);

  return (
    <div
      className={`requirement-body ${isChild ? 'requirement-body--child' : ''} ${images.length > 0 ? 'requirement-body--visual' : ''}`}
    >
      {images.length > 0 && (
        <section aria-label="图示" className="section-images">
          {images.map((image) => (
            <RequirementImageView
              image={image}
              key={`${requirement.assetKey}:${image.path}`}
              onPreview={onPreview}
              requirement={requirement}
            />
          ))}
        </section>
      )}
      <div
        className={`requirement-body-text${showUntitledSectionActions ? ' requirement-body-text--inline-actions' : ''}`}
      >
        {showSectionHeader && (
          <header
            className={`requirement-section-header ${sectionLabel ? '' : 'requirement-section-header--empty'}`}
          >
            {sectionLabel && <h3>{sectionLabel}</h3>}
            {topics.length === 1 &&
              (topicEditing(0)
                ? topicActions(0)
                : onEditTopic && (
                    <button
                      aria-label={
                        sectionTopicLabel
                          ? `编辑${sectionTopicLabel}`
                          : '编辑内容'
                      }
                      className="edit-section-body"
                      onClick={(event) => onEditTopic(0, event.currentTarget)}
                      title={
                        sectionTopicLabel
                          ? `编辑${sectionTopicLabel}`
                          : '编辑内容'
                      }
                      type="button"
                    >
                      <Pencil aria-hidden="true" size={14} />
                      <span>编辑</span>
                    </button>
                  ))}
          </header>
        )}
        <div className="requirement-topic-list">
          {topics.map((topic, index) => {
            const isEditing = topicEditing(index);
            const draft = topicDraft(index);
            const showTopicHeader =
              topics.length > 1 || (!isChild && topic.label !== '');
            return (
              <section
                className="requirement-topic"
                key={`${topic.label}-${topic.content}`}
              >
                {showTopicHeader && (
                  <header className="requirement-topic-header">
                    <h3>{topic.label}</h3>
                    {isEditing
                      ? topicActions(index)
                      : onEditTopic && (
                          <button
                            aria-label={`编辑${topic.label}`}
                            className="edit-topic-body"
                            onClick={(event) =>
                              onEditTopic(index, event.currentTarget)
                            }
                            title={`编辑${topic.label}`}
                            type="button"
                          >
                            <Pencil aria-hidden="true" size={14} />
                            <span>编辑</span>
                          </button>
                        )}
                  </header>
                )}
                {isEditing ? (
                  <div className="requirement-body-editor-shell">
                    <textarea
                      aria-label={`需求正文：${(isChild ? sectionLabel : '') || topic.label || '内容'}`}
                      className="requirement-body-editor"
                      onChange={(event) =>
                        onTopicDraftChange(index, event.target.value)
                      }
                      ref={(element) => {
                        editorRefs.current[index] = element;
                      }}
                      spellCheck={false}
                      value={draft}
                    />
                    {!showTopicHeader && !isChild && topicActions(index)}
                  </div>
                ) : (
                  <div
                    className="requirement-markdown"
                    // biome-ignore lint/security/noDangerouslySetInnerHtml: DOMPurify sanitizes the rendered Markdown before insertion.
                    dangerouslySetInnerHTML={{
                      __html: renderedTopics[index] ?? '',
                    }}
                  />
                )}
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function EditorUnlockDialog({
  onClose,
  onUnlocked,
}: {
  onClose: () => void;
  onUnlocked: () => Promise<void>;
}): React.JSX.Element {
  const [passcode, setPasscode] = useState('');
  const [error, setError] = useState<string>();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const dialogRef = useModalDialog(true);
  const inputRef = useRef<HTMLInputElement>(null);
  const cellsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    if (error && !isSubmitting) inputRef.current?.focus();
  }, [error, isSubmitting]);

  useEffect(() => {
    const cells = cellsRef.current;
    if (cells && passcode.length > 4) cells.scrollLeft = cells.scrollWidth;
  }, [passcode]);

  async function verify(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (!passcode || isSubmitting) return;
    setIsSubmitting(true);
    setError(undefined);
    try {
      await unlockEditor(passcode);
      await onUnlocked();
      onClose();
    } catch (error) {
      const status =
        error instanceof RequirementRequestError ? error.status : undefined;
      switch (status) {
        case 401:
          setError('口令错误，请重新输入。');
          setPasscode('');
          break;
        case 429:
          setError('尝试次数过多，请稍后重试。');
          break;
        case 503:
          setError('管理器暂时无法保存登录状态，请稍后重试。');
          break;
        case undefined:
          setError('无法连接管理器，请检查连接后重试。');
          break;
        default:
          setError('解锁失败，请刷新页面后重试。');
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-label="进入编辑状态"
      className={`editor-unlock-dialog ${error ? 'editor-unlock-dialog--error' : ''}`}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <div aria-hidden="true" className="editor-matrix-rain">
        {[
          '01ﾊﾐﾋｰｳｼﾅﾓﾆｻﾜﾂ',
          'ﾐｶﾘｨｰｳ01ｼﾄﾆﾎﾍ',
          'ｼﾅﾆﾊ01ﾐﾘｳﾂｵ',
          'ﾎﾓﾆｳｼ01ﾍｻﾐ',
          '01ﾂｷﾆﾐｶｵｼﾅ',
          'ﾍｻﾜ01ﾓﾘﾊｳｼ',
          'ﾆｼﾄﾐ01ｶﾊﾓ',
          'ｳ01ﾘﾅｻﾎﾍﾐ',
          'ﾂﾐﾆｼ01ﾜｶﾎ',
          'ｶﾊﾓｼﾅ01ﾘｳ',
          '01ﾍｳｼﾐﾆﾂｻ',
          'ﾘﾓ01ﾊｼﾅｶﾎ',
        ].map((glyphs, index) => (
          <span
            className="editor-matrix-column"
            key={glyphs}
            style={{
              left: `${(index / 12) * 100}%`,
              animationDelay: `${-index * 0.71}s`,
              animationDuration: `${7 + (index % 5) * 1.4}s`,
            }}
          >
            {`${glyphs}\n${glyphs}\n${glyphs}\n${glyphs}\n${glyphs}\n${glyphs}\n${glyphs}\n${glyphs}\n${glyphs}\n${glyphs}\n${glyphs}\n${glyphs}`}
          </span>
        ))}
      </div>
      <form
        className="editor-unlock-form"
        onSubmit={(event) => void verify(event)}
      >
        <label className="visually-hidden" htmlFor="editor-passcode">
          编辑口令
        </label>
        <div className="editor-unlock-field">
          <div
            aria-hidden="true"
            className="editor-unlock-cells"
            ref={cellsRef}
          >
            {Array.from(
              { length: Math.max(4, passcode.length) },
              (_, index) => (
                <span
                  className={`editor-unlock-cell ${index === Math.min(passcode.length, Math.max(4, passcode.length) - 1) ? 'editor-unlock-cell--active' : ''}`}
                  // biome-ignore lint/suspicious/noArrayIndexKey: slots have stable positions
                  key={index}
                >
                  {index < passcode.length ? '•' : ''}
                </span>
              ),
            )}
          </div>
          <input
            autoComplete="current-password"
            disabled={isSubmitting}
            id="editor-passcode"
            name="password"
            onChange={(event) => {
              setPasscode(event.target.value);
              setError(undefined);
            }}
            ref={inputRef}
            spellCheck={false}
            type="password"
            value={passcode}
          />
        </div>
        <button disabled={!passcode || isSubmitting} type="submit">
          {isSubmitting ? '解锁中…' : '解锁'}
        </button>
        {error && <p role="alert">{error}</p>}
      </form>
    </dialog>
  );
}

function RecoveredDraftDialog({
  drafts,
  onClose,
}: {
  drafts: ReturnType<RequirementDraftStore['getRecoveredDrafts']>;
  onClose: () => void;
}): React.JSX.Element {
  const dialogRef = useModalDialog(true);
  return (
    <dialog
      aria-label="恢复的编辑草稿"
      className="recovered-draft-dialog"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      ref={dialogRef}
    >
      <header>
        <h2 className="recovered-draft-title">恢复的编辑草稿</h2>
        <button aria-label="关闭" onClick={onClose} type="button">
          ×
        </button>
      </header>
      {drafts.map((draft) => (
        <section key={draft.assetKey}>
          <h3 className="recovered-draft-requirement-title">{draft.title}</h3>
          <p className="recovered-draft-identifier">{draft.assetKey}</p>
          <pre>{draft.content || '草稿内容为空'}</pre>
        </section>
      ))}
    </dialog>
  );
}

function RequirementSearchResults({
  activeIndex,
  onSelect,
  results,
}: {
  activeIndex: number;
  onSelect: (item: DisplayRequirement) => void;
  results: readonly DisplayRequirement[];
}): React.JSX.Element {
  return (
    <div
      aria-label="搜索结果"
      className="requirement-search-results"
      id="requirement-search-results"
      role="listbox"
      tabIndex={-1}
    >
      {results.length > 0 ? (
        results.map((item, index) => (
          <button
            type="button"
            tabIndex={-1}
            aria-selected={index === activeIndex}
            id={`requirement-search-result-${index}`}
            role="option"
            onClick={() => onSelect(item)}
            onMouseDown={(event) => event.preventDefault()}
            className="requirement-search-option"
            key={getRequirementKey(
              item.projectName,
              item.requirement.document.id,
            )}
          >
            <span className="search-result-heading">
              <span className="search-result-title">
                {item.requirement.document.title}
              </span>
              <span
                className={`search-result-status search-result-status--${item.status}`}
              >
                {getStatusLabel(item.status)}
              </span>
              <time dateTime={item.requirement.document.updatedAt}>
                {new Date(
                  item.requirement.document.updatedAt,
                ).toLocaleDateString('zh-CN')}
              </time>
            </span>
            <small className="search-result-project">{item.projectName}</small>
          </button>
        ))
      ) : (
        <div className="search-results-empty">未找到需求</div>
      )}
    </div>
  );
}

function NewProjectDialog({
  onClose,
  onCreate,
}: {
  onClose: () => void;
  onCreate: (projectName: string, origin: string) => Promise<void>;
}): React.JSX.Element {
  const [projectName, setProjectName] = useState('');
  const [origin, setOrigin] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState<string>();
  const dialogRef = useModalDialog(true);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  async function submit(
    event: React.FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    const nextProjectName = projectName.trim();
    if (!nextProjectName || isCreating) return;
    setIsCreating(true);
    setError(undefined);
    try {
      await onCreate(nextProjectName, origin.trim());
      onClose();
    } catch (error) {
      setError(getWriteError(error, '新增项目'));
    } finally {
      setIsCreating(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-label="新增项目"
      className="new-project-dialog"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <form
        className="new-project-surface"
        onSubmit={(event) => void submit(event)}
      >
        <header>
          <h2>新增项目</h2>
          <button
            aria-label="关闭新增项目"
            className="new-project-close"
            onClick={onClose}
            type="button"
          >
            <X aria-hidden="true" size={18} />
          </button>
        </header>
        <input
          aria-label="项目名称"
          disabled={isCreating}
          onChange={(event) => setProjectName(event.target.value)}
          placeholder="输入项目名称"
          ref={inputRef}
          value={projectName}
        />
        <input
          aria-label="Git 仓库名"
          disabled={isCreating}
          onChange={(event) => setOrigin(event.target.value)}
          placeholder="Git 仓库名（可选）"
          value={origin}
        />
        <p className="new-project-hint">
          插件按 Git
          仓库名查找需求。目录名与仓库名不一致时必须填写，否则插件看不到该项目。
        </p>
        {error && <p role="alert">{error}</p>}
        <footer>
          <button
            className="new-project-submit"
            disabled={!projectName.trim() || isCreating}
            type="submit"
          >
            创建项目
          </button>
        </footer>
      </form>
    </dialog>
  );
}

function RenameProjectDialog({
  project,
  onClose,
  onRename,
}: {
  project: ProjectRequirements;
  onClose: () => void;
  onRename: (projectName: string) => Promise<void>;
}): React.JSX.Element {
  const [projectName, setProjectName] = useState(project.projectName);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string>();
  const dialogRef = useModalDialog(true);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  async function submit(
    event: React.FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    const nextProjectName = projectName.trim();
    if (!nextProjectName || isSaving) return;
    setIsSaving(true);
    setError(undefined);
    try {
      await onRename(nextProjectName);
      onClose();
    } catch (error) {
      setError(getWriteError(error, '重命名项目'));
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-label="重命名项目"
      className="new-project-dialog"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <form
        className="new-project-surface"
        onSubmit={(event) => void submit(event)}
      >
        <header>
          <h2>重命名项目</h2>
          <button
            aria-label="关闭重命名项目"
            className="new-project-close"
            onClick={onClose}
            type="button"
          >
            <X aria-hidden="true" size={18} />
          </button>
        </header>
        <input
          aria-label="项目名称"
          disabled={isSaving}
          onChange={(event) => setProjectName(event.target.value)}
          ref={inputRef}
          value={projectName}
        />
        {error && <p role="alert">{error}</p>}
        <footer>
          <button
            className="new-project-submit"
            disabled={!projectName.trim() || isSaving}
            type="submit"
          >
            保存
          </button>
        </footer>
      </form>
    </dialog>
  );
}

function DeleteProjectDialog({
  project,
  onClose,
  onDelete,
}: {
  project: ProjectRequirements;
  onClose: () => void;
  onDelete: () => Promise<void>;
}): React.JSX.Element {
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string>();
  const dialogRef = useModalDialog(true);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeButtonRef.current?.focus();
  }, []);

  async function confirm(): Promise<void> {
    if (isDeleting) return;
    setIsDeleting(true);
    setError(undefined);
    try {
      await onDelete();
      onClose();
    } catch (error) {
      setError(getWriteError(error, '删除项目'));
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-label="删除项目"
      className="new-project-dialog project-delete-dialog"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <section className="new-project-surface project-delete-surface">
        <header>
          <h2 className="project-delete-title">
            <Trash2 aria-hidden="true" size={17} />
            <span>删除项目</span>
          </h2>
          <button
            aria-label="关闭删除项目"
            className="new-project-close"
            onClick={onClose}
            ref={closeButtonRef}
            type="button"
          >
            <X aria-hidden="true" size={18} />
          </button>
        </header>
        <p>
          将删除“{project.projectName}”及其 {project.requirements.length}{' '}
          条需求和图示，未保存的草稿也会清除，此操作无法恢复。
        </p>
        {error && <p role="alert">{error}</p>}
        <footer>
          <button
            className="project-delete-cancel"
            disabled={isDeleting}
            onClick={onClose}
            type="button"
          >
            取消
          </button>
          <button
            className="project-delete-confirm"
            disabled={isDeleting}
            onClick={() => void confirm()}
            type="button"
          >
            <Trash2 aria-hidden="true" size={14} />
            删除项目
          </button>
        </footer>
      </section>
    </dialog>
  );
}

function DeleteRequirementDialog({
  item,
  onClose,
  onDelete,
}: {
  item: DisplayRequirement;
  onClose: () => void;
  onDelete: () => Promise<void>;
}): React.JSX.Element {
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string>();
  const dialogRef = useModalDialog(true);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeButtonRef.current?.focus();
  }, []);

  async function confirm(): Promise<void> {
    if (isDeleting) return;
    setIsDeleting(true);
    setError(undefined);
    try {
      await onDelete();
      onClose();
    } catch (error) {
      setError(getWriteError(error, '删除需求'));
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-label="删除需求"
      className="new-project-dialog project-delete-dialog"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <section className="new-project-surface project-delete-surface">
        <header>
          <h2 className="project-delete-title">
            <Trash2 aria-hidden="true" size={17} />
            <span>删除需求</span>
          </h2>
          <button
            aria-label="关闭删除需求"
            className="new-project-close"
            onClick={onClose}
            ref={closeButtonRef}
            type="button"
          >
            <X aria-hidden="true" size={18} />
          </button>
        </header>
        <p>
          将删除“{item.requirement.document.title}
          ”及其图示，未保存的草稿也会清除，此操作无法恢复。
        </p>
        {error && <p role="alert">{error}</p>}
        <footer>
          <button
            className="project-delete-cancel"
            disabled={isDeleting}
            onClick={onClose}
            type="button"
          >
            取消
          </button>
          <button
            className="project-delete-confirm"
            disabled={isDeleting}
            onClick={() => void confirm()}
            type="button"
          >
            <Trash2 aria-hidden="true" size={14} />
            删除需求
          </button>
        </footer>
      </section>
    </dialog>
  );
}

/** One-shot copy button: it reports the result in place for a moment. */
function CopyActionButton({
  ariaLabel,
  icon,
  idleLabel,
  text,
  title,
}: {
  ariaLabel: string;
  icon: React.ReactNode;
  idleLabel: string;
  text: string;
  /** Tooltip, kept on the state that explains what will be copied. */
  title: string;
}): React.JSX.Element {
  const [state, setState] = useState<'idle' | 'copied' | 'error'>('idle');
  const resetTimer = useRef<number | undefined>(undefined);

  return (
    <button
      aria-label={
        state === 'idle'
          ? ariaLabel
          : `${ariaLabel}，${state === 'copied' ? '已复制' : '复制失败，请重试'}`
      }
      className={`copy-requirement${state === 'copied' ? ' copy-requirement--copied' : ''}${state === 'error' ? ' copy-requirement--error' : ''}`}
      onClick={async () => {
        const copied = await copyTextToClipboard(text);
        setState(copied ? 'copied' : 'error');
        if (resetTimer.current) window.clearTimeout(resetTimer.current);
        resetTimer.current = window.setTimeout(() => setState('idle'), 2200);
      }}
      title={title}
      type="button"
    >
      {icon}
      <span aria-live="polite">
        {state === 'copied'
          ? '已复制'
          : state === 'error'
            ? '重试复制'
            : idleLabel}
      </span>
    </button>
  );
}

function RequirementCard({
  canEdit,
  isRestoredDraftStale,
  item,
  shareUrl,
  onDelete,
  onTitleSave,
  onStatusChange,
  statusError,
  isStatusSaving,
  onVisualEdit,
  onContentSave,
  onPreview,
  draftStore,
}: {
  draftStore: RequirementDraftStore;
  canEdit: boolean;
  isRestoredDraftStale: boolean;
  item: DisplayRequirement;
  /** Link that opens this requirement in the manager. */
  shareUrl: string;
  onDelete: (item: DisplayRequirement) => void;
  onTitleSave: (
    item: DisplayRequirement,
    title: string,
    sessionId: string,
  ) => Promise<DisplayRequirement>;
  onStatusChange: (item: DisplayRequirement, status: RequirementStatus) => void;
  statusError: string | undefined;
  isStatusSaving: boolean;
  onVisualEdit: (item: DisplayRequirement) => void;
  onContentSave: (
    item: DisplayRequirement,
    descriptions: readonly string[],
    sessionId: string,
  ) => Promise<void>;
  onPreview: (image: PreviewImage) => void;
}): React.JSX.Element {
  const { document } = item.requirement;
  const draft = useRequirementDraft(draftStore, item.requirement.assetKey);
  const onDraftChange = (
    update: Parameters<RequirementDraftStore['updateDraft']>[1],
  ) => draftStore.updateDraft(item.requirement.assetKey, update);
  const topicDrafts = draft.topics;
  const bodyRequirement =
    Object.values(topicDrafts)[0]?.requirement ?? item.requirement;
  const bodyDocument = bodyRequirement.document;
  const isBodyStale = bodyRequirement.revision !== item.requirement.revision;
  const isDraftStale = isRestoredDraftStale || isBodyStale;
  const [focusTopicKey, setFocusTopicKey] = useState<number>();
  const [savingTopicKey, setSavingTopicKey] = useState<number>();
  const [topicError, setTopicError] = useState<{
    key: number;
    message: string;
  }>();
  const isTitleEditing = draft.title !== undefined;
  const titleDraft = draft.title?.content ?? document.title;
  const [isTitleSaving, setIsTitleSaving] = useState(false);
  const [titleError, setTitleError] = useState<string>();
  const titleInputRef = useRef<HTMLInputElement>(null);
  const restoreScrollFrameRef = useRef<number | undefined>(undefined);
  const hasChildSections = bodyDocument.sections.length > 1;
  const cardId = getRequirementCardId(item.projectName, document.id);
  const sectionTopics = useMemo(
    () => bodyDocument.sections.map(readSectionTopics),
    [bodyDocument.sections],
  );

  useEffect(() => {
    if (isTitleEditing && titleInputRef.current) {
      titleInputRef.current.focus({ preventScroll: true });
      titleInputRef.current.setSelectionRange(
        titleInputRef.current.value.length,
        titleInputRef.current.value.length,
      );
    }
  }, [isTitleEditing]);

  function getTopicKey(sectionIndex: number, topicIndex: number): number {
    return sectionIndex * 10000 + topicIndex;
  }

  function changeTopicDraft(
    sectionIndex: number,
    topicIndex: number,
    next: string,
  ): void {
    const key = getTopicKey(sectionIndex, topicIndex);
    onDraftChange((current) => {
      const topic = current.topics[key];
      return topic
        ? {
            ...current,
            topics: { ...current.topics, [key]: { ...topic, content: next } },
          }
        : current;
    });
  }

  function isTopicEditing(sectionIndex: number, topicIndex: number): boolean {
    return Object.hasOwn(topicDrafts, getTopicKey(sectionIndex, topicIndex));
  }

  async function saveTitle(): Promise<void> {
    const submitted = draft.title;
    if (!submitted) return;
    const nextTitle = titleDraft.trim();
    if (!nextTitle) return;
    if (nextTitle === document.title) {
      cancelTitle();
      return;
    }
    setIsTitleSaving(true);
    setTitleError(undefined);
    try {
      await onTitleSave(
        {
          ...item,
          requirement: draft.title?.requirement ?? item.requirement,
        },
        nextTitle,
        submitted.sessionId,
      );
      draftStore.updateDraft(
        item.requirement.assetKey,
        (current) => ({
          ...current,
          title:
            current.title?.sessionId === submitted?.sessionId &&
            current.title?.content === submitted?.content
              ? undefined
              : current.title,
        }),
        submitted.sessionId,
      );
    } catch (error) {
      setTitleError(getWriteError(error, '保存需求标题'));
    } finally {
      setIsTitleSaving(false);
    }
  }

  function cancelTitle(): void {
    setTitleError(undefined);
    onDraftChange((current) => ({ ...current, title: undefined }));
  }

  function startEditingTopic(
    sectionIndex: number,
    topicIndex: number,
    trigger?: HTMLElement,
  ): void {
    if (!canEdit || isTopicEditing(sectionIndex, topicIndex)) return;
    const key = getTopicKey(sectionIndex, topicIndex);
    const topic = sectionTopics[sectionIndex]?.[topicIndex];
    const detailPane = trigger?.closest<HTMLElement>('.detail-pane');
    const detailScrollTop = detailPane?.scrollTop;
    if (restoreScrollFrameRef.current !== undefined) {
      cancelAnimationFrame(restoreScrollFrameRef.current);
    }
    setFocusTopicKey(key);
    onDraftChange((current) => ({
      ...current,
      topics: {
        ...current.topics,
        [key]: {
          sessionId: createDraftSessionId(),
          content: topic?.content ?? '',
          requirement: bodyRequirement,
        },
      },
    }));
    if (detailPane && detailScrollTop !== undefined) {
      restoreScrollFrameRef.current = requestAnimationFrame(() => {
        restoreScrollFrameRef.current = undefined;
        detailPane.scrollTop = detailScrollTop;
      });
    }
  }

  function cancelTopic(sectionIndex: number, topicIndex: number): void {
    const key = getTopicKey(sectionIndex, topicIndex);
    setFocusTopicKey((current) => (current === key ? undefined : current));
    setTopicError((current) => (current?.key === key ? undefined : current));
    onDraftChange((current) => {
      const topics = { ...current.topics };
      delete topics[key];
      return { ...current, topics };
    });
  }

  async function saveTopic(
    sectionIndex: number,
    topicIndex: number,
  ): Promise<void> {
    const key = getTopicKey(sectionIndex, topicIndex);
    const draft = topicDrafts[key];
    if (draft === undefined || savingTopicKey !== undefined) return;
    const baseline = draft.requirement.document;
    const section = baseline.sections[sectionIndex];
    const topics = section
      ? splitRequirementTopics(section.description)
      : undefined;
    if (!topics) return;
    setSavingTopicKey(key);
    setTopicError(undefined);
    const nextSectionDescription = joinRequirementTopics(
      topics.map((topic, currentTopicIndex) =>
        currentTopicIndex === topicIndex
          ? { ...topic, content: draft.content }
          : topic,
      ),
    );
    const descriptions = baseline.sections.map(
      (section, currentSectionIndex) =>
        currentSectionIndex === sectionIndex
          ? nextSectionDescription
          : section.description,
    );
    try {
      await onContentSave(
        { ...item, requirement: draft.requirement },
        descriptions,
        draft.sessionId,
      );
    } catch (error) {
      setTopicError({ key, message: getWriteError(error, '保存需求正文') });
      return;
    } finally {
      setSavingTopicKey(undefined);
    }
    setFocusTopicKey((current) => (current === key ? undefined : current));
    draftStore.updateDraft(
      item.requirement.assetKey,
      (current) => {
        if (
          current.topics[key]?.sessionId !== draft.sessionId ||
          current.topics[key]?.content !== draft.content
        )
          return current;
        const topics = { ...current.topics };
        delete topics[key];
        return { ...current, topics };
      },
      draft.sessionId,
    );
  }

  function topicActions(
    sectionIndex: number,
    topicIndex: number,
  ): React.ReactNode {
    if (!isTopicEditing(sectionIndex, topicIndex)) return undefined;
    return (
      <div className="body-editor-actions">
        {topicError?.key === getTopicKey(sectionIndex, topicIndex) && (
          <span className="status-save-error" role="alert">
            {topicError.message}
          </span>
        )}
        <button
          className="body-editor-cancel"
          disabled={savingTopicKey !== undefined}
          onClick={() => cancelTopic(sectionIndex, topicIndex)}
          type="button"
        >
          取消
        </button>
        <button
          className="body-editor-save"
          disabled={savingTopicKey !== undefined}
          onClick={() => void saveTopic(sectionIndex, topicIndex)}
          type="button"
        >
          {savingTopicKey === getTopicKey(sectionIndex, topicIndex)
            ? '保存中…'
            : '保存'}
        </button>
      </div>
    );
  }

  function focusedTopicIndex(sectionIndex: number): number | undefined {
    if (focusTopicKey === undefined) return undefined;
    const topicIndex = sectionTopics[sectionIndex]?.findIndex(
      (_, currentTopicIndex) =>
        getTopicKey(sectionIndex, currentTopicIndex) === focusTopicKey,
    );
    return topicIndex !== undefined && topicIndex >= 0 ? topicIndex : undefined;
  }

  return (
    <article
      className="requirement-card"
      data-requirement-key={getRequirementKey(item.projectName, document.id)}
      id={cardId}
    >
      <header className="requirement-card-header">
        <div className="requirement-title-meta">
          {isTitleEditing ? (
            <div className="requirement-title-editor">
              <input
                aria-label="需求标题"
                className="requirement-title-input"
                disabled={isTitleSaving}
                onChange={(event) => {
                  const content = event.target.value;
                  onDraftChange((current) => ({
                    ...current,
                    title: {
                      sessionId:
                        current.title?.sessionId ?? createDraftSessionId(),
                      content,
                      requirement:
                        current.title?.requirement ?? item.requirement,
                    },
                  }));
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    void saveTitle();
                  }
                  if (event.key === 'Escape') cancelTitle();
                }}
                ref={titleInputRef}
                value={titleDraft}
              />
              <div className="requirement-title-actions">
                <button
                  className="body-editor-cancel"
                  disabled={isTitleSaving}
                  onClick={cancelTitle}
                  type="button"
                >
                  取消
                </button>
                <button
                  className="body-editor-save"
                  disabled={isTitleSaving || !titleDraft.trim() || isDraftStale}
                  onClick={() => void saveTitle()}
                  type="button"
                >
                  {isTitleSaving ? '保存中…' : '保存'}
                </button>
              </div>
              {titleError && (
                <span className="status-save-error" role="alert">
                  {titleError}
                </span>
              )}
            </div>
          ) : (
            <div className="requirement-title-heading">
              <h2>{document.title}</h2>
              {canEdit && (
                <button
                  aria-label={`${document.title} 编辑需求标题`}
                  className="edit-requirement-title"
                  onClick={() =>
                    onDraftChange((current) => ({
                      ...current,
                      title: {
                        sessionId: createDraftSessionId(),
                        content: document.title,
                        requirement: item.requirement,
                      },
                    }))
                  }
                  title="编辑需求标题"
                  type="button"
                >
                  <Pencil aria-hidden="true" size={14} />
                </button>
              )}
            </div>
          )}
          <time dateTime={document.updatedAt}>
            {new Date(document.updatedAt).toLocaleDateString('zh-CN')}
          </time>
        </div>
        <div className="requirement-edit-controls">
          <CopyActionButton
            ariaLabel={`${document.title} 复制 Markdown`}
            icon={<Copy aria-hidden="true" size={16} />}
            idleLabel="复制 Markdown"
            text={createRequirementClipboardMarkdown(document)}
            title="复制 Markdown"
          />
          <CopyActionButton
            ariaLabel={`${document.title} 复制链接`}
            icon={<LinkIcon aria-hidden="true" size={16} />}
            idleLabel="复制链接"
            text={shareUrl}
            title={shareUrl}
          />
          {canEdit ? (
            <>
              <fieldset className="status-picker">
                <legend className="visually-hidden">
                  {document.title} 的需求状态
                </legend>
                {requirementStatuses.map((status) => (
                  <button
                    aria-pressed={item.status === status.id}
                    disabled={isStatusSaving}
                    key={status.id}
                    onClick={() => onStatusChange(item, status.id)}
                    type="button"
                  >
                    {status.label}
                  </button>
                ))}
              </fieldset>
              {!hasChildSections &&
                sectionTopics[0]?.length === 1 &&
                !isTopicEditing(0, 0) && (
                  <button
                    aria-label={`${document.title} 编辑正文`}
                    className="edit-body"
                    onClick={(event) =>
                      startEditingTopic(0, 0, event.currentTarget)
                    }
                    title="编辑正文"
                    type="button"
                  >
                    <Pencil aria-hidden="true" size={16} />
                  </button>
                )}
              <button
                aria-label={`${document.title} 添加图示`}
                className="add-visual"
                onClick={() => onVisualEdit(item)}
                title="添加图示"
                type="button"
              >
                <ImagePlus aria-hidden="true" size={16} />
              </button>
              <button
                aria-label={`${document.title} 删除需求`}
                className="delete-requirement"
                onClick={() => onDelete(item)}
                title="删除需求"
                type="button"
              >
                <Trash2 aria-hidden="true" size={16} />
              </button>
            </>
          ) : (
            <span
              className={`requirement-status requirement-status--${item.status}`}
            >
              {getStatusLabel(item.status)}
            </span>
          )}
        </div>
      </header>
      {statusError && (
        <p className="status-save-error" role="alert">
          {statusError}
        </p>
      )}
      {isDraftStale && (
        <p role="status">
          需求已更新，当前保留编辑前正文和草稿。核对后再保存，取消编辑后显示最新内容。
        </p>
      )}
      <div
        className={`requirement-content ${hasChildSections ? 'requirement-content--sections' : ''}`}
      >
        {bodyDocument.sections.map((section, index) => (
          <RequirementBody
            autoFocusTopicIndex={focusedTopicIndex(index)}
            images={section.images}
            isChild={hasChildSections}
            // biome-ignore lint/suspicious/noArrayIndexKey: The file identifies untitled sections by position, as do the editor drafts.
            key={`${document.id}-${index}-${section.title}-${section.images.map((image) => image.path).join('-')}`}
            onEditTopic={
              canEdit
                ? (topicIndex, trigger) =>
                    startEditingTopic(index, topicIndex, trigger)
                : undefined
            }
            onTopicDraftChange={(topicIndex, next) =>
              changeTopicDraft(index, topicIndex, next)
            }
            onPreview={onPreview}
            requirement={bodyRequirement}
            sectionLabel={getSectionDisplayTitle(section)}
            topicActions={(topicIndex) => topicActions(index, topicIndex)}
            topicDraft={(topicIndex) =>
              topicDrafts[getTopicKey(index, topicIndex)]?.content
            }
            topicEditing={(topicIndex) => isTopicEditing(index, topicIndex)}
            topics={sectionTopics[index] ?? []}
          />
        ))}
      </div>
    </article>
  );
}

// Callbacks use stable setters, refs and draft-store methods, except for
// canEdit, which is compared below. Update this comparison if a callback
// starts capturing any other changing page state.
const MemoizedRequirementCard = memo(
  RequirementCard,
  (previous, next) =>
    previous.canEdit === next.canEdit &&
    previous.isRestoredDraftStale === next.isRestoredDraftStale &&
    previous.draftStore === next.draftStore &&
    previous.item.projectName === next.item.projectName &&
    previous.item.requirement === next.item.requirement &&
    previous.item.status === next.item.status &&
    previous.statusError === next.statusError &&
    previous.isStatusSaving === next.isStatusSaving &&
    previous.shareUrl === next.shareUrl,
);

export function App(): React.JSX.Element {
  const [persistedView] = useState(readPersistedManagerView);
  // A shared link wins over the last session's position.
  const [requirementLink] = useState(readRequirementLink);
  const {
    projects,
    canEdit,
    setCanEdit,
    beginPermissionRead,
    beginPermissionWrite,
    lanOrigins,
    isIndexLoaded,
    applyIndex,
  } = useLibraryIndex();
  const draftStore = useRequirementDrafts();
  const { acknowledgeSave, renameProjectDrafts } = draftStore;
  const [activeProjectName, setActiveProjectName] = useState(
    requirementLink?.projectName ?? persistedView.activeProjectName,
  );
  const [statusOverrides, setStatusOverrides] = useState<
    Readonly<Record<string, RequirementStatus>>
  >({});
  const [statusErrors, setStatusErrors] = useState<
    Readonly<Record<string, string>>
  >({});
  const [savingStatuses, setSavingStatuses] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const savingStatusesRef = useRef(new Set<string>());
  const [collapsedProjects, setCollapsedProjects] = useState<
    Readonly<Record<string, boolean>>
  >(persistedView.collapsedProjects);
  const [isNavigatorCollapsed, setIsNavigatorCollapsed] = useState(
    persistedView.isNavigatorCollapsed,
  );
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [activeSearchIndex, setActiveSearchIndex] = useState(-1);
  const [isStatusFilterOpen, setIsStatusFilterOpen] = useState(false);
  const [query, setQuery] = useState(persistedView.query);
  const [statusFilter, setStatusFilter] = useState<RequirementStatus | 'all'>(
    persistedView.statusFilter,
  );
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [imageRefreshVersion, setImageRefreshVersion] = useState(0);
  const [error, setError] = useState<string>();
  const [previewImage, setPreviewImage] = useState<PreviewImage>();
  const [visualEditItem, setVisualEditItem] = useState<DisplayRequirement>();
  const [isVisualTitleEditing, setIsVisualTitleEditing] = useState(false);
  const [isNewProjectOpen, setIsNewProjectOpen] = useState(false);
  const [renameProjectTarget, setRenameProjectTarget] =
    useState<ProjectRequirements>();
  const [deleteProjectTarget, setDeleteProjectTarget] =
    useState<ProjectRequirements>();
  const [deleteRequirementTarget, setDeleteRequirementTarget] =
    useState<DisplayRequirement>();
  const [isEditorUnlockOpen, setIsEditorUnlockOpen] = useState(false);
  const [restoreDraftCount, setRestoreDraftCount] = useState(
    draftStore.getRecoveredDraftCount(),
  );
  const [isCheckingRestoredDrafts, setIsCheckingRestoredDrafts] = useState(
    restoreDraftCount > 0,
  );
  const [staleRestoredDraftKeys, setStaleRestoredDraftKeys] = useState<
    ReadonlySet<string>
  >(new Set());
  const [isRecoveredDraftPreviewOpen, setIsRecoveredDraftPreviewOpen] =
    useState(false);
  const [activeRequirementKey, setActiveRequirementKey] = useState<string>();
  const detailPaneRef = useRef<HTMLElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const statusFilterRef = useRef<HTMLDivElement>(null);
  const statusFilterButtonRef = useRef<HTMLButtonElement>(null);
  const treeGroupsRef = useRef<HTMLDivElement>(null);
  const restoredScrollRef = useRef(false);
  const isLinkHandledRef = useRef(false);
  const skipNextHighlightRef = useRef(false);
  const highlightFrameRef = useRef<number | undefined>(undefined);
  const pendingScrollRef = useRef<{
    detailScrollTop?: number;
    detailAnchor?: { key: string; offset: number } | undefined;
    treeScrollTop?: number;
  }>({});
  const scrollSaveTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const scanRequestRef = useRef(0);

  const displayProjects = useMemo<readonly DisplayProject[]>(
    () =>
      projects.map((project) => ({
        project,
        items: [...project.requirements]
          .sort(
            (left, right) =>
              right.document.updatedAtTimestamp -
              left.document.updatedAtTimestamp,
          )
          .map((requirement) => ({
            projectName: project.projectName,
            requirement,
            status:
              statusOverrides[
                getRequirementKey(project.projectName, requirement.document.id)
              ] ?? requirement.document.status,
          })),
      })),
    [projects, statusOverrides],
  );

  const displayRequirements = useMemo(
    () => displayProjects.flatMap(({ items }) => items),
    [displayProjects],
  );

  const currentProject =
    displayProjects.find(
      ({ project }) => project.projectName === activeProjectName,
    ) ?? displayProjects[0];
  const currentProjectName = currentProject?.project.projectName;
  const currentProjectRequirements =
    currentProject?.items ?? emptyDisplayRequirements;

  const filteredRequirements = useMemo(
    () =>
      statusFilter === 'all'
        ? currentProjectRequirements
        : currentProjectRequirements.filter(
            (item) => item.status === statusFilter,
          ),
    [currentProjectRequirements, statusFilter],
  );

  const searchResults = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    return displayRequirements.filter((item) =>
      matchesRequirement(item, normalizedQuery),
    );
  }, [displayRequirements, query]);

  const shareOrigin = useMemo(() => getShareOrigin(lanOrigins), [lanOrigins]);

  async function loadScan(refresh = false): Promise<void> {
    const scanRequestId = ++scanRequestRef.current;
    setIsRefreshing(true);
    const isCurrentPermissionRead = beginPermissionRead();
    try {
      const scanned = refresh
        ? await refreshProjectCollection()
        : await scanProjectCollection();
      if (applyIndex(scanned, isCurrentPermissionRead())) {
        if (restoreDraftCount > 0 && !draftStore.hasResolvedRestoredDrafts()) {
          const current = new Map(
            scanned.projects.flatMap((project) =>
              project.requirements.map(
                (requirement) => [requirement.assetKey, requirement] as const,
              ),
            ),
          );
          const restored = draftStore.resolveRestoredDrafts(current);
          setStaleRestoredDraftKeys(restored.staleAssetKeys);
          setRestoreDraftCount(restored.count);
          setIsCheckingRestoredDrafts(false);
        }
        setError(undefined);
        if (refresh) setImageRefreshVersion((version) => version + 1);
      }
    } catch {
      if (scanRequestId === scanRequestRef.current)
        setError('无法读取本机需求索引。请确认管理器启动器仍在运行。');
    } finally {
      if (scanRequestId === scanRequestRef.current) setIsRefreshing(false);
    }
  }

  function selectProject(projectName: string): void {
    setActiveProjectName(projectName);
    persistManagerView({ activeProjectName: projectName });
  }

  function updateActiveRequirement(): void {
    const detailPane = detailPaneRef.current;
    if (!detailPane) return;
    // The measurement taken right after a link lands would name the first card
    // whenever the pane is too short to scroll the linked one to the top, and
    // the link has already said which requirement is current.
    if (skipNextHighlightRef.current) {
      skipNextHighlightRef.current = false;
      return;
    }
    const next = findActiveRequirementKey(detailPane);
    setActiveRequirementKey((current) => (current === next ? current : next));
    const card = next
      ? document.getElementById(`requirement-${encodeURIComponent(next)}`)
      : null;
    if (card && next) {
      saveScrollPosition({
        detailAnchor: {
          key: next,
          offset:
            detailPane.getBoundingClientRect().top -
            card.getBoundingClientRect().top,
        },
      });
    }
  }

  /** Card hit-testing reads layout, so keep it to one pass per frame. */
  function scheduleHighlightUpdate(): void {
    if (highlightFrameRef.current !== undefined) return;
    highlightFrameRef.current = requestAnimationFrame(() => {
      highlightFrameRef.current = undefined;
      updateActiveRequirement();
    });
  }

  function saveScrollPosition(update: {
    detailScrollTop?: number;
    detailAnchor?: { key: string; offset: number } | undefined;
    treeScrollTop?: number;
  }): void {
    Object.assign(pendingScrollRef.current, update);
    if (scrollSaveTimerRef.current !== undefined) return;
    scrollSaveTimerRef.current = setTimeout(() => {
      persistManagerView(pendingScrollRef.current);
      pendingScrollRef.current = {};
      scrollSaveTimerRef.current = undefined;
    }, 250);
  }

  function handleDetailScroll(event: React.UIEvent<HTMLElement>): void {
    saveScrollPosition({ detailScrollTop: event.currentTarget.scrollTop });
    scheduleHighlightUpdate();
  }

  function navigateToRequirement(item: DisplayRequirement): void {
    if (statusFilter !== 'all' && item.status !== statusFilter) {
      setStatusFilter('all');
    }
    selectProject(item.projectName);
    skipNextHighlightRef.current = true;
    setActiveRequirementKey(
      getRequirementKey(item.projectName, item.requirement.document.id),
    );
    requestAnimationFrame(() => {
      document
        .getElementById(
          getRequirementCardId(item.projectName, item.requirement.document.id),
        )
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  function reconcileWritePermission(
    error: unknown,
    isCurrentPermission: () => boolean,
  ): unknown {
    if (!(error instanceof RequirementRequestError) || error.status !== 403)
      return error;
    if (!isCurrentPermission()) return new PermissionChangedError();
    setCanEdit(false);
    return error;
  }

  /** Persist section descriptions edited in the manager. */
  async function changeContent(
    item: DisplayRequirement,
    descriptions: readonly string[],
    sessionId: string,
  ): Promise<void> {
    if (!canEdit)
      throw new RequirementRequestError('Editing unavailable.', 403);
    const isCurrentPermission = beginPermissionWrite();
    try {
      const scanned = await updateRequirementContent(
        item.requirement,
        descriptions,
      );
      applyIndex(scanned);
      const acknowledged = acknowledgeSave(
        item.requirement,
        findDisplayRequirement(scanned.projects, item).requirement,
        {
          ...item.requirement.document,
          sections: item.requirement.document.sections.map(
            (section, index) => ({
              ...section,
              description:
                descriptions[index] === section.description
                  ? section.description
                  : normalizeRequirementDescription(descriptions[index] ?? ''),
            }),
          ),
        },
        item.requirement.document.sections.every((original, sectionIndex) => {
          const updated = descriptions[sectionIndex];
          if (updated === undefined) return false;
          const previousTopics = readSectionTopics(original);
          const nextTopics = splitRequirementTopics(updated);
          return (
            previousTopics.length === nextTopics.length &&
            previousTopics.every(
              (topic, topicIndex) =>
                topic.label === nextTopics[topicIndex]?.label,
            )
          );
        }),
        sessionId,
      );
      if (!acknowledged) throw new RequirementConflictError();
      setError(undefined);
    } catch (error) {
      const writeError = reconcileWritePermission(error, isCurrentPermission);
      throw writeError;
    }
  }

  async function changeStatus(
    item: DisplayRequirement,
    status: RequirementStatus,
  ): Promise<void> {
    const key = getRequirementKey(
      item.projectName,
      item.requirement.document.id,
    );
    if (
      !canEdit ||
      item.status === status ||
      savingStatusesRef.current.has(key)
    )
      return;
    savingStatusesRef.current.add(key);
    setSavingStatuses(new Set(savingStatusesRef.current));
    setStatusErrors((current) => {
      const next = { ...current };
      delete next[key];
      return next;
    });
    setStatusOverrides((current) => ({
      ...current,
      [getRequirementKey(item.projectName, item.requirement.document.id)]:
        status,
    }));
    const isCurrentPermission = beginPermissionWrite();
    try {
      const scanned = await updateRequirementStatus(item.requirement, status);
      applyIndex(scanned);
      acknowledgeSave(
        item.requirement,
        findDisplayRequirement(scanned.projects, item).requirement,
        { ...item.requirement.document, status },
      );
      setStatusOverrides((current) => {
        const next = { ...current };
        const key = getRequirementKey(
          item.projectName,
          item.requirement.document.id,
        );
        if (next[key] === status) delete next[key];
        return next;
      });
      setError(undefined);
    } catch (error) {
      setStatusOverrides((current) => {
        const next = { ...current };
        const key = getRequirementKey(
          item.projectName,
          item.requirement.document.id,
        );
        if (next[key] === status) delete next[key];
        return next;
      });
      const writeError = reconcileWritePermission(error, isCurrentPermission);
      setStatusErrors((current) => ({
        ...current,
        [key]: getWriteError(writeError, '保存需求状态'),
      }));
    } finally {
      savingStatusesRef.current.delete(key);
      setSavingStatuses(new Set(savingStatusesRef.current));
    }
  }

  async function saveVisual(
    item: DisplayRequirement,
    input: Readonly<{ data: string; filename: string; sectionIndex: number }>,
  ): Promise<DisplayRequirement> {
    const isCurrentPermission = beginPermissionWrite();
    try {
      const scanned = await addRequirementVisual(item.requirement, input);
      applyIndex(scanned);
      setError(undefined);
      return findDisplayRequirement(scanned.projects, item);
    } catch (error) {
      const writeError = reconcileWritePermission(error, isCurrentPermission);
      throw writeError;
    }
  }

  async function renameRequirement(
    item: DisplayRequirement,
    title: string,
    sessionId?: string,
  ): Promise<DisplayRequirement> {
    const isCurrentPermission = beginPermissionWrite();
    try {
      const scanned = await updateRequirementTitle(item.requirement, title);
      applyIndex(scanned);
      const acknowledged = acknowledgeSave(
        item.requirement,
        findDisplayRequirement(scanned.projects, item).requirement,
        { ...item.requirement.document, title },
        true,
        sessionId,
      );
      if (!acknowledged) throw new RequirementConflictError();
      setError(undefined);
      return findDisplayRequirement(scanned.projects, item);
    } catch (error) {
      const writeError = reconcileWritePermission(error, isCurrentPermission);
      throw writeError;
    }
  }

  async function renameVisual(
    item: DisplayRequirement,
    input: Readonly<{ alt: string; path: string }>,
  ): Promise<DisplayRequirement> {
    const isCurrentPermission = beginPermissionWrite();
    try {
      const scanned = await updateRequirementVisualName(
        item.requirement,
        input,
      );
      applyIndex(scanned);
      return findDisplayRequirement(scanned.projects, item);
    } catch (error) {
      throw reconcileWritePermission(error, isCurrentPermission);
    }
  }

  async function changeVisualGroups(
    item: DisplayRequirement,
    input: Readonly<{ action: 'add' | 'remove'; sectionIndex?: number }>,
  ): Promise<DisplayRequirement> {
    const isCurrentPermission = beginPermissionWrite();
    try {
      const scanned = await updateVisualGroups(item.requirement, input);
      applyIndex(scanned);
      return findDisplayRequirement(scanned.projects, item);
    } catch (error) {
      throw reconcileWritePermission(error, isCurrentPermission);
    }
  }

  async function moveVisual(
    item: DisplayRequirement,
    input: Readonly<{
      insertAfter?: boolean;
      path: string;
      targetPath?: string;
      targetSectionIndex: number;
    }>,
  ): Promise<DisplayRequirement> {
    const isCurrentPermission = beginPermissionWrite();
    try {
      const scanned = await updateVisualOrder(item.requirement, input);
      applyIndex(scanned);
      return findDisplayRequirement(scanned.projects, item);
    } catch (error) {
      throw reconcileWritePermission(error, isCurrentPermission);
    }
  }

  async function deleteVisual(
    item: DisplayRequirement,
    path: string,
  ): Promise<DisplayRequirement> {
    const isCurrentPermission = beginPermissionWrite();
    try {
      const scanned = await deleteRequirementVisual(item.requirement, path);
      applyIndex(scanned);
      return findDisplayRequirement(scanned.projects, item);
    } catch (error) {
      throw reconcileWritePermission(error, isCurrentPermission);
    }
  }

  async function createNewRequirement(projectName: string): Promise<void> {
    const isCurrentPermission = beginPermissionWrite();
    try {
      const scanned = await createRequirement({
        projectName,
        title: '未命名需求',
      });
      const created = scanned.projects
        .find((project) => project.projectName === scanned.created.projectName)
        ?.requirements.find(
          (requirement) => requirement.document.id === scanned.created.id,
        );
      if (!created) throw new Error('Created requirement was not returned.');
      const item: DisplayRequirement = {
        projectName: scanned.created.projectName,
        requirement: created,
        status: created.document.status,
      };
      applyIndex(scanned);
      setError(undefined);
      setStatusFilter('all');
      requestAnimationFrame(() => navigateToRequirement(item));
      setIsVisualTitleEditing(true);
      setVisualEditItem(item);
    } catch (error) {
      const writeError = reconcileWritePermission(error, isCurrentPermission);
      setError(getWriteError(writeError, '新建需求'));
      throw writeError;
    }
  }

  async function createNewProject(
    projectName: string,
    origin: string,
  ): Promise<void> {
    const isCurrentPermission = beginPermissionWrite();
    try {
      const scanned = await createProject(projectName, origin || undefined);
      applyIndex(scanned);
      setError(undefined);
    } catch (error) {
      const writeError = reconcileWritePermission(error, isCurrentPermission);
      throw writeError;
    }
  }

  async function renameExistingProject(nextProjectName: string): Promise<void> {
    const project = renameProjectTarget;
    if (!project) return;
    const isCurrentPermission = beginPermissionWrite();
    try {
      const scanned = await renameProject(project.projectName, nextProjectName);
      renameProjectDrafts(project.projectName, nextProjectName);
      applyIndex(scanned);
      setActiveProjectName(nextProjectName);
      setCollapsedProjects((current) => {
        const next = { ...current };
        const collapsed = next[project.projectName];
        delete next[project.projectName];
        if (collapsed !== undefined) next[nextProjectName] = collapsed;
        return next;
      });
      setError(undefined);
    } catch (error) {
      const writeError = reconcileWritePermission(error, isCurrentPermission);
      throw writeError;
    }
  }

  async function deleteExistingProject(): Promise<void> {
    const project = deleteProjectTarget;
    if (!project) return;
    const isCurrentPermission = beginPermissionWrite();
    try {
      const scanned = await deleteProject(project.projectName);
      draftStore.clearProjectDrafts(project.projectName);
      applyIndex(scanned);
      setActiveProjectName(scanned.projects[0]?.projectName);
      setCollapsedProjects((current) => {
        const next = { ...current };
        delete next[project.projectName];
        return next;
      });
      setError(undefined);
    } catch (error) {
      const writeError = reconcileWritePermission(error, isCurrentPermission);
      throw writeError;
    }
  }

  async function deleteExistingRequirement(): Promise<void> {
    const item = deleteRequirementTarget;
    if (!item) return;
    const isCurrentPermission = beginPermissionWrite();
    try {
      const scanned = await deleteRequirement(item.requirement);
      draftStore.clearDrafts([item.requirement.assetKey]);
      applyIndex(scanned);
      setVisualEditItem((current) =>
        current &&
        getRequirementKey(
          current.projectName,
          current.requirement.document.id,
        ) === getRequirementKey(item.projectName, item.requirement.document.id)
          ? undefined
          : current,
      );
      setError(undefined);
    } catch (error) {
      const writeError = reconcileWritePermission(error, isCurrentPermission);
      throw writeError;
    }
  }

  function openVisualEditor(item: DisplayRequirement): void {
    setIsVisualTitleEditing(false);
    setVisualEditItem(item);
  }

  function toggleProject(projectName: string, collapsed: boolean): void {
    setCollapsedProjects((current) => ({
      ...current,
      [projectName]: collapsed,
    }));
  }

  function changeStatusFilter(status: RequirementStatus | 'all'): void {
    setStatusFilter(status);
    setIsStatusFilterOpen(false);
    statusFilterButtonRef.current?.focus();
  }

  useEffect(() => {
    if (!isStatusFilterOpen) return;
    function closeOnOutsideClick(event: PointerEvent): void {
      if (!statusFilterRef.current?.contains(event.target as Node)) {
        setIsStatusFilterOpen(false);
      }
    }
    statusFilterRef.current
      ?.querySelector<HTMLButtonElement>(
        '[role="menuitemradio"][aria-checked="true"]',
      )
      ?.focus();
    document.addEventListener('pointerdown', closeOnOutsideClick);
    return () =>
      document.removeEventListener('pointerdown', closeOnOutsideClick);
  }, [isStatusFilterOpen]);

  function selectSearchResult(item: DisplayRequirement): void {
    if (statusFilter !== 'all' && item.status !== statusFilter) {
      setStatusFilter('all');
    }
    setIsSearchOpen(false);
    setActiveSearchIndex(-1);
    setQuery('');
    requestAnimationFrame(() => navigateToRequirement(item));
  }

  useEffect(() => {
    function flushScrollPosition(): void {
      if (scrollSaveTimerRef.current !== undefined) {
        clearTimeout(scrollSaveTimerRef.current);
        scrollSaveTimerRef.current = undefined;
      }
      persistManagerView(pendingScrollRef.current);
      pendingScrollRef.current = {};
    }
    window.addEventListener('pagehide', flushScrollPosition);
    return () => {
      window.removeEventListener('pagehide', flushScrollPosition);
      flushScrollPosition();
    };
  }, []);

  useEffect(() => {
    if (!isIndexLoaded) return;
    persistManagerView({
      activeProjectName: currentProjectName,
      collapsedProjects,
      isNavigatorCollapsed,
      query,
      statusFilter,
    });
  }, [
    collapsedProjects,
    currentProjectName,
    isIndexLoaded,
    isNavigatorCollapsed,
    query,
    statusFilter,
  ]);

  useEffect(() => {
    function openRequirementSearch(event: KeyboardEvent): void {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        setIsSearchOpen(true);
        requestAnimationFrame(() => searchInputRef.current?.focus());
      }
    }

    window.addEventListener('keydown', openRequirementSearch);
    return () => window.removeEventListener('keydown', openRequirementSearch);
  }, []);

  useEffect(() => {
    if (!projects.length || restoredScrollRef.current || requirementLink) {
      return;
    }
    let stopTracking = () => {};
    const animationFrame = requestAnimationFrame(() => {
      treeGroupsRef.current?.scrollTo({ top: persistedView.treeScrollTop });
      const pane = detailPaneRef.current;
      const anchor = persistedView.detailAnchor;
      const card =
        anchor &&
        document.getElementById(
          `requirement-${encodeURIComponent(anchor.key)}`,
        );
      if (pane && card && anchor && persistedView.detailScrollTop > 0) {
        const restoreAnchor = () => {
          pane.scrollTo({
            top:
              pane.scrollTop +
              card.getBoundingClientRect().top -
              pane.getBoundingClientRect().top +
              anchor.offset,
          });
        };
        restoreAnchor();
        const pendingImages = Array.from(pane.querySelectorAll('img')).filter(
          (image) => !image.complete,
        );
        const stop = () => {
          pendingImages.forEach((image) => {
            image.removeEventListener('load', imageSettled);
            image.removeEventListener('error', imageSettled);
          });
          pane.removeEventListener('wheel', stop);
          pane.removeEventListener('touchstart', stop);
          pane.removeEventListener('pointerdown', stop);
          window.removeEventListener('keydown', stop);
        };
        const imageSettled = () => {
          restoreAnchor();
          if (pendingImages.every((image) => image.complete)) stop();
        };
        if (pendingImages.length) {
          pendingImages.forEach((image) => {
            image.addEventListener('load', imageSettled);
            image.addEventListener('error', imageSettled);
          });
          pane.addEventListener('wheel', stop, { once: true });
          pane.addEventListener('touchstart', stop, { once: true });
          pane.addEventListener('pointerdown', stop, { once: true });
          window.addEventListener('keydown', stop, { once: true });
          stopTracking = stop;
        }
      } else {
        pane?.scrollTo({ top: persistedView.detailScrollTop });
      }
      restoredScrollRef.current = true;
    });
    return () => {
      cancelAnimationFrame(animationFrame);
      stopTracking();
    };
  }, [
    persistedView.detailScrollTop,
    persistedView.detailAnchor,
    persistedView.treeScrollTop,
    projects,
    requirementLink,
  ]);

  // A shared link opens on its requirement rather than on the last position: the
  // card goes to the top of the pane and its project is brought into the tree.
  // biome-ignore lint/correctness/useExhaustiveDependencies: The link is resolved once, against the first index.
  useEffect(() => {
    if (!requirementLink || !isIndexLoaded || isLinkHandledRef.current) return;
    isLinkHandledRef.current = true;
    clearPendingRequirementLink();
    const target = displayRequirements.find(
      (item) =>
        item.projectName === requirementLink.projectName &&
        item.requirement.document.id === requirementLink.requirementId,
    );
    if (!target) {
      setError('链接中的需求不存在，可能已被重命名或删除。');
      return;
    }
    if (statusFilter !== 'all' && target.status !== statusFilter)
      setStatusFilter('all');
    selectProject(target.projectName);
    // A pane too short to scroll the card to the top still has to report the
    // linked requirement as the current one, so the link names it itself and
    // the next measurement, taken before any scrolling, is dropped.
    skipNextHighlightRef.current = true;
    setActiveRequirementKey(
      getRequirementKey(target.projectName, target.requirement.document.id),
    );
    // Deliberately not cancelled by a re-run: the link is resolved once and the
    // jump must survive an unrelated re-render landing in the same frame.
    requestAnimationFrame(() => {
      document
        .getElementById(
          getRequirementCardId(
            target.projectName,
            target.requirement.document.id,
          ),
        )
        ?.scrollIntoView({ block: 'start' });
      document
        .querySelector('.tree-project--active summary')
        ?.scrollIntoView({ block: 'nearest' });
    });
  }, [displayRequirements, isIndexLoaded, requirementLink]);

  // The address bar carries the requirement on screen, so the link of what is
  // being read can be copied straight from the browser.
  useEffect(() => {
    if (!isIndexLoaded) return;
    const active = displayRequirements.find(
      (item) =>
        getRequirementKey(item.projectName, item.requirement.document.id) ===
        activeRequirementKey,
    );
    if (!active) return;
    const path = getRequirementPath(
      active.projectName,
      active.requirement.document.id,
    );
    try {
      sessionStorage.setItem(managerRequirementPathStorageKey, path);
    } catch {
      // A disabled browser storage should not prevent the manager from working.
    }
    if (window.location.pathname === path) return;
    try {
      window.history.replaceState(
        {
          ...(window.history.state ?? {}),
          [managerRequirementHistoryStateKey]: path,
        },
        '',
        path,
      );
    } catch {
      // Browsers throttle history writes; a stale path is not worth a crash.
    }
  }, [activeRequirementKey, displayRequirements, isIndexLoaded]);

  // Switching project, filtering or refreshing replaces the cards under the
  // pane, so the highlight is re-derived once the new list is laid out. Coming
  // after the restore effect keeps it reading the restored scroll position.
  // biome-ignore lint/correctness/useExhaustiveDependencies: The card positions are on screen, not in this list.
  useEffect(() => {
    scheduleHighlightUpdate();
  }, [filteredRequirements]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: Initial local index loads once.
  useEffect(() => {
    void loadScan();
  }, []);

  return (
    <imageRefreshContext.Provider value={imageRefreshVersion}>
      <main
        className={`manager-shell ${isNavigatorCollapsed ? 'manager-shell--navigator-collapsed' : ''}`}
      >
        <h1 className="visually-hidden">需求管理器</h1>
        <aside
          className={`navigator ${isNavigatorCollapsed ? 'navigator--collapsed' : ''}`}
          aria-label="需求目录"
        >
          <header className="navigator-header">
            <div className="navigator-title">
              <button
                aria-label="进入编辑状态"
                className="navigator-heading"
                onClick={() => setIsEditorUnlockOpen(true)}
                type="button"
              >
                需求管理器
              </button>
              {isIndexLoaded &&
                (canEdit ? (
                  <span className="editor-access editor-access--active">
                    编辑中
                  </span>
                ) : (
                  <button
                    className="editor-access"
                    onClick={() => setIsEditorUnlockOpen(true)}
                    type="button"
                  >
                    只读 · 解锁
                  </button>
                ))}
              <div className="navigator-actions">
                <button
                  className="refresh-directory"
                  aria-label="刷新扫描"
                  disabled={isRefreshing}
                  onClick={() => void loadScan(true)}
                  title="刷新扫描"
                  type="button"
                >
                  <RefreshCw aria-hidden="true" size={17} />
                </button>
              </div>
              <button
                aria-expanded={!isNavigatorCollapsed}
                aria-label={isNavigatorCollapsed ? '展开目录' : '收起目录'}
                className="toggle-navigator"
                onClick={() =>
                  setIsNavigatorCollapsed((collapsed) => !collapsed)
                }
                title={isNavigatorCollapsed ? '展开目录' : '收起目录'}
                type="button"
              >
                {isNavigatorCollapsed ? (
                  <PanelLeftOpen aria-hidden="true" size={17} />
                ) : (
                  <PanelLeftClose aria-hidden="true" size={17} />
                )}
              </button>
            </div>
          </header>
          {error && (
            <p className="navigator-error" role="alert">
              {error}
            </p>
          )}
          {projects.length > 0 || canEdit ? (
            <div
              className="tree-groups"
              onScroll={(event) =>
                saveScrollPosition({
                  treeScrollTop: event.currentTarget.scrollTop,
                })
              }
              ref={treeGroupsRef}
            >
              <RequirementTree
                canCreate={canEdit}
                collapsedProjects={collapsedProjects}
                activeProjectName={currentProjectName}
                activeRequirementKey={activeRequirementKey}
                onCreate={(projectName) => {
                  void createNewRequirement(projectName).catch(() => {});
                }}
                onCreateProject={() => setIsNewProjectOpen(true)}
                onDeleteProject={setDeleteProjectTarget}
                onNavigate={navigateToRequirement}
                onRenameProject={setRenameProjectTarget}
                onRequestEditing={() => setIsEditorUnlockOpen(true)}
                onSelectProject={selectProject}
                onToggleProject={toggleProject}
                displayProjects={displayProjects}
                scrollContainerRef={treeGroupsRef}
              />
            </div>
          ) : (
            <p className="navigator-empty">暂无已归档的需求。</p>
          )}
        </aside>
        <section
          aria-label="需求展示区"
          className="detail-pane"
          onScroll={handleDetailScroll}
          ref={detailPaneRef}
        >
          <header className="detail-toolbar">
            <div className="toolbar-search">
              <Search aria-hidden="true" size={17} />
              <input
                aria-label="搜索需求"
                aria-autocomplete="list"
                aria-controls="requirement-search-results"
                aria-expanded={Boolean(isSearchOpen && query.trim())}
                aria-activedescendant={
                  isSearchOpen &&
                  activeSearchIndex >= 0 &&
                  activeSearchIndex < searchResults.length
                    ? `requirement-search-result-${activeSearchIndex}`
                    : undefined
                }
                role="combobox"
                onBlur={() => {
                  window.setTimeout(() => setIsSearchOpen(false), 120);
                }}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setActiveSearchIndex(-1);
                  setIsSearchOpen(true);
                }}
                onFocus={() => setIsSearchOpen(true)}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing) return;
                  if (event.key === 'Escape') {
                    setIsSearchOpen(false);
                    setActiveSearchIndex(-1);
                    event.currentTarget.blur();
                  } else if (
                    (event.key === 'ArrowDown' || event.key === 'ArrowUp') &&
                    query.trim() &&
                    searchResults.length
                  ) {
                    event.preventDefault();
                    setIsSearchOpen(true);
                    const nextIndex =
                      event.key === 'ArrowDown'
                        ? Math.min(
                            activeSearchIndex + 1,
                            searchResults.length - 1,
                          )
                        : activeSearchIndex <= 0
                          ? searchResults.length - 1
                          : activeSearchIndex - 1;
                    setActiveSearchIndex(nextIndex);
                    requestAnimationFrame(() =>
                      document
                        .getElementById(
                          `requirement-search-result-${nextIndex}`,
                        )
                        ?.scrollIntoView({ block: 'nearest' }),
                    );
                  } else if (
                    event.key === 'Enter' &&
                    isSearchOpen &&
                    activeSearchIndex >= 0
                  ) {
                    const result = searchResults[activeSearchIndex];
                    if (result) {
                      event.preventDefault();
                      selectSearchResult(result);
                    }
                  }
                }}
                placeholder="搜索需求、区块、项目或状态"
                ref={searchInputRef}
                type="search"
                value={query}
              />
              {isSearchOpen && query.trim() && (
                <div className="toolbar-search-results">
                  <RequirementSearchResults
                    activeIndex={activeSearchIndex}
                    onSelect={selectSearchResult}
                    results={searchResults}
                  />
                </div>
              )}
            </div>
            {/* The dropdown handles keyboard events from its button and menu items. */}
            {/* biome-ignore lint/a11y/noStaticElementInteractions: keyboard events are delegated from interactive children */}
            <div
              className="status-filter-dropdown"
              onKeyDown={(event) => {
                if (!isStatusFilterOpen) return;
                if (event.key === 'Escape') {
                  event.preventDefault();
                  setIsStatusFilterOpen(false);
                  statusFilterButtonRef.current?.focus();
                } else if (
                  event.key === 'ArrowDown' ||
                  event.key === 'ArrowUp' ||
                  event.key === 'Home' ||
                  event.key === 'End'
                ) {
                  event.preventDefault();
                  const items = Array.from(
                    statusFilterRef.current?.querySelectorAll<HTMLButtonElement>(
                      '[role="menuitemradio"]',
                    ) ?? [],
                  );
                  const current = items.indexOf(
                    document.activeElement as HTMLButtonElement,
                  );
                  const next =
                    event.key === 'Home'
                      ? 0
                      : event.key === 'End'
                        ? items.length - 1
                        : event.key === 'ArrowDown'
                          ? (current + 1) % items.length
                          : current <= 0
                            ? items.length - 1
                            : current - 1;
                  items[next]?.focus();
                }
              }}
              ref={statusFilterRef}
            >
              <button
                aria-expanded={isStatusFilterOpen}
                aria-haspopup="menu"
                aria-label="筛选状态"
                className={`open-status-filter ${statusFilter !== 'all' ? 'open-status-filter--active' : ''}`}
                onClick={() => setIsStatusFilterOpen((open) => !open)}
                title="筛选状态"
                ref={statusFilterButtonRef}
                type="button"
              >
                <ListFilter aria-hidden="true" size={17} />
                <span>
                  {statusFilter === 'all'
                    ? '全部'
                    : getStatusLabel(statusFilter)}
                </span>
              </button>
              {isStatusFilterOpen && (
                <div
                  aria-label="按状态筛选需求"
                  className="status-filter-menu"
                  role="menu"
                >
                  <button
                    aria-checked={statusFilter === 'all'}
                    onClick={() => changeStatusFilter('all')}
                    role="menuitemradio"
                    type="button"
                  >
                    全部
                  </button>
                  {requirementStatuses.map((status) => (
                    <button
                      aria-checked={statusFilter === status.id}
                      key={status.id}
                      onClick={() => changeStatusFilter(status.id)}
                      role="menuitemradio"
                      type="button"
                    >
                      {status.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </header>
          <div className="requirement-list">
            {restoreDraftCount > 0 && (
              <section
                aria-label="恢复的编辑草稿"
                className="restored-drafts"
                role="status"
              >
                <span>
                  {isCheckingRestoredDrafts
                    ? '正在检查上次未保存的草稿…'
                    : `已恢复 ${restoreDraftCount} 项未保存草稿。`}
                  {[...staleRestoredDraftKeys].length > 0 &&
                    `其中 ${staleRestoredDraftKeys.size} 项对应的需求已更新，请核对后再保存。`}
                </span>
                {!isCheckingRestoredDrafts && (
                  <button
                    onClick={() => setIsRecoveredDraftPreviewOpen(true)}
                    type="button"
                  >
                    查看草稿
                  </button>
                )}
                {!isCheckingRestoredDrafts && (
                  <button
                    onClick={() => {
                      draftStore.dismissRecoveredDrafts(false);
                      setRestoreDraftCount(0);
                    }}
                    type="button"
                  >
                    保留草稿
                  </button>
                )}
                <button
                  onClick={() => {
                    draftStore.dismissRecoveredDrafts(true);
                    setRestoreDraftCount(0);
                  }}
                  type="button"
                >
                  丢弃
                </button>
              </section>
            )}
            {filteredRequirements.length > 0 ? (
              <div className="requirement-results">
                {filteredRequirements.map((item) => (
                  <MemoizedRequirementCard
                    canEdit={canEdit}
                    draftStore={draftStore}
                    item={item}
                    isRestoredDraftStale={staleRestoredDraftKeys.has(
                      item.requirement.assetKey,
                    )}
                    isStatusSaving={savingStatuses.has(
                      getRequirementKey(
                        item.projectName,
                        item.requirement.document.id,
                      ),
                    )}
                    key={getRequirementKey(
                      item.projectName,
                      item.requirement.document.id,
                    )}
                    onStatusChange={changeStatus}
                    statusError={
                      statusErrors[
                        getRequirementKey(
                          item.projectName,
                          item.requirement.document.id,
                        )
                      ]
                    }
                    onTitleSave={renameRequirement}
                    onContentSave={changeContent}
                    onDelete={setDeleteRequirementTarget}
                    onVisualEdit={openVisualEditor}
                    onPreview={setPreviewImage}
                    shareUrl={`${shareOrigin}${getRequirementPath(item.projectName, item.requirement.document.id)}`}
                  />
                ))}
              </div>
            ) : !isIndexLoaded ? (
              <section className="detail-empty" aria-live="polite">
                {error ? (
                  <>
                    <h2>需求加载失败</h2>
                    <p>请确认管理器仍在运行后重新扫描。</p>
                    <button onClick={() => void loadScan()} type="button">
                      重新加载
                    </button>
                  </>
                ) : (
                  <h2>正在加载需求…</h2>
                )}
              </section>
            ) : (
              <section className="detail-empty" aria-live="polite">
                {displayProjects.length === 0 ? (
                  <>
                    <h2>需求库为空</h2>
                    <p>添加项目和需求后会显示在这里。</p>
                  </>
                ) : currentProjectRequirements.length === 0 ? (
                  <>
                    <h2>项目暂无需求</h2>
                    <p>添加需求后会显示在这里。</p>
                  </>
                ) : (
                  <>
                    <h2>当前状态下没有需求</h2>
                    <p>选择其他状态或查看全部需求。</p>
                  </>
                )}
              </section>
            )}
          </div>
        </section>
        <ImagePreview
          image={previewImage}
          onClose={() => setPreviewImage(undefined)}
        />
        <VisualEditorDialog
          item={visualEditItem}
          onClose={() => {
            setIsVisualTitleEditing(false);
            setVisualEditItem(undefined);
          }}
          onDelete={deleteVisual}
          onGroupsChange={changeVisualGroups}
          onPreview={setPreviewImage}
          onRequestEditing={() => setIsEditorUnlockOpen(true)}
          onRename={renameRequirement}
          onRenameVisual={renameVisual}
          onSave={saveVisual}
          onVisualMove={moveVisual}
          startTitleEditing={isVisualTitleEditing}
        />
        {isRecoveredDraftPreviewOpen && (
          <RecoveredDraftDialog
            drafts={draftStore.getRecoveredDrafts()}
            onClose={() => setIsRecoveredDraftPreviewOpen(false)}
          />
        )}
        {isEditorUnlockOpen && (
          <EditorUnlockDialog
            onClose={() => setIsEditorUnlockOpen(false)}
            onUnlocked={async () => {
              setCanEdit(true);
              await loadScan();
              setStatusErrors({});
            }}
          />
        )}
        {isNewProjectOpen && (
          <NewProjectDialog
            onClose={() => setIsNewProjectOpen(false)}
            onCreate={createNewProject}
          />
        )}
        {renameProjectTarget && (
          <RenameProjectDialog
            onClose={() => setRenameProjectTarget(undefined)}
            onRename={renameExistingProject}
            project={renameProjectTarget}
          />
        )}
        {deleteProjectTarget && (
          <DeleteProjectDialog
            onClose={() => setDeleteProjectTarget(undefined)}
            onDelete={deleteExistingProject}
            project={deleteProjectTarget}
          />
        )}
        {deleteRequirementTarget && (
          <DeleteRequirementDialog
            item={deleteRequirementTarget}
            onClose={() => setDeleteRequirementTarget(undefined)}
            onDelete={deleteExistingRequirement}
          />
        )}
      </main>
    </imageRefreshContext.Provider>
  );
}
