import { setBlockType, toggleMark, wrapIn, lift } from 'prosemirror-commands';
import { wrapInList, liftListItem, sinkListItem } from 'prosemirror-schema-list';
import type { MarkType, NodeType } from 'prosemirror-model';
import { NodeSelection, TextSelection, type Command, type EditorState, type Transaction } from 'prosemirror-state';
import { Fragment, type Node as PMNode } from 'prosemirror-model';
import { isInTable, goToNextCell, addRowAfter } from 'prosemirror-tables';
import { schema, type Align } from './schema';

export type BlockKind = 'paragraph' | 'heading1' | 'heading2' | 'heading3' | 'heading4' | 'codeBlock';

export function markActive(state: EditorState, type: MarkType): boolean {
  const { from, $from, to, empty } = state.selection;
  if (empty) return !!type.isInSet(state.storedMarks || $from.marks());
  return state.doc.rangeHasMark(from, to, type);
}

/** The block style of the textblock that holds the cursor, used by the style dropdown. */
export function currentBlock(state: EditorState): BlockKind | null {
  const parent = state.selection.$from.parent;
  if (parent.type === schema.nodes.paragraph) return 'paragraph';
  if (parent.type === schema.nodes.code_block) return 'codeBlock';
  if (parent.type === schema.nodes.heading) return `heading${parent.attrs.level}` as BlockKind;
  return null;
}

export function setBlock(kind: BlockKind): Command {
  if (kind === 'paragraph') return setBlockType(schema.nodes.paragraph);
  if (kind === 'codeBlock') return setBlockType(schema.nodes.code_block);
  return setBlockType(schema.nodes.heading, { level: Number(kind.slice(-1)) });
}

export const toggle = (name: 'strong' | 'em' | 'underline' | 'strike' | 'code' | 'subscript' | 'superscript'): Command => toggleMark(schema.marks[name]);

/** Inside a node of this type somewhere up the tree? */
export function inside(state: EditorState, type: NodeType): boolean {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) if ($from.node(d).type === type) return true;
  return false;
}

const isList = (type: NodeType) => type === schema.nodes.bullet_list || type === schema.nodes.ordered_list || type === schema.nodes.task_list;

/** Type of the closest list around the cursor (bullet_list / ordered_list / task_list) or null. */
export function nearestList(state: EditorState): NodeType | null {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) {
    const type = $from.node(d).type;
    if (isList(type)) return type;
  }
  return null;
}

/** The same list with another type; items become checklist items or plain list items (checked state is dropped). */
function convertList(list: PMNode, type: NodeType): PMNode {
  const itemType = type === schema.nodes.task_list ? schema.nodes.task_item : schema.nodes.list_item;
  if (list.type === type) return list;
  const items: PMNode[] = [];
  list.forEach((item) => items.push(itemType.create(itemType === schema.nodes.task_item ? { checked: false } : null, item.content)));
  return type.create(type === schema.nodes.ordered_list ? { order: 1 } : null, items);
}

/** Lists toggle: clicking the active list type unwraps it, another list type converts it. */
export function toggleList(type: NodeType): Command {
  return (state, dispatch, view) => {
    const { $from } = state.selection;
    for (let d = $from.depth; d > 0; d--) {
      const node = $from.node(d);
      if (!isList(node.type)) continue;
      if (node.type === type) {
        const item = node.type === schema.nodes.task_list ? schema.nodes.task_item : schema.nodes.list_item;
        return liftListItem(item)(state, dispatch, view);
      }
      if (dispatch) {
        const pos = $from.before(d);
        const sameItems = (node.type === schema.nodes.task_list) === (type === schema.nodes.task_list);
        const tr = sameItems ? state.tr.setNodeMarkup(pos, type) : state.tr.replaceWith(pos, pos + node.nodeSize, convertList(node, type));
        if (!sameItems) tr.setSelection(TextSelection.create(tr.doc, Math.min(state.selection.from, tr.doc.content.size)));
        dispatch(tr.scrollIntoView());
      }
      return true;
    }
    return wrapInList(type)(state, dispatch, view);
  };
}

/** Clicks on a checklist checkbox (and the keyboard command Mod-Enter in a checklist item). */
export function toggleTaskChecked(pos?: number): Command {
  return (state, dispatch) => {
    let at = pos;
    if (at === undefined) {
      const { $from } = state.selection;
      for (let d = $from.depth; d > 0 && at === undefined; d--) if ($from.node(d).type === schema.nodes.task_item) at = $from.before(d);
    }
    const node = at === undefined ? null : state.doc.nodeAt(at);
    if (!node || node.type !== schema.nodes.task_item) return false;
    if (dispatch) dispatch(state.tr.setNodeMarkup(at!, undefined, { ...node.attrs, checked: !node.attrs.checked }));
    return true;
  };
}

