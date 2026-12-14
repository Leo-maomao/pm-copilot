import type {
  Conversation,
  Doc,
  Project,
  Workspace,
} from '@pm-copilot/workbench-domain';
import { projectCategories } from '@pm-copilot/workbench-domain';
import {
  AppWindow,
  Check,
  FileText,
  FolderOpen,
  Layers3,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightOpen,
  RefreshCw,
  Settings,
  X,
} from 'lucide-react';
import {
  type CSSProperties,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { type ChatInput, ChatPane } from './chat-pane';
import { Divider, IconButton } from './controls';
import { type DialogMode, WorkspaceDialog } from './dialogs';
import {
  DocumentPane,
  type DocumentPaneHandle,
  type Jump,
  useDocumentEdits,
} from './document-pane';
import {
  HtmlPrototypePane,
  type PreviewSnapshot,
  PrototypePane,
} from './prototype';
import { Sidebar } from './sidebar';
import {
  apiConversation,
  apiDocument,
  apiProject,
  canCollapsePanel,
  getProjectView,
  type Layout,
  loadPreferences,
  loadReadPositions,
  type Panel,
  type ProjectView,
  request,
  savePreferences,
  saveReadPositions,
  showError,
} from './state';

const emptyInput: ChatInput = { text: '' };
const disabledConnections = { agent: false, feishu: false, git: false };
const panelNames = {
  files: '项目',
  document: '文档',
  chat: '会话',
  prototype: '原型',
};
const panelIcons = {
  files: FolderOpen,
  document: FileText,
  chat: MessageSquare,
  prototype: AppWindow,
};
const panels = Object.keys(panelNames) as Panel[];
const minRailWidth = 176;

type ManagementDialog =
  | { mode: 'edit-project' | 'delete-project'; project: Project }
  | { mode: 'delete-document'; project: Project; doc: Doc }
  | {
      mode: 'delete-conversation';
      project: Project;
      conversation: Conversation;
    };

export function App() {
  const [workspace, setWorkspace] = useState<Workspace>();
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState('');
  const [preferences, setPreferences] = useState(loadPreferences);
  const [focus, setFocus] = useState<Panel | null>(null);
  const [mobilePanel, setMobilePanel] = useState<Panel>(() =>
    !preferences.layout.hidden.document
      ? 'document'
      : (panels.find((panel) => !preferences.layout.hidden[panel]) ??
        'document'),
  );
  const [dialog, setDialog] = useState<
    Exclude<DialogMode, ManagementDialog['mode']> | ManagementDialog | null
  >(null);
  const [imageInsertionAvailable, setImageInsertionAvailable] = useState(false);
  const [newDocumentKey, setNewDocumentKey] = useState<string>();
  const [composerFocus, setComposerFocus] = useState(0);
  const [chatOpen, setChatOpen] = useState(false);
  const [jump, setJump] = useState<Jump>();
  const [drafts, setDrafts] = useState<Record<string, ChatInput>>({});
  const [sendErrors, setSendErrors] = useState<Record<string, string>>({});
  const [sending, setSending] = useState<Record<string, boolean>>({});
  const [viewport, setViewport] = useState(() => window.innerWidth);
  const latestRequest = useRef(0);
  const mutations = useRef(0);
  const projectSelection = useRef<string | undefined>(undefined);
  const creatingConversation = useRef(new Set<string>());
  const creatingDocument = useRef(new Set<string>());
  const filesToggle = useRef<HTMLButtonElement>(null);
  const documentPane = useRef<DocumentPaneHandle>(null);
  const layoutControls = useRef<
    Partial<Record<Panel, HTMLButtonElement | null>>
  >({});
  const [positions] = useState(loadReadPositions);
  const edits = useDocumentEdits(async (projectId, documentId, draft) => {
    const result = await mutate(
      apiDocument(projectId, documentId),
      draft,
      'PUT',
    );
    const saved = result.projects
      .find((project) => project.id === projectId)
      ?.documents.find((document) => document.id === documentId);
    if (!saved) throw new Error('未找到已保存的文档');
    return saved;
  });
  const management = typeof dialog === 'object' ? dialog : null;
  const dialogMode =
    management?.mode ?? (typeof dialog === 'string' ? dialog : null);

  const project =
    workspace?.projects.find((item) => item.id === preferences.lastProjectId) ??
    workspace?.projects.find((item) => item.id === 'shop') ??
    workspace?.projects[0];
  const projectId = project?.id;
  const view = getProjectView(preferences, projectId);
  const doc =
    project?.documents.find((item) => item.id === view.documentId) ??
    project?.documents.find((item) => item.id === 'refund') ??
    project?.documents.find((item) => item.category === '需求文档') ??
    project?.documents[0];
  const docId = doc?.id;
  const docCategory = doc?.category;
  const activeEditorView =
    projectId && docId ? edits.views[`${projectId}/${docId}`] : undefined;
  const publicationSaveStatus: 'saved' | 'pending' | 'saving' | 'error' =
    activeEditorView?.operation === 'save'
      ? 'saving'
      : activeEditorView?.error
        ? 'error'
        : activeEditorView?.draft
          ? 'pending'
          : 'saved';
  const documentTitles = Object.fromEntries(
    (project?.documents ?? []).flatMap((document) => {
      const title =
        edits.views[`${projectId}/${document.id}`]?.draft?.title.trim();
      return title ? [[document.id, title]] : [];
    }),
  );
  const chat =
    project?.conversations.find((item) => item.id === view.conversationId) ??
    project?.conversations[0];
  const chatKey = chat?.id ?? projectId ?? '';
  const input = drafts[chatKey] ?? emptyInput;
  const models = workspace?.models?.available ?? [];
  const selectedModel = models.includes(input.model ?? '')
    ? (input.model ?? '')
    : (workspace?.models?.default ?? '');
  const anyRunning = Boolean(
    workspace?.projects.some((item) =>
      item.conversations.some((item) => item.status === 'running'),
    ),
  );
  const mobile = viewport <= 760;
  const connections = workspace?.connections ?? disabledConnections;
  const demo = Boolean(project && isDemo(project));
  const layout = preferences.layout;
  const leftMax = Math.max(minRailWidth, Math.min(350, viewport - 670));
  const left = layout.hidden.files
    ? 0
    : Math.max(minRailWidth, Math.min(layout.left, leftMax));
  const rightMax = Math.max(
    296,
    Math.min(620, viewport - left - 376, Math.round(viewport * 0.4)),
  );
  const right = layout.hidden.prototype
    ? 0
    : Math.max(296, Math.min(layout.right, rightMax));

  const refresh = useCallback(async () => {
    const seq = ++latestRequest.current;
    try {
      const result = await request('/api/workspace');
      if (seq === latestRequest.current && mutations.current === 0) {
        setWorkspace(result);
        setProblem('');
      }
    } catch (error) {
      if (seq === latestRequest.current) setProblem(showError(error));
    }
  }, []);

  const mutate = useCallback(
    async (
      path: string,
      body: unknown,
      method: 'POST' | 'PUT' | 'DELETE' = 'POST',
    ) => {
      ++latestRequest.current;
      mutations.current += 1;
      try {
        const result = await request(path, { method, body });
        setWorkspace(result);
        setProblem('');
        return result;
      } finally {
        mutations.current -= 1;
        if (mutations.current === 0) void refresh();
      }
    },
    [refresh],
  );

  useEffect(() => {
    void refresh();
  }, [refresh]);
  useEffect(() => {
    savePreferences(preferences);
  }, [preferences]);
  useEffect(() => {
    if (!projectId || !docId || !docCategory) return;
    setPreferences((previous) => {
      const current = getProjectView(previous, projectId);
      const categoryOpen = current.folderVisibility[docCategory];
      if (current.documentId === docId && categoryOpen !== undefined)
        return previous;
      return {
        ...previous,
        projects: {
          ...previous.projects,
          [projectId]: {
            ...current,
            documentId: docId,
            folderVisibility:
              categoryOpen !== undefined
                ? current.folderVisibility
                : { ...current.folderVisibility, [docCategory]: true },
          },
        },
      };
    });
  }, [projectId, docId, docCategory]);
  useEffect(() => {
    function resize() {
      setViewport(window.innerWidth);
    }
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  useEffect(() => {
    if (!anyRunning) return;
    const timer = window.setInterval(() => {
      if (mutations.current === 0) void refresh();
    }, 900);
    return () => window.clearInterval(timer);
  }, [anyRunning, refresh]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 4200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  function changeView(change: Partial<ProjectView>, target = projectId) {
    if (!target) return;
    setPreferences((previous) => ({
      ...previous,
      projects: {
        ...previous.projects,
        [target]: { ...getProjectView(previous, target), ...change },
      },
    }));
  }

  function changeLayout(change: Partial<Layout>) {
    setPreferences((previous) => ({
      ...previous,
      layout: { ...previous.layout, ...change },
    }));
  }

  function showPanel(panel: Panel) {
    setMobilePanel(panel);
    setPreferences((previous) =>
      previous.layout.hidden[panel]
        ? {
            ...previous,
            layout: {
              ...previous.layout,
              hidden: { ...previous.layout.hidden, [panel]: false },
            },
          }
        : previous,
    );
    setFocus((previous) => (previous === panel ? previous : null));
  }

  function expand(panel: Panel) {
    showPanel(panel);
    requestAnimationFrame(() => {
      if (panel === 'files') {
        filesToggle.current?.focus();
        return;
      }
      document
        .querySelector<HTMLButtonElement>(`#panel-${panel} .pane-header button`)
        ?.focus();
    });
  }

  function collapse(panel: Panel, fromPane = false) {
    const hidden = !layout.hidden[panel];
    if (hidden && !canCollapsePanel(layout, panel)) return;
    changeLayout({ hidden: { ...layout.hidden, [panel]: hidden } });
    if (focus === panel) setFocus(null);
    if (fromPane && !mobile) {
      requestAnimationFrame(() => layoutControls.current[panel]?.focus());
    }
    if (mobile && mobilePanel === panel) {
      setMobilePanel(
        panels.find((item) => item !== panel && !layout.hidden[item]) ??
          'document',
      );
    }
  }

  function openDocument(
    id: string,
    section?: string | undefined,
    explicit = false,
  ) {
    const category = project?.documents.find(
      (entry) => entry.id === id,
    )?.category;
    changeView({
      documentId: id,
      ...(category
        ? { folderVisibility: { ...view.folderVisibility, [category]: true } }
        : {}),
    });
    setJump(explicit ? { token: Date.now(), section } : undefined);
    showPanel('document');
    setChatOpen(false);
  }

  function openProject(id: string) {
    projectSelection.current = id;
    setPreferences((previous) => ({ ...previous, lastProjectId: id }));
    setJump(undefined);
    setChatOpen(false);
  }

  function manageProject(id: string, mode: 'edit-project' | 'delete-project') {
    const target = workspace?.projects.find((item) => item.id === id);
    if (target) setDialog({ mode, project: target });
  }

  function confirmDocumentDeletion(id: string) {
    const target = project?.documents.find((item) => item.id === id);
    if (project && target) {
      setDialog({
        mode: 'delete-document',
        project,
        doc: { ...target, title: documentTitles[id] ?? target.title },
      });
    }
  }

  function confirmConversationDeletion(id: string) {
    const target = project?.conversations.find((item) => item.id === id);
    if (project && target)
      setDialog({ mode: 'delete-conversation', project, conversation: target });
  }

  async function renameDocument(id: string, title: string) {
    if (!project || !projectId) throw new Error('未找到项目');
    const target = project.documents.find((item) => item.id === id);
    if (!target) throw new Error('未找到文档');
    const trimmed = title.trim();
    if (!trimmed) throw new Error('请输入文档名称');
    await edits.updateMetadata(projectId, target, { title: trimmed });
  }

  async function moveDocument(id: string, category: Doc['category']) {
    if (!project || !projectId) throw new Error('未找到项目');
    const target = project.documents.find((item) => item.id === id);
    if (!target) throw new Error('未找到文档');
    if (target.category === category) return;
    await edits.updateMetadata(projectId, target, { category });
    changeView({
      folderVisibility: { ...view.folderVisibility, [category]: true },
    });
    setNotice(`已移动到「${category}」`);
  }

  async function renameCategory(from: string, to: string) {
    if (!projectId) throw new Error('未找到项目');
    await mutate(`${apiProject(projectId)}/categories`, { from, to }, 'PUT');
    const folderVisibility = { ...view.folderVisibility };
    const expanded = folderVisibility[from] ?? true;
    delete folderVisibility[from];
    folderVisibility[to] = expanded;
    changeView({ folderVisibility });
    setNotice(`目录已重命名为「${to}」`);
  }

  async function deleteCategory(name: string) {
    if (!projectId) throw new Error('未找到项目');
    await mutate(`${apiProject(projectId)}/categories`, { name }, 'DELETE');
    const folderVisibility = { ...view.folderVisibility };
    delete folderVisibility[name];
    changeView({ folderVisibility });
    setNotice(`已删除目录「${name}」`);
  }

  async function capturePreview(snapshotPromise: Promise<PreviewSnapshot>) {
    if (!projectId || !doc) throw new Error('请先打开要插入配图的文档');
    const insertion = documentPane.current?.prepareImageInsertion();
    if (!insertion)
      throw new Error('当前文档无法插入图片，请先打开可编辑的正文');
    try {
      const snapshot = await snapshotPromise;
      const result = await request<{ path: string }>(
        `${apiProject(projectId)}/captures`,
        {
          method: 'POST',
          body: {
            surfaceId: snapshot.surfaceId,
            prototypeRevision: snapshot.prototypeRevision,
            pageId: snapshot.pageId,
            state: snapshot.state,
            transient: {
              width: snapshot.width,
              height: snapshot.height,
              scrollX: snapshot.scrollX,
              scrollY: snapshot.scrollY,
              tableX: snapshot.tableX,
              navX: snapshot.navX,
              fields: snapshot.fields,
              clicked: snapshot.clicked,
              lastClicked: snapshot.lastClicked,
              clip: snapshot.clip,
            },
          },
        },
      );
      if (!insertion.insert(result.path, `${snapshot.title} · 原型截图`))
        throw new Error('截图已生成，但当前光标无法插入正文');
      setNotice('当前原型画面已插入文档，可继续编辑或撤销');
    } catch (error) {
      insertion.cancel();
      throw error;
    }
  }

  function clearDocumentViews(matches: (key: string) => boolean) {
    edits.clear(matches);
    for (const key of positions.keys()) if (matches(key)) positions.delete(key);
    saveReadPositions(positions);
  }

  async function deleteItem() {
    if (!management) return;
    const target = management.project;
    if (management.mode === 'delete-document') {
      const { id, revision } = management.doc;
      await mutate(apiDocument(target.id, id), { revision }, 'DELETE');
      clearDocumentViews((key) => key === `${target.id}/${id}`);
      if (target.id === projectId && id === docId) setJump(undefined);
      setPreferences((previous) => {
        const view = getProjectView(previous, target.id);
        if (view.documentId !== id) return previous;
        return {
          ...previous,
          projects: {
            ...previous.projects,
            [target.id]: { ...view, documentId: undefined },
          },
        };
      });
      const chatIds = [
        target.id,
        ...target.conversations.map((chat) => chat.id),
      ];
      setDrafts((previous) => {
        const next = { ...previous };
        for (const key of chatIds) {
          const draft = next[key];
          if (draft?.documentId === id)
            next[key] = { ...draft, documentId: undefined };
        }
        return next;
      });
      setNotice('文档已删除');
    } else if (management.mode === 'delete-project') {
      const next = await mutate(apiProject(target.id), undefined, 'DELETE');
      clearDocumentViews((key) => key.startsWith(`${target.id}/`));
      const chatIds = new Set([
        target.id,
        ...target.conversations.map((chat) => chat.id),
      ]);
      setDrafts((previous) =>
        Object.fromEntries(
          Object.entries(previous).filter(([key]) => !chatIds.has(key)),
        ),
      );
      if (target.id === projectId) setJump(undefined);
      if (projectSelection.current === target.id)
        projectSelection.current = undefined;
      setPreferences((previous) => {
        const projects = { ...previous.projects };
        delete projects[target.id];
        const fallback =
          next.projects.find((item) => item.id === 'shop') ?? next.projects[0];
        return {
          ...previous,
          projects,
          lastProjectId:
            previous.lastProjectId === target.id
              ? fallback?.id
              : previous.lastProjectId,
        };
      });
      setNotice('项目已删除');
    } else if (management.mode === 'delete-conversation') {
      const chatId = management.conversation.id;
      await mutate(apiConversation(target.id, chatId), undefined, 'DELETE');
      setDrafts((previous) => {
        const next = { ...previous };
        delete next[chatId];
        return next;
      });
      setSendErrors((previous) => {
        const next = { ...previous };
        delete next[chatId];
        return next;
      });
      setPreferences((previous) => {
        const view = getProjectView(previous, target.id);
        if (view.conversationId !== chatId) return previous;
        return {
          ...previous,
          projects: {
            ...previous.projects,
            [target.id]: { ...view, conversationId: undefined },
          },
        };
      });
      if (chatOpen) setChatOpen(false);
      setNotice('会话已删除');
    }
  }

  function setInput(update: Partial<ChatInput>) {
    setDrafts((previous) => ({
      ...previous,
      [chatKey]: { ...(previous[chatKey] ?? emptyInput), ...update },
    }));
    if (sendErrors[chatKey])
      setSendErrors((previous) => ({ ...previous, [chatKey]: '' }));
  }

  async function newConversation(
    target?: string | undefined,
    documentId?: string | undefined,
    projectBefore = project,
  ) {
    if (!target) return undefined;
    const before = new Set(projectBefore?.conversations.map((item) => item.id));
    const result = await mutate(
      `${apiProject(target)}/conversations`,
      documentId ? { documentId } : {},
    );
    const created = result.projects
      .find((item) => item.id === target)
      ?.conversations.find((item) => !before.has(item.id));
    if (created) changeView({ conversationId: created.id }, target);
    return created;
  }

  async function sendMessage() {
    const text = input.text.trim();
    if (!projectId || !text || sending[chatKey]) return;
    setSending((previous) => ({ ...previous, [chatKey]: true }));
    setSendErrors((previous) => ({ ...previous, [chatKey]: '' }));
    let destination = chat?.id;
    try {
      if (!destination) {
        destination = (await newConversation(projectId, undefined, project))
          ?.id;
        if (destination) {
          const createdKey = destination;
          setSending((previous) => ({ ...previous, [createdKey]: true }));
        }
      }
      if (!destination) throw new Error('无法创建会话。');
      await mutate(`${apiConversation(projectId, destination)}/messages`, {
        ...input,
        model:
          chat?.status === 'running' ? undefined : selectedModel || undefined,
        text,
      });
      const deliveredKey = destination;
      setDrafts((previous) => {
        if (previous[chatKey] !== input) return previous;
        if (chatKey !== deliveredKey && previous[deliveredKey])
          return { ...previous, [chatKey]: { text: '', model: selectedModel } };
        return {
          ...previous,
          [chatKey]: { text: '', model: selectedModel },
          [deliveredKey]: { text: '', model: selectedModel },
        };
      });
    } catch (error) {
      const failedKey = destination ?? chatKey;
      setDrafts((previous) =>
        previous[failedKey] ? previous : { ...previous, [failedKey]: input },
      );
      setSendErrors((previous) => ({
        ...previous,
        [failedKey]: showError(error),
      }));
    } finally {
      const finishedKey = destination ?? chatKey;
      setSending((previous) => ({
        ...previous,
        [chatKey]: false,
        [finishedKey]: false,
      }));
    }
  }

  async function createConversation(
    documentId?: string | undefined,
    text?: string,
  ) {
    if (!projectId || creatingConversation.current.has(projectId)) return;
    creatingConversation.current.add(projectId);
    projectSelection.current = projectId;
    try {
      const created = await newConversation(projectId, documentId);
      if (!created) return;
      if (text)
        setDrafts((previous) => ({
          ...previous,
          [created.id]: { text, documentId },
        }));
      if (projectSelection.current === projectId) {
        showPanel('document');
        setChatOpen(true);
        setComposerFocus((previous) => previous + 1);
      }
    } catch (error) {
      setNotice(showError(error));
    } finally {
      creatingConversation.current.delete(projectId);
    }
  }

  async function createDocument() {
    if (!project || creatingDocument.current.has(project.id)) return;
    const targetId = project.id;
    const prior = new Set(project.documents.map((item) => item.id));
    creatingDocument.current.add(targetId);
    projectSelection.current = targetId;
    try {
      const availableCategories = projectCategories(project);
      const category = availableCategories.includes('需求文档')
        ? '需求文档'
        : (availableCategories[0] ?? '需求文档');
      const next = await mutate(`${apiProject(targetId)}/documents`, {
        title: '未命名文档',
        category,
      });
      const created = next.projects
        .find((item) => item.id === targetId)
        ?.documents.find((item) => !prior.has(item.id));
      if (created) {
        changeView(
          {
            documentId: created.id,
            folderVisibility: {
              ...view.folderVisibility,
              [created.category]: true,
            },
          },
          targetId,
        );
        if (projectSelection.current === targetId) {
          setNewDocumentKey(`${targetId}/${created.id}`);
          setJump(undefined);
          showPanel('document');
        }
      }
    } catch (error) {
      setNotice(showError(error));
    } finally {
      creatingDocument.current.delete(targetId);
    }
  }

  function reference(update: Partial<ChatInput>) {
    setInput(update);
    if (mobile) showPanel('chat');
    setChatOpen(true);
    setComposerFocus((previous) => previous + 1);
  }

  const columnStyle = {
    '--left': `${left}px`,
    '--right': `${right}px`,
    '--doc-height': `${layout.docPercent}%`,
  } as CSSProperties;

  const visible = (panel: Panel) =>
    !layout.hidden[panel] && (!focus || focus === panel);
  const centerVisible = visible('document') || visible('chat');
  const centerPresent = centerVisible || (!mobile && !focus);
  return (
    <div className="app app--anime" style={columnStyle}>
      {mobile && (
        <nav className="mobile-tabs" aria-label="工作区面板">
          {panels.map((panel) => {
            const PanelIcon = panelIcons[panel];
            return (
              <button
                type="button"
                key={panel}
                aria-current={mobilePanel === panel ? 'page' : undefined}
                onClick={() => showPanel(panel)}
              >
                <PanelIcon size={15} />
                {panelNames[panel]}
              </button>
            );
          })}
        </nav>
      )}
      {problem && (
        <div className="network-banner" role="alert">
          <span>{problem}</span>
          <button
            type="button"
            className="secondary-button"
            onClick={() => void refresh()}
          >
            <RefreshCw size={13} />
            重试
          </button>
        </div>
      )}
      {workspace ? (
        <main
          className="workspace"
          data-mobile-panel={focus ?? mobilePanel}
          data-files={visible('files')}
          data-center={centerPresent}
          data-document={visible('document')}
          data-chat={centerVisible}
          data-prototype={visible('prototype')}
        >
          {!mobile && !focus && layout.hidden.files && (
            <div className="collapsed-left">
              <button
                className="collapsed-panel collapsed-panel--vertical"
                type="button"
                aria-controls="panel-files"
                aria-label="展开项目"
                data-tooltip="展开"
                ref={(node) => {
                  layoutControls.current.files = node;
                }}
                onClick={() => expand('files')}
              >
                <PanelLeftOpen size={15} aria-hidden="true" />
              </button>
              <IconButton
                className="collapsed-left-settings"
                label="连接设置"
                title="设置"
                onClick={() => setDialog('settings')}
              >
                <Settings size={15} />
              </IconButton>
            </div>
          )}
          {visible('files') && (
            <div className="left-column">
              <header className="app-header" data-rail="true">
                <div className="app-identity">
                  <span className="brand-copy">
                    <span className="brand-text">PM Copilot</span>
                  </span>
                  <div className="brand-actions">
                    <IconButton
                      label="连接设置"
                      title="设置"
                      onClick={() => setDialog('settings')}
                    >
                      <Settings size={15} />
                    </IconButton>
                    <IconButton
                      ref={filesToggle}
                      label="收起项目栏"
                      title="收起"
                      onClick={() => collapse('files', true)}
                      disabled={!canCollapsePanel(layout, 'files')}
                    >
                      <PanelLeftClose size={15} />
                    </IconButton>
                  </div>
                </div>
              </header>
              <Sidebar
                projects={workspace.projects}
                project={project}
                view={view}
                documentId={doc?.id}
                documents={project?.documents ?? []}
                documentTitles={documentTitles}
                conversationId={chat?.id}
                onProject={openProject}
                onEditProject={(id) => manageProject(id, 'edit-project')}
                onDeleteProject={(id) => manageProject(id, 'delete-project')}
                onDocument={(id) => openDocument(id)}
                onDeleteDocument={confirmDocumentDeletion}
                onRenameDocument={renameDocument}
                onMoveDocument={moveDocument}
                onRenameCategory={renameCategory}
                onDeleteCategory={deleteCategory}
                onConversation={(id) => {
                  changeView({ conversationId: id });
                  showPanel('document');
                  setChatOpen(true);
                }}
                onDeleteConversation={confirmConversationDeletion}
                onFolder={(category, open) =>
                  changeView({
                    folderVisibility: {
                      ...view.folderVisibility,
                      [category]: open,
                    },
                  })
                }
                onNewProject={() => setDialog('project')}
                onNewDocument={() => void createDocument()}
                onNewConversation={() => createConversation()}
                onRenameConversation={async (id, title) => {
                  if (!projectId) throw new Error('未找到项目');
                  await mutate(
                    apiConversation(projectId, id),
                    { title },
                    'PUT',
                  );
                }}
                onError={setNotice}
              />
            </div>
          )}
          {visible('files') &&
            !mobile &&
            (centerVisible || visible('prototype')) && (
              <Divider
                label="调整项目栏宽度"
                primary="panel-files"
                orientation="vertical"
                value={left}
                min={minRailWidth}
                max={leftMax}
                onChange={(value) => changeLayout({ left: value })}
              />
            )}
          <div className="workspace-center" data-empty={!centerVisible}>
            {!mobile && !focus && layout.hidden.document && (
              <button
                className="collapsed-panel"
                type="button"
                aria-controls="panel-document"
                title="展开"
                ref={(node) => {
                  layoutControls.current.document = node;
                }}
                onClick={() => expand('document')}
              >
                展开文档
              </button>
            )}
            <DocumentPane
              ref={documentPane}
              doc={doc}
              projectId={projectId}
              projectName={project?.name}
              enabled={Boolean(projectId)}
              feishuConnected={connections.feishu}
              jump={jump}
              newDocumentKey={newDocumentKey}
              onNewDocumentOpened={() => setNewDocumentKey(undefined)}
              edits={edits}
              onImageAvailabilityChange={setImageInsertionAvailable}
              readPositions={positions}
              onReadPosition={() => saveReadPositions(positions)}
              onNewDocument={() => void createDocument()}
              onPublish={() => setDialog('publish')}
              onReviewComments={() => setDialog('comments')}
              onNotice={setNotice}
              onRefresh={
                connections.feishu && (doc?.source || doc?.publication)
                  ? async () => {
                      if (projectId && doc) {
                        const result = await mutate(
                          `${apiDocument(projectId, doc.id)}/refresh`,
                          {},
                        );
                        return result.projects
                          .find((p) => p.id === projectId)
                          ?.documents.find((d) => d.id === doc.id);
                      }
                    }
                  : undefined
              }
            />
            <ChatPane
              chat={chat}
              active={Boolean(projectId)}
              documents={project?.documents ?? []}
              input={input}
              focusRequest={composerFocus}
              historyOpen={chatOpen}
              status={
                connections.agent ? 'connected' : demo ? 'demo' : 'unavailable'
              }
              models={models}
              selectedModel={selectedModel}
              error={sendErrors[chatKey]}
              sending={Boolean(sending[chatKey])}
              onInput={setInput}
              onSend={() => void sendMessage()}
              onStop={() => {
                if (projectId && chat)
                  void mutate(
                    `${apiConversation(projectId, chat.id)}/stop`,
                    {},
                  ).catch((error) => setNotice(showError(error)));
              }}
              onNew={
                !visible('files') || mobile
                  ? () => createConversation()
                  : undefined
              }
              onHistoryOpen={() => setChatOpen(true)}
              onHistoryClose={() => setChatOpen(false)}
              onJump={(id, section) => openDocument(id, section, true)}
              onError={(error) =>
                setSendErrors((previous) => ({
                  ...previous,
                  [chatKey]: error,
                }))
              }
            />
          </div>
          {visible('prototype') && !mobile && centerVisible && (
            <Divider
              label="调整原型栏宽度"
              primary="panel-prototype"
              orientation="vertical"
              value={right}
              min={296}
              max={rightMax}
              multiplier={-1}
              onChange={(value) => changeLayout({ right: value })}
            />
          )}
          {project?.htmlPrototype ? (
            <HtmlPrototypePane
              key={projectId}
              project={project}
              surfaceId={view.htmlSurfaceId}
              onSurfaceChange={(htmlSurfaceId) => changeView({ htmlSurfaceId })}
              onCollapse={
                canCollapsePanel(layout, 'prototype')
                  ? () => collapse('prototype', true)
                  : undefined
              }
            />
          ) : (
            <PrototypePane
              key={projectId}
              project={project}
              view={view}
              onView={changeView}
              onCollapse={
                canCollapsePanel(layout, 'prototype')
                  ? () => collapse('prototype', true)
                  : undefined
              }
              onReference={(prototypeRef) => reference({ prototypeRef })}
              onCapture={capturePreview}
              captureDisabledReason={
                !doc
                  ? '请先打开要插入配图的文档'
                  : !imageInsertionAvailable
                    ? '当前文档正文不可插入图片'
                    : undefined
              }
            />
          )}
          {!mobile && !focus && layout.hidden.prototype && (
            <div className="collapsed-right">
              <button
                className="collapsed-panel collapsed-panel--vertical"
                type="button"
                aria-controls="panel-prototype"
                aria-label="展开原型"
                data-tooltip="展开"
                ref={(node) => {
                  layoutControls.current.prototype = node;
                }}
                onClick={() => expand('prototype')}
              >
                <PanelRightOpen size={15} aria-hidden="true" />
              </button>
            </div>
          )}
        </main>
      ) : (
        <div className="app-loading" role="status">
          <div className="brand-mark">
            <Layers3 size={21} />
          </div>
          <strong>
            {problem ? '本地工作台不可用' : '正在打开产品工作台…'}
          </strong>
        </div>
      )}
      {notice && (
        <div className="toast" role="status">
          <Check size={15} />
          <span>{notice}</span>
          <IconButton label="关闭提示" onClick={() => setNotice('')}>
            <X size={13} />
          </IconButton>
        </div>
      )}
      {dialogMode && (
        <WorkspaceDialog
          key={
            management
              ? `${management.mode}:${management.project.id}:${'doc' in management ? management.doc.id : 'conversation' in management ? management.conversation.id : ''}`
              : dialogMode === 'publish' || dialogMode === 'comments'
                ? `${dialogMode}:${projectId ?? ''}:${docId ?? ''}`
                : dialogMode
          }
          mode={dialogMode}
          project={management?.project ?? project}
          doc={management && 'doc' in management ? management.doc : doc}
          conversation={
            management && 'conversation' in management
              ? management.conversation
              : undefined
          }
          publicationSaveStatus={publicationSaveStatus}
          publicationSaveError={activeEditorView?.error}
          connections={connections}
          onClose={() => setDialog(null)}
          onDelete={deleteItem}
          onProject={async (payload) => {
            if (management?.mode === 'edit-project') {
              await mutate(apiProject(management.project.id), payload, 'PUT');
              setNotice('项目已更新');
              return;
            }
            const prior = new Set(workspace?.projects.map((item) => item.id));
            const next = await mutate('/api/projects', payload);
            const created = next.projects.find((item) => !prior.has(item.id));
            if (created) {
              openProject(created.id);
              showPanel('chat');
            }
            setNotice('项目已创建');
          }}
          onPublish={async (payload) => {
            if (projectId && doc) {
              const result = await mutate(
                `${apiDocument(projectId, doc.id)}/publish`,
                payload,
              );
              if (result.notice) setNotice(result.notice);
            }
          }}
          onUseFeedback={(feedback) => {
            setDialog(null);
            void createConversation(
              doc?.id,
              `请核对以下飞书评审意见，区分规则待定、正文漏写和新建议。先给建议，不修改文档。\n\n${feedback}`,
            );
          }}
          onSync={async () => {
            const result = await mutate('/api/sync', {});
            setNotice(result.notice ?? '设计资料已同步');
          }}
        />
      )}
    </div>
  );
}

function isDemo(project: Project) {
  return project.id === 'shop' || project.id === 'booking';
}
