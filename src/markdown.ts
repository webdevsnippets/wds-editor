import { mentionHtml } from './mention';
import { Marked } from 'marked';
import { DOMSerializer, type Fragment, type Mark, type Node as PMNode } from 'prosemirror-model';
import { schema } from './schema';
import { parseHtml, serializeHtml } from './html';

/**
 * Markdown in and out. Markdown → HTML uses marked (GitHub flavor); the HTML then goes through the editor schema like
 * any other content, so raw HTML in Markdown cannot add scripts. Editor → Markdown is written here: what Markdown cannot
 * express (underline, colors, captions, videos, sized or aligned images) is kept as inline HTML, which Markdown allows.
 */

const marked = new Marked({ gfm: true, breaks: false });

export function markdownToHtml(markdown: string): string {
  // marked ends code blocks with a new line that is not part of the code
  return (marked.parse(markdown, { async: false }) as string).replace(/\n<\/code><\/pre>/g, '</code></pre>');
}

/** Plain text that is probably Markdown: block markers at a line start, or Markdown links, bold or code. */
export function looksLikeMarkdown(text: string): boolean {
  return (
    /^(?:#{1,6}[ \t]+\S|\s*[-*+][ \t]+\S|\s*\d{1,3}[.)][ \t]+\S|>[ \t]?\S|```|\|.*\|[ \t]*$)/m.test(text) ||
    /\*\*[^*\n]+\*\*|__[^_\n]+__|!?\[[^\]\n]+\]\([^)\s]+\)|`[^`\n]+`|~~[^~\n]+~~/.test(text)
  );
}

/** Clipboard HTML from code editors (VS Code, Notepad++) is only styled divs and spans: the text is the real content. */
export function hasSemanticHtml(html: string): boolean {
  return /<(?:p|h[1-6]|ul|ol|li|table|blockquote|pre|strong|b|em|i|a|img|br)[\s>]/i.test(html);
}

// ---------- editor → Markdown ----------

const serializer = DOMSerializer.fromSchema(schema);

const outerHtml = (node: PMNode) => (serializer.serializeNode(node) as HTMLElement).outerHTML;

/** Opening and closing HTML tags of a mark (underline, colors). */
function markTags(mark: Mark): [string, string] {
  const { dom, contentDOM } = DOMSerializer.renderSpec(document, mark.type.spec.toDOM!(mark, true));
  (contentDOM ?? dom).textContent = '\u0000';
  const [open, close] = (dom as HTMLElement).outerHTML.split('\u0000');
  return [open, close];
}

function escapeText(text: string): string {
  return text.replace(/[\\`*_[\]<>~|]/g, '\\$&').replace(/&(?=#?\w+;)/g, '\\&');
}

/** Characters that would start a block at the beginning of a line. */
function escapeLineStart(text: string): string {
  return text.replace(/^(\s*)(#{1,6}(?=\s|$)|[-+](?=\s)|>)/, '$1\\$2').replace(/^(\s*\d+)([.)])(?=\s)/, '$1\\$2');
}

function codeSpan(text: string): string {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(longest + 1);
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${text}${pad}${fence}`;
}

const DELIMITERS: Record<string, [string, string]> = { strong: ['**', '**'], em: ['*', '*'], strike: ['~~', '~~'] };

function openMark(mark: Mark): string {
  if (mark.type.name === 'link') return '[';
  return DELIMITERS[mark.type.name]?.[0] ?? markTags(mark)[0];
}

function closeMark(mark: Mark): string {
  if (mark.type.name === 'link') {
    const href = (mark.attrs.href as string).replace(/[()\s]/g, (c) => encodeURIComponent(c));
    const title = mark.attrs.title ? ` "${(mark.attrs.title as string).replace(/"/g, '\\"')}"` : '';
    return `](${href}${title})`;
  }
  return DELIMITERS[mark.type.name]?.[1] ?? markTags(mark)[1];
}

function inlineImage(node: PMNode): string {
  const { src, alt, title, width, align } = node.attrs;
  if (width || align) return outerHtml(node);
  return `![${escapeText(alt ?? '')}](${(src as string).replace(/[()\s]/g, (c) => encodeURIComponent(c))}${title ? ` "${title}"` : ''})`;
}

