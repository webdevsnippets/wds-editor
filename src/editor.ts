import { EditorState, NodeSelection, TextSelection, type Command, type Transaction } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { history, undo, redo, closeHistory } from 'prosemirror-history';
import { Fragment, Slice } from 'prosemirror-model';
import { schema, type ImageAlign } from './schema';
import { parseHtml, serializeHtml, isEmptyDoc, formatHtml } from './html';
import { markdownShortcuts, editorKeymap, baseKeys, placeholder, uploadPlaceholders, uploadKey, findUploadPlaceholder } from './plugins';
import { BUBBLE_PRESETS, createToolbar, customToolbarItem, isToolbarPreset, TOOLBAR_PRESETS, type CustomButton, type ToolbarItem, type ToolbarPreset } from './toolbar';
import { DEFAULT_TEXT_COLORS, DEFAULT_HIGHLIGHT_COLORS, normalizeColor, type Swatch } from './color';
import { markColor, setMarkColor, linkRange, selectedImage, selectedVideo, selectedShortcode, imageToFigure, figureToImage, insertTable, nextCellOrAddRow, previousCell } from './commands';
import {
  tableEditing, isInTable, addRowBefore, addRowAfter, addColumnBefore, addColumnAfter, deleteRow, deleteColumn,
  toggleHeaderRow, toggleHeaderColumn, mergeCells, splitCell, deleteTable
} from 'prosemirror-tables';
import { gapCursor } from 'prosemirror-gapcursor';
import { dropCursor } from 'prosemirror-dropcursor';
import { keymap } from 'prosemirror-keymap';
import { ImageView, FigureView, type ImageViewHooks } from './ui/imageview';
import { showMenu, showTablePicker, showColorPicker, showEmojiPicker, closeMenus, type MenuEntry } from './ui/menu';
import { openTemplateDialog, type Template } from './ui/templates';
import { normalizeShortcodes, shortcodePlugin, convertDocument, ShortcodeView, type ShortcodeDefinition } from './shortcode';
import { resolveMessages, resolveLanguage, isRtl, addLanguage, format, type Messages } from './i18n';
import { cleanPastedHtml, normalizeLinkInput, safeUrl, safeImageSrc } from './sanitize';
import { openDialog } from './ui/dialog';
import { FileApi, isImage, type FileItem, type FileManagerOptions } from './filemanager/api';
import { FileManager } from './filemanager/ui';
import { siteStyles } from './contentcss';
import { VideoView, videoEmbedUrl } from './video';
import { FindPanel, findPlugin } from './find';
import { Autosave, type AutosaveOptions } from './autosave';
import { codeHighlight, CodeBlockView, normalizeLanguages, type CodeLanguage } from './highlight';
import { markdownToHtml, markdownToCleanHtml, docToMarkdown, looksLikeMarkdown, hasSemanticHtml } from './markdown';
import { slashPlugin, type SlashItem } from './ui/slash';
import { BubbleToolbar } from './ui/bubble';
import { InlineChrome } from './ui/inline';
import { openVersionPanel } from './ui/versionpanel';
import { VersionStore, type Version, type VersionOptions } from './versions';
import { printDocument, htmlDocument, absoluteUrls, downloadBlob, fileName } from './print';
import type { DocxImage } from './docx';
import { setBlock, toggleList, toggleBlockquote, insertHorizontalRule } from './commands';
import { icons } from './ui/icons';
import { normalizeImageOptions, prepareUpload, canEditType, type ImageOptions, type NormalizedImageOptions } from './image';
import { openImageEditor } from './ui/imageeditor';
import { checkAccessibility, type A11yIssue } from './a11y';
import { openA11yPanel } from './ui/a11ypanel';
import { toggleHeaderRow as toggleHeaderRowCommand } from 'prosemirror-tables';
import { TaskItemView } from './ui/taskview';
import { BlockToolbar, blockOutline } from './ui/blockbar';
import { openSnippetPicker } from './ui/snippetpicker';
import { normalizeSnippetOptions, type SnippetOptions, type SnippetBlock, type SnippetFramework, type NormalizedSnippetOptions } from './snippets';
import { normalizeAiOptions, type AiOptions, type AiActionId, type AiCustomAction, type AiRequest, type NormalizedAiOptions } from './ai';
import { openAiPanel } from './ui/aipanel';
import { mentionPlugin, normalizeMentions, mentionUrl, collectMentions, type MentionSource, type MentionItem, type NormalizedMentionSource } from './mention';
import { limitPlugin, limitKey, normalizeLimits, docText, textStats, exceeds, fitText, roomLeft, sliceText, type Limits, type TextStats } from './limit';
import { normalizeFontOptions, DEFAULT_FONT_SIZES, DEFAULT_FONT_FAMILIES, DEFAULT_LINE_HEIGHTS, type FontOption } from './fonts';

export type { MentionSource, MentionItem, AiOptions, AiActionId, AiCustomAction, AiRequest };
export type { FileManagerOptions, FileItem, AutosaveOptions, Template, ShortcodeDefinition, CodeLanguage, CustomButton, ImageOptions, A11yIssue, FontOption, SnippetOptions, SnippetBlock, SnippetFramework };

/** An entry of the "/" menu added with the slashItems option or editor.addSlashItem(). */
export interface CustomSlashItem {
  label: string;
  /** SVG or a short text badge. Default: the first letter of the label. */
  icon?: string;
  /** Extra search words. */
  keywords?: string;
  run: (editor: WDSEditor) => void;
}

export type Theme = 'light' | 'dark' | 'auto';

export interface WDSEditorOptions {
  /** CSS selector or element: a <textarea> (recommended, keeps forms working) or any container element. */
  selector?: string | HTMLElement;
  /** Fixed height of the editing area (px number or CSS value). Without it the editor grows with its content. */
  height?: number | string;
  /** Minimum height of the editing area when no fixed height is set. Default 240. */
  minHeight?: number | string;
  /** Initial HTML. Defaults to the textarea value / container content. */
  content?: string;
  placeholder?: string;
  /**
   * "en", "tr", a language file loaded from dist/lang (de, fr, es, pt, it, ru, zh, ja, ar),
   * any language added with WDSEditor.addLanguage, or a messages object. Defaults to the browser language.
   */
  language?: string | Partial<Messages>;
  /** Text direction of the editor. "auto" (default): right-to-left for Arabic and other RTL languages, otherwise inherited from the page. */
  dir?: 'ltr' | 'rtl' | 'auto';
  theme?: Theme;
  /**
   * Ready-made setup by use: "basic" (comments, forum posts), "standard" (blog posts, CMS pages) or "advanced"
   * (everything, the default). It picks the toolbar, the bubble toolbar and whether the "/" menu is on
   * ("basic" turns it off). The toolbar, bubbleToolbar and slashMenu options still win when you set them.
   */
  preset?: ToolbarPreset;
  /**
   * A preset name ("basic", "standard", "advanced"; "default" is the preset option's toolbar), a space separated
   * string ("bold italic | link") or an array of item names. "|" groups items.
   * Start from a preset: [...WDSEditor.presets.standard, '|', 'myButton'].
   */
  toolbar?: 'default' | ToolbarPreset | string | string[] | false;
  /**
   * @deprecated Since 1.6.0 the "Powered by WDS Editor" link is always shown; this option is ignored.
   * The editor is free, and the small link in the status bar is how it is paid for.
   */
  branding?: boolean;
  /**
   * Inline mode: edit an element of the page in place (not a textarea). There is no frame; the content keeps the
   * page's own styles and the toolbar floats above the element while it has focus. height, minHeight, contentCss and
   * the fullscreen button do not apply.
   */
  inline?: boolean;
  /**
   * Version history: snapshots in the browser's localStorage every few minutes while writing, when the form is sent
   * and on demand, with a "versions" toolbar button to compare and restore them. true or { key, max, interval }.
   */
  versions?: boolean | VersionOptions;
  /**
   * Word, PDF and HTML export ("export" toolbar menu, exportDocx(), print(), downloadHtml()).
   * title: document title and file name (default: the first heading); pageSize 'a4' (default) or 'letter';
   * loadImage: loads images for Word files yourself (default fetch(), so images from other sites need CORS).
   */
  export?: ExportOptions;
  /** Show the word / character counter. Default true. */
  wordCount?: boolean;
  /**
   * Maximum number of characters (counted like the status bar: spaces count, line breaks do not). Typing stops at the
   * limit and longer pastes are cut. Content loaded above the limit can still be shortened. The server must check too.
   */
  maxLength?: number;
  /** Maximum number of words, with the same behavior as maxLength. */
  maxWords?: number;
  /**
   * @mentions and #tags: { trigger: '@', source: '/api/users' | items | (query) => items, url: '/users/{id}' }, or a list
   * of them (one per trigger). Chosen items become chips; the HTML is <a class="mention" data-mention="@" data-id="…">.
   */
  mentions?: MentionSource | MentionSource[];
  /**
   * AI assistant with your own server: { url } (POST { action, text, prompt?, language? }, answer Markdown as JSON
   * { text } or a stream) or { request(req, signal) }. Improve, fix, shorten, translate, continue writing, ask anything.
   * The API key stays on your server. See README "AI assistant".
   */
  ai?: AiOptions;
  readOnly?: boolean;
  /** Font size list: CSS sizes ("18px", "1.25rem") or { value, label }. Default 12px – 48px. */
  fontSizes?: Array<string | FontOption>;
  /** Font list: font stacks ("Georgia, serif") or { value, label }. Default: 9 fonts that need no web font. */
  fontFamilies?: Array<string | FontOption>;
  /** Line spacing list: numbers ("1.5") or lengths, or { value, label }. Default 1, 1.15, 1.5, 1.75, 2. */
  lineHeights?: Array<string | FontOption>;
  /** Color palettes: hex colors or {color, name}. Defaults: 10 text colors, 6 highlight colors. */
  colors?: { text?: Array<string | Swatch>; highlight?: Array<string | Swatch> };
  /**
   * Stylesheet URLs of the site where the HTML is published (your site CSS, Bootstrap from a CDN, a compiled Tailwind file).
   * The content area is shown with them and the rest of the page is not affected. See README "Site styles".
   */
  contentCss?: string | string[];
  /** CSS text for the content area, scoped like contentCss. */
  contentStyle?: string;
  /** Classes for the content element: "prose" for Tailwind Typography, or the class your site puts around articles. */
  contentClass?: string;
  /** Enables the file manager (image / file buttons, paste and drop uploads). See README "File manager". */
  fileManager?: FileManagerOptions;
  /**
   * Shortcode names ("gallery") or { name, label, insert }. Matching [codes] are shown as chips that cannot be broken
   * by accident; the HTML keeps them as text. The shortcode button inserts them.
   */
  shortcodes?: Array<string | ShortcodeDefinition>;
  /** Content templates for the template button: { title, description?, html } or { title, url } (HTML loaded on demand). */
  templates?: Template[];
  /**
   * Snippet library: ready content blocks (callouts, cards, pricing, FAQ…) from webdevsnippets.com, written with
   * Bootstrap 5, Bootstrap 6 or Tailwind classes; the text stays editable. true or { framework, url, loadCss }.
   * Without contentCss the content area loads the framework CSS. See README "Snippet library".
   */
  snippets?: boolean | SnippetOptions;
  /**
   * Keeps a draft in localStorage and offers to restore it when the page is opened again.
   * true, or { key, delay, expires }. Submitting the form removes the draft. See README "Autosave".
   */
  autosave?: boolean | AutosaveOptions;
  /**
   * Languages of the code block picker: names from the built-in list ("javascript", "php") or { value, label }.
   * The HTML is <pre><code class="language-x">, ready for Prism or highlight.js. Default: 19 common languages.
   */
  codeLanguages?: Array<string | CodeLanguage>;
  /** Syntax colors in code blocks while editing (the HTML stays plain). Default true. */
  codeHighlight?: boolean;
  /** Pasted plain text that looks like Markdown becomes formatted content. Default true. */
  markdownPaste?: boolean;
  /** "/" at the start of a paragraph opens a menu of blocks to insert. Default true. */
  slashMenu?: boolean;
  /** Small toolbar above selected text: item names like the toolbar option, or false. */
  bubbleToolbar?: string | string[] | false;
  /**
   * Your own toolbar buttons: { name: { label, icon?, onClick(editor), isActive?, isEnabled? } }.
   * With the default toolbar they are added before "source"; otherwise list their names in the toolbar option.
   */
  buttons?: Record<string, CustomButton>;
  /** Your own entries for the "/" menu: [{ label, icon?, keywords?, run(editor) }]. */
  slashItems?: CustomSlashItem[];
  /**
   * Image editing and upload processing: { edit, maxWidth, maxHeight, format, quality }.
   * The image editor (crop, rotate, flip, resize, WebP) needs fileManager.uploadUrl.
   */
  images?: ImageOptions;
  onChange?: (html: string, editor: WDSEditor) => void;
}

