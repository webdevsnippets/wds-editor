import { Schema, type NodeSpec, type MarkSpec, type DOMOutputSpec, type Attrs, type TagParseRule, type ParseRule } from 'prosemirror-model';
import { addListNodes } from 'prosemirror-schema-list';
import { tableNodes } from 'prosemirror-tables';
import { safeUrl, safeImageSrc } from './sanitize';
import { videoNode } from './video';
import { shortcodeNode } from './shortcode';
import { mentionNode } from './mention';
import { textColorFromCss, highlightFromCss, normalizeColor } from './color';

export type Align = 'left' | 'center' | 'right' | 'justify';
export type ImageAlign = 'left' | 'center' | 'right';
const ALIGNS: Align[] = ['left', 'center', 'right', 'justify'];

function readAlign(dom: HTMLElement): Align | null {
  const value = (dom.style.textAlign || dom.getAttribute('align') || '').toLowerCase();
  return (ALIGNS as string[]).includes(value) && value !== 'left' ? (value as Align) : null;
}

/** Line heights as a plain number ("1.5") or a length ("24px", "1.5em", "150%"). */
export function safeLineHeight(value: string | null | undefined): string | null {
  const v = (value ?? '').trim().toLowerCase();
  return /^(\d{1,2}(\.\d{1,3})?|\d{1,3}(\.\d{1,3})?(px|em|rem|%))$/.test(v) && parseFloat(v) > 0 ? v : null;
}

/** Font sizes with a unit: "18px", "12pt", "1.25rem", "1.2em", "120%". */
export function safeFontSize(value: string | null | undefined): string | null {
  const v = (value ?? '').trim().toLowerCase();
  return /^\d{1,3}(\.\d{1,3})?(px|pt|em|rem|%)$/.test(v) && parseFloat(v) > 0 ? v : null;
}

