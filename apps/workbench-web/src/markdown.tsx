import { Lexer, type Token, type Tokens } from 'marked';
import { type ReactNode, useMemo } from 'react';

export function sectionId(value: string) {
  return `section-${value
    .trim()
    .toLowerCase()
    .replace(/[^\p{Letter}\p{Number}]+/gu, '-')
    .replace(/^-|-$/g, '')}`;
}

function decodeAnchor(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function inlineMarkdownText(value: string) {
  function flatten(tokens: Token[]): string {
    return tokens
      .map((token) => {
        const part = token as Tokens.Generic;
        return Array.isArray(part.tokens)
          ? flatten(part.tokens)
          : (part.text ?? '');
      })
      .join('');
  }
  return flatten(Lexer.lexInline(value));
}

/** Find a rendered document heading by its anchor, id or visible text. */
export function headingElement(root: ParentNode, section: string) {
  const raw = decodeAnchor(section.replace(/^#/, '')).trim();
  if (!raw) return undefined;
  const target = raw.startsWith('section-') ? raw : sectionId(raw);
  const displayed = sectionId(inlineMarkdownText(raw));
  const headings = Array.from(
    root.querySelectorAll<HTMLElement>('.doc-body :is(h1, h2, h3, h4, h5, h6)'),
  );
  return headings.find(
    (heading) =>
      heading.id === target ||
      sectionId(heading.textContent ?? '') === target ||
      sectionId(heading.textContent ?? '') === displayed,
  );
}

/** Scroll a heading below the reading surface edge, using its CSS margin. */
export function scrollToHeading(container: HTMLElement, heading: HTMLElement) {
  const margin =
    Number.parseFloat(getComputedStyle(heading).scrollMarginTop) || 16;
  container.scrollTop +=
    heading.getBoundingClientRect().top -
    container.getBoundingClientRect().top -
    margin;
}

export function safeLink(value: string) {
  if (value.startsWith('#')) return value;
  try {
    const link = new URL(value, window.location.origin);
    return ['https:', 'http:', 'mailto:'].includes(link.protocol)
      ? link.href
      : undefined;
  } catch {
    return undefined;
  }
}

export function safeImage(value: string, projectId?: string | undefined) {
  if (projectId && /^(?:\.\/)?assets\/[a-z0-9_.-]+$/i.test(value)) {
    return `/api/assets/${encodeURIComponent(projectId)}/${encodeURIComponent(value.split('/').at(-1) ?? '')}`;
  }
  try {
    const image = new URL(value, window.location.origin);
    return image.origin === window.location.origin &&
      image.pathname.startsWith('/api/assets/')
      ? image.href
      : undefined;
  } catch {
    return undefined;
  }
}

function textKey(text: string, index: number) {
  return `${text}:${index}`;
}

function tokenKey(token: Token, index: number) {
  return `${token.raw.slice(0, 100)}:${index}`;
}

function renderChildren(tokens: Token[] = [], projectId?: string | undefined) {
  return tokens.map((token, index) => (
    <Node key={tokenKey(token, index)} token={token} projectId={projectId} />
  ));
}

function renderCell(cell: Tokens.TableCell, projectId?: string | undefined) {
  return renderChildren(cell.tokens, projectId);
}

function Node({
  token,
  projectId,
}: {
  token: Token;
  projectId?: string | undefined;
}): ReactNode {
  const value = token as Tokens.Generic;
  switch (value.type) {
    case 'heading': {
      const level = Math.max(1, Math.min(6, value.depth));
      const Heading = `h${level}` as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
      return (
        <Heading id={sectionId(inlineMarkdownText(value.text))}>
          {renderChildren(value.tokens, projectId)}
        </Heading>
      );
    }
    case 'paragraph':
      return <p>{renderChildren(value.tokens, projectId)}</p>;
    case 'text':
      return Array.isArray(value.tokens)
        ? renderChildren(value.tokens, projectId)
        : value.text;
    case 'escape':
      return value.text;
    case 'strong':
      return <strong>{renderChildren(value.tokens, projectId)}</strong>;
    case 'em':
      return <em>{renderChildren(value.tokens, projectId)}</em>;
    case 'del':
      return <s>{renderChildren(value.tokens, projectId)}</s>;
    case 'codespan':
      return <code>{value.text}</code>;
    case 'code':
      return (
        <pre>
          <code>{value.text}</code>
        </pre>
      );
    case 'blockquote':
      return <blockquote>{renderChildren(value.tokens, projectId)}</blockquote>;
    case 'hr':
      return <hr />;
    case 'br':
      return <br />;
    case 'html':
      return /^<br\s*\/?>$/i.test(token.raw.trim()) ? <br /> : null;
    case 'link': {
      const href = safeLink(value.href);
      return href ? (
        <a
          href={href}
          title={value.title}
          target={href.startsWith('#') ? undefined : '_blank'}
          rel="noreferrer"
        >
          {renderChildren(value.tokens, projectId)}
        </a>
      ) : (
        renderChildren(value.tokens, projectId)
      );
    }
    case 'image': {
      const src = safeImage(value.href, projectId);
      return src ? (
        <img src={src} alt={value.text} title={value.title} loading="lazy" />
      ) : (
        <span className="image-placeholder">
          图片：{value.text || '未命名'}
        </span>
      );
    }
    case 'list': {
      const list = value as Tokens.List;
      const items = list.items.map((item, index) => (
        <li key={tokenKey(item, index)}>
          {item.task && (
            <span role="img" aria-label={item.checked ? '已完成' : '未完成'}>
              {item.checked ? '☑ ' : '☐ '}
            </span>
          )}
          {renderChildren(item.tokens, projectId)}
        </li>
      ));
      return list.ordered ? (
        <ol start={list.start || 1}>{items}</ol>
      ) : (
        <ul>{items}</ul>
      );
    }
    case 'table': {
      const table = value as Tokens.Table;
      return (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                {table.header.map((cell, index) => (
                  <th scope="col" key={textKey(cell.text, index)}>
                    {renderCell(cell, projectId)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row, rowIndex) => (
                <tr
                  key={textKey(
                    row.map((cell) => cell.text).join('|'),
                    rowIndex,
                  )}
                >
                  {row.map((cell, index) => (
                    <td key={textKey(cell.text, index)}>
                      {renderCell(cell, projectId)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }
    default:
      return null;
  }
}

export function Markdown({
  text,
  omitTitle = false,
  documentTitle,
  projectId,
}: {
  text: string;
  omitTitle?: boolean;
  documentTitle?: string;
  projectId?: string | undefined;
}) {
  const tokens = useMemo(() => {
    const result = Lexer.lex(text);
    const [first] = result;
    if (
      first?.type === 'heading' &&
      first.depth === 1 &&
      (omitTitle ||
        (documentTitle !== undefined &&
          first.text.trim() === documentTitle.trim()))
    ) {
      return result.slice(1);
    }
    return result;
  }, [text, omitTitle, documentTitle]);

  return <div className="markdown">{renderChildren(tokens, projectId)}</div>;
}
