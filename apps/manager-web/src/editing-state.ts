import type { RequirementDocument } from '@pm-copilot/core';
import { useEffect, useState } from 'react';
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
export function useRequirementDrafts() {
  const [drafts, setDrafts] = useState<
    Readonly<Record<string, RequirementDraft>>
  >({});
  const hasDrafts = Object.values(drafts).some(
    (draft) =>
      draft.title !== undefined || Object.keys(draft.topics).length > 0,
  );

  useEffect(() => {
    if (!hasDrafts) return;
    function confirmReload(event: BeforeUnloadEvent): void {
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', confirmReload);
    return () => window.removeEventListener('beforeunload', confirmReload);
  }, [hasDrafts]);

  function updateDraft(
    assetKey: string,
    update: (current: RequirementDraft) => RequirementDraft,
  ): void {
    setDrafts((current) => ({
      ...current,
      [assetKey]: update(current[assetKey] ?? emptyRequirementDraft),
    }));
  }

  function acknowledgeSave(
    previous: LoadedRequirement,
    saved: LoadedRequirement,
    expected: RequirementDocument,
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
    updateDraft(previous.assetKey, (current) => ({
      ...current,
      ...(current.title?.requirement.revision === previous.revision &&
      current.title
        ? { title: { ...current.title, requirement: saved } }
        : {}),
      topics: Object.fromEntries(
        Object.entries(current.topics).map(([key, topic]) => [
          key,
          topic.requirement.revision === previous.revision
            ? { ...topic, requirement: saved }
            : topic,
        ]),
      ),
    }));
    return true;
  }

  return { drafts, updateDraft, acknowledgeSave };
}
