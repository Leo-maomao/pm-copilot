import {
  type Doc,
  mirroredDocumentHeading,
  normalizePrototypeRoute,
  type Project,
} from '@pm-copilot/workbench-domain';
import { Lexer, type Token } from 'marked';
import { boardPrototype } from './whiteboard-view';

const stateSeparator = /\s+[/｜|]\s+/u;

/** Visible characters one full-height 720px rule column holds before widening. */
const ruleColumnCharacters = 1300;
/** Visible characters one short column below a state prototype holds. */
const stateRuleColumnCharacters = 650;

/**
 * Where a rules card sits, which decides when it adds a column: a card without
 * a visual (a pure-logic section or a text-only state) or beside a narrow
 * prototype fills a tall column, while a card below a wide prototype keeps
 * columns short so it stays close to the prototype's height.
 */
export type RulePlacement = 'logic' | 'beside' | 'below';

export interface BoardPage {
  id: string;
  title: string;
  state: string;
  logicOnly?: boolean;
  group?: {
    section: string;
    module: string;
    sectionId: number;
    moduleId: number;
  };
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

/** A standalone image or prototype link that would give a state a visual. */
function visualToken(token: Token) {
  return (
    Boolean(imageToken(token)) ||
    (token.type === 'paragraph' &&
      Boolean(
        token.tokens?.some(
          (part) => part.type === 'link' && part.text === '原型',
        ),
      ))
  );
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
  if (hasWhiteboardHierarchy(tokens, Boolean(heading)))
    return hierarchicalPages(project, doc, heading, tokens);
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
  // A requirement with no prototype link and no screenshot anywhere is a
  // text-only PRD: its headings are rule sections and its cards are rules
  // cards, not legacy page states waiting for a visual. Documents that name
  // states with `## 页面 / 状态` keep the legacy page-state parser.
  const namedStates = tokens.some(
    (token) =>
      token.type === 'heading' &&
      (token.depth === 2 || token.depth === 3) &&
      stateSeparator.test(token.text),
  );
  if (!namedStates && !tokens.some((token) => visualToken(token))) {
    const pages = hierarchicalPages(project, doc, heading, tokens);
    if (joinWhiteboardPages(pages) === doc.body) return pages;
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
      const [title, ...state] = token.text.split(stateSeparator);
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
  return pages;
}

function hasWhiteboardHierarchy(tokens: readonly Token[], hasTitle: boolean) {
  let inSection = false;
  let inModule = false;
  let hasSectionVisual = false;
  for (const token of tokens) {
    if (token.type === 'heading' && token.depth === 2) {
      inSection = !stateSeparator.test(token.text);
      inModule = false;
    } else if (inSection && token.type === 'heading' && token.depth === 3) {
      if (stateSeparator.test(token.text)) return true;
      inModule = !/^[一二三四五六七八九十]+、/u.test(token.text);
    } else if (
      inSection &&
      inModule &&
      token.type === 'heading' &&
      token.depth === 4
    ) {
      return true;
    } else if (
      inSection &&
      (imageToken(token) ||
        (token.type === 'paragraph' &&
          token.tokens?.some(
            (part) => part.type === 'link' && part.text === '原型',
          )))
    ) {
      hasSectionVisual = true;
    }
  }
  // Titled logic-only PRDs need no state headings, but keep old ## page + image
  // documents in the legacy parser even if they mirror the title.
  return (
    hasTitle &&
    !hasSectionVisual &&
    tokens.some(
      (token) =>
        token.type === 'heading' &&
        token.depth === 2 &&
        !stateSeparator.test(token.text),
    )
  );
}

function hierarchicalPages(
  project: Project,
  doc: Doc,
  heading: string,
  tokens: readonly Token[],
): BoardPage[] {
  const source = doc.body.slice(heading.length);
  if (tokens.map((token) => token.raw).join('') !== source) {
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
  let section = '';
  let module = '';
  let sectionId = -1;
  let moduleId = -1;
  let pending = heading;
  let page: BoardPage | undefined;
  function flush() {
    if (page) pages.push(page);
    page = undefined;
  }
  function begin(title: string, state: string, raw: string, logicOnly = false) {
    page = {
      id: String(pages.length),
      title,
      state,
      prefix: pending + raw,
      body: '',
      suffix: '',
      group: { section, module, sectionId, moduleId },
      ...(logicOnly ? { logicOnly: true } : {}),
    };
    pending = '';
    return page;
  }
  for (const token of tokens) {
    const shortState =
      token.type === 'heading' &&
      token.depth === 3 &&
      sectionId >= 0 &&
      stateSeparator.test(token.text);
    if (
      token.type === 'heading' &&
      (shortState || (token.depth === 4 && module))
    ) {
      flush();
      if (shortState && module) {
        module = '';
        moduleId += 1;
      }
      const [title, ...states] = token.text.split(stateSeparator);
      begin(title ?? doc.title, states.join(' / '), token.raw);
    } else if (
      token.type === 'heading' &&
      (token.depth === 2 ||
        (token.depth === 3 && !/^[一二三四五六七八九十]+、/u.test(token.text)))
    ) {
      flush();
      if (token.depth === 2) {
        section = token.text;
        module = '';
        sectionId += 1;
        moduleId += 1;
      } else {
        module = token.text;
        moduleId += 1;
      }
      pending += token.raw;
    } else {
      if (!page && !token.raw.trim()) {
        pending += token.raw;
        continue;
      }
      const current = page ?? begin('', '', '', true);
      const image = !current.logicOnly && imageToken(token);
      const binding = !current.logicOnly && prototypeToken(token, project, doc);
      if (!current.visual && !current.body.trim() && (image || binding)) {
        current.visual = binding || {
          kind: 'image',
          src: image ? image.href : '',
        };
        current.prefix += current.body + token.raw;
        current.body = '';
      } else current.body += token.raw;
    }
  }
  flush();
  const last = pages.at(-1);
  if (last) last.suffix += pending;
  return pages.length
    ? pages
    : [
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

export interface BoardSection {
  id: number;
  title: string;
  modules: { id: number; title: string; pages: BoardPage[] }[];
}

export function groupWhiteboardPages(
  pages: readonly BoardPage[],
): BoardSection[] {
  const sections: BoardSection[] = [];
  for (const page of pages) {
    const group = page.group;
    const sectionId = group?.sectionId ?? -1;
    let section = sections.at(-1);
    if (!section || section.id !== sectionId) {
      section = { id: sectionId, title: group?.section ?? '', modules: [] };
      sections.push(section);
    }
    const moduleId = group?.moduleId ?? -1;
    let module = section.modules.at(-1);
    if (!module || module.id !== moduleId) {
      module = { id: moduleId, title: group?.module ?? '', pages: [] };
      section.modules.push(module);
    }
    module.pages.push(page);
  }
  return sections;
}

export const joinWhiteboardPages = (pages: readonly BoardPage[]) =>
  pages.map((page) => page.prefix + page.body + page.suffix).join('');

/**
 * Full heading text for a state card, which is what a rename edits:
 * `界面对象 / 状态`, or just the object name when there is no state.
 */
export function boardStateHeading(page: BoardPage): string {
  return page.state ? `${page.title} / ${page.state}` : page.title;
}

/** What a board heading edit points at: a `##` section, a `###` module, or a page state heading. */
export type BoardHeadingTarget =
  | { kind: 'section'; id: number }
  | { kind: 'module'; id: number }
  | { kind: 'page'; id: string };

/** Separator between the interface object and its state in a state heading. */
export const boardStateSeparator = stateSeparator;

/** Rewrite only the text of one heading line, keeping its `#` marks and line ending. */
function replaceHeadingRaw(raw: string, text: string) {
  const match = /^( {0,3}#{1,6})[ \t]+[^\r\n]*(\r?\n|$)/.exec(raw);
  if (!match) return raw;
  const escaped = text.replace(/[\\`*_[\]~#<>]/g, '\\$&');
  return `${match[1]} ${escaped}${match[2]}${raw.slice(match[0].length)}`;
}

/**
 * Rename one heading in a requirement document. The rest of the Markdown stays
 * byte-for-byte identical, so rules, prototypes and illustrations are untouched.
 */
export function replaceBoardHeading(
  body: string,
  docTitle: string,
  target: BoardHeadingTarget,
  nextText: string,
): string {
  const text = nextText.trim().replace(/\s*\r?\n\s*/g, ' ');
  if (!text) return body;
  const heading = mirroredDocumentHeading(body, docTitle);
  const source = body.slice(heading.length);
  const tokens = Lexer.lex(source);
  if (tokens.map((token) => token.raw).join('') !== source) return body;
  let offset = heading.length;
  let sectionId = -1;
  let moduleId = -1;
  let module = '';
  let page = '';
  let pageIndex = -1;
  const replaceAt = (raw: string) =>
    body.slice(0, offset) +
    replaceHeadingRaw(raw, text) +
    body.slice(offset + raw.length);
  for (const token of tokens) {
    const shortState =
      token.type === 'heading' &&
      token.depth === 3 &&
      sectionId >= 0 &&
      stateSeparator.test(token.text);
    if (
      token.type === 'heading' &&
      (shortState || (token.depth === 4 && module))
    ) {
      page = 'titled';
      pageIndex += 1;
      if (shortState && module) {
        module = '';
        moduleId += 1;
      }
      if (target.kind === 'page' && target.id === String(pageIndex))
        return replaceAt(token.raw);
      offset += token.raw.length;
      continue;
    }
    if (
      token.type === 'heading' &&
      (token.depth === 2 ||
        (token.depth === 3 && !/^[一二三四五六七八九十]+、/u.test(token.text)))
    ) {
      if (token.depth === 2) {
        sectionId += 1;
        module = '';
        moduleId += 1;
        if (target.kind === 'section' && target.id === sectionId)
          return replaceAt(token.raw);
      } else {
        module = token.text;
        moduleId += 1;
        if (target.kind === 'module' && target.id === moduleId)
          return replaceAt(token.raw);
      }
      page = '';
      offset += token.raw.length;
      continue;
    }
    if (!page && token.raw.trim()) {
      page = 'logic';
      pageIndex += 1;
    }
    offset += token.raw.length;
  }
  return body;
}

/**
 * Rules cards keep the 720px reading measure and add columns instead of
 * stretching into one very tall card. Cards without a visual and cards beside
 * a narrow prototype (such as a phone screenshot) use the free canvas and add
 * columns without a cap; cards below a wide prototype are capped by the
 * visual's width so the card never grows wider than the visual above it.
 */
export function boardRuleColumns(
  markdown: string,
  placement: RulePlacement,
  maxColumns = Number.POSITIVE_INFINITY,
): number {
  const cap = Number.isFinite(maxColumns)
    ? Math.max(1, Math.floor(maxColumns))
    : Number.POSITIVE_INFINITY;
  if (placement === 'below' && cap <= 1) return 1;
  const visible = markdown
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}(?:#{1,6}|[-*+]|\d+\.|>)\s+/gm, '')
    .replace(/\s+/g, '');
  const perColumn =
    placement === 'below' ? stateRuleColumnCharacters : ruleColumnCharacters;
  const wanted = Math.max(1, Math.ceil(visible.length / perColumn));
  return Math.min(wanted, cap);
}

const leadingBlankLines = /^(?:[ \t]*\r?\n)+/;
const trailingLineBreaks = /(?:\r?\n[ \t]*)+$/;

/** Keep Markdown separators out of the board's rich-text editor. */
export function boardRulesContent(markdown: string): string {
  return markdown
    .replace(leadingBlankLines, '')
    .replace(trailingLineBreaks, '');
}

/** Keep authored separators outside the editor and reuse them on save. */
export function pageRulesMarkdown(page: BoardPage, markdown: string): string {
  const content = boardRulesContent(markdown);
  if (content === boardRulesContent(page.body)) return page.body;
  const leading = page.body.match(leadingBlankLines)?.[0] ?? '';
  const ending = page.body.match(trailingLineBreaks)?.[0] ?? '\n\n';
  return leading + content + ending;
}
