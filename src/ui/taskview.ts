import type { Node as PMNode } from 'prosemirror-model';
import type { EditorView, NodeView } from 'prosemirror-view';
import { toggleTaskChecked } from '../commands';

/** Checklist item in the editor: a real checkbox that toggles the item; the text is editable next to it. */
export class TaskItemView implements NodeView {
  dom: HTMLLIElement;
  contentDOM: HTMLDivElement;
  private box: HTMLInputElement;

  constructor(
    private node: PMNode,
    private readonly view: EditorView,
    private readonly getPos: () => number | undefined,
    label: string
  ) {
    this.dom = document.createElement('li');
    this.dom.className = 'wds-task-item';
    const wrap = document.createElement('span');
    wrap.className = 'wds-task-check';
    wrap.contentEditable = 'false';
    this.box = document.createElement('input');
    this.box.type = 'checkbox';
    this.box.setAttribute('aria-label', label);
    this.box.addEventListener('mousedown', (event) => event.preventDefault());
    this.box.addEventListener('click', (event) => {
      event.preventDefault();
      const pos = this.getPos();
      if (pos === undefined || !this.view.editable) return;
      toggleTaskChecked(pos)(this.view.state, this.view.dispatch);
    });
    wrap.append(this.box);
    this.contentDOM = document.createElement('div');
    this.contentDOM.className = 'wds-task-text';
    this.dom.append(wrap, this.contentDOM);
    this.render();
  }

  private render(): void {
    const checked = !!this.node.attrs.checked;
    this.box.checked = checked;
    this.dom.dataset.checked = String(checked);
    this.box.disabled = !this.view.editable;
  }

  update(node: PMNode): boolean {
    if (node.type !== this.node.type) return false;
    this.node = node;
    this.render();
    return true;
  }

  stopEvent(event: Event): boolean {
    return event.target === this.box;
  }

  ignoreMutation(mutation: MutationRecord | { type: 'selection'; target: Node }): boolean {
    return mutation.type !== 'selection' && !this.contentDOM.contains(mutation.target);
  }
}
