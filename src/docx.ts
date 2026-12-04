import type { Mark, Node as PMNode } from 'prosemirror-model';
import { TableMap } from 'prosemirror-tables';
import { normalizeColor } from './color';
import { createZip, type ZipEntry } from './zip';

/**
 * Word export: turns the editor's document into a .docx file in the browser (no server, no library).
 * Headings, paragraphs, lists, checklists, quotes, code, tables (merged cells), images, captions, links,
 * colors, highlights, fonts and sizes are kept; videos become links.
 */

export interface DocxImage {
  data: Uint8Array;
  type: 'png' | 'jpeg' | 'gif';
  /** Pixel size; read from the file when left out. */
  width?: number;
  height?: number;
}

export interface DocxOptions {
  /** Document title (file properties). */
  title?: string;
  /** Paper size. Default 'a4'. */
  pageSize?: 'a4' | 'letter';
  /** Right-to-left document (Arabic, Hebrew…). */
  rtl?: boolean;
  /** Base for relative links and image addresses. Default: the page address. */
  baseUrl?: string;
  /** Loads an image; return null to leave its alt text instead. Default: fetch() (needs CORS for other sites). */
  loadImage?: (src: string) => Promise<DocxImage | null>;
  /** false stores the parts uncompressed (tests). */
  compress?: boolean;
}

const PAGE = {
  a4: { w: 11906, h: 16838 },
  letter: { w: 12240, h: 15840 }
};
const MARGIN = 1440; // 1 inch, in twentieths of a point
const EMU_PER_PX = 9525;
const EMU_PER_TWIP = 635;
const INDENT = 720;

const GENERIC_FONTS = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', '-apple-system', 'blinkmacsystemfont', 'ui-monospace', 'ui-sans-serif', 'ui-serif', 'inherit', 'initial']);

