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
  // Shortcodes are plain text in the output
  container.querySelectorAll('wds-sc').forEach((el) => el.replaceWith(el.textContent ?? ''));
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
  return doc.childCount === 1 && !!first && first.type === schema.nodes.paragraph && first.content.size === 0 && !first.attrs.align && !first.attrs.lineHeight;
}

/** Always opened on their own line with indented children. */
const CONTAINERS = new Set(['UL', 'OL', 'BLOCKQUOTE', 'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'FIGURE']);
/** Kept on one line when they hold a single block (or only inline content), otherwise opened like a container. */
const WRAPPERS = new Set(['LI', 'TH', 'TD']);

const isBlock = (node: Node): node is Element =>
  node.nodeType === 1 && (CONTAINERS.has((node as Element).tagName) || WRAPPERS.has((node as Element).tagName) || /^(P|H[1-6]|PRE|HR|FIGCAPTION|IMG|DIV|IFRAME)$/.test((node as Element).tagName));

const startTag = (el: Element) => {
  const shallow = el.cloneNode(false) as Element;
  const html = shallow.outerHTML;
  return html.slice(0, html.length - `</${el.localName}>`.length);
};

/**
 * Pretty-printing for the source view: one block per line, lists, quotes and tables indented,
 * and list items or table cells with a single paragraph kept on one line. Text inside blocks is not touched,
 * so the HTML parses back to the same document.
 */
export function formatHtml(html: string): string {
  const root = document.createElement('div');
  root.innerHTML = html;
  const lines: string[] = [];

  const walk = (parent: Node, depth: number) => {
    const pad = '  '.repeat(depth);
    let inline = '';
    const flush = () => {
      if (inline.trim()) lines.push(pad + inline.trim());
      inline = '';
    };
    parent.childNodes.forEach((node) => {
      if (!isBlock(node)) {
        inline += node.nodeType === 1 ? (node as Element).outerHTML : node.nodeType === 3 ? escapeText(node.textContent ?? '') : '';
        return;
      }
      flush();
      const el = node;
      const blocks = Array.from(el.childNodes).filter(isBlock);
      const oneLine = WRAPPERS.has(el.tagName)
        ? blocks.length <= 1 && blocks.every((b) => !CONTAINERS.has(b.tagName) && !WRAPPERS.has(b.tagName))
        : !CONTAINERS.has(el.tagName);
      if (oneLine) {
        lines.push(pad + el.outerHTML);
      } else {
        lines.push(pad + startTag(el));
        walk(el, depth + 1);
        lines.push(`${pad}</${el.localName}>`);
      }
    });
    flush();
  };

  walk(root, 0);
  return lines.join('\n');
}

const escapeText = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/ /g, '&nbsp;');