/** Font stacks: names, commas, spaces, quotes and hyphens only; double quotes become single quotes. */
export function safeFontFamily(value: string | null | undefined): string | null {
  const v = (value ?? '').trim().replace(/"/g, "'").replace(/\s*,\s*/g, ', ');
  return v && v.length <= 200 && /^[\p{L}\p{N} ,'_-]+$/u.test(v) ? v : null;
}

/** One class name: letters, digits and the punctuation Tailwind uses (md:grid-cols-2, w-[320px], [&>p]:mt-0). */
const CLASS_TOKEN = /^[A-Za-z0-9_:\-/\[\]\.%#()!,@&=+~*>]{1,120}$/;

/**
 * Cleans a class attribute: keeps framework classes (Bootstrap, Tailwind, your own), drops the editor's own
 * (wds-*, ProseMirror*) and anything that is not a class name. Classes cannot run code, so this is about tidiness.
 */
export function safeClass(value: string | null | undefined): string | null {
  const tokens = (value ?? '').split(/\s+/).filter((t) => t && CLASS_TOKEN.test(t) && !/^(wds-|ProseMirror)/.test(t));
  return tokens.length ? [...new Set(tokens)].join(' ').slice(0, 2000) : null;
}

const readClass = (dom: HTMLElement) => safeClass(dom.getAttribute('class'));

/** Adds a "class" attribute to a node or mark spec: read from the element, written on the outer element. */
function withClass<T extends NodeSpec | MarkSpec>(spec: T): T {
  const parseDOM = (spec.parseDOM as ParseRule[] | undefined)?.map((rule): ParseRule => {
    if (!('tag' in rule) || !rule.tag) return rule;
    const tagRule = rule as TagParseRule;
    return {
      ...tagRule,
      getAttrs: (dom: HTMLElement) => {
        const base = tagRule.getAttrs ? tagRule.getAttrs(dom) : tagRule.attrs ?? null;
        if (base === false) return false;
        return { ...(base ?? {}), class: readClass(dom) };
      }
    } as TagParseRule;
  });
  const toDOM = spec.toDOM as ((value: never, inline: boolean) => DOMOutputSpec) | undefined;
  return {
    ...spec,
    attrs: { ...spec.attrs, class: { default: null } },
    parseDOM,
    toDOM: toDOM
      ? (value: { attrs: Attrs }, inline: boolean) => {
          const out = toDOM(value as never, inline);
          const cls = value.attrs.class as string | null;
          if (!cls || !Array.isArray(out)) return out;
          const [tag, second, ...rest] = out as unknown as [string, unknown, ...unknown[]];
          const isAttrs = second && typeof second === 'object' && !Array.isArray(second) && !(second as Node).nodeType;
          if (isAttrs) {
            const attrs = second as Record<string, string>;
            return [tag, { ...attrs, class: attrs.class ? `${attrs.class} ${cls}` : cls }, ...rest] as unknown as DOMOutputSpec;
          }
          return (second === undefined ? [tag, { class: cls }] : [tag, { class: cls }, second, ...rest]) as unknown as DOMOutputSpec;
        }
      : undefined
  } as T;
}

/** Wrapper elements kept as containers (with their classes): Bootstrap rows, cards, Tailwind grids, sections. */
const CONTAINER_TAGS = ['div', 'section', 'article', 'header', 'footer', 'aside'];

/** Block styles of paragraphs and headings: alignment and line height. */
function blockAttrs(attrs: Attrs): Record<string, string> {
  const style = [attrs.align ? `text-align: ${attrs.align}` : '', attrs.lineHeight ? `line-height: ${attrs.lineHeight}` : ''].filter(Boolean).join('; ');
  return style ? { style } : {};
}

const readLineHeight = (dom: HTMLElement) => safeLineHeight(dom.style.lineHeight);

/** Inline styles keep alignment working on any site without extra CSS classes. */
export const IMAGE_ALIGN_STYLE: Record<ImageAlign, string> = {
  left: 'float: left; margin: 0 1em 1em 0',
  right: 'float: right; margin: 0 0 1em 1em',
  center: 'display: block; margin-left: auto; margin-right: auto'
};

/** Figures shrink to the image width when centered, so "display: table" instead of "block". */
const FIGURE_ALIGN_STYLE: Record<ImageAlign, string> = {
  left: 'float: left; margin: 0 1em 1em 0',
  right: 'float: right; margin: 0 0 1em 1em',
  center: 'display: table; margin-left: auto; margin-right: auto'
};

function readImageAlign(el: HTMLElement): ImageAlign | null {
  const float = el.style.float || el.getAttribute('align') || '';
  if (float === 'left' || float === 'right') return float;
  if ((el.style.display === 'block' || el.style.display === 'table') && el.style.marginLeft === 'auto' && el.style.marginRight === 'auto') return 'center';
  return null;
}

const imageAttrSpec = {
  class: { default: null },
  src: {},
  alt: { default: '' },
  title: { default: null },
  width: { default: null },
  height: { default: null },
  align: { default: null }
};

function readImageAttrs(img: HTMLImageElement, alignFrom: HTMLElement): Attrs | false {
  const src = safeImageSrc(img.getAttribute('src'));
  if (!src) return false; // data:, javascript: and empty sources are dropped
  return {
    class: readClass(img),
    src,
    alt: img.getAttribute('alt') ?? '',
    title: img.getAttribute('title'),
    width: readSize(img.getAttribute('width') ?? img.style.width),
    height: readSize(img.getAttribute('height') ?? img.style.height),
    align: readImageAlign(alignFrom)
  };
}

/** Attributes of the <img> element itself (shared by inline images and figures). */
export function imgDomAttrs(attrs: Attrs, withAlign: boolean): Record<string, string> {
  const { src, alt, title, width, height, align } = attrs;
  const out: Record<string, string> = { src, alt: alt ?? '' };
  if (attrs.class) out.class = attrs.class;
  if (title) out.title = title;
  if (width) out.width = String(width);
  if (width && height) out.height = String(height);
  const style = withAlign ? IMAGE_ALIGN_STYLE[align as ImageAlign] : undefined;
  if (style) out.style = style;
  return out;
}

/** Pixel size from a width/height attribute or style ("320", "320px"); percentages and other units are ignored. */
function readSize(value: string | null): number | null {
  const match = /^\s*(\d{1,5})(px)?\s*$/.exec(value ?? '');
  return match ? Number(match[1]) : null;
}

/** <ul> whose items all start with a checkbox (Markdown task lists, GitHub). */
function isGithubTaskList(ul: HTMLElement): boolean {
  const items = [...ul.children].filter((c) => c.tagName === 'LI');
  return items.length > 0 && items.every((li) => li.querySelector(':scope > input[type="checkbox"], :scope > p:first-child > input[type="checkbox"]:first-child'));
}

const nodes: Record<string, NodeSpec> = {
  doc: { content: 'block+' },

  paragraph: {
    content: 'inline*',
    group: 'block',
    attrs: { align: { default: null }, lineHeight: { default: null } },
    parseDOM: [{ tag: 'p', getAttrs: (dom) => ({ align: readAlign(dom as HTMLElement), lineHeight: readLineHeight(dom as HTMLElement) }) }],
    toDOM: (node): DOMOutputSpec => ['p', blockAttrs(node.attrs), 0]
  },

  heading: {
    content: 'inline*',
    group: 'block',
    defining: true,
    attrs: { level: { default: 2 }, align: { default: null }, lineHeight: { default: null } },
    parseDOM: [1, 2, 3, 4, 5, 6].map((level) => ({
      tag: `h${level}`,
      // h5/h6 are folded into h4 so pasted content stays inside the supported range
      getAttrs: (dom: HTMLElement): Attrs => ({ level: Math.min(level, 4), align: readAlign(dom), lineHeight: readLineHeight(dom) })
    })),
    toDOM: (node): DOMOutputSpec => [`h${node.attrs.level}`, blockAttrs(node.attrs), 0]
  },

  blockquote: {
    content: 'block+',
    group: 'block',
    defining: true,
    parseDOM: [{ tag: 'blockquote' }],
    toDOM: (): DOMOutputSpec => ['blockquote', 0]
  },

  horizontal_rule: {
    group: 'block',
    parseDOM: [{ tag: 'hr' }],
    toDOM: (): DOMOutputSpec => ['hr']
  },

  code_block: {
    content: 'text*',
    marks: '',
    group: 'block',
    code: true,
    defining: true,
    attrs: { language: { default: null } },
    parseDOM: [
      {
        tag: 'pre',
        preserveWhitespace: 'full',
        getAttrs: (dom) => {
          const code = (dom as HTMLElement).querySelector('code');
          const match = /language-([\w-]+)/.exec(code?.className ?? '');
          return { language: match ? match[1] : null };
        }
      }
    ],
    toDOM: (node): DOMOutputSpec => [
      'pre',
      ['code', node.attrs.language ? { class: `language-${node.attrs.language}` } : {}, 0]
    ]
  },

  // Must not be the first block type: ProseMirror fills empty documents with the first one
  /**
   * <div class="card">, <section class="py-5">…: wrappers with classes from content blocks and loaded HTML.
   * Their text stays editable. A <div> without a class is not kept (its content is), as before.
   */
  container: {
    content: 'block+',
    group: 'block',
    defining: true,
    attrs: { tag: { default: 'div' }, class: { default: null } },
    parseDOM: CONTAINER_TAGS.map((tag) => ({
      tag,
      getAttrs: (dom: HTMLElement) => {
        const cls = readClass(dom);
        if (!cls && tag === 'div') return false;
        return { tag, class: cls };
      }
    })),
    toDOM: (node): DOMOutputSpec => [node.attrs.tag as string, node.attrs.class ? { class: node.attrs.class as string } : {}, 0]
  },

  /**
   * Checklist: <ul data-type="taskList"> with a checkbox per item. Inline styles keep it readable on sites
   * without extra CSS; GitHub-style lists (<li><input type="checkbox"> text) from Markdown are read too.
   */
  task_list: {
    content: 'task_item+',
    group: 'block',
    parseDOM: [
      { tag: 'ul[data-type="taskList"]', priority: 60 },
      { tag: 'ul.wds-checklist', priority: 60 },
      { tag: 'ul', priority: 55, getAttrs: (dom) => (isGithubTaskList(dom as HTMLElement) ? null : false) }
    ],
    toDOM: (): DOMOutputSpec => ['ul', { class: 'wds-checklist', 'data-type': 'taskList', style: 'list-style: none; padding-left: 0' }, 0]
  },

  task_item: {
    content: 'paragraph block*',
    defining: true,
    attrs: { checked: { default: false } },
    parseDOM: [
      {
        tag: 'li',
        context: 'task_list/',
        priority: 60,
        getAttrs: (dom) => {
          const el = dom as HTMLElement;
          const box = el.querySelector<HTMLInputElement>(':scope > input[type="checkbox"], :scope > label > input[type="checkbox"]');
          return { checked: el.getAttribute('data-checked') === 'true' || !!box?.hasAttribute('checked') || !!box?.checked };
        },
        contentElement: (dom) => (dom as HTMLElement).querySelector<HTMLElement>(':scope > div') ?? (dom as HTMLElement)
      }
    ],
    toDOM: (node): DOMOutputSpec => [
      'li',
      { 'data-checked': String(!!node.attrs.checked), style: 'display: flex; gap: 0.5em; align-items: baseline' },
      ['input', { type: 'checkbox', disabled: '', ...(node.attrs.checked ? { checked: '' } : {}), style: 'margin: 0' }],
      ['div', { style: 'flex: 1; min-width: 0' }, 0]
    ]
  },

  ...tableNodes({ tableGroup: 'block', cellContent: 'block+', cellAttributes: {} }),

  text: { group: 'inline' },

  image: {
    inline: true,
    group: 'inline',
    draggable: true,
    attrs: imageAttrSpec,
    parseDOM: [{ tag: 'img[src]', getAttrs: (dom) => readImageAttrs(dom as HTMLImageElement, dom as HTMLElement) }],
    toDOM: (node): DOMOutputSpec => ['img', imgDomAttrs(node.attrs, true)]
  },

  /** Image with a caption: <figure><img><figcaption>…</figcaption></figure>. The caption is the node's content. */
  figure: {
    group: 'block',
    content: 'inline*',
    marks: '_',
    draggable: true,
    isolating: true,
    attrs: imageAttrSpec,
    parseDOM: [
      {
        tag: 'figure',
        getAttrs: (dom) => {
          const img = (dom as HTMLElement).querySelector('img');
          return img ? readImageAttrs(img, dom as HTMLElement) : false;
        },
        contentElement: (dom) => (dom as HTMLElement).querySelector('figcaption') ?? document.createElement('figcaption')
      }
    ],
    toDOM: (node): DOMOutputSpec => {
      const style = FIGURE_ALIGN_STYLE[node.attrs.align as ImageAlign];
      return ['figure', style ? { style } : {}, ['img', imgDomAttrs(node.attrs, false)], ['figcaption', 0]];
    }
  },

  /** YouTube / Vimeo player (<iframe>); other iframes are dropped. */
  video: videoNode,

  /** [gallery id="3"]: kept as text in the HTML, shown as a chip (shortcodes option). */
  shortcode: shortcodeNode,

  /** @mention or #tag chip (mentions option): <a|span class="mention" data-mention="@" data-id="…">. */
  mention: mentionNode,

  hard_break: {
    inline: true,
    group: 'inline',
    selectable: false,
    parseDOM: [{ tag: 'br' }],
    toDOM: (): DOMOutputSpec => ['br']
  }
};

const marks: Record<string, MarkSpec> = {
  link: {
    attrs: { href: {}, title: { default: null }, target: { default: null } },
    inclusive: false,
    parseDOM: [
      {
        tag: 'a[href]',
        getAttrs: (dom) => {
          const el = dom as HTMLElement;
          const href = safeUrl(el.getAttribute('href'));
          if (!href) return false; // unsafe or empty links are dropped, the text is kept
          return {
            href,
            title: el.getAttribute('title'),
            target: el.getAttribute('target') === '_blank' ? '_blank' : null
          };
        }
      }
    ],
    toDOM: (mark): DOMOutputSpec => {
      const attrs: Record<string, string> = { href: mark.attrs.href };
      if (mark.attrs.title) attrs.title = mark.attrs.title;
      if (mark.attrs.target === '_blank') {
        attrs.target = '_blank';
        attrs.rel = 'noopener noreferrer';
      }
      return ['a', attrs, 0];
    }
  },

  strong: {
    parseDOM: [
      { tag: 'strong' },
      // Google Docs wraps everything in <b style="font-weight:normal">
      { tag: 'b', getAttrs: (dom) => (dom as HTMLElement).style.fontWeight !== 'normal' && null },
      { style: 'font-weight=400', clearMark: (m) => m.type.name === 'strong' },
      { style: 'font-weight', getAttrs: (value) => /^(bold(er)?|[5-9]\d{2,})$/.test(value as string) && null }
    ],
    toDOM: (): DOMOutputSpec => ['strong', 0]
  },

  em: {
    parseDOM: [
      { tag: 'i' },
      { tag: 'em' },
      { style: 'font-style=italic' },
      { style: 'font-style=normal', clearMark: (m) => m.type.name === 'em' }
    ],
    toDOM: (): DOMOutputSpec => ['em', 0]
  },

  underline: {
    parseDOM: [{ tag: 'u' }, { style: 'text-decoration=underline' }, { style: 'text-decoration-line=underline' }],
    toDOM: (): DOMOutputSpec => ['u', 0]
  },

  strike: {
    parseDOM: [
      { tag: 's' },
      { tag: 'del' },
      { tag: 'strike' },
      { style: 'text-decoration=line-through' },
      { style: 'text-decoration-line=line-through' }
    ],
    toDOM: (): DOMOutputSpec => ['s', 0]
  },

  /** <span class="badge bg-primary">: classes on inline text (badges, framework text utilities). */
  classSpan: {
    attrs: { class: {} },
    parseDOM: [
      {
        tag: 'span',
        consuming: false,
        getAttrs: (dom) => {
          const cls = readClass(dom as HTMLElement);
          return cls ? { class: cls } : false;
        }
      }
    ],
    toDOM: (mark): DOMOutputSpec => ['span', { class: mark.attrs.class as string }, 0]
  },

  /** <span style="color: #rrggbb">. Only span / font colors are read, so pasted links keep their own styling. */
  textColor: {
    attrs: { color: {} },
    parseDOM: [
      {
        tag: 'span',
        consuming: false,
        getAttrs: (dom) => {
          const color = textColorFromCss((dom as HTMLElement).style.color);
          return color ? { color } : false;
        }
      },
      {
        tag: 'font[color]',
        getAttrs: (dom) => {
          const color = textColorFromCss((dom as HTMLElement).getAttribute('color'));
          return color ? { color } : false;
        }
      }
    ],
    toDOM: (mark): DOMOutputSpec => ['span', { style: `color: ${mark.attrs.color}` }, 0]
  },

  /** <span style="font-family: …">. Only span styles are read (see cleanPastedHtml for pasted documents). */
  fontFamily: {
    attrs: { family: {} },
    parseDOM: [
      {
        tag: 'span',
        consuming: false,
        getAttrs: (dom) => {
          const family = safeFontFamily((dom as HTMLElement).style.fontFamily);
          return family ? { family } : false;
        }
      },
      {
        tag: 'font[face]',
        consuming: false,
        getAttrs: (dom) => {
          const family = safeFontFamily((dom as HTMLElement).getAttribute('face'));
          return family ? { family } : false;
        }
      }
    ],
    toDOM: (mark): DOMOutputSpec => ['span', { style: `font-family: ${mark.attrs.family}` }, 0]
  },

  /** <span style="font-size: 18px">. */
  fontSize: {
    attrs: { size: {} },
    parseDOM: [
      {
        tag: 'span',
        consuming: false,
        getAttrs: (dom) => {
          const size = safeFontSize((dom as HTMLElement).style.fontSize);
          return size ? { size } : false;
        }
      }
    ],
    toDOM: (mark): DOMOutputSpec => ['span', { style: `font-size: ${mark.attrs.size}` }, 0]
  },

  /** <mark style="background-color: #rrggbb">. */
  highlight: {
    attrs: { color: { default: '#fef08a' } },
    parseDOM: [
      {
        tag: 'mark',
        getAttrs: (dom) => ({ color: highlightFromCss((dom as HTMLElement).style.backgroundColor) ?? '#fef08a' })
      },
      {
        style: 'background-color',
        getAttrs: (value) => {
          const color = highlightFromCss(value as string);
          return color ? { color } : false;
        }
      },
      {
        style: 'background',
        getAttrs: (value) => {
          const color = highlightFromCss(value as string);
          return color ? { color } : false;
        }
      }
    ],
    toDOM: (mark): DOMOutputSpec => ['mark', { style: `background-color: ${normalizeColor(mark.attrs.color) ?? '#fef08a'}` }, 0]
  },

  subscript: {
    excludes: 'superscript',
    parseDOM: [{ tag: 'sub' }, { style: 'vertical-align=sub' }],
    toDOM: (): DOMOutputSpec => ['sub', 0]
  },

  superscript: {
    excludes: 'subscript',
    parseDOM: [{ tag: 'sup' }, { style: 'vertical-align=super' }],
    toDOM: (): DOMOutputSpec => ['sup', 0]
  },

  code: {
    parseDOM: [{ tag: 'code' }],
    toDOM: (): DOMOutputSpec => ['code', 0]
  }
};

for (const name of ['paragraph', 'heading', 'blockquote', 'horizontal_rule', 'table']) nodes[name] = withClass(nodes[name]);
marks.link = withClass(marks.link);

const base = new Schema({ nodes, marks });
let nodeSpecs = addListNodes(base.spec.nodes, 'paragraph block*', 'block');
for (const name of ['bullet_list', 'ordered_list', 'list_item']) nodeSpecs = nodeSpecs.update(name, withClass(nodeSpecs.get(name)!));

export const schema = new Schema({
  nodes: nodeSpecs,
  marks: base.spec.marks
});
