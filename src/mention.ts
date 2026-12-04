import { Plugin, PluginKey, type EditorState } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import type { DOMOutputSpec, Node as PMNode, NodeSpec } from 'prosemirror-model';
import { safeUrl, safeImageSrc } from './sanitize';

/**
 * Mentions and tags: typing "@" (or "#", or another trigger) after a space opens a list of suggestions from your
 * server or a function. The chosen item becomes a small chip that is kept and deleted as a whole. In the HTML it is
 * <a class="mention" data-mention="@" data-id="42" href="/users/42">@Ayşe Yılmaz</a> (a <span> without a link),
 * so your server can find who was mentioned.
 */

export interface MentionItem {
  /** Stable id (user id, tag slug). Written to data-id. */
  id: string;
  /** Text shown after the trigger: @{label}. */
  label: string;
  /** Link of the mention. Default: the source's url template, or no link. */
  url?: string;
  /** Small picture in the list (http(s) or a relative URL). */
  avatar?: string;
  /** Second line in the list (email, role, post count). */
  description?: string;
}

export interface MentionSource {
  /** One character that opens the list: "@" (default) or "#", "+", ":"… */
  trigger?: string;
  /**
   * Where suggestions come from:
   * - a URL: GET url?q=<typed text> returning [{ id, label, url?, avatar?, description? }] or { items: [...] };
   * - a function (query) => items or a Promise of items;
   * - an array of items, filtered in the browser.
   */
  source: string | MentionItem[] | ((query: string) => MentionItem[] | Promise<MentionItem[]>);
  /** Link template for items without a url: "/users/{id}" or "https://example.com/tags/{label}". */
  url?: string;
  /** Class of the HTML element. Default "mention" for "@", "hashtag" for "#", otherwise "mention". */
  className?: string;
  /** Characters to type after the trigger before the list opens. Default 0. */
  minChars?: number;
  /** Most suggestions shown. Default 8. */
  limit?: number;
  /** Lets Enter turn the typed text into a new item when nothing matches (handy for tags). Default false. */
  allowNew?: boolean;
}

export interface NormalizedMentionSource extends Required<Omit<MentionSource, 'url' | 'source'>> {
  source: MentionSource['source'];
  url: string | null;
}

const TRIGGER = /^[^\p{L}\p{N}\s]$/u;

export function normalizeMentions(value: MentionSource | MentionSource[] | undefined): NormalizedMentionSource[] {
  const list = value ? (Array.isArray(value) ? value : [value]) : [];
  const seen = new Set<string>();
  const out: NormalizedMentionSource[] = [];
  for (const item of list) {
    if (!item || !item.source) continue;
    const trigger = item.trigger ?? '@';
    if (!TRIGGER.test(trigger) || seen.has(trigger)) {
      console.warn(`[WDS Editor] Mention trigger "${trigger}" must be one symbol character and used once.`);
      continue;
    }
    seen.add(trigger);
    out.push({
      trigger,
      source: item.source,
      url: item.url ?? null,
      className: (item.className ?? (trigger === '#' ? 'hashtag' : 'mention')).replace(/[^\w-]/g, '') || 'mention',
      minChars: Math.max(0, item.minChars ?? 0),
      limit: Math.max(1, Math.min(50, item.limit ?? 8)),
      allowNew: !!item.allowNew
    });
  }
  return out;
}

// ---------- node ----------

export const mentionNode: NodeSpec = {
  inline: true,
  group: 'inline',
  atom: true,
  selectable: true,
  draggable: true,
  attrs: { trigger: { default: '@' }, id: { default: '' }, label: { default: '' }, href: { default: null }, className: { default: 'mention' } },
  leafText: (node) => `${node.attrs.trigger}${node.attrs.label}`,
  // Before the link mark, so <a data-mention> is a mention and not a link
  parseDOM: [
    {
      tag: 'a[data-mention], span[data-mention]',
      priority: 60,
      getAttrs: (dom) => {
        const el = dom as HTMLElement;
        const trigger = el.dataset.mention ?? '';
        if (!TRIGGER.test(trigger)) return false;
        const text = (el.textContent ?? '').trim();
        const label = text.startsWith(trigger) ? text.slice(trigger.length) : text;
        if (!label) return false;
        const href = el.tagName === 'A' ? safeUrl(el.getAttribute('href') ?? '') : null;
        const className = (el.getAttribute('class') ?? '').split(/\s+/).find((c) => /^[\w-]+$/.test(c)) ?? 'mention';
        return { trigger, id: (el.dataset.id ?? label).slice(0, 200), label: label.slice(0, 200), href, className };
      }
    }
  ],
  toDOM: (node): DOMOutputSpec => {
    const { trigger, id, label, href, className } = node.attrs as { trigger: string; id: string; label: string; href: string | null; className: string };
    const attrs: Record<string, string> = { class: className, 'data-mention': trigger, 'data-id': id };
    if (href) attrs.href = href;
    return [href ? 'a' : 'span', attrs, `${trigger}${label}`];
  }
};

