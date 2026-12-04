import { Plugin, PluginKey, type EditorState } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';

/**
 * "/" menu: typing "/" at the start of a paragraph (or after a space) opens a list of blocks to insert.
 * The typed text after "/" filters the list; arrow keys, Enter / Tab and Escape work as in any menu.
 */

export interface SlashItem {
  id: string;
  label: string;
  /** Icon HTML (SVG) or a short text badge such as "H1". */
  icon: string;
  /** Extra search words (English), e.g. "h1 title". */
  keywords?: string;
  run: () => void;
}

interface SlashState {
  from: number;
  query: string;
}

export const slashKey = new PluginKey<SlashState | null>('wds-slash');

export function filterSlashItems(items: SlashItem[], query: string): SlashItem[] {
  const q = query.toLowerCase();
  if (!q) return items;
  const scored: Array<[number, SlashItem]> = [];
  for (const item of items) {
    const label = item.label.toLowerCase();
    const words = `${label} ${item.id.toLowerCase()} ${(item.keywords ?? '').toLowerCase()}`.split(/\s+/);
    const score = label.startsWith(q) ? 0 : words.some((w) => w.startsWith(q)) ? 1 : label.includes(q) ? 2 : -1;
    if (score >= 0) scored.push([score, item]);
  }
  return scored.sort((a, b) => a[0] - b[0]).map(([, item]) => item);
}

function validate(state: EditorState, from: number): SlashState | null {
  const { selection, doc } = state;
  if (!selection.empty || selection.from <= from || from < 0 || from >= doc.content.size) return null;
  if (doc.textBetween(from, from + 1) !== '/') return null;
  const $from = selection.$from;
  if ($from.start() > from) return null;
  const query = doc.textBetween(from + 1, selection.from);
  if (/\s/.test(query) || query.length > 32) return null;
  return { from, query };
}

export function slashPlugin(host: HTMLElement, getItems: () => SlashItem[], labels: { menu: string }): Plugin<SlashState | null> {
  let index = 0;
  let visible: SlashItem[] = [];
  let list: HTMLElement | null = null;
  let lastQuery: string | null = null;

  const close = (view: EditorView) => view.dispatch(view.state.tr.setMeta(slashKey, 'close'));

  const choose = (view: EditorView, item: SlashItem) => {
    const state = slashKey.getState(view.state);
    if (!state) return;
    // The "/query" text goes away, then the block is inserted where it was
    view.dispatch(view.state.tr.delete(state.from, view.state.selection.from).setMeta(slashKey, 'close'));
    view.focus();
    item.run();
  };

  const render = (view: EditorView) => {
    if (!list) return;
    list.replaceChildren(
      ...visible.map((item, i) => {
        const option = document.createElement('div');
        option.className = 'wds-slash-item';
        option.id = `wds-slash-${item.id}`;
        option.setAttribute('role', 'option');
        option.setAttribute('aria-selected', String(i === index));
        const icon = document.createElement('span');
        icon.className = 'wds-slash-icon';
        icon.innerHTML = item.icon;
        const label = document.createElement('span');
        label.textContent = item.label;
        option.append(icon, label);
        option.addEventListener('mousedown', (e) => e.preventDefault());
        option.addEventListener('click', () => choose(view, item));
        option.addEventListener('mousemove', () => {
          if (index !== i) {
            index = i;
            render(view);
          }
        });
        return option;
      })
    );
    view.dom.setAttribute('aria-activedescendant', `wds-slash-${visible[index].id}`);
    list.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  };

  const hide = (view: EditorView) => {
    if (list) list.hidden = true;
    visible = [];
    lastQuery = null;
    view.dom.removeAttribute('aria-activedescendant');
    view.dom.removeAttribute('aria-controls');
  };

  return new Plugin<SlashState | null>({
    key: slashKey,
    state: {
      init: () => null,
      apply(tr, prev, _old, state) {
        const meta = tr.getMeta(slashKey) as 'close' | { open: number } | undefined;
        if (meta === 'close') return null;
        if (meta) return validate(state, meta.open);
        if (!prev) return null;
        return validate(state, tr.mapping.map(prev.from));
      }
    },
    props: {
      handleTextInput(view, from, to, text) {
        if (text !== '/' || !view.editable) return false;
        const $from = view.state.doc.resolve(from);
        if ($from.parent.type.name !== 'paragraph') return false;
        const before = from > $from.start() ? view.state.doc.textBetween(from - 1, from) : '';
        if (before && !/\s/.test(before)) return false;
        view.dispatch(view.state.tr.insertText('/', from, to).setMeta(slashKey, { open: from }));
        return true;
      },
      handleKeyDown(view, event) {
        if (!slashKey.getState(view.state) || !visible.length) return false;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          index = (index + (event.key === 'ArrowDown' ? 1 : -1) + visible.length) % visible.length;
          render(view);
          return true;
        }
        if (event.key === 'Enter' || event.key === 'Tab') {
          choose(view, visible[index]);
          return true;
        }
        if (event.key === 'Escape') {
          close(view);
          return true;
        }
        return false;
      },
      handleDOMEvents: {
        blur(view) {
          if (slashKey.getState(view.state)) close(view);
          return false;
        }
      }
    },
    view() {
      return {
        update(view) {
          const state = slashKey.getState(view.state);
          if (!state) return hide(view);
          if (state.query !== lastQuery) {
            visible = filterSlashItems(getItems(), state.query);
            index = 0;
            lastQuery = state.query;
          }
          if (!visible.length) {
            if (list) list.hidden = true;
            return;
          }
          if (!list) {
            list = document.createElement('div');
            list.className = 'wds-menu wds-slash';
            list.id = `wds-slash-list-${Math.random().toString(36).slice(2)}`;
            list.setAttribute('role', 'listbox');
            list.setAttribute('aria-label', labels.menu);
            host.append(list);
          }
          list.hidden = false;
          view.dom.setAttribute('aria-controls', list.id);
          render(view);
          // Below the "/" (fixed, like the other menus); above it when there is no room
          const at = view.coordsAtPos(state.from);
          const height = list.offsetHeight;
          const width = list.offsetWidth;
          const below = window.innerHeight - at.bottom - 8;
          list.style.left = `${Math.max(4, Math.min(at.left, window.innerWidth - width - 4))}px`;
          list.style.top = `${height <= below || below >= at.top ? at.bottom + 4 : Math.max(4, at.top - height - 4)}px`;
        },
        destroy() {
          list?.remove();
          list = null;
        }
      };
    }
  });
}
