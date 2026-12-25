import type { Workspace } from '@pm-copilot/workbench-domain';

export type Panel = 'files' | 'document' | 'chat' | 'prototype';
const workPanels = ['document', 'chat', 'prototype'] as const;

export interface ProjectView {
  documentId?: string | undefined;
  conversationId?: string | undefined;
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

const storageKey = 'pm-copilot.workbench.view.v2';
const previousStorageKey = 'pm-copilot.workbench.view.v1';
const defaultLayout: Layout = {
  left: 255,
  right: 420,
  docPercent: 60,
  hidden: {},
};
const emptyView: ProjectView = { folderVisibility: {} };

export const defaultWallpaperOpacity = 50;

export function clampWallpaperOpacity(value: unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value))
    return defaultWallpaperOpacity;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function loadPreferences(): Preferences {
  const defaults = {
    layout: defaultLayout,
    projects: {},
    wallpaperOpacity: defaultWallpaperOpacity,
  };
  try {
    const current = localStorage.getItem(storageKey);
    const stored = JSON.parse(
      current ?? localStorage.getItem(previousStorageKey) ?? 'null',
    ) as Preferences | null;
    if (stored?.projects && stored.layout?.hidden) {
      const layout = current
        ? {
            ...stored.layout,
            // The conversation is now a dock inside the document workspace.
            hidden: { ...stored.layout.hidden, chat: false },
          }
        : {
            ...defaultLayout,
            hidden: { ...stored.layout.hidden, chat: false },
          };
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

export function apiConversation(projectId: string, conversationId: string) {
  return `${apiProject(projectId)}/conversations/${encodeURIComponent(conversationId)}`;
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
