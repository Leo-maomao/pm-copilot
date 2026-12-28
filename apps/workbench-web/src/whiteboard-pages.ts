import {
  type Doc,
  mirroredDocumentHeading,
  normalizePrototypeRoute,
  type Project,
} from '@pm-copilot/workbench-domain';
import { Lexer, type Token } from 'marked';
import { boardPrototype } from './whiteboard-view';

export interface BoardPage {
  id: string;
  title: string;
  state: string;
  /** Original Markdown is partitioned exactly; only rules are editable. */
  prefix: string;
  body: string;
  suffix: string;
  visual?: {
    kind: 'image' | 'frame';
    src: string;
    width?: number;
    height?: number;
  };
}

function imageToken(token: Token) {
  if (token.type !== 'paragraph' || !token.tokens) return;
  const meaningful = token.tokens.filter(
    (entry) => entry.type !== 'text' || entry.text.trim(),
  );
  if (meaningful.length === 1 && meaningful[0]?.type === 'image')
    return meaningful[0];
}

function prototypeToken(token: Token, project: Project, doc: Doc) {
  if (token.type !== 'paragraph' || token.tokens?.length !== 1) return;
  const link = token.tokens[0];
  if (link?.type !== 'link' || link.text !== '原型') return;
  // Harness bindings refer only to this project's existing sandbox endpoints.
  let url: URL;
  try {
    url = new URL(link.href, 'http://workbench.invalid');
  } catch {
    return;
  }
  if (url.origin !== 'http://workbench.invalid') return;
  if (
    url.pathname !== `/api/projects/${encodeURIComponent(project.id)}/prototype`
  )
    return;
  const surfaceId = url.searchParams.get('surface') ?? undefined;
  if (
    surfaceId &&
    !project.htmlPrototype?.surfaces?.some(
      (surface) => surface.id === surfaceId,
    )
  )
    return;
  const route = url.searchParams.get('route');
  if (route && !normalizePrototypeRoute({ route })) return;
  const frame = boardPrototype(project, {
    ...doc,
    prototypeRoute: {
      ...(surfaceId ? { surfaceId } : {}),
      ...(route ? { route } : {}),
    },
  });
  if (!frame) return;
  return {
    kind: 'frame' as const,
    src: frame.src,
    width: frame.width,
    height: frame.height,
  };
}

function generatedImageCaption(value: string) {
  return /^(?:image[-_]|migrated[-_]|[a-f0-9]{16,}|[a-z0-9]+(?:[-_][a-z0-9]+)+$)/iu.test(
    value,
  );
}

/** Group Markdown into page and state units while preserving every source token in order. */
export function whiteboardPages(project: Project, doc: Doc): BoardPage[] {
  const heading = mirroredDocumentHeading(doc.body, doc.title);
  const tokens = Lexer.lex(doc.body.slice(heading.length));
  if (
    tokens.map((token) => token.raw).join('') !== doc.body.slice(heading.length)
  ) {
    return [
      {
        id: '0',
        title: doc.title,
        state: '',
        prefix: '',
        body: doc.body,
        suffix: '',
      },
    ];
  }
  const pages: BoardPage[] = [];
  let page: BoardPage = {
    id: '0',
    title: doc.title,
    state: '',
    prefix: heading,
    body: '',
    suffix: '',
  };
  let hasPageHeading = false;
  let hasVisual = false;
  function flush() {
    if (!page.prefix && !page.body && !page.visual) return;
    pages.push(page);
    page = {
      id: String(pages.length),
      title: page.title,
      state: '',
      prefix: '',
      body: '',
      suffix: '',
    };
    hasVisual = false;
  }
  for (const token of tokens) {
    if (token.type === 'heading' && token.depth === 2) {
      if (page.body.trim() || page.visual || hasPageHeading) {
        flush();
      }
      const [title, ...state] = token.text.split(/\s+[/｜|]\s+/u);
      page.title = title ?? doc.title;
      page.state = state.join(' / ');
      if (page.visual && !page.body.trim()) flush();
      page.prefix += page.body + token.raw;
      page.body = '';
      hasPageHeading = true;
      continue;
    }
    const image = imageToken(token);
    const binding = prototypeToken(token, project, doc);
    if (image || binding) {
      if (hasVisual) flush();
      const meaningfulCaption =
        image?.text && !generatedImageCaption(image.text);
      if (!page.state && meaningfulCaption && image.text !== page.title)
        page.state = image.text;
      if (hasPageHeading && page.body.trim()) {
        const prose = Lexer.lex(page.body);
        const imageAfterHeading = prose.some(
          (part) => part.type === 'heading' && part.depth >= 3,
        );
        if (imageAfterHeading) {
          flush();
          page.visual = binding ?? { kind: 'image', src: image?.href ?? '' };
          page.prefix += token.raw;
          hasVisual = true;
          continue;
        }
        if (hasVisual) flush();
        page.visual = binding ?? { kind: 'image', src: image?.href ?? '' };
        page.prefix += page.body + token.raw;
        page.body = '';
        hasVisual = true;
        continue;
      } else {
        page.visual = binding ?? { kind: 'image', src: image?.href ?? '' };
        page.prefix += page.body + token.raw;
        page.body = '';
        hasVisual = true;
      }
      continue;
    }
    page.body += token.raw;
  }
  flush();
  if (!pages.length)
    pages.push({
      id: '0',
      title: doc.title,
      state: '',
      prefix: heading,
      body: doc.body.slice(heading.length),
      suffix: '',
    });
  // Legacy text-only requirements still have an explicit, authored default page.
  if (!pages.some((entry) => entry.visual)) {
    const prototype = boardPrototype(project, doc);
    const first = pages[0];
    if (prototype && first)
      first.visual = {
        kind: 'frame',
        src: prototype.src,
        width: prototype.width,
        height: prototype.height,
      };
  }
  return pages;
}

export const joinWhiteboardPages = (pages: readonly BoardPage[]) =>
  pages.map((page) => page.prefix + page.body + page.suffix).join('');

/** Markdown editor output omits trailing newlines; preserve each original boundary. */
export function pageRulesMarkdown(page: BoardPage, markdown: string): string {
  if (markdown === page.body) return markdown;
  const leading = page.body.match(/^(?:[ \t]*\r?\n)+/)?.[0] ?? '';
  const ending = page.body.match(/(?:\r?\n[ \t]*)+$/)?.[0] ?? '\n\n';
  return (
    leading +
    markdown.replace(/^(?:[ \t]*\r?\n)+/, '').replace(/(?:\r?\n[ \t]*)+$/, '') +
    ending
  );
}