export const indent: Command = (state, dispatch, view) =>
  sinkListItem(schema.nodes.list_item)(state, dispatch, view) || sinkListItem(schema.nodes.task_item)(state, dispatch, view);
export const outdent: Command = (state, dispatch, view) =>
  liftListItem(schema.nodes.list_item)(state, dispatch, view) || liftListItem(schema.nodes.task_item)(state, dispatch, view) || lift(state, dispatch);

export function toggleBlockquote(): Command {
  return (state, dispatch) => (inside(state, schema.nodes.blockquote) ? lift(state, dispatch) : wrapIn(schema.nodes.blockquote)(state, dispatch));
}

/** Alignment applies to every paragraph and heading touched by the selection. */
/** `start` is the side text starts on (right in right-to-left editors); that alignment is stored as no attribute. */
export function setAlign(align: Align, start: 'left' | 'right' = 'left'): Command {
  return (state, dispatch) => {
    const value = align === start ? null : align;
    const { from, to } = state.selection;
    const tr = state.tr;
    let applicable = false;
    state.doc.nodesBetween(from, to, (node, pos) => {
      if (node.type === schema.nodes.paragraph || node.type === schema.nodes.heading) {
        applicable = true;
        if (node.attrs.align !== value) tr.setNodeMarkup(pos, undefined, { ...node.attrs, align: value });
        return false;
      }
      return true;
    });
    if (!applicable) return false;
    if (dispatch) dispatch(tr);
    return true;
  };
}

export function currentAlign(state: EditorState, start: 'left' | 'right' = 'left'): Align {
  const parent = state.selection.$from.parent;
  return (parent.attrs.align as Align | null) ?? start;
}

export const insertHorizontalRule: Command = (state, dispatch) => {
  const hr = schema.nodes.horizontal_rule;
  if (!dispatch) return true;
  const tr = state.tr.replaceSelectionWith(hr.create());
  // Keep typing possible after a rule inserted at the end of the document
  const after = tr.selection.$from;
  if (!after.nodeAfter && after.parent.type === schema.nodes.doc) {
    tr.insert(after.pos, schema.nodes.paragraph.create());
  }
  dispatch(tr.scrollIntoView());
  return true;
};

/** Removes inline marks (keeps links) and turns headings / code blocks back into paragraphs. */
export const clearFormatting: Command = (state, dispatch) => {
  const { from, to, empty } = state.selection;
  const tr = state.tr;
  if (!empty) {
    for (const mark of Object.values(schema.marks)) if (mark !== schema.marks.link) tr.removeMark(from, to, mark);
  } else {
    tr.setStoredMarks([]);
  }
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (node.isTextblock && node.type !== schema.nodes.paragraph) {
      tr.setBlockType(pos, pos + node.nodeSize, schema.nodes.paragraph);
      return false;
    }
    if (node.type === schema.nodes.paragraph && (node.attrs.align || node.attrs.lineHeight)) tr.setNodeMarkup(pos, undefined, { ...node.attrs, align: null, lineHeight: null });
    return true;
  });
  if (dispatch) dispatch(tr);
  return true;
};

/** Range of the link mark around the cursor (or the selection), used to edit or remove a link. */
export function linkRange(state: EditorState): { from: number; to: number; href: string; title: string | null; target: string | null } | null {
  const type = schema.marks.link;
  const { $from, from, to, empty } = state.selection;
  if (!empty) {
    let found: { from: number; to: number; href: string; title: string | null; target: string | null } | null = null;
    state.doc.nodesBetween(from, to, (node, pos) => {
      const mark = type.isInSet(node.marks);
      if (mark && !found) found = { from: Math.max(pos, from), to: Math.min(pos + node.nodeSize, to), ...(mark.attrs as { href: string; title: string | null; target: string | null }) };
    });
    return found;
  }
  const mark = type.isInSet($from.marks()) ?? type.isInSet($from.nodeBefore?.marks ?? []);
  if (!mark) return null;
  // Split the parent's children into contiguous runs carrying this exact link and pick the run around the cursor
  const start = $from.start();
  const runs: Array<[number, number]> = [];
  let offset = 0;
  $from.parent.forEach((child) => {
    const childFrom = start + offset;
    const childTo = childFrom + child.nodeSize;
    if (mark.isInSet(child.marks)) {
      const last = runs[runs.length - 1];
      if (last && last[1] === childFrom) last[1] = childTo;
      else runs.push([childFrom, childTo]);
    }
    offset += child.nodeSize;
  });
  const run = runs.find(([a, b]) => a <= $from.pos && $from.pos <= b);
  if (!run) return null;
  return { from: run[0], to: run[1], ...(mark.attrs as { href: string; title: string | null; target: string | null }) };
}

