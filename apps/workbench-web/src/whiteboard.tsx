import { Input } from '@pm-copilot/ui';
import type { Doc, Project, Workspace } from '@pm-copilot/workbench-domain';
import {
  Check,
  Download,
  FileText,
  Folder,
  Layers3,
  Link,
  Maximize,
  Minus,
  PanelLeft,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Send,
} from 'lucide-react';
import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { copyText } from './clipboard';
import { IconButton } from './controls';
import { DocumentBody, type RichBodyDraft } from './document-editor';
import { useDocumentEdits } from './document-edits';
import { documentEditKey } from './document-save-queue';
import { Markdown, safeImage } from './markdown';
import {
  apiDocument,
  isLoopbackHost,
  request,
  shareOrigin,
  showError,
} from './state';
import { mountCamera } from './whiteboard-camera';
import {
  boardGeometry,
  chooseBoardLayout,
  type MeasuredSection,
  maxRuleColumns,
  narrowVisual,
  ruleCardWidth,
  statePageWidth,
  stateRuleCardWidth,
} from './whiteboard-layout';
import {
  type BoardHeadingTarget,
  boardRuleColumns,
  boardRulesContent,
  boardStateHeading,
  boardStateSeparator,
  groupWhiteboardPages,
  joinWhiteboardPages,
  pageRulesMarkdown,
  replaceBoardHeading,
  whiteboardPages,
} from './whiteboard-pages';
import {
  type BoardView,
  canvasLink,
  canvasPath,
  formatDocumentTime,
  newestDocumentsFirst,
  readBoardView,
  writeBoardView,
} from './whiteboard-view';
import './whiteboard.css';

const noImageControl = () => {};

/**
 * Stable per-browser-tab id so a reconnect replaces the same read-only page.
 * `crypto.randomUUID` is unavailable on plain-HTTP LAN origins, so fall back
 * to `getRandomValues`, then to a plain random id.
 */
function whiteboardTabId() {
  let created = '';
  try {
    const existing = sessionStorage.getItem('pm-copilot.whiteboard.tab');
    if (existing) return existing;
  } catch {
    /* Storage can be blocked; the page still gets a per-load id. */
  }
  try {
    const bytes = new Uint8Array(6);
    crypto.getRandomValues(bytes);
    created = [...bytes]
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    created = Math.random().toString(16).slice(2, 14);
  }
  try {
    sessionStorage.setItem('pm-copilot.whiteboard.tab', created);
  } catch {
    /* Without storage the id lives for this page load only. */
  }
  return created;
}

/** Cards keep their own size; the board picks how many share a row. */
function measureSections(root: HTMLElement): MeasuredSection[] {
  return [...root.querySelectorAll('.whiteboard-section')].map((section) => ({
    modules: [...section.querySelectorAll('.whiteboard-module')].map(
      (module) => {
        const pages = [
          ...module.querySelectorAll<HTMLElement>(
            ':scope > .whiteboard-pages > .whiteboard-page',
          ),
        ];
        const size = (node: HTMLElement) => ({
          width: node.offsetWidth,
          height: node.offsetHeight,
        });
        return {
          states: pages
            .filter((page) => page.dataset.logicOnly !== 'true')
            .map(size),
          rules: pages
            .filter((page) => page.dataset.logicOnly === 'true')
            .map(size),
        };
      },
    ),
  }));
}

/**
 * A heading that reads as selectable text and switches to an inline input on
 * double click. Press Enter or blur to save, Escape to cancel.
 */
function EditableHeading({
  as: Tag,
  className,
  text,
  editValue,
  suffix,
  label,
  readOnly,
  onRename,
  onInvalid,
  attrs,
}: {
  as: 'h1' | 'h2' | 'h3' | 'h4' | 'span';
  className: string;
  text: string;
  /** Value the inline input edits; defaults to the visible heading text. */
  editValue?: string;
  suffix?: ReactNode;
  label: string;
  readOnly: boolean;
  onRename: (value: string) => Promise<void> | void;
  onInvalid?: (message: string) => void;
  attrs?: Record<string, string | undefined>;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(text);
  const [saving, setSaving] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!editing) return;
    input.current?.focus();
    input.current?.select();
  }, [editing]);
  if (readOnly || !editing)
    return (
      <Tag
        className={className}
        data-board-selectable
        title={readOnly ? undefined : '双击修改标题'}
        onDoubleClick={(event) => {
          if (readOnly) return;
          event.preventDefault();
          event.stopPropagation();
          setValue(editValue ?? text);
          setEditing(true);
        }}
        {...attrs}
      >
        {text}
        {suffix}
      </Tag>
    );
  async function commit() {
    if (saving) return;
    const next = value.replace(/\s*\r?\n\s*/g, ' ').trim();
    if (!next) {
      onInvalid?.('标题不能为空');
      return;
    }
    if (next === (editValue ?? text)) {
      setEditing(false);
      return;
    }
    setSaving(true);
    try {
      await onRename(next);
      setEditing(false);
    } catch (error) {
      // Keep the input open so the value can be corrected and retried.
      onInvalid?.(showError(error));
    } finally {
      setSaving(false);
    }
  }
  return (
    <Tag className={`${className} is-editing`} {...attrs}>
      <input
        ref={input}
        className="whiteboard-heading-input"
        aria-label={label}
        value={value}
        size={Math.max(4, value.length + 1)}
        maxLength={180}
        disabled={saving}
        onChange={(event) => setValue(event.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Enter') {
            event.preventDefault();
            void commit();
          } else if (event.key === 'Escape') {
            event.preventDefault();
            setEditing(false);
          }
        }}
      />
    </Tag>
  );
}

