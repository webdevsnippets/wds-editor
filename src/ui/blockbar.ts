import { Plugin, PluginKey, TextSelection, type EditorState } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import { Fragment, type Node as PMNode } from 'prosemirror-model';
import { icons } from './icons';
import { openDialog } from './dialog';
import { parseHtml, serializeHtml, formatHtml } from '../html';
import type { Messages } from '../i18n';
import type { WDSEditor } from '../editor';

/** The outermost layout block (div / section with classes) around the selection: { pos, node } or null. */
export function activeBlock(state: EditorState): { pos: number; node: PMNode } | null {
  const $from = state.selection.$from;
  for (let depth = 1; depth <= $from.depth; depth++) {
    const node = $from.node(depth);
    if (node.type.name === 'container') return { pos: $from.before(depth), node };
  }
  // A selected block itself (node selection on a container)
  const selected = (state.selection as { node?: PMNode }).node;
  if (selected?.type.name === 'container') return { pos: state.selection.from, node: selected };
  return null;
}

const blockKey = new PluginKey('wdsBlock');

/** Dashed outline on the block the cursor is in, so the user sees what the block toolbar acts on. */
export function blockOutline(enabled: () => boolean): Plugin {
  return new Plugin({
    key: blockKey,
    props: {
      decorations(state) {
        if (!enabled()) return null;
        const block = activeBlock(state);
        if (!block) return null;
        return DecorationSet.create(state.doc, [Decoration.node(block.pos, block.pos + block.node.nodeSize, { class: 'wds-block-active' })]);
      }
    }
  });
}

/** Moves the block at pos one place up (-1) or down (1) among its siblings. */
export function moveBlock(state: EditorState, pos: number, dir: -1 | 1) {
  const $pos = state.doc.resolve(pos);
  const parent = $pos.parent;
  const index = $pos.index();
  const node = parent.child(index);
  const target = index + dir;
  if (target < 0 || target >= parent.childCount) return null;
  const other = parent.child(target);
  const tr = state.tr;
  if (dir === -1) {
    const start = pos - other.nodeSize;
    tr.replaceWith(start, pos + node.nodeSize, Fragment.from([node, other]));
    return { tr, pos: start };
  }
  tr.replaceWith(pos, pos + node.nodeSize + other.nodeSize, Fragment.from([other, node]));
  return { tr, pos: pos + other.nodeSize };
}

/**
 * Small toolbar at the top corner of the active layout block: edit its HTML, move it up or down, delete it.
 * Shown while the editor (or the toolbar) has focus and the cursor is inside a block.
 */
export class BlockToolbar {
  readonly element: HTMLElement;
  private readonly buttons: Record<'html' | 'up' | 'down' | 'delete', HTMLButtonElement>;
  private frame = 0;

