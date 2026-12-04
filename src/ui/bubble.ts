import { TextSelection, type EditorState } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { createToolbar, type ToolbarItem } from '../toolbar';
import type { Messages } from '../i18n';
import type { WDSEditor } from '../editor';

export const DEFAULT_BUBBLE_TOOLBAR = ['bold', 'italic', 'underline', 'strike', 'code', '|', 'link', 'textColor', 'highlight'];

/**
 * Small toolbar above selected text. It appears once the mouse button is released (not while dragging),
 * stays while one of its menus is open and hides on Escape, on an empty selection and when the editor loses focus.
 */
export class BubbleToolbar {
  readonly element: HTMLElement;
  private readonly toolbar: { element: HTMLElement; update: (state: EditorState) => void };
  private mouseDown = false;
  private dismissed: { from: number; to: number } | null = null;
  private frame = 0;

  constructor(
    private readonly editor: WDSEditor,
    private readonly view: EditorView,
    names: string[],
    t: Messages,
    custom: Record<string, ToolbarItem> = {}
  ) {
    this.toolbar = createToolbar(editor, names, t, custom);
    this.toolbar.element.setAttribute('aria-label', t.bubbleToolbar);
    this.element = document.createElement('div');
    this.element.className = 'wds-bubble';
    this.element.hidden = true;
    this.element.append(this.toolbar.element);
    editor.root.append(this.element);

    view.dom.addEventListener('mousedown', this.onMouseDown);
    document.addEventListener('mouseup', this.onMouseUp);
    view.dom.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('scroll', this.onScroll, true);
    window.addEventListener('resize', this.onScroll);
  }

  private readonly onMouseDown = (event: MouseEvent) => {
    if (event.button !== 0) return;
    this.mouseDown = true;
    this.hide();
  };

  private readonly onMouseUp = () => {
    if (!this.mouseDown) return;
    this.mouseDown = false;
    // After ProseMirror has read the final selection
    setTimeout(() => this.update(), 0);
  };

  private readonly onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && !this.element.hidden) {
      const { from, to } = this.view.state.selection;
      this.dismissed = { from, to };
      this.hide();
    }
  };

  private readonly onScroll = () => {
    if (this.element.hidden) return;
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => this.place());
  };

  private menuOpen(): boolean {
    return !!this.element.querySelector('[aria-expanded="true"]');
  }

  private shouldShow(): boolean {
    const { state } = this.view;
    const selection = state.selection;
    if (this.mouseDown || !(selection instanceof TextSelection) || selection.empty) return false;
    if (selection.$from.parent.type.spec.code || selection.$to.parent.type.spec.code) return false;
    if (this.editor.isReadOnly() || this.editor.isSourceMode()) return false;
    if (this.dismissed && this.dismissed.from === selection.from && this.dismissed.to === selection.to) return false;
    this.dismissed = null;
    const active = document.activeElement;
    return this.view.hasFocus() || this.element.contains(active) || this.menuOpen();
  }

  update(): void {
    if (this.menuOpen()) return; // keep the menu's anchor where it is
    if (!this.shouldShow()) return this.hide();
    this.toolbar.update(this.view.state);
    this.element.hidden = false;
    this.place();
  }

  private place(): void {
    const { from, to } = this.view.state.selection;
    let start: { left: number; top: number; bottom: number };
    let end: { left: number; top: number; bottom: number };
    try {
      start = this.view.coordsAtPos(from);
      end = this.view.coordsAtPos(to);
    } catch {
      return this.hide();
    }
    const box = this.view.dom.getBoundingClientRect();
    if (box.height && (end.bottom < box.top || start.top > box.bottom)) return this.hide(); // scrolled out of the content area
    const width = this.element.offsetWidth;
    const height = this.element.offsetHeight;
    const top = Math.min(start.top, end.top);
    const bottom = Math.max(start.bottom, end.bottom);
    // Centered over the selection's first line; below the selection when there is no room above
    const center = start.top === end.top ? (start.left + end.left) / 2 : start.left;
    this.element.style.left = `${Math.max(4, Math.min(center - width / 2, window.innerWidth - width - 4))}px`;
    this.element.style.top = `${top - height - 8 >= 4 ? top - height - 8 : bottom + 8}px`;
  }

  hide(): void {
    if (this.element.hidden || this.menuOpen()) return;
    this.element.hidden = true;
  }

  destroy(): void {
    cancelAnimationFrame(this.frame);
    this.view.dom.removeEventListener('mousedown', this.onMouseDown);
    document.removeEventListener('mouseup', this.onMouseUp);
    this.view.dom.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('scroll', this.onScroll, true);
    window.removeEventListener('resize', this.onScroll);
    this.element.remove();
  }
}