export interface ExportOptions {
  title?: string;
  pageSize?: 'a4' | 'letter';
  loadImage?: (src: string) => Promise<DocxImage | null>;
}

export type ExportFormat = 'docx' | 'pdf' | 'html';

export type EditorEvent = 'change' | 'focus' | 'blur' | 'init' | 'destroy' | 'upload' | 'fileSelect' | 'limit' | 'versionRestore' | 'export';
/**
 * "upload" and "fileSelect" pass the file object ({url, name, ...}) as the second argument;
 * "limit" (a change was refused by maxLength / maxWords) passes { words, characters };
 * "export" passes { format: 'docx' | 'pdf' | 'html', filename? }.
 */
type Listener = (editor: WDSEditor, detail?: unknown) => void;

export interface ImageAttrs {
  src: string;
  alt?: string;
  title?: string | null;
  width?: number | null;
  height?: number | null;
  align?: ImageAlign | null;
}

const instances = new WeakMap<HTMLElement, WDSEditor>();

const cssSize = (value: number | string | undefined): string | undefined =>
  value === undefined ? undefined : typeof value === 'number' ? `${value}px` : value;

function parseToolbar(value: WDSEditorOptions['toolbar'], preset: ToolbarPreset = 'advanced'): string[] {
  if (value === false) return [];
  if (value === undefined || value === 'default') return [...TOOLBAR_PRESETS[preset]];
  if (isToolbarPreset(value)) return [...TOOLBAR_PRESETS[value]];
  if (Array.isArray(value)) return [...value];
  return value.split(/\s+/).filter(Boolean);
}

/** The preset option, checked (unknown names fall back to "advanced" with a warning). */
function presetOf(options: WDSEditorOptions): ToolbarPreset {
  const value = options.preset;
  if (value === undefined || isToolbarPreset(value)) return value ?? 'advanced';
  console.warn(`[WDS Editor] Unknown preset "${String(value)}"; using "advanced".`);
  return 'advanced';
}

export class WDSEditor {
  static readonly version = __WDS_VERSION__;
  /** True in the lite build (wds-editor.lite.min.js), which leaves out Markdown, AI, export and other extras. */
  static readonly lite = __WDS_LITE__;

  /** Toolbar item lists of the presets, to start your own toolbar from: [...WDSEditor.presets.basic, 'image']. */
  static readonly presets = TOOLBAR_PRESETS;

  /** Adds or extends a UI language: WDSEditor.addLanguage('de', { bold: 'Fett' }). */
  static readonly addLanguage = addLanguage;

  /** Creates (or returns the existing) editor for the first element matching options.selector. */
  static init(options: WDSEditorOptions): WDSEditor {
    const target = typeof options.selector === 'string' ? document.querySelector<HTMLElement>(options.selector) : options.selector;
    if (!target) throw new Error(`[WDS Editor] No element matches "${String(options.selector)}".`);
    return instances.get(target) ?? new WDSEditor(target, options);
  }

  /** Creates editors for every element matching options.selector. */
  static initAll(options: WDSEditorOptions & { selector: string }): WDSEditor[] {
    return [...document.querySelectorAll<HTMLElement>(options.selector)].map((el) => instances.get(el) ?? new WDSEditor(el, options));
  }

  /** Returns the editor attached to an element (or selector), if any. */
  static get(target: string | HTMLElement): WDSEditor | undefined {
    const el = typeof target === 'string' ? document.querySelector<HTMLElement>(target) : target;
    return el ? instances.get(el) : undefined;
  }

  readonly root: HTMLElement;
  readonly view: EditorView;
  readonly t: Messages;