/** The selected image or figure (click on an image selects it). */
/** The selected shortcode chip, if any. */
export function selectedShortcode(state: EditorState): { pos: number; node: PMNode } | null {
  const sel = state.selection;
  return sel instanceof NodeSelection && sel.node.type === schema.nodes.shortcode ? { pos: sel.from, node: sel.node } : null;
}

/** The selected video node, if any. */
export function selectedVideo(state: EditorState): { pos: number; node: PMNode } | null {
  const sel = state.selection;
  return sel instanceof NodeSelection && sel.node.type === schema.nodes.video ? { pos: sel.from, node: sel.node } : null;
}

export function selectedImage(state: EditorState): { pos: number; attrs: Record<string, unknown>; figure: boolean; node: PMNode } | null {
  const sel = state.selection;
  if (sel instanceof NodeSelection && (sel.node.type === schema.nodes.image || sel.node.type === schema.nodes.figure)) {
    return { pos: sel.from, attrs: sel.node.attrs, figure: sel.node.type === schema.nodes.figure, node: sel.node };
  }
  return null;
}

/** Inline image -> figure with an (empty) caption. The cursor moves into the caption. */
export function imageToFigure(tr: Transaction, pos: number, attrs: Record<string, unknown>): Transaction {
  const figure = schema.nodes.figure.create(attrs);
  const $pos = tr.doc.resolve(pos);
  const parent = $pos.parent;
  // An image alone in its paragraph: replace the whole paragraph
  if (parent.type === schema.nodes.paragraph && parent.childCount === 1) {
    tr.replaceWith($pos.before(), $pos.after(), figure);
  } else {
    tr.replaceRangeWith(pos, pos + 1, figure);
  }
  let figurePos = -1;
  tr.doc.descendants((node, p) => {
    if (figurePos >= 0) return false;
    if (node.type === schema.nodes.figure && node.attrs.src === attrs.src && node.content.size === 0) figurePos = p;
    return true;
  });
  if (figurePos >= 0) tr.setSelection(TextSelection.create(tr.doc, figurePos + 1));
  return tr;
}

/** Figure -> paragraph with the inline image; a non-empty caption becomes the next paragraph. */
export function figureToImage(tr: Transaction, pos: number, figure: PMNode, attrs: Record<string, unknown>): Transaction {
  const image = schema.nodes.image.create(attrs);
  const blocks = [schema.nodes.paragraph.create(null, image)];
  if (figure.content.size) blocks.push(schema.nodes.paragraph.create(null, figure.content));
  tr.replaceWith(pos, pos + figure.nodeSize, Fragment.from(blocks));
  return tr.setSelection(NodeSelection.create(tr.doc, pos + 1));
}

/** A rows x cols table, the first row as header cells. */
export function createTable(rows: number, cols: number, header = true): PMNode {
  const n = schema.nodes;
  const row = (cellType: typeof n.table_cell) => n.table_row.create(null, Array.from({ length: cols }, () => cellType.createAndFill()!));
  return n.table.create(null, Array.from({ length: rows }, (_, i) => row(header && i === 0 ? n.table_header : n.table_cell)));
}

/** Inserts a table at the cursor and puts the cursor in its first cell. A paragraph follows a table at the end. */
export function insertTable(rows: number, cols: number): Command {
  return (state, dispatch) => {
    if (isInTable(state)) return false;
    if (!dispatch) return true;
    const table = createTable(rows, cols);
    const tr = state.tr;
    const $from = state.selection.$from;
    const emptyParagraph = $from.parent.type === schema.nodes.paragraph && $from.parent.content.size === 0 && $from.depth === 1;
    if (emptyParagraph) tr.replaceWith($from.before(), $from.after(), table);
    else tr.replaceSelectionWith(table);
    // Find the inserted table and the block after it
    let tablePos = -1;
    tr.doc.descendants((node, pos) => {
      if (tablePos >= 0) return false;
      if (node === table) tablePos = pos; // ProseMirror inserts the same node instance
      return tablePos < 0 && node.type !== schema.nodes.table;
    });
    if (tablePos >= 0) {
      const after = tablePos + tr.doc.nodeAt(tablePos)!.nodeSize;
      if (after >= tr.doc.content.size) tr.insert(after, schema.nodes.paragraph.create());
      tr.setSelection(TextSelection.create(tr.doc, tablePos + 4)); // inside table > row > cell > paragraph
    }
    dispatch(tr.scrollIntoView());
    return true;
  };
}

