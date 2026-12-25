import type { Workspace } from '@pm-copilot/workbench-domain';

export type Panel = 'files' | 'document' | 'prototype';
const workPanels = ['document', 'prototype'] as const;

export interface ProjectView {
  documentId?: string | undefined;
  surfaceId?: string | undefined;
  htmlSurfaceId?: string | undefined;
  pageId?: string | undefined;
  previewState?: string | undefined;
  historyId?: string | undefined;
  comparingSurface?: string | undefined;
  viewportIds?: Record<string, string | undefined>;
  folderVisibility: Record<string, boolean>;
}

export interface Layout {
  left: number;
  right: number;
  docPercent: number;
  hidden: Partial<Record<Panel, boolean>>;
}

export function canCollapsePanel(layout: Layout, panel: Panel): boolean {
  return (
    panel === 'files' ||
    workPanels.some((item) => item !== panel && !layout.hidden[item])
  );
}

export interface Preferences {
  lastProjectId?: string | undefined;
  layout: Layout;
  projects: Record<string, ProjectView>;
  /** Wallpaper visibility, 0 hides it entirely. */
  wallpaperOpacity?: number | undefined;
}

const storageKey = 'pm-copilot.workbench.view.v4';
const previousStorageKey = 'pm-copilot.workbench.view.v3';
const legacyStorageKey = 'pm-copilot.workbench.view.v2';
const emptyView: ProjectView = { folderVisibility: {} };
export const layoutBounds = {
  leftMin: 176,
  leftMax: 320,
  rightMin: 380,
  rightMax: 1040,
  documentMin: 560,
} as const;

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

/** Resolve the three panes against the available width, keeping the prototype pane shareable. */
export function resolveLayoutColumns(
  viewport: number,
  layout: Layout,
): { left: number; right: number; rightMax: number } {
  const available = Math.max(0, viewport);
  const left = layout.hidden.files
    ? 0
    : clamp(
        layout.left,
        layoutBounds.leftMin,
        Math.max(
          layoutBounds.leftMin,
          Math.min(
            layoutBounds.leftMax,
            available - layoutBounds.documentMin - layoutBounds.rightMin,
          ),
        ),
      );
  const center = available - left;
  const rightMin = layoutBounds.rightMin;
  const maxByCenter = Math.max(rightMin, center - layoutBounds.documentMin);
  const rightMax = Math.max(
    rightMin,
    Math.min(layoutBounds.rightMax, maxByCenter),
  );
  const right = layout.hidden.files
    ? rightMax
    : Math.max(rightMin, Math.min(layout.right, rightMax));
  return { left, right, rightMax };
}

/** Fit the initial layout to the available desktop width, favoring the prototype pane. */
export function defaultLayoutForViewport(viewport: number): Layout {
  const width = Number.isFinite(viewport) && viewport > 0 ? viewport : 1440;
  const left = clamp(Math.round(width * 0.13), 248, 260);
  return {
    left,
    right: clamp(
      width - left - layoutBounds.documentMin,
      layoutBounds.rightMin,
      layoutBounds.rightMax,
    ),
    docPercent: 60,
    hidden: {},
  };
}

export const defaultWallpaperOpacity = 50;

export function clampWallpaperOpacity(value: unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value))
    return defaultWallpaperOpacity;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function loadPreferences(): Preferences {
  const width = typeof window === 'undefined' ? 1440 : window.innerWidth;
  const initial = defaultLayoutForViewport(width);
  const defaults = {
    layout: initial,
    projects: {},
    wallpaperOpacity: defaultWallpaperOpacity,
  };
  try {
    const current = localStorage.getItem(storageKey);
    const stored = JSON.parse(
      current ??
        localStorage.getItem(previousStorageKey) ??
        localStorage.getItem(legacyStorageKey) ??
        'null',
    ) as Preferences | null;
    if (stored?.projects && stored.layout?.hidden) {
      // The storage key changed with the new three-column defaults. Keep the
      // user's project/reading state, but use the new column distribution.
      const layout = current
        ? { ...stored.layout, hidden: { ...stored.layout.hidden } }
        : { ...initial, hidden: { ...stored.layout.hidden } };
      if (workPanels.every((panel) => stored.layout.hidden[panel])) {
        // Older versions could save a workspace with only its navigation open.
        return {
          ...stored,
          layout: {
            ...layout,
            hidden: { files: stored.layout.hidden.files ?? false },
          },
          wallpaperOpacity: clampWallpaperOpacity(stored.wallpaperOpacity),
        };
      }
      return {
        ...stored,
        layout,
        wallpaperOpacity: clampWallpaperOpacity(stored.wallpaperOpacity),
      };
    }
  } catch {
    // Restricted storage must not prevent the workspace from opening.
  }
  return defaults;
}

