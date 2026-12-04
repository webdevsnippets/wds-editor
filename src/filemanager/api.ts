/**
 * File list JSON contract v1 (see README "File manager"):
 *   GET  listUrl?path=/&q=&page=1  -> { path, folders: [{name, path}], files: [{url, name, ...}], hasMore }  (or a plain array of files)
 *   POST uploadUrl (multipart: file, path) -> { file: {url, name, ...} }
 *   POST deleteUrl (JSON: {url})            -> { ok: true }
 *   POST folderUrl (JSON: {path, name})     -> { folder: {name, path} }        (optional, 1.6.0)
 *   POST renameUrl (JSON: {url, name})      -> { file: {url, name, ...} }      (optional, 1.6.0; the server keeps the extension)
 *   Errors: any 4xx/5xx, optionally with { error: "message" }.
 * Only files[].url and files[].name are required; everything else is optional.
 */
import { safeUrl, safeImageSrc } from '../sanitize';

export interface FileItem {
  url: string;
  name: string;
  size?: number;
  type?: string;
  width?: number;
  height?: number;
  thumb?: string;
  modified?: string;
}

export interface FolderItem {
  name: string;
  path: string;
}

export interface FileListResult {
  path: string;
  folders: FolderItem[];
  files: FileItem[];
  hasMore: boolean;
  /** The server applied the search itself (it echoed "q"). Otherwise the editor filters by name. */
  serverSearch: boolean;
}

export interface FileManagerOptions {
  /** GET endpoint (or static .json file) returning the file list. Required to enable the file manager. */
  listUrl: string;
  /** Optional multipart POST endpoint for uploads. */
  uploadUrl?: string;
  /**
   * Your own upload code instead of uploadUrl (S3, Firebase, a fetch with extra fields...).
   * Resolve with the uploaded file ({ url, name, size?, width?, height?, type? }); reject to show an error.
   */
  upload?: (file: File, path: string, onProgress: (fraction: number) => void) => Promise<Partial<FileItem> & { url: string; name?: string }>;
  /** Optional JSON POST endpoint for deleting a file. */
  deleteUrl?: string;
  /** Optional JSON POST endpoint for creating a folder: { path, name } -> { folder: { name, path } }. */
  folderUrl?: string;
  /** Optional JSON POST endpoint for renaming a file: { url, name } -> { file }. The server keeps the file extension. */
  renameUrl?: string;
  /** Extra request headers, e.g. a CSRF token. */
  headers?: Record<string, string>;
  /** Send cookies with cross-origin requests. */
  withCredentials?: boolean;
  /** Which files the image button shows. Default "image/*". */
  accept?: string;
}

const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined);

export function normalizeFile(raw: unknown, allowBlob = false): FileItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  // blob: URLs only come from the page's own upload function (previews, demos); they never come from a server list
  const url = allowBlob ? safeImageSrc(str(o.url)) : safeUrl(str(o.url));
  const name = str(o.name);
  if (!url || !name) return null;
  const file: FileItem = { url, name };
  const size = num(o.size), width = num(o.width), height = num(o.height);
  if (size !== undefined) file.size = size;
  if (width !== undefined) file.width = width;
  if (height !== undefined) file.height = height;
  if (str(o.type)) file.type = (o.type as string).toLowerCase();
  const thumb = safeUrl(str(o.thumb));
  if (thumb) file.thumb = thumb;
  if (str(o.modified) && !Number.isNaN(Date.parse(o.modified as string))) file.modified = o.modified as string;
  return file;
}

