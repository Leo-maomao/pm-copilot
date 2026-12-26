import { mirroredDocumentHeading } from '@pm-copilot/workbench-domain';
import { Image } from '@tiptap/extension-image';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { TableKit } from '@tiptap/extension-table';
import { Markdown as MarkdownExtension } from '@tiptap/markdown';
import { closeHistory } from '@tiptap/pm/history';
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
import { useLayoutEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { IconButton } from './controls';
import { DocumentBlockMenu } from './document-block-menu';
import { DocumentFormatting, InlineFormatButtons } from './document-formatting';
import { uploadDocumentImage } from './document-images';
import { OrderedListFlow } from './document-lists';
import { Markdown, safeImage, safeLink } from './markdown';

function protectsSource(body: string) {
  // Blocks the editor cannot round-trip safely are preserved read-only.
  let protectedSource = body.includes('[此块暂不支持，请查看原文]');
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
  validate: () => boolean;
}

export interface DocumentImageInsertion {
  insert(path: string, alt: string): boolean;
  cancel(): void;
}

export type PrepareImageInsertion = () => DocumentImageInsertion | undefined;

/**
 * Markdown parsing emits bare image nodes at the top level and inside list
 * items, while the schema keeps images inline inside a paragraph. Left bare,
 * Backspace cannot join neighbouring blocks (ProseMirror throws and the key is
 * swallowed) and serialization no longer round-trips, blocking saves.
 */
function normalizeMarkdownImages(
  parsed: JSONContent,
  parent?: string,
): JSONContent {
  // An empty list item ("2. ") parses with no content while the schema keeps
  // one empty paragraph; without this the document never round-trips.
  if (parsed.type === 'listItem' && !parsed.content?.length)
    return { ...parsed, content: [{ type: 'paragraph' }] };
  if (!parsed.content?.length) return parsed;
  const content: JSONContent[] = [];
  for (const node of parsed.content) {
    content.push(
      node.type === 'image' && parent !== 'paragraph'
        ? { type: 'paragraph', content: [node] }
        : normalizeMarkdownImages(node, node.type),
    );
  }
  return { ...parsed, content };
}

function parseMarkdownBody(
  manager: Editor['markdown'],
  markdown: string,
): JSONContent | undefined {
  if (!manager) return undefined;
  return normalizeMarkdownImages(manager.parse(markdown));
}

/** Normalize the freshly mounted document, which parsed Markdown directly. */
function nestBareImages(editor: Editor) {
  const parsed = normalizeMarkdownImages(editor.state.doc.toJSON());
  const next = editor.schema.nodeFromJSON(parsed);
  if (next.eq(editor.state.doc)) return;
  const transaction = editor.state.tr
    .replaceWith(0, editor.state.doc.content.size, next.content)
    .setMeta('preventUpdate', true)
    .setMeta('addToHistory', false);
  editor.view.dispatch(transaction);
}

function validateBody(
  schema: Editor['schema'],
  manager: Editor['markdown'],
  markdown: string,
  content: JSONContent,
) {
  try {
    if (!manager || protectsSource(markdown)) return false;
    const parsed = parseMarkdownBody(manager, markdown);
    if (!parsed) return false;
    const reloaded = parsed.content?.length
      ? schema.nodeFromJSON(parsed)
      : schema.topNodeType.createAndFill();
    return Boolean(reloaded?.eq(schema.nodeFromJSON(content)));
  } catch {
    return false;
  }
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
    OrderedListFlow,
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
  draftBody,
  projectId,
  locked,
  preserveDraft,
  snapshot,
  onChange,
  onCompositionChange,
  onImageInsertionChange,
  toolbarHost,
  minimal = false,
  onNotice,
}: {
  revision: string;
  body: string;
  title: string;
  draftBody?: string | undefined;
  projectId?: string | undefined;
  locked: boolean;
  preserveDraft: boolean;
  snapshot?: RichBodyDraft | undefined;
  onChange: (body: RichBodyDraft | undefined) => void;
  onCompositionChange: (isComposing: boolean) => void;
  onImageInsertionChange: (prepare?: PrepareImageInsertion) => void;
  minimal?: boolean;
  toolbarHost?: HTMLElement | null | undefined;
  onNotice: (message: string) => void;
}) {
  const protectedSource = useMemo(() => protectsSource(body), [body]);
  if (protectedSource)
    return (
      <div className="doc-body">
        {!minimal && (
          <p className="doc-protected-note" role="note">
            正文暂不可编辑：包含此编辑器无法无损保存的内容。原文不会被改写。
          </p>
        )}
        <Markdown text={body} documentTitle={title} projectId={projectId} />
      </div>
    );

  return (
    <RichDocumentBody
      revision={revision}
      body={body}
      title={title}
      draftBody={draftBody}
      projectId={projectId}
      locked={locked}
      preserveDraft={preserveDraft}
      onChange={onChange}
      onCompositionChange={onCompositionChange}
      snapshot={snapshot}
      onImageInsertionChange={onImageInsertionChange}
      toolbarHost={toolbarHost}
      minimal={minimal}
      onNotice={onNotice}
    />
  );
}