/** The HTML of a mention for Markdown output (Markdown has no mentions, inline HTML keeps them). */
export function mentionHtml(node: PMNode): string {
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const { trigger, id, label, href, className } = node.attrs as { trigger: string; id: string; label: string; href: string | null; className: string };
  const tag = href ? 'a' : 'span';
  return `<${tag} class="${esc(className)}" data-mention="${esc(trigger)}" data-id="${esc(id)}"${href ? ` href="${esc(href)}"` : ''}>${esc(trigger + label)}</${tag}>`;
}

/** Every mention in a document, in order (duplicates kept). */
export function collectMentions(doc: PMNode): Array<{ trigger: string; id: string; label: string; href: string | null }> {
  const out: Array<{ trigger: string; id: string; label: string; href: string | null }> = [];
  doc.descendants((node) => {
    if (node.type.name === 'mention') {
      const { trigger, id, label, href } = node.attrs as { trigger: string; id: string; label: string; href: string | null };
      out.push({ trigger, id, label, href });
    }
    return true;
  });
  return out;
}

// ---------- suggestions ----------

/** Fills {id} / {label} in a link template (URL-encoded). */
export function mentionUrl(template: string | null, item: MentionItem): string | null {
  const raw = item.url ?? (template ? template.replace(/\{(id|label)\}/g, (_m, key: 'id' | 'label') => encodeURIComponent(item[key])) : null);
  return raw ? safeUrl(raw) : null;
}

function cleanItems(data: unknown): MentionItem[] {
  const list = Array.isArray(data) ? data : (data as { items?: unknown })?.items;
  if (!Array.isArray(list)) return [];
  return list
    .map((raw: Record<string, unknown>) => {
      const str = (v: unknown, max: number) => (typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, max) : '');
      const label = str(raw?.label ?? raw?.name, 200).trim();
      return {
        id: str(raw?.id, 200) || label,
        label,
        url: str(raw?.url, 2000) || undefined,
        avatar: str(raw?.avatar, 2000) || undefined,
        description: str(raw?.description, 200) || undefined
      };
    })
    .filter((item) => item.label);
}

