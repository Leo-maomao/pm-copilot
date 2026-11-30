import type { RequirementDocument } from '@pm-copilot/core';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { LoadedRequirement } from './requirement-source.js';

export type TextDraft = Readonly<{
  sessionId: string;
  content: string;
  /** The document the user started editing, including its revision. */
  requirement: LoadedRequirement;
}>;

export type RequirementDraft = Readonly<{
  topics: Readonly<Record<number, TextDraft>>;
  title?: TextDraft | undefined;
}>;

export type RecoveredRequirementDraft = Readonly<{
  assetKey: string;
  title: string;
  content: string;
}>;

export const emptyRequirementDraft: RequirementDraft = { topics: {} };
let nextDraftSessionId = 0;
const draftStorageKey = 'pm-copilot:requirement-drafts:v1';

function isLoadedRequirement(value: unknown): value is LoadedRequirement {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<LoadedRequirement>;
  return (
    typeof candidate.assetKey === 'string' &&
    typeof candidate.revision === 'string' &&
    Boolean(candidate.document) &&
    typeof candidate.document === 'object' &&
    typeof candidate.document.id === 'string' &&
    typeof candidate.document.title === 'string' &&
    Array.isArray(candidate.document.sections)
  );
}

function isTextDraft(value: unknown): value is TextDraft {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<TextDraft>;
  return (
    typeof candidate.sessionId === 'string' &&
    typeof candidate.content === 'string' &&
    isLoadedRequirement(candidate.requirement)
  );
}

function normalizeDrafts(
  value: unknown,
): Readonly<Record<string, RequirementDraft>> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).flatMap(([assetKey, rawDraft]) => {
      if (!rawDraft || typeof rawDraft !== 'object') return [];
      const candidate = rawDraft as Partial<RequirementDraft>;
      const title = isTextDraft(candidate.title) ? candidate.title : undefined;
      const topics =
        candidate.topics &&
        typeof candidate.topics === 'object' &&
        !Array.isArray(candidate.topics)
          ? Object.fromEntries(
              Object.entries(candidate.topics).filter(([, topic]) =>
                isTextDraft(topic),
              ),
            )
          : {};
      if (!title && Object.keys(topics).length === 0) return [];
      return [[assetKey, { ...(title ? { title } : {}), topics }]];
    }),
  );
}

function readDrafts(): {
  drafts: Readonly<Record<string, RequirementDraft>>;
  recovered: boolean;
} {
  try {
    const stored = sessionStorage.getItem(draftStorageKey);
    if (!stored) return { drafts: {}, recovered: false };
    const value: unknown = JSON.parse(stored);
    if (!value || typeof value !== 'object' || !('drafts' in value))
      return { drafts: {}, recovered: false };
    const drafts = normalizeDrafts((value as { drafts?: unknown }).drafts);
    return {
      drafts: drafts as Readonly<Record<string, RequirementDraft>>,
      recovered: Object.keys(drafts).length > 0,
    };
  } catch {
    return { drafts: {}, recovered: false };
  }
}

