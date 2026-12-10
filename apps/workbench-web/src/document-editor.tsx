import { mirroredDocumentHeading } from '@pm-copilot/workbench-domain';
import { Image } from '@tiptap/extension-image';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { TableKit } from '@tiptap/extension-table';
import { Markdown as MarkdownExtension } from '@tiptap/markdown';
import {
  NodeSelection,
  TextSelection,
  type Transaction,
} from '@tiptap/pm/state';
import { isInTable } from '@tiptap/pm/tables';
import {
  type Editor,
  EditorContent,
  type JSONContent,
  posToDOMRect,
  useEditor,
} from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import { StarterKit } from '@tiptap/starter-kit';
import DOMPurify from 'dompurify';
import { Trash2 } from 'lucide-react';
import { Lexer, walkTokens } from 'marked';
import {
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { IconButton } from './controls';
import { DocumentBlockMenu } from './document-block-menu';
import { DocumentFormatting, InlineFormatButtons } from './document-formatting';
import { uploadDocumentImage } from './document-images';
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

function clipboardImages(clipboard: DataTransfer | null): File[] {
  const images = Array.from(clipboard?.items ?? [])
    .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
    .map((item) => item.getAsFile())
    .filter((file): file is File => Boolean(file));

  for (const file of Array.from(clipboard?.files ?? [])) {
    if (
      file.type.startsWith('image/') &&
      !images.some(
        (image) => image.name === file.name && image.size === file.size,
      )
    )
      images.push(file);
  }

  if (images.length) return images;
  const html = clipboard?.getData('text/html');
  if (!html) return images;

  const document = new DOMParser().parseFromString(html, 'text/html');
  for (const [index, image] of Array.from(document.images).entries()) {
    const source = image.getAttribute('src') ?? '';
    const match =
      /^data:(image\/(?:png|jpeg|webp|gif));base64,([\s\S]+)$/i.exec(source);
    if (!match?.[1] || !match[2]) continue;

    try {
      const bytes = Uint8Array.from(atob(match[2]), (character) =>
        character.charCodeAt(0),
      );
      const type = match[1].toLowerCase();
      const extension = type === 'image/jpeg' ? 'jpg' : type.slice(6);
      const name = image.alt.trim() || `pasted-image-${index + 1}`;
      const file = new File([bytes], `${name}.${extension}`, {
        type,
      });
      if (
        !images.some(
          (existing) =>
            existing.name === file.name && existing.size === file.size,
        )
      )
        images.push(file);
    } catch {
      // Ignore malformed data URLs and let normal rich-text paste continue.
    }
  }

  return images;
}

export function DocumentBody({
  revision,
  body,
  title,
  projectId,
  locked,
  snapshot,
  onChange,
  validator,
  toolbarHost,
  onNotice,
  insertImageRef,
}: {
  revision: string;
  body: string;
  title: string;
  projectId?: string | undefined;
  locked: boolean;
  snapshot?: RichBodyDraft | undefined;
  onChange: (body: RichBodyDraft | undefined) => void;
  validator: RefObject<(() => boolean) | undefined>;
  toolbarHost?: HTMLElement | null | undefined;
  onNotice: (message: string) => void;
  insertImageRef?: RefObject<
    ((path: string, alt: string) => boolean) | undefined
  >;
}) {
  // The pane keys by the draft's base revision, not by the live Markdown.
  const [source] = useState(() => ({
    revision,
    body,
    heading: mirroredDocumentHeading(body, title),
    protected: protectsSource(body),
    snapshot,
  }));
  const displayedBody = source.revision === revision ? source.body : body;

  if (source.protected)
    return (
      <div className="doc-body">
        <p className="doc-protected-note" role="note">
          正文暂不可编辑：包含此编辑器无法无损保存的内容。原文不会被改写。
        </p>
        <Markdown
          text={displayedBody}
          documentTitle={title}
          projectId={projectId}
        />
      </div>
    );

  return (
    <RichDocumentBody
      source={source}
      revision={revision}
      body={body}
      title={title}
      projectId={projectId}
      locked={locked}
      onChange={onChange}
      validator={validator}
      toolbarHost={toolbarHost}
      onNotice={onNotice}
      {...(insertImageRef ? { insertImageRef } : {})}
    />
  );
}

function RichDocumentBody({
  source,
  revision,
  body,
  title,
  projectId,
  locked,
  onChange,
  validator,
  toolbarHost,
  onNotice,
  insertImageRef,
}: {
  source: {
    revision: string;
    body: string;
    heading: string;
    snapshot?: RichBodyDraft | undefined;
  };
  revision: string;
  body: string;
  title: string;
  projectId?: string | undefined;
  locked: boolean;
  onChange: (body: RichBodyDraft | undefined) => void;
  validator: RefObject<(() => boolean) | undefined>;
  toolbarHost?: HTMLElement | null | undefined;
  onNotice: (message: string) => void;
  insertImageRef?: RefObject<
    ((path: string, alt: string) => boolean) | undefined
  >;
}) {
  const [extensions] = useState(() => documentExtensions(projectId));
  const [baseRevision, setBaseRevision] = useState(source.revision);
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
        const image =
          event.target instanceof HTMLImageElement
            ? event.target
            : event.target instanceof Element
              ? event.target.closest('img')
              : null;
        if (view.editable && image && view.dom.contains(image)) {
          const position = view.posAtDOM(image, 0);
          const node = view.state.doc.nodeAt(position);
          if (node?.type.name === 'image') {
            view.dispatch(
              view.state.tr.setSelection(
                NodeSelection.create(view.state.doc, position),
              ),
            );
            return true;
          }
        }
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
        if (event.isComposing || event.keyCode === 229) return false;
        // GFM table cells only support a single line. Enter never inserts a break.
        if (event.key === 'Enter' && isInTable(view.state)) {
          editor?.commands.goToNextCell();
          return true;
        }
        if (event.key !== 'Escape' || view.state.selection.empty) return false;
        editor?.commands.setTextSelection(view.state.selection.to);
        return true;
      },
      transformPastedHTML: (html) =>
        DOMPurify.sanitize(html, {
          FORBID_TAGS: ['audio', 'video', 'iframe', 'source', 'input'],
          FORBID_ATTR: ['srcset', 'style'],
        }),
      handlePaste: (view, event) => {
        const images = clipboardImages(event.clipboardData);
        if (!images.length) return false;
        if (!projectId) {
          event.preventDefault();
          onNotice('图片粘贴失败：未选择项目');
          return true;
        }
        event.preventDefault();
        let bookmark = view.state.selection.getBookmark();
        const trackPosition = ({
          transaction,
        }: {
          transaction: Transaction;
        }) => {
          bookmark = bookmark.map(transaction.mapping);
        };
        editor?.on('transaction', trackPosition);
        void Promise.all(
          images.map(async (file) => ({
            file,
            path: await uploadDocumentImage(projectId, file),
          })),
        )
          .then((uploads) => {
            if (view.isDestroyed) return;
            const imageNodes = uploads.flatMap(({ file, path }) => {
              const image = view.state.schema.nodes.image?.create({
                src: path,
                alt: file.name.replace(/\.[^.]+$/, '') || '粘贴的图片',
              });
              return image ? [image] : [];
            });
            if (!imageNodes.length) {
              onNotice('图片已上传，但未能插入当前文档');
              return;
            }
            const selection = bookmark.resolve(view.state.doc);
            const transaction = view.state.tr.replaceWith(
              selection.from,
              selection.to,
              imageNodes,
            );
            view.dispatch(transaction.scrollIntoView());
            onNotice('图片已插入文档');
          })
          .catch((error: unknown) =>
            onNotice(
              error instanceof Error ? error.message : '图片粘贴失败，请重试',
            ),
          )
          .finally(() => editor?.off('transaction', trackPosition));
        return true;
      },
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

  useEffect(() => {
    if (!editor || baseRevision === revision) return;
    const heading = mirroredDocumentHeading(body, title);
    const content = editor.markdown?.parse(body.slice(heading.length));
    if (!content) return;
    const parsed = editor.schema.nodeFromJSON(content);
    if (!parsed.eq(editor.state.doc))
      editor.commands.setContent(content, { emitUpdate: false });
    original.current = parsed;
    setBaseRevision(revision);
  }, [baseRevision, body, editor, revision, title]);

  useLayoutEffect(() => {
    editor?.setEditable(!locked, false);
  }, [editor, locked]);

  useLayoutEffect(() => {
    if (!editor || !insertImageRef) return;
    insertImageRef.current = (path, alt) => {
      const image = editor.state.schema.nodes.image?.create({ src: path, alt });
      const paragraph = editor.state.schema.nodes.paragraph?.create(
        null,
        image,
      );
      if (!image || !paragraph || editor.isDestroyed) return false;
      const { state, view } = editor;
      const { $from } = state.selection;
      const at = $from.depth >= 1 ? $from.after(1) : $from.end(0);
      const transaction = state.tr.insert(at, paragraph);
      transaction.setSelection(
        TextSelection.near(transaction.doc.resolve(at + 2)),
      );
      view.dispatch(transaction.scrollIntoView());
      editor.commands.focus();
      return true;
    };
    return () => {
      insertImageRef.current = undefined;
    };
  }, [editor, insertImageRef]);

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
      return Boolean(
        reloaded &&
          (reloaded.eq(editor.state.doc) ||
            editor.markdown?.serialize(reloaded.toJSON()) === markdown),
      );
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
          {toolbarHost &&
            createPortal(
              <DocumentFormatting
                editor={editor}
                projectId={projectId}
                onNotice={onNotice}
              />,
              toolbarHost,
            )}
          <DocumentBlockMenu editor={editor} />
          <SelectionTools editor={editor} />
          <ImageSelectionTools editor={editor} />
        </>
      )}
    </div>
  );
}

