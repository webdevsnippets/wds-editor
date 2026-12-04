// Image editing and upload processing: crop, rotate, flip, resize and format conversion in the browser (canvas).
// The math is kept in pure functions so it can be tested without a canvas.

export type Rotation = 0 | 90 | 180 | 270;
export type ImageFormat = 'keep' | 'webp' | 'jpeg' | 'png';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ImageOptions {
  /** Shows the image editor (crop, rotate, resize, format) in the file manager and the image dialog. Default true. Needs uploadUrl. */
  edit?: boolean;
  /** Uploaded images wider than this are scaled down before upload (px). */
  maxWidth?: number;
  /** Uploaded images taller than this are scaled down before upload (px). */
  maxHeight?: number;
  /** Converts uploaded images: "webp", "jpeg", "png" or "keep" (default). */
  format?: ImageFormat;
  /** Quality of WebP and JPEG output, 0.1 – 1. Default 0.85. */
  quality?: number;
}

export interface NormalizedImageOptions {
  edit: boolean;
  maxWidth: number | null;
  maxHeight: number | null;
  format: ImageFormat;
  quality: number;
}

const positive = (value: unknown): number | null => (typeof value === 'number' && value > 0 && Number.isFinite(value) ? Math.round(value) : null);

export function normalizeImageOptions(options: ImageOptions | undefined): NormalizedImageOptions {
  const format = options?.format && ['keep', 'webp', 'jpeg', 'png'].includes(options.format) ? options.format : 'keep';
  const quality = typeof options?.quality === 'number' && options.quality > 0 ? Math.min(1, Math.max(0.1, options.quality)) : 0.85;
  return { edit: options?.edit !== false, maxWidth: positive(options?.maxWidth), maxHeight: positive(options?.maxHeight), format, quality };
}

const EDITABLE = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/bmp', 'image/avif']);

/** Raster images the canvas can edit. GIF (animation would be lost) and SVG (vector) are left as they are. */
export function canEditType(type: string | undefined, name = ''): boolean {
  if (type) return EDITABLE.has(type.toLowerCase());
  return /\.(jpe?g|png|webp|bmp|avif)$/i.test(name);
}

export function mimeFromName(name: string): string {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase();
  return ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : ext === 'avif' ? 'image/avif' : ext === 'bmp' ? 'image/bmp' : '';
}

/** MIME type of the output: the chosen format, or the input type when the canvas can write it (otherwise PNG). */
export function outputType(inputType: string, format: ImageFormat): string {
  if (format !== 'keep') return `image/${format}`;
  return inputType === 'image/jpeg' || inputType === 'image/webp' || inputType === 'image/png' ? inputType : 'image/png';
}

const EXTENSIONS: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

/** "photo.png" + image/webp -> "photo.webp"; suffix "-edited" -> "photo-edited.webp". */
export function renameFile(name: string, type: string, suffix = ''): string {
  const base = name.replace(/\.[a-z0-9]+$/i, '') || 'image';
  const ext = EXTENSIONS[type] ?? 'png';
  return `${base}${suffix}.${ext}`;
}

/** Width and height after a rotation. */
export function rotatedSize(width: number, height: number, rotation: Rotation): { width: number; height: number } {
  return rotation === 90 || rotation === 270 ? { width: height, height: width } : { width, height };
}

/** The largest rectangle with the given aspect ratio (width / height), centered in the bounds. null = the whole area. */
export function centeredCrop(width: number, height: number, aspect: number | null): Rect {
  if (!aspect) return { x: 0, y: 0, w: width, h: height };
  let w = width;
  let h = w / aspect;
  if (h > height) {
    h = height;
    w = h * aspect;
  }
  return { x: Math.round((width - w) / 2), y: Math.round((height - h) / 2), w: Math.round(w), h: Math.round(h) };
}

/** Keeps a crop inside the image and at least minSize big. */
export function clampCrop(crop: Rect, width: number, height: number, minSize = 8): Rect {
  const w = Math.min(width, Math.max(minSize, Math.round(crop.w)));
  const h = Math.min(height, Math.max(minSize, Math.round(crop.h)));
  const x = Math.min(width - w, Math.max(0, Math.round(crop.x)));
  const y = Math.min(height - h, Math.max(0, Math.round(crop.y)));
  return { x, y, w, h };
}

/**
 * Resizes a crop from one corner (nw, ne, sw, se) by dx / dy, keeping the opposite corner in place.
 * With an aspect ratio the height follows the width.
 */
export function resizeCrop(crop: Rect, corner: 'nw' | 'ne' | 'sw' | 'se', dx: number, dy: number, width: number, height: number, aspect: number | null, minSize = 16): Rect {
  const left = corner === 'nw' || corner === 'sw';
  const top = corner === 'nw' || corner === 'ne';
  const anchorX = left ? crop.x + crop.w : crop.x;
  const anchorY = top ? crop.y + crop.h : crop.y;
  const maxW = left ? anchorX : width - anchorX;
  const maxH = top ? anchorY : height - anchorY;
  let w = Math.min(maxW, Math.max(minSize, crop.w + (left ? -dx : dx)));
  let h = Math.min(maxH, Math.max(minSize, crop.h + (top ? -dy : dy)));
  if (aspect) {
    h = w / aspect;
    if (h > maxH) {
      h = maxH;
      w = h * aspect;
    }
    if (h < minSize) {
      h = minSize;
      w = h * aspect;
    }
  }
  return {
    x: Math.round(left ? anchorX - w : anchorX),
    y: Math.round(top ? anchorY - h : anchorY),
    w: Math.round(w),
    h: Math.round(h)
  };
}

