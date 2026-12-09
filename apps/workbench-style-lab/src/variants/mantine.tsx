import {
  Button,
  createTheme,
  MantineProvider,
  Menu,
  Modal,
  Select,
  Splitter,
  Textarea,
  TextInput,
  Tooltip,
} from '@mantine/core';
import type { UseSplitterReturnValue } from '@mantine/hooks';
import { Link, RichTextEditor } from '@mantine/tiptap';
import { TableKit } from '@tiptap/extension-table';
import { useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { type ComponentProps, useEffect, useLayoutEffect, useRef } from 'react';
import type { UiKit, VariantId } from '../ui';
import { Workbench } from '../workbench';
import '@mantine/core/styles.css';
import '@mantine/tiptap/styles.css';

const theme = createTheme({
  primaryColor: 'indigo',
  primaryShade: 7,
  defaultRadius: 'md',
  fontFamily: 'Inter, "PingFang SC", "Microsoft YaHei", sans-serif',
  headings: {
    fontFamily: 'Inter, "PingFang SC", "Microsoft YaHei", sans-serif',
  },
  components: {
    Button: Button.extend({ defaultProps: { size: 'xs', fw: 500 } }),
    Select: Select.extend({ defaultProps: { size: 'xs', radius: 'md' } }),
  },
});

const paneKeys = ['first', 'second', 'third'];

const kit: UiKit = {
  Field({ label, value, onChange, placeholder, multiline }) {
    const props = {
      value,
      'aria-label': label,
      name: label,
      autoComplete: 'off',
      placeholder: placeholder ?? '',
    };
    return multiline ? (
      <Textarea
        {...props}
        minRows={2}
        autosize
        onChange={(event) => onChange(event.currentTarget.value)}
      />
    ) : (
      <TextInput
        {...props}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
    );
  },
  Action({ tone = 'quiet', active, children, disabled, ...props }) {
    return (
      <Button
        variant={tone === 'primary' ? 'filled' : active ? 'light' : 'subtle'}
        color={tone === 'danger' ? 'red' : 'indigo'}
        aria-pressed={active}
        disabled={disabled ?? false}
        {...props}
      >
        {children}
      </Button>
    );
  },
  Choice({ label, value, options, onChange }) {
    return (
      <Select
        aria-label={label}
        value={value}
        data={options}
        allowDeselect={false}
        onChange={(nextValue) => {
          if (nextValue !== null) onChange(nextValue);
        }}
        className="lab-choice"
      />
    );
  },
  Menu({ label, items }) {
    return (
      <Menu position="bottom-end" shadow="md" width={188}>
        <Menu.Target>
          <Button variant="subtle" aria-label={label}>
            {label}
          </Button>
        </Menu.Target>
        <Menu.Dropdown>
          {items.map((item) => (
            <Menu.Item
              key={item.label}
              color={item.danger ? 'red' : 'dark'}
              onClick={item.onSelect}
            >
              {item.label}
            </Menu.Item>
          ))}
        </Menu.Dropdown>
      </Menu>
    );
  },
  Dialog({ open, onOpenChange, title, children }) {
    return (
      <Modal
        opened={open}
        onClose={() => onOpenChange(false)}
        title={title}
        centered
        radius="lg"
        overlayProps={{ backgroundOpacity: 0.22, blur: 2 }}
        closeButtonProps={{ 'aria-label': '关闭设置' }}
      >
        {children}
      </Modal>
    );
  },
  Tooltip({ label, children }) {
    return <Tooltip label={label}>{children}</Tooltip>;
  },
  Split({ direction, sizes, collapsed, children }) {
    const splitterRef = useRef<UseSplitterReturnValue | null>(null);
    const previousCollapsed = useRef<boolean[]>([]);

    useLayoutEffect(() => {
      const splitter = splitterRef.current;
      if (!splitter) return;

      children.forEach((_, index) => {
        const isCollapsed = collapsed?.[index] ?? false;
        if (isCollapsed === (previousCollapsed.current[index] ?? false)) return;
        if (isCollapsed) splitter.collapse(index);
        else splitter.expand(index);
      });
      previousCollapsed.current = collapsed ? [...collapsed] : [];
    }, [collapsed, children]);

    return (
      <Splitter
        splitterRef={splitterRef}
        orientation={direction}
        className="lab-split"
        h="100%"
        w="100%"
        lineSize={3}
        handleColor="gray.2"
        getHandleProps={(index) => ({
          'aria-label': `调整面板 ${index + 1}`,
          disabled: Boolean(collapsed?.[index] || collapsed?.[index + 1]),
          style: {
            display:
              collapsed?.[index] || collapsed?.[index + 1] ? 'none' : undefined,
          },
        })}
      >
        {children.map((child, index) => (
          <Splitter.Pane
            key={paneKeys[index]}
            defaultSize={sizes[index] ?? 50}
            min={12}
            max={100}
            collapsible={collapsed !== undefined}
            collapseThreshold={0}
            className="lab-split-panel"
            inert={collapsed?.[index] ?? false}
            aria-hidden={collapsed?.[index] ?? false}
            style={{
              minWidth: 0,
              minHeight: 0,
              overflow: 'hidden',
              visibility: collapsed?.[index] ? 'hidden' : undefined,
            }}
          >
            {child}
          </Splitter.Pane>
        ))}
      </Splitter>
    );
  },
  Editor: MantineEditor,
};

function MantineEditor({ content, onChange }: ComponentProps<UiKit['Editor']>) {
  const editor = useEditor({
    extensions: [StarterKit.configure({ link: false }), Link, TableKit],
    content,
    shouldRerenderOnTransaction: true,
    editorProps: {
      attributes: { 'aria-label': '需求正文', class: 'lab-editor-body' },
    },
    onUpdate: ({ editor: updatedEditor }) => onChange(updatedEditor.getHTML()),
  });

  useEffect(() => {
    if (editor && !editor.isDestroyed && editor.getHTML() !== content) {
      editor.commands.setContent(content, { emitUpdate: false });
    }
  }, [content, editor]);

  return (
    <RichTextEditor
      editor={editor}
      variant="subtle"
      className="lab-rich-editor"
      styles={{
        root: {
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          minHeight: 0,
        },
        Typography: {
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          minHeight: 0,
        },
        content: { flex: 1, minHeight: 0, overflow: 'auto' },
      }}
      labels={{
        boldControlLabel: '加粗',
        italicControlLabel: '斜体',
        underlineControlLabel: '下划线',
        strikeControlLabel: '删除线',
        clearFormattingControlLabel: '清除格式',
        h1ControlLabel: '一级标题',
        h2ControlLabel: '二级标题',
        h3ControlLabel: '三级标题',
        bulletListControlLabel: '无序列表',
        orderedListControlLabel: '有序列表',
        blockquoteControlLabel: '引用',
        linkControlLabel: '插入链接',
        unlinkControlLabel: '移除链接',
        undoControlLabel: '撤销',
        redoControlLabel: '重做',
        tableInsertControlLabel: '插入表格',
        tableInsertLabel: (columns, rows) => `${columns} 列 ${rows} 行`,
        tableColumnAfterControlLabel: '右侧插入列',
        tableRowAfterControlLabel: '下方插入行',
        linkEditorInputLabel: '链接地址',
        linkEditorInputPlaceholder: '输入链接地址',
        linkEditorSave: '确定',
        linkEditorExternalLink: '在新标签页打开',
        linkEditorInternalLink: '在当前标签页打开',
      }}
    >
      <RichTextEditor.Toolbar>
        <RichTextEditor.ControlsGroup>
          <RichTextEditor.H1 />
          <RichTextEditor.H2 />
          <RichTextEditor.H3 />
        </RichTextEditor.ControlsGroup>
        <RichTextEditor.ControlsGroup>
          <RichTextEditor.Bold />
          <RichTextEditor.Italic />
          <RichTextEditor.Underline />
          <RichTextEditor.Strikethrough />
        </RichTextEditor.ControlsGroup>
        <RichTextEditor.ControlsGroup>
          <RichTextEditor.BulletList />
          <RichTextEditor.OrderedList />
          <RichTextEditor.Blockquote />
        </RichTextEditor.ControlsGroup>
        <RichTextEditor.ControlsGroup>
          <RichTextEditor.Link />
          <RichTextEditor.TableInsert />
          <RichTextEditor.TableRowAfter />
          <RichTextEditor.TableColumnAfter />
        </RichTextEditor.ControlsGroup>
        <RichTextEditor.ControlsGroup>
          <RichTextEditor.Undo />
          <RichTextEditor.Redo />
        </RichTextEditor.ControlsGroup>
      </RichTextEditor.Toolbar>
      <RichTextEditor.Content />
    </RichTextEditor>
  );
}

export function MantineDemo({ variant }: { variant: VariantId }) {
  return (
    <MantineProvider
      theme={theme}
      forceColorScheme={variant === 'console' ? 'dark' : 'light'}
    >
      <Workbench kit={kit} variant={variant} />
    </MantineProvider>
  );
}

export default MantineDemo;
