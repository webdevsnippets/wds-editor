import { icons } from './icons';
import { filterSnippets, loadSnippets, type SnippetBlock } from '../snippets';
import type { Messages } from '../i18n';

const GROUP_ORDER = ['callouts', 'cards', 'buttons', 'features', 'pricing', 'testimonials', 'cta', 'faq', 'stats', 'team', 'media', 'layout'];

export function groupLabel(group: string, t: Messages): string {
  const key = `sg${group.charAt(0).toUpperCase()}${group.slice(1)}` as keyof Messages;
  return (t[key] as string | undefined) ?? group.charAt(0).toUpperCase() + group.slice(1).replace(/[-_]/g, ' ');
}

/** Dialog with search, group chips and a grid of block thumbnails; a click inserts the block. */
export function openSnippetPicker(
  host: HTMLElement,
  url: string,
  t: Messages,
  onInsert: (block: SnippetBlock) => void,
  onClose: () => void
): () => void {
  const dialog = document.createElement('dialog');
  dialog.className = 'wds-dialog wds-snippets';
  dialog.setAttribute('aria-label', t.snippets);

  const header = document.createElement('div');
  header.className = 'wds-dialog-header';
  const title = document.createElement('h2');
  title.textContent = t.snippets;
  const closeButton = document.createElement('button');
  closeButton.type = 'button';
  closeButton.className = 'wds-icon-button';
  closeButton.setAttribute('aria-label', t.close);
  closeButton.innerHTML = icons.close;
  header.append(title, closeButton);

  const tools = document.createElement('div');
  tools.className = 'wds-snippets-tools';
  const search = document.createElement('input');
  search.type = 'search';
  search.className = 'wds-input';
  search.placeholder = t.snippetsSearch;
  search.setAttribute('aria-label', t.snippetsSearch);
  const chips = document.createElement('div');
  chips.className = 'wds-snippets-groups';
  chips.setAttribute('role', 'group');
  tools.append(search, chips);

  const grid = document.createElement('div');
  grid.className = 'wds-snippets-grid';
  grid.setAttribute('aria-live', 'polite');
  const status = document.createElement('p');
  status.className = 'wds-snippets-status';
  status.textContent = t.snippetsLoading;
  grid.append(status);

  const footer = document.createElement('div');
  footer.className = 'wds-dialog-footer wds-snippets-footer';
  const source = document.createElement('a');
  source.href = 'https://webdevsnippets.com/wds-editor';
  source.target = '_blank';
  source.rel = 'noopener';
  source.textContent = t.snippetsSource;
  footer.append(source);

  dialog.append(header, tools, grid, footer);
  host.append(dialog);

  let blocks: SnippetBlock[] = [];
  let group: string | null = null;
  let closed = false;

  const render = () => {
    const list = filterSnippets(blocks, search.value, group);
    grid.replaceChildren();
    if (!list.length) {
      status.textContent = t.snippetsEmpty;
      grid.append(status);
      return;
    }
    for (const block of list) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'wds-snippet';
      card.title = block.title;
      const frame = document.createElement('span');
      frame.className = 'wds-snippet-thumb';
      if (block.thumb) {
        const img = document.createElement('img');
        img.src = block.thumb;
        img.alt = '';
        img.loading = 'lazy';
        img.decoding = 'async';
        frame.append(img);
      }
      const name = document.createElement('span');
      name.className = 'wds-snippet-title';
      name.textContent = block.title;
      card.append(frame, name);
      card.addEventListener('click', () => {
        close();
        onInsert(block);
      });
      grid.append(card);
    }
  };

  const renderChips = () => {
    const present = new Set(blocks.map((b) => b.group));
    const groups = [...GROUP_ORDER.filter((g) => present.has(g)), ...[...present].filter((g) => !GROUP_ORDER.includes(g)).sort()];
    chips.replaceChildren();
    const chip = (value: string | null, label: string) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'wds-chip';
      button.textContent = label;
      button.setAttribute('aria-pressed', String(group === value));
      button.addEventListener('click', () => {
        group = value;
        chips.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
        render();
      });
      chips.append(button);
    };
    chip(null, t.snippetsAll);
    groups.forEach((g) => chip(g, groupLabel(g, t)));
  };

  search.addEventListener('input', render);
  // Arrow keys move between cards
  grid.addEventListener('keydown', (event) => {
    const cards = [...grid.querySelectorAll<HTMLButtonElement>('.wds-snippet')];
    const index = cards.indexOf(document.activeElement as HTMLButtonElement);
    if (index < 0) return;
    const columns = Math.max(1, Math.round(grid.clientWidth / (cards[0].offsetWidth || 1)));
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns }[event.key];
    if (!step) return;
    event.preventDefault();
    const dir = getComputedStyle(grid).direction === 'rtl' && Math.abs(step) === 1 ? -step : step;
    cards[Math.max(0, Math.min(cards.length - 1, index + dir))]?.focus();
  });

  function close(): void {
    if (closed) return;
    closed = true;
    if (dialog.open) dialog.close();
    dialog.remove();
    onClose();
  }
  closeButton.addEventListener('click', close);
  dialog.addEventListener('close', close);
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) close();
  });

  dialog.showModal();
  search.focus();

  loadSnippets(url)
    .then((list) => {
      if (closed) return;
      blocks = list;
      renderChips();
      render();
    })
    .catch((error) => {
      if (closed) return;
      console.warn('[WDS Editor] Snippets could not be loaded:', error);
      status.textContent = t.snippetsFailed;
    });

  return close;
}
