import { schema } from './schema';
import { parseHtml, serializeHtml } from './html';
import { textStats } from './limit';

export interface VersionOptions {
  /** Storage key; use one per document (e.g. "post-42"). Default: page path + element id or name. */
  key?: string;
  /** Most versions kept; older ones are removed first. Default 30. */
  max?: number;
  /** Minutes between automatic versions while writing. 0 turns automatic versions off. Default 5. */
  interval?: number;
}

/** Why a version was saved: shown in the list. */
export type VersionKind = 'auto' | 'manual' | 'opened' | 'submit' | 'restore';

export interface Version {
  id: string;
  /** Milliseconds since 1970 (Date.now()). */
  time: number;
  html: string;
  words: number;
  kind: VersionKind;
  label?: string;
}

const PREFIX = 'wds-editor:versions:';

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null; // blocked by privacy settings
  }
}

/**
 * Snapshots of the content in localStorage, newest first. Automatic versions are taken at most every `interval`
 * minutes while the content changes; the content as it was opened is kept as the first version once it changes.
 */
export class VersionStore {
  readonly key: string;
  readonly max: number;
  readonly interval: number;
  private lastAuto = 0;

  constructor(options: VersionOptions, fallbackKey: string) {
    this.key = PREFIX + (options.key ?? fallbackKey);
    this.max = Math.max(1, Math.floor(options.max ?? 30));
    this.interval = Math.max(0, options.interval ?? 5) * 60_000;
  }

  list(): Version[] {
    try {
      const raw = storage()?.getItem(this.key);
      const data: unknown = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(data)) return [];
      return data.filter(
        (v): v is Version => !!v && typeof v === 'object' && typeof v.id === 'string' && typeof v.html === 'string' && typeof v.time === 'number'
      );
    } catch {
      return [];
    }
  }

  get(id: string): Version | undefined {
    return this.list().find((v) => v.id === id);
  }

  /** Saves a version unless the newest one has the same content (then that one is returned). */
  save(html: string, kind: VersionKind, label?: string, now = Date.now()): Version | null {
    const list = this.list();
    if (list[0]?.html === html) {
      if (kind === 'manual' && label && !list[0].label) {
        list[0].label = label;
        this.write(list);
      }
      return list[0];
    }
    const version: Version = { id: `${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`, time: now, html, words: textStats(htmlText(html)).words, kind };
    if (label) version.label = label;
    list.unshift(version);
    return this.write(list.slice(0, this.max)) ? version : null;
  }

  /** Called after every change: keeps the opened content once, then a version every `interval` minutes. */
  changed(html: string, opened: string, now = Date.now()): Version | null {
    if (!this.lastAuto) {
      this.lastAuto = now;
      const newest = this.list()[0];
      // A new session: keep the content the page was opened with, so the first edit can be undone later too
      if (newest?.html !== opened) this.save(opened, 'opened', undefined, now - 1);
      return null;
    }
    if (!this.interval || now - this.lastAuto < this.interval) return null;
    this.lastAuto = now;
    return this.save(html, 'auto', undefined, now);
  }

  /** Page closing: keeps the latest content when it was edited in this session and is not saved yet. */
  leave(html: string, now = Date.now()): Version | null {
    if (!this.lastAuto || this.list()[0]?.html === html) return null;
    return this.save(html, 'auto', undefined, now);
  }

  remove(id: string): void {
    this.write(this.list().filter((v) => v.id !== id));
  }

  clear(): void {
    try {
      storage()?.removeItem(this.key);
    } catch {
      /* ignore */
    }
  }

  /** Writes the list; when storage is full the oldest versions are dropped until it fits. */
  private write(list: Version[]): boolean {
    const store = storage();
    if (!store) return false;
    let items = list;
    while (items.length) {
      try {
        store.setItem(this.key, JSON.stringify(items));
        return true;
      } catch {
        items = items.slice(0, -1);
      }
    }
    return false;
  }
}

