import { Plugin, PluginKey } from 'prosemirror-state';
import type { Node as PMNode, Slice } from 'prosemirror-model';

/**
 * Character and word limits (maxLength / maxWords options). Counting matches the status bar counter: characters are
 * the text without line breaks, words are runs of letters and digits. Changes that would go over a limit are
 * refused; changes that shrink the text (or keep it over a limit it was already over) always pass, so content
 * loaded above the limit can still be edited down.
 */

export interface TextStats {
  words: number;
  characters: number;
}

export interface Limits {
  maxLength?: number;
  maxWords?: number;
}

const WORD = /[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu;

/** The document's text as the counter sees it: blocks separated by blank lines, images and breaks as a line break. */
export function docText(doc: PMNode, from = 0, to = doc.content.size): string {
  return doc.textBetween(from, to, '\n\n', (leaf) => (leaf.type.spec.leafText ? leaf.type.spec.leafText(leaf) : '\n'));
}

export function textStats(text: string): TextStats {
  return { words: (text.match(WORD) ?? []).length, characters: text.replace(/\n/g, '').length };
}

export function normalizeLimits(maxLength: unknown, maxWords: unknown): Limits | null {
  const valid = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.floor(n) : undefined);
  const limits = { maxLength: valid(maxLength), maxWords: valid(maxWords) };
  return limits.maxLength || limits.maxWords ? limits : null;
}

/** True when next is over a limit and grew compared with prev. */
export function exceeds(limits: Limits, prev: TextStats, next: TextStats): boolean {
  return (
    (!!limits.maxLength && next.characters > limits.maxLength && next.characters > prev.characters) ||
    (!!limits.maxWords && next.words > limits.maxWords && next.words > prev.words)
  );
}

/** Cuts plain text to what still fits: remaining characters and remaining words. */
export function fitText(text: string, room: { characters: number; words: number }): string {
  let out = text;
  if (room.characters < Infinity) {
    // Line breaks are not counted, so walk the text and count everything else
    let count = 0;
    let end = 0;
    for (const ch of out) {
      if (ch !== '\n' && ch !== '\r') {
        if (count >= room.characters) break;
        count++;
      }
      end += ch.length;
    }
    out = out.slice(0, end);
  }
  if (room.words < Infinity) {
    let seen = 0;
    let cut = out.length;
    for (const m of out.matchAll(WORD)) {
      if (seen === room.words) {
        cut = m.index!;
        break;
      }
      seen++;
    }
    out = out.slice(0, cut);
  }
  return room.words === 0 || room.characters === 0 ? '' : out.replace(/\s+$/, '');
}

/** Room left before each limit (Infinity when there is no limit). */
export function roomLeft(limits: Limits, stats: TextStats): { characters: number; words: number } {
  return {
    characters: limits.maxLength ? Math.max(0, limits.maxLength - stats.characters) : Infinity,
    words: limits.maxWords ? Math.max(0, limits.maxWords - stats.words) : Infinity
  };
}

/** The text a slice would add (for paste checks). */
export function sliceText(slice: Slice): string {
  return slice.content.textBetween(0, slice.content.size, '\n\n', (leaf) => (leaf.type.spec.leafText ? leaf.type.spec.leafText(leaf) : '\n'));
}

export const limitKey = new PluginKey('wds-limit');

/**
 * Refuses transactions that would go over a limit. Transactions with the meta limitKey = 'skip' (setHTML, source
 * view, programmatic loads) pass. onBlocked runs after a refused change, outside the transaction.
 */
export function limitPlugin(limits: Limits, onBlocked: () => void): Plugin {
  return new Plugin({
    key: limitKey,
    filterTransaction(tr, state) {
      if (!tr.docChanged || tr.getMeta(limitKey) === 'skip' || tr.getMeta('history$')) return true;
      const prev = textStats(docText(state.doc));
      const next = textStats(docText(tr.doc));
      if (!exceeds(limits, prev, next)) return true;
      queueMicrotask(onBlocked);
      return false;
    }
  });
}
