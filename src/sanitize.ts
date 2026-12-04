/**
 * URL and pasted-HTML hygiene. The ProseMirror schema already drops every tag and attribute
 * it does not know (scripts, event handlers, iframes, inline styles), so this file only has
 * to deal with dangerous URL schemes and with the noise office suites put on the clipboard.
 */

const SAFE_SCHEME = /^(https?:|mailto:|tel:)/i;
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/** Returns the URL if it is safe to put in href/src, otherwise null. Relative URLs and anchors are allowed. */
export function safeUrl(value: string | null | undefined): string | null {
  if (value == null) return null;
  // Browsers ignore control characters and whitespace inside the scheme ("java\nscript:")
  const url = value.trim();
  if (!url) return null;
  const compact = url.replace(/[\u0000- \u007f-\u009f]/g, '');
  if (HAS_SCHEME.test(compact) && !SAFE_SCHEME.test(compact)) return null;
  return url;
}

/**
 * Image sources: safe URLs plus blob: URLs of this page (previews from a custom upload function).
 * A blob: URL only works in the browser that created it, so it can never point a reader at foreign content.
 */
export function safeImageSrc(value: string | null | undefined): string | null {
  const url = value?.trim() ?? '';
  return /^blob:https?:\/\/[^\s"'<>]+$/i.test(url) ? url : safeUrl(url);
}

/** Makes a user-typed link usable: "example.com" -> "https://example.com", "a@b.com" -> "mailto:a@b.com". */
export function normalizeLinkInput(value: string): string | null {
  const url = value.trim();
  if (!url) return null;
  if (/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(url)) return `mailto:${url}`;
  if (!HAS_SCHEME.test(url) && !/^[/#?.]/.test(url) && /^[\w-]+(\.[\w-]+)+/.test(url)) return `https://${url}`;
  return safeUrl(url);
}

/**
 * Cleans pasted HTML before ProseMirror parses it:
 *  - removes Microsoft Office / Google Docs clipboard noise (comments, XML, style blocks, o:p tags),
 *  - turns Word's list paragraphs (mso-list) into real nested <ul> / <ol> lists,
 *  - drops fonts, font sizes, line heights, classes and layout wrappers of the source document, so pasted text
 *    takes the site's typography.
 *    Content copied from a WDS Editor (or another ProseMirror editor) keeps them.
 */
export function cleanPastedHtml(html: string): string {
  const stripped = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\/?o:p[^>]*>/gi, '')
    .replace(/<\/?(w|m|v):[^>]*>/gi, '')
    .replace(/<xml[\s\S]*?<\/xml>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<meta[^>]*>/gi, '')
    .replace(/<link[^>]*>/gi, '');
  if (typeof window === 'undefined' || !/<[a-z]/i.test(stripped)) return stripped;
  const fromEditor = /data-pm-slice/.test(stripped);
  const doc = new window.DOMParser().parseFromString(`<!doctype html><body>${stripped}`, 'text/html');
  const body = doc.body;
  if (/mso-list/i.test(stripped)) convertWordLists(body);
  if (!fromEditor) {
    body.querySelectorAll<HTMLElement>('[style]').forEach((el) => {
      el.style.removeProperty('font-family');
      el.style.removeProperty('font-size');
      el.style.removeProperty('line-height');
      if (!el.getAttribute('style')?.trim()) el.removeAttribute('style');
    });
    // Classes and layout wrappers of other sites mean nothing here; content blocks copied inside the editor keep them
    body.querySelectorAll('[class]').forEach((el) => el.removeAttribute('class'));
    body.querySelectorAll('section, article, header, footer, aside').forEach((el) => el.replaceWith(...el.childNodes));
    body.querySelectorAll('font[face], font[size]').forEach((el) => {
      el.removeAttribute('face');
      el.removeAttribute('size');
    });
  }
  return body.innerHTML;
}

/** Level of a Word list paragraph ("mso-list: l0 level2 lfo1" -> 2), or 0 for other paragraphs. */
function wordListLevel(el: Element): number {
  const style = el.getAttribute('style') ?? '';
  const match = /mso-list:\s*l\d+\s+level(\d+)/i.exec(style);
  return el.tagName === 'P' && match ? Number(match[1]) : 0;
}

/**
 * Word puts lists on the clipboard as paragraphs with "mso-list" styles and the bullet or number as text
 * (in a span with mso-list:Ignore). Runs of such paragraphs become nested <ul> / <ol> elements.
 */
function convertWordLists(body: HTMLElement): void {
  const doc = body.ownerDocument;
  const paragraphs = [...body.querySelectorAll('p')].filter((p) => wordListLevel(p) > 0);
  const done = new Set<Element>();
  for (const first of paragraphs) {
    if (done.has(first)) continue;
    // A run: this paragraph and the list paragraphs that directly follow it
    const run: Element[] = [];
    for (let el: Element | null = first; el && wordListLevel(el) > 0; el = el.nextElementSibling) run.push(el);
    const stack: Array<{ list: HTMLElement; level: number }> = [];
    let root: HTMLElement | null = null;
    for (const p of run) {
      done.add(p);
      const level = wordListLevel(p);
      const marker = p.querySelector('[style*="mso-list" i]');
      const markerText = (marker?.textContent ?? '').replace(/ /g, ' ').trim();
      marker?.remove();
      const ordered = /^(\(?[0-9a-z]{1,4}[.)]|[ivxlcdm]+[.)])$/i.test(markerText);
      while (stack.length && stack[stack.length - 1].level > level) stack.pop();
      let current = stack[stack.length - 1];
      if (!current || current.level < level) {
        const list = doc.createElement(ordered ? 'ol' : 'ul');
        if (current) {
          const lastItem = current.list.lastElementChild ?? current.list.appendChild(doc.createElement('li'));
          lastItem.append(list);
        } else root = list;
        current = { list, level };
        stack.push(current);
      }
      const item = doc.createElement('li');
      const text = doc.createElement('p');
      text.innerHTML = p.innerHTML.replace(/^(\s|&nbsp;)+/, '');
      item.append(text);
      current.list.append(item);
    }
    if (root) run[0].before(root);
    run.forEach((p) => p.remove());
  }
}
