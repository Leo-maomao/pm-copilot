import { Bubble } from '@ant-design/x';
import { TableKit } from '@tiptap/extension-table';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import {
  Button,
  type ButtonProps,
  ConfigProvider,
  Dropdown,
  Input,
  Modal,
  Select,
  Splitter,
  Tooltip,
  theme,
} from 'antd';
import zhCN from 'antd/locale/zh_CN';
import {
  Bold,
  ChevronDown,
  Heading2,
  Italic,
  List,
  ListOrdered,
  Redo2,
  Strikethrough,
  Table2,
  Undo2,
} from 'lucide-react';
import {
  type ChangeEvent,
  Children,
  type ComponentProps,
  isValidElement,
  type ReactNode,
  useEffect,
  useState,
} from 'react';
import type { ActionProps, UiKit } from '../ui';
import { Workbench } from '../workbench';

function Action({ tone, active, children, type, ...props }: ActionProps) {
  return (
    <Button
      {...(props as ButtonProps)}
      htmlType={type ?? 'button'}
      type={
        tone === 'primary' || active
          ? 'primary'
          : tone === 'quiet'
            ? 'text'
            : 'default'
      }
      danger={tone === 'danger'}
      aria-pressed={active}
    >
      {children}
    </Button>
  );
}

const kit: UiKit = {
  Action,
  Field({ label, value, onChange, placeholder, multiline }) {
    const props = {
      'aria-label': label,
      name: label,
      autoComplete: 'off',
      value,
      onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        onChange(event.currentTarget.value),
      ...(placeholder === undefined ? {} : { placeholder }),
    };
    return multiline ? <Input.TextArea {...props} /> : <Input {...props} />;
  },
  Choice({ label, value, options, onChange }) {
    return (
      <Select
        aria-label={label}
        value={value}
        options={options}
        onChange={onChange}
        popupMatchSelectWidth={false}
        style={{ minWidth: 100 }}
      />
    );
  },
  Menu({ label, items }) {
    return (
      <Dropdown
        trigger={['click']}
        menu={{
          items: items.map((item) => ({
            key: item.label,
            label: item.label,
            danger: Boolean(item.danger),
            onClick: item.onSelect,
          })),
        }}
      >
        <Button aria-label={label} type="text">
          {label}
          <ChevronDown size={13} />
        </Button>
      </Dropdown>
    );
  },
  Dialog({ open, onOpenChange, title, children }) {
    return (
      <Modal
        open={open}
        onCancel={() => onOpenChange(false)}
        title={title}
        footer={null}
        destroyOnHidden
      >
        {children}
      </Modal>
    );
  },
  Tooltip({ label, children }) {
    return <Tooltip title={label}>{children}</Tooltip>;
  },
  Split,
  Editor,
  Message: ChatMessage,
};

function Split({
  direction,
  sizes,
  children,
  collapsed = [],
}: ComponentProps<UiKit['Split']>) {
  const [panelSizes, setPanelSizes] = useState(sizes);
  const hasCollapsedPanel = collapsed.some(Boolean);
  const visibleTotal = panelSizes.reduce(
    (total, size, index) => total + (collapsed[index] ? 0 : size),
    0,
  );

  return (
    <Splitter
      orientation={direction}
      className="lab-split"
      style={{ height: '100%' }}
      destroyOnHidden={false}
      onResize={(nextSizes) => {
        const total = nextSizes.reduce((sum, size) => sum + size, 0);
        if (!hasCollapsedPanel && total > 0) {
          setPanelSizes(nextSizes.map((size) => (size / total) * 100));
        }
      }}
    >
      {Children.toArray(children).map((child, index) => (
        <Splitter.Panel
          key={isValidElement(child) ? child.key : String(child)}
          size={
            collapsed[index]
              ? 0
              : `${((panelSizes[index] ?? 0) / (visibleTotal || 100)) * 100}%`
          }
          min={collapsed[index] ? 0 : '12%'}
          resizable={!hasCollapsedPanel}
          destroyOnHidden={false}
          className="lab-split-panel"
          style={{ visibility: collapsed[index] ? 'hidden' : 'visible' }}
        >
          {child}
        </Splitter.Panel>
      ))}
    </Splitter>
  );
}

export function ChatMessage({
  role,
  children,
}: {
  role: 'user' | 'assistant';
  children: ReactNode;
}) {
  return (
    <Bubble
      content={children}
      placement={role === 'user' ? 'end' : 'start'}
      variant={role === 'user' ? 'filled' : 'borderless'}
      header={role === 'user' ? '你' : '产品助手'}
      styles={{ content: { fontSize: 13, lineHeight: 1.7 } }}
    />
  );
}