  private readonly target: HTMLElement;
  private readonly textarea: HTMLTextAreaElement | null;
  private readonly options: WDSEditorOptions;
  private readonly contentWrap: HTMLElement;
  private readonly sourceArea: HTMLTextAreaElement;
  private readonly counter: HTMLElement | null;
  private toolbar: { element: HTMLElement; update: (state: EditorState) => void };
  private toolbarNames: string[];
  private readonly preset: ToolbarPreset;
  private readonly customItems: Record<string, ToolbarItem> = {};
  private readonly customSlash: CustomSlashItem[] = [];
  private readonly imageOptions: NormalizedImageOptions;
  private readonly listeners = new Map<EditorEvent, Set<Listener>>();
  private readonly originalContent: string;
  private readonly fileManager: FileManager | null;
  private readonly findPanel: FindPanel;
  private readonly autosave: Autosave | null;
  private readonly shortcodes: ShortcodeDefinition[];
  private readonly bubble: BubbleToolbar | null;
  private readonly blockbar: BlockToolbar;
  private readonly snippets: NormalizedSnippetOptions | null;
  private readonly limits: Limits | null;
  private readonly mentions: NormalizedMentionSource[];
  private readonly ai: NormalizedAiOptions | null;
  private notice: HTMLElement | null = null;
  private noticeTimer = 0;
  private readonly onFormSubmit = () => {
    this.syncTarget();
    this.autosave?.clear();
    this.versions?.save(this.getHTML(), 'submit');
  };
  private readonly onPageHide = () => {
    if (!this.destroyed) this.versions?.leave(this.getHTML());
  };
  private versions: VersionStore | null = null;
  private openedHtml = '';
  private readonly onKeydown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && this.fullscreen) this.toggleFullscreen();
  };
  private readonly inline: boolean;
  private inlinePanel: HTMLElement | null = null;
  private inlineChrome: InlineChrome | null = null;
  private sourceMode = false;
  private plainPaste = false;
  private fullscreen = false;
  private readOnly: boolean;
  private destroyed = false;
  private lastHtml: string;

  constructor(target: HTMLElement, options: WDSEditorOptions = {}) {
    if (instances.has(target)) throw new Error('[WDS Editor] This element already has an editor. Use WDSEditor.get() or destroy() first.');
    this.target = target;
    this.options = options;
    this.t = resolveMessages(options.language);
    this.readOnly = !!options.readOnly;
    this.textarea = target instanceof HTMLTextAreaElement ? target : null;
    this.originalContent = this.textarea ? this.textarea.value : target.innerHTML;
    const initial = options.content ?? this.originalContent;
    if (options.inline && this.textarea) console.warn('[WDS Editor] inline works on page elements, not textareas; using the normal editor.');
    this.inline = !!options.inline && !this.textarea;

    // Layout: root > toolbar + content wrap (ProseMirror + source textarea) + status bar
    this.root = document.createElement('div');
    this.root.className = this.inline ? 'wds-editor wds-inline wds-site-styles' : 'wds-editor';
    this.root.dataset.theme = options.theme ?? 'light';
    if (typeof options.language !== 'object') {
      const code = resolveLanguage(options.language);
      this.root.lang = code;
      const dir = options.dir ?? 'auto';
      if (dir === 'rtl' || (dir === 'auto' && isRtl(code))) this.root.dir = 'rtl';
      else if (dir === 'ltr') this.root.dir = 'ltr';
    } else if (options.dir && options.dir !== 'auto') {
      this.root.dir = options.dir;
    }
    // Dialogs are appended to the root so they inherit the theme variables
    this.fileManager = options.fileManager?.listUrl ? new FileManager(this.root, new FileApi(options.fileManager), this.t) : null;
    this.imageOptions = normalizeImageOptions(options.images);
    if (this.fileManager) {
      const images = this.imageOptions;
      if (images.maxWidth || images.maxHeight || images.format !== 'keep') this.fileManager.api.prepare = (file) => prepareUpload(file, images);
      if (images.edit && !__WDS_LITE__) this.fileManager.editImage = (file) => this.editImageFile(file.url, file.name, this.t.ieSaveCopy);
    }
    for (const [name, def] of Object.entries(options.buttons ?? {})) this.customItems[name] = customToolbarItem(def);
    this.preset = presetOf(options);
    // Before the toolbar: its versions button only shows when versions are on
    if (options.versions && __WDS_LITE__) console.warn('[WDS Editor] The versions option is not part of the lite build. Load wds-editor.min.js to use it.');
    if (options.versions && !__WDS_LITE__) {
      this.versions = new VersionStore(
        options.versions === true ? {} : options.versions,
        `${location.pathname}#${target.id || target.getAttribute('name') || 'editor'}`
      );
      window.addEventListener('pagehide', this.onPageHide);
    }
    this.customSlash.push(...(options.slashItems ?? []));

    this.contentWrap = document.createElement('div');
    this.contentWrap.className = 'wds-content-wrap';
    const height = this.inline ? undefined : cssSize(options.height);
    if (this.inline) {
      // The element's own size and the page's styles apply
    } else if (height) {
      this.contentWrap.style.height = height;
      this.root.classList.add('wds-fixed-height');
    } else {
      this.contentWrap.style.minHeight = cssSize(options.minHeight ?? 240)!;
    }

    this.sourceArea = document.createElement('textarea');
    this.sourceArea.className = 'wds-source';
    this.sourceArea.spellcheck = false;
    this.sourceArea.dir = 'ltr'; // HTML code reads left to right in every language
    this.sourceArea.hidden = true;
    this.sourceArea.setAttribute('aria-label', this.t.sourceLabel);

    this.snippets = normalizeSnippetOptions(options.snippets);
    this.limits = normalizeLimits(options.maxLength, options.maxWords);
    this.mentions = normalizeMentions(options.mentions);
    this.ai = normalizeAiOptions(options.ai);
    this.shortcodes = normalizeShortcodes(options.shortcodes);
    const shortcodeNames = this.shortcodes.map((s) => s.name);
    let state = EditorState.create({
      schema,
      doc: parseHtml(initial),
      plugins: [
        ...(this.limits ? [limitPlugin(this.limits, () => this.onLimit())] : []),
        ...(this.mentions.length
          ? [
              mentionPlugin(
                this.root,
                this.mentions,
                { list: this.t.mentionList, loading: this.t.mentionLoading, empty: this.t.noMatches, failed: this.t.mentionFailed, create: this.t.mentionCreate },
                (_view, range, source, item) => this.insertMentionAt(range, source, item)
              )
            ]
          : []),
        ...(shortcodePlugin(schema, shortcodeNames) ? [shortcodePlugin(schema, shortcodeNames)!] : []),
        ...((options.slashMenu ?? this.preset !== 'basic') ? [slashPlugin(this.root, () => this.slashItems(), { menu: this.t.slashMenu })] : []),
        tableEditing(),
        // The lite build has no find panel: Ctrl+F stays the browser's own search
        keymap({ Tab: nextCellOrAddRow, 'Shift-Tab': previousCell, ...(__WDS_LITE__ ? {} : { 'Mod-f': () => (this.openFind(), true) }) }),
        findPlugin(),
        ...(options.codeHighlight !== false ? [codeHighlight()] : []),
        markdownShortcuts(),
        editorKeymap({ link: () => (this.openLinkDialog(), true) }),
        baseKeys(),
        history(),
        placeholder(options.placeholder ?? ''),
        uploadPlaceholders(),
        gapCursor(),
        dropCursor({ class: 'wds-dropcursor', color: false }),
        blockOutline(() => !this.readOnly && !this.sourceMode)
      ]
    });
    if (shortcodeNames.length) state = state.apply(convertDocument(state.tr, schema, shortcodeNames).setMeta('addToHistory', false).setMeta(limitKey, 'skip'));

    // Site styles: the editor's own typography steps aside and the content uses the site's CSS
    // The snippet library brings its framework CSS when the site's own CSS is not given
    const css = options.contentCss ?? this.snippets?.css ?? undefined;
    const site = siteStyles({ css, style: options.contentStyle });
    if (site || options.contentClass !== undefined) this.root.classList.add('wds-site-styles');
    // The scope class sits on the wrapper, so selectors like ".prose h2" match the content element and its children
    if (site) this.contentWrap.classList.add(site.className);
    const contentClass = ['wds-content', options.contentClass?.trim()].filter(Boolean).join(' ');

    const codeLanguages = normalizeLanguages(options.codeLanguages);
    const imageHooks: ImageViewHooks = {
      onEdit: () => this.openImageUrlDialog(),
      resizeLabel: this.t.resizeImage,
      captionPlaceholder: this.t.captionPlaceholder
    };

    this.view = new EditorView(this.contentWrap, {
      state,
      editable: () => !this.readOnly,
      attributes: {
        class: contentClass,
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': this.t.editorLabel
      },
      dispatchTransaction: (tr) => this.dispatch(tr),
      transformPastedHTML: cleanPastedHtml,
      handlePaste: (view, event, slice) => {
        const data = event.clipboardData;
        if (this.limits && this.pasteOverLimit(view.state, slice, data)) return true;
        if (this.plainPaste && data) {
          const text = data.getData('text/plain');
          if (text) {
            view.dispatch(view.state.tr.replaceSelection(plainTextSlice(text)).scrollIntoView());
            return true;
          }
        }
        // Markdown copied as plain text (README files, chat, code editors) becomes formatted content
        if (data && options.markdownPaste !== false && !view.state.selection.$from.parent.type.spec.code) {
          const text = data.getData('text/plain');
          const html = data.getData('text/html');
          if (text && (!html || !hasSemanticHtml(html)) && looksLikeMarkdown(text)) {
            this.insertMarkdown(text);
            return true;
          }
        }
        // Screenshots and copied images arrive as files without text; text pastes (Word, web pages) go the normal way
        if (!data?.files.length || !this.canUploadInline() || data.getData('text/plain')) return false;
        const images = [...data.files].filter((f) => f.type.startsWith('image/'));
        if (!images.length) return false;
        this.uploadFiles(images);
        return true;
      },
      handleDrop: (view, event, _slice, moved) => {
        const files = event.dataTransfer?.files;
        if (moved || !files?.length || !this.canUploadInline()) return false;
        const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
        event.preventDefault();
        this.uploadFiles([...files], pos);
        return true;
      },
      nodeViews: {
        image: (node, view, getPos) => new ImageView(node, view, getPos, imageHooks),
        figure: (node, view, getPos) => new FigureView(node, view, getPos, imageHooks),
        video: (node) => new VideoView(node, () => this.openVideoDialog()),
        task_item: (node, view, getPos) => new TaskItemView(node, view, getPos, this.t.taskDone),
        shortcode: (node) => new ShortcodeView(node, () => this.openShortcodeDialog(), this.t.shortcodeEdit),
        code_block: (node, view, getPos) => new CodeBlockView(node, view, getPos, codeLanguages, { language: this.t.codeLanguage, plain: this.t.codePlain })
      },
      handleDOMEvents: {
        focus: () => (this.root.classList.add('is-focused'), this.emit('focus'), false),
        blur: () => {
          this.root.classList.remove('is-focused');
          this.emit('blur');
          setTimeout(() => {
            if (this.destroyed) return;
            this.bubble?.update();
            this.blockbar.update();
          }, 0);
          return false;
        }
      }
    });
    this.contentWrap.append(this.sourceArea);

    const preset = this.preset;
    this.toolbarNames = parseToolbar(options.toolbar, preset);
    if (this.inline) this.toolbarNames = this.toolbarNames.filter((name) => name !== 'fullscreen');
    if (options.toolbar === undefined || options.toolbar === 'default' || isToolbarPreset(options.toolbar)) this.toolbarNames = withCustomButtons(this.toolbarNames, Object.keys(this.customItems));
    this.toolbar = createToolbar(this, this.toolbarNames, this.t, this.customItems);
    if (this.inline) {
      // Toolbar and status bar float above the element (see InlineChrome)
      this.inlinePanel = document.createElement('div');
      this.inlinePanel.className = 'wds-inline-panel';
      this.root.append(this.inlinePanel);
    }
    if (this.toolbar.element.childElementCount && this.toolbar.element.firstElementChild!.childElementCount) {
      (this.inlinePanel ?? this.root).append(this.toolbar.element);
    }
    const bubbleItems = options.bubbleToolbar === undefined ? (this.ai && preset !== 'basic' ? ['ai', '|', ...BUBBLE_PRESETS[preset]] : [...BUBBLE_PRESETS[preset]]) : parseToolbar(options.bubbleToolbar);
    this.bubble = bubbleItems.length ? new BubbleToolbar(this, this.view, bubbleItems, this.t, this.customItems) : null;
    this.blockbar = new BlockToolbar(this, this.view, this.t);
    this.findPanel = new FindPanel(this.view, this.t, () => this.view.focus());
    this.root.append(this.findPanel.element, this.contentWrap);
    this.autosave = options.autosave
      ? new Autosave(
          options.autosave === true ? {} : options.autosave,
          `${location.pathname}#${target.id || target.getAttribute('name') || 'editor'}`,
          this.root,
          this.contentWrap,
          this.t,
          (html) => this.setHTML(html)
        )
      : null;

    const status = document.createElement('div');
    status.className = 'wds-statusbar';
    this.counter = options.wordCount === false ? null : document.createElement('span');
    if (this.counter) {
      this.counter.className = 'wds-counter';
      this.counter.setAttribute('aria-live', 'off');
      status.append(this.counter);
    }
    {
      const brand = document.createElement('a');
      brand.className = 'wds-branding';
      brand.href = 'https://webdevsnippets.com/wds-editor';
      brand.target = '_blank';
      brand.rel = 'noopener';
      brand.innerHTML = `${escapeText(this.t.poweredBy)} <strong>WDS Editor</strong>`;
      status.append(brand);
    }
    if (status.childElementCount) (this.inlinePanel ?? this.root).append(status);
    if (this.inlinePanel) this.inlineChrome = new InlineChrome(this.root, this.inlinePanel, () => !this.readOnly);

    // Mount: a textarea stays in the form (hidden) and receives the HTML; other elements host the editor
    if (this.textarea) {
      this.textarea.style.display = 'none';
      this.textarea.after(this.root);
      this.textarea.form?.addEventListener('submit', this.onFormSubmit);
    } else {
      target.replaceChildren(this.root);
    }
    document.addEventListener('keydown', this.onKeydown);

    instances.set(target, this);
    this.lastHtml = this.getHTML();
    this.openedHtml = this.lastHtml;
    this.autosave?.check(this.lastHtml);
    this.syncTarget();
    this.refresh();
    this.emit('init');
  }

  // ---------- content ----------

  getHTML(): string {
    if (this.sourceMode) this.applySource();
    return serializeHtml(this.view.state.doc);
  }

  /** Replaces the whole content. The change can be undone. */
  setHTML(html: string): void {
    if (this.sourceMode) this.sourceArea.value = formatHtml(html);
    const doc = parseHtml(html);
    const tr = this.view.state.tr.replaceWith(0, this.view.state.doc.content.size, doc.content);
    // Loading content is not typing: it may be over maxLength, and the user then shortens it
    this.dispatch(tr.setSelection(TextSelection.atStart(tr.doc)).setMeta(limitKey, 'skip'));
  }

  /** The content as Markdown (GitHub flavor). Underline, colors, captions and videos are kept as inline HTML. */
  getMarkdown(): string {
    if (this.sourceMode) this.applySource();
    return docToMarkdown(this.view.state.doc);
  }

  /** Replaces the whole content with Markdown. The change can be undone. */
  setMarkdown(markdown: string): void {
    this.setHTML(markdownToHtml(markdown));
  }

  /** Inserts Markdown at the cursor (replacing the selection). */
  insertMarkdown(markdown: string): void {
    if (this.readOnly || this.sourceMode) return;
    this.insertHTML(markdownToHtml(markdown));
  }

  /** Inserts HTML at the cursor (replacing the selection). */
  insertHTML(html: string): void {
    const doc = parseHtml(html);
    const slice = Slice.maxOpen(doc.content);
    this.dispatch(this.view.state.tr.replaceSelection(slice).scrollIntoView());
  }

  getText(): string {
    // Line breaks and images count as a line break; shortcodes and mentions count with their text
    return docText(this.view.state.doc);
  }

  /** Every @mention / #tag in the content, in order: [{ trigger, id, label, href }]. */
  getMentions(): Array<{ trigger: string; id: string; label: string; href: string | null }> {
    if (this.sourceMode) this.applySource();
    return collectMentions(this.view.state.doc);
  }

  /**
   * Inserts a mention chip at the cursor: insertMention({ id: '42', label: 'Ayşe' }) or with another trigger ('#').
   * The link comes from item.url or the matching source's url template.
   */
  insertMention(item: MentionItem, trigger = '@'): void {
    if (this.readOnly || this.sourceMode || !item?.label) return;
    const source = this.mentions.find((s) => s.trigger === trigger);
    const { from, to } = this.view.state.selection;
    this.insertMentionAt({ from, to }, source ?? normalizeMentions({ trigger, source: [] })[0], item);
  }

  private insertMentionAt(range: { from: number; to: number }, source: NormalizedMentionSource | undefined, item: MentionItem): void {
    if (!source) return;
    const node = schema.nodes.mention.create({
      trigger: source.trigger,
      id: String(item.id ?? item.label).slice(0, 200),
      label: String(item.label).slice(0, 200),
      href: mentionUrl(source.url, item),
      className: source.className
    });
    const { state } = this.view;
    const after = state.doc.textBetween(range.to, Math.min(range.to + 1, state.doc.content.size), '\n', '\n');
    const tr = state.tr.replaceWith(range.from, range.to, node);
    // A space after the chip, unless one is already there
    if (after !== ' ') tr.insertText(' ', range.from + 1);
    tr.setSelection(TextSelection.create(tr.doc, range.from + 2));
    this.dispatch(tr.scrollIntoView());
  }

  /** Word and character count, as shown in the status bar and used by maxLength / maxWords. */
  getStats(): TextStats {
    return textStats(this.getText());
  }

  isEmpty(): boolean {
    return isEmptyDoc(this.view.state.doc);
  }

  // ---------- state ----------

  focus(): void {
    if (this.sourceMode) this.sourceArea.focus();
    else this.view.focus();
  }

  setReadOnly(value: boolean): void {
    this.readOnly = value;
    this.root.classList.toggle('is-readonly', value);
    this.sourceArea.readOnly = value;
    this.view.setProps({}); // re-evaluates editable()
    if (value) this.inlineChrome?.hide();
    this.refresh();
  }

  isReadOnly(): boolean {
    return this.readOnly;
  }

  /** Runs a ProseMirror command against the editor. Returns whether it applied. */
  exec(command: Command): boolean {
    if (this.readOnly || this.sourceMode) return false;
    const done = command(this.view.state, (tr) => this.dispatch(tr), this.view);
    this.view.focus();
    return done;
  }

  undo(): void {
    this.exec(undo);
  }

  redo(): void {
    this.exec(redo);
  }

  // ---------- views ----------

  isSourceMode(): boolean {
    return this.sourceMode;
  }

  toggleSource(): void {
    if (this.sourceMode) {
      this.applySource();
      this.sourceMode = false;
      this.sourceArea.hidden = true;
      this.view.dom.hidden = false;
      this.root.classList.remove('is-source');
      this.view.focus();
    } else {
      this.findPanel.close();
      this.sourceArea.value = formatHtml(serializeHtml(this.view.state.doc));
      this.sourceMode = true;
      this.view.dom.hidden = true;
      this.sourceArea.hidden = false;
      this.root.classList.add('is-source');
      this.sourceArea.focus();
    }
    this.refresh();
  }

  /** Removes the autosave draft, e.g. after saving with fetch instead of a form submit. */
  clearDraft(): void {
    this.autosave?.clear();
  }

  /** Opens the find and replace bar (Ctrl+F / Cmd+F inside the editor). */
  openFind(): void {
    if (this.sourceMode) return;
    this.findPanel.open();
    this.refresh();
  }

  closeFind(): void {
    this.findPanel.close();
  }

  isFindOpen(): boolean {
    return this.findPanel.isOpen;
  }

  isFullscreen(): boolean {
    return this.fullscreen;
  }

  toggleFullscreen(): void {
    if (this.inline) return;
    this.fullscreen = !this.fullscreen;
    this.root.classList.toggle('is-fullscreen', this.fullscreen);
    document.documentElement.classList.toggle('wds-noscroll', this.fullscreen);
    this.refresh();
    this.focus();
  }

  // ---------- link dialog ----------

  openLinkDialog(): void {
    if (this.readOnly || this.sourceMode) return;
    const state = this.view.state;
    const existing = linkRange(state);
    const { from, to, empty } = state.selection;
    const selectedText = empty ? '' : state.doc.textBetween(from, to, ' ');
    const needsText = empty && !existing;
    const t = this.t;

    openDialog(this.root, {
      title: t.link,
      closeLabel: t.close,
      submitLabel: t.save,
      cancelLabel: t.cancel,
      fields: [
        { name: 'href', label: t.linkUrl, type: 'url', value: existing?.href ?? '', placeholder: 'https://' },
        ...(needsText ? [{ name: 'text', label: t.linkText, type: 'text' as const, value: selectedText }] : []),
        { name: 'title', label: t.linkTitle, type: 'text', value: existing?.title ?? '' },
        { name: 'newTab', label: t.linkNewTab, type: 'checkbox', value: existing?.target === '_blank' }
      ],
      extraAction: existing ? { label: t.remove, onClick: () => this.removeLink() } : undefined,
      validate: (values) => (normalizeLinkInput(String(values.href)) ? null : t.linkInvalid),
      onSubmit: (values) => {
        const href = normalizeLinkInput(String(values.href))!;
        const attrs = { href, title: String(values.title).trim() || null, target: values.newTab ? '_blank' : null, class: (existing as { class?: string | null } | null)?.class ?? null };
        const mark = schema.marks.link.create(attrs);
        const current = this.view.state;
        let tr = current.tr;
        if (existing) {
          tr = tr.removeMark(existing.from, existing.to, schema.marks.link).addMark(existing.from, existing.to, mark);
        } else if (needsText) {
          const text = String(values.text ?? '').trim() || href.replace(/^mailto:/, '');
          tr = tr.replaceSelectionWith(schema.text(text, [mark]), false);
        } else {
          tr = tr.addMark(current.selection.from, current.selection.to, mark);
        }
        this.dispatch(tr.scrollIntoView());
      },
      onClose: () => this.view.focus()
    });
  }

  removeLink(): void {
    const range = linkRange(this.view.state);
    if (range) this.dispatch(this.view.state.tr.removeMark(range.from, range.to, schema.marks.link));
  }

  // ---------- video ----------

  /**
   * Inserts a YouTube or Vimeo video (watch page, short link or embed URL) at the cursor.
   * Returns false for other addresses.
   */
  insertVideo(url: string, options: { title?: string; width?: number | null } = {}): boolean {
    const src = videoEmbedUrl(url);
    if (!src || this.readOnly || this.sourceMode) return false;
    const node = schema.nodes.video.create({ src, title: options.title?.trim() ?? '', width: options.width ?? null });
    const tr = this.view.state.tr.replaceSelectionWith(node);
    this.dispatch(tr.scrollIntoView());
    return true;
  }

  /** Video button: edits the selected video or asks for a YouTube / Vimeo address. */
  openVideoDialog(): void {
    if (this.readOnly || this.sourceMode) return;
    const t = this.t;
    const current = selectedVideo(this.view.state);
    const attrs = current?.node.attrs ?? {};
    openDialog(this.root, {
      title: current ? t.videoEdit : t.video,
      closeLabel: t.close,
      submitLabel: current ? t.save : t.insert,
      cancelLabel: t.cancel,
      fields: [
        { name: 'url', label: t.videoUrl, type: 'url', value: (attrs.src as string) ?? '', placeholder: 'https://www.youtube.com/watch?v=…', hint: t.videoHint },
        { name: 'title', label: t.videoTitle, type: 'text', value: (attrs.title as string) ?? '' },
        { name: 'width', label: t.imageWidth, type: 'number', value: attrs.width ? String(attrs.width) : '', placeholder: '560' }
      ],
      validate: (values) => (videoEmbedUrl(String(values.url)) ? null : t.videoInvalid),
      onSubmit: (values) => {
        const width = parseInt(String(values.width), 10);
        const next = { src: videoEmbedUrl(String(values.url))!, title: String(values.title).trim(), width: width > 0 ? Math.min(width, 4000) : null };
        if (current) {
          const tr = this.view.state.tr.setNodeMarkup(current.pos, undefined, next);
          this.dispatch(tr.setSelection(NodeSelection.create(tr.doc, current.pos)).scrollIntoView());
        } else {
          this.insertVideo(next.src, next);
        }
      },
      onClose: () => this.view.focus()
    });
  }

  // ---------- images and files ----------

  /** True when a file manager (listUrl) is configured. */
  hasFileManager(): boolean {
    return !!this.fileManager;
  }

  /** Inserts an image at the cursor (replacing the selection). caption: true wraps it in <figure>. Unsafe sources are ignored. */
  insertImage(attrs: ImageAttrs & { caption?: boolean }): boolean {
    const src = safeImageSrc(attrs.src);
    if (!src || this.readOnly || this.sourceMode) return false;
    const node = schema.nodes.image.create({
      src,
      alt: attrs.alt ?? '',
      title: attrs.title ?? null,
      width: attrs.width ?? null,
      height: attrs.width ? attrs.height ?? null : null,
      align: attrs.align ?? null
    });
    const tr = this.view.state.tr.replaceSelectionWith(node);
    if (attrs.caption) imageToFigure(tr, tr.selection.from - 1, node.attrs);
    this.dispatch(tr.scrollIntoView());
    return true;
  }

  /**
   * Image button: edits the selected image, otherwise opens the file manager (when configured)
   * or the "image by URL" dialog.
   */
  openImageDialog(): void {
    if (this.readOnly || this.sourceMode) return;
    const current = selectedImage(this.view.state);
    if (current || !this.fileManager) this.openImageUrlDialog();
    else this.openFileManager('image');
  }

  /** Opens the file manager. "image" lists images (accept option, default image/*), "file" lists every file. */
  openFileManager(mode: 'image' | 'file' = 'image'): void {
    if (!this.fileManager || this.readOnly || this.sourceMode) return;
    this.fileManager.open({
      mode,
      accept: mode === 'image' ? this.options.fileManager?.accept ?? 'image/*' : '',
      onFromUrl: mode === 'image' ? () => this.openImageUrlDialog() : undefined,
      onUpload: (file) => this.emit('upload', file),
      onPick: ({ file, alt, width, align, text, caption }) => {
        if (mode === 'image' && isImage(file)) this.insertImage({ src: file.url, alt, width, align, caption });
        else this.insertFileLink(file, text);
        this.emit('fileSelect', file);
      },
      onClose: () => this.view.focus()
    });
  }

  /** Dialog for an image by URL, or for editing the selected image (alt text, width, alignment). */
  private openImageUrlDialog(): void {
    const t = this.t;
    const current = selectedImage(this.view.state);
    const attrs = (current?.attrs ?? {}) as Partial<ImageAttrs>;
    openDialog(this.root, {
      title: current ? t.imageEdit : t.image,
      closeLabel: t.close,
      submitLabel: current ? t.save : t.insert,
      cancelLabel: t.cancel,
      fields: [
        { name: 'src', label: t.imageUrl, type: 'url', value: attrs.src ?? '', placeholder: 'https://' },
        { name: 'alt', label: t.imageAlt, type: 'text', value: attrs.alt ?? '', hint: t.imageAltHint },
        { name: 'width', label: t.imageWidth, type: 'number', value: attrs.width ? String(attrs.width) : '' },
        {
          name: 'align',
          label: t.imageAlign,
          type: 'select',
          value: attrs.align ?? '',
          options: [
            { value: '', label: t.alignNone },
            { value: 'left', label: t.alignLeftShort },
            { value: 'center', label: t.alignCenterShort },
            { value: 'right', label: t.alignRightShort }
          ]
        },
        { name: 'caption', label: t.caption, type: 'checkbox', value: !!current?.figure }
      ],
      secondaryAction:
        current && this.canEditImage(String(attrs.src ?? '')) ? { label: t.ieEdit, icon: icons.imageEdit, onClick: () => this.openImageEditor() } : undefined,
      validate: (values) => (safeImageSrc(String(values.src)) && !/^(mailto|tel):/i.test(String(values.src).trim()) ? null : t.imageInvalid),
      onSubmit: (values) => {
        const width = parseInt(String(values.width), 10);
        const next: ImageAttrs = {
          src: safeImageSrc(String(values.src))!,
          alt: String(values.alt).trim(),
          width: width > 0 ? width : null,
          align: (String(values.align) || null) as ImageAlign | null
        };
        const caption = !!values.caption;
        if (current) {
          // Keep the height only while the width is unchanged, otherwise the image would be distorted
          const height = next.width && next.width === attrs.width ? attrs.height ?? null : null;
          const merged = { ...attrs, ...next, height };
          const tr = this.view.state.tr;
          if (caption && !current.figure) imageToFigure(tr, current.pos, merged);
          else if (!caption && current.figure) figureToImage(tr, current.pos, current.node, merged);
          else tr.setNodeMarkup(current.pos, undefined, merged).setSelection(NodeSelection.create(tr.doc, current.pos));
          this.dispatch(tr.scrollIntoView());
        } else {
          this.insertImage({ ...next, caption });
        }
      },
      onClose: () => this.view.focus()
    });
  }

  // ---------- image editor ----------

  /** True when the selected (or given) image can be opened in the image editor: images.edit and an uploadUrl. */
  private canEditImage(src: string): boolean {
    const name = src.split(/[?#]/)[0];
    return !__WDS_LITE__ && !!this.fileManager?.api.canUpload && this.imageOptions.edit && !this.readOnly && canEditType('', name);
  }

  /**
   * Opens the image editor for the selected image (crop, rotate, flip, resize, format). The edited copy is uploaded
   * next to the others and replaces the image; the original file stays on the server.
   */
  openImageEditor(): void {
    if (this.readOnly || this.sourceMode) return;
    const current = selectedImage(this.view.state);
    const src = String(current?.attrs.src ?? '');
    if (!current || !this.canEditImage(src)) return;
    const name = decodeURIComponent(src.split(/[?#]/)[0].split('/').pop() || 'image.png');
    void this.editImageFile(src, name, this.t.save).then((item) => {
      if (!item || this.destroyed) return;
      const node = this.view.state.doc.nodeAt(current.pos);
      if (!node || node.attrs.src !== src) return; // the image was changed or removed meanwhile
      const oldWidth = node.attrs.width as number | null;
      const width = oldWidth && item.width ? Math.min(oldWidth, item.width) : oldWidth;
      const tr = this.view.state.tr.setNodeMarkup(current.pos, undefined, { ...node.attrs, src: item.url, width, height: null });
      this.dispatch(tr.setSelection(NodeSelection.create(tr.doc, current.pos)).scrollIntoView());
      this.emit('upload', item);
    });
  }

  /** Opens the image editor and uploads the result to the current folder. Resolves with the new file, or null. */
  private editImageFile(source: Blob | string, name: string, saveLabel: string): Promise<FileItem | null> {
    const api = this.fileManager?.api;
    if (!api?.canUpload) return Promise.resolve(null);
    return new Promise((resolve) => {
      let result: FileItem | null = null;
      openImageEditor(this.root, {
        source,
        name,
        t: this.t,
        options: this.imageOptions,
        saveLabel,
        onSave: async (file) => {
          result = await api.uploadAsIs(file, this.fileManager!.path);
          // The editor knows the size even when the server does not report it
          const img = await new Promise<{ width: number; height: number } | null>((done) => {
            const probe = new Image();
            const url = URL.createObjectURL(file);
            probe.onload = () => (URL.revokeObjectURL(url), done({ width: probe.naturalWidth, height: probe.naturalHeight }));
            probe.onerror = () => (URL.revokeObjectURL(url), done(null));
            probe.src = url;
          });
          if (img && !result.width) result = { ...result, ...img };
        },
        onClose: () => {
          resolve(result);
          if (!this.destroyed) this.view.focus();
        }
      });
    });
  }

  // ---------- accessibility ----------

  /** Checks the content for accessibility problems (alt text, headings, link text, contrast, tables, video titles). */
  checkAccessibility(): A11yIssue[] {
    if (this.sourceMode) this.applySource();
    return checkAccessibility(this.view.state.doc);
  }

  /** Opens the accessibility check with quick fixes. */
  openAccessibilityCheck(): void {
    if (this.sourceMode) this.toggleSource();
    openA11yPanel(this.root, {
      t: this.t,
      check: () => this.checkAccessibility(),
      onShow: (issue) => {
        const { doc } = this.view.state;
        const node = doc.nodeAt(issue.pos);
        const tr = this.view.state.tr;
        if (node && (node.type === schema.nodes.image || node.type === schema.nodes.figure || node.type === schema.nodes.video || node.type === schema.nodes.table)) {
          tr.setSelection(node.type === schema.nodes.table ? TextSelection.near(doc.resolve(issue.pos + 1)) : NodeSelection.create(doc, issue.pos));
        } else {
          tr.setSelection(TextSelection.create(doc, Math.min(issue.pos + (node?.isTextblock ? 1 : 0), doc.content.size), Math.min(issue.to - (node?.isTextblock ? 1 : 0), doc.content.size)));
        }
        this.dispatch(tr.scrollIntoView());
        this.view.focus();
      },
      onFix: (issue, value) => this.fixAccessibility(issue, value)
    });
  }

  private fixAccessibility(issue: A11yIssue, value?: string): void {
    if (this.readOnly) return;
    const state = this.view.state;
    const node = state.doc.nodeAt(issue.pos);
    if (!node) return;
    if (issue.rule === 'image-alt' && value) this.dispatch(state.tr.setNodeMarkup(issue.pos, undefined, { ...node.attrs, alt: value }));
    else if (issue.rule === 'video-title' && value) this.dispatch(state.tr.setNodeMarkup(issue.pos, undefined, { ...node.attrs, title: value }));
    else if (issue.rule === 'heading-order' && node.type === schema.nodes.heading) {
      this.dispatch(state.tr.setNodeMarkup(issue.pos, undefined, { ...node.attrs, level: Number(issue.data?.expected) || 2 }));
    } else if (issue.rule === 'table-header' && node.type === schema.nodes.table) {
      this.dispatch(state.tr.setSelection(TextSelection.near(state.doc.resolve(issue.pos + 3))));
      toggleHeaderRowCommand(this.view.state, (tr) => this.dispatch(tr));
    }
  }

  // ---------- custom buttons ----------

  /** Adds a button to the toolbar (at the end, before "source" with the default toolbar). */
  addButton(name: string, button: CustomButton): void {
    this.customItems[name] = customToolbarItem(button);
    if (!this.toolbarNames.includes(name)) {
      const index = this.toolbarNames.indexOf('source');
      if (index > 0 && this.toolbarNames[index - 1] === '|') this.toolbarNames.splice(index - 1, 0, '|', name);
      else this.toolbarNames.push(name);
    }
    const next = createToolbar(this, this.toolbarNames, this.t, this.customItems);
    if (this.toolbar.element.isConnected) this.toolbar.element.replaceWith(next.element);
    else if (this.options.toolbar !== false) (this.inlinePanel ?? this.root).prepend(next.element);
    this.toolbar = next;
    this.refresh();
  }

  /** Adds an entry to the "/" menu. */
  addSlashItem(item: CustomSlashItem): void {
    this.customSlash.push(item);
  }

  // ---------- tables ----------

  /** Table button: a size picker outside tables, the row / column menu inside one. */
  openTableMenu(anchor: HTMLElement): void {
    if (this.readOnly || this.sourceMode) return;
    const t = this.t;
    const state = this.view.state;
    if (!isInTable(state)) {
      showTablePicker(anchor, this.root, t.tableInsert, (rows, cols) => format(t.tableSize, { rows: String(rows), cols: String(cols) }), (rows, cols) =>
        this.exec(insertTable(rows, cols))
      );
      return;
    }
    const item = (label: string, command: Command, danger = false) => ({ label, danger, enabled: command(state), run: () => this.exec(command) });
    const entries: MenuEntry[] = [
      item(t.rowAbove, addRowBefore),
      item(t.rowBelow, addRowAfter),
      item(t.colLeft, addColumnBefore),
      item(t.colRight, addColumnAfter),
      '|',
      item(t.deleteRow, deleteRow),
      item(t.deleteCol, deleteColumn),
      '|',
      item(t.headerRow, toggleHeaderRow),
      item(t.headerCol, toggleHeaderColumn),
      item(t.mergeCells, mergeCells),
      item(t.splitCell, splitCell),
      '|',
      item(t.deleteTable, deleteTable, true)
    ];
    showMenu(anchor, this.root, entries, t.table);
  }

  // ---------- colors ----------

  /** Opens the text color or highlight palette under the given toolbar button. */
  openColorPicker(kind: 'textColor' | 'highlight', anchor: HTMLElement): void {
    if (this.readOnly || this.sourceMode) return;
    const t = this.t;
    const custom = kind === 'textColor' ? this.options.colors?.text : this.options.colors?.highlight;
    const swatches = (custom ?? (kind === 'textColor' ? DEFAULT_TEXT_COLORS : DEFAULT_HIGHLIGHT_COLORS))
      .map((s) => (typeof s === 'string' ? { color: s, name: s } : s))
      .map((s) => ({ color: normalizeColor(s.color), label: (t as Record<string, string>)[s.name] ?? s.name }))
      .filter((s): s is { color: string; label: string } => !!s.color);
    showColorPicker(anchor, this.root, {
      label: kind === 'textColor' ? t.textColor : t.highlight,
      removeLabel: kind === 'textColor' ? t.removeColor : t.removeHighlight,
      swatches,
      columns: kind === 'textColor' ? 5 : 6,
      current: markColor(this.view.state, kind),
      onPick: (color) => this.exec(setMarkColor(kind, color))
    });
  }

  // ---------- shortcodes ----------

  hasShortcodes(): boolean {
    return this.shortcodes.length > 0;
  }

  /** Inserts shortcode text ("[gallery id=\"3\"]") at the cursor; configured names become chips. */
  insertShortcode(text: string): void {
    if (this.readOnly || this.sourceMode || !text) return;
    this.dispatch(this.view.state.tr.insertText(text).scrollIntoView());
    this.view.focus();
  }

  /** Shortcode button: edits the selected shortcode, otherwise lists the configured shortcodes. */
  openShortcodeMenu(anchor: HTMLElement): void {
    if (this.readOnly || this.sourceMode) return;
    if (selectedShortcode(this.view.state)) return this.openShortcodeDialog();
    showMenu(
      anchor,
      this.root,
      this.shortcodes.map((def) => ({ label: def.label ?? def.name, run: () => this.insertShortcode(def.insert ?? `[${def.name}]`) })),
      this.t.shortcode
    );
  }

  /** Edits the text of the selected shortcode (double click on a chip). */
  openShortcodeDialog(): void {
    const current = selectedShortcode(this.view.state);
    if (!current || this.readOnly) return;
    const t = this.t;
    openDialog(this.root, {
      title: t.shortcodeEdit,
      closeLabel: t.close,
      submitLabel: t.save,
      cancelLabel: t.cancel,
      fields: [{ name: 'text', label: t.shortcode, type: 'text', value: current.node.attrs.text as string }],
      extraAction: { label: t.remove, onClick: () => this.dispatch(this.view.state.tr.delete(current.pos, current.pos + 1)) },
      validate: (values) => (/^\[[^[\]\n]+\]$/.test(String(values.text).trim()) ? null : t.shortcodeInvalid),
      onSubmit: (values) => {
        const tr = this.view.state.tr.setNodeMarkup(current.pos, undefined, { text: String(values.text).trim() });
        this.dispatch(tr.setSelection(NodeSelection.create(tr.doc, current.pos)));
      },
      onClose: () => this.view.focus()
    });
  }

  // ---------- AI assistant ----------

  hasAi(): boolean {
    return !!this.ai;
  }

  // ---------- version history ----------

  /** True when the versions option is on. */
  hasVersions(): boolean {
    return !!this.versions;
  }

  /** Saved versions, newest first: { id, time, html, words, kind, label? }. */
  getVersions(): Version[] {
    return this.versions?.list() ?? [];
  }

  /** Saves the current content as a version (unless the newest version has the same content). */
  saveVersion(label?: string): Version | null {
    return this.versions?.save(this.getHTML(), 'manual', label) ?? null;
  }

  /** Replaces the content with a saved version. The current content is saved first, and undo brings it back. */
  restoreVersion(id: string): boolean {
    const version = this.versions?.get(id);
    if (!version || this.readOnly) return false;
    if (this.sourceMode) this.toggleSource();
    this.versions!.save(this.getHTML(), 'restore');
    // Its own undo step, even right after typing
    this.dispatch(closeHistory(this.view.state.tr));
    this.setHTML(version.html);
    this.showNotice(this.t.versionRestored);
    this.emit('versionRestore', version);
    return true;
  }

  /** Removes every saved version of this document. */
  clearVersions(): void {
    this.versions?.clear();
  }

  /** Opens the version history dialog. */
  openVersions(): void {
    if (!this.versions) return;
    openVersionPanel(this.root, this.t, {
      list: () => this.getVersions(),
      current: () => this.getHTML(),
      save: () => this.saveVersion(),
      restore: (version) => this.restoreVersion(version.id),
      onClose: () => this.view.focus()
    });
  }

  // ---------- export ----------

  /** Title used for exported files: the export.title option, else the first heading, else "Document". */
  getDocumentTitle(): string {
    if (this.options.export?.title) return this.options.export.title;
    let title = '';
    this.exportDoc().descendants((node) => {
      if (title) return false;
      if (node.type.name === 'heading' && node.textContent.trim()) title = node.textContent.trim();
      return !title;
    });
    return title.slice(0, 120) || 'Document';
  }

  private exportDoc() {
    return this.sourceMode ? parseHtml(this.getHTML()) : this.view.state.doc;
  }

  private exportPage() {
    const css = this.options.contentCss ?? this.snippets?.css ?? undefined;
    return {
      title: this.getDocumentTitle(),
      html: absoluteUrls(this.getHTML(), document.baseURI),
      lang: this.root.lang || document.documentElement.lang || undefined,
      dir: (getComputedStyle(this.root).direction === 'rtl' ? 'rtl' : 'ltr') as 'ltr' | 'rtl',
      css: (Array.isArray(css) ? css : css ? [css] : []).map((href) => new URL(href, document.baseURI).href),
      style: this.options.contentStyle,
      className: this.options.contentClass,
      pageSize: this.options.export?.pageSize
    };
  }

  /**
   * The content as a Word file (.docx Blob), made in the browser. Images are fetched and embedded; the ones that
   * cannot be loaded (other sites without CORS) keep their alt text.
   */
  async exportDocx(): Promise<Blob> {
    const { createDocx, fetchDocxImage } = await import('./docx');
    const load = this.options.export?.loadImage ?? fetchDocxImage;
    let missing = 0;
    const blob = await createDocx(this.exportDoc(), {
      title: this.getDocumentTitle(),
      pageSize: this.options.export?.pageSize,
      rtl: getComputedStyle(this.root).direction === 'rtl',
      baseUrl: document.baseURI,
      loadImage: async (src) => {
        const image = await load(src).catch(() => null);
        if (!image) missing++;
        return image;
      }
    });
    this.lastExportMissing = missing;
    return blob;
  }

  private lastExportMissing = 0;

  /** Saves the content as a Word file. Default name: the document title. */
  async downloadDocx(filename?: string): Promise<void> {
    const name = filename ?? fileName(this.getDocumentTitle(), 'docx');
    try {
      downloadBlob(await this.exportDocx(), name);
    } catch (error) {
      console.error('[WDS Editor] Word export failed:', error);
      this.showNotice(this.t.exportFailed);
      return;
    }
    if (this.lastExportMissing) this.showNotice(format(this.t.exportImagesMissing, { count: this.lastExportMissing }));
    this.emit('export', { format: 'docx', filename: name });
  }

  /** Opens the browser's print dialog with only the content; it offers "Save as PDF". */
  async print(): Promise<void> {
    try {
      await printDocument(this.exportPage());
      this.emit('export', { format: 'pdf' });
    } catch (error) {
      console.error('[WDS Editor] Print failed:', error);
      this.showNotice(this.t.exportFailed);
    }
  }

  /** The content as a complete HTML page (with a small stylesheet, or the contentCss files). */
  getHtmlDocument(): string {
    return htmlDocument(this.exportPage());
  }

  /** Saves the content as an .html file. */
  downloadHtml(filename?: string): void {
    const name = filename ?? fileName(this.getDocumentTitle(), 'html');
    downloadBlob(new Blob([this.getHtmlDocument()], { type: 'text/html;charset=utf-8' }), name);
    this.emit('export', { format: 'html', filename: name });
  }

  /** Opens the export menu (Word, PDF, HTML) under a toolbar button (or another element). */
  openExportMenu(anchor: HTMLElement): void {
    const t = this.t;
    showMenu(
      anchor,
      this.root,
      [
        { label: t.exportDocx, icon: icons.fileWord, run: () => void this.downloadDocx() },
        { label: t.exportPdf, icon: icons.print, run: () => void this.print() },
        { label: t.exportHtml, icon: icons.fileCode, run: () => this.downloadHtml() }
      ],
      t.export
    );
  }

  /** Opens the AI action menu under a toolbar button (or another element). */
  openAiMenu(anchor: HTMLElement): void {
    if (this.readOnly || this.sourceMode || !this.ai) return;
    const entries: MenuEntry[] = this.ai.actions.map((action) =>
      action === '|' ? '|' : typeof action === 'string' ? { label: this.aiLabel(action), run: () => this.runAi(action) } : { label: action.label, run: () => this.runAi('custom', action) }
    );
    showMenu(anchor, this.root, entries, this.t.ai);
  }

  /**
   * Runs an AI action on the selection (or the paragraph with the cursor) and opens the panel with the answer.
   * "continue" writes on from the cursor; "custom" asks for an instruction (or uses custom.prompt).
   */
  runAi(action: AiActionId, custom?: AiCustomAction): void {
    const ai = this.ai;
    if (!ai || this.readOnly || this.sourceMode) return;
    const state = this.view.state;
    const { selection, doc } = state;
    let range: { from: number; to: number };
    let text: string;
    let mode: 'replace' | 'insert' = 'replace';
    if (action === 'continue') {
      range = { from: selection.to, to: selection.to };
      text = rangeMarkdown(doc, 0, selection.to).slice(-ai.maxLength);
      mode = 'insert';
    } else {
      range = selection.empty ? { from: selection.$from.start(), to: selection.$from.end() } : { from: selection.from, to: selection.to };
      if (selection.empty && !selection.$from.parent.isTextblock) range = { from: selection.from, to: selection.from };
      text = range.from < range.to ? rangeMarkdown(doc, range.from, range.to) : '';
      if (!text.trim()) {
        if (action !== 'custom') return this.showNotice(this.t.aiNoText);
        // An instruction in an empty paragraph writes new content there
        range = { from: selection.from, to: selection.from };
        mode = 'insert';
      }
      if (text.length > ai.maxLength) return this.showNotice(format(this.t.aiTooLong, { max: String(ai.maxLength) }));
    }
    const before = doc;
    openAiPanel(this.root, {
      t: this.t,
      ai,
      title: custom?.label ?? this.aiLabel(action),
      action,
      prompt: custom?.prompt,
      text,
      locale: this.root.lang || 'en',
      mode,
      preview: (markdown) => markdownToCleanHtml(markdown),
      onApply: (markdown, where) => {
        if (this.destroyed || this.readOnly) return;
        // The panel is modal, but a script may have changed the content meanwhile: then the answer goes at the cursor
        const current = this.view.state;
        if (current.doc === before) {
          const at = where === 'below' ? range.to : range.from;
          this.dispatch(current.tr.setSelection(TextSelection.create(current.doc, at, where === 'below' ? at : range.to)));
        }
        if (where === 'below') this.insertBlocks(markdownToHtml(markdown));
        else this.insertMarkdown(markdown);
        this.view.focus();
      },
      onClose: () => !this.destroyed && this.view.focus()
    });
  }

  private aiLabel(action: AiActionId): string {
    const t = this.t;
    const labels: Record<AiActionId, string> = {
      improve: t.aiImprove, fix: t.aiFix, shorten: t.aiShorten, lengthen: t.aiLengthen, simplify: t.aiSimplify,
      professional: t.aiProfessional, friendly: t.aiFriendly, summarize: t.aiSummarize, translate: t.aiTranslate,
      continue: t.aiContinue, custom: t.aiCustom
    };
    return labels[action];
  }

  // ---------- snippet library ----------

  hasSnippets(): boolean {
    return !!this.snippets;
  }

  /** Opens the snippet library (snippets option). The chosen block is inserted at the cursor. */
  openSnippets(): void {
    if (this.readOnly || this.sourceMode || !this.snippets) return;
    openSnippetPicker(this.root, this.snippets.url, this.t, (block) => this.insertBlocks(block.html), () => this.view.focus());
  }

  // ---------- templates ----------

  hasTemplates(): boolean {
    return !__WDS_LITE__ && !!this.options.templates?.length;
  }

  /** Opens the template dialog (templates option). The chosen template is inserted at the cursor. */
  openTemplates(): void {
    if (this.readOnly || this.sourceMode || !this.options.templates?.length) return;
    openTemplateDialog(this.root, this.options.templates, this.t, (html) => this.insertBlocks(html), () => this.view.focus());
  }

  /**
   * Inserts HTML as whole blocks: in place of an empty paragraph, otherwise after the block with the cursor
   * (so a template's heading does not merge into the current paragraph).
   */
  insertBlocks(html: string): void {
    if (this.readOnly || this.sourceMode) return;
    const content = parseHtml(html).content;
    const state = this.view.state;
    const $from = state.selection.$from;
    const tr = state.tr;
    let end: number;
    if ($from.depth === 1 && $from.parent.isTextblock && $from.parent.content.size === 0) {
      tr.replaceWith($from.before(), $from.after(), content);
      end = $from.before() + content.size;
    } else {
      const pos = $from.depth >= 1 ? $from.after(1) : state.selection.to;
      tr.insert(pos, content);
      end = pos + content.size;
    }
    tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(end, tr.doc.content.size)), -1));
    this.dispatch(tr.scrollIntoView());
  }

  // ---------- fonts ----------

  private fontLists: Partial<Record<'size' | 'family' | 'lineHeight', Array<Required<FontOption>>>> = {};

  /** The font size, font or line spacing list of the toolbar (fontSizes, fontFamilies, lineHeights options). */
  fontOptions(kind: 'size' | 'family' | 'lineHeight'): Array<Required<FontOption>> {
    if (!this.fontLists[kind]) {
      const o = this.options;
      this.fontLists[kind] =
        kind === 'size'
          ? normalizeFontOptions(o.fontSizes, DEFAULT_FONT_SIZES, 'size')
          : kind === 'family'
            ? normalizeFontOptions(o.fontFamilies, DEFAULT_FONT_FAMILIES, 'family')
            : normalizeFontOptions(o.lineHeights, DEFAULT_LINE_HEIGHTS, 'lineHeight');
    }
    return this.fontLists[kind]!;
  }

  // ---------- special characters ----------

  /** Opens the special character picker (dashes, quotes, currency, math, arrows, accented letters, Greek, symbols). */
  openCharacterMap(anchor: HTMLElement): void {
    if (this.readOnly || this.sourceMode) return;
    const t = this.t;
    void import('./charmap').then(({ CHAR_CATEGORIES, charData, searchChars }) => {
      if (this.destroyed) return;
      const data = charData();
      const icon: Record<string, string> = { typography: '“', currency: '€', math: '±', arrows: '→', latin: 'é', greek: 'Ω', symbols: '©' };
      const labels: Record<string, string> = {
        typography: t.charTypography, currency: t.charCurrency, math: t.charMath, arrows: t.charArrows,
        latin: t.charLatin, greek: t.charGreek, symbols: t.charSymbols
      };
      showEmojiPicker(anchor, this.root, {
        label: t.charmap,
        searchLabel: t.charSearch,
        recentLabel: t.emojiRecent,
        noResults: t.noMatches,
        recentKey: 'wds-editor:char-recent',
        className: 'wds-charmap',
        fullNames: true,
        categories: CHAR_CATEGORIES.map((id) => ({ id, label: labels[id], icon: icon[id], items: data[id] })),
        search: (q) => searchChars(q),
        onPick: (char) => {
          this.dispatch(this.view.state.tr.insertText(char).scrollIntoView());
          this.view.focus();
        }
      });
    });
  }

  // ---------- emoji ----------

  /** Opens the emoji picker under a toolbar button (or another element). */
  openEmojiPicker(anchor: HTMLElement): void {
    if (this.readOnly || this.sourceMode) return;
    void import('./emoji-data').then((module) => !this.destroyed && this.showEmoji(anchor, module));
  }

  private showEmoji(anchor: HTMLElement, { EMOJI_CATEGORIES, emojiData, searchEmoji }: typeof import('./emoji-data')): void {
    const t = this.t;
    const data = emojiData();
    const icon: Record<string, string> = { smileys: '😀', people: '👋', animals: '🐶', food: '🍔', travel: '✈️', activities: '⚽', objects: '💡', symbols: '❤️' };
    const labels: Record<string, string> = {
      smileys: t.emojiSmileys, people: t.emojiPeople, animals: t.emojiNature, food: t.emojiFood,
      travel: t.emojiTravel, activities: t.emojiActivities, objects: t.emojiObjects, symbols: t.emojiSymbols
    };
    showEmojiPicker(anchor, this.root, {
      label: t.emoji,
      searchLabel: t.emojiSearch,
      recentLabel: t.emojiRecent,
      noResults: t.noMatches,
      categories: EMOJI_CATEGORIES.map((id) => ({ id, label: labels[id], icon: icon[id], items: data[id] })),
      search: (q) => searchEmoji(q),
      onPick: (emoji) => {
        this.dispatch(this.view.state.tr.insertText(emoji).scrollIntoView());
        this.view.focus();
      }
    });
  }

  // ---------- paste ----------

  /** When on, pasted content is inserted as plain text (paragraphs and line breaks only). */
  togglePlainPaste(value = !this.plainPaste): void {
    this.plainPaste = value;
    this.refresh();
    this.view.focus();
  }

  isPlainPaste(): boolean {
    return this.plainPaste;
  }

  /** Inserts a link to a file: links the selected text, or inserts the text (default: file name). */
  insertFileLink(file: { url: string; name: string }, text?: string): void {
    const href = safeUrl(file.url);
    if (!href || this.readOnly || this.sourceMode) return;
    const mark = schema.marks.link.create({ href });
    const state = this.view.state;
    const tr = state.selection.empty
      ? state.tr.replaceSelectionWith(schema.text(text || file.name, [mark]), false)
      : state.tr.addMark(state.selection.from, state.selection.to, mark);
    this.dispatch(tr.scrollIntoView());
  }

  private canUploadInline(): boolean {
    return !!this.fileManager?.api.canUpload && !this.readOnly && !this.sourceMode;
  }

  /**
   * Uploads files to the current file manager folder and inserts them at pos (default: the cursor).
   * Images become <img>, other files become links. A placeholder shows where each file will land.
   */
  uploadFiles(files: File[], pos?: number): void {
    if (!this.canUploadInline()) return;
    const api = this.fileManager!.api;
    for (const file of files) {
      const id = {};
      let tr = this.view.state.tr;
      if (pos === undefined && !tr.selection.empty) tr = tr.deleteSelection();
      const at = pos ?? tr.selection.from;
      this.dispatch(tr.setMeta(uploadKey, { add: { id, pos: at } }));
      api
        .upload(file, this.fileManager!.path)
        .then((item) => {
          if (this.destroyed) return;
          const place = findUploadPlaceholder(this.view.state, id);
          if (place === null) return; // the placeholder was deleted while uploading
          const node = isImage(item)
            ? schema.nodes.image.create({ src: item.url, alt: '' })
            : schema.text(item.name, [schema.marks.link.create({ href: item.url })]);
          this.dispatch(this.view.state.tr.replaceWith(place, place, node).setMeta(uploadKey, { remove: { id } }));
          this.emit('upload', item);
        })
        .catch((error: Error) => {
          if (this.destroyed) return;
          this.dispatch(this.view.state.tr.setMeta(uploadKey, { remove: { id } }));
          this.showNotice(format(this.t.fmUploadFailed, { name: file.name, error: error.message }));
        });
    }
  }

  /** Short message over the bottom of the editing area (upload errors). */
  private showNotice(message: string): void {
    if (!this.notice) {
      this.notice = document.createElement('div');
      this.notice.className = 'wds-notice';
      this.notice.setAttribute('role', 'alert');
      this.root.append(this.notice);
    }
    this.notice.textContent = message;
    this.notice.hidden = false;
    window.clearTimeout(this.noticeTimer);
    this.noticeTimer = window.setTimeout(() => this.notice && (this.notice.hidden = true), 6000);
  }

  // ---------- events ----------

  on(event: EditorEvent, listener: Listener): this {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event)!.add(listener);
    return this;
  }

  off(event: EditorEvent, listener: Listener): this {
    this.listeners.get(event)?.delete(listener);
    return this;
  }

  /** Removes the editor and restores the original element (the textarea keeps the latest HTML). */
  destroy(): void {
    if (this.destroyed) return;
    this.emit('destroy');
    const html = this.getHTML();
    this.destroyed = true;
    window.clearTimeout(this.noticeTimer);
    this.autosave?.destroy();
    closeMenus();
    this.bubble?.destroy();
    this.blockbar.destroy();
    this.inlineChrome?.destroy();
    this.view.destroy();
    document.removeEventListener('keydown', this.onKeydown);
    window.removeEventListener('pagehide', this.onPageHide);
    if (this.fullscreen) document.documentElement.classList.remove('wds-noscroll');
    if (this.textarea) {
      this.textarea.form?.removeEventListener('submit', this.onFormSubmit);
      this.textarea.value = html;
      this.textarea.style.display = '';
      this.root.remove();
    } else {
      this.target.innerHTML = html || this.originalContent;
    }
    instances.delete(this.target);
    this.listeners.clear();
  }

  // ---------- internals ----------

  private dispatch(tr: Transaction): void {
    if (this.destroyed) return;
    const state = this.view.state.apply(tr);
    this.view.updateState(state);
    if (tr.docChanged) {
      const html = serializeHtml(state.doc);
      if (html !== this.lastHtml) {
        this.lastHtml = html;
        this.syncTarget(html);
        this.autosave?.schedule(html);
        this.versions?.changed(html, this.openedHtml);
        this.options.onChange?.(html, this);
        this.emit('change');
      }
    }
    this.refresh();
  }

  private applySource(): void {
    const html = this.sourceArea.value;
    const doc = parseHtml(html);
    if (doc.eq(this.view.state.doc)) return;
    const tr = this.view.state.tr.replaceWith(0, this.view.state.doc.content.size, doc.content).setMeta(limitKey, 'skip');
    const state = this.view.state.apply(tr);
    this.view.updateState(state);
    this.lastHtml = serializeHtml(state.doc);
    this.syncTarget(this.lastHtml);
    this.autosave?.schedule(this.lastHtml);
    this.versions?.changed(this.lastHtml, this.openedHtml);
    this.options.onChange?.(this.lastHtml, this);
    this.emit('change');
  }

  private syncTarget(html?: string): void {
    if (this.textarea) this.textarea.value = html ?? this.getHTML();
  }

  private refresh(): void {
    const state = this.view.state;
    this.toolbar.update(state);
    this.findPanel?.update(state, !this.readOnly);
    this.bubble?.update();
    this.blockbar?.update();
    if (this.counter) {
      const { words, characters } = this.getStats();
      const max = this.limits;
      const part = (n: number, limit: number | undefined, label: string) => (limit ? `${n} / ${limit} ${label}` : `${n} ${label}`);
      this.counter.textContent = `${part(words, max?.maxWords, this.t.words)} · ${part(characters, max?.maxLength, this.t.characters)}`;
      if (max) {
        // Share of the tighter limit: the counter turns amber from 90% and red at the limit
        const used = Math.max(max.maxLength ? characters / max.maxLength : 0, max.maxWords ? words / max.maxWords : 0);
        this.counter.classList.toggle('is-near', used >= 0.9 && used < 1);
        this.counter.classList.toggle('is-full', used >= 1);
      }
    }
  }

  /** Entries of the "/" menu; buttons that need an option (file manager, templates) appear only with it. */
  private slashItems(): SlashItem[] {
    const t = this.t;
    const badge = (text: string) => `<b>${text}</b>`;
    const items: Array<SlashItem | false> = [
      { id: 'paragraph', label: t.paragraph, icon: badge('¶'), keywords: 'text p', run: () => this.exec(setBlock('paragraph')) },
      { id: 'heading1', label: t.heading1, icon: badge('H1'), keywords: 'h1 title', run: () => this.exec(setBlock('heading1')) },
      { id: 'heading2', label: t.heading2, icon: badge('H2'), keywords: 'h2 subtitle', run: () => this.exec(setBlock('heading2')) },
      { id: 'heading3', label: t.heading3, icon: badge('H3'), keywords: 'h3', run: () => this.exec(setBlock('heading3')) },
      { id: 'heading4', label: t.heading4, icon: badge('H4'), keywords: 'h4', run: () => this.exec(setBlock('heading4')) },
      { id: 'bulletList', label: t.bulletList, icon: icons.bulletList, keywords: 'ul bullet list', run: () => this.exec(toggleList(schema.nodes.bullet_list)) },
      { id: 'orderedList', label: t.orderedList, icon: icons.orderedList, keywords: 'ol numbered list', run: () => this.exec(toggleList(schema.nodes.ordered_list)) },
      { id: 'taskList', label: t.taskList, icon: icons.taskList, keywords: 'todo task check checklist', run: () => this.exec(toggleList(schema.nodes.task_list)) },
      { id: 'blockquote', label: t.blockquote, icon: icons.blockquote, keywords: 'quote', run: () => this.exec(toggleBlockquote()) },
      { id: 'codeBlock', label: t.codeBlock, icon: icons.code, keywords: 'code pre', run: () => this.exec(setBlock('codeBlock')) },
      { id: 'table', label: t.table, icon: icons.table, keywords: 'table grid', run: () => this.exec(insertTable(3, 3)) },
      { id: 'hr', label: t.hr, icon: icons.hr, keywords: 'hr divider line', run: () => this.exec(insertHorizontalRule) },
      { id: 'image', label: t.image, icon: icons.image, keywords: 'image picture photo', run: () => this.openImageDialog() },
      this.hasFileManager() && { id: 'file', label: t.file, icon: icons.file, keywords: 'file download attachment', run: () => this.openFileManager('file') },
      { id: 'video', label: t.video, icon: icons.video, keywords: 'video youtube vimeo', run: () => this.openVideoDialog() },
      this.hasTemplates() && { id: 'template', label: t.template, icon: icons.template, keywords: 'template', run: () => this.openTemplates() },
      this.hasAi() && { id: 'ai', label: t.aiCustom, icon: icons.ai, keywords: 'ai assistant write generate gpt claude', run: () => this.runAi('custom') },
      this.hasAi() && { id: 'aiContinue', label: t.aiContinue, icon: icons.ai, keywords: 'ai continue write more', run: () => this.runAi('continue') },
      this.hasSnippets() && { id: 'snippets', label: t.snippets, icon: icons.snippets, keywords: 'snippet block library card pricing callout', run: () => this.openSnippets() }
    ];
    const custom = this.customSlash.map((item, i) => ({
      id: `custom-${i}`,
      label: item.label,
      icon: item.icon ?? badge(escapeText(item.label.trim().charAt(0).toUpperCase() || '•')),
      keywords: item.keywords,
      run: () => item.run(this)
    }));
    return [...items.filter((item): item is SlashItem => !!item), ...custom];
  }

  /** A change was refused by maxLength / maxWords. */
  private onLimit(): void {
    if (this.destroyed || !this.limits) return;
    const stats = this.getStats();
    const { maxLength, maxWords } = this.limits;
    const byChars = !!maxLength && (!maxWords || maxLength - stats.characters <= maxWords - stats.words);
    this.showNotice(format(byChars ? this.t.limitCharacters : this.t.limitWords, { max: String(byChars ? maxLength : maxWords) }));
    this.emit('limit', stats);
  }

  /** Pastes that would go over a limit are cut to what still fits (as plain text). Returns true when handled. */
  private pasteOverLimit(state: EditorState, slice: Slice, data: DataTransfer | null): boolean {
    const limits = this.limits!;
    const before = textStats(docText(state.doc));
    const after = textStats(docText(state.tr.replaceSelection(slice).doc));
    if (!exceeds(limits, before, after)) return false;
    const { from, to } = state.selection;
    // What stays around the selection: joined with a space for words (no word merges), without one for characters
    const head = docText(state.doc, 0, from);
    const tail = docText(state.doc, to);
    const kept = { words: textStats(`${head} ${tail}`).words, characters: textStats(head + tail).characters };
    const text = fitText(data?.getData('text/plain') || sliceText(slice), roomLeft(limits, kept));
    if (text) this.dispatch(state.tr.replaceSelection(plainTextSlice(text)).scrollIntoView());
    this.onLimit();
    return true;
  }

  private emit(event: EditorEvent, detail?: unknown): void {
    this.listeners.get(event)?.forEach((listener) => {
      try {
        listener(this, detail);
      } catch (error) {
        console.error(error);
      }
    });
  }
}

