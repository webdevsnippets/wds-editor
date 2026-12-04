import { describe, it, expect, afterEach, vi } from 'vitest';
import { WDSEditor } from '../src/editor';
import { parseHtml } from '../src/html';
import { createDocxBytes, imageSize, imageType, xmlText, type DocxImage } from '../src/docx';
import { createZip, crc32, readStoredZip } from '../src/zip';
import { htmlDocument, fileName, absoluteUrls } from '../src/print';
import { TOOLBAR_PRESETS } from '../src/toolbar';

const decoder = new TextDecoder();

/** A 2x1 PNG (red, blue). */
const PNG = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAEElEQVR4nGP4z8DAwMDAAAAZ/wP/4eBpVQAAAABJRU5ErkJggg=='),
  (c) => c.charCodeAt(0)
);

async function docx(html: string, loadImage?: (src: string) => Promise<DocxImage | null>) {
  const bytes = await createDocxBytes(parseHtml(html), { compress: false, baseUrl: 'https://example.com/blog/', loadImage: loadImage ?? (async () => null), title: 'Test' });
  const files = readStoredZip(bytes);
  const text = (name: string) => decoder.decode(files[name]);
  return { files, text, body: text('word/document.xml') };
}

/** Every XML part must parse. */
function wellFormed(xml: string): boolean {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  return !doc.querySelector('parsererror');
}

