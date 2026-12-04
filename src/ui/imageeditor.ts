import { icons } from './icons';
import { format, type Messages } from '../i18n';
import {
  loadImage, renderImage, canvasToFile, rotatedSize, centeredCrop, clampCrop, resizeCrop, flipCrop, outputType, mimeFromName,
  type EditState, type ImageFormat, type NormalizedImageOptions, type Rect, type Rotation
} from '../image';

export interface ImageEditorOptions {
  /** The image: a File / Blob, or a URL (another origin needs CORS headers). */
  source: Blob | string;
  /** File name of the original, used for the new file's name. */
  name: string;
  t: Messages;
  options: NormalizedImageOptions;
  /** Text of the save button. */
  saveLabel: string;
  /** Receives the edited image as a File. A rejected promise shows its message and keeps the dialog open. */
  onSave: (file: File) => Promise<void> | void;
  onClose?: () => void;
}

const ASPECTS: Array<[string, number | null]> = [
  ['free', null],
  ['1:1', 1],
  ['4:3', 4 / 3],
  ['3:2', 3 / 2],
  ['16:9', 16 / 9],
  ['3:4', 3 / 4],
  ['9:16', 9 / 16]
];

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const toolButton = (icon: string, label: string): HTMLButtonElement => {
  const button = el('button', 'wds-icon-button');
  button.type = 'button';
  button.innerHTML = icon;
  button.setAttribute('aria-label', label);
  button.title = label;
  return button;
};

let uid = 0;

