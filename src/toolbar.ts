import type { EditorState } from 'prosemirror-state';
import { undoDepth, redoDepth } from 'prosemirror-history';
import { isInTable } from 'prosemirror-tables';
import { schema } from './schema';
import {
  markActive, currentBlock, setBlock, toggle, toggleList, indent, outdent, toggleBlockquote, inside, markValue, setMarkValue, setLineHeight, currentLineHeight,
  setAlign, currentAlign, nearestList, insertHorizontalRule, clearFormatting, linkRange, selectedImage, selectedVideo, selectedShortcode, markColor, type BlockKind
} from './commands';
import type { Messages, MessageKey } from './i18n';
import { icons } from './ui/icons';
import { isRtlElement } from './ui/menu';
import type { WDSEditor } from './editor';

export interface ToolbarButton {
  type: 'button';
  label: MessageKey;
  /** Label text of custom buttons (instead of a message key). */
  text?: string;
  icon: string;
  run: (editor: WDSEditor, button: HTMLButtonElement) => void;
  /** Opens a menu or picker (sets aria-haspopup). */
  popup?: boolean;
  /** Color shown in the icon's bar (CSS variable --wds-swatch). */
  swatch?: (state: EditorState) => string | null;
  active?: (state: EditorState, editor: WDSEditor) => boolean;
  enabled?: (state: EditorState, editor: WDSEditor) => boolean;
  /** Button stays usable in source mode (source toggle, fullscreen). */
  inSource?: boolean;
  shortcut?: string;
  /** The button is left out of the toolbar when this returns false (e.g. "file" without a file manager). */
  available?: (editor: WDSEditor) => boolean;
}

export interface ToolbarSelect {
  type: 'blocks';
}

/** A dropdown of values (font, size, line spacing). The first option ("default") removes the value. */
export interface ToolbarDropdown {
  type: 'select';
  label: MessageKey;
  defaultLabel: MessageKey;
  options: (editor: WDSEditor) => Array<{ value: string; label: string }>;
  /** Current value; null = default, undefined = mixed selection. */
  current: (state: EditorState) => string | null | undefined;
  apply: (editor: WDSEditor, value: string | null) => void;
  enabled?: (state: EditorState) => boolean;
  /** Shows each font name in its own font. */
  preview?: 'family';
}

export type ToolbarItem = ToolbarButton | ToolbarSelect | ToolbarDropdown;

