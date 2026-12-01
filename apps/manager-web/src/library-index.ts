import { useRef, useState } from 'react';
import type {
  ProjectRequirements,
  RequirementSaveReceipt,
  ScannedRequirements,
} from './requirement-source.js';

/** Order whole-library reads and individual commit receipts independently. */
export function useLibraryIndex() {
  const [projects, setProjects] = useState<readonly ProjectRequirements[]>([]);
  const [canEdit, updateCanEdit] = useState(false);
  const [lanOrigins, setLanOrigins] = useState<readonly string[]>([]);
  const [isIndexLoaded, setIsIndexLoaded] = useState(false);
  const appliedVersionRef = useRef(-1);
  const observedVersionsRef = useRef(new Map<string, number>());
  const receiptsRef = useRef(new Map<string, RequirementSaveReceipt>());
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
    const observed = new Map(
      scanned.projects.flatMap((project) =>
        project.requirements.map(
          (item) =>
            [
              item.assetKey,
              item.observedVersion ?? scanned.snapshotVersion,
            ] as const,
        ),
      ),
    );
    observedVersionsRef.current = observed;
    const receipts = receiptsRef.current;
    for (const [key, receipt] of receipts) {
      const version = observed.get(key);
      if (version === undefined || receipt.version <= version)
        receipts.delete(key);
    }
    const pendingReceipts = new Map(receipts);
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
        const requirements = project.requirements.map((incoming) => {
          const requirement =
            pendingReceipts.get(incoming.assetKey)?.requirement ?? incoming;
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

  function applyReceipt(receipt: RequirementSaveReceipt): void {
    const item = receipt.requirement;
    const key = item.assetKey;
    const observedVersion = observedVersionsRef.current.get(key);
    const previousReceipt = receiptsRef.current.get(key);
    if (
      observedVersion === undefined ||
      receipt.version <= observedVersion ||
      (previousReceipt && receipt.version <= previousReceipt.version)
    )
      return;
    receiptsRef.current.set(key, receipt);
    setProjects((current) => {
      const projectIndex = current.findIndex((project) =>
        project.requirements.some(
          (requirement) => requirement.assetKey === key,
        ),
      );
      const project = current[projectIndex];
      if (!project) return current;
      const requirements = project.requirements.map((requirement) =>
        requirement.assetKey === key ? item : requirement,
      );
      return current.with(projectIndex, { ...project, requirements });
    });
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
    applyReceipt,
  };
}
