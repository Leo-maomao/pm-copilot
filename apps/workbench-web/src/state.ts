import type { Workspace } from '@pm-copilot/workbench-domain';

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

export type DeepLink = { projectId: string; documentId: string };

/** A requirement link: `/canvas/r/<project>/<document>` or legacy `/r/<project>/<document>`. */
export function readDeepLink(
  pathname = window.location.pathname,
): DeepLink | undefined {
  const match = /^\/(?:canvas\/)?r\/([^/]+)\/([^/]+)\/?$/.exec(pathname);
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
