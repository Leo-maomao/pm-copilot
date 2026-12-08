import type { Editor } from '@tiptap/react';
import { FloatingMenu, type FloatingMenuProps } from '@tiptap/react/menus';
import { Plus } from 'lucide-react';
import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { IconButton } from './controls';
import { OptionPopup } from './select-menu';
import './document-block-menu.css';

const label = '添加内容块';
const floatingKey = 'documentBlockMenu';
const blocks: readonly {
  value: string;
  label: string;
  insert: (editor: Editor) => boolean;
}[] = [
  {
    value: 'heading1',
    label: '一级标题',
    insert: (editor) => editor.chain().focus().setHeading({ level: 1 }).run(),
  },
  {
    value: 'heading2',
    label: '二级标题',
    insert: (editor) => editor.chain().focus().setHeading({ level: 2 }).run(),
  },
  {
    value: 'heading3',
    label: '三级标题',
    insert: (editor) => editor.chain().focus().setHeading({ level: 3 }).run(),
  },
  {
    value: 'bullets',
    label: '项目符号列表',
    insert: (editor) => editor.chain().focus().toggleBulletList().run(),
  },
  {
    value: 'ordered',
    label: '编号列表',
    insert: (editor) => editor.chain().focus().toggleOrderedList().run(),
  },
  {
    value: 'tasks',
    label: '待办列表',
    insert: (editor) => editor.chain().focus().toggleTaskList().run(),
  },
  {
    value: 'quote',
    label: '引用',
    insert: (editor) => editor.chain().focus().setBlockquote().run(),
  },
  {
    value: 'code',
    label: '代码块',
    insert: (editor) => editor.chain().focus().setCodeBlock().run(),
  },
  {
    value: 'divider',
    label: '分割线',
    insert: (editor) => editor.chain().focus().setHorizontalRule().run(),
  },
  {
    value: 'table',
    label: '表格（2 × 2）',
    insert: (editor) =>
      editor
        .chain()
        .focus()
        .insertTable({ rows: 2, cols: 2, withHeaderRow: true })
        .run(),
  },
];

function atEmptyParagraph(editor: Editor) {
  const { $anchor, empty } = editor.state.selection;
  return (
    editor.isEditable &&
    !editor.view.composing &&
    empty &&
    $anchor.depth === 1 &&
    $anchor.parent.type.name === 'paragraph' &&
    $anchor.parent.childCount === 0
  );
}

export function DocumentBlockMenu({ editor }: { editor: Editor }) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const dismiss = useCallback(() => setOpen(false), []);
  const appendTo = useCallback(
    () => editor.view.dom.closest<HTMLElement>('.doc-body') ?? document.body,
    [editor],
  );
  const shouldShow = useCallback<NonNullable<FloatingMenuProps['shouldShow']>>(
    ({ view }) =>
      (view.hasFocus() || document.activeElement === trigger.current) &&
      atEmptyParagraph(editor),
    [editor],
  );
  const scrollTarget = editor.view.dom.closest<HTMLElement>('.document-scroll');
  const menuOptions = useMemo<NonNullable<FloatingMenuProps['options']>>(
    () => ({
      placement: 'left',
      offset: 5,
      flip: { padding: 4 },
      shift: { padding: 4 },
      hide: true,
      onHide: dismiss,
      ...(scrollTarget ? { scrollTarget } : {}),
    }),
    [scrollTarget, dismiss],
  );

  useEffect(() => {
    const surface = editor.view.dom;
    function openFromEditor(event: Event) {
      const button = trigger.current;
      // Don't consume typed text before the floating control is available.
      if (
        !event.cancelable ||
        !atEmptyParagraph(editor) ||
        !button?.getClientRects().length ||
        getComputedStyle(button).visibility !== 'visible'
      )
        return;
      event.preventDefault();
      button.focus({ preventScroll: true });
      setActive(0);
      setOpen(true);
    }
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (
        event.code === 'KeyB' &&
        event.altKey &&
        event.shiftKey &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.isComposing
      )
        openFromEditor(event);
    }
    function onBeforeInput(event: InputEvent) {
      if (
        !event.isComposing &&
        event.inputType === 'insertText' &&
        (event.data === '/' || event.data === '／')
      )
        openFromEditor(event);
    }
    surface.addEventListener('keydown', onKeyDown);
    surface.addEventListener('beforeinput', onBeforeInput);
    return () => {
      surface.removeEventListener('keydown', onKeyDown);
      surface.removeEventListener('beforeinput', onBeforeInput);
    };
  }, [editor]);

  useEffect(() => {
    if (!open || !scrollTarget) return;
    scrollTarget.addEventListener('scroll', dismiss, { passive: true });
    return () => scrollTarget.removeEventListener('scroll', dismiss);
  }, [open, scrollTarget, dismiss]);

  function choose(index: number) {
    dismiss();
    if (atEmptyParagraph(editor)) blocks[index]?.insert(editor);
  }

  function keyDown(event: KeyboardEvent<HTMLButtonElement>) {
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        event.preventDefault();
        const direction = event.key === 'ArrowDown' ? 1 : -1;
        setActive(
          open
            ? (active + direction + blocks.length) % blocks.length
            : direction === 1
              ? 0
              : blocks.length - 1,
        );
        setOpen(true);
        break;
      }
      case 'Home':
      case 'End':
        if (!open) return;
        event.preventDefault();
        setActive(event.key === 'Home' ? 0 : blocks.length - 1);
        break;
      case 'Enter':
      case ' ':
        if (!open) return;
        event.preventDefault();
        choose(active);
        break;
      case 'Escape':
        event.preventDefault();
        event.stopPropagation();
        dismiss();
        editor.commands.focus(undefined, { scrollIntoView: false });
        break;
    }
  }

  return (
    <FloatingMenu
      editor={editor}
      pluginKey={floatingKey}
      className="document-block-tools"
      appendTo={appendTo}
      shouldShow={shouldShow}
      options={menuOptions}
      updateDelay={0}
    >
      <IconButton
        ref={trigger}
        label={label}
        title={`${label}（/）`}
        role="combobox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-activedescendant={open ? `${id}-${active}` : undefined}
        aria-keyshortcuts="Alt+Shift+B"
        onKeyDown={keyDown}
        onBlur={(event) => {
          dismiss();
          if (!editor.isDestroyed && event.relatedTarget !== editor.view.dom)
            editor.view.dispatch(editor.state.tr.setMeta(floatingKey, 'hide'));
        }}
        onClick={() => {
          setActive(0);
          setOpen((expanded) => !expanded);
        }}
      >
        <Plus size={14} aria-hidden="true" />
      </IconButton>
      {open && (
        <OptionPopup
          id={id}
          anchor={trigger}
          label={label}
          options={blocks}
          active={active}
          placement="below"
          onHighlight={setActive}
          onChoose={choose}
          onDismiss={dismiss}
        />
      )}
    </FloatingMenu>
  );
}