/** Plain text of HTML (no DOM needed), for word counts. */
function htmlText(html: string): string {
  const doc = parseHtml(html);
  return doc.textBetween(0, doc.content.size, '\n', ' ');
}

// ---------- differences ----------

export interface VersionBlock {
  html: string;
  text: string;
}

export type DiffPart = { type: 'same' | 'added' | 'removed'; text: string };

export type DiffBlock =
  | { type: 'same' | 'added' | 'removed' | 'format'; html: string }
  | { type: 'changed'; parts: DiffPart[] };

/** The top-level blocks of HTML (paragraphs, headings, lists, tables…) with their text. */
export function versionBlocks(html: string): VersionBlock[] {
  const doc = parseHtml(html);
  const blocks: VersionBlock[] = [];
  doc.forEach((node) => {
    blocks.push({ html: serializeHtml(schema.topNodeType.create(null, node)), text: node.textBetween(0, node.content.size, '\n', ' ') });
  });
  return blocks;
}

/** Longest common subsequence of two lists; returns the operations in order. */
function lcs<T>(a: T[], b: T[], same: (x: T, y: T) => boolean): Array<['same' | 'removed' | 'added', T]> | null {
  const n = a.length;
  const m = b.length;
  if (n * m > 4_000_000) return null; // too big to compare cell by cell
  const width = m + 1;
  const table = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i * width + j] = same(a[i], b[j]) ? table[(i + 1) * width + j + 1] + 1 : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
    }
  }
  const out: Array<['same' | 'removed' | 'added', T]> = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (same(a[i], b[j])) {
      out.push(['same', a[i]]);
      i++;
      j++;
    } else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) {
      out.push(['removed', a[i++]]);
    } else {
      out.push(['added', b[j++]]);
    }
  }
  while (i < n) out.push(['removed', a[i++]]);
  while (j < m) out.push(['added', b[j++]]);
  return out;
}

/** Word by word differences of two texts (spaces stay with the words). */
export function diffWords(before: string, after: string): DiffPart[] {
  const a = before.split(/(\s+)/).filter(Boolean);
  const b = after.split(/(\s+)/).filter(Boolean);
  const ops = lcs(a, b, (x, y) => x === y);
  if (!ops) return [{ type: 'removed', text: before }, { type: 'added', text: after }];
  const parts: DiffPart[] = [];
  for (const [type, text] of ops) {
    const last = parts[parts.length - 1];
    if (last && last.type === type) last.text += text;
    else parts.push({ type, text });
  }
  return parts;
}

/**
 * Differences between two documents, block by block: what the version (before) has compared with the current
 * content (after). A removed and an added block next to each other become one "changed" block with word differences,
 * or "format" when only the formatting changed.
 */
export function diffBlocks(before: VersionBlock[], after: VersionBlock[]): DiffBlock[] | null {
  const ops = lcs(before, after, (x, y) => x.html === y.html);
  if (!ops) return null;
  const out: DiffBlock[] = [];
  for (let k = 0; k < ops.length; ) {
    if (ops[k][0] === 'same') {
      out.push({ type: 'same', html: ops[k][1].html });
      k++;
      continue;
    }
    const removed: VersionBlock[] = [];
    const added: VersionBlock[] = [];
    while (k < ops.length && ops[k][0] !== 'same') {
      (ops[k][0] === 'removed' ? removed : added).push(ops[k][1]);
      k++;
    }
    const pairs = Math.min(removed.length, added.length);
    for (let p = 0; p < pairs; p++) {
      if (removed[p].text === added[p].text) out.push({ type: 'format', html: added[p].html });
      else out.push({ type: 'changed', parts: diffWords(removed[p].text, added[p].text) });
    }
    for (const block of removed.slice(pairs)) out.push({ type: 'removed', html: block.html });
    for (const block of added.slice(pairs)) out.push({ type: 'added', html: block.html });
  }
  return out;
}
