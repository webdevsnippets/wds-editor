import { icons } from './icons';
import { format, type Messages } from '../i18n';
import type { A11yIssue } from '../a11y';

export interface A11yPanelOptions {
  t: Messages;
  /** Returns the current issues (called again after each fix). */
  check: () => A11yIssue[];
  /** Selects the problem in the editor; the panel closes first. */
  onShow: (issue: A11yIssue) => void;
  /** Applies a fix; value is the typed text (alt text, video title) when the fix has a field. */
  onFix: (issue: A11yIssue, value?: string) => void;
  onClose?: () => void;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

let uid = 0;

/** The message of an issue in the UI language. */
export function issueMessage(issue: A11yIssue, t: Messages): string {
  const d = issue.data ?? {};
  switch (issue.rule) {
    case 'image-alt':
      return t.a11yImageAlt;
    case 'video-title':
      return t.a11yVideoTitle;
    case 'heading-empty':
      return t.a11yHeadingEmpty;
    case 'heading-order':
      return format(t.a11yHeadingOrder, { previous: d.previous, level: d.level });
    case 'link-text':
      return format(t.a11yLinkText, { text: issue.excerpt });
    case 'table-header':
      return t.a11yTableHeader;
    case 'contrast':
      return format(t.a11yContrast, { ratio: d.ratio, needed: d.needed });
  }
}

/** Modal list of accessibility problems with "Show" and quick fixes (alt text, video title, heading level, header row). */
export function openA11yPanel(host: HTMLElement, options: A11yPanelOptions): () => void {
  const { t } = options;
  const id = `wds-a11y-${++uid}`;
  const dialog = el('dialog', 'wds-dialog wds-a11y');
  dialog.setAttribute('aria-labelledby', `${id}-title`);

  const header = el('div', 'wds-dialog-header');
  const title = el('h2', undefined, t.a11yCheck);
  title.id = `${id}-title`;
  const closeButton = el('button', 'wds-icon-button');
  closeButton.type = 'button';
  closeButton.innerHTML = icons.close;
  closeButton.setAttribute('aria-label', t.close);
  header.append(title, closeButton);

  const summary = el('p', 'wds-a11y-summary');
  summary.setAttribute('role', 'status');
  const list = el('ul', 'wds-a11y-list');
  const body = el('div', 'wds-dialog-body wds-a11y-body');
  body.append(summary, list);

  const footer = el('div', 'wds-dialog-footer');
  const note = el('p', 'wds-a11y-note', t.a11yNote);
  const done = el('button', 'wds-button wds-button-primary', t.close);
  done.type = 'button';
  footer.append(note, el('span', 'wds-spacer'), done);

  dialog.append(header, body, footer);
  host.append(dialog);

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    if (dialog.open) dialog.close();
    dialog.remove();
    options.onClose?.();
  };

  const render = (focusIndex = -1) => {
    const issues = options.check();
    list.replaceChildren();
    summary.classList.toggle('is-ok', issues.length === 0);
    summary.innerHTML = issues.length ? icons.accessibility : icons.check;
    summary.append(document.createTextNode(issues.length ? format(t.a11yCount, { count: String(issues.length) }) : t.a11yNoIssues));

    issues.forEach((issue, index) => {
      const item = el('li', `wds-a11y-item is-${issue.rule}`);
      const text = el('div', 'wds-a11y-text');
      const message = el('p', 'wds-a11y-message', issueMessage(issue, t));
      text.append(message);
      if (issue.rule !== 'link-text' && issue.excerpt) text.append(el('p', 'wds-a11y-excerpt', issue.excerpt));
      if (issue.rule === 'contrast' && issue.data) {
        const swatch = el('span', 'wds-a11y-swatch', 'Aa');
        swatch.style.color = issue.data.color;
        swatch.style.background = issue.data.background;
        swatch.setAttribute('aria-hidden', 'true');
        message.prepend(swatch);
      }
      item.append(text);

      const actions = el('div', 'wds-a11y-actions');
      const show = el('button', 'wds-button', t.a11yShow);
      show.type = 'button';
      show.addEventListener('click', () => {
        close();
        options.onShow(issue);
      });

      if (issue.rule === 'image-alt' || issue.rule === 'video-title') {
        const form = el('form', 'wds-a11y-fix');
        const input = el('input', 'wds-input');
        input.id = `${id}-fix-${index}`;
        input.placeholder = issue.rule === 'image-alt' ? t.imageAlt : t.videoTitle;
        input.setAttribute('aria-label', `${input.placeholder}: ${issue.excerpt}`);
        const save = el('button', 'wds-button wds-button-primary', t.save);
        save.type = 'submit';
        form.append(input, save);
        form.addEventListener('submit', (event) => {
          event.preventDefault();
          if (!input.value.trim()) return input.focus();
          options.onFix(issue, input.value.trim());
          render(index);
        });
        text.append(form);
      } else if (issue.rule === 'heading-order' || issue.rule === 'table-header') {
        const fix = el(
          'button',
          'wds-button',
          issue.rule === 'heading-order' ? format(t.a11yFixHeading, { level: issue.data?.expected ?? '2' }) : t.a11yFixTable
        );
        fix.type = 'button';
        fix.addEventListener('click', () => {
          options.onFix(issue);
          render(index);
        });
        actions.append(fix);
      }
      actions.append(show);
      item.append(actions);
      list.append(item);
    });

    if (focusIndex >= 0) {
      const next = list.children[Math.min(focusIndex, list.children.length - 1)];
      (next?.querySelector<HTMLElement>('input, button') ?? done).focus();
    }
  };

  closeButton.addEventListener('click', close);
  done.addEventListener('click', close);
  dialog.addEventListener('close', close);
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) close();
  });

  render();
  dialog.showModal();
  (list.querySelector<HTMLElement>('input, button') ?? done).focus();
  return close;
}