/** Tab in the last cell adds a row, like word processors do. */
export const nextCellOrAddRow: Command = (state, dispatch, view) => {
  if (!isInTable(state)) return false;
  if (goToNextCell(1)(state, dispatch)) return true;
  if (!dispatch || !view) return true;
  addRowAfter(state, dispatch);
  return goToNextCell(1)(view.state, dispatch);
};

export const previousCell: Command = (state, dispatch) => isInTable(state) && goToNextCell(-1)(state, dispatch);

/** Color of the text color / highlight mark at the cursor or across the selection (null when mixed or none). */
export function markColor(state: EditorState, name: 'textColor' | 'highlight'): string | null {
  const type = schema.marks[name];
  const { from, to, empty, $from } = state.selection;
  if (empty) return (type.isInSet(state.storedMarks || $from.marks())?.attrs.color as string) ?? null;
  let color: string | null | undefined;
  state.doc.nodesBetween(from, to, (node) => {
    if (!node.isText || color === null) return;
    const c = (type.isInSet(node.marks)?.attrs.color as string) ?? null;
    color = color === undefined || color === c ? c : null;
  });
  return color ?? null;
}

/** Applies (or with null removes) a text color / highlight; with an empty selection it applies to what is typed next. */
export function setMarkColor(name: 'textColor' | 'highlight', color: string | null): Command {
  return (state, dispatch) => {
    const type = schema.marks[name];
    const { from, to, empty } = state.selection;
    if (!dispatch) return true;
    const tr = state.tr;
    if (empty) {
      tr.removeStoredMark(type);
      if (color) tr.addStoredMark(type.create({ color }));
    } else {
      tr.removeMark(from, to, type);
      if (color) tr.addMark(from, to, type.create({ color }));
    }
    dispatch(tr.scrollIntoView());
    return true;
  };
}

// ---------- font family, font size, line height ----------

type ValueMark = 'fontSize' | 'fontFamily';
const VALUE_ATTR: Record<ValueMark, string> = { fontSize: 'size', fontFamily: 'family' };

/** Font size / family at the cursor or across the selection: the value, null for none, undefined when mixed. */
export function markValue(state: EditorState, name: ValueMark): string | null | undefined {
  const type = schema.marks[name];
  const attr = VALUE_ATTR[name];
  const { from, to, empty, $from } = state.selection;
  if (empty) return (type.isInSet(state.storedMarks || $from.marks())?.attrs[attr] as string) ?? null;
  let value: string | null | undefined;
  let first = true;
  state.doc.nodesBetween(from, to, (node) => {
    if (!node.isText) return;
    const v = (type.isInSet(node.marks)?.attrs[attr] as string) ?? null;
    if (first) {
      value = v;
      first = false;
    } else if (value !== v) value = undefined;
  });
  return first ? null : value;
}

/** Sets (or with null removes) the font size / family; with an empty selection it applies to what is typed next. */
export function setMarkValue(name: ValueMark, value: string | null): Command {
  return (state, dispatch) => {
    const type = schema.marks[name];
    const { from, to, empty } = state.selection;
    if (!dispatch) return true;
    const tr = state.tr;
    const mark = value ? type.create({ [VALUE_ATTR[name]]: value }) : null;
    if (empty) {
      tr.removeStoredMark(type);
      if (mark) tr.addStoredMark(mark);
    } else {
      tr.removeMark(from, to, type);
      if (mark) tr.addMark(from, to, mark);
    }
    dispatch(tr.scrollIntoView());
    return true;
  };
}

/** Line height of every paragraph and heading in the selection (null = the site's default). */
export function setLineHeight(value: string | null): Command {
  return (state, dispatch) => {
    const { from, to } = state.selection;
    const tr = state.tr;
    let applicable = false;
    state.doc.nodesBetween(from, to, (node, pos) => {
      if (node.type === schema.nodes.paragraph || node.type === schema.nodes.heading) {
        applicable = true;
        if (node.attrs.lineHeight !== value) tr.setNodeMarkup(pos, undefined, { ...node.attrs, lineHeight: value });
        return false;
      }
      return true;
    });
    if (!applicable) return false;
    if (dispatch) dispatch(tr);
    return true;
  };
}

export function currentLineHeight(state: EditorState): string | null | undefined {
  const { from, to } = state.selection;
  let value: string | null | undefined;
  let first = true;
  state.doc.nodesBetween(from, to, (node) => {
    if (node.type !== schema.nodes.paragraph && node.type !== schema.nodes.heading) return true;
    const v = (node.attrs.lineHeight as string) ?? null;
    if (first) {
      value = v;
      first = false;
    } else if (v !== value) value = undefined;
    return false;
  });
  return first ? null : value;
}
