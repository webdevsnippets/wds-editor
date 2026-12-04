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

/** Removes Microsoft Word / Google Docs clipboard noise before ProseMirror parses pasted HTML. */
export function cleanPastedHtml(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\/?o:p[^>]*>/gi, '')
    .replace(/<\/?(w|m|v):[^>]*>/gi, '')
    .replace(/<xml[\s\S]*?<\/xml>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<meta[^>]*>/gi, '')
    .replace(/<link[^>]*>/gi, '');
}
