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

export const emptyRequirementDraft: RequirementDraft = { topics: {} };
let nextDraftSessionId = 0;

export function createDraftSessionId(): string {
  nextDraftSessionId += 1;
  return String(nextDraftSessionId);
}

/** Drafts live for the page's lifetime, independently of filtered cards. */
function createDraftStore() {
  let drafts: Readonly<Record<string, RequirementDraft>> = {};
  const listeners = new Map<string, Set<() => void>>();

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

  function clearDrafts(assetKeys: readonly string[]): void {
    const next = { ...drafts };
    for (const assetKey of assetKeys) delete next[assetKey];
    drafts = next;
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
    drafts = { ...drafts, [assetKey]: next };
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
    drafts = next;
    changedKeys.forEach(notify);
  }

  return {
    subscribe,
    getDraft,
    hasDrafts,
    clearDrafts,
    clearProjectDrafts,
    updateDraft,
    acknowledgeSave,
    renameProjectDrafts,
  };
}

export type RequirementDraftStore = ReturnType<typeof createDraftStore>;

export function useRequirementDrafts(): RequirementDraftStore {
  const [store] = useState(createDraftStore);
  useEffect(() => {
    function confirmReload(event: BeforeUnloadEvent): void {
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
