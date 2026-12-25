import { Input } from '@pm-copilot/ui';
import { isInTable, selectedRect } from '@tiptap/pm/tables';
import {
  type ChainedCommands,
  type Editor,
  useEditorState,
} from '@tiptap/react';
import {
  Bold,
  Code,
  Columns3,
  ImagePlus,
  Italic,
  Link2,
  Redo2,
  Rows3,
  Strikethrough,
  Table2,
  Trash2,
  Type,
  Undo2,
} from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { IconButton, Modal } from './controls';
import { blockFormats, paragraphAction } from './document-format-actions';
import { safeLink } from './markdown';
import { SelectMenu } from './select-menu';
import './document-formatting.css';
import { uploadDocumentImage } from './document-images';
import { TableSizePicker } from './table-size-picker';

const marks = [
  {
    name: 'bold',
    label: '加粗',
    Icon: Bold,
    apply: (c: ChainedCommands) => c.toggleBold(),
  },
  {
    name: 'italic',
    label: '斜体',
    Icon: Italic,
    apply: (c: ChainedCommands) => c.toggleItalic(),
  },
  {
    name: 'strike',
    label: '删除线',
    Icon: Strikethrough,
    apply: (c: ChainedCommands) => c.toggleStrike(),
  },
  {
    name: 'code',
    label: '行内代码',
    Icon: Code,
    apply: (c: ChainedCommands) => c.toggleCode(),
  },
] as const;

export function InlineFormatButtons({ editor }: { editor: Editor }) {
  const activeMarks = useEditorState({
    editor,
    selector: ({ editor }) => marks.map(({ name }) => editor.isActive(name)),
  });

  return marks.map(({ name, label, Icon, apply }, index) => (
    <IconButton
      key={name}
      label={label}
      aria-pressed={activeMarks[index]}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => apply(editor.chain().focus()).run()}
    >
      <Icon size={15} aria-hidden="true" />
    </IconButton>
  ));
}

