import { NodeSelection } from 'prosemirror-state';
import type { Node as PMNode } from 'prosemirror-model';
import type { EditorView, NodeView } from 'prosemirror-view';
import { imgDomAttrs } from '../schema';

export interface ImageViewHooks {
  /** Double click: open the image dialog for the node at pos. */
  onEdit: (pos: number) => void;
  resizeLabel: string;
  captionPlaceholder: string;
}

type GetPos = () => number | undefined;

/** Image + bottom-right handle; dragging the handle changes the width attribute (height is dropped to keep the ratio). */
function imageBox(view: EditorView, getPos: GetPos, getNode: () => PMNode, hooks: ImageViewHooks) {
  const box = document.createElement('span');
  box.className = 'wds-image';
  const img = document.createElement('img');
  img.draggable = false;
  const handle = document.createElement('span');
  handle.className = 'wds-resize-handle';
  handle.title = hooks.resizeLabel;
  handle.setAttribute('aria-hidden', 'true');
  box.append(img, handle);

  const select = () => {
    const pos = getPos();
    if (pos !== undefined) view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)));
  };

  let resizing = false;
  handle.addEventListener('pointerdown', (event) => {
    if (!view.editable) return;
    event.preventDefault();
    event.stopPropagation();
    select();
    resizing = true;
    try {
      handle.setPointerCapture(event.pointerId);
    } catch {
      /* synthetic or already released pointer */
    }
    const startX = event.clientX;
    const startWidth = img.getBoundingClientRect().width;
    const maxWidth = Math.max(40, view.dom.clientWidth - 8);
    let width = startWidth;
    const move = (e: PointerEvent) => {
      width = Math.round(Math.min(maxWidth, Math.max(40, startWidth + e.clientX - startX)));
      img.style.width = `${width}px`;
      img.style.height = 'auto';
      box.dataset.size = `${width}px`;
    };
    const up = () => {
      resizing = false;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      delete box.dataset.size;
      img.style.width = '';
      img.style.height = '';
      const pos = getPos();
      if (pos === undefined || Math.abs(width - startWidth) < 2) return;
      const node = getNode();
      const tr = view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, width, height: null });
      view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, pos)));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  });

  box.addEventListener('dblclick', (event) => {
    if (!view.editable) return;
    event.preventDefault();
    select();
    const pos = getPos();
    if (pos !== undefined) hooks.onEdit(pos);
  });

  const render = (node: PMNode) => {
    const attrs = imgDomAttrs(node.attrs, false);
    for (const name of ['src', 'alt', 'title', 'width', 'height']) {
      if (attrs[name] !== undefined) img.setAttribute(name, attrs[name]);
      else img.removeAttribute(name);
    }
  };

  return { box, img, handle, select, render, isResizing: () => resizing };
}

const alignClass = (el: HTMLElement, align: unknown) => {
  el.classList.remove('wds-align-left', 'wds-align-center', 'wds-align-right');
  if (align) el.classList.add(`wds-align-${align}`);
};

export class ImageView implements NodeView {
  dom: HTMLElement;
  private node: PMNode;
  private parts: ReturnType<typeof imageBox>;

  constructor(node: PMNode, view: EditorView, getPos: GetPos, hooks: ImageViewHooks) {
    this.node = node;
    this.parts = imageBox(view, getPos, () => this.node, hooks);
    this.dom = this.parts.box;
    this.render();
  }

  private render(): void {
    this.parts.render(this.node);
    alignClass(this.dom, this.node.attrs.align);
  }

  update(node: PMNode): boolean {
    if (node.type !== this.node.type) return false;
    this.node = node;
    this.render();
    return true;
  }

  stopEvent(event: Event): boolean {
    return event.target === this.parts.handle || this.parts.isResizing();
  }

  ignoreMutation(): boolean {
    return true;
  }
}

/** <figure> with a non-editable image and an editable <figcaption> (the node content). */
export class FigureView implements NodeView {
  dom: HTMLElement;
  contentDOM: HTMLElement;
  private node: PMNode;
  private parts: ReturnType<typeof imageBox>;

  constructor(node: PMNode, view: EditorView, getPos: GetPos, hooks: ImageViewHooks) {
    this.node = node;
    this.dom = document.createElement('figure');
    this.dom.className = 'wds-figure';
    this.parts = imageBox(view, getPos, () => this.node, hooks);
    this.parts.box.contentEditable = 'false';
    // A click on the image selects the whole figure (a click in the caption places the cursor)
    this.parts.box.addEventListener('mousedown', (event) => {
      if (event.target === this.parts.handle || event.detail > 1) return;
      event.preventDefault();
      this.parts.select();
      view.focus();
    });
    this.contentDOM = document.createElement('figcaption');
    this.contentDOM.dataset.placeholder = hooks.captionPlaceholder;
    this.dom.append(this.parts.box, this.contentDOM);
    this.render();
  }

  private render(): void {
    this.parts.render(this.node);
    alignClass(this.dom, this.node.attrs.align);
    this.dom.classList.toggle('is-empty', this.node.content.size === 0);
  }

  update(node: PMNode): boolean {
    if (node.type !== this.node.type) return false;
    this.node = node;
    this.render();
    return true;
  }

  stopEvent(event: Event): boolean {
    return this.parts.box.contains(event.target as Node) && !event.type.startsWith('drag');
  }

  ignoreMutation(mutation: MutationRecord | { type: 'selection'; target: Node }): boolean {
    // Caption edits are handled by ProseMirror; changes to the image box are ours
    return !this.contentDOM.contains(mutation.target);
  }
}
