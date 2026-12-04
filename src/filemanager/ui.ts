import { FileApi, FileApiError, formatSize, isImage, matchesAccept, normalizePath, type FileItem, type FolderItem } from './api';
import { format, type Messages } from '../i18n';
import { icons } from '../ui/icons';
import { canEditType } from '../image';
import type { ImageAlign } from '../schema';

/** Network and bad-response errors in the UI language; server messages as they are. */
function errorText(error: unknown, t: Messages): string {
  if (error instanceof FileApiError && error.code === 'network') return t.fmNetworkError;
  if (error instanceof FileApiError && error.code === 'response') return t.fmInvalidResponse;
  return (error as Error)?.message ?? '';
}

export interface PickResult {
  file: FileItem;
  /** Images: alternative text. */
  alt: string;
  /** Images: display width in px, null keeps the natural size. */
  width: number | null;
  align: ImageAlign | null;
  /** Other files: link text. */
  text: string;
  /** Images: wrap in <figure> with a caption. */
  caption: boolean;
}

export interface FileManagerOpenOptions {
  /** Which files are listed and can be uploaded ("image/*", ".pdf", ...). Empty = all. */
  accept?: string;
  /** "image" shows image options (alt, width, align), "file" shows the link text. */
  mode: 'image' | 'file';
  onPick: (result: PickResult) => void;
  /** Shows an "Insert from URL" button. */
  onFromUrl?: () => void;
  onUpload?: (file: FileItem) => void;
  onClose?: () => void;
}

type Sort = 'newest' | 'name' | 'largest';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const iconButton = (icon: string, label: string, className = 'wds-icon-button'): HTMLButtonElement => {
  const button = el('button', className);
  button.type = 'button';
  button.innerHTML = icon;
  button.setAttribute('aria-label', label);
  button.title = label;
  return button;
};

const ALIGNS: Array<[ImageAlign | '', keyof Messages]> = [
  ['', 'alignNone'],
  ['left', 'alignLeftShort'],
  ['center', 'alignCenterShort'],
  ['right', 'alignRightShort']
];

/**
 * Modal file browser over the JSON contract. One instance per editor: the current folder,
 * view mode and sort order are remembered between openings.
 */
export class FileManager {
  path = '/';
  /** Opens the image editor for a file and resolves with the uploaded copy (null when cancelled). Set by the editor. */
  editImage: ((file: FileItem) => Promise<FileItem | null>) | null = null;
  private view: 'grid' | 'list' = 'grid';
  private sort: Sort = 'newest';

  constructor(
    private readonly host: HTMLElement,
    readonly api: FileApi,
    private readonly t: Messages
  ) {}

