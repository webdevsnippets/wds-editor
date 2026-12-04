import { icons } from './icons';
import { diffBlocks, versionBlocks, type DiffBlock, type Version, type VersionKind } from '../versions';
import { format, type Messages } from '../i18n';
import { parseHtml, serializeHtml } from '../html';

/** Stored HTML goes through the editor's schema before it is shown (scripts and handlers never survive). */
const clean = (html: string) => serializeHtml(parseHtml(html));

export interface VersionPanelHooks {
  list: () => Version[];
  current: () => string;
  save: () => void;
  restore: (version: Version) => void;
  onClose: () => void;
}

const KIND_LABEL: Record<VersionKind, keyof Messages> = {
  auto: 'versionAuto',
  manual: 'versionManual',
  opened: 'versionOpened',
  submit: 'versionSubmit',
  restore: 'versionBeforeRestore'
};

/** "5 minutes ago" for the last day, a date and time before that. */
function when(time: number, lang: string | undefined, now = Date.now()): string {
  const seconds = Math.round((time - now) / 1000);
  const abs = Math.abs(seconds);
  try {
    if (abs < 86_400) {
      const rtf = new Intl.RelativeTimeFormat(lang || undefined, { numeric: 'auto' });
      if (abs < 60) return rtf.format(0, 'second');
      if (abs < 3600) return rtf.format(Math.round(seconds / 60), 'minute');
      return rtf.format(Math.round(seconds / 3600), 'hour');
    }
  } catch {
    /* old browsers: fall through to the date */
  }
  return new Date(time).toLocaleString(lang || undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

/** Renders a difference list: blocks only in the version are marked added, blocks only in the current content removed. */
function renderDiff(target: HTMLElement, blocks: DiffBlock[], t: Messages): void {
  target.replaceChildren();
  for (const block of blocks) {
    const box = document.createElement('div');
    box.className = `wds-diff wds-diff-${block.type}`;
    if (block.type === 'changed') {
      const p = document.createElement('p');
      for (const part of block.parts) {
        const el = part.type === 'same' ? document.createElement('span') : document.createElement(part.type === 'added' ? 'ins' : 'del');
        el.textContent = part.text;
        p.append(el);
      }
      box.append(p);
    } else {
      box.innerHTML = block.html; // produced by the editor's own schema and serializer
      if (block.type === 'format') {
        const badge = document.createElement('span');
        badge.className = 'wds-diff-badge';
        badge.textContent = t.versionFormat;
        box.prepend(badge);
      }
    }
    target.append(box);
  }
}

/** Version history: the list of saved versions, a preview with the differences, and Restore. */
export function openVersionPanel(host: HTMLElement, t: Messages, hooks: VersionPanelHooks): void {
  const lang = host.lang || undefined;
  const dialog = document.createElement('dialog');
  dialog.className = 'wds-dialog wds-versions';
  dialog.setAttribute('aria-label', t.versions);

  const header = document.createElement('div');
  header.className = 'wds-dialog-header';
  const title = document.createElement('h2');
  title.textContent = t.versions;
  const closeButton = document.createElement('button');
  closeButton.type = 'button';
  closeButton.className = 'wds-icon-button';
  closeButton.setAttribute('aria-label', t.close);
  closeButton.innerHTML = icons.close;
  header.append(title, closeButton);

  const body = document.createElement('div');
  body.className = 'wds-templates-body wds-versions-body';
  const list = document.createElement('div');
  list.className = 'wds-templates-list';
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', t.versions);
  const side = document.createElement('div');
  side.className = 'wds-versions-side';
  const bar = document.createElement('div');
  bar.className = 'wds-versions-bar';
  const summary = document.createElement('span');
  summary.className = 'wds-versions-summary';
  summary.setAttribute('aria-live', 'polite');
  const toggleLabel = document.createElement('label');
  toggleLabel.className = 'wds-versions-toggle';
  const toggle = document.createElement('input');
  toggle.type = 'checkbox';
  toggle.checked = true;
  toggleLabel.append(toggle, document.createTextNode(` ${t.versionsChanges}`));
  bar.append(summary, toggleLabel);
  const preview = document.createElement('div');
  preview.className = 'wds-versions-preview wds-content';
  const legend = document.createElement('div');
  legend.className = 'wds-versions-legend';
  const onlyVersion = document.createElement('span');
  onlyVersion.className = 'wds-diff-key is-added';
  onlyVersion.textContent = t.versionOnlyHere;
  const onlyCurrent = document.createElement('span');
  onlyCurrent.className = 'wds-diff-key is-removed';
  onlyCurrent.textContent = t.versionOnlyCurrent;
  legend.append(onlyVersion, onlyCurrent);
  side.append(bar, preview, legend);
  body.append(list, side);

  const footer = document.createElement('div');
  footer.className = 'wds-dialog-footer';
  const saveButton = document.createElement('button');
  saveButton.type = 'button';
  saveButton.className = 'wds-button';
  saveButton.textContent = t.versionsSave;
  const spacer = document.createElement('span');
  spacer.className = 'wds-spacer';
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'wds-button';
  cancel.textContent = t.cancel;
  const restore = document.createElement('button');
  restore.type = 'button';
  restore.className = 'wds-button wds-button-primary';
  restore.textContent = t.versionsRestore;
  restore.disabled = true;
  footer.append(saveButton, spacer, cancel, restore);

  dialog.append(header, body, footer);
  host.append(dialog);

  let versions: Version[] = [];
  let selected = -1;
  let options: HTMLButtonElement[] = [];

  const show = () => {
    const version = versions[selected];
    if (!version) return;
    const current = hooks.current();
    const same = version.html === current;
    restore.disabled = same;
    legend.hidden = !toggle.checked || same;
    if (same) {
      summary.textContent = t.versionsSame;
      preview.innerHTML = clean(version.html);
      return;
    }
    const diff = toggle.checked ? diffBlocks(versionBlocks(current), versionBlocks(version.html)) : null;
    if (!diff) {
      summary.textContent = '';
      preview.innerHTML = clean(version.html);
      legend.hidden = true;
      return;
    }
    const count = (type: DiffBlock['type']) => diff.filter((b) => b.type === type).length;
    summary.textContent = format(t.versionsSummary, { added: count('added'), removed: count('removed'), changed: count('changed') + count('format') });
    renderDiff(preview, diff, t);
  };

  const choose = (index: number, focus = false) => {
    selected = index;
    options.forEach((o, i) => {
      o.setAttribute('aria-selected', String(i === index));
      o.tabIndex = i === index ? 0 : -1;
    });
    if (focus) options[index]?.focus();
    show();
  };

  const fill = () => {
    versions = hooks.list();
    list.replaceChildren();
    options = versions.map((version, index) => {
      const option = document.createElement('button');
      option.type = 'button';
      option.className = 'wds-templates-item wds-versions-item';
      option.setAttribute('role', 'option');
      const name = document.createElement('strong');
      const label = when(version.time, lang);
      name.textContent = label.charAt(0).toLocaleUpperCase(lang) + label.slice(1);
      name.title = new Date(version.time).toLocaleString(lang, { dateStyle: 'full', timeStyle: 'medium' });
      const info = document.createElement('span');
      info.textContent = `${version.label || t[KIND_LABEL[version.kind] ?? 'versionAuto']} · ${format(t.versionWords, { count: version.words })}`;
      option.append(name, info);
      option.addEventListener('click', () => choose(index));
      option.addEventListener('dblclick', () => !restore.disabled && restore.click());
      list.append(option);
      return option;
    });
    if (!versions.length) {
      const empty = document.createElement('p');
      empty.className = 'wds-versions-empty';
      empty.textContent = t.versionsEmpty;
      list.append(empty);
      summary.textContent = '';
      preview.replaceChildren();
      legend.hidden = true;
      restore.disabled = true;
    }
  };

  list.addEventListener('keydown', (event) => {
    const index = options.indexOf(document.activeElement as HTMLButtonElement);
    if (index < 0) return;
    const next = event.key === 'ArrowDown' ? index + 1 : event.key === 'ArrowUp' ? index - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : -1;
    if (next >= 0 && next < options.length) {
      event.preventDefault();
      choose(next, true);
    } else if (event.key === 'Enter' && !restore.disabled) {
      event.preventDefault();
      restore.click();
    }
  });
  toggle.addEventListener('change', show);
  saveButton.addEventListener('click', () => {
    hooks.save();
    fill();
    if (options.length) choose(0, true);
  });

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    if (dialog.open) dialog.close();
    dialog.remove();
    hooks.onClose();
  };
  restore.addEventListener('click', () => {
    const version = versions[selected];
    close();
    if (version) hooks.restore(version);
  });
  cancel.addEventListener('click', close);
  closeButton.addEventListener('click', close);
  dialog.addEventListener('close', close);
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) close();
  });

  dialog.showModal();
  fill();
  if (options.length) choose(0, true);
  else saveButton.focus();
}
