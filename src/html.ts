import { DOMParser as PMDOMParser, DOMSerializer, type Node as PMNode } from 'prosemirror-model';
import { schema } from './schema';

const serializer = DOMSerializer.fromSchema(schema);
const parser = PMDOMParser.fromSchema(schema);

/**
 * Parses an HTML string into a document. The string is parsed in an inert document
 * (scripts never run, images never load) and then filtered by the schema.
 */
export function parseHtml(html: string): PMNode {
  const inert = new window.DOMParser().parseFromString(`<!doctype html><body>${html}`, 'text/html');
  return parser.parse(inert.body);
}

export function serializeHtml(doc: PMNode): string {
  if (isEmptyDoc(doc)) return '';
  const container = document.createElement('div');
  container.append(serializer.serializeFragment(doc.content));
  // Browsers rewrite style attributes ("rgb(37, 99, 235);", "0px"); keep the output stable and readable
  container.querySelectorAll('[style]').forEach((el) => el.setAttribute('style', tidyStyle(el.getAttribute('style') ?? '')));
  return container.innerHTML;
}

const toHex = (_m: string, r: string, g: string, b: string) => '#' + [r, g, b].map((n) => (+n).toString(16).padStart(2, '0')).join('');

/** "color: rgb(37, 99, 235); margin: 0px 0px 1em;" -> "color: #2563eb; margin: 0 0 1em" */
export function tidyStyle(style: string): string {
  return style
    .split(';')
    .map((rule) => rule.trim())
    .filter(Boolean)
    .map((rule) =>
      rule
        .replace(/rgb\(\s*(\d+),\s*(\d+),\s*(\d+)\s*\)/g, toHex)
        .replace(/(^|[\s:])0px(?![\w.])/g, (_m, before: string) => `${before}0`)
        .replace(/\s*:\s*/, ': ')
    )
    .join('; ');
}

export function isEmptyDoc(doc: PMNode): boolean {
  const first = doc.firstChild;
  return doc.childCount === 1 && !!first && first.type === schema.nodes.paragraph && first.content.size === 0 && !first.attrs.align;
}

const BLOCK_TAGS = 'p|h[1-6]|blockquote|pre|ul|ol|li|table|thead|tbody|tr|figure';

/** Light pretty-printing for the source view: one block per line, nested lists indented. */
export function formatHtml(html: string): string {
  const lines = html
    .replace(new RegExp(`(<\\/(?:${BLOCK_TAGS})>|<hr>)`, 'g'), '$1\n')
    .replace(new RegExp(`(<(?:ul|ol|blockquote)(?:\\s[^>]*)?>)`, 'g'), '$1\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  let depth = 0;
  return lines
    .map((line) => {
      if (/^<\/(ul|ol|blockquote)>/.test(line)) depth = Math.max(0, depth - 1);
      const out = '  '.repeat(depth) + line;
      if (/^<(ul|ol|blockquote)(\s[^>]*)?>$/.test(line)) depth++;
      else if (/<\/(ul|ol|blockquote)>$/.test(line) && !/^<\/(ul|ol|blockquote)>/.test(line)) depth = Math.max(0, depth - 1);
      return out;
    })
    .join('\n');
}
