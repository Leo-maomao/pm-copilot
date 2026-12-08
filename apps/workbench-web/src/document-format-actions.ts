import type { ChainedCommands } from '@tiptap/react';

interface FormatAction {
  value: string;
  label: string;
  apply: (chain: ChainedCommands) => ChainedCommands;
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
    value: 'taskList',
    label: '待办列表',
    apply: (chain) => chain.toggleTaskList(),
  },
  {
    value: 'blockquote',
    label: '引用',
    apply: (chain) => chain.setBlockquote(),
  },
  {
    value: 'codeBlock',
    label: '代码块',
    apply: (chain) => chain.setCodeBlock(),
  },
];

export const insertBlocks: readonly FormatAction[] = [
  {
    value: 'divider',
    label: '分割线',
    apply: (chain) => chain.setHorizontalRule(),
  },
  {
    value: 'table',
    label: '表格（2 × 2）',
    apply: (chain) =>
      chain.insertTable({ rows: 2, cols: 2, withHeaderRow: true }),
  },
];

export const blockMenuActions = [...blockFormats, ...insertBlocks];