const editors: WDSEditor[] = [];
afterEach(() => {
  editors.splice(0).forEach((e) => e.destroy());
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('zip', () => {
  it('computes CRC-32 and reads stored files back', async () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    const zip = await createZip([{ name: 'a.txt', data: 'hello' }, { name: 'ç/ü.xml', data: '<x/>' }], false);
    const files = readStoredZip(zip);
    expect(decoder.decode(files['a.txt'])).toBe('hello');
    expect(decoder.decode(files['ç/ü.xml'])).toBe('<x/>');
  });
});

describe('docx', () => {
  it('has every part of a Word package, all well formed', async () => {
    const { files, text } = await docx('<h1>Title</h1><p>Hello</p>');
    for (const name of ['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/styles.xml', 'word/numbering.xml', 'word/settings.xml', 'word/_rels/document.xml.rels', 'docProps/core.xml', 'docProps/app.xml']) {
      expect(files[name], name).toBeDefined();
      expect(wellFormed(text(name)), name).toBe(true);
    }
    expect(text('docProps/core.xml')).toContain('<dc:title>Test</dc:title>');
  });

  it('writes headings, alignment, line spacing and inline formatting', async () => {
    const { body } = await docx(
      '<h2 style="text-align: center">Plan &amp; "notes"</h2><p style="line-height: 1.5"><strong>B</strong> <em>I</em> <u>U</u> <s>S</s> <sub>2</sub> <sup>3</sup> <code>x</code> ' +
        '<span style="color: #ff0000">red</span> <mark style="background-color: #00ff00">hi</mark> <span style="font-family: Georgia, serif">G</span> <span style="font-size: 18px">big</span></p>'
    );
    expect(body).toContain('<w:pStyle w:val="Heading2"/>');
    expect(body).toContain('<w:jc w:val="center"/>');
    expect(body).toContain('Plan &amp; &quot;notes&quot;');
    expect(body).toContain('<w:spacing w:line="360" w:lineRule="auto"/>');
    for (const part of ['<w:b/>', '<w:i/>', '<w:u w:val="single"/>', '<w:strike/>', '<w:vertAlign w:val="subscript"/>', '<w:vertAlign w:val="superscript"/>', '<w:rStyle w:val="CodeChar"/>', '<w:color w:val="FF0000"/>', 'w:fill="00FF00"', 'w:ascii="Georgia"', '<w:sz w:val="27"/>']) {
      expect(body, part).toContain(part);
    }
    expect(wellFormed(body)).toBe(true);
  });

  it('turns links into hyperlinks with absolute addresses', async () => {
    const { body, text } = await docx('<p>See <a href="/docs">the <strong>docs</strong></a> and <a href="https://x.dev">x</a>.</p>');
    const rels = text('word/_rels/document.xml.rels');
    expect(rels).toContain('Target="https://example.com/docs" TargetMode="External"');
    expect(rels).toContain('Target="https://x.dev/"');
    // one hyperlink around both runs of the first link
    expect(body.match(/<w:hyperlink /g)).toHaveLength(2);
    expect(body).toMatch(/<w:hyperlink r:id="rId\d+" w:history="1"><w:r><w:rPr><w:rStyle w:val="Hyperlink"\/><\/w:rPr><w:t xml:space="preserve">the <\/w:t><\/w:r><w:r>/);
  });

  it('numbers lists, restarts ordered lists and nests levels', async () => {
    const { body, text } = await docx('<ul><li><p>a</p><ul><li><p>a1</p></li></ul></li></ul><ol start="3"><li><p>one</p></li></ol><ol><li><p>again</p></li></ol>');
    expect(body).toContain('<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>');
    expect(body).toContain('<w:numPr><w:ilvl w:val="1"/><w:numId w:val="1"/></w:numPr>');
    expect(body).toContain('<w:numId w:val="2"/>');
    expect(body).toContain('<w:numId w:val="3"/>');
    const numbering = text('word/numbering.xml');
    expect(numbering).toContain('<w:num w:numId="2"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="3"/>');
    expect(numbering).toContain('<w:num w:numId="3"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/>');
    expect(wellFormed(numbering)).toBe(true);
  });

  it('writes checklists, quotes, code blocks and rules', async () => {
    const { body } = await docx(
      '<ul data-type="taskList"><li data-checked="true"><p>done</p></li><li data-checked="false"><p>todo</p></li></ul>' +
        '<blockquote><p>quoted</p></blockquote><pre><code>line 1\n\tline 2</code></pre><hr>'
    );
    expect(body).toContain('☒ ');
    expect(body).toContain('☐ ');
    expect(body).toContain('<w:pStyle w:val="Quote"/>');
    expect(body.match(/<w:pStyle w:val="Code"\/>/g)).toHaveLength(2);
    expect(body).toContain('<w:tab/><w:t xml:space="preserve">line 2</w:t>');
    expect(body).toContain('<w:pBdr><w:bottom');
  });

  it('writes tables with header rows, column widths and merged cells', async () => {
    const { body } = await docx(
      '<table><tr><th>A</th><th>B</th><th>C</th></tr>' +
        '<tr><td colspan="2"><p>wide</p></td><td rowspan="2"><p>tall</p></td></tr>' +
        '<tr><td><p>1</p></td><td><p>2</p></td></tr></table>'
    );
    expect(body).toContain('<w:tblHeader/>');
    expect(body.match(/<w:gridCol /g)).toHaveLength(3);
    expect(body).toContain('<w:gridSpan w:val="2"/>');
    expect(body).toContain('<w:vMerge w:val="restart"/>');
    expect(body).toContain('<w:vMerge/>');
    // every row has 3 grid columns' worth of cells: the covered cell sits at the end of the last row
    const rows = body.split('<w:tr>').slice(1);
    expect(rows[2].match(/<w:tc>/g)).toHaveLength(3);
    expect(wellFormed(body)).toBe(true);
  });

  it('embeds images (scaled to the page) and keeps alt text when an image cannot be loaded', async () => {
    const load = vi.fn(async (src: string) => (src.endsWith('ok.png') ? { data: PNG, type: 'png' as const } : null));
    const { body, files, text } = await docx('<p><img src="ok.png" alt="Logo" width="2000"></p><figure><img src="missing.png" alt="Chart"><figcaption>Sales</figcaption></figure>', load);
    expect(load).toHaveBeenCalledWith('https://example.com/blog/ok.png');
    expect(files['word/media/image1.png']).toEqual(PNG);
    expect(text('[Content_Types].xml')).toContain('Extension="png"');
    expect(text('word/_rels/document.xml.rels')).toContain('Target="media/image1.png"');
    // 2000px is wider than an A4 page: 6.27in = 5731510 EMU
    expect(body).toMatch(/<wp:extent cx="573151\d" cy="286575\d"\/>/);
    expect(body).toContain('descr="Logo"');
    expect(body).toContain('[Chart]');
    expect(body).toContain('<w:pStyle w:val="Caption"/>');
  });

  it('reads image sizes and types', () => {
    expect(imageType(PNG)).toBe('png');
    expect(imageSize(PNG, 'png')).toEqual({ width: 2, height: 1 });
    const gif = Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 5, 0, 7, 0]);
    expect(imageSize(gif, 'gif')).toEqual({ width: 5, height: 7 });
  });

  it('cleans text for XML and makes RTL documents', async () => {
    expect(xmlText('a\u0001b<c>')).toBe('ab&lt;c&gt;');
    const bytes = await createDocxBytes(parseHtml('<p>مرحبا</p>'), { compress: false, rtl: true, pageSize: 'letter' });
    const files = readStoredZip(bytes);
    expect(decoder.decode(files['word/styles.xml'])).toContain('<w:bidi/>');
    expect(decoder.decode(files['word/document.xml'])).toContain('<w:pgSz w:w="12240" w:h="15840"/>');
  });

  it('turns videos into links', async () => {
    const { body, text } = await docx('<iframe src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=30" title="Demo"></iframe>');
    expect(text('word/_rels/document.xml.rels')).toContain('https://www.youtube.com/watch?v=dQw4w9WgXcQ&amp;t=30s');
    expect(body).toContain('Demo');
  });
});

