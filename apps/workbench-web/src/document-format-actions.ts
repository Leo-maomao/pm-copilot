import type { ChainedCommands, Editor } from '@tiptap/react';

interface FormatAction {
  value: string;
  label: string;
  apply: (chain: ChainedCommands, editor: Editor) => ChainedCommands;
}

export const paragraphAction: FormatAction = {
  value: 'paragraph',
  label: '正文',
  apply: (chain) => chain.clearNodes().setParagraph(),
};

export const blockFormats: readonly FormatAction[] = [
  {
    value: 'heading1',
    label: '一级标题',
    apply: (chain) => chain.setHeading({ level: 1 }),
  },
  {
    value: 'heading2',
    label: '二级标题',
    apply: (chain) => chain.setHeading({ level: 2 }),
  },
  {
    value: 'heading3',
    label: '三级标题',
    apply: (chain) => chain.setHeading({ level: 3 }),
  },
  {
    value: 'bulletList',
    label: '项目符号列表',
    apply: (chain) => chain.toggleBulletList(),
  },
  {
    value: 'orderedList',
    label: '编号列表',
    apply: (chain) => chain.toggleOrderedList(),
  },
  {
    value: 'blockquote',
    label: '引用',
    apply: (chain, editor) => {
      if (editor.isActive('blockquote')) return chain.unsetBlockquote();
      const { $from } = editor.state.selection;
      let listItems = 0;
      for (let depth = $from.depth; depth > 0; depth -= 1) {
        if ($from.node(depth).type.name === 'listItem') listItems += 1;
      }
      let next = chain;
      for (let index = 0; index < listItems; index += 1) {
        next = next.liftListItem('listItem');
      }
      return next.setBlockquote();
    },
  },
  {
    value: 'codeBlock',
    label: '代码块',
    apply: (chain) => chain.setCodeBlock(),
  },
];

export const blockMenuActions = [
  ...blockFormats,
  {
    value: 'divider',
    label: '分割线',
    apply: (chain: ChainedCommands) => chain.setHorizontalRule(),
  },
];

export const insertBlocks: readonly FormatAction[] = [
  {
    value: 'divider',
    label: '分割线',
    apply: (chain) => chain.setHorizontalRule(),
  },
];
