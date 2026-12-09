import {
  Button,
  Dialog,
  DropdownMenu,
  Select,
  TextArea,
  TextField,
  Theme,
  Tooltip,
} from '@radix-ui/themes';
import { TableKit } from '@tiptap/extension-table';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import {
  Bold,
  ChevronDown,
  Italic,
  List,
  ListOrdered,
  MoreHorizontal,
  Table,
  Undo2,
  X,
} from 'lucide-react';
import { Fragment, useEffect, useId, useRef } from 'react';
import {
  Group,
  Panel,
  type PanelImperativeHandle,
  Separator,
} from 'react-resizable-panels';
import type { UiKit } from '../ui';
import { Workbench } from '../workbench';
import '@radix-ui/themes/styles.css';

const Action: UiKit['Action'] = ({ tone, active, children, ...props }) => (
  <Button
    type="button"
    size="2"
    variant={tone === 'primary' ? 'solid' : active ? 'soft' : 'ghost'}
    color={tone === 'danger' ? 'red' : 'indigo'}
    aria-pressed={active}
    {...props}
  >
    {children}
  </Button>
);

const Choice: UiKit['Choice'] = ({ label, value, options, onChange }) => (
  <Select.Root value={value} onValueChange={onChange} size="1">
    <Select.Trigger aria-label={label} variant="soft" />
    <Select.Content>
      {options.map((option) => (
        <Select.Item key={option.value} value={option.value}>
          {option.label}
        </Select.Item>
      ))}
    </Select.Content>
  </Select.Root>
);

const Field: UiKit['Field'] = ({
  label,
  value,
  onChange,
  placeholder,
  multiline,
}) =>
  multiline ? (
    <TextArea
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.currentTarget.value)}
      placeholder={placeholder}
      resize="vertical"
    />
  ) : (
    <TextField.Root
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.currentTarget.value)}
      placeholder={placeholder}
    />
  );

const Menu: UiKit['Menu'] = ({ label, items }) => (
  <DropdownMenu.Root>
    <DropdownMenu.Trigger>
      <Button type="button" size="1" variant="ghost" aria-label={label}>
        <MoreHorizontal size={17} />
      </Button>
    </DropdownMenu.Trigger>
    <DropdownMenu.Content size="1" align="end">
      {items.map((item) => (
        <DropdownMenu.Item
          key={item.label}
          color={item.danger ? 'red' : 'indigo'}
          onSelect={item.onSelect}
        >
          {item.label}
        </DropdownMenu.Item>
      ))}
    </DropdownMenu.Content>
  </DropdownMenu.Root>
);

const SettingsDialog: UiKit['Dialog'] = ({
  open,
  onOpenChange,
  title,
  children,
}) => {
  const opener = useRef<HTMLElement | null>(null);
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Content
        maxWidth="460px"
        className="lab-dialog"
        onOpenAutoFocus={() => {
          opener.current =
            document.activeElement instanceof HTMLElement
              ? document.activeElement
              : null;
        }}
        onCloseAutoFocus={(event) => {
          if (opener.current?.isConnected) {
            event.preventDefault();
            opener.current.focus();
          }
        }}
      >
        <div className="lab-dialog-heading">
          <Dialog.Title mb="0">{title}</Dialog.Title>
          <Dialog.Close>
            <Button type="button" variant="ghost" aria-label="关闭设置">
              <X size={18} />
            </Button>
          </Dialog.Close>
        </div>
        <Dialog.Description size="2" color="gray" mb="5">
          体验此方案的组件与交互。
        </Dialog.Description>
        {children}
      </Dialog.Content>
    </Dialog.Root>
  );
};

const Split: UiKit['Split'] = ({ direction, sizes, collapsed, children }) => {
  const groupId = useId();
  const panels = useRef<(PanelImperativeHandle | null)[]>([]);

  useEffect(() => {
    collapsed?.forEach((isCollapsed, index) => {
      const panel = panels.current[index];
      if (isCollapsed) panel?.collapse();
      else panel?.expand();
    });
  }, [collapsed]);

  return (
    <Group
      orientation={direction}
      className={`lab-split lab-split-${direction}`}
    >
      {children.map((child, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: Panel order is fixed for each mounted layout.
        <Fragment key={index}>
          {index > 0 ? (
            <Separator
              className="lab-resize-handle"
              disabled={Boolean(collapsed?.[index - 1] || collapsed?.[index])}
              style={
                collapsed?.[index - 1] || collapsed?.[index]
                  ? { display: 'none' }
                  : undefined
              }
            />
          ) : null}
          <Panel
            id={`${groupId}-${index}`}
            panelRef={(panel) => {
              panels.current[index] = panel;
            }}
            defaultSize={`${sizes[index] ?? 50}%`}
            minSize={direction === 'horizontal' ? '16%' : '20%'}
            collapsible={collapsed?.[index] !== undefined}
            collapsedSize="0%"
            className="lab-split-panel"
            aria-hidden={collapsed?.[index] || undefined}
            style={collapsed?.[index] ? { visibility: 'hidden' } : undefined}
          >
            {child}
          </Panel>
        </Fragment>
      ))}
    </Group>
  );
};

