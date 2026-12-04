import type { NodeSpec, DOMOutputSpec, Node as PMNode } from 'prosemirror-model';
import type { EditorView, NodeView } from 'prosemirror-view';

/**
 * Video embeds: only YouTube (privacy-enhanced youtube-nocookie.com) and Vimeo players are accepted.
 * Any other <iframe> is dropped by the schema, so pasted or loaded HTML cannot embed other pages.
 */

const YT_ID = /^[\w-]{11}$/;
const DEFAULT_WIDTH = 560;

function seconds(value: string | null): number {
  if (!value) return 0;
  if (/^\d+$/.test(value)) return +value;
  const m = value.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  return m ? (+(m[1] ?? 0)) * 3600 + (+(m[2] ?? 0)) * 60 + +(m[3] ?? 0) : 0;
}

/**
 * Turns a YouTube or Vimeo address (watch page, short link, Shorts, embed URL or a pasted <iframe> code)
 * into the player URL, or returns null.
 */
export function videoEmbedUrl(input: string | null | undefined): string | null {
  if (!input) return null;
  let value = input.trim();
  const iframe = value.match(/<iframe[^>]*\ssrc=["']([^"']+)["']/i);
  if (iframe) value = iframe[1];
  if (value.startsWith('//')) value = `https:${value}`;
  if (!/^https?:\/\//i.test(value)) value = `https://${value}`;
  let url: URL;
  try {
    url = new URL(value.replace(/&amp;/g, '&'));
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www|m|music)\./, '');
  const parts = url.pathname.split('/').filter(Boolean);

  if (host === 'youtube.com' || host === 'youtube-nocookie.com' || host === 'youtu.be') {
    let id: string | null = null;
    if (host === 'youtu.be') id = parts[0] ?? null;
    else if (parts[0] === 'watch') id = url.searchParams.get('v');
    else if (['embed', 'shorts', 'live', 'v'].includes(parts[0])) id = parts[1] ?? null;
    if (!id || !YT_ID.test(id)) return null;
    const start = seconds(url.searchParams.get('start') ?? url.searchParams.get('t'));
    return `https://www.youtube-nocookie.com/embed/${id}${start ? `?start=${start}` : ''}`;
  }

  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    // vimeo.com/123, vimeo.com/123/abcdef (unlisted), vimeo.com/channels/x/123, player.vimeo.com/video/123?h=abcdef
    const index = parts.findIndex((p) => /^\d+$/.test(p));
    if (index < 0) return null;
    const id = parts[index];
    const hash = url.searchParams.get('h') ?? (host === 'vimeo.com' && /^[\da-f]+$/i.test(parts[index + 1] ?? '') ? parts[index + 1] : null);
    return `https://player.vimeo.com/video/${id}${hash ? `?h=${hash}` : ''}`;
  }
  return null;
}

const readWidth = (el: HTMLElement): number | null => {
  const max = parseInt(el.style.maxWidth, 10);
  const attr = parseInt(el.getAttribute('width') ?? '', 10);
  const width = max > 0 ? max : attr;
  return width > 0 && width <= 4000 ? width : null;
};

export function videoDomAttrs(attrs: Record<string, unknown>): Record<string, string> {
  const width = (attrs.width as number | null) ?? DEFAULT_WIDTH;
  return {
    src: attrs.src as string,
    title: (attrs.title as string) || 'Video',
    width: String(width),
    height: String(Math.round((width * 9) / 16)),
    style: `width: 100%; max-width: ${width}px; height: auto; aspect-ratio: 16 / 9; border: 0`,
    allow: 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share',
    referrerpolicy: 'strict-origin-when-cross-origin',
    loading: 'lazy',
    allowfullscreen: 'true'
  };
}

export const videoNode: NodeSpec = {
  group: 'block',
  atom: true,
  draggable: true,
  attrs: { src: {}, title: { default: '' }, width: { default: null } },
  parseDOM: [
    {
      tag: 'iframe[src]',
      getAttrs: (dom) => {
        const el = dom as HTMLElement;
        const src = videoEmbedUrl(el.getAttribute('src'));
        if (!src) return false;
        const title = el.getAttribute('title') ?? '';
        return { src, title: title === 'Video' ? '' : title, width: readWidth(el) };
      }
    }
  ],
  toDOM: (node): DOMOutputSpec => ['iframe', videoDomAttrs(node.attrs)]
};

/** In the editor the player is shown but not clickable, so a click selects the video (drag, delete, edit). */
export class VideoView implements NodeView {
  dom: HTMLElement;
  private iframe: HTMLIFrameElement;

  constructor(node: PMNode, private onEdit: () => void, _view?: EditorView) {
    this.dom = document.createElement('div');
    this.dom.className = 'wds-video';
    this.dom.contentEditable = 'false';
    this.iframe = document.createElement('iframe');
    this.dom.append(this.iframe);
    this.dom.addEventListener('dblclick', () => this.onEdit());
    this.render(node);
  }

  private render(node: PMNode): void {
    const attrs = videoDomAttrs(node.attrs);
    for (const [name, value] of Object.entries(attrs)) {
      if (this.iframe.getAttribute(name) !== value) this.iframe.setAttribute(name, value);
    }
    this.iframe.tabIndex = -1;
    this.dom.style.maxWidth = `${(node.attrs.width as number | null) ?? DEFAULT_WIDTH}px`;
  }

  update(node: PMNode): boolean {
    if (node.type.name !== 'video') return false;
    this.render(node);
    return true;
  }

  stopEvent(): boolean {
    return false;
  }

  ignoreMutation(): boolean {
    return true;
  }
}