describe('html and print helpers', () => {
  it('builds a standalone page with absolute addresses', () => {
    const html = absoluteUrls('<p><img src="/a.png"><a href="#top">t</a><a href="docs">d</a></p>', 'https://example.com/blog/post');
    expect(html).toContain('src="https://example.com/a.png"');
    expect(html).toContain('href="#top"');
    expect(html).toContain('href="https://example.com/blog/docs"');
    const page = htmlDocument({ title: 'A <b>', html: '<p>x</p>', lang: 'tr', dir: 'rtl', css: ['https://cdn/x.css'], className: 'prose' });
    expect(page).toMatch(/^<!DOCTYPE html>/);
    expect(page).toContain('<title>A &#60;b&#62;</title>');
    expect(page).toContain('lang="tr" dir="rtl"');
    expect(page).toContain('<link rel="stylesheet" href="https://cdn/x.css">');
    expect(page).toContain('class="wds-doc prose"');
    expect(page).not.toContain('font:16px'); // the site's CSS replaces the built-in typography
  });

  it('makes safe file names', () => {
    expect(fileName('Plan: Q1 / 2027?', 'docx')).toBe('Plan-Q1-2027.docx');
    expect(fileName('Çalışma Raporu', 'pdf')).toBe('Çalışma-Raporu.pdf');
    expect(fileName('  ', 'html')).toBe('document.html');
  });
});

describe('editor export', () => {
  function make(options: Record<string, unknown> = {}) {
    const host = document.createElement('div');
    document.body.append(host);
    const editor = WDSEditor.init({ selector: host, content: '<h2>Weekly report</h2><p>Text</p>', ...options });
    editors.push(editor);
    return editor;
  }

  it('has an export button in the standard and advanced toolbars', () => {
    expect(TOOLBAR_PRESETS.standard).toContain('export');
    expect(TOOLBAR_PRESETS.advanced).toContain('export');
    expect(TOOLBAR_PRESETS.basic).not.toContain('export');
    const editor = make();
    expect(editor.root.querySelector(':scope > .wds-toolbar [data-item="export"]')).not.toBeNull();
  });

  it('uses the first heading or the title option', () => {
    expect(make().getDocumentTitle()).toBe('Weekly report');
    expect(make({ export: { title: 'Custom' } }).getDocumentTitle()).toBe('Custom');
    expect(make({ content: '<p>no heading</p>' }).getDocumentTitle()).toBe('Document');
  });

  it('exports a Word blob and an HTML page', async () => {
    const editor = make({ export: { loadImage: async () => null } });
    const blob = await editor.exportDocx();
    expect(blob.type).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    expect(blob.size).toBeGreaterThan(1000);
    const page = editor.getHtmlDocument();
    expect(page).toContain('<title>Weekly report</title>');
    expect(page).toContain('<h2>Weekly report</h2>');
  });

  it('downloads files and sends the export event', async () => {
    const editor = make({ export: { loadImage: async () => null } });
    const clicks: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicks.push(this.download);
    });
    URL.createObjectURL ??= () => 'blob:x';
    URL.revokeObjectURL ??= () => undefined;
    const events: unknown[] = [];
    editor.on('export', (_e, detail) => events.push(detail));
    await editor.downloadDocx();
    editor.downloadHtml('page.html');
    expect(clicks).toEqual(['Weekly-report.docx', 'page.html']);
    expect(events).toEqual([{ format: 'docx', filename: 'Weekly-report.docx' }, { format: 'html', filename: 'page.html' }]);
  });
});