function Editor({ content, onChange }: ComponentProps<UiKit['Editor']>) {
  const editor = useEditor({
    extensions: [StarterKit, TableKit],
    content,
    shouldRerenderOnTransaction: true,
    onUpdate: ({ editor: currentEditor }) => onChange(currentEditor.getHTML()),
    editorProps: { attributes: { 'aria-label': '需求文档正文' } },
  });

  useEffect(() => {
    if (editor && !editor.isDestroyed && editor.getHTML() !== content) {
      editor.commands.setContent(content, { emitUpdate: false });
    }
  }, [content, editor]);

  if (!editor) return null;

  const actions = [
    {
      label: '加粗',
      icon: Bold,
      active: editor.isActive('bold'),
      run: () => editor.chain().focus().toggleBold().run(),
    },
    {
      label: '斜体',
      icon: Italic,
      active: editor.isActive('italic'),
      run: () => editor.chain().focus().toggleItalic().run(),
    },
    {
      label: '删除线',
      icon: Strikethrough,
      active: editor.isActive('strike'),
      run: () => editor.chain().focus().toggleStrike().run(),
    },
    {
      label: '二级标题',
      icon: Heading2,
      active: editor.isActive('heading', { level: 2 }),
      run: () => editor.chain().focus().toggleHeading({ level: 2 }).run(),
    },
    {
      label: '无序列表',
      icon: List,
      active: editor.isActive('bulletList'),
      run: () => editor.chain().focus().toggleBulletList().run(),
    },
    {
      label: '有序列表',
      icon: ListOrdered,
      active: editor.isActive('orderedList'),
      run: () => editor.chain().focus().toggleOrderedList().run(),
    },
  ];

  return (
    <div className="lab-editor">
      <fieldset
        className="lab-editor-toolbar"
        aria-label="文档排版"
        style={{ margin: 0, minWidth: 0 }}
      >
        {actions.map(({ label, icon: Icon, active, run }) => (
          <Tooltip key={label} title={label}>
            <Button
              type={active ? 'primary' : 'text'}
              aria-label={label}
              aria-pressed={active}
              icon={<Icon size={15} />}
              onClick={run}
            />
          </Tooltip>
        ))}
        <Dropdown
          trigger={['click']}
          menu={{
            items: [
              {
                key: 'insert',
                label: '插入 3 × 3 表格',
                disabled: editor.isActive('table'),
                onClick: () =>
                  editor
                    .chain()
                    .focus()
                    .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
                    .run(),
              },
              {
                key: 'row',
                label: '在下方插入行',
                disabled: !editor.isActive('table'),
                onClick: () => editor.chain().focus().addRowAfter().run(),
              },
              {
                key: 'column',
                label: '在右侧插入列',
                disabled: !editor.isActive('table'),
                onClick: () => editor.chain().focus().addColumnAfter().run(),
              },
              {
                key: 'delete',
                label: '删除表格',
                danger: true,
                disabled: !editor.isActive('table'),
                onClick: () => editor.chain().focus().deleteTable().run(),
              },
            ],
          }}
        >
          <Button
            type="text"
            aria-label="表格操作"
            icon={<Table2 size={15} />}
          />
        </Dropdown>
        <Tooltip title="撤销">
          <Button
            type="text"
            aria-label="撤销"
            disabled={!editor.can().undo()}
            icon={<Undo2 size={15} />}
            onClick={() => editor.chain().focus().undo().run()}
          />
        </Tooltip>
        <Tooltip title="重做">
          <Button
            type="text"
            aria-label="重做"
            disabled={!editor.can().redo()}
            icon={<Redo2 size={15} />}
            onClick={() => editor.chain().focus().redo().run()}
          />
        </Tooltip>
      </fieldset>
      <EditorContent editor={editor} className="lab-editor-content" />
    </div>
  );
}

export default function AntDesignDemo() {
  return (
    <ConfigProvider
      button={{ autoInsertSpace: false }}
      locale={zhCN}
      componentSize="small"
      theme={{
        algorithm: theme.compactAlgorithm,
        token: {
          colorPrimary: '#2463eb',
          borderRadius: 4,
          fontFamily: 'Inter, "PingFang SC", "Microsoft YaHei", sans-serif',
          fontSize: 13,
        },
      }}
    >
      <Workbench kit={kit} variant="antd" />
    </ConfigProvider>
  );
}
