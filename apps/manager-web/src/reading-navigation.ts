import { type RequirementStatus, requirementStatuses } from '@pm-copilot/core';

export type PersistedManagerView = Readonly<{
  activeProjectName: string | undefined;
  collapsedProjects: Readonly<Record<string, boolean>>;
  detailScrollTop: number;
  detailAnchor?: Readonly<{ key: string; offset: number }> | undefined;
  isNavigatorCollapsed: boolean;
  query: string;
  statusFilter: RequirementStatus | 'all';
  treeScrollTop: number;
}>;

const managerViewStorageKey = 'pm-copilot:view';
let managerViewCache:
  | Readonly<{ serialized: string; view: PersistedManagerView }>
  | undefined;
export const managerRequirementHistoryStateKey = 'pmCopilotRequirement';
export const managerRequirementPathStorageKey = 'pm-copilot:requirement-path';
const pendingRequirementLinkKey = 'pm-copilot:pending-requirement-link';

export function clearPendingRequirementLink(): void {
  try {
    sessionStorage.removeItem(pendingRequirementLinkKey);
  } catch {
    // The link can still be resolved when browser storage is unavailable.
  }
}
export function readPersistedManagerView(): PersistedManagerView {
  const fallback: PersistedManagerView = {
    activeProjectName: undefined,
    collapsedProjects: {},
    detailScrollTop: 0,
    isNavigatorCollapsed: false,
    query: '',
    statusFilter: 'all',
    treeScrollTop: 0,
  };
  try {
    const saved = sessionStorage.getItem(managerViewStorageKey);
    if (!saved) return fallback;
    // Read the current value so external storage changes still take effect,
    // but only parse and validate it when it differs from our last write.
    if (managerViewCache?.serialized === saved) return managerViewCache.view;
    const value = JSON.parse(saved) as Partial<PersistedManagerView>;
    const statusFilter = value.statusFilter;
    const anchor = value.detailAnchor;
    const view: PersistedManagerView = {
      activeProjectName:
        typeof value.activeProjectName === 'string'
          ? value.activeProjectName
          : undefined,
      collapsedProjects: value.collapsedProjects ?? {},
      detailScrollTop: value.detailScrollTop ?? 0,
      detailAnchor:
        anchor &&
        typeof anchor.key === 'string' &&
        Number.isFinite(anchor.offset)
          ? { key: anchor.key, offset: anchor.offset }
          : undefined,
      isNavigatorCollapsed: value.isNavigatorCollapsed === true,
      query: value.query ?? '',
      statusFilter:
        statusFilter === 'all' ||
        requirementStatuses.some((status) => status.id === statusFilter)
          ? (statusFilter ?? 'all')
          : 'all',
      treeScrollTop: value.treeScrollTop ?? 0,
    };
    managerViewCache = { serialized: saved, view };
    return view;
  } catch {
    return fallback;
  }
}

export function persistManagerView(
  update: Partial<PersistedManagerView>,
): void {
  const current = readPersistedManagerView();
  try {
    const view = { ...current, ...update };
    const serialized = JSON.stringify(view);
    sessionStorage.setItem(managerViewStorageKey, serialized);
    managerViewCache = { serialized, view };
  } catch {
    // A disabled browser storage should not prevent the manager from working.
  }
}

export function getRequirementKey(
  projectName: string,
  requirementId: string,
): string {
  return `${projectName}:${requirementId}`;
}

export function getRequirementCardId(
  projectName: string,
  requirementId: string,
): string {
  return `requirement-${encodeURIComponent(
    getRequirementKey(projectName, requirementId),
  )}`;
}

const requirementRoutePattern = /^\/r\/([^/]+)\/([^/]+)\/?$/;

/** The path of a requirement's shareable link, without the host. */
export function getRequirementPath(
  projectName: string,
  requirementId: string,
): string {
  return `/r/${encodeURIComponent(projectName)}/${encodeURIComponent(requirementId)}`;
}