/** Accepts the full object form or a plain array and drops entries that break the contract. */
export function normalizeList(data: unknown, requestedPath = '/'): FileListResult {
  const o = (Array.isArray(data) ? { files: data } : data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  const files = (Array.isArray(o.files) ? o.files : []).map((f) => normalizeFile(f)).filter((f): f is FileItem => !!f);
  const folders = (Array.isArray(o.folders) ? o.folders : [])
    .map((f) => (f && typeof f === 'object' ? (f as Record<string, unknown>) : {}))
    .filter((f) => str(f.name) && str(f.path))
    .map((f) => ({ name: f.name as string, path: normalizePath(f.path as string) }));
  return {
    path: normalizePath(str(o.path) ?? requestedPath),
    folders,
    files,
    hasMore: o.hasMore === true,
    serverSearch: typeof o.q === 'string'
  };
}

/** "/a//b/" -> "/a/b"; never returns ".." segments. */
export function normalizePath(path: string): string {
  const parts = path.split('/').filter((p) => p && p !== '.' && p !== '..');
  return '/' + parts.join('/');
}

const IMAGE_EXT = /\.(jpe?g|png|gif|webp|avif|svg|bmp|ico)$/i;
const MIME_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif',
  svg: 'image/svg+xml', bmp: 'image/bmp', ico: 'image/x-icon', pdf: 'application/pdf', zip: 'application/zip',
  txt: 'text/plain', csv: 'text/csv', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', mp4: 'video/mp4', mp3: 'audio/mpeg'
};

const extension = (name: string): string => (/\.([a-z0-9]+)$/i.exec(name)?.[1] ?? '').toLowerCase();

export function fileType(file: { name: string; type?: string }): string {
  return file.type || MIME_BY_EXT[extension(file.name)] || '';
}

export function isImage(file: { name: string; type?: string; url?: string }): boolean {
  const type = fileType(file);
  return type ? type.startsWith('image/') : IMAGE_EXT.test(file.url ?? file.name);
}

/** Same rules as <input accept>: "image/*", "application/pdf", ".pdf", comma separated. Empty accepts everything. */
export function matchesAccept(file: { name: string; type?: string }, accept: string | undefined): boolean {
  if (!accept || !accept.trim()) return true;
  const type = fileType(file);
  const ext = '.' + extension(file.name);
  return accept.split(',').some((rule) => {
    const r = rule.trim().toLowerCase();
    if (!r) return false;
    if (r.startsWith('.')) return ext === r;
    if (r.endsWith('/*')) return type.startsWith(r.slice(0, -1));
    return type === r;
  });
}