const Editor: UiKit['Editor'] = ({ content, onChange }) => {
  const editor = useEditor({
    extensions: [StarterKit, TableKit],
    content,
    shouldRerenderOnTransaction: true,
    onUpdate: ({ editor: currentEditor }) => onChange(currentEditor.getHTML()),
    editorProps: {
      attributes: {
        class: 'lab-editor-content',
        'aria-label': '需求文档正文',
      },
    },
  });

  useEffect(() => {
    if (editor && !editor.isDestroyed && editor.getHTML() !== content) {
      editor.commands.setContent(content, { emitUpdate: false });
    }
  }, [content, editor]);

  if (!editor) return null;

  return (
    <div className="lab-editor">
      <div className="lab-editor-toolbar" role="toolbar" aria-label="文档排版">
        <DropdownMenu.Root>
          <DropdownMenu.Trigger>
            <Button
              type="button"
              size="1"
              variant="ghost"
              aria-label="段落样式"
            >
              {editor.isActive('heading') ? '标题' : '正文'}{' '}
              <ChevronDown size={13} />
            </Button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Content size="1">
            <DropdownMenu.Item
              onSelect={() => editor.chain().focus().setParagraph().run()}
            >
              正文
            </DropdownMenu.Item>
            <DropdownMenu.Item
              onSelect={() =>
                editor.chain().focus().toggleHeading({ level: 1 }).run()
              }
            >
              一级标题
            </DropdownMenu.Item>
            <DropdownMenu.Item
              onSelect={() =>
                editor.chain().focus().toggleHeading({ level: 2 }).run()
              }
            >
              二级标题
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Root>
        <span className="lab-toolbar-divider" />
        <Tooltip content="粗体">
          <Action
            aria-label="粗体"
            active={editor.isActive('bold')}
            onClick={() => editor.chain().focus().toggleBold().run()}
          >
            <Bold size={15} />
          </Action>
        </Tooltip>
        <Tooltip content="斜体">
          <Action
            aria-label="斜体"
            active={editor.isActive('italic')}
            onClick={() => editor.chain().focus().toggleItalic().run()}
          >
            <Italic size={15} />
          </Action>
        </Tooltip>
        <Tooltip content="无序列表">
          <Action
            aria-label="无序列表"
            active={editor.isActive('bulletList')}
            onClick={() => editor.chain().focus().toggleBulletList().run()}
          >
            <List size={15} />
          </Action>
        </Tooltip>
        <Tooltip content="有序列表">
          <Action
            aria-label="有序列表"
            active={editor.isActive('orderedList')}
            onClick={() => editor.chain().focus().toggleOrderedList().run()}
          >
            <ListOrdered size={15} />
          </Action>
        </Tooltip>
        <span className="lab-toolbar-divider" />
        <Tooltip content="插入表格">
          <Action
            aria-label="插入表格"
            onClick={() =>
              editor
                .chain()
                .focus()
                .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
                .run()
            }
          >
            <Table size={15} />
          </Action>
        </Tooltip>
        <Tooltip content="撤销">
          <Action
            aria-label="撤销"
            disabled={!editor.can().undo()}
            onClick={() => editor.chain().focus().undo().run()}
          >
            <Undo2 size={15} />
          </Action>
        </Tooltip>
      </div>
      <EditorContent editor={editor} className="lab-editor-scroll" />
    </div>
  );
};

const kit: UiKit = {
  Action,
  Choice,
  Field,
  Menu,
  Dialog: SettingsDialog,
  Tooltip: ({ label, children }) => (
    <Tooltip content={label}>{children}</Tooltip>
  ),
  Split,
  Editor,
};

export default function RadixDemo() {
  return (
    <Theme
      accentColor="indigo"
      grayColor="slate"
      radius="small"
      scaling="95%"
      appearance="light"
    >
      <Workbench kit={kit} variant="radix" />
    </Theme>
  );
}