function RichDocumentBody({
  revision,
  body,
  title,
  draftBody,
  projectId,
  locked,
  preserveDraft,
  snapshot,
  onChange,
  onCompositionChange,
  onImageInsertionChange,
  toolbarHost,
  minimal = false,
  onNotice,
}: {
  revision: string;
  body: string;
  title: string;
  draftBody?: string | undefined;
  projectId?: string | undefined;
  locked: boolean;
  preserveDraft: boolean;
  snapshot?: RichBodyDraft | undefined;
  onChange: (body: RichBodyDraft | undefined) => void;
  onCompositionChange: (isComposing: boolean) => void;
  onImageInsertionChange: (prepare?: PrepareImageInsertion) => void;
  minimal?: boolean;
  toolbarHost?: HTMLElement | null | undefined;
  onNotice: (message: string) => void;
}) {
  const extensions = useMemo(() => documentExtensions(projectId), [projectId]);
  const baseRevision = useRef<string | undefined>(undefined);
  const source = useRef({
    body,
    heading: mirroredDocumentHeading(body, title),
  });
  const hasBodyCaret = useRef(false);
  const original = useRef<
    ReturnType<Editor['schema']['nodeFromJSON']> | undefined
  >(undefined);
  const editor = useEditor({
    extensions,
    editable: !locked,
    content:
      snapshot?.content ??
      (draftBody ?? body).slice(
        mirroredDocumentHeading(draftBody ?? body, title).length,
      ),
    contentType: snapshot ? 'json' : 'markdown',
    onCreate: ({ editor }) => nestBareImages(editor),
    onFocus: () => {
      hasBodyCaret.current = true;
    },
    editorProps: {
      attributes: {
        class: 'markdown doc-rich-body',
        role: 'textbox',
        'aria-label': '正文',
        'aria-multiline': 'true',
        spellcheck: 'false',
      },
      handleDOMEvents: {
        compositionstart: () => {
          onCompositionChange(true);
          return false;
        },
        compositionend: () => {
          onCompositionChange(false);
          return false;
        },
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
            if (view.isDestroyed || !view.editable) {
              onNotice('图片已上传，但当前文档已切换或不可编辑。');
              return;
            }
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
            view.dispatch(closeHistory(transaction).scrollIntoView());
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
      const { body: sourceBody, heading } = source.current;
      original.current ??= editor.state.schema.nodeFromJSON(
        parseMarkdownBody(editor.markdown, sourceBody.slice(heading.length)) ??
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
      if (
        !markdown &&
        before &&
        editor.markdown?.serialize(before.toJSON()) === markdown
      ) {
        // An empty formatted block is a typing state, not a persistent change.
        onChange(undefined);
        return;
      }
      const content = editor.getJSON();
      const { schema, markdown: manager } = editor;
      onChange({
        markdown: heading
          ? markdown
            ? `${heading.trimEnd()}\n\n${markdown}`
            : heading.trimEnd()
          : markdown,
        content,
        validate: () => validateBody(schema, manager, markdown, content),
      });
    },
  });

  const pendingInsertions = useRef(new Set<() => void>());
  useLayoutEffect(() => {
    if (!editor || baseRevision.current === revision) return;
    const heading = mirroredDocumentHeading(body, title);
    const content = parseMarkdownBody(
      editor.markdown,
      body.slice(heading.length),
    );
    if (!content) return;
    const parsed = content.content?.length
      ? editor.schema.nodeFromJSON(content)
      : editor.schema.topNodeType.createAndFill();
    // The first mount parses Markdown directly into the editor, which leaves
    // a bare image node where the schema expects a paragraph. Normalize that
    // on mount as well so Backspace and joins see a valid document.
    if (!preserveDraft && parsed && !parsed.eq(editor.state.doc)) {
      for (const cancel of pendingInsertions.current) cancel();
      const transaction = editor.state.tr
        .replaceWith(0, editor.state.doc.content.size, parsed.content)
        .setMeta('preventUpdate', true)
        .setMeta('addToHistory', false);
      editor.view.dispatch(transaction);
      hasBodyCaret.current = editor.isFocused;
    }
    original.current = parsed ?? undefined;
    source.current = { body, heading };
    baseRevision.current = revision;
  }, [body, editor, preserveDraft, revision, title]);

  useLayoutEffect(() => {
    if (!editor) return;
    const insertions = pendingInsertions.current;
    editor.setEditable(!locked, false);
    if (!locked && projectId)
      onImageInsertionChange(() => {
        if (editor.isDestroyed || !editor.isEditable) return;
        const { state } = editor;
        const { $to } = state.selection;
        let bookmark =
          hasBodyCaret.current && $to.parent.inlineContent
            ? TextSelection.create(state.doc, $to.pos).getBookmark()
            : undefined;
        let blockBoundary =
          hasBodyCaret.current && !bookmark
            ? $to.depth > 0
              ? $to.after(1)
              : $to.pos
            : undefined;
        let pending = true;
        const trackPosition = ({
          transaction,
        }: {
          transaction: Transaction;
        }) => {
          bookmark = bookmark?.map(transaction.mapping);
          if (blockBoundary !== undefined)
            blockBoundary = transaction.mapping.map(blockBoundary, 1);
        };
        const cancel = () => {
          if (!pending) return;
          pending = false;
          editor.off('transaction', trackPosition);
          insertions.delete(cancel);
        };
        editor.on('transaction', trackPosition);
        insertions.add(cancel);
        return {
          cancel,
          insert(path, alt) {
            if (
              !pending ||
              editor.isDestroyed ||
              !editor.isEditable ||
              editor.view.composing
            )
              return false;
            cancel();
            if (!/^assets\/[a-z0-9_-]+\.png$/i.test(path)) return false;
            const { state, view } = editor;
            const image = state.schema.nodes.image?.create({ src: path, alt });
            const paragraph = image
              ? state.schema.nodes.paragraph?.create(null, image)
              : undefined;
            if (!image || !paragraph) return false;
            const target = bookmark?.resolve(state.doc).$to;
            const boundary =
              blockBoundary === undefined
                ? undefined
                : state.doc.resolve(blockBoundary);
            const transaction = state.tr;
            // Keep the screenshot separate from code and GFM table cells.
            const inCodeOrTable = target
              ? Array.from({ length: target.depth }, (_, i) =>
                  target.node(i + 1),
                ).some(
                  (node) => node.type.spec.code || node.type.name === 'table',
                )
              : false;
            if (
              !inCodeOrTable &&
              target?.parent.canReplaceWith(
                target.index(),
                target.index(),
                image.type,
              )
            ) {
              transaction.insert(target.pos, image);
            } else {
              const anchor = target ?? boundary;
              const position = anchor
                ? anchor.depth > 0
                  ? anchor.after(1)
                  : anchor.pos
                : state.doc.content.size;
              transaction.insert(position, paragraph);
            }
            if (!transaction.docChanged) return false;
            view.dispatch(closeHistory(transaction));
            return true;
          },
        };
      });
    return () => {
      for (const cancel of insertions) cancel();
      onImageInsertionChange();
    };
  }, [editor, locked, onImageInsertionChange, projectId]);

  return (
    <div className="doc-body">
      <EditorContent editor={editor} />
      {editor && !locked && !minimal && (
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
