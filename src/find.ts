import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import type { Node as PMNode } from 'prosemirror-model';
import type { Messages } from './i18n';
import { format } from './i18n';
import { icons } from './ui/icons';

export interface Match {
  from: number;
  to: number;
}

interface FindState {
  query: string;
  caseSensitive: boolean;
  matches: Match[];
  /** Index of the current match, -1 when there is none. */
  current: number;
}

type FindMeta = Partial<Pick<FindState, 'query' | 'caseSensitive' | 'current'>>;

export const findKey = new PluginKey<FindState>('wds-find');

/** Finds the text in every textblock. Matches never cross blocks; inline nodes (images, breaks) split the text. */
export function findMatches(doc: PMNode, query: string, caseSensitive: boolean): Match[] {
  const matches: Match[] = [];
  if (!query) return matches;
  const needle = caseSensitive ? query : query.toLowerCase();
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    let text = '';
    node.forEach((child) => {
      text += child.isText ? child.text! : '￼'.repeat(child.nodeSize);
    });
    const haystack = caseSensitive ? text : text.toLowerCase();
    for (let i = haystack.indexOf(needle); i >= 0; i = haystack.indexOf(needle, i + needle.length)) {
      matches.push({ from: pos + 1 + i, to: pos + 1 + i + needle.length });
    }
    return false;
  });
  return matches;
}

function nearest(matches: Match[], pos: number): number {
  if (!matches.length) return -1;
  const index = matches.findIndex((m) => m.to > pos);
  return index < 0 ? 0 : index;
}

export function findPlugin(): Plugin<FindState> {
  return new Plugin<FindState>({
    key: findKey,
    state: {
      init: () => ({ query: '', caseSensitive: false, matches: [], current: -1 }),
      apply(tr, prev, _old, state) {
        const meta = tr.getMeta(findKey) as FindMeta | undefined;
        if (!meta && !tr.docChanged) return prev;
        const query = meta?.query ?? prev.query;
        const caseSensitive = meta?.caseSensitive ?? prev.caseSensitive;
        const matches = findMatches(state.doc, query, caseSensitive);
        let current = meta?.current ?? (meta?.query !== undefined || meta?.caseSensitive !== undefined ? nearest(matches, state.selection.from) : prev.current);
        if (current >= matches.length) current = matches.length ? 0 : -1;
        if (current < 0 && matches.length) current = 0;
        return { query, caseSensitive, matches, current };
      }
    },
    props: {
      decorations(state) {
        const find = findKey.getState(state);
        if (!find?.matches.length) return null;
        return DecorationSet.create(
          state.doc,
          find.matches.map((m, i) => Decoration.inline(m.from, m.to, { class: i === find.current ? 'wds-find-match wds-find-current' : 'wds-find-match' }))
        );
      }
    }
  });
}

const getFind = (state: EditorState) => findKey.getState(state)!;

/** Moves to the next (1) or previous (-1) match and selects it. */
function step(view: EditorView, direction: 1 | -1): void {
  const find = getFind(view.state);
  if (!find.matches.length) return;
  const current = (find.current + direction + find.matches.length) % find.matches.length;
  const m = find.matches[current];
  view.dispatch(view.state.tr.setMeta(findKey, { current }).setSelection(TextSelection.create(view.state.doc, m.from, m.to)).scrollIntoView());
}

function replaceRange(tr: Transaction, m: Match, text: string): void {
  if (text) tr.insertText(text, m.from, m.to);
  else tr.delete(m.from, m.to);
}

/** Replaces the current match and moves to the next one. */
function replaceCurrent(view: EditorView, text: string): void {
  const find = getFind(view.state);
  const m = find.matches[find.current];
  if (!m) return;
  const tr = view.state.tr;
  replaceRange(tr, m, text);
  tr.setMeta(findKey, { current: find.current });
  view.dispatch(tr.scrollIntoView());
  const next = getFind(view.state).matches[getFind(view.state).current];
  if (next) view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, next.from, next.to)).scrollIntoView());
}

/** Replaces every match in one step (one undo). Returns the number of replacements. */
function replaceAll(view: EditorView, text: string): number {
  const { matches } = getFind(view.state);
  if (!matches.length) return 0;
  const tr = view.state.tr;
  for (let i = matches.length - 1; i >= 0; i--) replaceRange(tr, matches[i], text);
  view.dispatch(tr.scrollIntoView());
  return matches.length;
}

function iconButton(icon: string, label: string): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'wds-icon-button';
  button.innerHTML = icon;
  button.setAttribute('aria-label', label);
  button.title = label;
  return button;
}