/** A button added with the buttons option or editor.addButton(). */
export interface CustomButton {
  /** Tooltip and accessible name. */
  label: string;
  /** SVG or short text shown on the button (inserted as HTML). Default: the label as text. */
  icon?: string;
  onClick: (editor: WDSEditor, button: HTMLButtonElement) => void;
  /** Shows the button as pressed. Called after every change. */
  isActive?: (editor: WDSEditor) => boolean;
  /** Disables the button when it returns false. Called after every change. */
  isEnabled?: (editor: WDSEditor) => boolean;
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Turns a custom button definition into a toolbar item. */
export function customToolbarItem(def: CustomButton): ToolbarButton {
  if (!def || typeof def.onClick !== 'function' || !def.label) throw new Error('[WDS Editor] A custom button needs a label and an onClick function.');
  return {
    type: 'button',
    label: 'undo',
    text: def.label,
    icon: def.icon ?? `<span class="wds-tool-text">${escapeHtml(def.label)}</span>`,
    run: (editor, button) => def.onClick(editor, button),
    active: def.isActive ? (_s, e) => !!def.isActive!(e) : undefined,
    enabled: def.isEnabled ? (_s, e) => !!def.isEnabled!(e) : undefined
  };
}

const cmd = (command: Parameters<WDSEditor['exec']>[0]) => (editor: WDSEditor) => editor.exec(command);

/** Text starts on the right in right-to-left editors, so "align right" is the default there. */
const startSide = (editor: WDSEditor) => (isRtlElement(editor.root) ? 'right' : 'left');
const alignButton = (align: 'left' | 'center' | 'right' | 'justify'): ToolbarButton => {
  const label = `align${align[0].toUpperCase()}${align.slice(1)}` as 'alignLeft' | 'alignCenter' | 'alignRight' | 'alignJustify';
  return {
    type: 'button',
    label,
    icon: icons[label],
    run: (e) => e.exec(setAlign(align, startSide(e))),
    active: (s, e) => currentAlign(s, startSide(e)) === align,
    enabled: (s, e) => setAlign(align, startSide(e))(s)
  };
};

export const toolbarItems: Record<string, ToolbarItem> = {
  undo: { type: 'button', label: 'undo', icon: icons.undo, shortcut: 'Mod+Z', run: (e) => e.undo(), enabled: (s) => undoDepth(s) > 0 },
  redo: { type: 'button', label: 'redo', icon: icons.redo, shortcut: 'Mod+Y', run: (e) => e.redo(), enabled: (s) => redoDepth(s) > 0 },
  blocks: { type: 'blocks' },
  bold: { type: 'button', label: 'bold', icon: icons.bold, shortcut: 'Mod+B', run: cmd(toggle('strong')), active: (s) => markActive(s, schema.marks.strong) },
  italic: { type: 'button', label: 'italic', icon: icons.italic, shortcut: 'Mod+I', run: cmd(toggle('em')), active: (s) => markActive(s, schema.marks.em) },
  underline: { type: 'button', label: 'underline', icon: icons.underline, shortcut: 'Mod+U', run: cmd(toggle('underline')), active: (s) => markActive(s, schema.marks.underline) },
  strike: { type: 'button', label: 'strike', icon: icons.strike, run: cmd(toggle('strike')), active: (s) => markActive(s, schema.marks.strike) },
  textColor: { type: 'button', label: 'textColor', icon: icons.textColor, popup: true, run: (e, b) => e.openColorPicker('textColor', b), swatch: (s) => markColor(s, 'textColor') },
  highlight: { type: 'button', label: 'highlight', icon: icons.highlight, popup: true, run: (e, b) => e.openColorPicker('highlight', b), swatch: (s) => markColor(s, 'highlight') },
  subscript: { type: 'button', label: 'subscript', icon: icons.subscript, shortcut: 'Mod+,', run: cmd(toggle('subscript')), active: (s) => markActive(s, schema.marks.subscript) },
  superscript: { type: 'button', label: 'superscript', icon: icons.superscript, shortcut: 'Mod+.', run: cmd(toggle('superscript')), active: (s) => markActive(s, schema.marks.superscript) },
  fontFamily: {
    type: 'select',
    label: 'fontFamily',
    defaultLabel: 'fontFamilyDefault',
    preview: 'family',
    options: (e) => e.fontOptions('family'),
    current: (s) => markValue(s, 'fontFamily'),
    apply: (e, v) => e.exec(setMarkValue('fontFamily', v))
  },
  fontSize: {
    type: 'select',
    label: 'fontSize',
    defaultLabel: 'fontSizeDefault',
    options: (e) => e.fontOptions('size'),
    current: (s) => markValue(s, 'fontSize'),
    apply: (e, v) => e.exec(setMarkValue('fontSize', v))
  },
  lineHeight: {
    type: 'select',
    label: 'lineHeight',
    defaultLabel: 'lineHeightDefault',
    options: (e) => e.fontOptions('lineHeight'),
    current: (s) => currentLineHeight(s),
    apply: (e, v) => e.exec(setLineHeight(v)),
    enabled: (s) => setLineHeight(null)(s)
  },
  charmap: { type: 'button', label: 'charmap', icon: icons.charmap, popup: true, run: (e, b) => e.openCharacterMap(b) },
  code: { type: 'button', label: 'code', icon: icons.code, run: cmd(toggle('code')), active: (s) => markActive(s, schema.marks.code) },
  link: { type: 'button', label: 'link', icon: icons.link, shortcut: 'Mod+K', run: (e) => e.openLinkDialog(), active: (s) => !!linkRange(s) },
  image: { type: 'button', label: 'image', icon: icons.image, run: (e) => e.openImageDialog(), active: (s) => !!selectedImage(s) },
  file: { type: 'button', label: 'file', icon: icons.file, run: (e) => e.openFileManager('file'), available: (e) => e.hasFileManager() },
  video: { type: 'button', label: 'video', icon: icons.video, run: (e) => e.openVideoDialog(), active: (s) => !!selectedVideo(s) },
  emoji: { type: 'button', label: 'emoji', icon: icons.emoji, popup: true, run: (e, b) => e.openEmojiPicker(b) },
  template: { type: 'button', label: 'template', icon: icons.template, run: (e) => e.openTemplates(), available: (e) => e.hasTemplates() },
  snippets: { type: 'button', label: 'snippets', icon: icons.snippets, run: (e) => e.openSnippets(), available: (e) => e.hasSnippets() },
  shortcode: { type: 'button', label: 'shortcode', icon: icons.shortcode, popup: true, run: (e, b) => e.openShortcodeMenu(b), active: (s) => !!selectedShortcode(s), available: (e) => e.hasShortcodes() },
  ai: { type: 'button', label: 'ai', icon: icons.ai, popup: true, run: (e, b) => e.openAiMenu(b), available: (e) => e.hasAi() },
  a11y: { type: 'button', label: 'a11yCheck', icon: icons.accessibility, run: (e) => e.openAccessibilityCheck() },
  versions: { type: 'button', label: 'versions', icon: icons.versions, run: (e) => e.openVersions(), available: (e) => e.hasVersions() },
  export: { type: 'button', label: 'export', icon: icons.export, popup: true, inSource: true, run: (e, b) => e.openExportMenu(b) },
  print: { type: 'button', label: 'exportPdf', icon: icons.print, inSource: true, run: (e) => void e.print() },
  find: { type: 'button', label: 'findReplace', icon: icons.search, shortcut: 'Mod+F', run: (e) => e.openFind(), active: (_s, e) => e.isFindOpen() },
  table: { type: 'button', label: 'table', icon: icons.table, popup: true, run: (e, b) => e.openTableMenu(b), active: (s) => isInTable(s) },
  blockquote: { type: 'button', label: 'blockquote', icon: icons.blockquote, run: cmd(toggleBlockquote()), active: (s) => inside(s, schema.nodes.blockquote) },
  bulletList: { type: 'button', label: 'bulletList', icon: icons.bulletList, run: cmd(toggleList(schema.nodes.bullet_list)), active: (s) => nearestList(s) === schema.nodes.bullet_list },
  orderedList: { type: 'button', label: 'orderedList', icon: icons.orderedList, run: cmd(toggleList(schema.nodes.ordered_list)), active: (s) => nearestList(s) === schema.nodes.ordered_list },
  taskList: { type: 'button', label: 'taskList', icon: icons.taskList, run: cmd(toggleList(schema.nodes.task_list)), active: (s) => nearestList(s) === schema.nodes.task_list },
  outdent: { type: 'button', label: 'outdent', icon: icons.outdent, run: cmd(outdent), enabled: (s) => outdent(s) },
  indent: { type: 'button', label: 'indent', icon: icons.indent, run: cmd(indent), enabled: (s) => indent(s) },
  alignLeft: alignButton('left'),
  alignCenter: alignButton('center'),
  alignRight: alignButton('right'),
  alignJustify: alignButton('justify'),
  hr: { type: 'button', label: 'hr', icon: icons.hr, run: cmd(insertHorizontalRule) },
  clear: { type: 'button', label: 'clear', icon: icons.clear, run: cmd(clearFormatting) },
  pasteText: { type: 'button', label: 'pasteText', icon: icons.pasteText, run: (e) => e.togglePlainPaste(), active: (_s, e) => e.isPlainPaste() },
  source: { type: 'button', label: 'source', icon: icons.source, run: (e) => e.toggleSource(), active: (_s, e) => e.isSourceMode(), inSource: true },
  fullscreen: { type: 'button', label: 'fullscreen', icon: icons.fullscreen, run: (e) => e.toggleFullscreen(), active: (_s, e) => e.isFullscreen(), inSource: true }
};

export const DEFAULT_TOOLBAR = [
  'undo', 'redo', '|',
  'blocks', 'fontFamily', 'fontSize', '|',
  'bold', 'italic', 'underline', 'strike', 'subscript', 'superscript', 'code', 'textColor', 'highlight', '|',
  'link', 'image', 'file', 'video', 'emoji', 'charmap', 'table', 'template', 'snippets', 'shortcode', 'blockquote', 'bulletList', 'orderedList', 'taskList', 'outdent', 'indent', '|',
  'alignLeft', 'alignCenter', 'alignRight', 'alignJustify', 'lineHeight', '|',
  'hr', 'clear', 'pasteText', 'a11y', 'ai', 'versions', 'export', '|',
  'source', 'fullscreen'
];

export type ToolbarPreset = 'basic' | 'standard' | 'advanced';

/**
 * Ready-made toolbars by use. Items that need an option (file, template, snippets, shortcode, ai) only show when
 * that option is set.
 * - basic: comments, forum posts, short descriptions
 * - standard: blog posts, CMS pages, product descriptions
 * - advanced: everything (the default toolbar)
 */
export const TOOLBAR_PRESETS: Record<ToolbarPreset, readonly string[]> = {
  basic: [
    'undo', 'redo', '|',
    'bold', 'italic', 'underline', 'strike', '|',
    'link', 'emoji', '|',
    'bulletList', 'orderedList', 'blockquote', '|',
    'clear'
  ],
  standard: [
    'undo', 'redo', '|',
    'blocks', '|',
    'bold', 'italic', 'underline', 'strike', 'textColor', 'highlight', '|',
    'link', 'image', 'file', 'video', 'table', 'emoji', 'template', 'snippets', 'shortcode', '|',
    'bulletList', 'orderedList', 'taskList', 'blockquote', '|',
    'alignLeft', 'alignCenter', 'alignRight', '|',
    'clear', 'a11y', 'ai', 'versions', 'export', '|',
    'source', 'fullscreen'
  ],
  advanced: DEFAULT_TOOLBAR
};

/** Bubble toolbar (above selected text) of each preset. */
export const BUBBLE_PRESETS: Record<ToolbarPreset, readonly string[]> = {
  basic: ['bold', 'italic', '|', 'link'],
  standard: ['bold', 'italic', 'underline', 'strike', 'code', '|', 'link', 'textColor', 'highlight'],
  advanced: ['bold', 'italic', 'underline', 'strike', 'code', '|', 'link', 'textColor', 'highlight']
};

export const isToolbarPreset = (value: unknown): value is ToolbarPreset =>
  value === 'basic' || value === 'standard' || value === 'advanced';

const BLOCK_OPTIONS: Array<[BlockKind, MessageKey]> = [
  ['paragraph', 'paragraph'],
  ['heading1', 'heading1'],
  ['heading2', 'heading2'],
  ['heading3', 'heading3'],
  ['heading4', 'heading4'],
  ['codeBlock', 'codeBlock']
];

const isMac = typeof navigator !== 'undefined' && /Mac|iP(hone|ad|od)/.test(navigator.platform || navigator.userAgent);
const shortcutText = (s: string) => s.replace('Mod', isMac ? '⌘' : 'Ctrl');

/** Builds the toolbar element and returns an update function called on every state change. */
/** Toolbar items of features the lite build leaves out; they are skipped without a warning. */
export const LITE_MISSING = new Set(['emoji', 'charmap', 'find', 'a11y', 'ai', 'versions', 'export', 'print', 'snippets', 'template', 'shortcode']);

export function createToolbar(
  editor: WDSEditor,
  names: string[],
  t: Messages,
  custom: Record<string, ToolbarItem> = {}
): { element: HTMLElement; update: (state: EditorState) => void } {
  const element = document.createElement('div');
  element.className = 'wds-toolbar';
  element.setAttribute('role', 'toolbar');
  element.setAttribute('aria-label', t.toolbarLabel);

  const updaters: Array<(state: EditorState) => void> = [];
  let group = document.createElement('div');
  group.className = 'wds-group';
  element.append(group);

  for (const name of names) {
    if (name === '|') {
      if (group.childElementCount) {
        group = document.createElement('div');
        group.className = 'wds-group';
        element.append(group);
      }
      continue;
    }
    if (__WDS_LITE__ && !custom[name] && LITE_MISSING.has(name)) continue;
    const item = custom[name] ?? toolbarItems[name];
    if (!item) {
      console.warn(`[WDS Editor] Unknown toolbar item "${name}".`);
      continue;
    }

    if (item.type === 'blocks') {
      const select = document.createElement('select');
      select.className = 'wds-select';
      select.dataset.item = name;
      select.setAttribute('aria-label', t.blockType);
      select.title = t.blockType;
      for (const [value, key] of BLOCK_OPTIONS) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = t[key];
        select.append(option);
      }
      const mixed = document.createElement('option');
      mixed.value = '';
      mixed.textContent = '—';
      mixed.hidden = true;
      select.append(mixed);
      select.addEventListener('change', () => {
        if (select.value) editor.exec(setBlock(select.value as BlockKind));
        editor.focus();
      });
      group.append(select);
      updaters.push((state) => {
        select.value = currentBlock(state) ?? '';
        select.disabled = editor.isSourceMode() || editor.isReadOnly();
      });
      continue;
    }

    if (item.type === 'select') {
      const select = document.createElement('select');
      select.className = `wds-select wds-select-${name}`;
      select.dataset.item = name;
      const label = t[item.label];
      select.setAttribute('aria-label', label);
      select.title = label;
      const base = document.createElement('option');
      base.value = '';
      base.textContent = t[item.defaultLabel];
      select.append(base);
      for (const { value, label: text } of item.options(editor)) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = text;
        if (item.preview === 'family') option.style.fontFamily = value;
        select.append(option);
      }
      // Values that are not in the list (pasted content, another editor) are shown as they are
      const extra = document.createElement('option');
      extra.hidden = true;
      select.append(extra);
      const mixed = document.createElement('option');
      mixed.value = '\u0000';
      mixed.textContent = '—';
      mixed.hidden = true;
      select.append(mixed);
      select.addEventListener('change', () => {
        if (select.value !== '\u0000') item.apply(editor, select.value || null);
        editor.focus();
      });
      group.append(select);
      updaters.push((state) => {
        const value = item.current(state);
        if (value === undefined) select.value = '\u0000';
        else if (value === null) select.value = '';
        else {
          const known = [...select.options].some((o) => o !== extra && o.value === value);
          if (!known) {
            extra.value = value;
            extra.textContent = item.preview === 'family' ? value.split(',')[0].replace(/'/g, '') : value;
          }
          select.value = value;
        }
        select.disabled = editor.isSourceMode() || editor.isReadOnly() || (item.enabled ? !item.enabled(state) : false);
      });
      continue;
    }

    if (item.available && !item.available(editor)) continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'wds-button-tool';
    button.innerHTML = item.icon;
    const label = item.text ?? t[item.label];
    button.setAttribute('aria-label', label);
    button.title = item.shortcut ? `${label} (${shortcutText(item.shortcut)})` : label;
    button.dataset.item = name;
    if (item.popup) {
      button.setAttribute('aria-haspopup', 'true');
      button.setAttribute('aria-expanded', 'false');
    }
    // mousedown would move focus out of the editor and lose the selection
    button.addEventListener('mousedown', (event) => event.preventDefault());
    button.addEventListener('click', () => {
      if (button.disabled) return;
      item.run(editor, button);
    });
    group.append(button);
    updaters.push((state) => {
      const blocked = (editor.isSourceMode() && !item.inSource) || (editor.isReadOnly() && !item.inSource);
      button.disabled = blocked || (item.enabled ? !item.enabled(state, editor) : false);
      if (item.swatch) {
        const color = blocked ? null : item.swatch(state);
        if (color) button.style.setProperty('--wds-swatch', color);
        else button.style.removeProperty('--wds-swatch');
      }
      if (item.active) {
        const on = !blocked && item.active(state, editor);
        button.classList.toggle('is-active', on);
        button.setAttribute('aria-pressed', String(on));
      }
    });
  }