/** Mirrors a crop when the image is flipped. */
export function flipCrop(crop: Rect, width: number, height: number, axis: 'h' | 'v'): Rect {
  return axis === 'h' ? { ...crop, x: width - crop.x - crop.w } : { ...crop, y: height - crop.y - crop.h };
}

/** Output size: the crop scaled down to fit the limits (never scaled up). */
export function fitSize(width: number, height: number, maxWidth: number | null, maxHeight: number | null): { width: number; height: number } {
  let scale = 1;
  if (maxWidth && width > maxWidth) scale = Math.min(scale, maxWidth / width);
  if (maxHeight && height > maxHeight) scale = Math.min(scale, maxHeight / height);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** True when an upload has to be re-encoded: too big, or a different format was asked for. */
export function needsProcessing(file: { type: string; width: number; height: number }, options: NormalizedImageOptions): boolean {
  if (!canEditType(file.type)) return false;
  const size = fitSize(file.width, file.height, options.maxWidth, options.maxHeight);
  if (size.width !== file.width || size.height !== file.height) return true;
  return options.format !== 'keep' && outputType(file.type, options.format) !== file.type;
}

export interface EditState {
  rotation: Rotation;
  flipH: boolean;
  flipV: boolean;
  /** Crop in the coordinates of the rotated image; null = the whole image. */
  crop: Rect | null;
}

// ---------- canvas ----------

/** Loads an image from a Blob or a URL. Images from another origin need CORS headers to be edited. */
export function loadImage(source: Blob | string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = typeof source === 'string' ? source : URL.createObjectURL(source);
    if (typeof source === 'string' && !url.startsWith('data:') && !url.startsWith('blob:')) img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (typeof source !== 'string') URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      if (typeof source !== 'string') URL.revokeObjectURL(url);
      reject(new Error('The image could not be loaded'));
    };
    img.src = url;
  });
}

/**
 * Draws the edited image: rotation and flip, then the crop, scaled to outWidth x outHeight.
 * JPEG output gets a white background (it has no transparency).
 */
export function renderImage(img: HTMLImageElement | HTMLCanvasElement, state: EditState, outWidth: number, outHeight: number, type: string): HTMLCanvasElement {
  const sourceWidth = img instanceof HTMLImageElement ? img.naturalWidth : img.width;
  const sourceHeight = img instanceof HTMLImageElement ? img.naturalHeight : img.height;
  const turned = rotatedSize(sourceWidth, sourceHeight, state.rotation);
  const crop = state.crop ?? { x: 0, y: 0, w: turned.width, h: turned.height };
  const canvas = document.createElement('canvas');
  canvas.width = outWidth;
  canvas.height = outHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available');
  if (type === 'image/jpeg') {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, outWidth, outHeight);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.scale(outWidth / crop.w, outHeight / crop.h);
  ctx.translate(-crop.x, -crop.y);
  // Flip in output space (what the user sees), then rotate the image around its center
  ctx.translate(turned.width / 2, turned.height / 2);
  ctx.scale(state.flipH ? -1 : 1, state.flipV ? -1 : 1);
  ctx.rotate((state.rotation * Math.PI) / 180);
  ctx.drawImage(img, -sourceWidth / 2, -sourceHeight / 2);
  return canvas;
}

export function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The image could not be saved'))), type, quality);
    } catch (error) {
      // A canvas with an image from another origin (no CORS) cannot be exported
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

/** Turns a canvas into a File named after the original; the browser may fall back to PNG when it cannot write WebP. */
export async function canvasToFile(canvas: HTMLCanvasElement, name: string, type: string, quality: number, suffix = ''): Promise<File> {
  const blob = await canvasToBlob(canvas, type, quality);
  const actual = blob.type || type;
  return new File([blob], renameFile(name, actual, suffix), { type: actual, lastModified: Date.now() });
}

/**
 * Scales down and converts an image before upload (maxWidth, maxHeight, format). Other files, GIF and SVG
 * are returned unchanged, and so is the original when the result would only be bigger.
 */
export async function prepareUpload(file: File, options: NormalizedImageOptions): Promise<File> {
  const type = file.type || mimeFromName(file.name);
  if (!canEditType(type) || (!options.maxWidth && !options.maxHeight && options.format === 'keep')) return file;
  let img: HTMLImageElement;
  try {
    img = await loadImage(file);
  } catch {
    return file;
  }
  const meta = { type, width: img.naturalWidth, height: img.naturalHeight };
  if (!needsProcessing(meta, options)) return file;
  const size = fitSize(meta.width, meta.height, options.maxWidth, options.maxHeight);
  const out = outputType(type, options.format);
  const canvas = renderImage(img, { rotation: 0, flipH: false, flipV: false, crop: null }, size.width, size.height, out);
  const result = await canvasToFile(canvas, file.name, out, options.quality);
  const resized = size.width !== meta.width;
  return !resized && result.size >= file.size ? file : result;
}