/** Items for a query from any kind of source. Arrays are filtered here; URLs and functions filter themselves. */
export async function fetchMentions(source: NormalizedMentionSource, query: string, signal?: AbortSignal): Promise<MentionItem[]> {
  const { source: from, limit } = source;
  let items: MentionItem[];
  if (Array.isArray(from)) {
    const q = query.toLocaleLowerCase();
    const scored = cleanItems(from)
      .map((item) => {
        const label = item.label.toLocaleLowerCase();
        const score = label.startsWith(q) ? 0 : label.split(/\s+/).some((w) => w.startsWith(q)) ? 1 : label.includes(q) ? 2 : -1;
        return [score, item] as const;
      })
      .filter(([score]) => score >= 0)
      .sort((a, b) => a[0] - b[0]);
    items = scored.map(([, item]) => item);
  } else if (typeof from === 'function') {
    items = cleanItems(await from(query));
  } else {
    const url = `${from}${from.includes('?') ? '&' : '?'}q=${encodeURIComponent(query)}`;
    const response = await fetch(url, { credentials: 'same-origin', headers: { Accept: 'application/json' }, signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    items = cleanItems(await response.json());
  }
  return items.slice(0, limit);
}

interface SuggestState {
  from: number;
  query: string;
  trigger: string;
}

export const mentionKey = new PluginKey<SuggestState | null>('wds-mention');

/** The typed query after the trigger at from, or null when the cursor left it. Names may contain single spaces. */
function validate(state: EditorState, from: number, trigger: string): SuggestState | null {
  const { selection, doc } = state;
  if (!selection.empty || selection.from <= from || from < 0 || from >= doc.content.size) return null;
  if (doc.textBetween(from, from + 1) !== trigger) return null;
  if (selection.$from.start() > from) return null;
  const query = doc.textBetween(from + 1, selection.from, '\n', '\n');
  if (query.length > 40 || /\n|\s\s|^\s/.test(query)) return null;
  return { from, query, trigger };
}

export interface MentionLabels {
  list: string;
  loading: string;
  empty: string;
  failed: string;
  create: string;
}

/** Suggestion list for every configured trigger. insert() puts the chosen item in place of "@query". */
export function mentionPlugin(
  host: HTMLElement,
  sources: NormalizedMentionSource[],
  labels: MentionLabels,
  insert: (view: EditorView, range: { from: number; to: number }, source: NormalizedMentionSource, item: MentionItem) => void
): Plugin<SuggestState | null> {
  const byTrigger = new Map(sources.map((s) => [s.trigger, s]));
  let items: MentionItem[] = [];
  let index = 0;
  let status: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';
  let list: HTMLElement | null = null;
  let requested: string | null = null;
  let timer = 0;
  let controller: AbortController | null = null;
  let current: EditorView | null = null;

  const close = (view: EditorView) => view.dispatch(view.state.tr.setMeta(mentionKey, 'close'));

  /** Typed text as a new item (allowNew), shown when nothing matches exactly. */
  const newItem = (state: SuggestState): MentionItem | null => {
    const source = byTrigger.get(state.trigger)!;
    const label = state.query.trim();
    if (!source.allowNew || !label || items.some((i) => i.label.toLocaleLowerCase() === label.toLocaleLowerCase())) return null;
    return { id: label, label };
  };

  const options = (state: SuggestState): Array<{ item: MentionItem; isNew: boolean }> => {
    const extra = status === 'loading' ? null : newItem(state);
    return [...items.map((item) => ({ item, isNew: false })), ...(extra ? [{ item: extra, isNew: true }] : [])];
  };

  const choose = (view: EditorView, item: MentionItem) => {
    const state = mentionKey.getState(view.state);
    if (!state) return;
    const source = byTrigger.get(state.trigger)!;
    view.dispatch(view.state.tr.setMeta(mentionKey, 'close'));
    insert(view, { from: state.from, to: view.state.selection.from }, source, item);
    view.focus();
  };

  const load = (state: SuggestState) => {
    const key = `${state.trigger}\u0000${state.query}`;
    if (key === requested) return;
    requested = key;
    const source = byTrigger.get(state.trigger)!;
    window.clearTimeout(timer);
    controller?.abort();
    if (state.query.length < source.minChars) {
      items = [];
      status = 'idle';
      return;
    }
    status = 'loading';
    const run = () => {
      controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const own = controller;
      fetchMentions(source, state.query, own?.signal)
        .then((found) => {
          if (requested !== key) return;
          items = found;
          index = 0;
          status = 'ready';
        })
        .catch((error: Error) => {
          if (requested !== key || error?.name === 'AbortError') return;
          items = [];
          status = 'failed';
        })
        .finally(() => requested === key && current && !current.isDestroyed && render(current));
    };
    // Arrays answer at once; servers get a short pause so every key press is not a request
    if (Array.isArray(source.source)) run();
    else timer = window.setTimeout(run, 150);
  };

  const hide = (view: EditorView) => {
    if (list) list.hidden = true;
    items = [];
    status = 'idle';
    requested = null;
    window.clearTimeout(timer);
    controller?.abort();
    view.dom.removeAttribute('aria-activedescendant');
    view.dom.removeAttribute('aria-controls');
  };

  const render = (view: EditorView) => {
    const state = mentionKey.getState(view.state);
    if (!state) return hide(view);
    const shown = options(state);
    const message = status === 'loading' && !shown.length ? labels.loading : status === 'failed' ? labels.failed : status === 'ready' && !shown.length ? labels.empty : '';
    if (!shown.length && !message) {
      if (list) list.hidden = true;
      return;
    }
    if (!list) {
      list = document.createElement('div');
      list.className = 'wds-menu wds-mentions';
      list.id = `wds-mention-list-${Math.random().toString(36).slice(2)}`;
      list.setAttribute('role', 'listbox');
      list.setAttribute('aria-label', labels.list);
      host.append(list);
    }
    index = Math.min(index, Math.max(0, shown.length - 1));
    list.replaceChildren(
      ...shown.map(({ item, isNew }, i) => {
        const option = document.createElement('div');
        option.className = 'wds-mention-item';
        option.id = `${list!.id}-${i}`;
        option.setAttribute('role', 'option');
        option.setAttribute('aria-selected', String(i === index));
        const avatar = item.avatar ? safeImageSrc(item.avatar) : null;
        if (avatar) {
          const img = document.createElement('img');
          img.className = 'wds-mention-avatar';
          img.src = avatar;
          img.alt = '';
          img.loading = 'lazy';
          option.append(img);
        } else {
          const badge = document.createElement('span');
          badge.className = 'wds-mention-badge';
          badge.textContent = isNew ? '+' : state.trigger === '@' ? item.label.trim().charAt(0).toLocaleUpperCase() : state.trigger;
          option.append(badge);
        }
        const text = document.createElement('span');
        text.className = 'wds-mention-text';
        const name = document.createElement('span');
        name.className = 'wds-mention-label';
        name.textContent = isNew ? labels.create.replace('{text}', `${state.trigger}${item.label}`) : item.label;
        text.append(name);
        if (item.description && !isNew) {
          const desc = document.createElement('span');
          desc.className = 'wds-mention-desc';
          desc.textContent = item.description;
          text.append(desc);
        }
        option.append(text);
        option.addEventListener('mousedown', (e) => e.preventDefault());
        option.addEventListener('click', () => choose(view, item));
        option.addEventListener('mousemove', () => {
          if (index !== i) {
            index = i;
            render(view);
          }
        });
        return option;
      }),
      ...(message ? [Object.assign(document.createElement('div'), { className: 'wds-mention-status', textContent: message })] : [])
    );
    list.hidden = false;
    view.dom.setAttribute('aria-controls', list.id);
    if (shown.length) view.dom.setAttribute('aria-activedescendant', `${list.id}-${index}`);
    else view.dom.removeAttribute('aria-activedescendant');
    list.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
    const at = view.coordsAtPos(state.from);
    const height = list.offsetHeight;
    const width = list.offsetWidth;
    const below = window.innerHeight - at.bottom - 8;
    list.style.left = `${Math.max(4, Math.min(at.left, window.innerWidth - width - 4))}px`;
    list.style.top = `${height <= below || below >= at.top ? at.bottom + 4 : Math.max(4, at.top - height - 4)}px`;
  };

  return new Plugin<SuggestState | null>({
    key: mentionKey,
    state: {
      init: () => null,
      apply(tr, prev, _old, state) {
        const meta = tr.getMeta(mentionKey) as 'close' | { open: number; trigger: string } | undefined;
        if (meta === 'close') return null;
        if (meta) return validate(state, meta.open, meta.trigger);
        if (!prev) return null;
        return validate(state, tr.mapping.map(prev.from), prev.trigger);
      }
    },
    props: {
      handleTextInput(view, from, to, text) {
        if (!view.editable || mentionKey.getState(view.state)) return false;
        // Usually one typed character; some keyboards and input methods send a whole word ("hi @an") at once
        let at = -1;
        for (let i = text.length - 1; i >= 0 && text.length - i <= 41; i--) {
          if (byTrigger.has(text[i])) {
            at = i;
            break;
          }
        }
        if (at < 0 || /\n/.test(text.slice(at))) return false;
        const $from = view.state.doc.resolve(from);
        if ($from.parent.type.spec.code || view.state.doc.rangeHasMark(from, to, view.state.schema.marks.code)) return false;
        // After a space, an opening bracket or at the start, so e-mail addresses do not open the list
        const before = at > 0 ? text[at - 1] : from > $from.start() ? view.state.doc.textBetween(from - 1, from, '\n', '\n') : '';
        if (before && !/[\s([{"'“‘]/.test(before)) return false;
        view.dispatch(view.state.tr.insertText(text, from, to).setMeta(mentionKey, { open: from + at, trigger: text[at] }));
        return true;
      },
      handleKeyDown(view, event) {
        const state = mentionKey.getState(view.state);
        if (!state) return false;
        if (event.key === 'Escape') {
          close(view);
          return true;
        }
        const shown = options(state);
        if (!shown.length || !list || list.hidden) return false;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          index = (index + (event.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length;
          render(view);
          return true;
        }
        if (event.key === 'Enter' || event.key === 'Tab') {
          choose(view, shown[index].item);
          return true;
        }
        return false;
      },
      handleDOMEvents: {
        blur(view) {
          if (mentionKey.getState(view.state)) close(view);
          return false;
        }
      }
    },
    view(view) {
      current = view;
      // The list is fixed on screen: follow the text when the page or a scroll box moves
      const onScroll = () => {
        if (list && !list.hidden && !view.isDestroyed && mentionKey.getState(view.state)) render(view);
      };
      window.addEventListener('scroll', onScroll, true);
      window.addEventListener('resize', onScroll);
      return {
        update(view) {
          const state = mentionKey.getState(view.state);
          if (!state) return hide(view);
          load(state);
          render(view);
        },
        destroy() {
          window.removeEventListener('scroll', onScroll, true);
          window.removeEventListener('resize', onScroll);
          window.clearTimeout(timer);
          controller?.abort();
          list?.remove();
          list = null;
          current = null;
        }
      };
    }
  });
}