  // Roving tabindex: the toolbar is one Tab stop, arrow keys move between controls
  element.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft' && event.key !== 'Home' && event.key !== 'End') return;
    if ((event.target as HTMLElement).tagName === 'SELECT' && (event.key === 'Home' || event.key === 'End')) return;
    const controls = [...element.querySelectorAll<HTMLElement>('button:not([disabled]), select:not([disabled])')];
    const index = controls.indexOf(document.activeElement as HTMLElement);
    if (index < 0) return;
    event.preventDefault();
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? controls.length - 1
          : (index + ((event.key === 'ArrowRight') !== isRtlElement(element) ? 1 : -1) + controls.length) % controls.length;
    controls.forEach((c) => (c.tabIndex = -1));
    controls[next].tabIndex = 0;
    controls[next].focus();
  });

  const update = (state: EditorState) => {
    updaters.forEach((fn) => fn(state));
    const controls = [...element.querySelectorAll<HTMLElement>('button, select')];
    if (!controls.some((c) => c.tabIndex === 0 && !(c as HTMLButtonElement).disabled)) {
      controls.forEach((c) => (c.tabIndex = -1));
      const firstEnabled = controls.find((c) => !(c as HTMLButtonElement).disabled);
      if (firstEnabled) firstEnabled.tabIndex = 0;
    }
  };
  return { element, update };
}