/** XML text: escapes markup characters and drops characters XML 1.0 does not allow. */
export function xmlText(value: string): string {
  return value
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replace(/[&<>"]/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : '&quot;'));
}

const hex = (color: unknown): string | null => {
  const value = normalizeColor(typeof color === 'string' ? color : null);
  return value ? value.slice(1).toUpperCase() : null;
};

/** First real font name of a CSS font-family list. */
function firstFont(family: unknown): string | null {
  if (typeof family !== 'string') return null;
  for (const part of family.split(',')) {
    const name = part.trim().replace(/^['"]|['"]$/g, '');
    if (name && !GENERIC_FONTS.has(name.toLowerCase())) return name;
  }
  return null;
}

/** CSS size (px, pt, em/rem from 16px) to half points. */
function halfPoints(size: unknown): number | null {
  const m = typeof size === 'string' ? /^([\d.]+)(px|pt|r?em)$/.exec(size.trim()) : null;
  if (!m) return null;
  const n = parseFloat(m[1]);
  const pt = m[2] === 'pt' ? n : m[2] === 'px' ? n * 0.75 : n * 12;
  return pt > 0 ? Math.round(pt * 2) : null;
}

const JC: Record<string, string> = { left: 'left', center: 'center', right: 'right', justify: 'both' };

/** Pixel size of a PNG, GIF or JPEG file. */
export function imageSize(data: Uint8Array, type: DocxImage['type']): { width: number; height: number } | null {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  try {
    if (type === 'png') return { width: view.getUint32(16), height: view.getUint32(20) };
    if (type === 'gif') return { width: view.getUint16(6, true), height: view.getUint16(8, true) };
    let pos = 2;
    while (pos + 9 < data.length) {
      if (data[pos] !== 0xff) return null;
      const marker = data[pos + 1];
      const length = view.getUint16(pos + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { height: view.getUint16(pos + 5), width: view.getUint16(pos + 7) };
      }
      pos += 2 + length;
    }
  } catch {
    /* broken file */
  }
  return null;
}

/** Image type from the first bytes. */
export function imageType(data: Uint8Array): DocxImage['type'] | null {
  if (data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) return 'png';
  if (data[0] === 0xff && data[1] === 0xd8) return 'jpeg';
  if (data[0] === 0x47 && data[1] === 0x49 && data[2] === 0x46) return 'gif';
  return null;
}

/** Draws an image Word cannot read (WebP, SVG, AVIF…) on a canvas and returns it as PNG. */
async function toPng(blob: Blob): Promise<Uint8Array | null> {
  if (typeof document === 'undefined') return null;
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || 300;
    canvas.height = img.naturalHeight || 150;
    canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    return png ? new Uint8Array(await png.arrayBuffer()) : null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Default image loader: fetch(), converted to PNG when Word cannot read the format. */
export async function fetchDocxImage(src: string): Promise<DocxImage | null> {
  try {
    const response = await fetch(src);
    if (!response.ok) return null;
    const blob = await response.blob();
    let data: Uint8Array = new Uint8Array(await blob.arrayBuffer());
    let type = imageType(data);
    if (!type) {
      const png = await toPng(blob);
      if (!png) return null;
      data = png;
      type = 'png';
    }
    return { data, type };
  } catch {
    return null; // blocked by CORS or offline
  }
}

interface RunStyle {
  bold?: boolean;
  italic?: boolean;
  color?: string;
  size?: number;
  font?: string;
}

interface Media {
  rid: string;
  file: string;
  width: number;
  height: number;
}

interface Context {
  list: number; // nesting level of lists, -1 outside lists
  quote: number;
  style?: string;
  runStyle?: RunStyle;
  jc?: string;
}

class DocxWriter {
  private rels: string[] = [];
  private relCount = 0;
  private links = new Map<string, string>();
  private media = new Map<string, Media | null>();
  private files: ZipEntry[] = [];
  private nums: string[] = [];
  private numCount = 1; // 1 = bullets
  private drawingId = 0;
  readonly contentWidth: number; // twips

  constructor(private readonly options: DocxOptions) {
    const page = PAGE[options.pageSize ?? 'a4'] ?? PAGE.a4;
    this.contentWidth = page.w - MARGIN * 2;
  }

  private rel(type: string, target: string, external = false): string {
    const id = `rId${++this.relCount + 10}`;
    this.rels.push(
      `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${xmlText(target)}"${external ? ' TargetMode="External"' : ''}/>`
    );
    return id;
  }

  private url(href: string): string {
    try {
      return new URL(href, this.options.baseUrl ?? (typeof location !== 'undefined' ? location.href : undefined)).href;
    } catch {
      return href;
    }
  }

  private linkId(href: string): string {
    const url = this.url(href);
    let id = this.links.get(url);
    if (!id) {
      id = this.rel('hyperlink', url, true);
      this.links.set(url, id);
    }
    return id;
  }

  /** Loads every image of the document once, before writing. */
  async loadImages(doc: PMNode): Promise<void> {
    const sources = new Set<string>();
    doc.descendants((node) => {
      if (node.type.name === 'image' || node.type.name === 'figure') sources.add(node.attrs.src as string);
    });
    const load = this.options.loadImage ?? fetchDocxImage;
    let index = 0;
    await Promise.all(
      [...sources].map(async (src) => {
        let image: DocxImage | null = null;
        try {
          image = await load(this.url(src));
        } catch {
          image = null;
        }
        const type = image ? (imageType(image.data) ?? image.type) : null;
        const size = image && type ? (image.width && image.height ? { width: image.width, height: image.height } : imageSize(image.data, type)) : null;
        if (!image || !type || !size || !size.width || !size.height) {
          this.media.set(src, null);
          return;
        }
        const file = `image${++index}.${type === 'jpeg' ? 'jpg' : type}`;
        this.files.push({ name: `word/media/${file}`, data: image.data });
        this.media.set(src, { rid: this.rel('image', `media/${file}`), file, width: size.width, height: size.height });
      })
    );
  }

  // ---------- inline content ----------

  private runProps(marks: readonly Mark[], base: RunStyle = {}): string {
    const has = (name: string) => marks.find((m) => m.type.name === name);
    const parts: string[] = [];
    const code = has('code');
    const link = has('link');
    if (link) parts.push('<w:rStyle w:val="Hyperlink"/>');
    else if (code) parts.push('<w:rStyle w:val="CodeChar"/>');
    const font = firstFont(has('fontFamily')?.attrs.family) ?? base.font;
    if (font && !code) parts.push(`<w:rFonts w:ascii="${xmlText(font)}" w:hAnsi="${xmlText(font)}" w:cs="${xmlText(font)}"/>`);
    if (has('strong') || base.bold) parts.push('<w:b/><w:bCs/>');
    if (has('em') || base.italic) parts.push('<w:i/><w:iCs/>');
    if (has('strike')) parts.push('<w:strike/>');
    const color = hex(has('textColor')?.attrs.color) ?? base.color;
    if (color) parts.push(`<w:color w:val="${color}"/>`);
    const size = halfPoints(has('fontSize')?.attrs.size) ?? base.size;
    if (size) parts.push(`<w:sz w:val="${size}"/><w:szCs w:val="${size}"/>`);
    if (has('underline')) parts.push('<w:u w:val="single"/>');
    const mark = has('highlight');
    const fill = mark ? (hex(mark.attrs.color) ?? 'FEF08A') : null;
    if (fill) parts.push(`<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>`);
    if (has('subscript')) parts.push('<w:vertAlign w:val="subscript"/>');
    if (has('superscript')) parts.push('<w:vertAlign w:val="superscript"/>');
    return parts.length ? `<w:rPr>${parts.join('')}</w:rPr>` : '';
  }

  private textRun(text: string, props: string): string {
    const pieces = text.split('\t');
    const body = pieces.map((piece, i) => (i ? '<w:tab/>' : '') + (piece ? `<w:t xml:space="preserve">${xmlText(piece)}</w:t>` : '')).join('');
    return `<w:r>${props}${body}</w:r>`;
  }

  private imageRun(src: string, alt: string, attrs: Record<string, unknown>, props: string): string {
    const media = this.media.get(src);
    if (!media) return this.textRun(`[${alt || 'image'}]`, props);
    let width = parseFloat(String(attrs.width ?? '')) || media.width;
    let height = parseFloat(String(attrs.height ?? '')) || (width * media.height) / media.width;
    const max = (this.contentWidth * EMU_PER_TWIP) / EMU_PER_PX;
    if (width > max) {
      height = (height * max) / width;
      width = max;
    }
    const cx = Math.round(width * EMU_PER_PX);
    const cy = Math.round(height * EMU_PER_PX);
    const id = ++this.drawingId;
    const descr = xmlText(alt);
    return (
      `<w:r>${props}<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/>` +
      `<wp:docPr id="${id}" name="Picture ${id}" descr="${descr}"/>` +
      '<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr>' +
      '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
      `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="${xmlText(media.file)}" descr="${descr}"/><pic:cNvPicPr/></pic:nvPicPr>` +
      `<pic:blipFill><a:blip r:embed="${media.rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
      `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>` +
      '</a:graphicData></a:graphic></wp:inline></w:drawing></w:r>'
    );
  }

  /** Runs of a textblock; links group their runs in <w:hyperlink>. */
  inline(node: PMNode, base?: RunStyle): string {
    let out = '';
    let link: { href: string; runs: string } | null = null;
    const flush = () => {
      if (link) out += `<w:hyperlink r:id="${this.linkId(link.href)}" w:history="1">${link.runs}</w:hyperlink>`;
      link = null;
    };
    node.forEach((child) => {
      const href = (child.marks.find((m) => m.type.name === 'link')?.attrs.href as string | undefined) ?? (child.type.name === 'mention' ? (child.attrs.href as string | null) : null) ?? null;
      const marks = child.type.name === 'mention' && href && !child.marks.some((m) => m.type.name === 'link') ? [...child.marks, child.type.schema.marks.link.create({ href })] : child.marks;
      const props = this.runProps(marks, base);
      let run = '';
      switch (child.type.name) {
        case 'text':
          run = this.textRun(child.text ?? '', props);
          break;
        case 'hard_break':
          run = '<w:r><w:br/></w:r>';
          break;
        case 'image':
          run = this.imageRun(child.attrs.src as string, child.attrs.alt as string, child.attrs, props);
          break;
        default:
          // mentions, shortcodes and other inline chips: their text
          run = this.textRun(child.type.spec.leafText ? child.type.spec.leafText(child) : child.textContent, props);
      }
      if (href) {
        if (link && link.href !== href) flush();
        link = link ?? { href, runs: '' };
        link.runs += run;
      } else {
        flush();
        out += run;
      }
    });
    flush();
    return out;
  }

  // ---------- blocks ----------

  private paragraph(content: string, props: string[]): string {
    return `<w:p>${props.length ? `<w:pPr>${props.join('')}</w:pPr>` : ''}${content}</w:p>`;
  }

  /** Paragraph properties in the order Word expects. */
  private pPr(o: { style?: string; numId?: number; level?: number; border?: string; shd?: string; spacing?: string; indent?: number; jc?: string }): string[] {
    const p: string[] = [];
    if (o.style) p.push(`<w:pStyle w:val="${o.style}"/>`);
    if (o.numId !== undefined) p.push(`<w:numPr><w:ilvl w:val="${o.level ?? 0}"/><w:numId w:val="${o.numId}"/></w:numPr>`);
    if (o.border) p.push(`<w:pBdr>${o.border}</w:pBdr>`);
    if (o.shd) p.push(o.shd);
    if (o.spacing) p.push(o.spacing);
    if (o.indent) p.push(`<w:ind w:left="${o.indent}"/>`);
    if (o.jc) p.push(`<w:jc w:val="${o.jc}"/>`);
    return p;
  }

  private indentOf(ctx: Context): number {
    return (ctx.list + 1) * INDENT + ctx.quote * INDENT;
  }

  private lineSpacing(value: unknown): string | undefined {
    const n = parseFloat(String(value ?? ''));
    return n > 0 && n < 10 ? `<w:spacing w:line="${Math.round(n * 240)}" w:lineRule="auto"/>` : undefined;
  }

  private newOrderedNum(start: number, level: number): number {
    const id = ++this.numCount;
    this.nums.push(
      `<w:num w:numId="${id}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="${level}"><w:startOverride w:val="${Math.max(0, start)}"/></w:lvlOverride></w:num>`
    );
    return id;
  }

  blocks(parent: PMNode, ctx: Context): string {
    let out = '';
    parent.forEach((node) => {
      out += this.block(node, ctx);
    });
    return out;
  }

  block(node: PMNode, ctx: Context, numbering?: { numId: number; level: number }): string {
    const attrs = node.attrs;
    const indent = numbering ? 0 : this.indentOf(ctx);
    switch (node.type.name) {
      case 'paragraph':
        return this.paragraph(
          this.inline(node, ctx.runStyle),
          this.pPr({ style: ctx.style ?? (ctx.quote ? 'Quote' : ctx.list >= 0 ? 'ListParagraph' : undefined), numId: numbering?.numId, level: numbering?.level, spacing: this.lineSpacing(attrs.lineHeight), indent, jc: JC[attrs.align as string] ?? ctx.jc })
        );
      case 'heading':
        return this.paragraph(
          this.inline(node),
          this.pPr({ style: `Heading${Math.min(Math.max(attrs.level as number, 1), 4)}`, numId: numbering?.numId, level: numbering?.level, spacing: this.lineSpacing(attrs.lineHeight), indent, jc: JC[attrs.align as string] })
        );
      case 'blockquote':
        return this.blocks(node, { ...ctx, quote: ctx.quote + 1 });
      case 'container':
        return this.blocks(node, ctx);
      case 'horizontal_rule':
        return this.paragraph('', this.pPr({ border: '<w:bottom w:val="single" w:sz="6" w:space="1" w:color="BFBFBF"/>', indent }));
      case 'code_block':
        return (node.textContent || '')
          .split('\n')
          .map((line) => this.paragraph(line ? this.textRun(line, '') : '', this.pPr({ style: 'Code', indent })))
          .join('');
      case 'bullet_list':
      case 'ordered_list': {
        const level = Math.min(ctx.list + 1, 8);
        const numId = node.type.name === 'bullet_list' ? 1 : this.newOrderedNum((attrs.order as number) ?? 1, level);
        let out = '';
        node.forEach((item) => {
          const inner: Context = { ...ctx, list: level };
          item.forEach((child, _offset, index) => {
            out += index === 0 && child.isTextblock ? this.block(child, inner, { numId, level }) : this.block(child, inner);
          });
        });
        return out;
      }
      case 'task_list': {
        let out = '';
        node.forEach((item) => {
          const inner: Context = { ...ctx, list: Math.min(ctx.list + 1, 8) };
          item.forEach((child, _offset, index) => {
            if (index === 0 && child.isTextblock) {
              const box = this.textRun(item.attrs.checked ? '☒ ' : '☐ ', '');
              out += this.paragraph(box + this.inline(child), this.pPr({ style: 'ListParagraph', indent: this.indentOf(inner), spacing: this.lineSpacing(child.attrs.lineHeight), jc: JC[child.attrs.align as string] }));
            } else out += this.block(child, inner);
          });
        });
        return out;
      }
      case 'table':
        return this.table(node, ctx);
      case 'figure': {
        const jc = JC[attrs.align as string] ?? undefined;
        const caption = node.content.size ? this.paragraph(this.inline(node), this.pPr({ style: 'Caption', indent, jc })) : '';
        return this.paragraph(this.imageRun(attrs.src as string, attrs.alt as string, attrs, ''), this.pPr({ indent, jc, spacing: '<w:spacing w:after="60"/>' })) + caption;
      }
      case 'video': {
        const url = watchUrl(attrs.src as string);
        const label = (attrs.title as string) || url;
        return this.paragraph(
          this.textRun('▶ ', '') + `<w:hyperlink r:id="${this.linkId(url)}" w:history="1">${this.textRun(label, '<w:rPr><w:rStyle w:val="Hyperlink"/></w:rPr>')}</w:hyperlink>`,
          this.pPr({ indent })
        );
      }
      default:
        if (node.isTextblock) return this.paragraph(this.inline(node), this.pPr({ indent }));
        if (node.isBlock) return this.blocks(node, ctx);
        return '';
    }
  }

  private table(node: PMNode, ctx: Context): string {
    const map = TableMap.get(node);
    const columns = map.width;
    const indent = this.indentOf(ctx);
    const available = this.contentWidth - indent;
    // Column widths from the first row's colwidth attributes, otherwise equal columns
    const widths: Array<number | null> = new Array(columns).fill(null);
    for (let col = 0; col < columns; col++) {
      const pos = map.map[col];
      const cell = node.nodeAt(pos);
      if (!cell) continue;
      const cellCol = map.colCount(pos);
      const colwidth = cell.attrs.colwidth as number[] | null;
      if (colwidth && colwidth[col - cellCol]) widths[col] = colwidth[col - cellCol] * 15;
    }
    const known = widths.reduce<number>((sum, w) => sum + (w ?? 0), 0);
    const unknown = widths.filter((w) => w === null).length;
    const rest = unknown ? Math.max((available - known) / unknown, 600) : 0;
    let grid = widths.map((w) => w ?? rest);
    const total = grid.reduce((a, b) => a + b, 0);
    if (total > available) grid = grid.map((w) => (w * available) / total);
    grid = grid.map((w) => Math.round(w));

    let rows = '';
    // Columns covered by a cell with rowspan from a row above: { rows left, colspan }
    const covered: Array<{ left: number; span: number } | undefined> = [];
    node.forEach((row, _o, rowIndex) => {
      let cells = '';
      let col = 0;
      const fillCovered = () => {
        while (covered[col] && covered[col]!.left > 0) {
          const c = covered[col]!;
          c.left--;
          const width = grid.slice(col, col + c.span).reduce((a, b) => a + b, 0);
          cells += `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${c.span > 1 ? `<w:gridSpan w:val="${c.span}"/>` : ''}<w:vMerge/></w:tcPr><w:p/></w:tc>`;
          col += c.span;
        }
      };
      let allHeaders = row.childCount > 0;
      row.forEach((cell) => {
        fillCovered();
        const span = Math.max(1, (cell.attrs.colspan as number) || 1);
        const rowspan = Math.max(1, (cell.attrs.rowspan as number) || 1);
        const header = cell.type.name === 'table_header';
        if (!header) allHeaders = false;
        const width = grid.slice(col, col + span).reduce((a, b) => a + b, 0);
        const props =
          `<w:tcW w:w="${width}" w:type="dxa"/>` +
          (span > 1 ? `<w:gridSpan w:val="${span}"/>` : '') +
          (rowspan > 1 ? '<w:vMerge w:val="restart"/>' : '') +
          (header ? '<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/>' : '');
        let body = this.blocks(cell, { list: -1, quote: 0, runStyle: header ? { bold: true } : undefined });
        if (!body.endsWith('</w:p>')) body += '<w:p/>'; // a cell must end with a paragraph
        cells += `<w:tc><w:tcPr>${props}</w:tcPr>${body}</w:tc>`;
        if (rowspan > 1) covered[col] = { left: rowspan - 1, span };
        col += span;
      });
      fillCovered();
      const trPr = rowIndex === 0 && allHeaders ? '<w:trPr><w:tblHeader/></w:trPr>' : '';
      rows += `<w:tr>${trPr}${cells}</w:tr>`;
    });

    return (
      `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="${grid.reduce((a, b) => a + b, 0)}" w:type="dxa"/>${indent ? `<w:tblInd w:w="${indent}" w:type="dxa"/>` : ''}` +
      `${this.options.rtl ? '<w:bidiVisual/>' : ''}<w:tblLayout w:type="fixed"/><w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="1" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr>` +
      `<w:tblGrid>${grid.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${rows}</w:tbl>` +
      '<w:p/>' // keeps two tables in a row apart
    );
  }

  // ---------- package ----------

  async build(doc: PMNode): Promise<Uint8Array> {
    await this.loadImages(doc);
    let body = this.blocks(doc, { list: -1, quote: 0 });
    if (!body) body = '<w:p/>';
    const page = PAGE[this.options.pageSize ?? 'a4'] ?? PAGE.a4;
    const sect = `<w:sectPr><w:pgSz w:w="${page.w}" w:h="${page.h}"/><w:pgMar w:top="${MARGIN}" w:right="${MARGIN}" w:bottom="${MARGIN}" w:left="${MARGIN}" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>`;
    const document =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
      'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
      `xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${body}${sect}</w:body></w:document>`;

    const hasPng = this.files.some((f) => f.name.endsWith('.png'));
    const hasJpg = this.files.some((f) => f.name.endsWith('.jpg'));
    const hasGif = this.files.some((f) => f.name.endsWith('.gif'));
    const types =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      (hasPng ? '<Default Extension="png" ContentType="image/png"/>' : '') +
      (hasJpg ? '<Default Extension="jpg" ContentType="image/jpeg"/>' : '') +
      (hasGif ? '<Default Extension="gif" ContentType="image/gif"/>' : '') +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
      '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>' +
      '<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>' +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
      '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>';
    const rootRels =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
      '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>';
    const docRels =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>' +
      '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>' +
      `${this.rels.join('')}</Relationships>`;
    const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    const core =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
      'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      (this.options.title ? `<dc:title>${xmlText(this.options.title)}</dc:title>` : '') +
      `<dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`;
    const app =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>WDS Editor</Application></Properties>';
    const settings =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:defaultTabStop w:val="720"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>';

    return createZip(
      [
        { name: '[Content_Types].xml', data: types },
        { name: '_rels/.rels', data: rootRels },
        { name: 'word/document.xml', data: document },
        { name: 'word/styles.xml', data: stylesXml(!!this.options.rtl) },
        { name: 'word/numbering.xml', data: numberingXml(this.nums) },
        { name: 'word/settings.xml', data: settings },
        { name: 'word/_rels/document.xml.rels', data: docRels },
        { name: 'docProps/core.xml', data: core },
        { name: 'docProps/app.xml', data: app },
        ...this.files
      ],
      this.options.compress !== false
    );
  }
}

/** Player address to the page people open (youtube.com/watch, vimeo.com). */
function watchUrl(src: string): string {
  const yt = /youtube(?:-nocookie)?\.com\/embed\/([\w-]{11})(?:\?start=(\d+))?/.exec(src);
  if (yt) return `https://www.youtube.com/watch?v=${yt[1]}${yt[2] ? `&t=${yt[2]}s` : ''}`;
  const vimeo = /player\.vimeo\.com\/video\/(\d+)(?:\?h=([\w]+))?/.exec(src);
  if (vimeo) return `https://vimeo.com/${vimeo[1]}${vimeo[2] ? `/${vimeo[2]}` : ''}`;
  return src;
}

function stylesXml(rtl: boolean): string {
  const heading = (level: number, size: number, color: string) =>
    `<w:style w:type="paragraph" w:styleId="Heading${level}"><w:name w:val="heading ${level}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/>` +
    `<w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="${level === 1 ? 360 : 240}" w:after="80"/><w:outlineLvl w:val="${level - 1}"/></w:pPr>` +
    `<w:rPr><w:b/><w:bCs/><w:color w:val="${color}"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr></w:style>`;
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    `<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Arial"/><w:sz w:val="22"/><w:szCs w:val="22"/>${rtl ? '<w:rtl/>' : ''}</w:rPr></w:rPrDefault>` +
    `<w:pPrDefault><w:pPr>${rtl ? '<w:bidi/>' : ''}<w:spacing w:after="160" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>` +
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
    '<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/></w:style>' +
    heading(1, 40, '1F2937') +
    heading(2, 32, '1F2937') +
    heading(3, 28, '374151') +
    heading(4, 24, '374151') +
    '<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:uiPriority w:val="34"/><w:qFormat/><w:pPr><w:spacing w:after="80"/><w:ind w:left="720"/><w:contextualSpacing/></w:pPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="D1D5DB"/></w:pBdr><w:ind w:left="720"/></w:pPr><w:rPr><w:i/><w:iCs/><w:color w:val="4B5563"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F3F4F6"/><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="19"/><w:szCs w:val="19"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Caption"><w:name w:val="caption"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="200"/></w:pPr><w:rPr><w:i/><w:iCs/><w:color w:val="4B5563"/><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr></w:style>' +
    '<w:style w:type="character" w:styleId="CodeChar"><w:name w:val="Code Char"/><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="20"/><w:shd w:val="clear" w:color="auto" w:fill="F3F4F6"/></w:rPr></w:style>' +
    '<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:uiPriority w:val="99"/><w:unhideWhenUsed/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style>' +
    '<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>' +
    '<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:basedOn w:val="TableNormal"/><w:uiPriority w:val="39"/><w:pPr><w:spacing w:before="40" w:after="40" w:line="240" w:lineRule="auto"/></w:pPr>' +
    '<w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/><w:left w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/><w:right w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/></w:tblBorders></w:tblPr></w:style>' +
    '</w:styles>'
  );
}

function numberingXml(nums: string[]): string {
  const bullets = ['•', '◦', '▪'];
  const formats = ['decimal', 'lowerLetter', 'lowerRoman'];
  const lvl = (i: number, fmt: string, text: string, font?: string) =>
    `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/>` +
    `<w:pPr><w:ind w:left="${(i + 1) * INDENT}" w:hanging="360"/></w:pPr>${font ? `<w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:hint="default"/></w:rPr>` : ''}</w:lvl>`;
  const levels = (make: (i: number) => string) => Array.from({ length: 9 }, (_, i) => make(i)).join('');
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    `<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${levels((i) => lvl(i, 'bullet', bullets[i % 3], 'Arial'))}</w:abstractNum>` +
    `<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${levels((i) => lvl(i, formats[i % 3], `%${i + 1}.`))}</w:abstractNum>` +
    `<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>${nums.join('')}</w:numbering>`
  );
}

/** The document as a .docx file. */
export async function createDocx(doc: PMNode, options: DocxOptions = {}): Promise<Blob> {
  const bytes = await new DocxWriter(options).build(doc);
  return new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}

/** Raw bytes of the .docx (tests, Node). */
export function createDocxBytes(doc: PMNode, options: DocxOptions = {}): Promise<Uint8Array> {
  return new DocxWriter(options).build(doc);
}
