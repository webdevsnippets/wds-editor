
/** True when the element is laid out right to left (dir="rtl" on the editor or the page). */
export const isRtlElement = (el: Element) => getComputedStyle(el).direction === 'rtl';
/**
 * Small dropdown anchored to a toolbar button. It lives inside the editor root (theme variables
 * apply), closes on Escape / outside click / item choice and gives focus back to the button's editor.
 */
export interface MenuItem {
  label: string;
  icon?: string;
  enabled?: boolean;
  danger?: boolean;
  run: () => void;
}

export type MenuEntry = MenuItem | '|';

let openMenu: { close: () => void } | null = null;

export function closeMenus(): void {
  openMenu?.close();
}

function createPopup(anchor: HTMLElement, host: HTMLElement, className: string, onClose?: () => void) {
  closeMenus();
  const popup = document.createElement('div');
  popup.className = `wds-menu ${className}`;
  host.append(popup);

  // position: fixed escapes the editor's overflow: hidden; the popup stays in the root for the theme variables
  const place = () => {
    const a = anchor.getBoundingClientRect();
    popup.style.maxHeight = '';
    const w = popup.offsetWidth;
    const h = popup.offsetHeight;
    // Right-to-left editors open the menu from the button's right edge
    const start = isRtlElement(host) ? a.right - w : a.left;
    popup.style.left = `${Math.max(4, Math.min(start, window.innerWidth - w - 4))}px`;
    const below = window.innerHeight - a.bottom - 8;
    const above = a.top - 8;
    if (h <= below || below >= above) {
      popup.style.top = `${a.bottom + 4}px`;
      if (h > below) popup.style.maxHeight = `${below}px`;
    } else {
      popup.style.top = `${Math.max(4, a.top - Math.min(h, above) - 4)}px`;
      if (h > above) popup.style.maxHeight = `${above}px`;
    }
  };
  // Follow the button when the page or the editor scrolls; close once the button is out of view
  const onScroll = (e: Event) => {
    if (e.target instanceof Node && popup.contains(e.target)) return;
    const a = anchor.getBoundingClientRect();
    if (a.bottom < 0 || a.top > window.innerHeight || !anchor.isConnected) close();
    else place();
  };

  anchor.setAttribute('aria-expanded', 'true');
  const onDocDown = (e: MouseEvent) => {
    if (!popup.contains(e.target as Node) && e.target !== anchor && !anchor.contains(e.target as Node)) close();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close(true);
    }
  };
  let closed = false;
  function close(refocus = false): void {
    if (closed) return;
    closed = true;
    popup.remove();
    anchor.setAttribute('aria-expanded', 'false');
    document.removeEventListener('mousedown', onDocDown, true);
    window.removeEventListener('scroll', onScroll, true);
    window.removeEventListener('resize', onScroll);
    popup.removeEventListener('keydown', onKey);
    if (openMenu?.close === close) openMenu = null;
    if (refocus) anchor.focus();
    onClose?.();
  }
  document.addEventListener('mousedown', onDocDown, true);
  window.addEventListener('scroll', onScroll, true);
  window.addEventListener('resize', onScroll);
  popup.addEventListener('keydown', onKey);
  openMenu = { close };
  return { popup, place, close };
}

