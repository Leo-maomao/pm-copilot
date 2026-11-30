import { useRef, useState } from 'react';
import type {
  ProjectRequirements,
  ScannedRequirements,
} from './requirement-source.js';

/** All reads and write responses pass through the same ordered snapshot gate. */
export function useLibraryIndex() {
  const [projects, setProjects] = useState<readonly ProjectRequirements[]>([]);
  const [canEdit, updateCanEdit] = useState(false);
  const [lanOrigins, setLanOrigins] = useState<readonly string[]>([]);
  const [isIndexLoaded, setIsIndexLoaded] = useState(false);
  const appliedVersionRef = useRef(-1);
  const permissionEpochRef = useRef(0);
  const permissionReadRef = useRef(0);

  function setCanEdit(value: boolean): void {
    permissionEpochRef.current += 1;
    updateCanEdit(value);
  }

  function beginPermissionRead(): () => boolean {
    const epoch = permissionEpochRef.current;
    const read = ++permissionReadRef.current;
    return () =>
      epoch === permissionEpochRef.current &&
      read === permissionReadRef.current;
  }

  function beginPermissionWrite(): () => boolean {
    const epoch = permissionEpochRef.current;
    return () => epoch === permissionEpochRef.current;
  }

  function applyIndex(
    scanned: ScannedRequirements,
    applyPermission = false,
  ): boolean {
    if (applyPermission) setCanEdit(scanned.canEdit);
    if (scanned.snapshotVersion < appliedVersionRef.current) return false;
    appliedVersionRef.current = scanned.snapshotVersion;
    setProjects((current) => {
      const previousProjects = new Map(
        current.map((project) => [project.projectName, project]),
      );
      const projects = scanned.projects.map((project) => {
        const previous = previousProjects.get(project.projectName);
        if (!previous) return project;
        const previousRequirements = new Map(
          previous.requirements.map((requirement) => [
            requirement.assetKey,
            requirement,
          ]),
        );
        const requirements = project.requirements.map((requirement) => {
          const existing = previousRequirements.get(requirement.assetKey);
          return requirement.revision !== undefined &&
            existing?.revision === requirement.revision &&
            JSON.stringify(existing.document) ===
              JSON.stringify(requirement.document)
            ? existing
            : requirement;
        });
        if (
          requirements.length === previous.requirements.length &&
          requirements.every(
            (requirement, index) =>
              requirement === previous.requirements[index],
          )
        )
          return previous;
        return { ...project, requirements };
      });
      return projects.length === current.length &&
        projects.every((project, index) => project === current[index])
        ? current
        : projects;
    });
    setLanOrigins(scanned.lanOrigins ?? []);
    setIsIndexLoaded(true);
    return true;
  }

  return {
    projects,
    canEdit,
    setCanEdit,
    beginPermissionRead,
    beginPermissionWrite,
    lanOrigins,
    isIndexLoaded,
    applyIndex,
  };
}