const paragraphFormats = [paragraphAction, ...blockFormats];
export function DocumentFormatting({
  editor,
  projectId,
  onNotice,
}: {
  editor: Editor;
  projectId?: string | undefined;
  onNotice: (message: string) => void;
}) {
  const [linkOpen, setLinkOpen] = useState(false);
  const [tableHovered, setTableHovered] = useState(false);
  const [tableOpen, setTableOpen] = useState(false);
  const tableCloseTimer = useRef<number | undefined>(undefined);
  const imageInput = useRef<HTMLInputElement>(null);
  const tableTrigger = useRef<HTMLButtonElement>(null);
  const firstTableCell = useRef<HTMLButtonElement>(null);
  const showTablePicker = tableOpen || tableHovered;
  const tablePickerId = useId();
  useEffect(() => () => window.clearTimeout(tableCloseTimer.current), []);
  const {
    selectedFormat,
    insideTable,
    canDeleteRow,
    canDeleteColumn,
    linkActive,
    canUndo,
    canRedo,
  } = useEditorState({
    editor,
    selector: ({ editor }) => {
      const insideTable = isInTable(editor.state);
      const rect = insideTable ? selectedRect(editor.state) : undefined;
      const heading = [1, 2, 3].find((level) =>
        editor.isActive('heading', { level }),
      );
      return {
        selectedFormat:
          blockFormats.find(({ value }) => editor.isActive(value))?.value ??
          (heading
            ? `heading${heading}`
            : editor.isActive('paragraph')
              ? 'paragraph'
              : ''),
        insideTable,
        // GFM always has a header row and at least one column.
        canDeleteRow: Boolean(rect && rect.top > 0),
        canDeleteColumn: Boolean(
          rect && rect.right - rect.left < rect.map.width,
        ),
        linkActive: editor.isActive('link'),
        canUndo: editor.can().undo(),
        canRedo: editor.can().redo(),
      };
    },
  });
  return (
    <fieldset className="doc-formatting" aria-label="正文格式工具">
      <SelectMenu
        label="段落格式"
        placeholder="格式"
        value={selectedFormat}
        options={insideTable ? [paragraphAction] : paragraphFormats}
        icon={<Type size={14} />}
        onChange={(value) => {
          const action = paragraphFormats.find((item) => item.value === value);
          if (!action) return;
          if (value === selectedFormat && value !== 'blockquote') {
            editor.commands.focus();
            return;
          }
          action.apply(editor.chain().focus(), editor).run();
        }}
      />
      <span className="tool-rule" aria-hidden="true" />
      <InlineFormatButtons editor={editor} />
      <IconButton
        label="链接"
        aria-pressed={linkActive}
        aria-haspopup="dialog"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setLinkOpen(true)}
      >
        <Link2 size={15} aria-hidden="true" />
      </IconButton>
      <input
        ref={imageInput}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        hidden
        aria-label="选择要插入的图片"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (!file) return;
          if (file.size > 6 * 1024 * 1024) {
            onNotice('图片不能超过 6 MiB');
            return;
          }
          void (async () => {
            try {
              if (!projectId) throw new Error('未选择项目');
              const path = await uploadDocumentImage(projectId, file);
              if (editor.isDestroyed || !editor.isEditable) {
                throw new Error('图片已上传，但当前文档已切换或不可编辑。');
              }
              const inserted = editor
                .chain()
                .focus()
                .setImage({
                  src: path,
                  alt: file.name.replace(/\.[^.]+$/, ''),
                })
                .run();
              if (!inserted) throw new Error('图片已上传，但未能插入当前文档');
              onNotice('图片已插入文档');
            } catch (error) {
              onNotice(
                error instanceof Error ? error.message : '图片上传失败，请重试',
              );
            }
          })();
        }}
      />
      <IconButton
        label="插入图片"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          if (!editor.isEditable) {
            onNotice('当前文档不可编辑');
            return;
          }
          imageInput.current?.click();
        }}
      >
        <ImagePlus size={15} aria-hidden="true" />
      </IconButton>
      <span className="tool-rule" aria-hidden="true" />
      <IconButton
        label="撤销"
        disabled={!canUndo}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => editor.chain().focus().undo().run()}
      >
        <Undo2 size={15} aria-hidden="true" />
      </IconButton>
      <IconButton
        label="重做"
        disabled={!canRedo}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => editor.chain().focus().redo().run()}
      >
        <Redo2 size={15} aria-hidden="true" />
      </IconButton>
      <span className="tool-rule" aria-hidden="true" />
      {insideTable ? (
        <>
          <span className="table-tools-label">表格</span>
          <IconButton
            label="插入行"
            className="table-action-button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => editor.chain().focus().addRowAfter().run()}
          >
            <Rows3 size={15} aria-hidden="true" />
            <span>加行</span>
          </IconButton>
          <IconButton
            label="插入列"
            className="table-action-button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => editor.chain().focus().addColumnAfter().run()}
          >
            <Columns3 size={15} aria-hidden="true" />
            <span>加列</span>
          </IconButton>
          <IconButton
            label="删除当前行"
            className="table-action-button"
            disabled={!canDeleteRow}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => editor.chain().focus().deleteRow().run()}
          >
            <Rows3 size={15} aria-hidden="true" />
            <span>删行</span>
          </IconButton>
          <IconButton
            label="删除当前列"
            className="table-action-button"
            disabled={!canDeleteColumn}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => editor.chain().focus().deleteColumn().run()}
          >
            <Columns3 size={15} aria-hidden="true" />
            <span>删列</span>
          </IconButton>
          <IconButton
            label="删除表格"
            className="table-action-button table-action-danger"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => editor.chain().focus().deleteTable().run()}
          >
            <Trash2 size={15} aria-hidden="true" />
            <span>删表格</span>
          </IconButton>
        </>
      ) : (
        <fieldset
          aria-label="表格插入"
          className="table-size-anchor"
          onMouseEnter={() => {
            window.clearTimeout(tableCloseTimer.current);
            setTableHovered(true);
          }}
          onMouseLeave={() => {
            tableCloseTimer.current = window.setTimeout(
              () => setTableHovered(false),
              180,
            );
          }}
          onBlur={(event) => {
            if (event.currentTarget.contains(event.relatedTarget)) return;
            setTableOpen(false);
            setTableHovered(false);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && showTablePicker) {
              event.preventDefault();
              event.stopPropagation();
              window.clearTimeout(tableCloseTimer.current);
              setTableOpen(false);
              setTableHovered(false);
              tableTrigger.current?.focus({ preventScroll: true });
            }
          }}
        >
          <IconButton
            ref={tableTrigger}
            label="插入表格"
            title=""
            aria-controls={showTablePicker ? tablePickerId : undefined}
            aria-expanded={showTablePicker}
            onClick={(event) => {
              const next = !tableOpen;
              setTableOpen(next);
              if (!next) setTableHovered(false);
              else if (event.detail === 0)
                requestAnimationFrame(() => firstTableCell.current?.focus());
            }}
            onKeyDown={(event) => {
              if (event.key !== 'ArrowDown') return;
              event.preventDefault();
              setTableOpen(true);
              requestAnimationFrame(() => firstTableCell.current?.focus());
            }}
          >
            <Table2 size={15} aria-hidden="true" />
          </IconButton>
          {showTablePicker && (
            <TableSizePicker
              id={tablePickerId}
              firstCell={firstTableCell}
              editor={editor}
              onClose={() => {
                setTableOpen(false);
                setTableHovered(false);
              }}
            />
          )}
        </fieldset>
      )}
      {linkOpen &&
        createPortal(
          <DocumentLinkDialog
            editor={editor}
            onClose={() => setLinkOpen(false)}
          />,
          document.body,
        )}
    </fieldset>
  );
}

