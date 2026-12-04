import type { Messages } from './i18n';
import { format } from './i18n';

export interface AutosaveOptions {
  /** Storage key; use one per document (e.g. "post-42"). Default: page path + element id or name. */
  key?: string;
  /** Milliseconds to wait after the last change before saving. Default 1000. */
  delay?: number;
  /** Drafts older than this many days are ignored and removed. Default 7. */
  expires?: number;
}

interface Draft {
  html: string;
  time: number;
}

const PREFIX = 'wds-editor:draft:';

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null; // blocked by privacy settings
  }
}

/**
 * Keeps a draft of the content in localStorage. When the page is opened again with a different content,
 * a bar offers to restore or discard the draft. Submitting the form removes it.
 */
export class Autosave {
  readonly key: string;
  private readonly delay: number;
  private readonly expires: number;
  private timer = 0;
  private pending: string | null = null;
  private bar: HTMLElement | null = null;
  private readonly onPageHide = () => this.flush();

  constructor(
    options: AutosaveOptions,
    fallbackKey: string,
    private readonly host: HTMLElement,
    private readonly before: HTMLElement,
    private readonly t: Messages,
    private readonly restore: (html: string) => void
  ) {
    this.key = PREFIX + (options.key ?? fallbackKey);
    this.delay = options.delay ?? 1000;
    this.expires = options.expires ?? 7;
    window.addEventListener('pagehide', this.onPageHide);
  }

  /** Shows the restore bar when a saved draft differs from the content the editor started with. */
  check(currentHtml: string): void {
    const draft = this.read();
    if (!draft || draft.html === currentHtml) return;
    const bar = (this.bar = document.createElement('div'));
    bar.className = 'wds-draft';
    bar.setAttribute('role', 'status');
    const text = document.createElement('span');
    const time = new Date(draft.time).toLocaleString(this.host.lang || undefined, { dateStyle: 'short', timeStyle: 'short' });
    text.textContent = format(this.t.draftFound, { time });
    const restore = document.createElement('button');
    restore.type = 'button';
    restore.className = 'wds-button wds-button-primary';
    restore.textContent = this.t.draftRestore;
    const discard = document.createElement('button');
    discard.type = 'button';
    discard.className = 'wds-button';
    discard.textContent = this.t.draftDiscard;
    restore.addEventListener('click', () => {
      this.hideBar();
      this.restore(draft.html);
    });
    discard.addEventListener('click', () => {
      this.hideBar();
      this.clear();
    });
    bar.append(text, restore, discard);
    this.host.insertBefore(bar, this.before);
  }

  /** Called on every content change. While the restore bar is open the old draft is kept. */
  schedule(html: string): void {
    if (this.bar) return;
    this.pending = html;
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.flush(), this.delay);
  }

  flush(): void {
    window.clearTimeout(this.timer);
    if (this.pending === null) return;
    const html = this.pending;
    this.pending = null;
    try {
      if (html) storage()?.setItem(this.key, JSON.stringify({ html, time: Date.now() } satisfies Draft));
      else storage()?.removeItem(this.key);
    } catch {
      // storage full or unavailable: autosave is best effort
    }
  }

  /** Removes the draft (after the content was saved on the server). */
  clear(): void {
    window.clearTimeout(this.timer);
    this.pending = null;
    try {
      storage()?.removeItem(this.key);
    } catch {
      /* ignore */
    }
  }

  destroy(): void {
    this.flush();
    this.hideBar();
    window.removeEventListener('pagehide', this.onPageHide);
  }

  private hideBar(): void {
    this.bar?.remove();
    this.bar = null;
  }

  private read(): Draft | null {
    try {
      const raw = storage()?.getItem(this.key);
      if (!raw) return null;
      const draft = JSON.parse(raw) as Draft;
      if (typeof draft?.html !== 'string' || typeof draft.time !== 'number') return null;
      if (Date.now() - draft.time > this.expires * 86_400_000) {
        storage()?.removeItem(this.key);
        return null;
      }
      return draft;
    } catch {
      return null;
    }
  }
}
