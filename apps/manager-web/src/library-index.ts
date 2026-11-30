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
    setCanEdit(scanned.canEdit);
    setLanOrigins(scanned.lanOrigins ?? []);
    setIsIndexLoaded(true);
    return true;
  }

  return { projects, canEdit, lanOrigins, isIndexLoaded, applyIndex };
}
