import {
  createRequirementClipboardMarkdown,
  normalizeRequirementDescription,
  type RequirementImage,
  type RequirementSection,
  type RequirementStatus,
  requirementStatuses,
} from '@pm-copilot/core';
import DOMPurify from 'dompurify';
import {
  ChevronDown,
  ClipboardPaste,
  Copy,
  Ellipsis,
  ImagePlus,
  Link as LinkIcon,
  ListFilter,
  Maximize2,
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
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { copyTextToClipboard } from './clipboard.js';
import {
  addRequirementVisual,
  createProject,
  createRequirement,
  deleteProject,
  deleteRequirement,
  deleteRequirementVisual,
  type LoadedRequirement,
  type ProjectRequirements,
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

type DisplayRequirement = Readonly<{
  projectName: string;
  requirement: LoadedRequirement;
  status: RequirementStatus;
}>;

type DisplayProject = Readonly<{
  project: ProjectRequirements;
  items: readonly DisplayRequirement[];
}>;

const emptyDisplayRequirements: readonly DisplayRequirement[] = [];

type PreviewImage = Readonly<{
  alt: string;
  src: string;
}>;

type PersistedManagerView = Readonly<{
  activeProjectName: string | undefined;
  collapsedProjects: Readonly<Record<string, boolean>>;
  detailScrollTop: number;
  isNavigatorCollapsed: boolean;
  query: string;
  statusFilter: RequirementStatus | 'all';
  treeScrollTop: number;
}>;

const managerViewStorageKey = 'pm-copilot:view';
let managerViewCache:
  | Readonly<{ serialized: string; view: PersistedManagerView }>
  | undefined;
const managerRequirementHistoryStateKey = 'pmCopilotRequirement';
const managerRequirementPathStorageKey = 'pm-copilot:requirement-path';
const editorDigitPositions = [
  { id: 'one', position: 0 },
  { id: 'two', position: 1 },
  { id: 'three', position: 2 },
  { id: 'four', position: 3 },
] as const;

function readPersistedManagerView(): PersistedManagerView {
  const fallback: PersistedManagerView = {
    activeProjectName: undefined,
    collapsedProjects: {},
    detailScrollTop: 0,
    isNavigatorCollapsed: false,
    query: '',
    statusFilter: 'all',
    treeScrollTop: 0,
  };
  try {
    const saved = sessionStorage.getItem(managerViewStorageKey);
    if (!saved) return fallback;
    // Read the current value so external storage changes still take effect,
    // but only parse and validate it when it differs from our last write.
    if (managerViewCache?.serialized === saved) return managerViewCache.view;
    const value = JSON.parse(saved) as Partial<PersistedManagerView>;
    const statusFilter = value.statusFilter;
    const view: PersistedManagerView = {
      activeProjectName:
        typeof value.activeProjectName === 'string'
          ? value.activeProjectName
          : undefined,
      collapsedProjects: value.collapsedProjects ?? {},
      detailScrollTop: value.detailScrollTop ?? 0,
      isNavigatorCollapsed: value.isNavigatorCollapsed === true,
      query: value.query ?? '',
      statusFilter:
        statusFilter === 'all' ||
        requirementStatuses.some((status) => status.id === statusFilter)
          ? (statusFilter ?? 'all')
          : 'all',
      treeScrollTop: value.treeScrollTop ?? 0,
    };
    managerViewCache = { serialized: saved, view };
    return view;
  } catch {
    return fallback;
  }
}

function persistManagerView(update: Partial<PersistedManagerView>): void {
  const current = readPersistedManagerView();
  try {
    const view = { ...current, ...update };
    const serialized = JSON.stringify(view);
    sessionStorage.setItem(managerViewStorageKey, serialized);
    managerViewCache = { serialized, view };
  } catch {
    // A disabled browser storage should not prevent the manager from working.
  }
}

function getRequirementKey(projectName: string, requirementId: string): string {
  return `${projectName}:${requirementId}`;
}

function getRequirementCardId(
  projectName: string,
  requirementId: string,
): string {
  return `requirement-${encodeURIComponent(
    getRequirementKey(projectName, requirementId),
  )}`;
}

const requirementRoutePattern = /^\/r\/([^/]+)\/([^/]+)\/?$/;

/** The path of a requirement's shareable link, without the host. */
function getRequirementPath(
  projectName: string,
  requirementId: string,
): string {
  return `/r/${encodeURIComponent(projectName)}/${encodeURIComponent(requirementId)}`;
}

/** The requirement a link points at, when the page was opened from one. */
function readRequirementLink():
  | Readonly<{ projectName: string; requirementId: string }>
  | undefined {
  // The manager updates the address bar as the reader scrolls. Keep that
  // internal route from being treated as an explicit shared link after a
  // refresh, otherwise the linked card would be moved back to the top.
  const navigationEntry = performance.getEntriesByType('navigation')[0];
  const navigationType =
    navigationEntry instanceof PerformanceNavigationTiming
      ? navigationEntry.type
      : undefined;
  let storedInternalPath: string | null = null;
  try {
    storedInternalPath = sessionStorage.getItem(
      managerRequirementPathStorageKey,
    );
  } catch {
    // A disabled browser storage should not prevent shared links from opening.
  }
  const isRestoringPage =
    navigationType === 'reload' || navigationType === 'back_forward';
  if (
    isRestoringPage &&
    (window.history.state?.[managerRequirementHistoryStateKey] ===
      window.location.pathname ||
      storedInternalPath === window.location.pathname)
  ) {
    return undefined;
  }
  const [, projectName, requirementId] =
    requirementRoutePattern.exec(window.location.pathname) ?? [];
  if (projectName === undefined || requirementId === undefined)
    return undefined;
  try {
    return {
      projectName: decodeURIComponent(projectName),
      requirementId: decodeURIComponent(requirementId),
    };
  } catch {
    // A broken percent escape is only ever a link that leads nowhere.
    return undefined;
  }
}

/**
 * The host to put in a shared link. Colleagues cannot reach `127.0.0.1`, so a
 * loopback page borrows the host's own LAN address; browsing over an address
 * that already works is the better evidence of what they can open.
 */
function getShareOrigin(lanOrigins: readonly string[]): string {
  const { hostname, origin } = window.location;
  const isLoopback =
    hostname === '127.0.0.1' ||
    hostname === 'localhost' ||
    hostname === '::1' ||
    hostname === '[::1]';
  return isLoopback ? (lanOrigins[0] ?? origin) : origin;
}

/**
 * Where the highlight line sits below the detail pane's top edge. It has to
 * clear `.requirement-card`'s 32px scroll-margin-top, or a card a tree click
 * just aligned to the top would hand the highlight back to its predecessor.
 */
const treeHighlightOffset = 40;

/**
 * The requirement the reader is currently on: the last card scrolled past the
 * highlight line, or the first card while the pane is above all of them.
 */
function findActiveRequirementKey(detailPane: HTMLElement): string | undefined {
  const cards = detailPane.querySelectorAll<HTMLElement>(
    '[data-requirement-key]',
  );
  // The end of the pane is a hard stop — the last card can never reach the
  // highlight line — so scrolling to the bottom selects it outright.
  if (
    detailPane.scrollTop > 0 &&
    detailPane.scrollTop + detailPane.clientHeight >=
      detailPane.scrollHeight - 1
  ) {
    return cards[cards.length - 1]?.dataset.requirementKey;
  }
  const highlightLine =
    detailPane.getBoundingClientRect().top + treeHighlightOffset;
  let active = cards[0]?.dataset.requirementKey;
  for (const card of cards) {
    if (card.getBoundingClientRect().top > highlightLine) break;
    active = card.dataset.requirementKey ?? active;
  }
  return active;
}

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

function matchesRequirement(
  item: DisplayRequirement,
  normalizedQuery: string,
): boolean {
  if (!normalizedQuery) return false;
  const { document } = item.requirement;
  return [
    document.title,
    ...document.sections.map((section) => section.description),
  ]
    .join('\n')
    .toLocaleLowerCase()
    .includes(normalizedQuery);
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

function splitRequirementTopics(
  description: string,
): readonly RequirementTopic[] {
  const lines = normalizeRequirementDescription(description).split('\n');
  const groups: string[][] = [];
  let current: string[] = [];
  for (const line of lines) {
    if (/^###\s+/u.test(line) && current.length > 0) {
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
    const topicHeadingLabels = [
      sectionLabel,
      ...topics.map((topic) => topic.label),
    ];
    return topics.map((topic) => {
      const content = stripTopicHeading(topic.content, topicHeadingLabels);
      return DOMPurify.sanitize(
        marked.parse(content || '待补充需求内容。', {
          async: false,
        }),
      );
    });
  }, [sectionLabel, topics]);

  return (
    <div
      className={`requirement-body ${isChild ? 'requirement-body--child' : ''} ${images.length > 0 ? 'requirement-body--visual' : ''}`}
    >
      {images.length > 0 && (
        <section aria-label="图示" className="section-images">
          {images.map((image) => (
            <button
              aria-label={`查看图示：${image.alt}`}
              className="requirement-image-trigger"
              key={image.path}
              onClick={() =>
                onPreview({
                  alt: image.alt,
                  src: readImageUrl(requirement, image.path),
                })
              }
              type="button"
            >
              <img
                alt=""
                onError={(event) => {
                  event.currentTarget.closest('button')?.remove();
                }}
                src={readImageUrl(requirement, image.path)}
              />
            </button>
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

function ImagePreview({
  image,
  onClose,
}: {
  image: PreviewImage | undefined;
  onClose: () => void;
}): React.JSX.Element | null {
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const isOpen = Boolean(image);

  useEffect(() => {
    if (isOpen) closeButtonRef.current?.focus();
  }, [isOpen]);

  if (!image) return null;

  return (
    <dialog
      aria-label={`图示预览：${image.alt}`}
      className="image-preview"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
      open
    >
      <button
        aria-label="关闭图示预览"
        className="image-preview-close"
        onClick={onClose}
        ref={closeButtonRef}
        type="button"
      >
        <X aria-hidden="true" size={20} />
      </button>
      <img alt={image.alt} src={image.src} />
    </dialog>
  );
}

function VisualEditorDialog({
  item,
  onClose,
  onDelete,
  onGroupsChange,
  onPreview,
  onRename,
  onRenameVisual,
  onSave,
  onVisualMove,
  startTitleEditing = false,
}: {
  item: DisplayRequirement | undefined;
  onClose: () => void;
  onDelete: (
    item: DisplayRequirement,
    path: string,
  ) => Promise<DisplayRequirement>;
  onGroupsChange: (
    item: DisplayRequirement,
    input: Readonly<{ action: 'add' | 'remove'; sectionIndex?: number }>,
  ) => Promise<DisplayRequirement>;
  onPreview: (image: PreviewImage) => void;
  onRename: (
    item: DisplayRequirement,
    title: string,
  ) => Promise<DisplayRequirement>;
  onRenameVisual: (
    item: DisplayRequirement,
    input: Readonly<{ alt: string; path: string }>,
  ) => Promise<DisplayRequirement>;
  onSave: (
    item: DisplayRequirement,
    input: Readonly<{ data: string; filename: string; sectionIndex: number }>,
  ) => Promise<DisplayRequirement>;
  onVisualMove: (
    item: DisplayRequirement,
    input: Readonly<{
      insertAfter?: boolean;
      path: string;
      targetPath?: string;
      targetSectionIndex: number;
    }>,
  ) => Promise<DisplayRequirement>;
  startTitleEditing?: boolean;
}): React.JSX.Element | null {
  const [currentItem, setCurrentItem] = useState(item);
  const [title, setTitle] = useState(item?.requirement.document.title ?? '');
  const [pasteTarget, setPasteTarget] = useState(0);
  const [isSaving, setIsSaving] = useState(false);
  const [isTitleEditing, setIsTitleEditing] = useState(false);
  const [editingImagePath, setEditingImagePath] = useState<string>();
  const [draggingPath, setDraggingPath] = useState<string>();
  const [dropTarget, setDropTarget] =
    useState<
      Readonly<{
        insertAfter: boolean;
        path: string;
        sectionIndex: number;
      }>
    >();
  useEffect(() => {
    setCurrentItem(item);
    setTitle(item?.requirement.document.title ?? '');
    setPasteTarget(0);
    setIsTitleEditing(Boolean(item && startTitleEditing));
    setEditingImagePath(undefined);
  }, [item, startTitleEditing]);
  if (!currentItem) return null;
  const activeItem = currentItem;

  async function updateTitle(): Promise<void> {
    const nextTitle = title.trim();
    if (!nextTitle || nextTitle === activeItem.requirement.document.title)
      return;
    setIsSaving(true);
    try {
      setCurrentItem(await onRename(activeItem, nextTitle));
      setIsTitleEditing(false);
    } finally {
      setIsSaving(false);
    }
  }

  function cancelTitleEdit(): void {
    setTitle(activeItem.requirement.document.title);
    setIsTitleEditing(false);
  }

  async function pasteImage(
    event: React.ClipboardEvent<HTMLElement>,
  ): Promise<void> {
    const clipboardImage = Array.from(event.clipboardData.items).find((entry) =>
      entry.type.startsWith('image/'),
    );
    const image = clipboardImage?.getAsFile();
    if (!image) return;
    event.preventDefault();
    setIsSaving(true);
    try {
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(reader.error);
        reader.onload = () => resolve(String(reader.result));
        reader.readAsDataURL(image);
      });
      const extension =
        image.type.split('/')[1]?.replace('jpeg', 'jpg') ?? 'png';
      setCurrentItem(
        await onSave(activeItem, {
          data,
          filename: `image-${Date.now()}.${extension}`,
          sectionIndex: pasteTarget,
        }),
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function changeGroups(
    input: Readonly<{ action: 'add' | 'remove'; sectionIndex?: number }>,
  ): Promise<void> {
    setIsSaving(true);
    try {
      const next = await onGroupsChange(activeItem, input);
      setCurrentItem(next);
      setPasteTarget(
        Math.min(pasteTarget, next.requirement.document.sections.length - 1),
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function deleteImage(path: string): Promise<void> {
    setIsSaving(true);
    try {
      setCurrentItem(await onDelete(activeItem, path));
    } finally {
      setIsSaving(false);
    }
  }

  async function updateImageName(path: string, alt: string): Promise<void> {
    const nextAlt = alt.trim();
    const currentAlt = activeItem.requirement.document.sections
      .flatMap((section) => section.images)
      .find((image) => image.path === path)?.alt;
    if (!nextAlt || nextAlt === currentAlt) {
      setEditingImagePath(undefined);
      return;
    }
    setIsSaving(true);
    try {
      setCurrentItem(await onRenameVisual(activeItem, { alt: nextAlt, path }));
    } finally {
      setEditingImagePath(undefined);
      setIsSaving(false);
    }
  }

  async function moveImage(
    targetSectionIndex: number,
    targetPath?: string,
    insertAfter?: boolean,
  ): Promise<void> {
    if (!draggingPath || draggingPath === targetPath) return;
    setIsSaving(true);
    try {
      setCurrentItem(
        await onVisualMove(activeItem, {
          path: draggingPath,
          targetSectionIndex,
          ...(insertAfter ? { insertAfter: true } : {}),
          ...(targetPath ? { targetPath } : {}),
        }),
      );
    } finally {
      setDraggingPath(undefined);
      setDropTarget(undefined);
      setIsSaving(false);
    }
  }

  return (
    <dialog
      aria-label="编辑图示"
      className="visual-editor-dialog"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
        else if (
          isTitleEditing &&
          !(
            event.target instanceof Element &&
            event.target.closest('.visual-editor-title')
          )
        ) {
          void updateTitle();
        }
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
      // The paste target tiles live inside this dialog, so they must not carry
      // their own paste handler: one paste would then upload the image twice.
      onPaste={(event) => void pasteImage(event)}
      open
    >
      <section className="visual-editor-content">
        <header>
          {isTitleEditing ? (
            <input
              aria-label="需求名称"
              autoFocus
              className="visual-editor-title"
              disabled={isSaving}
              onBlur={() => void updateTitle()}
              onChange={(event) => setTitle(event.target.value)}
              onFocus={(event) => {
                if (startTitleEditing) event.currentTarget.select();
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur();
                if (event.key === 'Escape') cancelTitleEdit();
              }}
              value={title}
            />
          ) : (
            <button
              aria-label="编辑需求名称"
              className="visual-editor-title-display"
              onClick={() => setIsTitleEditing(true)}
              type="button"
            >
              <span>{activeItem.requirement.document.title}</span>
              <Pencil aria-hidden="true" size={15} />
            </button>
          )}
          <button
            aria-label="关闭编辑图示"
            className="visual-editor-close"
            onClick={onClose}
            type="button"
          >
            <X aria-hidden="true" size={18} />
          </button>
        </header>
        <div className="visual-group-list">
          {activeItem.requirement.document.sections.map((section, index) => (
            <div
              className="visual-group"
              key={[
                index,
                section.title,
                ...section.images.map((image) => image.path),
              ].join('|')}
            >
              <div className="visual-group-images">
                {section.images.map((image) => (
                  <fieldset
                    className={`visual-group-image-item ${draggingPath === image.path ? 'visual-group-image-item--dragging' : ''} ${dropTarget?.path === image.path && dropTarget.sectionIndex === index ? 'visual-group-image-item--drop-target' : ''} ${dropTarget?.path === image.path && dropTarget.sectionIndex === index && dropTarget.insertAfter ? 'visual-group-image-item--drop-target-after' : ''}`}
                    draggable={!isSaving}
                    key={image.path}
                    onDragEnd={() => {
                      setDraggingPath(undefined);
                      setDropTarget(undefined);
                    }}
                    onDragOver={(event) => {
                      if (!draggingPath || draggingPath === image.path) return;
                      event.preventDefault();
                      const bounds =
                        event.currentTarget.getBoundingClientRect();
                      setDropTarget({
                        insertAfter:
                          event.clientX >= bounds.left + bounds.width / 2,
                        path: image.path,
                        sectionIndex: index,
                      });
                    }}
                    onDragStart={(event) => {
                      if (
                        event.target instanceof HTMLInputElement ||
                        event.target instanceof HTMLTextAreaElement
                      ) {
                        event.preventDefault();
                        return;
                      }
                      event.dataTransfer.effectAllowed = 'move';
                      event.dataTransfer.setData('text/plain', image.path);
                      setDraggingPath(image.path);
                    }}
                    onDrop={(event) => {
                      event.preventDefault();
                      const bounds =
                        event.currentTarget.getBoundingClientRect();
                      void moveImage(
                        index,
                        image.path,
                        event.clientX >= bounds.left + bounds.width / 2,
                      );
                    }}
                  >
                    <img
                      alt={image.alt}
                      className="visual-group-image"
                      draggable={false}
                      src={readImageUrl(activeItem.requirement, image.path)}
                    />
                    {editingImagePath === image.path ? (
                      <textarea
                        aria-label={`图片名称：${image.alt}`}
                        autoFocus
                        className="visual-group-image-name visual-group-image-name--editing"
                        defaultValue={image.alt}
                        disabled={isSaving}
                        onBlur={(event) =>
                          void updateImageName(image.path, event.target.value)
                        }
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            event.currentTarget.blur();
                          }
                          if (event.key === 'Escape') {
                            event.currentTarget.value = image.alt;
                            event.currentTarget.blur();
                          }
                        }}
                        rows={2}
                      />
                    ) : (
                      <button
                        aria-label={`编辑图片名称：${image.alt}`}
                        className="visual-group-image-name"
                        disabled={isSaving}
                        onClick={() => setEditingImagePath(image.path)}
                        type="button"
                      >
                        {image.alt}
                      </button>
                    )}
                    <button
                      aria-label={`查看图示：${image.alt}`}
                      className="preview-visual"
                      disabled={isSaving}
                      onClick={() =>
                        onPreview({
                          alt: image.alt,
                          src: readImageUrl(activeItem.requirement, image.path),
                        })
                      }
                      title="全屏查看图示"
                      type="button"
                    >
                      <Maximize2 aria-hidden="true" size={14} />
                    </button>
                    <button
                      aria-label="删除图示"
                      className="delete-visual"
                      disabled={isSaving}
                      onClick={() => void deleteImage(image.path)}
                      title="删除图示"
                      type="button"
                    >
                      <Trash2 aria-hidden="true" size={14} />
                    </button>
                  </fieldset>
                ))}
                <button
                  aria-label="向此图示层粘贴图片"
                  aria-pressed={pasteTarget === index}
                  className="paste-visual-tile"
                  disabled={isSaving}
                  onClick={() => setPasteTarget(index)}
                  onDragOver={(event) => {
                    if (draggingPath) event.preventDefault();
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    void moveImage(index);
                  }}
                  title="选择此图示层后粘贴图片"
                  type="button"
                >
                  <ClipboardPaste aria-hidden="true" size={24} />
                </button>
              </div>
              {index < activeItem.requirement.document.sections.length - 1 && (
                <div className="visual-group-divider">
                  <button
                    aria-label="在此插入分割线"
                    disabled={isSaving}
                    onClick={() =>
                      void changeGroups({
                        action: 'add',
                        sectionIndex: index + 1,
                      })
                    }
                    title="在此插入分割线"
                    type="button"
                  >
                    +
                  </button>
                  <button
                    aria-label="移除分割线"
                    disabled={isSaving}
                    onClick={() =>
                      void changeGroups({
                        action: 'remove',
                        sectionIndex: index + 1,
                      })
                    }
                    title="移除分割线"
                    type="button"
                  >
                    −
                  </button>
                </div>
              )}
            </div>
          ))}
          <div className="visual-group-divider visual-group-divider--add">
            <button
              aria-label="添加分割线"
              disabled={isSaving}
              onClick={() => void changeGroups({ action: 'add' })}
              title="添加分割线"
              type="button"
            >
              +
            </button>
          </div>
        </div>
      </section>
    </dialog>
  );
}

function EditorUnlockDialog({
  onClose,
  onUnlocked,
}: {
  onClose: () => void;
  onUnlocked: () => Promise<void>;
}): React.JSX.Element {
  const [digits, setDigits] = useState(['', '', '', '']);
  const [error, setError] = useState(false);
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    inputRefs.current[0]?.focus();
  }, []);

  async function verify(nextDigits: readonly string[]): Promise<void> {
    const passcode = nextDigits.join('');
    if (passcode.length !== 4) return;
    try {
      await unlockEditor(passcode);
      await onUnlocked();
      onClose();
    } catch {
      setError(true);
      setDigits(['', '', '', '']);
      inputRefs.current[0]?.focus();
    }
  }

  function changeDigit(index: number, value: string): void {
    const digit = value.replace(/\D/g, '').at(-1) ?? '';
    const nextDigits = digits.map((current, currentIndex) =>
      currentIndex === index ? digit : current,
    );
    setDigits(nextDigits);
    setError(false);
    if (digit && index < nextDigits.length - 1) {
      inputRefs.current[index + 1]?.focus();
    }
    if (nextDigits.every(Boolean)) void verify(nextDigits);
  }

  function handleKeyDown(
    event: React.KeyboardEvent<HTMLInputElement>,
    index: number,
  ): void {
    if (event.key === 'Backspace' && !digits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  }

  return (
    <dialog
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
        if (event.key === 'Escape') onClose();
      }}
      open
    >
      <fieldset className="editor-unlock-digits">
        <legend className="visually-hidden">四位编辑口令</legend>
        {editorDigitPositions.map(({ id, position }) => (
          <input
            aria-label={`第 ${position + 1} 位编辑口令`}
            inputMode="numeric"
            key={id}
            maxLength={1}
            onChange={(event) => changeDigit(position, event.target.value)}
            onKeyDown={(event) => handleKeyDown(event, position)}
            ref={(element) => {
              inputRefs.current[position] = element;
            }}
            type="text"
            value={digits[position]}
          />
        ))}
      </fieldset>
      {error && <p role="alert">口令不正确</p>}
    </dialog>
  );
}

function RequirementSearchResults({
  onSelect,
  results,
}: {
  onSelect: (item: DisplayRequirement) => void;
  results: readonly DisplayRequirement[];
}): React.JSX.Element {
  return (
    <ul aria-label="搜索结果" className="requirement-search-results">
      {results.length > 0 ? (
        results.map((item) => (
          <li
            key={getRequirementKey(
              item.projectName,
              item.requirement.document.id,
            )}
          >
            <button
              onClick={() => onSelect(item)}
              onMouseDown={(event) => event.preventDefault()}
              type="button"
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
              <small className="search-result-project">
                {item.projectName}
              </small>
            </button>
          </li>
        ))
      ) : (
        <li className="search-results-empty">未找到需求</li>
      )}
    </ul>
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
    try {
      await onCreate(nextProjectName, origin.trim());
      onClose();
    } finally {
      setIsCreating(false);
    }
  }

  return (
    <dialog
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
        if (event.key === 'Escape') onClose();
      }}
      open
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
    try {
      await onRename(nextProjectName);
      onClose();
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <dialog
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
        if (event.key === 'Escape') onClose();
      }}
      open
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
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeButtonRef.current?.focus();
  }, []);

  async function confirm(): Promise<void> {
    if (isDeleting) return;
    setIsDeleting(true);
    try {
      await onDelete();
      onClose();
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <dialog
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
        if (event.key === 'Escape') onClose();
      }}
      open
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
          条需求和图示，此操作无法恢复。
        </p>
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
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeButtonRef.current?.focus();
  }, []);

  async function confirm(): Promise<void> {
    if (isDeleting) return;
    setIsDeleting(true);
    try {
      await onDelete();
      onClose();
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <dialog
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
        if (event.key === 'Escape') onClose();
      }}
      open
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
          将删除“{item.requirement.document.title}”及其图示，此操作无法恢复。
        </p>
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
      aria-label={ariaLabel}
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
      <span>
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
  item,
  shareUrl,
  onAddSection,
  onDelete,
  onTitleSave,
  onStatusChange,
  onVisualEdit,
  onContentSave,
  onPreview,
}: {
  canEdit: boolean;
  item: DisplayRequirement;
  /** Link that opens this requirement in the manager. */
  shareUrl: string;
  onAddSection: (item: DisplayRequirement) => Promise<void>;
  onDelete: (item: DisplayRequirement) => void;
  onTitleSave: (
    item: DisplayRequirement,
    title: string,
  ) => Promise<DisplayRequirement>;
  onStatusChange: (item: DisplayRequirement, status: RequirementStatus) => void;
  onVisualEdit: (item: DisplayRequirement) => void;
  onContentSave: (
    item: DisplayRequirement,
    descriptions: readonly string[],
  ) => Promise<boolean>;
  onPreview: (image: PreviewImage) => void;
}): React.JSX.Element {
  const { document } = item.requirement;
  const [topicDrafts, setTopicDrafts] = useState<
    Readonly<Record<number, string>>
  >({});
  const [focusTopicKey, setFocusTopicKey] = useState<number>();
  const [savingTopicKey, setSavingTopicKey] = useState<number>();
  const [isAddingSection, setIsAddingSection] = useState(false);
  const [isTitleEditing, setIsTitleEditing] = useState(false);
  const [titleDraft, setTitleDraft] = useState(document.title);
  const [isTitleSaving, setIsTitleSaving] = useState(false);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const restoreScrollFrameRef = useRef<number | undefined>(undefined);
  const hasChildSections = document.sections.length > 1;
  const cardId = getRequirementCardId(item.projectName, document.id);
  const sectionTopics = document.sections.map((section) =>
    splitRequirementTopics(section.description),
  );

  useEffect(() => {
    if (!isTitleEditing) setTitleDraft(document.title);
  }, [document.title, isTitleEditing]);

  useEffect(() => {
    if (isTitleEditing) titleInputRef.current?.focus({ preventScroll: true });
  }, [isTitleEditing]);

  function getTopicKey(sectionIndex: number, topicIndex: number): number {
    return sectionIndex * 10000 + topicIndex;
  }

  function changeTopicDraft(
    sectionIndex: number,
    topicIndex: number,
    next: string,
  ): void {
    setTopicDrafts((current) => ({
      ...current,
      [getTopicKey(sectionIndex, topicIndex)]: next,
    }));
  }

  function isTopicEditing(sectionIndex: number, topicIndex: number): boolean {
    return Object.hasOwn(topicDrafts, getTopicKey(sectionIndex, topicIndex));
  }

  async function saveTitle(): Promise<void> {
    const nextTitle = titleDraft.trim();
    if (!nextTitle) return;
    if (nextTitle === document.title) {
      setIsTitleEditing(false);
      return;
    }
    setIsTitleSaving(true);
    try {
      await onTitleSave(item, nextTitle);
      setIsTitleEditing(false);
    } catch {
      // The parent reports the write error while the editor stays open.
    } finally {
      setIsTitleSaving(false);
    }
  }

  function cancelTitle(): void {
    setTitleDraft(document.title);
    setIsTitleEditing(false);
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
    setTopicDrafts((current) => ({
      ...current,
      [key]: topic?.content ?? '',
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
    setTopicDrafts((current) => {
      if (!Object.hasOwn(current, key)) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  }

  async function saveTopic(
    sectionIndex: number,
    topicIndex: number,
  ): Promise<void> {
    const key = getTopicKey(sectionIndex, topicIndex);
    const draft = topicDrafts[key];
    if (draft === undefined || savingTopicKey !== undefined || isAddingSection)
      return;
    const topics = sectionTopics[sectionIndex];
    if (!topics) return;
    setSavingTopicKey(key);
    const nextSectionDescription = joinRequirementTopics(
      topics.map((topic, currentTopicIndex) =>
        currentTopicIndex === topicIndex ? { ...topic, content: draft } : topic,
      ),
    );
    const descriptions = document.sections.map(
      (section, currentSectionIndex) =>
        currentSectionIndex === sectionIndex
          ? nextSectionDescription
          : section.description,
    );
    const isSaved = await onContentSave(item, descriptions);
    setSavingTopicKey(undefined);
    if (!isSaved) return;
    cancelTopic(sectionIndex, topicIndex);
  }

  function topicActions(
    sectionIndex: number,
    topicIndex: number,
  ): React.ReactNode {
    if (!isTopicEditing(sectionIndex, topicIndex)) return undefined;
    return (
      <div className="body-editor-actions">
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
          disabled={savingTopicKey !== undefined || isAddingSection}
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

  async function addSection(): Promise<void> {
    setIsAddingSection(true);
    try {
      await onAddSection(item);
    } finally {
      setIsAddingSection(false);
    }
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
                onChange={(event) => setTitleDraft(event.target.value)}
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
                  disabled={isTitleSaving || !titleDraft.trim()}
                  onClick={() => void saveTitle()}
                  type="button"
                >
                  {isTitleSaving ? '保存中…' : '保存'}
                </button>
              </div>
            </div>
          ) : (
            <div className="requirement-title-heading">
              <h2>{document.title}</h2>
              {canEdit && (
                <button
                  aria-label={`${document.title} 编辑需求标题`}
                  className="edit-requirement-title"
                  onClick={() => setIsTitleEditing(true)}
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
                className="add-child-section"
                disabled={isAddingSection || savingTopicKey !== undefined}
                onClick={() => void addSection()}
                type="button"
              >
                <Plus aria-hidden="true" size={15} />
                <span>添加子需求</span>
              </button>
              <button
                aria-label={`${document.title} 添加图示`}
                className="add-visual"
                disabled={isAddingSection}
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
      <div
        className={`requirement-content ${hasChildSections ? 'requirement-content--sections' : ''}`}
      >
        {document.sections.map((section, index) => (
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
            requirement={item.requirement}
            sectionLabel={getSectionDisplayTitle(section)}
            topicActions={(topicIndex) => topicActions(index, topicIndex)}
            topicDraft={(topicIndex) =>
              topicDrafts[getTopicKey(index, topicIndex)]
            }
            topicEditing={(topicIndex) => isTopicEditing(index, topicIndex)}
            topics={sectionTopics[index] ?? []}
          />
        ))}
      </div>
    </article>
  );
}

export function App(): React.JSX.Element {
  const [persistedView] = useState(readPersistedManagerView);
  // A shared link wins over the last session's position.
  const [requirementLink] = useState(readRequirementLink);
  const [lanOrigins, setLanOrigins] = useState<readonly string[]>([]);
  const [projects, setProjects] = useState<readonly ProjectRequirements[]>([]);
  const [activeProjectName, setActiveProjectName] = useState(
    requirementLink?.projectName ?? persistedView.activeProjectName,
  );
  const [statusOverrides, setStatusOverrides] = useState<
    Readonly<Record<string, RequirementStatus>>
  >({});
  const [collapsedProjects, setCollapsedProjects] = useState<
    Readonly<Record<string, boolean>>
  >(persistedView.collapsedProjects);
  const [isNavigatorCollapsed, setIsNavigatorCollapsed] = useState(
    persistedView.isNavigatorCollapsed,
  );
  const [canEdit, setCanEdit] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isStatusFilterOpen, setIsStatusFilterOpen] = useState(false);
  const [query, setQuery] = useState(persistedView.query);
  const [statusFilter, setStatusFilter] = useState<RequirementStatus | 'all'>(
    persistedView.statusFilter,
  );
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isIndexLoaded, setIsIndexLoaded] = useState(false);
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
  const [activeRequirementKey, setActiveRequirementKey] = useState<string>();
  const detailPaneRef = useRef<HTMLElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const treeGroupsRef = useRef<HTMLDivElement>(null);
  const restoredScrollRef = useRef(false);
  const isLinkHandledRef = useRef(false);
  const skipNextHighlightRef = useRef(false);
  const highlightFrameRef = useRef<number | undefined>(undefined);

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
    setIsRefreshing(true);
    try {
      const scanned = refresh
        ? await refreshProjectCollection()
        : await scanProjectCollection();
      setCanEdit(scanned.canEdit);
      setLanOrigins(scanned.lanOrigins ?? []);
      setProjects(scanned.projects);
      setError(undefined);
    } catch {
      setError('无法读取本机需求索引。请确认管理器启动器仍在运行。');
    } finally {
      setIsRefreshing(false);
      setIsIndexLoaded(true);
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
  }

  /** Card hit-testing reads layout, so keep it to one pass per frame. */
  function scheduleHighlightUpdate(): void {
    if (highlightFrameRef.current !== undefined) return;
    highlightFrameRef.current = requestAnimationFrame(() => {
      highlightFrameRef.current = undefined;
      updateActiveRequirement();
    });
  }

  function handleDetailScroll(event: React.UIEvent<HTMLElement>): void {
    persistManagerView({ detailScrollTop: event.currentTarget.scrollTop });
    scheduleHighlightUpdate();
  }

  function navigateToRequirement(item: DisplayRequirement): void {
    selectProject(item.projectName);
    requestAnimationFrame(() => {
      document
        .getElementById(
          getRequirementCardId(item.projectName, item.requirement.document.id),
        )
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  /** Persist section descriptions edited in the manager. */
  async function changeContent(
    item: DisplayRequirement,
    descriptions: readonly string[],
  ): Promise<boolean> {
    if (!canEdit) return false;
    try {
      const scanned = await updateRequirementContent(
        item.requirement,
        descriptions,
      );
      setCanEdit(scanned.canEdit);
      setProjects(scanned.projects);
      setError(undefined);
      return true;
    } catch {
      setError('无法保存需求正文。');
      return false;
    }
  }

  async function changeStatus(
    item: DisplayRequirement,
    status: RequirementStatus,
  ): Promise<void> {
    if (!canEdit || item.status === status) return;
    setStatusOverrides((current) => ({
      ...current,
      [getRequirementKey(item.projectName, item.requirement.document.id)]:
        status,
    }));
    try {
      const scanned = await updateRequirementStatus(item.requirement, status);
      setCanEdit(scanned.canEdit);
      const requirementKey = getRequirementKey(
        item.projectName,
        item.requirement.document.id,
      );
      setProjects((current) =>
        current.map((project) => ({
          ...project,
          requirements: project.requirements.map((requirement) =>
            getRequirementKey(project.projectName, requirement.document.id) ===
            requirementKey
              ? {
                  ...requirement,
                  document: { ...requirement.document, status },
                }
              : requirement,
          ),
        })),
      );
      setStatusOverrides({});
      setError(undefined);
    } catch {
      setStatusOverrides((current) => {
        const next = { ...current };
        delete next[
          getRequirementKey(item.projectName, item.requirement.document.id)
        ];
        return next;
      });
      setError('无法保存需求状态。请确认正在通过本机地址访问管理器。');
    }
  }

  async function saveVisual(
    item: DisplayRequirement,
    input: Readonly<{ data: string; filename: string; sectionIndex: number }>,
  ): Promise<DisplayRequirement> {
    try {
      const scanned = await addRequirementVisual(item.requirement, input);
      setProjects(scanned.projects);
      setCanEdit(scanned.canEdit);
      setError(undefined);
      return findDisplayRequirement(scanned.projects, item);
    } catch {
      setError('无法保存图示。请确认正在通过本机地址访问管理器。');
      throw new Error('Visual save failed.');
    }
  }

  async function renameRequirement(
    item: DisplayRequirement,
    title: string,
  ): Promise<DisplayRequirement> {
    try {
      const scanned = await updateRequirementTitle(item.requirement, title);
      setProjects(scanned.projects);
      setCanEdit(scanned.canEdit);
      setError(undefined);
      return findDisplayRequirement(scanned.projects, item);
    } catch {
      setError('无法保存需求标题。请确认正在通过本机地址访问管理器。');
      throw new Error('Requirement title update failed.');
    }
  }

  async function renameVisual(
    item: DisplayRequirement,
    input: Readonly<{ alt: string; path: string }>,
  ): Promise<DisplayRequirement> {
    const scanned = await updateRequirementVisualName(item.requirement, input);
    setProjects(scanned.projects);
    setCanEdit(scanned.canEdit);
    return findDisplayRequirement(scanned.projects, item);
  }

  async function changeVisualGroups(
    item: DisplayRequirement,
    input: Readonly<{ action: 'add' | 'remove'; sectionIndex?: number }>,
  ): Promise<DisplayRequirement> {
    const scanned = await updateVisualGroups(item.requirement, input);
    setProjects(scanned.projects);
    setCanEdit(scanned.canEdit);
    return findDisplayRequirement(scanned.projects, item);
  }

  async function addChildSection(item: DisplayRequirement): Promise<void> {
    try {
      await changeVisualGroups(item, { action: 'add' });
      setError(undefined);
    } catch {
      setError('无法添加子需求。');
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
    const scanned = await updateVisualOrder(item.requirement, input);
    setProjects(scanned.projects);
    setCanEdit(scanned.canEdit);
    return findDisplayRequirement(scanned.projects, item);
  }

  async function deleteVisual(
    item: DisplayRequirement,
    path: string,
  ): Promise<DisplayRequirement> {
    const scanned = await deleteRequirementVisual(item.requirement, path);
    setProjects(scanned.projects);
    setCanEdit(scanned.canEdit);
    return findDisplayRequirement(scanned.projects, item);
  }

  async function createNewRequirement(projectName: string): Promise<void> {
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
      setProjects(scanned.projects);
      setCanEdit(scanned.canEdit);
      setError(undefined);
      setStatusFilter('all');
      requestAnimationFrame(() => navigateToRequirement(item));
      setIsVisualTitleEditing(true);
      setVisualEditItem(item);
    } catch {
      setError('无法新建需求。请确认正在通过本机地址访问管理器。');
      throw new Error('Requirement creation failed.');
    }
  }

  async function createNewProject(
    projectName: string,
    origin: string,
  ): Promise<void> {
    try {
      const scanned = await createProject(projectName, origin || undefined);
      setProjects(scanned.projects);
      setCanEdit(scanned.canEdit);
      setError(undefined);
    } catch {
      setError('无法新增项目。请确认项目名称未重复。');
      throw new Error('Project creation failed.');
    }
  }

  async function renameExistingProject(nextProjectName: string): Promise<void> {
    const project = renameProjectTarget;
    if (!project) return;
    try {
      const scanned = await renameProject(project.projectName, nextProjectName);
      setProjects(scanned.projects);
      setCanEdit(scanned.canEdit);
      setActiveProjectName(nextProjectName);
      setCollapsedProjects((current) => {
        const next = { ...current };
        const collapsed = next[project.projectName];
        delete next[project.projectName];
        if (collapsed !== undefined) next[nextProjectName] = collapsed;
        return next;
      });
      setError(undefined);
    } catch {
      setError('无法重命名项目。请确认项目名称未重复。');
      throw new Error('Project rename failed.');
    }
  }

  async function deleteExistingProject(): Promise<void> {
    const project = deleteProjectTarget;
    if (!project) return;
    try {
      const scanned = await deleteProject(project.projectName);
      setProjects(scanned.projects);
      setCanEdit(scanned.canEdit);
      setActiveProjectName(scanned.projects[0]?.projectName);
      setCollapsedProjects((current) => {
        const next = { ...current };
        delete next[project.projectName];
        return next;
      });
      setError(undefined);
    } catch {
      setError('无法删除项目。请确认正在通过本机地址访问管理器。');
      throw new Error('Project deletion failed.');
    }
  }

  async function deleteExistingRequirement(): Promise<void> {
    const item = deleteRequirementTarget;
    if (!item) return;
    try {
      const scanned = await deleteRequirement(item.requirement);
      setProjects(scanned.projects);
      setCanEdit(scanned.canEdit);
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
    } catch {
      setError('无法删除需求。请确认正在通过本机地址访问管理器。');
      throw new Error('Requirement deletion failed.');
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
  }

  function selectSearchResult(item: DisplayRequirement): void {
    if (statusFilter !== 'all' && item.status !== statusFilter) {
      setStatusFilter('all');
    }
    setIsSearchOpen(false);
    setQuery('');
    requestAnimationFrame(() => navigateToRequirement(item));
  }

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
    const animationFrame = requestAnimationFrame(() => {
      treeGroupsRef.current?.scrollTo({ top: persistedView.treeScrollTop });
      detailPaneRef.current?.scrollTo({ top: persistedView.detailScrollTop });
      restoredScrollRef.current = true;
    });
    return () => cancelAnimationFrame(animationFrame);
  }, [
    persistedView.detailScrollTop,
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
    const target = displayRequirements.find(
      (item) =>
        item.projectName === requirementLink.projectName &&
        item.requirement.document.id === requirementLink.requirementId,
    );
    if (!target) {
      setError('链接中的需求不存在，可能已被重命名或删除。');
      return;
    }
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
    <main
      className={`manager-shell ${isNavigatorCollapsed ? 'manager-shell--navigator-collapsed' : ''}`}
    >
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
              onClick={() => setIsNavigatorCollapsed((collapsed) => !collapsed)}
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
              persistManagerView({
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
              onCreate={(projectName) => void createNewRequirement(projectName)}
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
              onBlur={() => {
                window.setTimeout(() => setIsSearchOpen(false), 120);
              }}
              onChange={(event) => {
                setQuery(event.target.value);
                setIsSearchOpen(true);
              }}
              onFocus={() => setIsSearchOpen(true)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  setIsSearchOpen(false);
                  event.currentTarget.blur();
                }
              }}
              placeholder="搜索需求"
              ref={searchInputRef}
              type="search"
              value={query}
            />
            {isSearchOpen && query.trim() && (
              <div className="toolbar-search-results">
                <RequirementSearchResults
                  onSelect={selectSearchResult}
                  results={searchResults}
                />
              </div>
            )}
          </div>
          <div className="status-filter-dropdown">
            <button
              aria-expanded={isStatusFilterOpen}
              aria-haspopup="menu"
              aria-label="筛选状态"
              className={`open-status-filter ${statusFilter !== 'all' ? 'open-status-filter--active' : ''}`}
              onClick={() => setIsStatusFilterOpen((open) => !open)}
              title="筛选状态"
              type="button"
            >
              <ListFilter aria-hidden="true" size={17} />
              <span>
                {statusFilter === 'all' ? '全部' : getStatusLabel(statusFilter)}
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
          {filteredRequirements.length > 0 ? (
            <div className="requirement-results">
              {filteredRequirements.map((item) => (
                <RequirementCard
                  canEdit={canEdit}
                  item={item}
                  key={getRequirementKey(
                    item.projectName,
                    item.requirement.document.id,
                  )}
                  onAddSection={addChildSection}
                  onStatusChange={changeStatus}
                  onTitleSave={renameRequirement}
                  onContentSave={changeContent}
                  onDelete={setDeleteRequirementTarget}
                  onVisualEdit={openVisualEditor}
                  onPreview={setPreviewImage}
                  shareUrl={`${shareOrigin}${getRequirementPath(item.projectName, item.requirement.document.id)}`}
                />
              ))}
            </div>
          ) : (
            <section className="detail-empty" aria-live="polite">
              <h2>未找到需求</h2>
              <p>调整关键词或状态筛选后重试。</p>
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
        onRename={renameRequirement}
        onRenameVisual={renameVisual}
        onSave={saveVisual}
        onVisualMove={moveVisual}
        startTitleEditing={isVisualTitleEditing}
      />
      {isEditorUnlockOpen && (
        <EditorUnlockDialog
          onClose={() => setIsEditorUnlockOpen(false)}
          onUnlocked={() => loadScan()}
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
  );
}
