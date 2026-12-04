import { icons } from './icons';
import { parseHtml, serializeHtml } from '../html';
import type { Messages } from '../i18n';

/** A content template: ready HTML, or a URL that returns HTML (loaded when the template is chosen). */
export interface Template {
  title: string;
  description?: string;
  html?: string;
  url?: string;
}

const loaded = new Map<string, Promise<string>>();

function loadTemplate(template: Template): Promise<string> {
  if (template.html !== undefined) return Promise.resolve(template.html);
  if (!template.url) return Promise.resolve('');
  let request = loaded.get(template.url);
  if (!request) {
    request = fetch(template.url, { credentials: 'same-origin' }).then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.text();
    });
    request.catch(() => loaded.delete(template.url!));
    loaded.set(template.url, request);
  }
  return request;
}

/** Dialog with the template list on one side and a live preview on the other. */
export function openTemplateDialog(
  host: HTMLElement,
  templates: Template[],
  t: Messages,
  onInsert: (html: string) => void,
  onClose: () => void
): void {
  const dialog = document.createElement('dialog');
  dialog.className = 'wds-dialog wds-templates';
  dialog.setAttribute('aria-label', t.template);

  const header = document.createElement('div');
  header.className = 'wds-dialog-header';
  const title = document.createElement('h2');
  title.textContent = t.template;
  const closeButton = document.createElement('button');
  closeButton.type = 'button';
  closeButton.className = 'wds-icon-button';
  closeButton.setAttribute('aria-label', t.close);
  closeButton.innerHTML = icons.close;
  header.append(title, closeButton);

  const body = document.createElement('div');
  body.className = 'wds-templates-body';
  const list = document.createElement('div');
  list.className = 'wds-templates-list';
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', t.template);
  const preview = document.createElement('div');
  preview.className = 'wds-templates-preview wds-content';
  preview.setAttribute('aria-live', 'polite');
  body.append(list, preview);

  const footer = document.createElement('div');
  footer.className = 'wds-dialog-footer';
  const spacer = document.createElement('span');
  spacer.className = 'wds-spacer';
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'wds-button';
  cancel.textContent = t.cancel;
  const insert = document.createElement('button');
  insert.type = 'button';
  insert.className = 'wds-button wds-button-primary';
  insert.textContent = t.insert;
  insert.disabled = true;
  footer.append(spacer, cancel, insert);

  dialog.append(header, body, footer);
  host.append(dialog);

  let current = '';
  let token = 0;
  const options: HTMLButtonElement[] = [];

  const choose = (index: number) => {
    options.forEach((o, i) => {
      o.setAttribute('aria-selected', String(i === index));
      o.tabIndex = i === index ? 0 : -1;
    });
    const mine = ++token;
    insert.disabled = true;
    preview.classList.add('is-loading');
    loadTemplate(templates[index])
      .then((html) => {
        if (mine !== token) return;
        // Same schema as the editor: the preview shows exactly what will be inserted
        current = serializeHtml(parseHtml(html));
        preview.innerHTML = current;
        insert.disabled = !current;
      })
      .catch(() => {
        if (mine !== token) return;
        current = '';
        preview.textContent = t.templateLoadFailed;
      })
      .finally(() => mine === token && preview.classList.remove('is-loading'));
  };

  templates.forEach((template, index) => {
    const option = document.createElement('button');
    option.type = 'button';
    option.className = 'wds-templates-item';
    option.setAttribute('role', 'option');
    const name = document.createElement('strong');
    name.textContent = template.title;
    option.append(name);
    if (template.description) {
      const description = document.createElement('span');
      description.textContent = template.description;
      option.append(description);
    }
    option.addEventListener('click', () => choose(index));
    option.addEventListener('dblclick', () => insert.click());
    options.push(option);
    list.append(option);
  });
  if (!templates.length) preview.textContent = t.templateEmpty;

  list.addEventListener('keydown', (event) => {
    const index = options.indexOf(document.activeElement as HTMLButtonElement);
    if (index < 0) return;
    const next = event.key === 'ArrowDown' ? index + 1 : event.key === 'ArrowUp' ? index - 1 : -1;
    if (next >= 0 && next < options.length) {
      event.preventDefault();
      options[next].focus();
      choose(next);
    } else if (event.key === 'Enter' && !insert.disabled) {
      event.preventDefault();
      insert.click();
    }
  });

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    token++;
    if (dialog.open) dialog.close();
    dialog.remove();
    onClose();
  };
  insert.addEventListener('click', () => {
    const html = current;
    close();
    if (html) onInsert(html);
  });
  cancel.addEventListener('click', close);
  closeButton.addEventListener('click', close);
  dialog.addEventListener('close', close);
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) close();
  });

  dialog.showModal();
  if (options.length) {
    choose(0);
    options[0].focus();
  }
}
