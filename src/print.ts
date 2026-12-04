/**
 * PDF and HTML export. PDF goes through the browser's print dialog ("Save as PDF"): the content is printed from a
 * hidden frame with a clean page layout, so no PDF library is needed and the text stays selectable.
 */

export interface PageOptions {
  title: string;
  html: string;
  lang?: string;
  dir?: 'ltr' | 'rtl';
  /** The site's CSS files (contentCss): used instead of the built-in typography. */
  css?: string[];
  /** Extra CSS text (contentStyle). */
  style?: string;
  /** Class(es) for the content element (contentClass), e.g. "prose". */
  className?: string;
  pageSize?: 'a4' | 'letter';
}

const BASE_CSS = `
*,*::before,*::after{box-sizing:border-box}
html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;background:#fff}
.wds-doc{max-width:800px;margin:0 auto;padding:32px 24px;overflow-wrap:break-word}
.wds-doc img,.wds-doc video,.wds-doc iframe{max-width:100%;height:auto}
.wds-doc table{border-collapse:collapse;width:100%}
.wds-doc td,.wds-doc th{border:1px solid #d1d5db;padding:6px 10px;vertical-align:top}
.wds-doc th{background:#f3f4f6;text-align:start}
.wds-doc pre{white-space:pre-wrap}
.wds-doc tr,.wds-doc img,.wds-doc figure,.wds-doc pre,.wds-doc blockquote{break-inside:avoid}
.wds-doc h1,.wds-doc h2,.wds-doc h3,.wds-doc h4{break-after:avoid}
@media print{.wds-doc{max-width:none;padding:0}}
`;

/** Built-in typography, used when the site's own CSS is not given. */
const TYPE_CSS = `
.wds-doc{font:16px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;color:#111827}
.wds-doc h1{font-size:2em;line-height:1.2;margin:0 0 .6em}
.wds-doc h2{font-size:1.5em;line-height:1.25;margin:1.4em 0 .5em}
.wds-doc h3{font-size:1.25em;margin:1.2em 0 .4em}
.wds-doc h4{font-size:1.05em;margin:1em 0 .4em}
.wds-doc p{margin:0 0 1em}
.wds-doc a{color:#1d4ed8}
.wds-doc blockquote{margin:0 0 1em;padding:.2em 1em;border-inline-start:4px solid #d1d5db;color:#4b5563}
.wds-doc code{font-family:ui-monospace,Consolas,monospace;font-size:.9em;background:#f3f4f6;padding:.1em .3em;border-radius:4px}
.wds-doc pre{background:#f3f4f6;padding:12px 14px;border-radius:6px;font-size:.9em}
.wds-doc pre code{background:none;padding:0}
.wds-doc hr{border:0;border-top:1px solid #d1d5db;margin:1.5em 0}
.wds-doc figure{margin:0 0 1em}
.wds-doc figcaption{font-size:.875em;color:#6b7280;margin-top:.4em}
.wds-doc table{margin:0 0 1em}
.wds-doc td>p:last-child,.wds-doc th>p:last-child{margin-bottom:0}
`;