export function formatSize(bytes: number | undefined): string {
  if (bytes === undefined) return '';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[i]}`;
}

/** code "network" and "response" are shown with translated texts; other errors carry the server's own message. */
export class FileApiError extends Error {
  constructor(
    message: string,
    readonly code?: 'network' | 'response'
  ) {
    super(message);
  }
}

async function readError(response: Response): Promise<string> {
  try {
    const data = await response.clone().json();
    if (data && typeof data.error === 'string') return data.error;
  } catch {
    /* not JSON */
  }
  return `HTTP ${response.status}`;
}

function withQuery(url: string, params: Record<string, string>): string {
  const u = new URL(url, document.baseURI);
  for (const [k, v] of Object.entries(params)) if (v) u.searchParams.set(k, v);
  return u.href;
}

export class FileApi {
  /** Runs before every upload, e.g. to scale down or convert images (images option). */
  prepare: ((file: File) => Promise<File>) | null = null;

  constructor(private readonly options: FileManagerOptions) {}

  get canUpload(): boolean {
    return !!this.options.uploadUrl || typeof this.options.upload === 'function';
  }

  get canDelete(): boolean {
    return !!this.options.deleteUrl;
  }

  private init(extra: RequestInit = {}): RequestInit {
    return {
      ...extra,
      credentials: this.options.withCredentials ? 'include' : 'same-origin',
      headers: { Accept: 'application/json', ...this.options.headers, ...(extra.headers as Record<string, string> | undefined) }
    };
  }

  async list(path: string, q: string, page: number, signal?: AbortSignal): Promise<FileListResult> {
    const url = withQuery(this.options.listUrl, { path, q, page: page > 1 ? String(page) : '' });
    let response: Response;
    try {
      response = await fetch(url, { ...this.init(), signal });
    } catch (error) {
      if ((error as Error).name === 'AbortError') throw error;
      throw new FileApiError((error as Error).message || 'Network error', 'network');
    }
    if (!response.ok) throw new FileApiError(await readError(response));
    let data: unknown;
    try {
      data = await response.json();
    } catch {
      throw new FileApiError('Invalid JSON', 'response');
    }
    return normalizeList(data, path);
  }

  /** Multipart upload with progress (XMLHttpRequest, because fetch has no upload progress). */
  upload(file: File, path: string, onProgress?: (fraction: number) => void): Promise<FileItem> {
    if (!this.prepare) return this.uploadAsIs(file, path, onProgress);
    return this.prepare(file)
      .catch(() => file)
      .then((prepared) => this.uploadAsIs(prepared, path, onProgress));
  }

  /** Upload without the prepare step (files that were already edited). */
  uploadAsIs(file: File, path: string, onProgress?: (fraction: number) => void): Promise<FileItem> {
    const { uploadUrl, upload, headers = {}, withCredentials } = this.options;
    if (typeof upload === 'function') {
      return Promise.resolve()
        .then(() => upload(file, path, (fraction) => onProgress?.(fraction)))
        .catch((error: unknown) => {
          throw new FileApiError(error instanceof Error ? error.message : String(error || 'Upload failed'));
        })
        .then((raw) => {
          const item = normalizeFile({ name: file.name, size: file.size, type: file.type, ...raw }, true);
          if (!item) throw new FileApiError('Invalid upload response', 'response');
          return item;
        });
    }
    if (!uploadUrl) return Promise.reject(new FileApiError('Upload is not configured'));
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', new URL(uploadUrl, document.baseURI).href);
      xhr.withCredentials = !!withCredentials;
      xhr.setRequestHeader('Accept', 'application/json');
      for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
      xhr.onerror = () => reject(new FileApiError('Network error', 'network'));
      xhr.onload = () => {
        let data: Record<string, unknown> | null = null;
        try {
          data = JSON.parse(xhr.responseText);
        } catch {
          /* handled below */
        }
        if (xhr.status < 200 || xhr.status >= 300) {
          reject(new FileApiError(typeof data?.error === 'string' ? data.error : `HTTP ${xhr.status}`));
          return;
        }
        const item = normalizeFile(data?.file);
        if (!item) reject(new FileApiError('Invalid upload response', 'response'));
        else resolve(item);
      };
      const form = new FormData();
      form.append('file', file, file.name);
      form.append('path', path);
      xhr.send(form);
    });
  }

  get canCreateFolder(): boolean {
    return !!this.options.folderUrl;
  }

  get canRename(): boolean {
    return !!this.options.renameUrl;
  }

  /** JSON POST to one of the endpoints; resolves with the parsed response. */
  private async post(url: string | undefined, body: unknown, what: string): Promise<Record<string, unknown>> {
    if (!url) throw new FileApiError(`${what} is not configured`);
    let response: Response;
    try {
      response = await fetch(
        new URL(url, document.baseURI).href,
        this.init({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      );
    } catch (error) {
      throw new FileApiError((error as Error).message || 'Network error', 'network');
    }
    if (!response.ok) throw new FileApiError(await readError(response));
    try {
      const data = await response.json();
      return data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }

  async remove(url: string): Promise<void> {
    await this.post(this.options.deleteUrl, { url }, 'Delete');
  }

  /** Creates a folder inside path and resolves with it. */
  async createFolder(path: string, name: string): Promise<FolderItem> {
    const data = await this.post(this.options.folderUrl, { path, name }, 'Create folder');
    const folder = (data.folder ?? {}) as Record<string, unknown>;
    if (!str(folder.name) || !str(folder.path)) throw new FileApiError('Invalid folder response', 'response');
    return { name: folder.name as string, path: normalizePath(folder.path as string) };
  }

  /** Renames a file and resolves with the renamed file (new url). */
  async rename(url: string, name: string): Promise<FileItem> {
    const data = await this.post(this.options.renameUrl, { url, name }, 'Rename');
    const item = normalizeFile(data.file);
    if (!item) throw new FileApiError('Invalid rename response', 'response');
    return item;
  }
}
