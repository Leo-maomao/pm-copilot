import { useRef, useState } from 'react';
import type {
  ProjectRequirements,
  ScannedRequirements,
} from './requirement-source.js';

/** All reads and write responses pass through the same ordered snapshot gate. */
export function useLibraryIndex() {
  const [projects, setProjects] = useState<readonly ProjectRequirements[]>([]);
  const [canEdit, setCanEdit] = useState(false);
  const [lanOrigins, setLanOrigins] = useState<readonly string[]>([]);
  const [isIndexLoaded, setIsIndexLoaded] = useState(false);
  const appliedVersionRef = useRef(-1);

  function applyIndex(scanned: ScannedRequirements): boolean {
    if (scanned.snapshotVersion < appliedVersionRef.current) return false;
    appliedVersionRef.current = scanned.snapshotVersion;
    setProjects(scanned.projects);
    setCanEdit(scanned.canEdit);
    setLanOrigins(scanned.lanOrigins ?? []);
    setIsIndexLoaded(true);
    return true;
  }

  return { projects, canEdit, lanOrigins, isIndexLoaded, applyIndex };
}