/** A vertical list of actions (role="menu"), arrow keys move, Enter / Space run. */
export function showMenu(anchor: HTMLElement, host: HTMLElement, entries: MenuEntry[], label: string): void {
  const { popup, place, close } = createPopup(anchor, host, 'wds-menu-list');
  popup.setAttribute('role', 'menu');
  popup.setAttribute('aria-label', label);
  for (const entry of entries) {
    if (entry === '|') {
      const sep = document.createElement('div');
      sep.className = 'wds-menu-sep';
      sep.setAttribute('role', 'separator');
      popup.append(sep);
      continue;
    }
    const item = document.createElement('button');
    item.type = 'button';
    item.className = `wds-menu-item${entry.danger ? ' is-danger' : ''}`;
    item.setAttribute('role', 'menuitem');
    item.tabIndex = -1;
    item.innerHTML = entry.icon ?? '';
    item.append(document.createTextNode(entry.label));
    if (entry.enabled === false) item.disabled = true;
    item.addEventListener('mousedown', (e) => e.preventDefault()); // keep the editor selection
    item.addEventListener('click', () => {
      close();
      entry.run();
    });
    popup.append(item);
  }
  const items = () => [...popup.querySelectorAll<HTMLButtonElement>('.wds-menu-item:not(:disabled)')];
  popup.addEventListener('keydown', (e) => {
    const list = items();
    const index = list.indexOf(document.activeElement as HTMLButtonElement);
    let next = -1;
    if (e.key === 'ArrowDown') next = (index + 1) % list.length;
    else if (e.key === 'ArrowUp') next = (index - 1 + list.length) % list.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = list.length - 1;
    else if (e.key === 'Tab') close();
    if (next >= 0) {
      e.preventDefault();
      list[next]?.focus();
    }
  });
  place();
  items()[0]?.focus();
}

/** Grid picker for the size of a new table: hover / arrow keys choose, click / Enter inserts. */
export function showTablePicker(
  anchor: HTMLElement,
  host: HTMLElement,
  label: string,
  sizeLabel: (rows: number, cols: number) => string,
  onPick: (rows: number, cols: number) => void
): void {
  const ROWS = 8;
  const COLS = 10;
  const { popup, place, close } = createPopup(anchor, host, 'wds-table-picker');
  popup.setAttribute('role', 'dialog');
  popup.setAttribute('aria-label', label);
  const grid = document.createElement('div');
  grid.className = 'wds-picker-grid';
  grid.style.gridTemplateColumns = `repeat(${COLS}, 1fr)`;
  grid.tabIndex = 0;
  grid.setAttribute('role', 'grid');
  grid.setAttribute('aria-label', label);
  const caption = document.createElement('div');
  caption.className = 'wds-picker-label';
  caption.setAttribute('aria-live', 'polite');
  const cells: HTMLElement[] = [];
  let rows = 3;
  let cols = 3;
  const paint = () => {
    cells.forEach((cell, i) => cell.classList.toggle('is-on', Math.floor(i / COLS) < rows && i % COLS < cols));
    caption.textContent = sizeLabel(rows, cols);
    grid.setAttribute('aria-valuetext', caption.textContent);
  };
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const cell = document.createElement('span');
      cell.className = 'wds-picker-cell';
      cell.addEventListener('mouseenter', () => {
        rows = r + 1;
        cols = c + 1;
        paint();
      });
      cell.addEventListener('mousedown', (e) => e.preventDefault());
      cell.addEventListener('click', () => {
        close();
        onPick(r + 1, c + 1);
      });
      cells.push(cell);
      grid.append(cell);
    }
  }
  grid.addEventListener('keydown', (e) => {
    const step = isRtlElement(grid) ? -1 : 1; // the grid flows from the right in RTL
    const moves: Record<string, [number, number]> = { ArrowRight: [0, step], ArrowLeft: [0, -step], ArrowDown: [1, 0], ArrowUp: [-1, 0] };
    if (moves[e.key]) {
      e.preventDefault();
      rows = Math.min(ROWS, Math.max(1, rows + moves[e.key][0]));
      cols = Math.min(COLS, Math.max(1, cols + moves[e.key][1]));
      paint();
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      close();
      onPick(rows, cols);
    } else if (e.key === 'Tab') close();
  });
  popup.append(grid, caption);
  paint();
  place();
  grid.focus();
}