/** Modal image editor: rotate, flip, crop (free or fixed ratio), width and output format. */
export function openImageEditor(host: HTMLElement, options: ImageEditorOptions): () => void {
  const { t } = options;
  const id = `wds-ie-${++uid}`;
  const dialog = el('dialog', 'wds-dialog wds-ie');
  dialog.setAttribute('aria-labelledby', `${id}-title`);

  const header = el('div', 'wds-dialog-header');
  const title = el('h2', undefined, t.ieTitle);
  title.id = `${id}-title`;
  const closeButton = toolButton(icons.close, t.close);
  header.append(title, closeButton);

  // Tools: rotate, flip, crop ratio, reset
  const tools = el('div', 'wds-ie-tools');
  const rotateLeft = toolButton(icons.rotateLeft, t.ieRotateLeft);
  const rotateRight = toolButton(icons.rotateRight, t.ieRotateRight);
  const flipH = toolButton(icons.flipH, t.ieFlipH);
  const flipV = toolButton(icons.flipV, t.ieFlipV);
  const aspectLabel = el('label', 'wds-ie-field');
  const aspectText = el('span', undefined, t.ieCrop);
  const aspect = el('select', 'wds-input');
  aspect.id = `${id}-aspect`;
  aspectLabel.htmlFor = aspect.id;
  const none = el('option', undefined, t.ieCropNone);
  none.value = 'none';
  aspect.append(none);
  for (const [value] of ASPECTS) {
    const option = el('option', undefined, value === 'free' ? t.ieCropFree : value);
    option.value = value;
    aspect.append(option);
  }
  aspectLabel.append(aspectText, aspect);
  const reset = el('button', 'wds-button wds-ie-reset', t.ieReset);
  reset.type = 'button';
  const group = el('div', 'wds-ie-group');
  group.append(rotateLeft, rotateRight, flipH, flipV);
  tools.append(group, aspectLabel, reset);

  // Stage: preview canvas with the crop box over it
  const stage = el('div', 'wds-ie-stage');
  const frame = el('div', 'wds-ie-frame');
  const preview = el('canvas', 'wds-ie-canvas');
  const box = el('div', 'wds-ie-crop');
  box.tabIndex = 0;
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', t.ieCropBox);
  box.title = t.ieCropKeys;
  for (const corner of ['nw', 'ne', 'sw', 'se'] as const) {
    const handle = el('span', `wds-ie-handle is-${corner}`);
    handle.dataset.corner = corner;
    box.append(handle);
  }
  box.hidden = true;
  frame.append(preview, box);
  const loading = el('p', 'wds-ie-status', t.ieLoading);
  loading.setAttribute('role', 'status');
  stage.append(frame, loading);

  // Output: width x height, format, quality
  const output = el('div', 'wds-ie-output');
  const widthLabel = el('label', 'wds-ie-field');
  const widthText = el('span', undefined, t.imageWidth);
  const widthInput = el('input', 'wds-input wds-ie-width');
  widthInput.id = `${id}-width`;
  widthInput.type = 'number';
  widthInput.min = '1';
  widthInput.inputMode = 'numeric';
  widthLabel.htmlFor = widthInput.id;
  const heightText = el('span', 'wds-ie-height');
  widthLabel.append(widthText, widthInput, heightText);
  const formatLabel = el('label', 'wds-ie-field');
  const formatText = el('span', undefined, t.ieFormat);
  const formatSelect = el('select', 'wds-input');
  formatSelect.id = `${id}-format`;
  formatLabel.htmlFor = formatSelect.id;
  for (const [value, label] of [['keep', t.ieFormatKeep], ['webp', 'WebP'], ['jpeg', 'JPEG'], ['png', 'PNG']] as const) {
    const option = el('option', undefined, label);
    option.value = value;
    formatSelect.append(option);
  }
  formatSelect.value = options.options.format;
  formatLabel.append(formatText, formatSelect);
  const qualityLabel = el('label', 'wds-ie-field');
  const qualityText = el('span', undefined, t.ieQuality);
  const quality = el('input', 'wds-ie-quality');
  quality.id = `${id}-quality`;
  quality.type = 'range';
  quality.min = '40';
  quality.max = '100';
  quality.step = '5';
  quality.value = String(Math.round(options.options.quality * 100));
  qualityLabel.htmlFor = quality.id;
  const qualityValue = el('output', 'wds-ie-quality-value', `${quality.value}%`);
  qualityLabel.append(qualityText, quality, qualityValue);
  output.append(widthLabel, formatLabel, qualityLabel);

  const error = el('p', 'wds-dialog-error');
  error.setAttribute('role', 'alert');
  error.hidden = true;

  const body = el('div', 'wds-dialog-body wds-ie-body');
  body.append(tools, stage, output, error);

  const footer = el('div', 'wds-dialog-footer');
  const spacer = el('span', 'wds-spacer');
  const cancel = el('button', 'wds-button', t.cancel);
  cancel.type = 'button';
  const save = el('button', 'wds-button wds-button-primary', options.saveLabel);
  save.type = 'button';
  save.disabled = true;
  footer.append(spacer, cancel, save);

  dialog.append(header, body, footer);
  host.append(dialog);

  // ----- state -----
  let img: HTMLImageElement | null = null;
  let inputType = typeof options.source === 'string' ? mimeFromName(options.name) : options.source.type || mimeFromName(options.name);
  const state: EditState = { rotation: 0, flipH: false, flipV: false, crop: null };
  let ratio: number | null = null;
  let scale = 1;
  let outWidth = 0;
  let widthEdited = false;
  let closed = false;
  let saving = false;

  const size = () => rotatedSize(img!.naturalWidth, img!.naturalHeight, state.rotation);
  const cropRect = (): Rect => state.crop ?? { x: 0, y: 0, ...(({ width, height }) => ({ w: width, h: height }))(size()) };
  const chosenType = () => outputType(inputType, formatSelect.value as ImageFormat);

  /** Default output width: the crop width, limited by the maxWidth / maxHeight options. */
  const defaultWidth = (crop: Rect) => {
    let w = crop.w;
    if (options.options.maxWidth) w = Math.min(w, options.options.maxWidth);
    if (options.options.maxHeight) w = Math.min(w, Math.round((options.options.maxHeight * crop.w) / crop.h));
    return Math.max(1, w);
  };

  const updateOutput = () => {
    const crop = cropRect();
    if (!widthEdited) outWidth = defaultWidth(crop);
    outWidth = Math.min(Math.max(1, outWidth), crop.w);
    widthInput.max = String(crop.w);
    if (document.activeElement !== widthInput) widthInput.value = String(outWidth);
    heightText.textContent = format(t.ieHeight, { height: String(Math.max(1, Math.round((outWidth * crop.h) / crop.w))) });
    const type = chosenType();
    qualityLabel.hidden = type === 'image/png';
  };

  const placeBox = () => {
    if (!state.crop) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    box.style.left = `${state.crop.x * scale}px`;
    box.style.top = `${state.crop.y * scale}px`;
    box.style.width = `${state.crop.w * scale}px`;
    box.style.height = `${state.crop.h * scale}px`;
    box.setAttribute('aria-description', format(t.ieCropSize, { width: String(state.crop.w), height: String(state.crop.h) }));
  };

  /** Redraws the preview at screen size (the full image, rotated and flipped; the crop is the box). */
  const draw = () => {
    flipH.setAttribute('aria-pressed', String(state.flipH));
    flipV.setAttribute('aria-pressed', String(state.flipV));
    if (!img) return;
    const { width, height } = size();
    const maxW = Math.max(200, stage.clientWidth - 24 || 640);
    const maxH = Math.max(200, Math.min(window.innerHeight * 0.5, 460));
    scale = Math.min(1, maxW / width, maxH / height);
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    const ratioPx = window.devicePixelRatio || 1;
    const canvas = renderImage(img, { ...state, crop: null }, Math.round(w * ratioPx), Math.round(h * ratioPx), 'image/png');
    preview.width = canvas.width;
    preview.height = canvas.height;
    preview.style.width = `${w}px`;
    preview.style.height = `${h}px`;
    preview.getContext('2d')?.drawImage(canvas, 0, 0);
    frame.style.width = `${w}px`;
    frame.style.height = `${h}px`;
    placeBox();
    updateOutput();
  };

  const setAspect = (value: string) => {
    if (!img) return;
    const { width, height } = size();
    if (value === 'none') {
      state.crop = null;
      ratio = null;
    } else {
      ratio = ASPECTS.find(([v]) => v === value)?.[1] ?? null;
      state.crop = ratio ? centeredCrop(width, height, ratio) : { x: Math.round(width * 0.1), y: Math.round(height * 0.1), w: Math.round(width * 0.8), h: Math.round(height * 0.8) };
    }
    widthEdited = false;
    placeBox();
    updateOutput();
  };

  const rotate = (delta: 90 | -90) => {
    state.rotation = (((state.rotation + delta) % 360) + 360) % 360 as Rotation;
    // A new orientation needs a new crop
    if (aspect.value !== 'none') setAspect(aspect.value);
    widthEdited = false;
    draw();
  };

  const flip = (axis: 'h' | 'v') => {
    if (axis === 'h') state.flipH = !state.flipH;
    else state.flipV = !state.flipV;
    if (state.crop) {
      const { width, height } = size();
      state.crop = flipCrop(state.crop, width, height, axis);
    }
    draw();
  };

  rotateLeft.addEventListener('click', () => rotate(-90));
  rotateRight.addEventListener('click', () => rotate(90));
  flipH.addEventListener('click', () => flip('h'));
  flipV.addEventListener('click', () => flip('v'));
  aspect.addEventListener('change', () => setAspect(aspect.value));
  reset.addEventListener('click', () => {
    state.rotation = 0;
    state.flipH = false;
    state.flipV = false;
    state.crop = null;
    aspect.value = 'none';
    ratio = null;
    widthEdited = false;
    formatSelect.value = options.options.format;
    draw();
  });
  widthInput.addEventListener('input', () => {
    const value = parseInt(widthInput.value, 10);
    if (value > 0) {
      outWidth = value;
      widthEdited = true;
      updateOutput();
    }
  });
  widthInput.addEventListener('blur', () => (widthInput.value = String(outWidth)));
  formatSelect.addEventListener('change', updateOutput);
  quality.addEventListener('input', () => (qualityValue.textContent = `${quality.value}%`));

  // ----- crop box: drag to move, corner handles to resize, arrow keys (Shift = resize) -----
  let drag: { mode: 'move' | 'nw' | 'ne' | 'sw' | 'se'; x: number; y: number; start: Rect } | null = null;
  box.addEventListener('pointerdown', (event) => {
    if (!state.crop) return;
    event.preventDefault();
    const corner = (event.target as HTMLElement).dataset.corner as 'nw' | 'ne' | 'sw' | 'se' | undefined;
    drag = { mode: corner ?? 'move', x: event.clientX, y: event.clientY, start: { ...state.crop } };
    box.setPointerCapture(event.pointerId);
    box.focus();
  });
  box.addEventListener('pointermove', (event) => {
    if (!drag || !img) return;
    const { width, height } = size();
    const dx = (event.clientX - drag.x) / scale;
    const dy = (event.clientY - drag.y) / scale;
    state.crop =
      drag.mode === 'move'
        ? clampCrop({ ...drag.start, x: drag.start.x + dx, y: drag.start.y + dy }, width, height)
        : resizeCrop(drag.start, drag.mode, dx, dy, width, height, ratio);
    widthEdited = false;
    placeBox();
    updateOutput();
  });
  const endDrag = () => (drag = null);
  box.addEventListener('pointerup', endDrag);
  box.addEventListener('pointercancel', endDrag);
  box.addEventListener('keydown', (event) => {
    if (!state.crop || !img) return;
    const step = Math.max(1, Math.round(10 / scale));
    const keys: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const move = keys[event.key];
    if (!move) return;
    event.preventDefault();
    const { width, height } = size();
    state.crop = event.shiftKey
      ? resizeCrop(state.crop, 'se', move[0], move[1], width, height, ratio)
      : clampCrop({ ...state.crop, x: state.crop.x + move[0], y: state.crop.y + move[1] }, width, height);
    widthEdited = false;
    placeBox();
    updateOutput();
  });

  // ----- save / close -----
  const close = () => {
    if (closed) return;
    closed = true;
    window.removeEventListener('resize', draw);
    if (dialog.open) dialog.close();
    dialog.remove();
    options.onClose?.();
  };

  save.addEventListener('click', async () => {
    if (!img || saving) return;
    saving = true;
    save.disabled = true;
    error.hidden = true;
    try {
      const crop = cropRect();
      const height = Math.max(1, Math.round((outWidth * crop.h) / crop.w));
      const type = chosenType();
      const canvas = renderImage(img, state, outWidth, height, type);
      const file = await canvasToFile(canvas, options.name, type, Number(quality.value) / 100, '-edited');
      await options.onSave(file);
      close();
    } catch (e) {
      error.textContent = (e as Error)?.name === 'SecurityError' ? t.ieCrossOrigin : format(t.ieSaveFailed, { error: (e as Error)?.message ?? '' });
      error.hidden = false;
      saving = false;
      save.disabled = false;
    }
  });
  cancel.addEventListener('click', close);
  closeButton.addEventListener('click', close);
  dialog.addEventListener('close', close);
  dialog.addEventListener('cancel', (event) => {
    if (drag) event.preventDefault();
  });
  window.addEventListener('resize', draw);

  dialog.showModal();
  loadImage(options.source)
    .then((loaded) => {
      if (closed) return;
      img = loaded;
      if (!inputType) inputType = 'image/png';
      loading.hidden = true;
      save.disabled = false;
      draw();
      rotateRight.focus();
    })
    .catch(() => {
      if (closed) return;
      loading.textContent = t.ieLoadFailed;
      loading.classList.add('is-error');
    });
  return close;
}
