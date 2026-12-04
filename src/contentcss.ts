// Site styles in the editor: the content area is shown with the stylesheets of the site where the HTML is published
// (Bootstrap, a compiled Tailwind file, the site's own CSS). Every selector is scoped to the editor content, so the rest
// of the page is not affected. The browser parses the CSS (constructable stylesheets), so no CSS parser is bundled.

export interface SiteStyleOptions {
  /** Stylesheet URLs. They are fetched with CORS (same origin or a CDN such as jsDelivr). @import rules are skipped. */
  css?: string | string[];
  /** CSS text, scoped the same way. */
  style?: string;
}

interface Entry {
  className: string;
  ready: Promise<void>;
}

const cache = new Map<string, Entry>();
let counter = 0;

/** Splits a selector list at top-level commas: "a, :is(b, c)" -> ["a", ":is(b, c)"]. */
export function splitSelectors(list: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote = '';
  let current = '';
  for (let i = 0; i < list.length; i++) {
    const ch = list[i];
    if (quote) {
      if (ch === '\\') {
        current += ch + (list[++i] ?? '');
        continue;
      }
      if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    else if (ch === ',' && depth === 0) {
      parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

const ROOT = /^(?::root|:host|html|body)(?![\w-])((?:\[[^\]]*\]|[.:#][\w-]+(?:\([^)]*\))?)*)/i;

/**
 * Scopes a selector list to the element around the editor content. The document roots (:root, html, body, :host)
 * become that element: "body" -> scope, "html body > p" -> "scope > p", "h2, .h2" -> "scope h2, scope .h2".
 */
export function scopeSelector(selectorList: string, scope: string): string {
  return splitSelectors(selectorList)
    .map((selector) => {
      let rest = selector;
      let root = false;
      let suffix = '';
      for (let m = rest.match(ROOT); m; m = rest.match(ROOT)) {
        root = true;
        suffix = m[1] ?? '';
        rest = rest.slice(m[0].length).trimStart();
        // "html > body" -> both are the content element
        const child = rest.replace(/^>\s*/, '');
        if (child !== rest && ROOT.test(child)) rest = child;
      }
      if (!root) return `${scope} ${selector}`;
      // A root with a condition ("html[data-theme=dark]") keeps the condition on the content element
      const head = scope + suffix;
      return rest ? `${head} ${rest}` : head;
    })
    .join(', ');
}

function scopeRules(rules: CSSRuleList, scope: string): void {
  for (const rule of Array.from(rules)) {
    if ('selectorText' in rule && typeof (rule as CSSStyleRule).selectorText === 'string') {
      const style = rule as CSSStyleRule;
      style.selectorText = scopeSelector(style.selectorText, scope);
    } else if ('cssRules' in rule && !('name' in rule && 'appendRule' in rule)) {
      // @media, @supports, @layer, @container: scope the rules inside. @keyframes keeps its frames.
      scopeRules((rule as CSSGroupingRule).cssRules, scope);
    }
  }
}

type RuleParent = CSSStyleSheet | CSSGroupingRule;

/**
 * Moves the rules of @layer blocks up to their parent, in place. Layered rules always lose to the page's unlayered
 * CSS (an admin theme), so Tailwind's prose styles would be overridden; unlayered they win through the scope.
 * Tailwind writes its layers in precedence order (theme, base, components, utilities), so the order is kept.
 */
function flattenLayers(parent: RuleParent): void {
  const hasLayers = typeof CSSLayerBlockRule !== 'undefined';
  for (let i = 0; i < parent.cssRules.length; i++) {
    const rule = parent.cssRules[i];
    if (hasLayers && rule instanceof CSSLayerStatementRule) {
      parent.deleteRule(i--);
    } else if (hasLayers && rule instanceof CSSLayerBlockRule) {
      const texts = Array.from(rule.cssRules, (r) => r.cssText);
      parent.deleteRule(i);
      texts.forEach((text, k) => {
        try {
          parent.insertRule(text, i + k);
        } catch {
          /* a rule the browser cannot re-insert is skipped */
        }
      });
      i--; // the moved rules may hold layers themselves
    } else if (typeof CSSGroupingRule !== 'undefined' && rule instanceof CSSGroupingRule) {
      flattenLayers(rule);
    }
  }
}

export const supportsSiteStyles = (): boolean =>
  typeof CSSStyleSheet !== 'undefined' && 'replaceSync' in CSSStyleSheet.prototype && 'adoptedStyleSheets' in document;

async function build(options: SiteStyleOptions, className: string): Promise<void> {
  const scope = `:where(.${className})`;
  const urls = options.css === undefined ? [] : Array.isArray(options.css) ? options.css : [options.css];
  const sources = await Promise.all(
    urls.map(async (url) => {
      const href = new URL(url, document.baseURI).href;
      try {
        const response = await fetch(href, { credentials: 'same-origin' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return { text: await response.text(), baseURL: href };
      } catch (error) {
        console.warn(`[WDS Editor] contentCss could not be loaded: ${href}`, error);
        return null;
      }
    })
  );
  if (options.style) sources.push({ text: options.style, baseURL: document.baseURI });
  const sheets: CSSStyleSheet[] = [];
  for (const source of sources) {
    if (!source) continue;
    // baseURL keeps relative font and image URLs pointing next to the stylesheet
    const sheet = new CSSStyleSheet({ baseURL: source.baseURL } as CSSStyleSheetInit);
    sheet.replaceSync(source.text.replace(/@import[^;]*;/g, ''));
    flattenLayers(sheet);
    scopeRules(sheet.cssRules, scope);
    sheets.push(sheet);
  }
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, ...sheets];
}

/**
 * Loads (once per set of stylesheets) and returns the class to put on the element around the content.
 * Editors with the same contentCss and contentStyle share the scoped sheets.
 */
export function siteStyles(options: SiteStyleOptions): Entry | null {
  if (!options.css?.length && !options.style) return null;
  if (!supportsSiteStyles()) {
    console.warn('[WDS Editor] contentCss needs constructable stylesheets (all current browsers).');
    return null;
  }
  const key = JSON.stringify([options.css, options.style ?? '']);
  let entry = cache.get(key);
  if (!entry) {
    const className = `wds-site-${++counter}`;
    entry = { className, ready: build(options, className) };
    cache.set(key, entry);
  }
  return entry;
}
