import { Plugin, PluginKey, type Transaction } from 'prosemirror-state';
import { Mapping } from 'prosemirror-transform';
import type { NodeSpec, Node as PMNode, Schema, DOMOutputSpec } from 'prosemirror-model';
import type { NodeView } from 'prosemirror-view';

/**
 * Shortcodes ([gallery id="3"], [button]…[/button]) as used by WordPress and many CMSs. Codes with a configured name
 * become small non-editable chips, so they cannot be broken by accident. In the HTML they stay plain text.
 */

export interface ShortcodeDefinition {
  /** Shortcode name: "gallery" matches [gallery …] and [/gallery]. */
  name: string;
  /** Menu label of the shortcode button. Default: the name. */
  label?: string;
  /** Text inserted from the menu. Default: [name]. */
  insert?: string;
}

export const shortcodeNode: NodeSpec = {
  inline: true,
  group: 'inline',
  atom: true,
  selectable: true,
  draggable: true,
  attrs: { text: {} },
  leafText: (node) => node.attrs.text as string,
  // <wds-sc> keeps the chip when copied inside the editor; serializeHtml unwraps it to plain text
  parseDOM: [{ tag: 'wds-sc', getAttrs: (dom) => ({ text: (dom as HTMLElement).textContent ?? '' }) }],
  toDOM: (node): DOMOutputSpec => ['wds-sc', node.attrs.text as string]
};

const NAME = /^[a-z][\w-]*$/i;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function normalizeShortcodes(list: Array<string | ShortcodeDefinition> | undefined): ShortcodeDefinition[] {
  return (list ?? [])
    .map((item) => (typeof item === 'string' ? { name: item } : item))
    .filter((item) => item && typeof item.name === 'string' && NAME.test(item.name));
}

/** [name], [name attr="x"], [/name] for the given names; no brackets inside. */
export function shortcodePattern(names: string[]): RegExp | null {
  if (!names.length) return null;
  return new RegExp(`\\[\\/?(?:${names.map(escape).join('|')})(?:\\s[^\\[\\]\\n]*)?\\]`, 'gi');
}

/** Replaces matching text in the given range with shortcode nodes, in place on the transaction. */
function convertRange(tr: Transaction, schema: Schema, pattern: RegExp, from: number, to: number): void {
  const found: Array<{ from: number; to: number; text: string; marks: PMNode['marks'] }> = [];
  tr.doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isText) return true;
    if (node.marks.some((m) => m.type.name === 'code')) return false; // `[gallery]` inside inline code stays text
    pattern.lastIndex = 0;
    for (let m = pattern.exec(node.text!); m; m = pattern.exec(node.text!)) {
      found.push({ from: pos + m.index, to: pos + m.index + m[0].length, text: m[0], marks: node.marks });
    }
    return false;
  });
  for (let i = found.length - 1; i >= 0; i--) {
    const f = found[i];
    const $pos = tr.doc.resolve(f.from);
    if ($pos.parent.type.spec.code || !$pos.parent.type.contentMatch.matchType(schema.nodes.shortcode)) continue;
    tr.replaceWith(f.from, f.to, schema.nodes.shortcode.create({ text: f.text }, null, f.marks));
  }
}

export const shortcodeKey = new PluginKey('wds-shortcodes');

/** Turns typed, pasted and loaded shortcodes into chips. */
export function shortcodePlugin(schema: Schema, names: string[]): Plugin | null {
  const pattern = shortcodePattern(names);
  if (!pattern) return null;
  return new Plugin({
    key: shortcodeKey,
    appendTransaction(transactions, _old, state) {
      if (!transactions.some((t) => t.docChanged) || transactions.some((t) => t.getMeta(shortcodeKey))) return null;
      // Only the changed ranges are scanned
      const maps = transactions.flatMap((t) => t.mapping.maps);
      const ranges: Array<[number, number]> = [];
      maps.forEach((map, index) => {
        const rest = new Mapping(maps.slice(index + 1));
        map.forEach((_a, _b, start, end) => ranges.push([rest.map(start, -1), rest.map(end, 1)]));
      });
      const tr = state.tr;
      for (const [from, to] of ranges) {
        const $from = state.doc.resolve(Math.max(0, Math.min(from, state.doc.content.size)));
        const $to = state.doc.resolve(Math.max(0, Math.min(to, state.doc.content.size)));
        // Whole textblocks, so a closing "]" typed after the name completes the code
        const start = $from.depth ? $from.start(1) : 0;
        const end = $to.depth ? $to.end(1) : state.doc.content.size;
        convertRange(tr, schema, pattern, tr.mapping.map(start), tr.mapping.map(end));
      }
      return tr.docChanged ? tr.setMeta(shortcodeKey, true).setMeta('addToHistory', true) : null;
    }
  });
}

/** Converts every shortcode in a document (initial content). */
export function convertDocument(tr: Transaction, schema: Schema, names: string[]): Transaction {
  const pattern = shortcodePattern(names);
  if (pattern) convertRange(tr, schema, pattern, 0, tr.doc.content.size);
  return tr.setMeta(shortcodeKey, true);
}

export class ShortcodeView implements NodeView {
  dom: HTMLElement;

  constructor(node: PMNode, onEdit: () => void, label: string) {
    this.dom = document.createElement('span');
    this.dom.className = 'wds-shortcode';
    this.dom.contentEditable = 'false';
    this.dom.title = label;
    this.dom.textContent = node.attrs.text as string;
    this.dom.addEventListener('dblclick', onEdit);
  }

  update(node: PMNode): boolean {
    if (node.type.name !== 'shortcode') return false;
    if (this.dom.textContent !== node.attrs.text) this.dom.textContent = node.attrs.text as string;
    return true;
  }

  ignoreMutation(): boolean {
    return true;
  }
}