/** The requirement a link points at, when the page was opened from one. */
export function readRequirementLink():
  | Readonly<{ projectName: string; requirementId: string }>
  | undefined {
  // The manager updates the address bar as the reader scrolls. Keep that
  // internal route from being treated as an explicit shared link after a
  // refresh, otherwise the linked card would be moved back to the top.
  const navigationEntry = performance.getEntriesByType('navigation')[0];
  const navigationType =
    navigationEntry instanceof PerformanceNavigationTiming
      ? navigationEntry.type
      : undefined;
  let pendingLink: string | null = null;
  try {
    pendingLink = sessionStorage.getItem(pendingRequirementLinkKey);
  } catch {
    // Continue with the route if browser storage is unavailable.
  }
  if (navigationType === 'reload' && pendingLink !== window.location.pathname)
    return undefined;
  let storedInternalPath: string | null = null;
  try {
    storedInternalPath = sessionStorage.getItem(
      managerRequirementPathStorageKey,
    );
  } catch {
    // A disabled browser storage should not prevent shared links from opening.
  }
  const isRestoringPage = navigationType === 'back_forward';
  if (
    isRestoringPage &&
    (window.history.state?.[managerRequirementHistoryStateKey] ===
      window.location.pathname ||
      storedInternalPath === window.location.pathname)
  ) {
    return undefined;
  }
  const [, projectName, requirementId] =
    requirementRoutePattern.exec(window.location.pathname) ?? [];
  if (projectName === undefined || requirementId === undefined)
    return undefined;
  try {
    if (navigationType !== 'reload') {
      try {
        sessionStorage.setItem(
          pendingRequirementLinkKey,
          window.location.pathname,
        );
      } catch {
        // The link can still be resolved when browser storage is unavailable.
      }
    }
    return {
      projectName: decodeURIComponent(projectName),
      requirementId: decodeURIComponent(requirementId),
    };
  } catch {
    // A broken percent escape is only ever a link that leads nowhere.
    return undefined;
  }
}

/**
 * The host to put in a shared link. Colleagues cannot reach `127.0.0.1`, so a
 * loopback page borrows the host's own LAN address; browsing over an address
 * that already works is the better evidence of what they can open.
 */
export function getShareOrigin(lanOrigins: readonly string[]): string {
  const { hostname, origin } = window.location;
  const isLoopback =
    hostname === '127.0.0.1' ||
    hostname === 'localhost' ||
    hostname === '::1' ||
    hostname === '[::1]';
  return isLoopback ? (lanOrigins[0] ?? origin) : origin;
}

/** Move the intended pane without asking the browser to scroll the entire
 * ancestor chain (which can move the toolbar out of the viewport). */
export function scrollWithin(
  pane: HTMLElement | null,
  target: HTMLElement | null | undefined,
  block: 'start' | 'nearest',
  behavior: ScrollBehavior = 'instant',
): void {
  if (!pane || !target || !pane.contains(target)) return;
  const paneTop = pane.getBoundingClientRect().top + pane.clientTop;
  const targetRect = target.getBoundingClientRect();
  const style = getComputedStyle(target);
  const top =
    targetRect.top - paneTop - Number.parseFloat(style.scrollMarginTop);
  let delta = top;
  if (block === 'nearest') {
    const bottom =
      targetRect.bottom - paneTop + Number.parseFloat(style.scrollMarginBottom);
    const startsAbove = top < 0;
    if (
      (!startsAbove && bottom <= pane.clientHeight) ||
      (startsAbove && bottom > pane.clientHeight)
    ) {
      return;
    }
    const fits = bottom - top <= pane.clientHeight;
    delta = startsAbove === fits ? top : bottom - pane.clientHeight;
  }
  pane.scrollTo({ top: pane.scrollTop + delta, behavior });
}

/**
 * Where the highlight line sits below the detail pane's top edge. It has to
 * clear `.requirement-card`'s 32px scroll-margin-top, or a card a tree click
 * just aligned to the top would hand the highlight back to its predecessor.
 */
const treeHighlightOffset = 40;

/**
 * The requirement the reader is currently on: the last card scrolled past the
 * highlight line, or the first card while the pane is above all of them.
 */
export function findActiveRequirementKey(
  detailPane: HTMLElement,
): string | undefined {
  const cards = detailPane.querySelectorAll<HTMLElement>(
    '[data-requirement-key]',
  );
  // The end of the pane is a hard stop — the last card can never reach the
  // highlight line — so scrolling to the bottom selects it outright.
  if (
    detailPane.scrollTop > 0 &&
    detailPane.scrollTop + detailPane.clientHeight >=
      detailPane.scrollHeight - 1
  ) {
    return cards[cards.length - 1]?.dataset.requirementKey;
  }
  const highlightLine =
    detailPane.getBoundingClientRect().top + treeHighlightOffset;
  let low = 0;
  let high = cards.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    const card = cards[middle];
    if (card && card.getBoundingClientRect().top <= highlightLine) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return cards[Math.max(0, low - 1)]?.dataset.requirementKey;
}
