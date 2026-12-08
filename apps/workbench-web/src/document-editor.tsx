import { mirroredDocumentHeading } from '@pm-copilot/workbench-domain';
import { Image } from '@tiptap/extension-image';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { TableKit } from '@tiptap/extension-table';
import { Markdown as MarkdownExtension } from '@tiptap/markdown';
import {
  type Editor,
  EditorContent,
  type JSONContent,
  posToDOMRect,
  useEditor,
  useEditorState,
} from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import { StarterKit } from '@tiptap/starter-kit';
import DOMPurify from 'dompurify';
import { Bold, Code, Italic, Strikethrough } from 'lucide-react';
import { Lexer, walkTokens } from 'marked';
import { type RefObject, useLayoutEffect, useRef, useState } from 'react';
import { IconButton } from './controls';
import { DocumentBlockMenu } from './document-block-menu';
import { Markdown, safeImage, safeLink } from './markdown';

function protectsSource(body: string) {
  let protectedSource = body.includes('[此飞书块暂不支持，请查看原文]');
  walkTokens(Lexer.lex(body), (token) => {
    if (
      token.type === 'def' ||
      token.type === 'html' ||
      (token.type === 'text' &&
        /&(?!(?:lt|gt|quot|amp);)[a-zA-Z][a-zA-Z0-9]+;/.test(token.raw)) ||
      (token.type === 'link' &&
        token.tokens?.some((child) => child.type === 'image')) ||
      (token.type === 'code' && /(?:^|\n) {0,3}```/.test(token.text))
    )
      protectedSource = true;
  });
  return protectedSource;
}

export function renameMirroredHeading(
  body: string,
  currentTitle: string,
  nextTitle: string,
) {
  if (currentTitle === nextTitle || protectsSource(body)) return body;
  const heading = mirroredDocumentHeading(body, currentTitle);
  return heading
    ? `# ${nextTitle.trim().replace(/[\\`*_[\]~#<>]/g, '\\$&')}${heading.slice(heading.trimEnd().length)}${body.slice(heading.length)}`
    : body;
}

export interface RichBodyDraft {
  markdown: string;
  content: JSONContent;
}

function documentExtensions(projectId?: string) {
  return [
    StarterKit.configure({
      underline: false,
      trailingNode: false,
      link: {
        openOnClick: false,
        markdownLinks: true,
        isAllowedUri: (href, context) =>
          Boolean(safeLink(href)) && context.defaultValidate(href),
      },
    }),
    MarkdownExtension.configure({ markedOptions: { gfm: true } }),
    TableKit.configure({ table: { renderWrapper: true } }),
    TaskList,
    TaskItem.configure({ nested: true }),
    Image.extend({
      renderHTML({ node }) {
        const { alt, title, src } = node.attrs;
        const localSrc = typeof src === 'string' && safeImage(src, projectId);
        return localSrc
          ? ['img', { src: localSrc, alt, title, loading: 'lazy' }]
          : [
              'span',
              { class: 'image-placeholder' },
              `图片：${alt || '未命名'}`,
            ];
      },
    }).configure({ inline: true }),
  ];
}

export function DocumentBody({
  body,
  title,
  projectId,
  locked,
  snapshot,
  onChange,
  validator,
}: {
  body: string;
  title: string;
  projectId?: string | undefined;
  locked: boolean;
  snapshot?: RichBodyDraft | undefined;
  onChange: (body: RichBodyDraft | undefined) => void;
  validator: RefObject<(() => boolean) | undefined>;
}) {
  // The pane keys by the draft's base revision, not by the live Markdown.
  const [source] = useState(() => ({
    body,
    heading: mirroredDocumentHeading(body, title),
    protected: protectsSource(body),
    snapshot,
  }));

  if (source.protected)
    return (
      <div className="doc-body">
        <p className="doc-protected-note" role="note">
          正文暂不可编辑：包含此编辑器无法无损保存的内容。原文不会被改写。
        </p>
        <Markdown text={body} documentTitle={title} projectId={projectId} />
      </div>
    );

  return (
    <RichDocumentBody
      source={source}
      projectId={projectId}
      locked={locked}
      onChange={onChange}
      validator={validator}
    />
  );
}

function RichDocumentBody({
  source,
  projectId,
  locked,
  onChange,
  validator,
}: {
  source: {
    body: string;
    heading: string;
    snapshot?: RichBodyDraft | undefined;
  };
  projectId?: string | undefined;
  locked: boolean;
  onChange: (body: RichBodyDraft | undefined) => void;
  validator: RefObject<(() => boolean) | undefined>;
}) {
  const [extensions] = useState(() => documentExtensions(projectId));
  const original = useRef<
    ReturnType<Editor['schema']['nodeFromJSON']> | undefined
  >(undefined);
  const editor = useEditor({
    extensions,
    editable: !locked,
    content:
      source.snapshot?.content ?? source.body.slice(source.heading.length),
    contentType: source.snapshot ? 'json' : 'markdown',
    editorProps: {
      attributes: {
        class: 'markdown doc-rich-body',
        role: 'textbox',
        'aria-label': '正文',
        'aria-multiline': 'true',
        spellcheck: 'false',
      },
      handleClick: (view, _position, event) => {
        if (!view.editable || (!event.metaKey && !event.ctrlKey)) return false;
        const link =
          event.target instanceof Element
            ? event.target.closest('a[href]')
            : null;
        const href =
          link && view.dom.contains(link) && link.getAttribute('href');
        const url = href && safeLink(href);
        if (!url) return false;
        window.open(url, '_blank', 'noopener,noreferrer');
        return true;
      },
      handleKeyDown: (view, event) => {
        if (
          event.key !== 'Escape' ||
          event.isComposing ||
          view.state.selection.empty
        )
          return false;
        editor?.commands.setTextSelection(view.state.selection.to);
        return true;
      },
      transformPastedHTML: (html) =>
        DOMPurify.sanitize(html, {
          FORBID_TAGS: ['audio', 'video', 'iframe', 'source', 'input'],
          FORBID_ATTR: ['srcset', 'style'],
        }),
    },
    onUpdate: ({ editor, transaction }) => {
      if (!transaction.docChanged) return;
      original.current ??= editor.state.schema.nodeFromJSON(
        editor.markdown?.parse(source.body.slice(source.heading.length)) ??
          transaction.before.toJSON(),
      );
      const before =
        original.current.childCount === 0
          ? editor.schema.topNodeType.createAndFill()
          : original.current;
      if (before?.eq(editor.state.doc)) {
        onChange(undefined);
        return;
      }
      const markdown = editor.getMarkdown();
      onChange({
        markdown: source.heading
          ? markdown
            ? `${source.heading.trimEnd()}\n\n${markdown}`
            : source.heading.trimEnd()
          : markdown,
        content: editor.getJSON(),
      });
    },
  });

  useLayoutEffect(() => {
    editor?.setEditable(!locked, false);
  }, [editor, locked]);

  useLayoutEffect(() => {
    if (!editor) return;
    validator.current = () => {
      const markdown = editor.getMarkdown();
      const parsed = editor.markdown?.parse(markdown);
      if (protectsSource(markdown)) return false;
      if (!parsed) return false;
      // An empty editor is represented by a single empty paragraph in ProseMirror.
      const reloaded = parsed.content?.length
        ? editor.schema.nodeFromJSON(parsed)
        : editor.schema.topNodeType.createAndFill();
      return Boolean(reloaded?.eq(editor.state.doc));
    };
    return () => {
      validator.current = undefined;
    };
  }, [editor, validator]);

  return (
    <div className="doc-body">
      <EditorContent editor={editor} />
      {editor && !locked && (
        <>
          <DocumentBlockMenu editor={editor} />
          <SelectionTools editor={editor} />
        </>
      )}
    </div>
  );
}

function SelectionTools({ editor }: { editor: Editor }) {
  const scrollTarget = editor.view.dom.closest<HTMLElement>('.document-scroll');
  const { bold, italic, strike, code } = useEditorState({
    editor,
    selector: ({ editor }) => ({
      bold: editor.isActive('bold'),
      italic: editor.isActive('italic'),
      strike: editor.isActive('strike'),
      code: editor.isActive('code'),
    }),
  });
  const tools = [
    {
      label: '加粗',
      icon: Bold,
      active: bold,
      toggle: () => editor.chain().focus().toggleBold().run(),
    },
    {
      label: '斜体',
      icon: Italic,
      active: italic,
      toggle: () => editor.chain().focus().toggleItalic().run(),
    },
    {
      label: '删除线',
      icon: Strikethrough,
      active: strike,
      toggle: () => editor.chain().focus().toggleStrike().run(),
    },
    {
      label: '行内代码',
      icon: Code,
      active: code,
      toggle: () => editor.chain().focus().toggleCode().run(),
    },
  ];
  return (
    <BubbleMenu
      editor={editor}
      className="doc-selection-tools"
      role="group"
      aria-label="文字格式"
      appendTo={() => editor.view.dom.closest('.doc-body') ?? document.body}
      getReferencedVirtualElement={() => ({
        contextElement: editor.view.dom,
        getBoundingClientRect: () =>
          posToDOMRect(
            editor.view,
            editor.state.selection.from,
            editor.state.selection.to,
          ),
      })}
      options={{
        placement: 'top',
        offset: 8,
        hide: true,
        ...(scrollTarget ? { scrollTarget } : {}),
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          editor
            .chain()
            .focus()
            .setTextSelection(editor.state.selection.to)
            .run();
        }
      }}
    >
      {tools.map(({ label, icon: Icon, active, toggle }) => (
        <IconButton
          key={label}
          label={label}
          aria-pressed={active}
          onMouseDown={(event) => event.preventDefault()}
          onClick={toggle}
        >
          <Icon size={15} aria-hidden="true" />
        </IconButton>
      ))}
    </BubbleMenu>
  );
}