/** A drawer row whose name can be edited inline with the pencil action. */
function RenameRow({
  icon,
  label,
  display,
  editValue,
  current,
  pressed,
  readOnly,
  onOpen,
  onRename,
}: {
  icon: ReactNode;
  label: string;
  display: ReactNode;
  editValue: string;
  current?: boolean;
  pressed?: boolean;
  readOnly: boolean;
  onOpen: () => void;
  onRename: (value: string) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(editValue);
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
  function close() {
    restoreFocus.current = true;
    setEditing(false);
  }
  async function save() {
    if (saving) return;
    const next = value.trim();
    if (!next) {
      setError('名称不能为空');
      return;
    }
    if (next === editValue) {
      close();
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onRename(next);
      close();
    } catch (reason) {
      setError(showError(reason));
    } finally {
      setSaving(false);
    }
  }
  if (editing)
    return (
      <li>
        <form
          className="whiteboard-row-edit"
          autoComplete="off"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <Input
            ref={input}
            aria-label={label}
            autoComplete="off"
            maxLength={180}
            value={value}
            disabled={saving}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => {
              if (
                event.key === 'Escape' &&
                !event.nativeEvent.isComposing &&
                !saving
              ) {
                event.preventDefault();
                close();
              }
            }}
          />
          <div className="whiteboard-row-edit-actions">
            <button type="submit" disabled={saving}>
              保存
            </button>
            <button type="button" disabled={saving} onClick={close}>
              取消
            </button>
          </div>
          {error && (
            <p className="whiteboard-row-error" role="alert">
              {error}
            </p>
          )}
        </form>
      </li>
    );
  return (
    <li>
      <div
        className="whiteboard-row"
        data-active={current || pressed ? 'true' : undefined}
      >
        <button
          ref={openButton}
          type="button"
          className="whiteboard-row-main"
          aria-current={current ? 'page' : undefined}
          aria-pressed={pressed}
          onClick={onOpen}
        >
          {icon}
          <span className="whiteboard-doc-title">{display}</span>
        </button>
        {!readOnly && (
          <span className="whiteboard-row-actions">
            <IconButton
              label={`重命名${label}：${editValue}`}
              title="编辑"
              onClick={() => {
                setValue(editValue);
                setError('');
                setEditing(true);
              }}
            >
              <Pencil size={13} aria-hidden="true" />
            </IconButton>
          </span>
        )}
      </div>
    </li>
  );
}