export function savePreferences(preferences: Preferences) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(preferences));
  } catch {
    // Preferences are optional; project data is saved by the local server.
  }
}

export function getProjectView(
  preferences: Preferences,
  projectId?: string | undefined,
) {
  const view = projectId ? preferences.projects[projectId] : undefined;
  if (!view) return emptyView;
  return view.folderVisibility
    ? view
    : { ...view, folderVisibility: emptyView.folderVisibility };
}

export function showError(error: unknown) {
  return error instanceof Error
    ? error.message
    : '无法连接本地工作台，请稍后重试。';
}

export async function request<T = Workspace>(
  path: string,
  options?: { method: 'POST' | 'PUT' | 'DELETE'; body?: unknown },
): Promise<T> {
  const response = await fetch(path, {
    method: options?.method ?? 'GET',
    ...(options?.body !== undefined
      ? {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(options.body),
        }
      : {}),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload === null) {
    throw new Error(
      payload?.error ?? `本地服务未返回有效数据（${response.status}）`,
    );
  }
  return payload as T;
}

export function apiProject(projectId: string) {
  return `/api/projects/${encodeURIComponent(projectId)}`;
}

export function apiDocument(projectId: string, docId: string) {
  return `${apiProject(projectId)}/documents/${encodeURIComponent(docId)}`;
}

const readPositionKey = 'pm-copilot.workbench.reading.v1';

export function loadReadPositions(): Map<string, number> {
  try {
    const raw: unknown = JSON.parse(
      localStorage.getItem(readPositionKey) ?? 'null',
    );
    if (Array.isArray(raw))
      return new Map(
        raw.filter(
          (entry) =>
            Array.isArray(entry) &&
            typeof entry[0] === 'string' &&
            typeof entry[1] === 'number',
        ),
      );
  } catch {
    // The application can use in-memory positions when storage is unavailable.
  }
  return new Map();
}

let writePositionTimer: number | undefined;
export function saveReadPositions(positions: Map<string, number>) {
  window.clearTimeout(writePositionTimer);
  writePositionTimer = window.setTimeout(() => {
    try {
      localStorage.setItem(readPositionKey, JSON.stringify([...positions]));
    } catch {
      // The application can use in-memory positions when storage is unavailable.
    }
  }, 150);
}

export interface DeepLink {
  projectId: string;
  documentId: string;
}

/** A shared link such as `/r/<project>/<document>`. */
export function readDeepLink(
  pathname = window.location.pathname,
): DeepLink | undefined {
  const match = /^\/r\/([^/]+)\/([^/]+)\/?$/.exec(pathname);
  if (!match?.[1] || !match[2]) return undefined;
  try {
    return {
      projectId: decodeURIComponent(match[1]),
      documentId: decodeURIComponent(match[2]),
    };
  } catch {
    return undefined;
  }
}

export function documentLinkPath(projectId: string, documentId: string) {
  return `/r/${encodeURIComponent(projectId)}/${encodeURIComponent(documentId)}`;
}

export function isLoopbackHost(hostname = window.location.hostname) {
  return (
    hostname === '127.0.0.1' ||
    hostname === 'localhost' ||
    hostname === '::1' ||
    hostname === '[::1]'
  );
}

/** The address to put in a shared link: a LAN address when we are on loopback. */
export function shareOrigin(lanOrigins: readonly string[] | undefined) {
  const origin = window.location.origin;
  return isLoopbackHost() ? (lanOrigins?.[0] ?? origin) : origin;
}
