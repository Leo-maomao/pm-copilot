import type { Doc } from '@pm-copilot/workbench-domain';
import { useRef, useState, useSyncExternalStore } from 'react';
import { type RichBodyDraft, renameMirroredHeading } from './document-editor';
import {
  createDocumentSaveQueue,
  type DocumentDraft,
} from './document-save-queue';
import { showError } from './state';

export function useDocumentEdits(
  save: (
    projectId: string,
    documentId: string,
    draft: DocumentDraft,
  ) => Promise<Doc>,
) {
  const saveRef = useRef(save);
  saveRef.current = save;
  const [queue] = useState(() =>
    createDocumentSaveQueue<RichBodyDraft>({
      save: (...args) => saveRef.current(...args),
      renameHeading: renameMirroredHeading,
      showError,
    }),
  );
  const views = useSyncExternalStore(queue.subscribe, queue.getSnapshot);
  return { ...queue, views };
}

export type DocumentEdits = ReturnType<typeof useDocumentEdits>;