const esc = (value: string) => value.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** Makes image and link addresses absolute, so a saved HTML file still finds them. */
export function absoluteUrls(html: string, base: string): string {
  const template = document.createElement('template');
  template.innerHTML = html;
  for (const el of template.content.querySelectorAll<HTMLElement>('[src],[href]')) {
    for (const name of ['src', 'href']) {
      const value = el.getAttribute(name);
      if (!value || /^(#|mailto:|tel:|data:|blob:)/i.test(value)) continue;
      try {
        el.setAttribute(name, new URL(value, base).href);
      } catch {
        /* leave it */
      }
    }
  }
  return template.innerHTML;
}

/** Page CSS: base layout, the paper size and the built-in typography (unless the site's CSS is given). */
export function pageCss(options: Pick<PageOptions, 'css' | 'style' | 'pageSize'>): string {
  const size = options.pageSize === 'letter' ? 'letter' : 'A4';
  return `${BASE_CSS}@page{size:${size};margin:18mm 16mm}${options.css?.length ? '' : TYPE_CSS}${options.style ?? ''}`;
}

/** A complete HTML document of the content (for "Download HTML"). */
export function htmlDocument(options: PageOptions): string {
  const links = (options.css ?? []).map((href) => `<link rel="stylesheet" href="${esc(href)}">`).join('\n');
  const cls = ['wds-doc', options.className?.trim()].filter(Boolean).join(' ');
  return (
    `<!DOCTYPE html>\n<html lang="${esc(options.lang || 'en')}"${options.dir === 'rtl' ? ' dir="rtl"' : ''}>\n<head>\n<meta charset="utf-8">\n` +
    `<meta name="viewport" content="width=device-width, initial-scale=1">\n<meta name="generator" content="WDS Editor">\n<title>${esc(options.title)}</title>\n` +
    `${links ? links + '\n' : ''}<style>${pageCss(options)}</style>\n</head>\n<body>\n<article class="${esc(cls)}">\n${options.html}\n</article>\n</body>\n</html>\n`
  );
}

/** Waits until the images are loaded (or failed), at most `timeout` ms. */
function imagesReady(doc: Document, timeout: number): Promise<void> {
  const pending = [...doc.images].filter((img) => !img.complete).map((img) => new Promise<void>((resolve) => {
    img.addEventListener('load', () => resolve(), { once: true });
    img.addEventListener('error', () => resolve(), { once: true });
  }));
  const sheets = [...doc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].map((link) => new Promise<void>((resolve) => {
    if (link.sheet) return resolve();
    link.addEventListener('load', () => resolve(), { once: true });
    link.addEventListener('error', () => resolve(), { once: true });
  }));
  return Promise.race([Promise.all([...pending, ...sheets]).then(() => undefined), new Promise<void>((resolve) => setTimeout(resolve, timeout))]);
}

/**
 * Prints the content from a hidden frame; the print dialog offers "Save as PDF". The CSS goes in through a
 * constructable stylesheet, so pages whose Content-Security-Policy blocks inline styles print it too.
 */
export async function printDocument(options: PageOptions): Promise<void> {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.append(frame);
  const win = frame.contentWindow;
  const doc = frame.contentDocument;
  if (!win || !doc) {
    frame.remove();
    throw new Error('The print frame could not be opened.');
  }
  doc.open();
  doc.write('<!DOCTYPE html><html><head><meta charset="utf-8"><title></title></head><body></body></html>');
  doc.close();
  doc.documentElement.lang = options.lang || 'en';
  if (options.dir === 'rtl') doc.documentElement.dir = 'rtl';
  doc.title = options.title; // Chrome and Edge suggest it as the PDF file name
  const css = pageCss(options);
  const Sheet = (win as unknown as { CSSStyleSheet: typeof CSSStyleSheet }).CSSStyleSheet;
  // The site's CSS is read with fetch like the editor does (contentCss), so a style-src policy that blocks
  // <link> to a CDN does not matter; a <link> is the fallback when it cannot be read
  const sheets: CSSStyleSheet[] = [];
  for (const href of options.css ?? []) {
    const text = await fetch(href, { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.text() : null))
      .catch(() => null);
    try {
      if (text === null) throw new Error('not loaded');
      const sheet = new Sheet({ baseURL: href } as CSSStyleSheetInit);
      sheet.replaceSync(text.replace(/@import[^;]*;/g, ''));
      sheets.push(sheet);
    } catch {
      const link = doc.createElement('link');
      link.rel = 'stylesheet';
      link.href = href;
      doc.head.append(link);
    }
  }
  try {
    const sheet = new Sheet();
    sheet.replaceSync(css);
    doc.adoptedStyleSheets = [...sheets, sheet];
  } catch {
    const style = doc.createElement('style');
    style.textContent = css;
    doc.head.append(style);
  }
  const article = doc.createElement('article');
  article.className = ['wds-doc', options.className?.trim()].filter(Boolean).join(' ');
  article.innerHTML = options.html; // the editor's own serialized output
  doc.body.append(article);

  await imagesReady(doc, 8000);
  let removed = false;
  const remove = () => {
    if (removed) return;
    removed = true;
    frame.remove();
  };
  win.addEventListener('afterprint', () => setTimeout(remove, 100), { once: true });
  win.focus();
  win.print();
  // Safari and some mobile browsers do not send afterprint
  setTimeout(remove, 60_000);
}

/** Saves a Blob as a file through a temporary link. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** File name from a title: keeps letters of every language, digits and dashes. */
export function fileName(title: string, extension: string): string {
  const base = title
    .normalize('NFKC')
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 80)
    .replace(/^[.-]+|[.-]+$/g, '');
  return `${base || 'document'}.${extension}`;
}