/** Swatch palette: arrow keys move, Enter / click applies, the first button removes the color. */
export function showColorPicker(
  anchor: HTMLElement,
  host: HTMLElement,
  options: {
    label: string;
    removeLabel: string;
    swatches: Array<{ color: string; label: string }>;
    current: string | null;
    columns: number;
    onPick: (color: string | null) => void;
  }
): void {
  const { popup, place, close } = createPopup(anchor, host, 'wds-color-picker');
  popup.setAttribute('role', 'dialog');
  popup.setAttribute('aria-label', options.label);
  const pick = (color: string | null) => {
    close();
    options.onPick(color);
  };
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'wds-menu-item wds-color-remove';
  remove.innerHTML = '<span class="wds-swatch is-none" aria-hidden="true"></span>';
  remove.append(document.createTextNode(options.removeLabel));
  remove.addEventListener('mousedown', (e) => e.preventDefault());
  remove.addEventListener('click', () => pick(null));
  const grid = document.createElement('div');
  grid.className = 'wds-swatches';
  grid.style.gridTemplateColumns = `repeat(${options.columns}, 1fr)`;
  for (const swatch of options.swatches) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'wds-swatch';
    button.style.background = swatch.color;
    button.title = swatch.label;
    button.setAttribute('aria-label', swatch.label);
    const on = swatch.color === options.current;
    button.setAttribute('aria-pressed', String(on));
    if (on) button.classList.add('is-current');
    button.addEventListener('mousedown', (e) => e.preventDefault());
    button.addEventListener('click', () => pick(swatch.color));
    grid.append(button);
  }
  popup.append(remove, grid);
  popup.addEventListener('keydown', (e) => {
    const buttons = [remove, ...grid.querySelectorAll<HTMLButtonElement>('.wds-swatch')];
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (index < 0) return;
    const cols = options.columns;
    let next = -1;
    const forward = isRtlElement(popup) ? 'ArrowLeft' : 'ArrowRight';
    const back = isRtlElement(popup) ? 'ArrowRight' : 'ArrowLeft';
    if (e.key === forward) next = Math.min(buttons.length - 1, index + 1);
    else if (e.key === back) next = Math.max(0, index - 1);
    else if (e.key === 'ArrowDown') next = index === 0 ? 1 : Math.min(buttons.length - 1, index + cols);
    else if (e.key === 'ArrowUp') next = index <= cols ? 0 : index - cols;
    else if (e.key === 'Tab') close();
    if (next >= 0) {
      e.preventDefault();
      buttons[next].focus();
    }
  });
  place();
  (grid.querySelector<HTMLButtonElement>('.is-current') ?? grid.querySelector<HTMLButtonElement>('.wds-swatch'))?.focus();
}

const RECENT_KEY = 'wds-editor:emoji-recent';

function recentEmoji(key = RECENT_KEY): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(list) ? list.filter((e): e is string => typeof e === 'string').slice(0, 24) : [];
  } catch {
    return [];
  }
}

function rememberEmoji(emoji: string, key = RECENT_KEY): void {
  try {
    localStorage.setItem(key, JSON.stringify([emoji, ...recentEmoji(key).filter((e) => e !== emoji)].slice(0, 24)));
  } catch {
    /* storage blocked */
  }
}