/** Find and replace bar shown between the toolbar and the content. */
export class FindPanel {
  readonly element: HTMLElement;
  private readonly findInput: HTMLInputElement;
  private readonly replaceInput: HTMLInputElement;
  private readonly caseInput: HTMLInputElement;
  private readonly count: HTMLElement;
  private readonly buttons: HTMLButtonElement[];

  constructor(
    private readonly view: EditorView,
    private readonly t: Messages,
    private readonly onClose: () => void
  ) {
    const el = (this.element = document.createElement('div'));
    el.className = 'wds-find';
    el.setAttribute('role', 'search');
    el.hidden = true;

    const input = (label: string, placeholder: string) => {
      const field = document.createElement('input');
      field.type = 'text';
      field.className = 'wds-input wds-find-input';
      field.placeholder = placeholder;
      field.setAttribute('aria-label', label);
      field.spellcheck = false;
      return field;
    };
    this.findInput = input(t.find, t.find);
    this.replaceInput = input(t.replaceWith, t.replaceWith);
    this.count = document.createElement('span');
    this.count.className = 'wds-find-count';
    this.count.setAttribute('aria-live', 'polite');

    const prev = iconButton(icons.arrowUp, t.findPrevious);
    const next = iconButton(icons.arrowDown, t.findNext);
    const replace = document.createElement('button');
    replace.type = 'button';
    replace.className = 'wds-button';
    replace.textContent = t.replace;
    const all = document.createElement('button');
    all.type = 'button';
    all.className = 'wds-button';
    all.textContent = t.replaceAll;
    this.buttons = [prev, next, replace, all];

    const caseLabel = document.createElement('label');
    caseLabel.className = 'wds-find-case';
    this.caseInput = document.createElement('input');
    this.caseInput.type = 'checkbox';
    caseLabel.append(this.caseInput, ` ${t.matchCase}`);
    const close = iconButton(icons.close, t.close);

    const findRow = document.createElement('div');
    findRow.className = 'wds-find-row';
    findRow.append(this.findInput, this.count, prev, next);
    const replaceRow = document.createElement('div');
    replaceRow.className = 'wds-find-row';
    replaceRow.append(this.replaceInput, replace, all);
    el.append(findRow, replaceRow, caseLabel, close);

    const search = () => view.dispatch(view.state.tr.setMeta(findKey, { query: this.findInput.value, caseSensitive: this.caseInput.checked }));
    this.findInput.addEventListener('input', search);
    this.caseInput.addEventListener('change', search);
    prev.addEventListener('click', () => step(view, -1));
    next.addEventListener('click', () => step(view, 1));
    replace.addEventListener('click', () => replaceCurrent(view, this.replaceInput.value));
    all.addEventListener('click', () => {
      const n = replaceAll(view, this.replaceInput.value);
      if (n) this.count.textContent = format(t.replacedCount, { count: n });
    });
    close.addEventListener('click', () => this.close());
    el.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        this.close();
      } else if (event.key === 'Enter' && event.target === this.findInput) {
        event.preventDefault();
        step(view, event.shiftKey ? -1 : 1);
      } else if (event.key === 'Enter' && event.target === this.replaceInput) {
        event.preventDefault();
        replaceCurrent(view, this.replaceInput.value);
      }
    });
  }

  get isOpen(): boolean {
    return !this.element.hidden;
  }

  open(): void {
    const { from, to, empty } = this.view.state.selection;
    const selected = empty ? '' : this.view.state.doc.textBetween(from, to, ' ');
    if (selected && selected.length < 100 && !selected.includes('\n')) this.findInput.value = selected;
    this.element.hidden = false;
    this.findInput.focus();
    this.findInput.select();
    this.view.dispatch(this.view.state.tr.setMeta(findKey, { query: this.findInput.value, caseSensitive: this.caseInput.checked }));
  }

  close(): void {
    if (this.element.hidden) return;
    this.element.hidden = true;
    this.view.dispatch(this.view.state.tr.setMeta(findKey, { query: '' }));
    this.onClose();
  }

  /** Updates the "3 of 10" counter and the button states after every transaction. */
  update(state: EditorState, editable: boolean): void {
    if (this.element.hidden) return;
    const find = getFind(state);
    const total = find.matches.length;
    this.count.textContent = find.query ? (total ? format(this.t.matchCount, { current: find.current + 1, total }) : this.t.noMatches) : '';
    const focused = this.buttons.find((b) => b === document.activeElement);
    this.buttons.forEach((b, i) => (b.disabled = !total || (i > 1 && !editable)));
    // A button that turns disabled loses the focus; keep it in the bar so Escape and Enter still work
    if (focused?.disabled) this.findInput.focus();
    this.replaceInput.disabled = !editable;
  }
}