  constructor(
    private readonly editor: WDSEditor,
    private readonly view: EditorView,
    private readonly t: Messages
  ) {
    this.element = document.createElement('div');
    this.element.className = 'wds-blockbar';
    this.element.setAttribute('role', 'toolbar');
    this.element.setAttribute('aria-label', t.blockToolbar);
    this.element.hidden = true;
    const make = (icon: string, label: string, run: () => void) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'wds-button-tool';
      button.innerHTML = icon;
      button.title = label;
      button.setAttribute('aria-label', label);
      button.addEventListener('mousedown', (event) => event.preventDefault()); // keep the editor selection
      button.addEventListener('click', run);
      this.element.append(button);
      return button;
    };
    this.buttons = {
      html: make(icons.code, t.blockEditHtml, () => this.editHtml()),
      up: make(icons.arrowUp, t.blockMoveUp, () => this.move(-1)),
      down: make(icons.arrowDown, t.blockMoveDown, () => this.move(1)),
      delete: make(icons.trash, t.blockDelete, () => this.remove())
    };
    editor.root.append(this.element);
    window.addEventListener('scroll', this.onScroll, true);
    window.addEventListener('resize', this.onScroll);
  }

  private readonly onScroll = () => {
    if (this.element.hidden) return;
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => this.place());
  };

  private block() {
    return activeBlock(this.view.state);
  }

  update(): void {
    const block = this.block();
    const focused = this.view.hasFocus() || this.element.contains(document.activeElement);
    if (!block || !focused || this.editor.isReadOnly() || this.editor.isSourceMode()) return this.hide();
    const $pos = this.view.state.doc.resolve(block.pos);
    this.buttons.up.disabled = $pos.index() === 0;
    this.buttons.down.disabled = $pos.index() >= $pos.parent.childCount - 1;
    this.element.hidden = false;
    this.place();
  }

  private place(): void {
    const block = this.block();
    const dom = block && (this.view.nodeDOM(block.pos) as HTMLElement | null);
    if (!dom || !(dom instanceof HTMLElement)) return this.hide();
    const rect = dom.getBoundingClientRect();
    const box = this.view.dom.getBoundingClientRect();
    if (box.height && (rect.bottom < box.top || rect.top > box.bottom)) return this.hide();
    const width = this.element.offsetWidth;
    const height = this.element.offsetHeight;
    const rtl = getComputedStyle(this.view.dom).direction === 'rtl';
    const left = rtl ? rect.left : rect.right - width;
    // Above the block's top edge; inside it when there is no room above
    const top = Math.max(rect.top, box.top) - height - 4;
    this.element.style.left = `${Math.max(4, Math.min(left, window.innerWidth - width - 4))}px`;
    this.element.style.top = `${top >= 4 ? top : Math.max(rect.top, box.top) + 4}px`;
  }

  hide(): void {
    this.element.hidden = true;
  }

  private move(dir: -1 | 1): void {
    const block = this.block();
    if (!block) return;
    const result = moveBlock(this.view.state, block.pos, dir);
    if (!result) return;
    const { tr, pos } = result;
    // Keep the cursor inside the moved block
    tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 1)));
    this.view.dispatch(tr.scrollIntoView());
    this.view.focus();
  }

  private remove(): void {
    const block = this.block();
    if (!block) return;
    const tr = this.view.state.tr.delete(block.pos, block.pos + block.node.nodeSize);
    if (!tr.doc.childCount) tr.insert(0, this.view.state.schema.nodes.paragraph.create());
    tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(block.pos, tr.doc.content.size))));
    this.view.dispatch(tr.scrollIntoView());
    this.view.focus();
  }

  private editHtml(): void {
    const block = this.block();
    if (!block) return;
    const { pos, node } = block;
    const html = formatHtml(serializeHtml(this.view.state.schema.topNodeType.create(null, node)));
    openDialog(this.editor.root, {
      title: this.t.blockEditHtml,
      submitLabel: this.t.save,
      cancelLabel: this.t.cancel,
      closeLabel: this.t.close,
      fields: [{ name: 'html', label: this.t.blockHtmlLabel, type: 'code', value: html }],
      onSubmit: (values) => {
        const current = this.view.state.doc.nodeAt(pos);
        if (current !== node) return; // the document changed meanwhile
        const content = parseHtml(String(values.html)).content;
        const tr = this.view.state.tr;
        if (content.size) tr.replaceWith(pos, pos + node.nodeSize, content);
        else tr.delete(pos, pos + node.nodeSize);
        if (!tr.doc.childCount) tr.insert(0, this.view.state.schema.nodes.paragraph.create());
        tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(pos + 1, tr.doc.content.size))));
        this.view.dispatch(tr.scrollIntoView());
      },
      onClose: () => this.view.focus()
    });
  }

  destroy(): void {
    cancelAnimationFrame(this.frame);
    window.removeEventListener('scroll', this.onScroll, true);
    window.removeEventListener('resize', this.onScroll);
    this.element.remove();
  }
}
