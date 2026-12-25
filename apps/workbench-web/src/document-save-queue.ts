import type { Doc } from '@pm-copilot/workbench-domain';

export type DocumentDraft = Pick<
  Doc,
  'title' | 'category' | 'body' | 'revision' | 'status' | 'priority'
> & { prototypeRoute?: Doc['prototypeRoute'] | null | undefined };
export type DocumentMetadata = Partial<
  Pick<DocumentDraft, 'title' | 'category'>
> & { prototypeRoute?: DocumentDraft['prototypeRoute'] | null | undefined };

export interface BodyDraft {
  markdown: string;
  validate: () => boolean;
}

export interface DocumentEditorView<T extends BodyDraft> {
  draft?: DocumentDraft;
  base?: DocumentDraft;
  richBody?: T;
  operation?: 'save';
  error?: string;
}

type DraftChange<T extends BodyDraft> =
  | { metadata: DocumentMetadata }
  | { richBody: T | undefined };

type SaveDocument = (
  projectId: string,
  documentId: string,
  draft: DocumentDraft,
) => Promise<Doc>;

type SaveResult = Doc | undefined;

const autoSaveDelay = 700;
const missingTitle = '请输入文档标题后再保存。';
const invalidBody =
  '这次正文改动无法完整保存为 Markdown。请撤销不受支持的格式后重试；原文未被改写。';

function startDraft(doc: Doc): DocumentDraft {
  const { title, category, body, revision, status, priority, prototypeRoute } =
    doc;
  return {
    title,
    category,
    body,
    revision,
    status,
    priority,
    ...(prototypeRoute ? { prototypeRoute } : {}),
  };
}

function applyMetadata(
  draft: DocumentDraft,
  metadata: DocumentMetadata,
): DocumentDraft {
  const { prototypeRoute, ...rest } = metadata;
  const next: DocumentDraft = { ...draft, ...rest };
  if (prototypeRoute === null) next.prototypeRoute = null;
  else if (prototypeRoute !== undefined) next.prototypeRoute = prototypeRoute;
  return next;
}

function routeKey(route: DocumentDraft['prototypeRoute']) {
  return route
    ? JSON.stringify([route.surfaceId, route.pageId, route.state, route.route])
    : '';
}

function sameDraft(first: DocumentDraft, second: DocumentDraft) {
  return (
    first.title === second.title &&
    first.category === second.category &&
    first.body === second.body &&
    first.revision === second.revision &&
    first.status === second.status &&
    first.priority === second.priority &&
    routeKey(first.prototypeRoute) === routeKey(second.prototypeRoute)
  );
}

export function documentEditKey(projectId?: string, documentId?: string) {
  return projectId && documentId ? `${projectId}/${documentId}` : '';
}

