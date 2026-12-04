// Snippet library: ready content blocks from webdevsnippets.com (or your own endpoint), written with framework
// classes only (Bootstrap 5, Bootstrap 6 or Tailwind), so their text stays editable in the editor.

export type SnippetFramework = 'bootstrap5' | 'bootstrap6' | 'tailwind';

export interface SnippetOptions {
  /** Which block pack to show. Default "bootstrap5". */
  framework?: SnippetFramework;
  /** JSON endpoint returning { blocks: [{ id, title, group, html, thumb? }] }. Default: the webdevsnippets.com API. */
  url?: string;
  /**
   * Loads the framework CSS into the content area (scoped, like contentCss) so blocks look as they will on the site.
   * Default true; ignored when contentCss is set (your site's CSS is used instead).
   */
  loadCss?: boolean;
}

export interface SnippetBlock {
  id: string;
  title: string;
  group: string;
  html: string;
  thumb?: string;
}

export interface NormalizedSnippetOptions {
  framework: SnippetFramework;
  url: string;
  css: string | null;
}

const API = 'https://webdevsnippets.com/api/editor/blocks';

export const FRAMEWORK_CSS: Record<SnippetFramework, string> = {
  bootstrap5: 'https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css',
  bootstrap6: 'https://cdn.jsdelivr.net/npm/bootstrap@6.0.0-alpha.1/dist/css/bootstrap.min.css',
  // Tailwind needs a build: the site serves the compiled CSS of every class the blocks use
  tailwind: 'https://webdevsnippets.com/api/editor/tailwind.css'
};

const FRAMEWORKS: SnippetFramework[] = ['bootstrap5', 'bootstrap6', 'tailwind'];

export function normalizeSnippetOptions(value: boolean | SnippetOptions | undefined): NormalizedSnippetOptions | null {
  if (!value) return null;
  const options = value === true ? {} : value;
  let framework = options.framework ?? 'bootstrap5';
  if (!FRAMEWORKS.includes(framework)) {
    console.warn(`[WDS Editor] Unknown snippets framework "${String(framework)}", using bootstrap5.`);
    framework = 'bootstrap5';
  }
  return {
    framework,
    url: options.url ?? `${API}?framework=${framework}`,
    css: options.loadCss === false ? null : FRAMEWORK_CSS[framework]
  };
}

const cache = new Map<string, Promise<SnippetBlock[]>>();

const text = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : '');

/** Loads the block list once per URL; a failed request is retried next time. */
export function loadSnippets(url: string): Promise<SnippetBlock[]> {
  let request = cache.get(url);
  if (!request) {
    request = fetch(url, { credentials: 'omit' })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      })
      .then((data: unknown) => {
        const list = Array.isArray(data) ? data : (data as { blocks?: unknown })?.blocks;
        if (!Array.isArray(list)) throw new Error('No blocks in the response');
        return list
          .map((item: Record<string, unknown>, index): SnippetBlock => ({
            id: text(item?.id ?? item?.slug, 200) || String(index),
            title: text(item?.title, 200),
            group: text(item?.group, 60).toLowerCase() || 'layout',
            html: text(item?.html, 200_000),
            thumb: /^https?:\/\//i.test(text(item?.thumb, 2000)) ? text(item?.thumb, 2000) : undefined
          }))
          .filter((block) => block.title && block.html);
      });
    request.catch(() => cache.delete(url));
    cache.set(url, request);
  }
  return request;
}

/** Blocks whose title or group contains every word of the query. */
export function filterSnippets(blocks: SnippetBlock[], query: string, group: string | null): SnippetBlock[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return blocks.filter(
    (block) =>
      (!group || block.group === group) && words.every((w) => block.title.toLowerCase().includes(w) || block.group.includes(w))
  );
}
