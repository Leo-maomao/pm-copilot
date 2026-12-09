import {
  Button,
  createTheme,
  MantineProvider,
  Menu,
  Modal,
  mergeThemeOverrides,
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
import {
  type ComponentProps,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { UiKit, VariantId } from '../ui';
import { DshAppFrame } from '../vendor/dsh/AppFrame';
import { DshNavigationRow } from '../vendor/dsh/DshNavigationRow';
import { DshInputBar } from '../vendor/dsh/InputBar';
import { Workbench } from '../workbench';
import {
  EverforestMessage,
  everforestTheme,
  everforestVariablesResolver,
} from './everforest';
import '@mantine/core/styles.css';
import '@mantine/tiptap/styles.css';

const theme = createTheme({
  primaryColor: 'indigo',
  primaryShade: 7,
  defaultRadius: 'md',
  fontFamily:
    '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif',
  headings: {
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif',
  },
  components: {
    Button: Button.extend({ defaultProps: { size: 'xs', fw: 500 } }),
    Select: Select.extend({ defaultProps: { size: 'xs', radius: 'md' } }),
  },
});

const consoleTheme = mergeThemeOverrides(theme, everforestTheme);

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
        {...(tone === 'danger' ? { color: 'red' } : {})}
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
        lineSize={1}
        handleColor="var(--workspace-splitter-color, var(--mantine-color-gray-2))"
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

function useWorkbenchEditor(
  content: string,
  onChange: (content: string) => void,
  onEditorChange?: (editor: NonNullable<ReturnType<typeof useEditor>>) => void,
) {
  const onChangeRef = useRef(onChange);
  const onEditorChangeRef = useRef(onEditorChange);
  onChangeRef.current = onChange;
  onEditorChangeRef.current = onEditorChange;
  const editor = useEditor({
    extensions: [StarterKit.configure({ link: false }), Link, TableKit],
    content,
    shouldRerenderOnTransaction: true,
    editorProps: {
      attributes: { 'aria-label': '需求正文', class: 'lab-editor-body' },
    },
    onCreate: ({ editor: createdEditor }) =>
      onEditorChangeRef.current?.(createdEditor),
    onUpdate: ({ editor: updatedEditor }) => {
      onChangeRef.current(updatedEditor.getHTML());
      onEditorChangeRef.current?.(updatedEditor);
    },
  });

  useEffect(() => {
    if (editor && !editor.isDestroyed && editor.getHTML() !== content) {
      editor.commands.setContent(content, { emitUpdate: false });
      onEditorChangeRef.current?.(editor);
    }
  }, [content, editor]);

  return editor;
}

function MantineEditor({ content, onChange }: ComponentProps<UiKit['Editor']>) {
  const editor = useWorkbenchEditor(content, onChange);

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

function StudioEditor({ content, onChange }: ComponentProps<UiKit['Editor']>) {
  const editor = useWorkbenchEditor(content, onChange);

  return (
    <RichTextEditor
      editor={editor}
      variant="subtle"
      className="lab-rich-editor studio-rich-editor"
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
      <RichTextEditor.Toolbar className="studio-editor-toolbar">
        <section className="studio-tool-group" aria-label="标题层级">
          <span>标题</span>
          <RichTextEditor.ControlsGroup>
            <RichTextEditor.H1 />
            <RichTextEditor.H2 />
            <RichTextEditor.H3 />
          </RichTextEditor.ControlsGroup>
        </section>
        <section className="studio-tool-group" aria-label="文字样式">
          <span>文字</span>
          <RichTextEditor.ControlsGroup>
            <RichTextEditor.Bold />
            <RichTextEditor.Italic />
            <RichTextEditor.Underline />
            <RichTextEditor.Strikethrough />
          </RichTextEditor.ControlsGroup>
        </section>
        <section className="studio-tool-group" aria-label="段落结构">
          <span>段落</span>
          <RichTextEditor.ControlsGroup>
            <RichTextEditor.BulletList />
            <RichTextEditor.OrderedList />
            <RichTextEditor.Blockquote />
          </RichTextEditor.ControlsGroup>
        </section>
        <section className="studio-tool-group" aria-label="内容插入">
          <span>插入</span>
          <RichTextEditor.ControlsGroup>
            <RichTextEditor.Link />
            <RichTextEditor.TableInsert />
            <RichTextEditor.TableRowAfter />
            <RichTextEditor.TableColumnAfter />
          </RichTextEditor.ControlsGroup>
        </section>
        <section
          className="studio-tool-group studio-tool-history"
          aria-label="编辑历史"
        >
          <span>历史</span>
          <RichTextEditor.ControlsGroup>
            <RichTextEditor.Undo />
            <RichTextEditor.Redo />
          </RichTextEditor.ControlsGroup>
        </section>
      </RichTextEditor.Toolbar>
      <RichTextEditor.Content />
    </RichTextEditor>
  );
}

interface EditorialHeading {
  label: string;
  level: number;
  position: number;
}

function readEditorialHeadings(
  editor: NonNullable<ReturnType<typeof useEditor>>,
) {
  const headings: EditorialHeading[] = [];
  editor.state.doc.descendants((node, position) => {
    if (node.type.name !== 'heading') return;
    headings.push({
      label: node.textContent || '未命名标题',
      level: Number(node.attrs.level),
      position,
    });
  });
  return headings;
}

function EditorialEditor({
  content,
  onChange,
}: ComponentProps<UiKit['Editor']>) {
  const [headings, setHeadings] = useState<EditorialHeading[]>([]);
  const editor = useWorkbenchEditor(
    content,
    (nextContent) => {
      onChange(nextContent);
    },
    (updatedEditor) => setHeadings(readEditorialHeadings(updatedEditor)),
  );

  return (
    <div className="editorial-editor-layout">
      <nav
        className="editorial-outline"
        aria-label="文档章节"
        hidden={!headings.length}
      >
        <strong>本文结构</strong>
        {headings.length ? (
          <ol>
            {headings.map((heading, index) => (
              <li key={`${heading.position}-${heading.label}`}>
                <button
                  type="button"
                  className={heading.level === 1 ? 'outline-level-one' : ''}
                  style={
                    {
                      '--outline-level': heading.level - 1,
                    } as React.CSSProperties
                  }
                  aria-label={`跳转到${heading.label}`}
                  onClick={() => {
                    editor
                      ?.chain()
                      .focus(heading.position + 1)
                      .run();
                    editor?.commands.scrollIntoView();
                  }}
                >
                  <span>{String(index + 1).padStart(2, '0')}</span>
                  <span className="editorial-outline-title">
                    {heading.label}
                  </span>
                </button>
              </li>
            ))}
          </ol>
        ) : null}
      </nav>
      <RichTextEditor
        editor={editor}
        variant="subtle"
        className="lab-rich-editor editorial-rich-editor"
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
          h1ControlLabel: '一级标题',
          h2ControlLabel: '二级标题',
          h3ControlLabel: '三级标题',
          boldControlLabel: '加粗',
          italicControlLabel: '斜体',
          underlineControlLabel: '下划线',
          strikeControlLabel: '删除线',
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
            <RichTextEditor.Undo />
            <RichTextEditor.Redo />
          </RichTextEditor.ControlsGroup>
        </RichTextEditor.Toolbar>
        <RichTextEditor.Content />
      </RichTextEditor>
    </div>
  );
}

export function MantineDemo({ variant }: { variant: VariantId }) {
  const demoKit: UiKit = {
    ...kit,
    ...(variant === 'console'
      ? {
          Frame: DshAppFrame,
          Message: EverforestMessage,
          Composer: DshInputBar,
          NavigationRow: DshNavigationRow,
        }
      : {}),
    ...(variant === 'studio' ? { Editor: StudioEditor } : {}),
    ...(variant === 'editorial' ? { Editor: EditorialEditor } : {}),
  };

  return (
    <MantineProvider
      theme={variant === 'console' ? consoleTheme : theme}
      forceColorScheme={variant === 'console' ? 'dark' : 'light'}
      {...(variant === 'console'
        ? { cssVariablesResolver: everforestVariablesResolver }
        : {})}
    >
      <Workbench kit={demoKit} variant={variant} />
    </MantineProvider>
  );
}

export default MantineDemo;