function markdownLinkAddress(value: string) {
  if (!/^(https?:\/\/|mailto:|#)/i.test(value)) return undefined;
  const href = safeLink(value);
  // Markdown uses parentheses and whitespace as link destination syntax.
  return href?.replace(/[\s()\\]/g, (character) =>
    character === '('
      ? '%28'
      : character === ')'
        ? '%29'
        : encodeURIComponent(character),
  );
}

function DocumentLinkDialog({
  editor,
  onClose,
}: {
  editor: Editor;
  onClose: () => void;
}) {
  const id = useId();
  const addressId = `${id}-address`;
  const textId = `${id}-text`;
  const errorId = `${id}-error`;
  const addressInput = useRef<HTMLInputElement>(null);
  const [initialHref] = useState(() => {
    const href: unknown = editor.getAttributes('link').href;
    return typeof href === 'string' ? href : '';
  });
  const [needsText] = useState(
    () => editor.state.selection.empty && !initialHref,
  );
  const [address, setAddress] = useState(initialHref);
  const [text, setText] = useState('');
  const [invalid, setInvalid] = useState(false);
  const label = initialHref ? '编辑链接' : '插入链接';

  function close() {
    onClose();
    // Focus after the native modal has closed and restored its prior focus.
    editor.commands.focus(undefined, { scrollIntoView: false });
  }

  return (
    <Modal label={label} onClose={close} initialFocus={addressInput}>
      <header className="modal-header">
        <h2>{label}</h2>
      </header>
      <form
        className="modal-body form-stack"
        autoComplete="off"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          // The dialog is portalled from inside the workbench; don't submit any outer form.
          event.stopPropagation();
          const href = markdownLinkAddress(address.trim());
          if (!href) {
            setInvalid(true);
            addressInput.current?.focus();
            return;
          }
          const chain = editor.chain();
          if (needsText) {
            chain
              .insertContent({
                type: 'text',
                text: text.trim() || href,
                marks: [{ type: 'link', attrs: { href } }],
              })
              .unsetMark('link');
          } else {
            if (editor.state.selection.empty) chain.extendMarkRange('link');
            chain.setLink({ href });
          }
          chain.run();
          close();
        }}
      >
        <label htmlFor={addressId}>
          链接地址
          <Input
            id={addressId}
            ref={addressInput}
            autoComplete="off"
            inputMode="url"
            placeholder="https://example.com"
            value={address}
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? errorId : undefined}
            onChange={(event) => {
              setAddress(event.target.value);
              setInvalid(false);
            }}
          />
        </label>
        {invalid && (
          <p id={errorId} className="inline-error" role="alert">
            请输入有效的网址、邮件链接或文档锚点。
          </p>
        )}
        {needsText && (
          <label htmlFor={textId}>
            显示文字 <span>（可选）</span>
            <Input
              id={textId}
              autoComplete="off"
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
          </label>
        )}
        <div className="form-actions">
          {initialHref && (
            <button
              className="secondary-button"
              type="button"
              onClick={() => {
                editor.commands.unsetLink();
                close();
              }}
            >
              移除链接
            </button>
          )}
          <button className="secondary-button" type="button" onClick={close}>
            取消
          </button>
          <button className="primary-button" type="submit">
            {initialHref ? '更新链接' : '插入链接'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