  open(options: FileManagerOpenOptions): () => void {
    const t = this.t;
    const accept = options.accept ?? '';
    let files: FileItem[] = [];
    let folders: FolderItem[] = [];
    let page = 1;
    let hasMore = false;
    let serverSearch = false;
    let query = '';
    let selected: FileItem | null = null;
    let controller: AbortController | null = null;
    let searchTimer = 0;
    let closed = false;

    // ----- layout -----
    const dialog = el('dialog', 'wds-dialog wds-fm');
    dialog.setAttribute('aria-labelledby', 'wds-fm-title');

    const header = el('div', 'wds-dialog-header');
    const title = el('h2', undefined, t.fmTitle);
    title.id = 'wds-fm-title';
    const closeButton = iconButton(icons.close, t.close);
    header.append(title, closeButton);

    const bar = el('div', 'wds-fm-bar');
    const crumbs = el('nav', 'wds-fm-crumbs');
    crumbs.setAttribute('aria-label', t.fmBreadcrumb);
    const search = el('input', 'wds-input wds-fm-search');
    search.type = 'search';
    search.placeholder = t.fmSearch;
    search.setAttribute('aria-label', t.fmSearch);
    const sort = el('select', 'wds-input wds-fm-sort');
    sort.setAttribute('aria-label', t.fmSort);
    sort.title = t.fmSort;
    for (const [value, key] of [['newest', 'fmSortNewest'], ['name', 'fmSortName'], ['largest', 'fmSortLargest']] as const) {
      const option = el('option', undefined, t[key]);
      option.value = value;
      sort.append(option);
    }
    sort.value = this.sort;
    const viewButton = iconButton(this.view === 'grid' ? icons.list : icons.grid, this.view === 'grid' ? t.fmList : t.fmGrid);
    const fileInput = el('input');
    fileInput.type = 'file';
    fileInput.multiple = true;
    fileInput.hidden = true;
    if (accept) fileInput.accept = accept;
    const uploadButton = el('button', 'wds-button wds-button-primary wds-fm-upload');
    uploadButton.type = 'button';
    uploadButton.innerHTML = `${icons.upload}<span>${escapeHtml(t.fmUpload)}</span>`;
    const folderButton = iconButton(icons.newFolder, t.fmNewFolder);
    const tools = el('div', 'wds-fm-tools');
    tools.append(search, sort, viewButton);
    if (this.api.canCreateFolder) tools.append(folderButton);
    if (this.api.canUpload) tools.append(uploadButton, fileInput);
    bar.append(crumbs, tools);

    const main = el('div', 'wds-fm-main');
    const browser = el('div', 'wds-fm-browser');
    const uploads = el('div', 'wds-fm-uploads');
    const list = el('ul', `wds-fm-items is-${this.view}`);
    list.setAttribute('aria-label', t.fmTitle);
    const status = el('p', 'wds-fm-status');
    status.setAttribute('role', 'status');
    const retry = el('button', 'wds-button', t.fmRetry);
    retry.type = 'button';
    retry.hidden = true;
    const more = el('button', 'wds-button wds-fm-more', t.fmLoadMore);
    more.type = 'button';
    more.hidden = true;
    const dropHint = el('div', 'wds-fm-drop', t.fmDrop);
    dropHint.setAttribute('aria-hidden', 'true');
    browser.append(uploads, list, status, retry, more, dropHint);

    const details = el('aside', 'wds-fm-details');
    details.setAttribute('aria-label', t.imageEdit);
    main.append(browser, details);

    const footer = el('div', 'wds-dialog-footer');
    if (options.onFromUrl) {
      const fromUrl = el('button', 'wds-button wds-fm-fromurl');
      fromUrl.type = 'button';
      fromUrl.innerHTML = `${icons.globe}<span>${escapeHtml(t.fmFromUrl)}</span>`;
      fromUrl.addEventListener('click', () => {
        close();
        options.onFromUrl!();
      });
      footer.append(fromUrl);
    }
    const cancel = el('button', 'wds-button', t.cancel);
    cancel.type = 'button';
    const insert = el('button', 'wds-button wds-button-primary', t.insert);
    insert.type = 'button';
    insert.disabled = true;
    footer.append(el('span', 'wds-spacer'), cancel, insert);

    dialog.append(header, bar, main, footer);
    this.host.append(dialog);

    // ----- detail fields (rebuilt on selection) -----
    let altInput: HTMLInputElement | null = null;
    let widthInput: HTMLInputElement | null = null;
    let alignSelect: HTMLSelectElement | null = null;
    let captionInput: HTMLInputElement | null = null;
    let textInput: HTMLInputElement | null = null;

    const field = (labelText: string, control: HTMLInputElement | HTMLSelectElement, id: string, hint?: string) => {
      control.id = id;
      const label = el('label', 'wds-label', labelText);
      label.htmlFor = id;
      details.append(label, control);
      if (hint) {
        const p = el('p', 'wds-hint', hint);
        p.id = `${id}-hint`;
        control.setAttribute('aria-describedby', p.id);
        details.append(p);
      }
    };

    const renderDetails = () => {
      details.replaceChildren();
      altInput = widthInput = textInput = captionInput = null;
      alignSelect = null;
      insert.disabled = !selected;
      if (!selected) {
        details.append(el('p', 'wds-fm-placeholder', t.fmNoSelection));
        return;
      }
      const file = selected;
      const preview = el('div', 'wds-fm-preview');
      const name = el('p', 'wds-fm-filename', file.name);
      const meta = el('p', 'wds-fm-facts');
      const facts = () =>
        [
          file.width && file.height ? `${file.width} × ${file.height}` : '',
          formatSize(file.size),
          file.modified ? new Date(file.modified).toLocaleDateString() : ''
        ]
          .filter(Boolean)
          .join(' · ');
      meta.textContent = facts();
      if (isImage(file)) {
        const img = el('img');
        img.alt = '';
        // The server may leave out width/height: read them from the full-size preview
        if (!file.thumb && !(file.width && file.height)) {
          img.addEventListener('load', () => {
            if (!img.naturalWidth || selected !== file) return;
            file.width = img.naturalWidth;
            file.height = img.naturalHeight;
            meta.textContent = facts();
            if (widthInput && !widthInput.placeholder) widthInput.placeholder = String(file.width);
          }, { once: true });
        }
        img.src = file.thumb ?? file.url;
        preview.append(img);
      } else {
        preview.innerHTML = icons.file;
      }
      details.append(preview, name, meta);

      if (options.mode === 'image' && isImage(file)) {
        altInput = el('input', 'wds-input');
        altInput.value = file.name.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ');
        field(t.imageAlt, altInput, 'wds-fm-alt', t.imageAltHint);
        widthInput = el('input', 'wds-input');
        widthInput.inputMode = 'numeric';
        widthInput.placeholder = file.width ? String(file.width) : '';
        field(t.imageWidth, widthInput, 'wds-fm-width');
        alignSelect = el('select', 'wds-input');
        for (const [value, key] of ALIGNS) {
          const option = el('option', undefined, t[key]);
          option.value = value;
          alignSelect.append(option);
        }
        field(t.imageAlign, alignSelect, 'wds-fm-align');
        captionInput = el('input');
        captionInput.type = 'checkbox';
        captionInput.id = 'wds-fm-caption';
        const check = el('label', 'wds-check');
        check.htmlFor = captionInput.id;
        check.append(captionInput, document.createTextNode(t.caption));
        details.append(check);
      } else {
        textInput = el('input', 'wds-input');
        textInput.value = file.name;
        field(t.fmLinkText, textInput, 'wds-fm-text');
      }

      if (this.editImage && this.api.canUpload && isImage(file) && canEditType(file.type, file.name)) {
        const edit = el('button', 'wds-button wds-fm-edit');
        edit.type = 'button';
        edit.innerHTML = `${icons.imageEdit}<span>${escapeHtml(t.ieEdit)}</span>`;
        edit.addEventListener('click', () => {
          void this.editImage!(file).then((item) => {
            if (!item || closed) return;
            files = [item, ...files.filter((f) => f.url !== item.url)];
            renderItems();
            select(item);
            options.onUpload?.(item);
          });
        });
        meta.after(edit);
      }

      if (this.api.canRename) {
        const rename = el('button', 'wds-button wds-fm-rename');
        rename.type = 'button';
        rename.innerHTML = `${icons.rename}<span>${escapeHtml(t.fmRename)}</span>`;
        rename.addEventListener('click', () => startRename(file, name, rename));
        details.append(rename);
      }

      if (this.api.canDelete) {
        const remove = el('button', 'wds-button wds-button-danger wds-fm-delete');
        remove.type = 'button';
        remove.innerHTML = `${icons.trash}<span>${escapeHtml(t.fmDelete)}</span>`;
        remove.addEventListener('click', () => deleteFile(file));
        details.append(remove);
      }
    };

    // ----- items -----
    const visibleFiles = (): FileItem[] => {
      const q = query.trim().toLocaleLowerCase();
      const out = files.filter((f) => matchesAccept(f, accept) && (serverSearch || !q || f.name.toLocaleLowerCase().includes(q)));
      const time = (f: FileItem) => (f.modified ? Date.parse(f.modified) : -Infinity);
      if (this.sort === 'name') out.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
      else if (this.sort === 'largest') out.sort((a, b) => (b.size ?? -1) - (a.size ?? -1));
      else out.sort((a, b) => time(b) - time(a)); // stable: server order is kept when dates are missing
      return out;
    };

    const renderCrumbs = () => {
      crumbs.replaceChildren();
      const parts = this.path.split('/').filter(Boolean);
      const steps: Array<[string, string]> = [[t.fmRoot, '/'], ...parts.map((p, i): [string, string] => [p, '/' + parts.slice(0, i + 1).join('/')])];
      steps.forEach(([label, path], i) => {
        if (i) crumbs.append(el('span', 'wds-fm-sep', '/'));
        if (i === steps.length - 1) {
          const current = el('span', 'wds-fm-crumb is-current', label);
          current.setAttribute('aria-current', 'location');
          crumbs.append(current);
        } else {
          const button = el('button', 'wds-fm-crumb', label);
          button.type = 'button';
          button.addEventListener('click', () => navigate(path));
          crumbs.append(button);
        }
      });
    };

    const renderItems = () => {
      list.className = `wds-fm-items is-${this.view}`;
      list.replaceChildren();
      const showFolders = !query.trim();
      if (showFolders) {
        for (const folder of folders) {
          const button = itemButton(icons.folder, folder.name, t.fmFolder, true);
          button.addEventListener('click', () => navigate(folder.path));
          list.append(wrap(button));
        }
      }
      const visible = visibleFiles();
      for (const file of visible) {
        const thumb = isImage(file) ? file.thumb ?? file.url : null;
        const button = itemButton(thumb ? '' : icons.file, file.name, [formatSize(file.size), file.width && file.height ? `${file.width}×${file.height}` : ''].filter(Boolean).join(' · '), false);
        if (thumb) {
          const img = el('img');
          img.loading = 'lazy';
          img.decoding = 'async';
          img.alt = '';
          img.src = thumb;
          button.querySelector('.wds-fm-thumb')!.append(img);
        }
        button.dataset.url = file.url;
        const on = selected?.url === file.url;
        button.classList.toggle('is-selected', on);
        button.setAttribute('aria-pressed', String(on));
        button.addEventListener('click', () => select(file));
        button.addEventListener('dblclick', () => {
          select(file);
          submit();
        });
        list.append(wrap(button));
      }
      const empty = !visible.length && !(showFolders && folders.length);
      if (!status.dataset.busy && !status.dataset.error) status.textContent = empty ? (query.trim() ? t.fmNoResults : t.fmEmpty) : '';
      more.hidden = !hasMore || !!status.dataset.busy;
    };

    const wrap = (button: HTMLElement) => {
      const li = el('li');
      li.append(button);
      return li;
    };

    const itemButton = (icon: string, name: string, meta: string, folder: boolean) => {
      const button = el('button', `wds-fm-item${folder ? ' is-folder' : ''}`);
      button.type = 'button';
      const thumb = el('span', 'wds-fm-thumb');
      thumb.innerHTML = icon;
      const label = el('span', 'wds-fm-name', name);
      label.title = name;
      const info = el('span', 'wds-fm-meta', meta);
      button.append(thumb, label, info);
      return button;
    };

    const select = (file: FileItem) => {
      selected = file;
      list.querySelectorAll<HTMLButtonElement>('.wds-fm-item[data-url]').forEach((b) => {
        const on = b.dataset.url === file.url;
        b.classList.toggle('is-selected', on);
        b.setAttribute('aria-pressed', String(on));
      });
      renderDetails();
    };

    // ----- loading -----
    const load = async (reset: boolean) => {
      controller?.abort();
      controller = new AbortController();
      if (reset) {
        page = 1;
        files = [];
        folders = [];
      }
      status.dataset.busy = '1';
      delete status.dataset.error;
      status.textContent = t.fmLoading;
      retry.hidden = true;
      more.hidden = true;
      if (reset) renderItems();
      try {
        const result = await this.api.list(this.path, query.trim(), page, controller.signal);
        if (closed) return;
        this.path = result.path;
        serverSearch = result.serverSearch;
        hasMore = result.hasMore;
        folders = reset ? result.folders : folders;
        const known = new Set(files.map((f) => f.url));
        files = [...files, ...result.files.filter((f) => !known.has(f.url))];
        delete status.dataset.busy;
        status.textContent = '';
        renderCrumbs();
        renderItems();
      } catch (error) {
        if ((error as Error).name === 'AbortError' || closed) return;
        delete status.dataset.busy;
        status.dataset.error = '1';
        status.textContent = format(t.fmListFailed, { error: errorText(error, t) });
        status.setAttribute('role', 'alert');
        retry.hidden = false;
      }
    };

    const navigate = (path: string) => {
      this.path = normalizePath(path);
      query = '';
      search.value = '';
      selected = null;
      renderDetails();
      renderCrumbs();
      void load(true).then(() => list.querySelector<HTMLElement>('.wds-fm-item')?.focus());
    };

    // ----- upload / delete -----
    const upload = (picked: FileList | File[]) => {
      for (const file of Array.from(picked)) {
        const row = el('div', 'wds-fm-upload-row');
        const name = el('span', 'wds-fm-upload-name', format(t.fmUploading, { name: file.name }));
        if (!matchesAccept(file, accept)) {
          showUploadError(row, format(t.fmNotAllowed, { name: file.name }));
          uploads.append(row);
          continue;
        }
        const progress = el('progress');
        progress.max = 1;
        progress.value = 0;
        row.append(name, progress);
        uploads.append(row);
        this.api
          .upload(file, this.path, (fraction) => (progress.value = fraction))
          .then((item) => {
            if (closed) return;
            row.remove();
            files = [item, ...files.filter((f) => f.url !== item.url)];
            renderItems();
            select(item);
            options.onUpload?.(item);
          })
          .catch((error: Error) => {
            if (closed) return;
            row.replaceChildren();
            showUploadError(row, format(t.fmUploadFailed, { name: file.name, error: errorText(error, t) }));
          });
      }
    };

    const showUploadError = (row: HTMLElement, message: string) => {
      row.classList.add('is-error');
      const text = el('span', 'wds-fm-upload-name', message);
      text.setAttribute('role', 'alert');
      const dismiss = iconButton(icons.close, t.close);
      dismiss.addEventListener('click', () => row.remove());
      row.append(text, dismiss);
    };

    const deleteFile = async (file: FileItem) => {
      if (!window.confirm(format(t.fmDeleteConfirm, { name: file.name }))) return;
      try {
        await this.api.remove(file.url);
        files = files.filter((f) => f.url !== file.url);
        selected = null;
        renderDetails();
        renderItems();
      } catch (error) {
        status.dataset.error = '1';
        status.setAttribute('role', 'alert');
        status.textContent = format(t.fmDeleteFailed, { error: errorText(error, t) });
      }
    };

    // ----- new folder / rename -----
    /** A small inline form (name field, OK, cancel) that replaces `target` until it is done. */
    const inlineForm = (target: HTMLElement, value: string, label: string, submitLabel: string, onSubmit: (name: string) => Promise<void>, hint?: string) => {
      const form = el('form', 'wds-fm-inline');
      const input = el('input', 'wds-input');
      input.value = value;
      input.setAttribute('aria-label', label);
      input.placeholder = label;
      const ok = el('button', 'wds-button wds-button-primary', submitLabel);
      ok.type = 'submit';
      const cancelButton = el('button', 'wds-button', t.cancel);
      cancelButton.type = 'button';
      const message = el('p', 'wds-fm-inline-error');
      message.hidden = true;
      message.setAttribute('role', 'alert');
      form.append(input, ok, cancelButton, message);
      if (hint) form.append(el('p', 'wds-hint', hint));
      const finish = () => {
        form.replaceWith(target);
        if (target.isConnected) target.focus?.();
      };
      cancelButton.addEventListener('click', finish);
      form.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          finish();
        }
        // Enter must not reach the details panel (which would insert the file)
        if (e.key === 'Enter') e.stopPropagation();
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = input.value.trim();
        if (!name) return input.focus();
        ok.disabled = true;
        message.hidden = true;
        onSubmit(name)
          .then(() => form.isConnected && form.remove())
          .catch((error) => {
            ok.disabled = false;
            message.textContent = errorText(error, t);
            message.hidden = false;
            input.focus();
          });
      });
      target.replaceWith(form);
      input.focus();
      input.select();
      return form;
    };

    const createFolder = () => {
      if (uploads.querySelector('.wds-fm-inline')) return;
      const anchor = el('span');
      uploads.prepend(anchor);
      inlineForm(anchor, '', t.fmFolderName, t.fmCreate, async (name) => {
        const folder = await this.api.createFolder(this.path, name);
        if (closed) return;
        folders = [...folders.filter((f) => f.path !== folder.path), folder].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
        renderItems();
        folderButton.focus();
      });
      // Cancel puts the anchor back; it is only a placeholder
      const observer = new MutationObserver(() => {
        if (anchor.isConnected) {
          anchor.remove();
          observer.disconnect();
          folderButton.focus();
        }
      });
      observer.observe(uploads, { childList: true });
    };

    const startRename = (file: FileItem, nameEl: HTMLElement, button: HTMLButtonElement) => {
      const ext = /\.[a-z0-9]+$/i.exec(file.name)?.[0] ?? '';
      button.disabled = true;
      inlineForm(nameEl, ext ? file.name.slice(0, -ext.length) : file.name, t.fmNewName, t.save, async (name) => {
        const item = await this.api.rename(file.url, name);
        if (closed) return;
        files = files.map((f) => (f.url === file.url ? { ...f, ...item } : f));
        const renamed = files.find((f) => f.url === item.url) ?? item;
        renderItems();
        select(renamed);
      }, t.fmRenameHint);
      // Cancel restores the name; enable the button again
      const observer = new MutationObserver(() => {
        if (nameEl.isConnected) {
          button.disabled = false;
          observer.disconnect();
        }
      });
      observer.observe(details, { childList: true, subtree: true });
    };

    // ----- submit / close -----
    const submit = () => {
      if (!selected) return;
      const width = widthInput ? parseInt(widthInput.value, 10) : NaN;
      options.onPick({
        file: selected,
        alt: altInput?.value.trim() ?? '',
        width: Number.isFinite(width) && width > 0 ? width : null,
        align: (alignSelect?.value || null) as ImageAlign | null,
        text: textInput?.value.trim() || selected.name,
        caption: !!captionInput?.checked
      });
      close();
    };

    function close(): void {
      if (closed) return;
      closed = true;
      controller?.abort();
      window.clearTimeout(searchTimer);
      if (dialog.open) dialog.close();
      dialog.remove();
      options.onClose?.();
    }

    // ----- events -----
    closeButton.addEventListener('click', close);
    cancel.addEventListener('click', close);
    insert.addEventListener('click', submit);
    dialog.addEventListener('close', close);
    dialog.addEventListener('click', (event) => event.target === dialog && close());
    retry.addEventListener('click', () => {
      status.setAttribute('role', 'status');
      void load(true);
    });
    more.addEventListener('click', () => {
      page++;
      void load(false);
    });
    sort.addEventListener('change', () => {
      this.sort = sort.value as Sort;
      renderItems();
    });
    viewButton.addEventListener('click', () => {
      this.view = this.view === 'grid' ? 'list' : 'grid';
      viewButton.innerHTML = this.view === 'grid' ? icons.list : icons.grid;
      const label = this.view === 'grid' ? t.fmList : t.fmGrid;
      viewButton.setAttribute('aria-label', label);
      viewButton.title = label;
      renderItems();
    });
    search.addEventListener('input', () => {
      window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(() => {
        query = search.value;
        // Everything is loaded and the server does not search: filter locally without a request
        if (!serverSearch && !hasMore) renderItems();
        else void load(true);
      }, 250);
    });
    uploadButton.addEventListener('click', () => fileInput.click());
    folderButton.addEventListener('click', createFolder);
    fileInput.addEventListener('change', () => {
      if (fileInput.files?.length) upload(fileInput.files);
      fileInput.value = '';
    });
    if (this.api.canUpload) {
      let depth = 0;
      browser.addEventListener('dragenter', (e) => {
        if (!e.dataTransfer?.types.includes('Files')) return;
        depth++;
        browser.classList.add('is-dragging');
      });
      browser.addEventListener('dragleave', () => {
        depth = Math.max(0, depth - 1);
        if (!depth) browser.classList.remove('is-dragging');
      });
      browser.addEventListener('dragover', (e) => {
        if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
      });
      browser.addEventListener('drop', (e) => {
        e.preventDefault();
        depth = 0;
        browser.classList.remove('is-dragging');
        if (e.dataTransfer?.files.length) upload(e.dataTransfer.files);
      });
    }
    // Arrow keys move between items (grid aware); Enter on a details field inserts
    list.addEventListener('keydown', (e) => {
      const keys = ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End'];
      if (!keys.includes(e.key)) return;
      const items = [...list.querySelectorAll<HTMLElement>('.wds-fm-item')];
      const index = items.indexOf(document.activeElement as HTMLElement);
      if (index < 0) return;
      e.preventDefault();
      const top = items[0].offsetTop;
      const columns = this.view === 'list' ? 1 : Math.max(1, items.findIndex((item) => item.offsetTop !== top) === -1 ? items.length : items.findIndex((item) => item.offsetTop !== top));
      const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns } as Record<string, number>;
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : Math.min(items.length - 1, Math.max(0, index + step[e.key]));
      items[next].focus();
    });
    details.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') {
        e.preventDefault();
        submit();
      }
    });

    renderCrumbs();
    renderDetails();
    dialog.showModal();
    search.focus();
    void load(true);
    return close;
  }
}

function escapeHtml(value: string): string {
  const span = document.createElement('span');
  span.textContent = value;
  return span.innerHTML;
}
