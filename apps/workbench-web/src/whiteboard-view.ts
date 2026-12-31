import type { Doc, Project } from '@pm-copilot/workbench-domain';
import { apiProject, documentLinkPath, readDeepLink } from './state';

const storageKey = 'pm-copilot.whiteboard.view.v1';
export type Camera = { x: number; y: number; zoom: number };
export interface BoardView {
  open: boolean;
  search: boolean;
  query: string;
  project?: string;
  document?: string;
  camera?: Camera | undefined;
  surface?: string | undefined;
  state?: string | undefined;
  projectsTop?: number;
  documentsTop?: number;
}
export const canvasPath = (project: string, doc: string) =>
  `/canvas${documentLinkPath(project, doc)}`;
export const canvasLink = () => readDeepLink(location.pathname);
export const clampZoom = (zoom: number) =>
  Math.min(500, Math.max(10, Math.round(zoom * 100) / 100));

/** Local calendar date for a requirement; requirements cross years, so always full. */
export function formatDocumentTime(value: string | undefined) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}/${month}/${day}`;
}

/**
 * Requirements are listed newest first, so a freshly written one sits on top.
 * Equal timestamps keep their stored order.
 */
export function newestDocumentsFirst(documents: readonly Doc[]): Doc[] {
  return [...documents].sort(
    (left, right) =>
      (right.updatedAt ? Date.parse(right.updatedAt) : 0) -
      (left.updatedAt ? Date.parse(left.updatedAt) : 0),
  );
}

export function readBoardView(): BoardView {
  try {
    const raw: Partial<BoardView> = JSON.parse(
      localStorage.getItem(storageKey) ?? '{}',
    );
    const camera = raw.camera;
    return {
      ...raw,
      open: raw.open === true,
      search: raw.search === true,
      query: typeof raw.query === 'string' ? raw.query : '',
      ...(camera && [camera.x, camera.y, camera.zoom].every(Number.isFinite)
        ? { camera: { ...camera, zoom: clampZoom(camera.zoom) } }
        : { camera: undefined }),
    } as BoardView;
  } catch {
    return { open: false, search: false, query: '' };
  }
}
export function writeBoardView(view: BoardView) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(view));
  } catch {
    /* View remains usable without storage. */
  }
}

export function boardPrototype(
  project: Project,
  doc: Doc,
  surface?: string,
  state?: string,
) {
  const route = doc.prototypeRoute;
  const intended = surface ?? route?.surfaceId ?? '';
  const html = project.htmlPrototype;
  const htmlChoice = html?.surfaces?.find((item) => item.id === intended);
  const structured = project.prototype.surfaces.filter(
    (item) => item.pages.length,
  );
  const explicitlyStructured = surface === undefined && !!route?.pageId;
  const structuredChoice = structured.find((item) => item.id === intended);
  const htmlOptions = html
    ? [
        { id: '', name: html.label },
        ...(html.surfaces ?? []).map(({ id, label }) => ({ id, name: label })),
      ]
    : [];
  const surfaces = [
    ...htmlOptions,
    ...structured
      .filter((item) => !htmlOptions.some((entry) => entry.id === item.id))
      .map(({ id, name }) => ({ id, name })),
  ];
  if (
    html &&
    !explicitlyStructured &&
    (!structuredChoice || htmlChoice || !intended)
  ) {
    const frame = htmlChoice ?? html;
    const selected = htmlChoice?.id ?? '';
    const query = new URLSearchParams({ v: frame.revision });
    if (selected) query.set('surface', selected);
    const target =
      selected === (route?.surfaceId ?? '') ? route?.route : undefined;
    if (target) query.set('route', target);
    return {
      width: frame.width,
      height: frame.height,
      title: frame.label,
      surface: selected,
      surfaces,
      states: [],
      state: undefined,
      src: `${apiProject(project.id)}/prototype?${query}${target?.startsWith('#') ? target : ''}`,
    };
  }
  const frame = structuredChoice ?? structured[0];
  if (!frame) return;
  const page =
    frame.pages.find((item) => item.id === route?.pageId) ?? frame.pages[0];
  if (!page) return;
  const active = state ?? route?.state;
  const selected =
    active && page.states.includes(active) ? active : page.states[0];
  const query = new URLSearchParams({
    page: page.id,
    v: project.prototype.revision,
  });
  if (selected) query.set('state', selected);
  return {
    width: frame.width,
    height: frame.height,
    title: page.title,
    surface: frame.id,
    surfaces,
    states: page.states,
    state: selected,
    src: `/preview/${encodeURIComponent(project.id)}/${encodeURIComponent(frame.id)}?${query}`,
  };
}