export function createDraftSessionId(): string {
  nextDraftSessionId += 1;
  return `${Date.now().toString(36)}-${nextDraftSessionId.toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/** Drafts live for the page's lifetime, independently of filtered cards. */
function createDraftStore() {
  const restored = readDrafts();
  let drafts = restored.drafts;
  let hasRecoveredDrafts = restored.recovered;
  let restoredDraftsResolved = !restored.recovered;
  let storageAvailable = true;
  let persistenceTimer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Map<string, Set<() => void>>();

  function persistDrafts(): void {
    if (!storageAvailable) return;
    if (persistenceTimer !== undefined) clearTimeout(persistenceTimer);
    persistenceTimer = setTimeout(() => {
      persistenceTimer = undefined;
      try {
        if (Object.keys(drafts).length === 0)
          sessionStorage.removeItem(draftStorageKey);
        else
          sessionStorage.setItem(draftStorageKey, JSON.stringify({ drafts }));
      } catch {
        storageAvailable = false;
      }
    }, 250);
  }

  function commit(next: Readonly<Record<string, RequirementDraft>>): void {
    drafts = next;
    persistDrafts();
  }

  function notify(assetKey: string): void {
    listeners.get(assetKey)?.forEach((listener) => {
      listener();
    });
  }

  function subscribe(assetKey: string, listener: () => void): () => void {
    const subscribers = listeners.get(assetKey) ?? new Set<() => void>();
    subscribers.add(listener);
    listeners.set(assetKey, subscribers);
    return () => {
      subscribers.delete(listener);
      if (subscribers.size === 0) listeners.delete(assetKey);
    };
  }

  function getDraft(assetKey: string): RequirementDraft {
    return drafts[assetKey] ?? emptyRequirementDraft;
  }

  function hasDrafts(): boolean {
    return Object.values(drafts).some(
      (draft) =>
        draft.title !== undefined || Object.keys(draft.topics).length > 0,
    );
  }

  function getRecoveredDraftCount(): number {
    return hasRecoveredDrafts ? Object.keys(drafts).length : 0;
  }

  function getRecoveredDrafts(): readonly RecoveredRequirementDraft[] {
    if (!hasRecoveredDrafts) return [];
    return Object.entries(drafts).map(([assetKey, draft]) => {
      const firstDraft = draft.title ?? Object.values(draft.topics)[0];
      return {
        assetKey,
        title: firstDraft?.requirement.document.title ?? '未命名需求',
        content: [
          ...(draft.title ? [`标题草稿\n${draft.title.content}`] : []),
          ...Object.entries(draft.topics).map(([index, topic]) => {
            const section = topic.requirement.document.sections[Number(index)];
            const sectionTitle =
              section?.description ?? `正文区块 ${Number(index) + 1}`;
            return `${sectionTitle}\n${topic.content}`;
          }),
        ].join('\n\n'),
      };
    });
  }

  function resolveRestoredDrafts(
    current: ReadonlyMap<string, LoadedRequirement>,
  ): { count: number; staleAssetKeys: ReadonlySet<string> } {
    if (restoredDraftsResolved) return { count: 0, staleAssetKeys: new Set() };
    restoredDraftsResolved = true;
    const staleAssetKeys = new Set<string>();
    for (const [assetKey, draft] of Object.entries(drafts)) {
      const baselines = [draft.title, ...Object.values(draft.topics)]
        .filter((entry): entry is TextDraft => entry !== undefined)
        .map((entry) => entry.requirement);
      if (baselines.length === 0) {
        staleAssetKeys.add(assetKey);
        continue;
      }
      const latest = current.get(assetKey);
      if (!latest) {
        // Keep drafts for temporarily unavailable or deleted requirements.
        // The user can still recover the text if the item becomes available.
        staleAssetKeys.add(assetKey);
        continue;
      }
      if (
        baselines.some(
          (requirement) =>
            latest.revision !== requirement.revision ||
            JSON.stringify(latest.document) !==
              JSON.stringify(requirement.document),
        )
      )
        staleAssetKeys.add(assetKey);
    }
    return { count: Object.keys(drafts).length, staleAssetKeys };
  }

  function dismissRecoveredDrafts(discard: boolean): void {
    hasRecoveredDrafts = false;
    if (discard) clearDrafts(Object.keys(drafts));
    else persistDrafts();
  }

  function clearDrafts(assetKeys: readonly string[]): void {
    const next = { ...drafts };
    for (const assetKey of assetKeys) delete next[assetKey];
    commit(next);
    assetKeys.forEach(notify);
  }

  function clearProjectDrafts(projectName: string): void {
    clearDrafts(
      Object.entries(drafts)
        .filter(([key, draft]) => {
          const requirement =
            draft.title?.requirement ??
            Object.values(draft.topics)[0]?.requirement;
          return (
            requirement && key === `${projectName}:${requirement.document.id}`
          );
        })
        .map(([key]) => key),
    );
  }

  function updateDraft(
    assetKey: string,
    update: (current: RequirementDraft) => RequirementDraft,
    sessionId?: string,
  ): void {
    if (sessionId) {
      const matching = Object.entries(drafts).find(([, draft]) =>
        [draft.title, ...Object.values(draft.topics)].some(
          (entry) => entry?.sessionId === sessionId,
        ),
      );
      if (!matching) return;
      assetKey = matching[0];
    }
    const current = getDraft(assetKey);
    const next = update(current);
    if (next === current) return;
    commit({ ...drafts, [assetKey]: next });
    notify(assetKey);
  }

  function acknowledgeSave(
    previous: LoadedRequirement,
    saved: LoadedRequirement,
    expected: RequirementDocument,
    rebaseTopics = true,
    sessionId?: string,
  ): boolean {
    const actual = saved.document;
    if (
      actual.id !== expected.id ||
      actual.title !== expected.title ||
      actual.status !== expected.status ||
      actual.createdAt !== expected.createdAt ||
      JSON.stringify(actual.sections) !== JSON.stringify(expected.sections)
    )
      return false;
    updateDraft(
      previous.assetKey,
      (current) => {
        const currentKey =
          current.title?.requirement.assetKey ??
          Object.values(current.topics)[0]?.requirement.assetKey ??
          saved.assetKey;
        const relocated = { ...saved, assetKey: currentKey };
        return {
          ...current,
          ...(current.title?.requirement.revision === previous.revision &&
          current.title
            ? { title: { ...current.title, requirement: relocated } }
            : {}),
          topics: Object.fromEntries(
            Object.entries(current.topics).map(([key, topic]) => [
              key,
              topic.requirement.revision === previous.revision && rebaseTopics
                ? { ...topic, requirement: relocated }
                : topic,
            ]),
          ),
        };
      },
      sessionId,
    );
    return true;
  }

  function renameProjectDrafts(previousName: string, nextName: string): void {
    const current = drafts;
    const next = { ...current };
    const changedKeys: string[] = [];
    function relocate(draft: TextDraft): TextDraft {
      return {
        ...draft,
        requirement: {
          ...draft.requirement,
          assetKey: `${nextName}:${draft.requirement.document.id}`,
        },
      };
    }
    for (const [key, draft] of Object.entries(current)) {
      const requirement =
        draft.title?.requirement ?? Object.values(draft.topics)[0]?.requirement;
      if (!requirement || key !== `${previousName}:${requirement.document.id}`)
        continue;
      const nextKey = `${nextName}:${requirement.document.id}`;
      delete next[key];
      next[nextKey] = {
        ...draft,
        ...(draft.title ? { title: relocate(draft.title) } : {}),
        topics: Object.fromEntries(
          Object.entries(draft.topics).map(([topicKey, topic]) => [
            topicKey,
            relocate(topic),
          ]),
        ),
      };
      changedKeys.push(key, nextKey);
    }
    commit(next);
    changedKeys.forEach(notify);
  }

  return {
    subscribe,
    getDraft,
    hasDrafts,
    getRecoveredDraftCount,
    getRecoveredDrafts,
    hasResolvedRestoredDrafts: () => restoredDraftsResolved,
    resolveRestoredDrafts,
    dismissRecoveredDrafts,
    clearDrafts,
    clearProjectDrafts,
    updateDraft,
    acknowledgeSave,
    renameProjectDrafts,
    flush: () => {
      if (persistenceTimer !== undefined) clearTimeout(persistenceTimer);
      persistenceTimer = undefined;
      if (!storageAvailable) return;
      try {
        if (Object.keys(drafts).length === 0)
          sessionStorage.removeItem(draftStorageKey);
        else
          sessionStorage.setItem(draftStorageKey, JSON.stringify({ drafts }));
      } catch {
        storageAvailable = false;
      }
    },
  };
}

export type RequirementDraftStore = ReturnType<typeof createDraftStore>;

export function useRequirementDrafts(): RequirementDraftStore {
  const [store] = useState(createDraftStore);
  useEffect(() => {
    function confirmReload(event: BeforeUnloadEvent): void {
      store.flush();
      if (!store.hasDrafts()) return;
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', confirmReload);
    return () => window.removeEventListener('beforeunload', confirmReload);
  }, [store]);
  return store;
}

export function useRequirementDraft(
  store: RequirementDraftStore,
  assetKey: string,
): RequirementDraft {
  return useSyncExternalStore(
    (listener) => store.subscribe(assetKey, listener),
    () => store.getDraft(assetKey),
    () => emptyRequirementDraft,
  );
}