/** Emoji picker: search, category tabs, recently used. Arrow keys move in the grid, Enter inserts. */
export function showEmojiPicker(
  anchor: HTMLElement,
  host: HTMLElement,
  options: {
    label: string;
    searchLabel: string;
    recentLabel: string;
    noResults: string;
    categories: Array<{ id: string; label: string; icon: string; items: Array<{ emoji: string; keywords: string }> }>;
    search: (query: string) => Array<{ emoji: string; keywords: string }>;
    onPick: (emoji: string) => void;
    /** localStorage key of the recently used list (the character map keeps its own). */
    recentKey?: string;
    /** Tooltips show all keywords (character names) instead of the first one. */
    fullNames?: boolean;
    /** Extra class, e.g. for the character map. */
    className?: string;
  }
): void {
  const { popup, place, close } = createPopup(anchor, host, `wds-emoji-picker${options.className ? ' ' + options.className : ''}`);
  popup.setAttribute('role', 'dialog');
  popup.setAttribute('aria-label', options.label);

  const input = document.createElement('input');
  input.type = 'search';
  input.className = 'wds-input wds-emoji-search';
  input.placeholder = options.searchLabel;
  input.setAttribute('aria-label', options.searchLabel);

  const recent = recentEmoji(options.recentKey);
  const tabs = [
    ...(recent.length ? [{ id: 'recent', label: options.recentLabel, icon: '🕘', items: recent.map((emoji) => ({ emoji, keywords: '' })) }] : []),
    ...options.categories
  ];
  const tabBar = document.createElement('div');
  tabBar.className = 'wds-emoji-tabs';
  tabBar.setAttribute('role', 'tablist');
  const grid = document.createElement('div');
  grid.className = 'wds-emoji-grid';
  const empty = document.createElement('p');
  empty.className = 'wds-emoji-empty';
  empty.textContent = options.noResults;
  empty.hidden = true;

  const pick = (emoji: string) => {
    rememberEmoji(emoji, options.recentKey);
    close();
    options.onPick(emoji);
  };

  const render = (items: Array<{ emoji: string; keywords: string }>) => {
    grid.replaceChildren(
      ...items.map((item) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'wds-emoji';
        button.textContent = item.emoji;
        const name = options.fullNames ? item.keywords : item.keywords.split(' ')[0];
        if (name) {
          button.title = name;
          button.setAttribute('aria-label', name);
        }
        button.addEventListener('mousedown', (e) => e.preventDefault());
        button.addEventListener('click', () => pick(item.emoji));
        return button;
      })
    );
    grid.scrollTop = 0;
    empty.hidden = items.length > 0;
  };

  let active = 0;
  const select = (index: number) => {
    active = index;
    tabBar.querySelectorAll('button').forEach((b, i) => {
      b.setAttribute('aria-selected', String(i === index));
      b.classList.toggle('is-active', i === index);
    });
    render(tabs[index].items);
  };
  tabs.forEach((tab, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'wds-emoji-tab';
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-label', tab.label);
    button.title = tab.label;
    button.textContent = tab.icon;
    button.addEventListener('mousedown', (e) => e.preventDefault());
    button.addEventListener('click', () => {
      input.value = '';
      select(index);
    });
    tabBar.append(button);
  });

  input.addEventListener('input', () => {
    const q = input.value.trim();
    tabBar.classList.toggle('is-searching', !!q);
    if (q) render(options.search(q));
    else select(active);
  });

  const COLS = 8;
  popup.addEventListener('keydown', (e) => {
    const buttons = [...grid.querySelectorAll<HTMLButtonElement>('.wds-emoji')];
    if (e.target === input) {
      if ((e.key === 'ArrowDown' || e.key === 'Enter') && buttons.length) {
        e.preventDefault();
        if (e.key === 'Enter') pick(buttons[0].textContent!);
        else buttons[0].focus();
      }
      return;
    }
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (index < 0) return;
    const rtl = isRtlElement(popup);
    let next = -1;
    if (e.key === (rtl ? 'ArrowLeft' : 'ArrowRight')) next = Math.min(buttons.length - 1, index + 1);
    else if (e.key === (rtl ? 'ArrowRight' : 'ArrowLeft')) next = Math.max(0, index - 1);
    else if (e.key === 'ArrowDown') next = Math.min(buttons.length - 1, index + COLS);
    else if (e.key === 'ArrowUp') {
      if (index < COLS) {
        e.preventDefault();
        input.focus();
        return;
      }
      next = index - COLS;
    }
    if (next >= 0) {
      e.preventDefault();
      buttons[next].focus();
    }
  });

  popup.append(input, tabBar, grid, empty);
  select(0);
  place();
  input.focus();
}
