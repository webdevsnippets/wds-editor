import { Schema, type NodeSpec, type MarkSpec, type DOMOutputSpec, type Attrs } from 'prosemirror-model';
import { addListNodes } from 'prosemirror-schema-list';
import { tableNodes } from 'prosemirror-tables';
import { safeUrl, safeImageSrc } from './sanitize';
import { videoNode } from './video';
import { shortcodeNode } from './shortcode';
import { textColorFromCss, highlightFromCss, normalizeColor } from './color';

export type Align = 'left' | 'center' | 'right' | 'justify';
export type ImageAlign = 'left' | 'center' | 'right';
const ALIGNS: Align[] = ['left', 'center', 'right', 'justify'];

function readAlign(dom: HTMLElement): Align | null {
  const value = (dom.style.textAlign || dom.getAttribute('align') || '').toLowerCase();
  return (ALIGNS as string[]).includes(value) && value !== 'left' ? (value as Align) : null;
}

function alignAttrs(align: unknown): Record<string, string> {
  return align ? { style: `text-align: ${align}` } : {};
}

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

const nodes: Record<string, NodeSpec> = {
  doc: { content: 'block+' },

  paragraph: {
    content: 'inline*',
    group: 'block',
    attrs: { align: { default: null } },
    parseDOM: [{ tag: 'p', getAttrs: (dom) => ({ align: readAlign(dom as HTMLElement) }) }],
    toDOM: (node): DOMOutputSpec => ['p', alignAttrs(node.attrs.align), 0]
  },

  heading: {
    content: 'inline*',
    group: 'block',
    defining: true,
    attrs: { level: { default: 2 }, align: { default: null } },
    parseDOM: [1, 2, 3, 4, 5, 6].map((level) => ({
      tag: `h${level}`,
      // h5/h6 are folded into h4 so pasted content stays inside the supported range
      getAttrs: (dom: HTMLElement): Attrs => ({ level: Math.min(level, 4), align: readAlign(dom) })
    })),
    toDOM: (node): DOMOutputSpec => [`h${node.attrs.level}`, alignAttrs(node.attrs.align), 0]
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

  /** <span style="color: #rrggbb">. Only span / font colors are read, so pasted links keep their own styling. */
  textColor: {
    attrs: { color: {} },
    parseDOM: [
      {
        tag: 'span',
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

  code: {
    parseDOM: [{ tag: 'code' }],
    toDOM: (): DOMOutputSpec => ['code', 0]
  }
};

const base = new Schema({ nodes, marks });

export const schema = new Schema({
  nodes: addListNodes(base.spec.nodes, 'paragraph block*', 'block'),
  marks: base.spec.marks
});