/** Inline content with marks opened and closed around runs, spaces kept outside the delimiters. */
function inline(content: Fragment, inTable = false): string {
  let out = '';
  let open: Mark[] = [];
  const closeTo = (keep: number) => {
    let trailing = '';
    // Spaces just before a closing delimiter would break it: move them after the delimiter
    if (keep < open.length) {
      const match = /\s+$/.exec(out);
      if (match) {
        trailing = match[0];
        out = out.slice(0, -trailing.length);
      }
    }
    while (open.length > keep) out += closeMark(open.pop()!);
    out += trailing;
  };

  content.forEach((node) => {
    const marks = node.marks.filter((m) => m.type.name !== 'code');
    const code = node.marks.some((m) => m.type.name === 'code');
    let keep = 0;
    while (keep < open.length && keep < marks.length && open[keep].eq(marks[keep])) keep++;
    closeTo(keep);

    let text: string;
    if (node.isText) text = code ? codeSpan(node.text!) : escapeText(node.text!);
    else if (node.type.name === 'hard_break') text = inTable ? '<br>' : '\\\n';
    else if (node.type.name === 'image') text = inlineImage(node);
    else if (node.type.name === 'shortcode') text = node.attrs.text as string;
    else if (node.type.name === 'mention') text = mentionHtml(node);
    else text = escapeText(node.textContent);

    // Spaces before an opening delimiter go in front of it
    if (keep < marks.length) {
      const lead = /^\s+/.exec(text)?.[0] ?? '';
      out += lead;
      text = text.slice(lead.length);
      for (const mark of marks.slice(keep)) {
        out += openMark(mark);
        open.push(mark);
      }
    }
    out += text;
  });
  closeTo(0);
  return out;
}

function indentLines(text: string, prefix: string, first = prefix): string {
  return text
    .split('\n')
    .map((line, i) => (i === 0 ? first + line : line ? prefix + line : line))
    .join('\n');
}

function table(node: PMNode): string {
  const rows: string[][] = [];
  node.forEach((row) => {
    const cells: string[] = [];
    row.forEach((cell) => {
      const parts: string[] = [];
      cell.forEach((block) => parts.push(block.isTextblock ? inline(block.content, true) : escapeText(block.textContent)));
      cells.push(parts.join('<br>').replace(/\n/g, ' ') || ' ');
    });
    rows.push(cells);
  });
  if (!rows.length) return '';
  const width = Math.max(...rows.map((r) => r.length));
  const line = (cells: string[]) => `| ${Array.from({ length: width }, (_, i) => cells[i] ?? ' ').join(' | ')} |`;
  return [line(rows[0]), `| ${Array(width).fill('---').join(' | ')} |`, ...rows.slice(1).map(line)].join('\n');
}

function block(node: PMNode): string {
  switch (node.type.name) {
    case 'paragraph':
      return escapeLineStart(inline(node.content));
    case 'heading':
      return `${'#'.repeat(node.attrs.level as number)} ${inline(node.content)}`;
    case 'blockquote':
      return blocks(node.content)
        .split('\n')
        .map((line) => (line ? `> ${line}` : '>'))
        .join('\n');
    case 'horizontal_rule':
      return '---';
    case 'code_block': {
      const text = node.textContent;
      const longest = Math.max(2, ...(text.match(/`+/g) ?? []).map((run) => run.length));
      const fence = '`'.repeat(longest + 1);
      return `${fence}${node.attrs.language ?? ''}\n${text}\n${fence}`;
    }
    case 'bullet_list':
    case 'ordered_list': {
      const ordered = node.type.name === 'ordered_list';
      const start = (node.attrs.order as number) ?? 1;
      const items: string[] = [];
      let loose = false;
      node.forEach((item, _offset, index) => {
        const marker = ordered ? `${start + index}. ` : '- ';
        const content = blocks(item.content);
        if (item.childCount > 1 && item.child(1).type.name === 'paragraph') loose = true;
        items.push(indentLines(content, ' '.repeat(marker.length), marker));
      });
      return items.join(loose ? '\n\n' : '\n');
    }
    case 'task_list': {
      const items: string[] = [];
      node.forEach((item) => {
        const marker = `- [${item.attrs.checked ? 'x' : ' '}] `;
        items.push(indentLines(blocks(item.content), '  ', marker));
      });
      return items.join('\n');
    }
    case 'table':
      return table(node);
    case 'figure':
    case 'video':
      return outerHtml(node);
    default:
      return node.isTextblock ? inline(node.content) : escapeText(node.textContent);
  }
}

function blocks(content: Fragment): string {
  const parts: string[] = [];
  content.forEach((node) => {
    const text = block(node);
    if (text) parts.push(text);
  });
  return parts.join('\n\n');
}

export function docToMarkdown(doc: PMNode): string {
  const markdown = blocks(doc.content);
  return markdown ? `${markdown}\n` : '';
}

/** Markdown → clean HTML (through the editor schema, so it is safe to show). Needs a browser (DOM). */
export function markdownToCleanHtml(markdown: string): string {
  return serializeHtml(parseHtml(markdownToHtml(markdown)));
}

/** HTML → Markdown, the same way editor.getMarkdown() writes it. Needs a browser (DOM). */
export function htmlToMarkdown(html: string): string {
  return docToMarkdown(parseHtml(html));
}
