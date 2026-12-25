import type {
  Conversation,
  Doc,
  Project,
  QuestionAnswer,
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
import { copyText } from './clipboard';
import { Divider, IconButton, Modal } from './controls';
import { type DialogMode, WorkspaceDialog } from './dialogs';
import {
  DocumentPane,
  type DocumentPaneHandle,
  type Jump,
  useDocumentEdits,
} from './document-pane';
import { HtmlPrototypePane, PrototypePane } from './prototype';
import { Sidebar } from './sidebar';
import {
  apiConversation,
  apiDocument,
  apiProject,
  canCollapsePanel,
  documentLinkPath,
  getProjectView,
  type Layout,
  loadPreferences,
  loadReadPositions,
  type Panel,
  type ProjectView,
  readDeepLink,
  request,
  savePreferences,
  saveReadPositions,
  shareOrigin,
  showError,
} from './state';

const emptyInput: ChatInput = { text: '' };
const disabledConnections = { agent: false, git: false };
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
  | { mode: 'delete-category'; project: Project; category: string }
  | {
      mode: 'delete-conversation';
      project: Project;
      conversation: Conversation;
    };

export function App() {
  const [workspace, setWorkspace] = useState<Workspace>();
  const [stale, setStale] = useState(false);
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
  const [newDocumentKey, setNewDocumentKey] = useState<string>();
  const [composerFocus, setComposerFocus] = useState(0);
  const [jump, setJump] = useState<Jump>();
  const [drafts, setDrafts] = useState<Record<string, ChatInput>>({});
  const [sendErrors, setSendErrors] = useState<Record<string, string>>({});
  const [sending, setSending] = useState<Record<string, boolean>>({});
  const [viewport, setViewport] = useState(() => window.innerWidth);
  const latestRequest = useRef(0);
  const mutations = useRef(0);
  const submittingMessages = useRef(new Set<string>());
  const projectSelection = useRef<string | undefined>(undefined);
  const [deepLink, setDeepLink] = useState(readDeepLink);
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

  const readOnly = workspace?.readOnly === true;
  const linked = deepLink;
  const project =
    (linked
      ? workspace?.projects.find((item) => item.id === linked.projectId)
      : undefined) ??
    workspace?.projects.find((item) => item.id === preferences.lastProjectId) ??
    workspace?.projects.find((item) => item.id === 'shop') ??
    workspace?.projects[0];
  const projectId = project?.id;
  const view = getProjectView(preferences, projectId);
  const linkedDoc =
    linked && linked.projectId === projectId
      ? project?.documents.find((item) => item.id === linked.documentId)
      : undefined;
  const doc =
    linkedDoc ??
    project?.documents.find((item) => item.id === view.documentId) ??
    project?.documents.find((item) => item.id === 'refund') ??
    project?.documents.find((item) => item.category === '需求文档') ??
    project?.documents[0];
  const docId = doc?.id;
  const docCategory = doc?.category;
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
  const selectedModel = models.some((model) => model.id === input.model)
    ? (input.model ?? '')
    : (workspace?.models?.default ?? '');
  const selectedModelInfo = models.find((model) => model.id === selectedModel);
  const selectedEffort = selectedModelInfo?.efforts.some(
    (effort) => effort.id === input.effort,
  )
    ? (input.effort ?? '')
    : (selectedModelInfo?.defaultEffort ?? '');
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
    380,
    Math.min(760, viewport - left - 376, Math.round(viewport * 0.5)),
  );
  const right = layout.hidden.prototype
    ? 0
    : Math.max(380, Math.min(layout.right, rightMax));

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
  // A shared link selects its project and document once, then behaves as a
  // normal view so later clicks are not pulled back to the linked place.
  useEffect(() => {
    if (!linked || !workspace) return;
    const target = workspace.projects.find(
      (item) => item.id === linked.projectId,
    );
    const targetDoc = target?.documents.find(
      (item) => item.id === linked.documentId,
    );
    if (target && targetDoc) {
      setPreferences((previous) => ({
        ...previous,
        lastProjectId: target.id,
        layout: {
          ...previous.layout,
          hidden: { ...previous.layout.hidden, document: false },
        },
        projects: {
          ...previous.projects,
          [target.id]: {
            ...getProjectView(previous, target.id),
            documentId: targetDoc.id,
            folderVisibility: {
              ...getProjectView(previous, target.id).folderVisibility,
              [targetDoc.category]: true,
            },
          },
        },
      }));
      setMobilePanel('document');
    }
    setDeepLink(undefined);
  }, [linked, workspace]);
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
  // Lan readers are told as soon as the host publishes newer content.
  useEffect(() => {
    if (!readOnly || !workspace?.version) return;
    const known = workspace.version;
    let stopped = false;
    const check = () => {
      if (stopped || document.visibilityState === 'hidden') return;
      void request<{ version: string }>('/api/version').then(
        (result) => {
          if (!stopped && result.version !== known) setStale(true);
        },
        () => {
          // A transient failure is not new content; the next check retries.
        },
      );
    };
    const timer = window.setInterval(check, 4000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [readOnly, workspace?.version]);
  // The address bar follows the open requirement so it can be shared.
  useEffect(() => {
    if (!projectId || !docId) return;
    const path = documentLinkPath(projectId, docId);
    if (window.location.pathname === path) return;
    try {
      window.history.replaceState(window.history.state, '', path);
    } catch {
      // Browsers throttle history writes; a stale path is not worth a crash.
    }
  }, [projectId, docId]);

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
  }

  function openProject(id: string) {
    projectSelection.current = id;
    setPreferences((previous) => ({ ...previous, lastProjectId: id }));
    setJump(undefined);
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

  function confirmCategoryDeletion(category: string) {
    if (project) setDialog({ mode: 'delete-category', project, category });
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

  async function deleteCategory(
    name: string,
    targetProjectId: string,
    documentIds: readonly string[],
  ) {
    if (!targetProjectId) throw new Error('未找到项目');
    await mutate(
      `${apiProject(targetProjectId)}/categories`,
      { name, cascade: documentIds.length > 0 },
      'DELETE',
    );
    setNotice(`已删除目录「${name}」`);
    if (targetProjectId !== projectId) {
      return;
    }
    if (documentIds.length) {
      const removed = new Set(documentIds);
      clearDocumentViews((key) =>
        documentIds.some((id) => key === `${targetProjectId}/${id}`),
      );
      if (docId && removed.has(docId)) setJump(undefined);
      setPreferences((previous) => {
        const view = getProjectView(previous, targetProjectId);
        if (!view.documentId || !removed.has(view.documentId)) return previous;
        return {
          ...previous,
          projects: {
            ...previous.projects,
            [targetProjectId]: { ...view, documentId: undefined },
          },
        };
      });
      const chatIds = [
        targetProjectId,
        ...(project?.conversations.map((chat) => chat.id) ?? []),
      ];
      setDrafts((previous) => {
        const next = { ...previous };
        for (const key of chatIds) {
          const draft = next[key];
          if (draft?.documentId && removed.has(draft.documentId))
            next[key] = { ...draft, documentId: undefined };
        }
        return next;
      });
    }
    const folderVisibility = { ...view.folderVisibility };
    delete folderVisibility[name];
    changeView({ folderVisibility });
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
      setNotice('会话已删除');
    } else if (management.mode === 'delete-category') {
      const documentIds = target.documents
        .filter((item) => item.category === management.category)
        .map((item) => item.id);
      await deleteCategory(management.category, target.id, documentIds);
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
    if (created) {
      changeView({ conversationId: created.id }, target);
      setDrafts((previous) => ({
        ...previous,
        [created.id]: {
          text: '',
          ...(selectedModel ? { model: selectedModel } : {}),
          ...(selectedEffort ? { effort: selectedEffort } : {}),
        },
      }));
    }
    return created;
  }

  async function sendMessage(answer?: {
    text: string;
    answer: QuestionAnswer;
  }) {
    const text = (answer?.text ?? input.text).trim();
    if (!projectId || !text || submittingMessages.current.has(chatKey))
      return false;
    submittingMessages.current.add(chatKey);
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
        ...(answer ?? input),
        model:
          chat?.status === 'running' ? undefined : selectedModel || undefined,
        effort:
          chat?.status === 'running' ? undefined : selectedEffort || undefined,
        text,
      });
      const deliveredKey = destination;
      const nextDraft = {
        text: '',
        model: selectedModel,
        effort: selectedEffort,
      };
      setDrafts((previous) => {
        if (answer || previous[chatKey] !== input) return previous;
        if (chatKey !== deliveredKey && previous[deliveredKey])
          return { ...previous, [chatKey]: nextDraft };
        return {
          ...previous,
          [chatKey]: nextDraft,
          [deliveredKey]: nextDraft,
        };
      });
      return true;
    } catch (error) {
      const failedKey = destination ?? chatKey;
      if (!answer)
        setDrafts((previous) =>
          previous[failedKey] ? previous : { ...previous, [failedKey]: input },
        );
      setSendErrors((previous) => ({
        ...previous,
        [failedKey]: showError(error),
      }));
      return false;
    } finally {
      submittingMessages.current.delete(chatKey);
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
    setComposerFocus((previous) => previous + 1);
  }

  const wallpaperOpacity = preferences.wallpaperOpacity ?? 100;
  const columnStyle = {
    '--left': `${left}px`,
    '--right': `${right}px`,
    '--doc-height': `${layout.docPercent}%`,
    '--wallpaper-opacity': `${wallpaperOpacity / 100}`,
  } as CSSProperties;

  const visible = (panel: Panel) =>
    !layout.hidden[panel] && (!focus || focus === panel);
  const centerVisible = visible('document') || (!readOnly && visible('chat'));
  const centerPresent = centerVisible || (!mobile && !focus);
  return (
    <div className="app app--anime" style={columnStyle}>
      {mobile && (
        <nav className="mobile-tabs" aria-label="工作区面板">
          {panels
            .filter((panel) => !(readOnly && panel === 'chat'))
            .map((panel) => {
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
                readOnly={readOnly}
                wallpaperOpacity={wallpaperOpacity}
                onWallpaperOpacity={(value) =>
                  setPreferences((previous) => ({
                    ...previous,
                    wallpaperOpacity: value,
                  }))
                }
                onDownloadSkill={() => {
                  window.location.href = '/api/skill.zip';
                }}
                onProject={openProject}
                onEditProject={(id) => manageProject(id, 'edit-project')}
                onDeleteProject={(id) => manageProject(id, 'delete-project')}
                onDocument={(id) => openDocument(id)}
                onDeleteDocument={confirmDocumentDeletion}
                onRenameDocument={renameDocument}
                onMoveDocument={moveDocument}
                onRenameCategory={renameCategory}
                onDeleteCategory={confirmCategoryDeletion}
                onConversation={(id) => {
                  changeView({ conversationId: id });
                  showPanel('document');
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
              readOnly={readOnly}
              onCopyLink={
                projectId && docId
                  ? async () => {
                      const link = `${shareOrigin(workspace?.lanOrigins)}${documentLinkPath(projectId, docId)}`;
                      if (!(await copyText(link)))
                        throw new Error(
                          '无法写入剪贴板，请手动复制地址栏链接。',
                        );
                      setNotice('需求链接已复制，可直接发给同事');
                    }
                  : undefined
              }
              jump={jump}
              newDocumentKey={newDocumentKey}
              onNewDocumentOpened={() => setNewDocumentKey(undefined)}
              edits={edits}
              readPositions={positions}
              onReadPosition={() => saveReadPositions(positions)}
              onNewDocument={() => void createDocument()}
              onNotice={setNotice}
            />
            {!readOnly && (
              <ChatPane
                chat={chat}
                active={Boolean(projectId)}
                documents={project?.documents ?? []}
                input={input}
                focusRequest={composerFocus}
                status={
                  connections.agent
                    ? 'connected'
                    : demo
                      ? 'demo'
                      : 'unavailable'
                }
                models={models}
                selectedModel={selectedModel}
                selectedEffort={selectedEffort}
                error={sendErrors[chatKey]}
                sending={Boolean(sending[chatKey])}
                onInput={setInput}
                onSend={() => void sendMessage()}
                onAnswer={(text, answer) => sendMessage({ text, answer })}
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
                onJump={(id, section) => openDocument(id, section, true)}
                onError={(error) =>
                  setSendErrors((previous) => ({
                    ...previous,
                    [chatKey]: error,
                  }))
                }
              />
            )}
          </div>
          {visible('prototype') && !mobile && centerVisible && (
            <Divider
              label="调整原型栏宽度"
              primary="panel-prototype"
              orientation="vertical"
              value={right}
              min={380}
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
              focused={focus === 'prototype'}
              onToggleFocus={
                mobile
                  ? undefined
                  : () =>
                      setFocus((previous) =>
                        previous === 'prototype' ? null : 'prototype',
                      )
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
              focused={focus === 'prototype'}
              onToggleFocus={
                mobile
                  ? undefined
                  : () =>
                      setFocus((previous) =>
                        previous === 'prototype' ? null : 'prototype',
                      )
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
      {stale && (
        <Modal label="内容已更新" onClose={() => undefined}>
          <header className="modal-header">
            <h2>内容已更新</h2>
          </header>
          <div className="modal-body form-stack stale-dialog">
            <p>产品经理刚更新了资料，刷新页面后查看最新版本。</p>
            <div className="form-actions">
              <button
                type="button"
                className="primary-button"
                onClick={() => window.location.reload()}
              >
                刷新页面
              </button>
            </div>
          </div>
        </Modal>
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
              ? `${management.mode}:${management.project.id}:${'doc' in management ? management.doc.id : 'conversation' in management ? management.conversation.id : 'category' in management ? management.category : ''}`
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
          category={
            management && 'category' in management
              ? management.category
              : undefined
          }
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