function ImageSelectionTools({ editor }: { editor: Editor }) {
  const scrollTarget = editor.view.dom.closest<HTMLElement>('.document-scroll');
  return (
    <BubbleMenu
      editor={editor}
      pluginKey="imageSelectionMenu"
      className="doc-selection-tools"
      role="group"
      aria-label="图片操作"
      appendTo={() => editor.view.dom.closest('.doc-body') ?? document.body}
      options={{
        placement: 'top',
        offset: 8,
        hide: true,
        ...(scrollTarget ? { scrollTarget } : {}),
      }}
      shouldShow={({ state }) =>
        state.selection instanceof NodeSelection &&
        state.selection.node.type.name === 'image'
      }
    >
      <IconButton
        label="删除图片"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => editor.chain().focus().deleteSelection().run()}
      >
        <Trash2 size={15} aria-hidden="true" />
      </IconButton>
    </BubbleMenu>
  );
}

function SelectionTools({ editor }: { editor: Editor }) {
  const scrollTarget = editor.view.dom.closest<HTMLElement>('.document-scroll');
  return (
    <BubbleMenu
      editor={editor}
      pluginKey="textSelectionMenu"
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
      shouldShow={({ state }) => {
        const { selection } = state;
        return (
          editor.view.hasFocus() &&
          selection instanceof TextSelection &&
          !selection.empty &&
          selection.$from.parent.inlineContent
        );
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
      <InlineFormatButtons editor={editor} />
    </BubbleMenu>
  );
}
