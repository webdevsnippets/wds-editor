import { icons } from './icons';

export interface DialogField {
  name: string;
  label: string;
  type: 'text' | 'url' | 'number' | 'checkbox' | 'select' | 'code';
  value?: string | boolean;
  placeholder?: string;
  /** Small help text under the field. */
  hint?: string;
  /** Options for type "select". */
  options?: Array<{ value: string; label: string }>;
}

export interface DialogOptions {
  title: string;
  fields: DialogField[];
  submitLabel: string;
  cancelLabel: string;
  closeLabel: string;
  /** Optional secondary action on the left, e.g. "Remove link". */
  extraAction?: { label: string; onClick: () => void };
  /** Optional neutral action on the left, e.g. "Edit image". The dialog closes before it runs. */
  secondaryAction?: { label: string; icon?: string; onClick: () => void };
  /** Returns an error message to block submit, or null. */
  validate?: (values: Record<string, string | boolean>) => string | null;
  onSubmit: (values: Record<string, string | boolean>) => void;
  /** Called after the dialog closes for any reason (submit, cancel, Escape). */
  onClose?: () => void;
}

let uid = 0;

/** Small modal form built on the native <dialog> element (focus trap, Escape and top layer come for free). */
export function openDialog(host: HTMLElement, options: DialogOptions): () => void {
  const id = `wds-dlg-${++uid}`;
  const dialog = document.createElement('dialog');
  dialog.className = 'wds-dialog';
  dialog.setAttribute('aria-labelledby', `${id}-title`);

  const form = document.createElement('form');
  form.method = 'dialog';
  form.noValidate = true;

  const header = document.createElement('div');
  header.className = 'wds-dialog-header';
  const title = document.createElement('h2');
  title.id = `${id}-title`;
  title.textContent = options.title;
  const closeButton = document.createElement('button');
  closeButton.type = 'button';
  closeButton.className = 'wds-icon-button';
  closeButton.setAttribute('aria-label', options.closeLabel);
  closeButton.innerHTML = icons.close;
  header.append(title, closeButton);

  const body = document.createElement('div');
  body.className = 'wds-dialog-body';
  const inputs = new Map<string, HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>();
  for (const field of options.fields) {
    if (field.type === 'select') {
      const select = document.createElement('select');
      select.id = `${id}-${field.name}`;
      select.name = field.name;
      select.className = 'wds-input';
      for (const option of field.options ?? []) {
        const el = document.createElement('option');
        el.value = option.value;
        el.textContent = option.label;
        select.append(el);
      }
      select.value = typeof field.value === 'string' ? field.value : '';
      const label = document.createElement('label');
      label.className = 'wds-label';
      label.htmlFor = select.id;
      label.textContent = field.label;
      body.append(label, select);
      inputs.set(field.name, select);
      continue;
    }
    if (field.type === 'code') {
      // Multi-line HTML (a content block's source); Enter makes a new line, Ctrl+Enter saves
      const area = document.createElement('textarea');
      area.id = `${id}-${field.name}`;
      area.name = field.name;
      area.className = 'wds-input wds-code-input';
      area.value = typeof field.value === 'string' ? field.value : '';
      area.spellcheck = false;
      area.dir = 'ltr';
      area.rows = 14;
      area.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          form.requestSubmit();
        }
      });
      const label = document.createElement('label');
      label.className = 'wds-label';
      label.htmlFor = area.id;
      label.textContent = field.label;
      body.append(label, area);
      inputs.set(field.name, area);
      continue;
    }
    const input = document.createElement('input');
    input.id = `${id}-${field.name}`;
    input.name = field.name;
    if (field.type === 'checkbox') {
      input.type = 'checkbox';
      input.checked = !!field.value;
      const label = document.createElement('label');
      label.className = 'wds-check';
      label.htmlFor = input.id;
      label.append(input, document.createTextNode(field.label));
      body.append(label);
    } else {
      input.type = 'text'; // not type=url: relative URLs and anchors must be accepted
      if (field.type === 'url') input.inputMode = 'url';
      if (field.type === 'number') input.inputMode = 'numeric';
      input.className = 'wds-input';
      input.value = typeof field.value === 'string' ? field.value : '';
      input.autocomplete = 'off';
      input.spellcheck = false;
      if (field.placeholder) input.placeholder = field.placeholder;
      const label = document.createElement('label');
      label.className = 'wds-label';
      label.htmlFor = input.id;
      label.textContent = field.label;
      body.append(label, input);
      if (field.hint) {
        const hint = document.createElement('p');
        hint.className = 'wds-hint';
        hint.id = `${input.id}-hint`;
        hint.textContent = field.hint;
        input.setAttribute('aria-describedby', hint.id);
        body.append(hint);
      }
    }
    inputs.set(field.name, input);
  }
  const error = document.createElement('p');
  error.className = 'wds-dialog-error';
  error.setAttribute('role', 'alert');
  error.hidden = true;
  body.append(error);

  const footer = document.createElement('div');
  footer.className = 'wds-dialog-footer';
  if (options.extraAction) {
    const extra = document.createElement('button');
    extra.type = 'button';
    extra.className = 'wds-button wds-button-danger';
    extra.textContent = options.extraAction.label;
    extra.addEventListener('click', () => {
      options.extraAction!.onClick();
      close();
    });
    footer.append(extra);
  }
  if (options.secondaryAction) {
    const action = options.secondaryAction;
    const secondary = document.createElement('button');
    secondary.type = 'button';
    secondary.className = 'wds-button wds-button-icon';
    secondary.innerHTML = action.icon ?? '';
    secondary.append(document.createTextNode(action.label));
    secondary.addEventListener('click', () => {
      close();
      action.onClick();
    });
    footer.append(secondary);
  }
  const spacer = document.createElement('span');
  spacer.className = 'wds-spacer';
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'wds-button';
  cancel.textContent = options.cancelLabel;
  const submit = document.createElement('button');
  submit.type = 'submit';
  submit.className = 'wds-button wds-button-primary';
  submit.textContent = options.submitLabel;
  footer.append(spacer, cancel, submit);

  form.append(header, body, footer);
  dialog.append(form);
  host.append(dialog);

  const values = (): Record<string, string | boolean> => {
    const out: Record<string, string | boolean> = {};
    inputs.forEach((input, name) => (out[name] = input instanceof HTMLInputElement && input.type === 'checkbox' ? input.checked : input.value));
    return out;
  };

  let closed = false;
  function close(): void {
    if (closed) return;
    closed = true;
    if (dialog.open) dialog.close();
    dialog.remove();
    options.onClose?.();
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const current = values();
    const message = options.validate?.(current) ?? null;
    if (message) {
      error.textContent = message;
      error.hidden = false;
      [...inputs.values()][0]?.focus();
      return;
    }
    options.onSubmit(current);
    close();
  });
  cancel.addEventListener('click', close);
  closeButton.addEventListener('click', close);
  dialog.addEventListener('close', close);
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) close(); // click on the backdrop
  });

  dialog.showModal();
  const first = [...inputs.values()].find(
    (input): input is HTMLInputElement | HTMLTextAreaElement => input instanceof HTMLTextAreaElement || (input instanceof HTMLInputElement && input.type !== 'checkbox')
  );
  first?.focus();
  if (first instanceof HTMLInputElement) first.select();
  if (options.fields.some((f) => f.type === 'code')) dialog.classList.add('wds-dialog-wide');
  return close;
}