function RequirementPages({
  doc,
  project,
  readOnly,
  edits,
  notice,
}: {
  doc: Doc;
  project: Project;
  readOnly: boolean;
  edits: ReturnType<typeof useDocumentEdits>;
  notice: (message: string) => void;
}) {
  const { base, draft, error } =
    edits.views[documentEditKey(project.id, doc.id)] ?? {};
  const { pauseAutoSave, resumeAutoSave } = edits;
  const partitions = useMemo(
    () => whiteboardPages(project, base ? { ...doc, body: base.body } : doc),
    [project, doc, base],
  );
  const pendingPages = draft
    ? whiteboardPages(project, { ...doc, body: draft.body })
    : partitions;
  const local = useRef(new Map<string, RichBodyDraft>());
  const outline = useRef<HTMLDivElement>(null);
  const [stateColumns, setStateColumns] = useState(1);
  // Screenshot visuals carry no size in Markdown, so narrow phone shots are
  // recognised from the loaded image before their rules move beside them.
  const [imageWidths, setImageWidths] = useState<Record<string, number>>({});
  const recordImageWidth = useCallback((id: string, width: number) => {
    if (!width) return;
    setImageWidths((current) =>
      current[id] === width ? current : { ...current, [id]: width },
    );
  }, []);
  useEffect(() => {
    if (!draft) local.current.clear();
  }, [draft]);
  // Lay the whole requirement out as close to a square as the canvas allows.
  useLayoutEffect(() => {
    const element = outline.current;
    if (!element) return;
    let frame = 0;
    let settled = 0;
    const measure = () => {
      frame = 0;
      if (!element.querySelector('.whiteboard-section')) return;
      const next = chooseBoardLayout(
        measureSections(element),
        settled || undefined,
      );
      settled = next.columns;
      setStateColumns((current) =>
        current === next.columns ? current : next.columns,
      );
    };
    measure();
    const observer = new ResizeObserver(() => {
      if (frame) return;
      frame = requestAnimationFrame(measure);
    });
    observer.observe(element);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);
  useEffect(
    () => () => resumeAutoSave(project.id, doc.id),
    [resumeAutoSave, project.id, doc.id],
  );
  function latestBody() {
    return joinWhiteboardPages(pendingPages);
  }
  /** Rename one board heading in place; the rest of the document is untouched. */
  async function renameHeading(
    target: BoardHeadingTarget,
    next: string,
  ): Promise<void> {
    if (readOnly) return;
    const body = latestBody();
    if (target.kind === 'page') {
      const page = pendingPages.find((item) => item.id === target.id);
      if (page?.state && !boardStateSeparator.test(next))
        throw new Error('状态标题请保留「界面对象 / 状态」的斜线格式');
    }
    const markdown = replaceBoardHeading(body, doc.title, target, next);
    if (markdown === body) throw new Error('没有找到要修改的标题');
    const parsed = whiteboardPages(project, { ...doc, body: markdown });
    const targetText = next.trim();
    const applied =
      target.kind === 'section'
        ? groupWhiteboardPages(parsed).some(
            (section) =>
              section.id === target.id && section.title === targetText,
          )
        : target.kind === 'module'
          ? groupWhiteboardPages(parsed).some((section) =>
              section.modules.some(
                (module) =>
                  module.id === target.id && module.title === targetText,
              ),
            )
          : parsed.some((page) => {
              if (page.id !== target.id) return false;
              return page.state
                ? boardStateHeading(page) === targetText
                : page.title === targetText;
            });
    if (!applied) throw new Error('标题格式不符合当前需求结构，未保存');
    edits.edit(project.id, doc, {
      richBody: {
        markdown,
        content: { type: 'doc' },
        validate: () => true,
      },
    });
    await edits.flush(project.id, doc.id);
  }
  function update(id: string, value: RichBodyDraft | undefined) {
    if (value) local.current.set(id, value);
    else local.current.delete(id);
    const changes = new Map(local.current);
    // Build from the latest draft, so heading renames in the draft survive.
    const markdown = joinWhiteboardPages(
      pendingPages.map((page) => ({
        ...page,
        body: changes.has(page.id)
          ? pageRulesMarkdown(page, changes.get(page.id)?.markdown ?? '')
          : page.body,
      })),
    );
    // Each changed slice is checked by the existing lossless Markdown editor.
    edits.edit(project.id, doc, {
      richBody:
        value || changes.size
          ? {
              markdown,
              content: { type: 'doc' },
              validate: () =>
                [...changes.values()].every((change) => change.validate()),
            }
          : undefined,
    });
  }
  return (
    <div
      className="whiteboard-outline"
      data-hierarchical={partitions.some((page) => page.group)}
      ref={outline}
      style={
        {
          '--prd-measure': `${boardGeometry.measure}px`,
          '--prd-state-gap': `${boardGeometry.stateGap}px`,
          '--prd-row-gap': `${boardGeometry.rowGap}px`,
          '--prd-section-gap': `${boardGeometry.sectionGap}px`,
          '--prd-module-gap': `${boardGeometry.moduleGap}px`,
          '--prd-rule-gap': `${boardGeometry.ruleGap}px`,
          '--prd-scene-gap': `${boardGeometry.sceneGap}px`,
          '--prd-state-columns': stateColumns,
        } as CSSProperties
      }
    >
      {groupWhiteboardPages(partitions).map((section) => (
        <section
          className="whiteboard-section"
          key={section.id}
          aria-label={section.title || '需求内容'}
        >
          {section.title && (
            <EditableHeading
              as="h2"
              className="whiteboard-section-heading"
              text={section.title}
              label="分区标题"
              readOnly={readOnly}
              onRename={(value) =>
                renameHeading({ kind: 'section', id: section.id }, value)
              }
              onInvalid={notice}
            />
          )}
          {section.modules.map((module) => (
            <section
              className="whiteboard-module"
              key={module.id}
              aria-label={module.title || '页面状态'}
            >
              {module.title && (
                <EditableHeading
                  as="h3"
                  className="whiteboard-module-heading"
                  text={module.title}
                  label="模块标题"
                  readOnly={readOnly}
                  onRename={(value) =>
                    renameHeading({ kind: 'module', id: module.id }, value)
                  }
                  onInvalid={notice}
                />
              )}
              <div className="whiteboard-pages">
                {module.pages.map((page) => {
                  const image =
                    page.visual?.kind === 'image'
                      ? safeImage(page.visual.src, project.id)
                      : undefined;
                  const rules = boardRulesContent(page.body);
                  const draftRules = pendingPages.find(
                    (pending) => pending.id === page.id,
                  )?.body;
                  const visualWidth =
                    page.visual?.kind === 'frame'
                      ? page.visual.width
                      : imageWidths[page.id];
                  // A state with a phone-narrow visual keeps its rules beside
                  // the visual, where the canvas to the right is free; wide
                  // web visuals keep the rules underneath them. A state
                  // without rules keeps its plain visual width.
                  const rulesBeside =
                    Boolean(page.group) &&
                    Boolean(page.visual) &&
                    narrowVisual(visualWidth) &&
                    Boolean(rules.trim());
                  // A screenshot that will sit beside its rules loads right
                  // away, so the board learns its width before the user pans
                  // to it instead of reflowing mid-read.
                  const measureImage =
                    Boolean(page.group) && Boolean(rules.trim());
                  // A card without a visual (a pure-logic section or a
                  // text-only state) and a card beside a narrow visual use the
                  // free canvas and keep adding columns; a card below a wide
                  // visual stops at that visual's width.
                  const hasVisual = Boolean(page.visual);
                  const placement =
                    page.logicOnly || !hasVisual
                      ? 'logic'
                      : rulesBeside
                        ? 'beside'
                        : 'below';
                  const ruleColumns = boardRuleColumns(
                    rules,
                    placement,
                    placement !== 'below'
                      ? Number.POSITIVE_INFINITY
                      : visualWidth
                        ? maxRuleColumns(visualWidth)
                        : 1,
                  );
                  const ruleWidth =
                    placement === 'logic'
                      ? ruleCardWidth(ruleColumns)
                      : stateRuleCardWidth(
                          ruleColumns,
                          visualWidth,
                          rulesBeside,
                        );
                  const pageWidth = rulesBeside
                    ? statePageWidth(ruleColumns, visualWidth, true)
                    : undefined;
                  const PageHeading = module.title
                    ? 'h4'
                    : section.title
                      ? 'h3'
                      : 'h2';
                  return (
                    <section
                      className="whiteboard-page"
                      data-logic-only={!!page.logicOnly}
                      data-rule-beside={rulesBeside || undefined}
                      data-rule-columns={
                        ruleColumns > 1 ? ruleColumns : undefined
                      }
                      style={
                        {
                          '--prd-rule-columns': ruleColumns,
                          ...(page.logicOnly || rulesBeside || ruleColumns > 1
                            ? { '--prd-rule-width': `${ruleWidth}px` }
                            : {}),
                          ...(pageWidth
                            ? { '--prd-page-width': `${pageWidth}px` }
                            : {}),
                        } as CSSProperties
                      }
                      key={page.id}
                      aria-label={
                        page.title
                          ? `${page.title}${page.state ? ` / ${page.state}` : ''}`
                          : undefined
                      }
                    >
                      {page.title && (
                        <header className="whiteboard-page-heading">
                          <EditableHeading
                            as={PageHeading}
                            className=""
                            text={page.title}
                            editValue={boardStateHeading(page)}
                            suffix={
                              page.state ? (
                                <span className="whiteboard-state-label">
                                  {page.state}
                                </span>
                              ) : undefined
                            }
                            label="状态标题"
                            readOnly={readOnly}
                            onRename={(value) =>
                              renameHeading(
                                { kind: 'page', id: page.id },
                                value,
                              )
                            }
                            onInvalid={notice}
                          />
                        </header>
                      )}
                      <div className="whiteboard-scene">
                        {page.visual?.kind === 'frame' && (
                          <iframe
                            inert
                            loading="lazy"
                            tabIndex={-1}
                            title={`${page.title}${page.state ? ` / ${page.state}` : ''}原型`}
                            src={page.visual.src}
                            sandbox="allow-scripts"
                            width={page.visual.width}
                            height={page.visual.height}
                          />
                        )}
                        {image && (
                          <img
                            className="whiteboard-prototype-image"
                            src={image}
                            alt={page.state || page.title}
                            loading={measureImage ? 'eager' : 'lazy'}
                            draggable={false}
                            onLoad={(event) =>
                              recordImageWidth(
                                page.id,
                                event.currentTarget.naturalWidth,
                              )
                            }
                          />
                        )}
                        {rules.trim() && (
                          <section
                            className="whiteboard-rules"
                            data-board-text
                            aria-label={`${page.title || module.title || section.title || '需求'}${page.state ? ` / ${page.state}` : ''}逻辑规则`}
                            onKeyDown={(event) => {
                              if (
                                !readOnly &&
                                (event.ctrlKey || event.metaKey) &&
                                event.key.toLowerCase() === 's'
                              ) {
                                event.preventDefault();
                                void edits
                                  .flush(project.id, doc.id)
                                  .catch(() => {});
                              }
                            }}
                          >
                            {readOnly ? (
                              <Markdown text={rules} projectId={project.id} />
                            ) : (
                              <DocumentBody
                                minimal
                                body={rules}
                                title=""
                                revision={`${base?.revision ?? doc.revision}/${page.id}`}
                                projectId={project.id}
                                preserveDraft={Boolean(draft)}
                                draftBody={
                                  local.current.get(page.id)?.markdown ??
                                  (draftRules === undefined
                                    ? undefined
                                    : boardRulesContent(draftRules))
                                }
                                snapshot={local.current.get(page.id)}
                                locked={false}
                                onChange={(value) => update(page.id, value)}
                                onNotice={notice}
                                onImageInsertionChange={noImageControl}
                                onCompositionChange={(value) =>
                                  value
                                    ? pauseAutoSave(project.id, doc.id)
                                    : resumeAutoSave(project.id, doc.id)
                                }
                              />
                            )}
                          </section>
                        )}
                      </div>
                    </section>
                  );
                })}
              </div>
            </section>
          ))}
        </section>
      ))}
      {error && (
        <button
          className="whiteboard-error"
          type="button"
          onClick={() => void edits.flush(project.id, doc.id).catch(() => {})}
        >
          {error} 重试
        </button>
      )}
    </div>
  );
}

export default function Whiteboard() {
  const [initial] = useState(readBoardView);
  const [link] = useState(canvasLink);
  const sameLink =
    !link ||
    (initial.project === link.projectId &&
      initial.document === link.documentId);
  const prefs = useRef<BoardView>(
    sameLink ? initial : { open: false, search: false, query: '' },
  );
  const [workspace, setWorkspace] = useState<Workspace>();
  const [selection, select] = useState(() => ({
    project: link?.projectId ?? initial.project,
    document: link?.documentId ?? initial.document,
  }));
  const [open, setOpen] = useState(prefs.current.open);
  const openRef = useRef(open);
  openRef.current = open;
  const [search, setSearch] = useState(prefs.current.search);
  const [query, setQuery] = useState(prefs.current.query);
  const [notice, setNotice] = useState('');
  const [problem, setProblem] = useState('');
  const [stale, setStale] = useState(false);
  const [unresolved, setUnresolved] = useState(false);
  const [copied, setCopied] = useState(false);
  const [pushing, setPushing] = useState(false);
  const tabId = useRef(whiteboardTabId());
  const refreshButton = useRef<HTMLButtonElement>(null);
  const viewport = useRef<HTMLElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const zoomInput = useRef<HTMLInputElement>(null);
  const camera = useRef<ReturnType<typeof mountCamera>>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const projectList = useRef<HTMLUListElement>(null);
  const documentList = useRef<HTMLUListElement>(null);
  const panelToggle = useRef<HTMLButtonElement>(null);
  const searchToggle = useRef<HTMLButtonElement>(null);
  const readOnly = workspace?.readOnly === true;
  const project =
    workspace?.projects.find((item) => item.id === selection.project) ??
    workspace?.projects[0];
  const docs = project?.documents ?? [];
  const doc =
    docs.find((item) => item.id === selection.document) ??
    docs.find((item) => item.category === '需求文档') ??
    docs[0];
  const key = documentEditKey(project?.id, doc?.id);

  const persist = useCallback((change: Partial<BoardView>) => {
    prefs.current = { ...prefs.current, ...change };
    writeBoardView(prefs.current);
  }, []);
  function load(signal?: AbortSignal) {
    setProblem('');
    void fetch('/api/workspace', signal ? { signal } : {})
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const next = (await response.json()) as Workspace;
        if (signal?.aborted || !Array.isArray(next.projects)) return;
        setWorkspace(next);
        if (
          link &&
          !next.projects.some(
            (item) =>
              item.id === link.projectId &&
              item.documents.some((entry) => entry.id === link.documentId),
          )
        )
          setUnresolved(true);
      })
      .catch(() => {
        if (!signal?.aborted) setProblem('工作台连接失败');
      });
  }
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    const abort = new AbortController();
    loadRef.current(abort.signal);
    return () => abort.abort();
  }, []);
  // Read-only pages wait for the editor to push an update instead of polling.
  useEffect(() => {
    const known = workspace?.version;
    if (!readOnly || !known) return;
    let cancelled = false;
    let seenPush: number | undefined;
    const source = new EventSource(
      `/api/events?page=${encodeURIComponent(tabId.current)}`,
    );
    source.onmessage = (event) => {
      if (cancelled) return;
      try {
        const next = JSON.parse(event.data) as {
          version?: string;
          push?: number;
        };
        const push = next.push ?? 0;
        if (seenPush === undefined) {
          // First frame marks where this page starts listening; a version that
          // already moved while we were disconnected still needs a refresh.
          seenPush = push;
          if (next.version && next.version !== known) setStale(true);
          return;
        }
        if (push > seenPush || (next.version && next.version !== known)) {
          seenPush = push;
          setStale(true);
        }
      } catch {
        /* Ignore malformed frames; the next push or reconnect repeats it. */
      }
    };
    return () => {
      cancelled = true;
      source.close();
    };
  }, [readOnly, workspace?.version]);
  useEffect(() => {
    if (stale) refreshButton.current?.focus();
  }, [stale]);
  useEffect(() => {
    if (!notice && !copied) return;
    const timer = window.setTimeout(() => {
      setNotice('');
      setCopied(false);
    }, 2800);
    return () => window.clearTimeout(timer);
  }, [notice, copied]);
  useLayoutEffect(() => {
    if (!key || !viewport.current || !world.current || !zoomInput.current)
      return;
    const matching =
      `${prefs.current.project}/${prefs.current.document}` === key;
    const restore = matching ? prefs.current.camera : undefined;
    const worldElement = world.current;
    let touched = false;
    let fitted = false;
    const handles = mountCamera(
      viewport.current,
      world.current,
      zoomInput.current,
      restore,
      (value) => {
        touched = true;
        if (`${prefs.current.project}/${prefs.current.document}` === key)
          persist({ camera: value });
      },
    );
    camera.current = handles;
    // A first visit fits the board; a refresh or saved visit keeps its position.
    const fitOnce = () => {
      if (restore || touched || fitted) return;
      if (!worldElement.offsetWidth || !worldElement.offsetHeight) return;
      fitted = true;
      handles.fit(openRef.current ? 264 : 0);
    };
    if (!restore) {
      requestAnimationFrame(() => requestAnimationFrame(fitOnce));
      worldElement.addEventListener('load', fitOnce, true);
    }
    return () => {
      worldElement.removeEventListener('load', fitOnce, true);
      handles.dispose();
      camera.current = null;
    };
  }, [key, persist]);
  const directoryReady = Boolean(workspace);
  useLayoutEffect(() => {
    if (!open || !directoryReady) return;
    if (projectList.current)
      projectList.current.scrollTop = prefs.current.projectsTop ?? 0;
    if (documentList.current)
      documentList.current.scrollTop = prefs.current.documentsTop ?? 0;
  }, [open, directoryReady]);
  useEffect(() => {
    if (!project || !doc || unresolved) return;
    const path = canvasPath(project.id, doc.id);
    if (location.pathname !== path) {
      try {
        history.replaceState(history.state, '', path);
      } catch {
        /* The selected requirement remains open if history is throttled. */
      }
    }
    persist({ project: project.id, document: doc.id });
  }, [project, doc, unresolved, persist]);
  async function renameProject(projectId: string, name: string) {
    const next = await request(
      `/api/projects/${encodeURIComponent(projectId)}`,
      {
        method: 'PUT',
        body: { name },
      },
    );
    setWorkspace(next);
  }
  function applySavedDocument(projectId: string, docId: string, updated: Doc) {
    setWorkspace(
      (current) =>
        current && {
          ...current,
          projects: current.projects.map((item) =>
            item.id === projectId
              ? {
                  ...item,
                  documents: item.documents.map((entry) =>
                    entry.id === docId ? updated : entry,
                  ),
                }
              : item,
          ),
        },
    );
  }
  async function renameDocument(projectId: string, target: Doc, title: string) {
    if (readOnly) return;
    const next = title.trim();
    if (!next) throw new Error('请输入需求名称');
    // The open requirement saves through its edit queue, so unsaved body
    // changes are included and a mirrored `#` heading is renamed with it.
    if (doc && target.id === doc.id && project?.id === projectId) {
      await edits.updateMetadata(projectId, doc, { title: next });
      return;
    }
    const saved = await request<Workspace>(apiDocument(projectId, target.id), {
      method: 'PUT',
      body: {
        title: next,
        body: target.body,
        revision: target.revision,
      },
    });
    const updated = saved.projects
      .find((entry) => entry.id === projectId)
      ?.documents.find((entry) => entry.id === target.id);
    if (!updated) throw new Error('未找到已保存的需求');
    applySavedDocument(projectId, target.id, updated);
  }

  const edits = useDocumentEdits(async (projectId, docId, draft) => {
    const next = await request(apiDocument(projectId, docId), {
      method: 'PUT',
      body: draft,
    });
    const updated = next.projects
      .find((entry) => entry.id === projectId)
      ?.documents.find((entry) => entry.id === docId);
    if (!updated) throw new Error('未找到已保存的需求');
    applySavedDocument(projectId, docId, updated);
    return updated;
  });

  function navigate(target: Project, nextDoc?: Doc) {
    const fallback =
      target.documents.find((item) => item.category === '需求文档') ??
      target.documents[0];
    const next = nextDoc ?? fallback;
    if (!unresolved && project?.id === target.id && doc?.id === next?.id)
      return;
    const {
      camera: _camera,
      surface: _surface,
      state: _state,
      document: _document,
      ...rest
    } = prefs.current;
    prefs.current = rest;
    persist({ project: target.id, ...(next ? { document: next.id } : {}) });
    setUnresolved(false);
    select({ project: target.id, document: next?.id });
    if (next)
      history.replaceState(history.state, '', canvasPath(target.id, next.id));
    else history.replaceState(history.state, '', '/canvas');
    if (!nextDoc) {
      setQuery('');
      persist({ query: '', documentsTop: 0 });
      if (documentList.current) documentList.current.scrollTop = 0;
    }
  }
  function toggleDrawer() {
    setOpen(!open);
    persist({ open: !open });
  }
  const changeSearch = useCallback(
    (value: boolean) => {
      setSearch(value);
      setQuery('');
      persist({ search: value, query: '', documentsTop: 0 });
      if (documentList.current) documentList.current.scrollTop = 0;
      if (value) requestAnimationFrame(() => searchInput.current?.focus());
      else requestAnimationFrame(() => searchToggle.current?.focus());
    },
    [persist],
  );
  useEffect(() => {
    if (!search) return;
    function onPointerDown(event: PointerEvent) {
      if (!(event.target instanceof Element)) return;
      if (event.target.closest('.whiteboard-search, .whiteboard-search-list'))
        return;
      changeSearch(false);
    }
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => window.removeEventListener('pointerdown', onPointerDown, true);
  }, [search, changeSearch]);
  async function share() {
    if (!project || !doc || unresolved) return;
    if (isLoopbackHost() && !workspace?.lanOrigins?.length) {
      setNotice('未检测到局域网地址');
      return;
    }
    const url = `${shareOrigin(workspace?.lanOrigins)}${canvasPath(project.id, doc.id)}`;
    if (await copyText(url)) setCopied(true);
    else setNotice(url);
  }
  async function publish() {
    if (!project || !doc || unresolved || pushing) return;
    setPushing(true);
    try {
      await edits.flush(project.id, doc.id);
      const result = await request<{ version: string; readers: number }>(
        '/api/publish',
        { method: 'POST', body: {} },
      );
      setNotice(
        result.readers
          ? `已推送到 ${result.readers} 个只读页面`
          : '已推送更新；当前没有打开的只读页面',
      );
    } catch (error) {
      setNotice(showError(error));
    } finally {
      setPushing(false);
    }
  }

  return (
    <div className="whiteboard">
      <a className="whiteboard-skip" href="#canvas-main">
        跳到需求白板
      </a>
      <nav
        className="whiteboard-library"
        data-open={open}
        aria-label="项目与需求"
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
          if (search) changeSearch(false);
          else if (open) {
            toggleDrawer();
            panelToggle.current?.focus();
          }
        }}
      >
        <div className="whiteboard-brand">
          <Layers3 size={17} aria-hidden="true" />
          <strong translate="no">PM Copilot</strong>
          <IconButton
            ref={panelToggle}
            label={open ? '收起' : '展开'}
            aria-expanded={open}
            aria-controls="canvas-library"
            onClick={toggleDrawer}
          >
            <PanelLeft size={16} aria-hidden="true" />
          </IconButton>
        </div>
        <div
          id="canvas-library"
          className="whiteboard-library-content"
          hidden={!open}
        >
          <section>
            <h2>项目</h2>
            <ul
              ref={projectList}
              onScroll={(event) =>
                persist({ projectsTop: event.currentTarget.scrollTop })
              }
            >
              {workspace?.projects.map((item) => (
                <RenameRow
                  key={item.id}
                  icon={<Folder size={15} aria-hidden="true" />}
                  label="项目"
                  display={item.name}
                  editValue={item.name}
                  pressed={item.id === project?.id}
                  readOnly={readOnly}
                  onOpen={() => navigate(item)}
                  onRename={(value) => renameProject(item.id, value)}
                />
              ))}
            </ul>
          </section>
          <section>
            {search ? (
              <div className="whiteboard-search-row">
                <label className="whiteboard-search">
                  <Search size={15} aria-hidden="true" />
                  <input
                    ref={searchInput}
                    type="search"
                    aria-label="搜索需求"
                    autoComplete="off"
                    placeholder="搜索需求"
                    value={query}
                    onChange={(event) => {
                      const value = event.currentTarget.value;
                      setQuery(value);
                      persist({ query: value, documentsTop: 0 });
                      if (documentList.current)
                        documentList.current.scrollTop = 0;
                    }}
                  />
                </label>
              </div>
            ) : (
              <div className="whiteboard-section-head">
                <h2>需求</h2>
                <IconButton
                  ref={searchToggle}
                  label="搜索需求"
                  onClick={() => changeSearch(true)}
                >
                  <Search size={17} aria-hidden="true" />
                </IconButton>
              </div>
            )}
            <ul
              ref={documentList}
              className={search ? 'whiteboard-search-list' : undefined}
              aria-label={search ? '搜索结果' : '需求'}
              onScroll={(event) =>
                persist({ documentsTop: event.currentTarget.scrollTop })
              }
            >
              {project &&
                (!search || query.trim()) &&
                newestDocumentsFirst(docs)
                  .filter(
                    (item) =>
                      !search ||
                      item.title
                        .toLowerCase()
                        .includes(query.trim().toLowerCase()),
                  )
                  .map((item) => (
                    <RenameRow
                      key={item.id}
                      icon={<FileText size={15} aria-hidden="true" />}
                      label="需求"
                      display={
                        <>
                          {item.title}
                          {formatDocumentTime(item.updatedAt) &&
                            `——${formatDocumentTime(item.updatedAt)}`}
                        </>
                      }
                      editValue={item.title}
                      current={item.id === doc?.id && !unresolved}
                      readOnly={readOnly}
                      onOpen={() => {
                        navigate(project, item);
                        if (search) changeSearch(false);
                      }}
                      onRename={(value) =>
                        renameDocument(project.id, item, value)
                      }
                    />
                  ))}
              {search &&
                query.trim() &&
                !docs.some((item) =>
                  item.title.toLowerCase().includes(query.trim().toLowerCase()),
                ) && (
                  <li className="whiteboard-empty" role="status">
                    无匹配需求
                  </li>
                )}
            </ul>
          </section>
        </div>
      </nav>
      <div className="whiteboard-actions">
        <a
          className="whiteboard-skill"
          href="/api/skill.zip"
          download
          aria-label="下载 Skill"
        >
          <Download size={15} aria-hidden="true" />
          下载 Skill
        </a>
        {doc && !unresolved && !readOnly && (
          <button
            type="button"
            className="whiteboard-publish"
            disabled={pushing}
            title="把当前需求推送给已打开的只读页面"
            onClick={() => void publish()}
          >
            <Send size={15} aria-hidden="true" />
            推送更新
          </button>
        )}
        {doc && !unresolved && (
          <button
            type="button"
            className="whiteboard-share"
            onClick={() => void share()}
          >
            {copied ? (
              <Check size={16} aria-hidden="true" />
            ) : (
              <Link size={16} aria-hidden="true" />
            )}
            {copied ? '已复制' : '分享'}
          </button>
        )}
      </div>
      <main
        id="canvas-main"
        className="whiteboard-viewport"
        ref={viewport}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: The canvas responds to arrow keys and fit shortcut.
        tabIndex={0}
        aria-label="需求白板"
      >
        <div className="whiteboard-world" ref={world}>
          {project && doc && !unresolved && (
            <>
              <EditableHeading
                as="h1"
                className="whiteboard-doc-heading"
                text={doc.title}
                suffix={
                  formatDocumentTime(doc.updatedAt)
                    ? `——${formatDocumentTime(doc.updatedAt)}`
                    : undefined
                }
                label="需求名称"
                readOnly={readOnly}
                onRename={(value) => renameDocument(project.id, doc, value)}
                onInvalid={setNotice}
              />
              <RequirementPages
                key={key}
                doc={doc}
                project={project}
                readOnly={readOnly}
                edits={edits}
                notice={setNotice}
              />
            </>
          )}
          {unresolved && <h1>需求不存在</h1>}
          {workspace && !doc && !unresolved && <h1>暂无需求</h1>}
        </div>
      </main>
      <fieldset className="whiteboard-zoom" aria-label="白板视图">
        <IconButton label="缩小" onClick={() => camera.current?.step(-1)}>
          <Minus size={16} aria-hidden="true" />
        </IconButton>
        <label className="whiteboard-zoom-value">
          <input
            ref={zoomInput}
            aria-label="白板缩放比例"
            inputMode="decimal"
            defaultValue="100"
            autoComplete="off"
            onFocus={(event) => event.currentTarget.select()}
            onBlur={() => camera.current?.apply()}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur();
              if (event.key === 'Escape') {
                camera.current?.cancelInput();
                event.currentTarget.blur();
              }
            }}
          />
          %
        </label>
        <IconButton label="放大" onClick={() => camera.current?.step(1)}>
          <Plus size={16} aria-hidden="true" />
        </IconButton>
        <IconButton
          label="适应全板"
          onClick={() => camera.current?.fit(open ? 264 : 0)}
        >
          <Maximize size={16} aria-hidden="true" />
        </IconButton>
      </fieldset>
      {problem && (
        <button
          type="button"
          className="whiteboard-error whiteboard-notice"
          onClick={() => load()}
        >
          {problem} <RefreshCw size={15} aria-hidden="true" />
        </button>
      )}
      {notice && (
        <div className="whiteboard-notice" role="status">
          {notice}
        </div>
      )}
      {stale && (
        <div
          className="whiteboard-update"
          role="dialog"
          aria-modal="true"
          aria-labelledby="whiteboard-update-title"
          aria-describedby="whiteboard-update-body"
        >
          <div className="whiteboard-update-card">
            <h2 id="whiteboard-update-title">需求有更新</h2>
            <p id="whiteboard-update-body">
              产品经理已更新内容，刷新后查看最新版本。
            </p>
            <button
              ref={refreshButton}
              type="button"
              onClick={() => location.reload()}
            >
              立即刷新
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
