import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import {
  type EditorState,
  Plugin,
  PluginKey,
  type Transaction,
} from '@tiptap/pm/state';
import { Extension } from '@tiptap/react';

const key = new PluginKey('workbench-ordered-list-flow');

function isEmptyParagraph(node: ProseMirrorNode) {
  return (
    node.type.name === 'paragraph' && (!node.content || node.content.size === 0)
  );
}

interface Merge {
  from: number;
  to: number;
  node: ProseMirrorNode;
}

/**
 * Deleting a line inside a numbered list leaves two ordered lists separated by
 * empty paragraphs. The second list then restarts at 1 and the numbering looks
 * broken. Join such continuations back into one list so the numbers flow on.
 * Lists separated by real content are left alone: that is an intentional
 * restart.
 */
function collectJoins(
  parent: ProseMirrorNode,
  offset: number,
  depth: number,
  merges: Merge[],
  doc: ProseMirrorNode,
) {
  const blocks: { node: ProseMirrorNode; at: number }[] = [];
  parent.forEach((node, childOffset) => {
    const at = offset + 1 + childOffset;
    if (node.type.name === 'orderedList') blocks.push({ node, at });
    if (depth < 6) collectJoins(node, at, depth + 1, merges, doc);
  });
  for (let index = 0; index < blocks.length - 1; index += 1) {
    const current = blocks[index];
    const next = blocks[index + 1];
    if (!current || !next) continue;
    const gapStart = current.at + current.node.nodeSize;
    const gapEnd = next.at;
    if (gapEnd > gapStart) {
      let onlyEmpty = true;
      doc.nodesBetween(gapStart, gapEnd, (node) => {
        // Node boundaries report the container too; only leaf blocks matter.
        if (node.isTextblock && !isEmptyParagraph(node)) onlyEmpty = false;
        if (node.isLeaf && !isEmptyParagraph(node)) onlyEmpty = false;
      });
      if (!onlyEmpty) continue;
    }
    if ((current.node.attrs.type ?? null) !== (next.node.attrs.type ?? null))
      continue;
    merges.push({
      from: current.at,
      to: gapEnd + next.node.nodeSize,
      node: current.node.type.create(
        { ...current.node.attrs, start: current.node.attrs.start ?? 1 },
        current.node.content.append(next.node.content),
      ),
    });
    index += 1;
  }
}

function joinSplitLists(doc: ProseMirrorNode, tr: Transaction): boolean {
  const merges: Merge[] = [];
  collectJoins(doc, -1, 0, merges, doc);
  if (!merges.length) return false;
  for (const merge of merges.sort((a, b) => b.from - a.from))
    tr.replaceWith(merge.from, merge.to, merge.node);
  return tr.docChanged;
}

export const OrderedListFlow = Extension.create({
  name: 'workbenchOrderedListFlow',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key,
        appendTransaction(transactions, _old, state: EditorState) {
          if (!transactions.some((transaction) => transaction.docChanged))
            return null;
          const tr = state.tr;
          return joinSplitLists(state.doc, tr) ? tr : null;
        },
      }),
    ];
  },
});