export function createDocumentSaveQueue<T extends BodyDraft>({
  save,
  renameHeading,
  showError,
  autoSaveMs = autoSaveDelay,
}: {
  save: SaveDocument;
  renameHeading: (body: string, oldTitle: string, newTitle: string) => string;
  showError: (error: unknown) => string;
  autoSaveMs?: number;
}) {
  type View = DocumentEditorView<T>;
  let views: Readonly<Record<string, View>> = {};
  const listeners = new Set<() => void>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const active = new Map<string, Promise<SaveResult>>();
  const composing = new Set<string>();

  function updateView(key: string, view?: View) {
    if (!view && !views[key]) return;
    const next = { ...views };
    if (view) next[key] = view;
    else delete next[key];
    views = next;
    for (const listener of listeners) listener();
  }

  function cancelTimer(key: string) {
    clearTimeout(timers.get(key));
    timers.delete(key);
  }

  function schedule(projectId: string, documentId: string) {
    const key = documentEditKey(projectId, documentId);
    cancelTimer(key);
    const view = views[key];
    if (!view?.draft || view.operation || view.error || composing.has(key))
      return;
    timers.set(
      key,
      setTimeout(() => {
        timers.delete(key);
        void flush(projectId, documentId).catch(() => {
          // The queue exposes the error and keeps the draft for a user retry.
        });
      }, autoSaveMs),
    );
  }

  function edit(projectId: string, doc: Doc, change: DraftChange<T>) {
    const key = documentEditKey(projectId, doc.id);
    const prior = views[key];
    const base = prior?.base ?? startDraft(doc);
    const richBody = 'richBody' in change ? change.richBody : prior?.richBody;
    const draft =
      'metadata' in change
        ? applyMetadata(prior?.draft ?? base, change.metadata)
        : {
            ...(prior?.draft ?? base),
            body: change.richBody?.markdown ?? base.body,
          };
    if (!prior?.operation && sameDraft(draft, base)) {
      updateView(key);
    } else {
      updateView(key, {
        base,
        draft,
        ...(prior?.operation ? { operation: prior.operation } : {}),
        ...(richBody && (draft.body !== base.body || prior?.operation)
          ? { richBody }
          : {}),
      });
    }
    schedule(projectId, doc.id);
  }

  function startSave(projectId: string, documentId: string, key: string) {
    const view = views[key];
    if (!view?.draft || !view.base || view.operation) {
      return Promise.resolve(undefined);
    }
    const { draft, base, richBody } = view;
    const { error: _error, ...savingView } = view;

    let promise: Promise<SaveResult>;
    promise = Promise.resolve()
      .then(async () => {
        if (active.get(key) !== promise) return;
        if (!draft.title.trim()) throw new Error(missingTitle);
        if (richBody && !richBody.validate()) throw new Error(invalidBody);
        const saved = await save(projectId, documentId, {
          ...draft,
          body: renameHeading(draft.body, base.title, draft.title),
        });
        if (active.get(key) !== promise) return saved;

        const latest = views[key];
        if (latest?.operation !== 'save' || !latest.draft) return saved;
        if (sameDraft(latest.draft, draft)) {
          updateView(key);
          return saved;
        }

        const savedBase = startDraft(saved);
        const body = renameHeading(
          latest.draft.body,
          base.title,
          savedBase.title,
        );
        const rebased = { ...latest.draft, body, revision: savedBase.revision };
        if (sameDraft(rebased, savedBase)) {
          updateView(key);
          return saved;
        }
        updateView(key, {
          base: savedBase,
          draft: rebased,
          ...(latest.richBody && body !== savedBase.body
            ? { richBody: { ...latest.richBody, markdown: body } }
            : {}),
        });
        return saved;
      })
      .catch((error: unknown) => {
        const latest = views[key];
        if (active.get(key) === promise && latest?.operation === 'save') {
          const { operation: _operation, ...pending } = latest;
          updateView(key, { ...pending, error: showError(error) });
        }
        throw error;
      })
      .finally(() => {
        if (active.get(key) !== promise) return;
        active.delete(key);
        schedule(projectId, documentId);
      });
    active.set(key, promise);
    updateView(key, { ...savingView, operation: 'save' });
    return promise;
  }

  function flush(projectId: string, documentId: string): Promise<SaveResult> {
    const key = documentEditKey(projectId, documentId);
    cancelTimer(key);
    if (composing.has(key))
      return Promise.reject(new Error('请先完成正在输入的文字。'));
    const running = active.get(key);
    if (running) {
      return running.then((saved) => {
        if (!views[key]?.draft) return saved;
        return flush(projectId, documentId);
      });
    }
    return startSave(projectId, documentId, key);
  }

  async function updateMetadata(
    projectId: string,
    doc: Doc,
    metadata: DocumentMetadata,
  ) {
    const key = documentEditKey(projectId, doc.id);
    if (composing.has(key)) throw new Error('请先完成正在输入的文字。');
    if (metadata.title !== undefined) {
      const title = metadata.title.trim();
      if (!title) throw new Error(missingTitle);
      if (title.length > 180) throw new Error('文档标题不能超过 180 字。');
      metadata = { ...metadata, title };
    }
    edit(projectId, doc, { metadata });
    return (await flush(projectId, doc.id)) ?? doc;
  }

  function clear(matches: (key: string) => boolean) {
    const keys = new Set([
      ...Object.keys(views),
      ...timers.keys(),
      ...active.keys(),
      ...composing,
    ]);
    for (const key of keys) {
      if (!matches(key)) continue;
      cancelTimer(key);
      active.delete(key);
      composing.delete(key);
      updateView(key);
    }
  }

  return {
    getSnapshot: () => views,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    edit,
    flush,
    pauseAutoSave(projectId: string, documentId: string) {
      const key = documentEditKey(projectId, documentId);
      composing.add(key);
      cancelTimer(key);
    },
    resumeAutoSave(projectId: string, documentId: string) {
      composing.delete(documentEditKey(projectId, documentId));
      schedule(projectId, documentId);
    },
    updateMetadata,
    clear,
  };
}