/** Default toolbar with the custom buttons as their own group before "source". */
function withCustomButtons(names: string[], custom: string[]): string[] {
  const extra = custom.filter((name) => !names.includes(name));
  if (!extra.length) return names;
  const index = names.indexOf('source');
  if (index < 1) return [...names, '|', ...extra];
  return [...names.slice(0, index), ...extra, '|', ...names.slice(index)];
}

/** A part of the document as Markdown (for the AI assistant). Partial blocks become a paragraph; odd cuts fall back to text. */
function rangeMarkdown(doc: import('prosemirror-model').Node, from: number, to: number): string {
  const content = doc.slice(from, to).content;
  for (const build of [() => schema.topNodeType.createChecked(null, content), () => schema.topNodeType.createChecked(null, schema.nodes.paragraph.createChecked(null, content))]) {
    try {
      return docToMarkdown(build()).trim();
    } catch {
      // try the next shape
    }
  }
  return doc.textBetween(from, to, '\n\n', '\n').trim();
}

/** Plain text -> paragraphs (blank lines) with hard breaks (single new lines). */
export function plainTextSlice(text: string): Slice {
  const paragraphs = text
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
    .map((block) => {
      const lines = block.split('\n');
      const inline = lines.flatMap((line, i) => [...(i ? [schema.nodes.hard_break.create()] : []), ...(line ? [schema.text(line)] : [])]);
      return schema.nodes.paragraph.create(null, inline);
    });
  return new Slice(Fragment.from(paragraphs), 1, 1);
}

function escapeText(value: string): string {
  const span = document.createElement('span');
  span.textContent = value;
  return span.innerHTML;
}
