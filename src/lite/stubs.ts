/**
 * Lite build (wds-editor.lite.min.js): these stand in for the modules of the features that are left out, so the
 * editor code stays the same and the bundler drops the real modules. vite.config.ts points the editor's imports of
 * markdown, highlight, find, ai, mention, shortcode, snippets, versions, a11y, docx, print, emoji and charmap here.
 */
import { Plugin } from 'prosemirror-state';
import type { Node as PMNode } from 'prosemirror-model';

const FULL = 'wds-editor.min.js';
const warned = new Set<string>();

/** Logs once per feature that an option needs the full build. */
function notInLite(feature: string): void {
  if (warned.has(feature)) return;
  warned.add(feature);
  console.warn(`[WDS Editor] ${feature} is not part of the lite build. Load ${FULL} to use it.`);
}

function unavailable(feature: string): never {
  throw new Error(`[WDS Editor] ${feature} is not part of the lite build. Load ${FULL} to use it.`);
}

const emptyPlugin = () => new Plugin({});

// ---------- markdown ----------
export const markdownToHtml = (_markdown: string): string => unavailable('Markdown');
export const markdownToCleanHtml = (_markdown: string): string => unavailable('Markdown');
export const docToMarkdown = (_doc: PMNode): string => unavailable('Markdown');
export const htmlToMarkdown = (_html: string): string => unavailable('Markdown');
export const looksLikeMarkdown = (_text: string): boolean => false;
export const hasSemanticHtml = (_html: string): boolean => true;

// ---------- code highlighting: code blocks stay, without colors and the language picker ----------
export const normalizeLanguages = (_languages?: unknown): [] => [];
export const codeHighlight = emptyPlugin;
export class CodeBlockView {
  dom: HTMLElement;
  contentDOM: HTMLElement;
  constructor(node: PMNode) {
    this.dom = document.createElement('pre');
    this.contentDOM = document.createElement('code');
    if (node.attrs.language) this.contentDOM.className = `language-${node.attrs.language}`;
    this.dom.append(this.contentDOM);
  }
}

// ---------- find and replace (the browser's own Ctrl+F still works) ----------
export const findPlugin = emptyPlugin;
export class FindPanel {
  readonly element: HTMLElement;
  readonly isOpen = false;
  constructor() {
    this.element = document.createElement('div');
    this.element.hidden = true;
  }
  open(): void {}
  close(): void {}
  update(): void {}
}

// ---------- AI, snippets, templates, mentions, shortcodes ----------
export function normalizeAiOptions(options: unknown): null {
  if (options) notInLite('The ai option');
  return null;
}
export const openAiPanel = (): void => notInLite('The AI assistant');

export function normalizeSnippetOptions(options: unknown): null {
  if (options) notInLite('The snippets option');
  return null;
}
export const openSnippetPicker = (): void => notInLite('The snippet library');
export class BlockToolbar {
  update(): void {}
  destroy(): void {}
}
export const blockOutline = (_enabled?: unknown) => emptyPlugin();
export const openTemplateDialog = (): void => notInLite('Templates');

export function normalizeMentions(options: unknown): [] {
  if (options) notInLite('The mentions option');
  return [];
}
export const mentionPlugin = emptyPlugin;
export const mentionUrl = (): null => null;
export const collectMentions = (): [] => [];

export function normalizeShortcodes(options: unknown): [] {
  if (Array.isArray(options) && options.length) notInLite('The shortcodes option');
  return [];
}
export const shortcodePlugin = (): null => null;
export const convertDocument = <T>(tr: T): T => tr;
export class ShortcodeView {
  dom: HTMLElement;
  constructor(node: PMNode) {
    this.dom = document.createElement('span');
    this.dom.textContent = String(node.attrs.text ?? '');
  }
}

// ---------- version history, accessibility check, image editor ----------
export class VersionStore {
  constructor() {
    notInLite('The versions option');
  }
  list(): [] {
    return [];
  }
  get(): undefined {
    return undefined;
  }
  save(): null {
    return null;
  }
  changed(): null {
    return null;
  }
  leave(): null {
    return null;
  }
  clear(): void {}
}
export const openVersionPanel = (): void => notInLite('Version history');
export const checkAccessibility = (): [] => [];
export const openA11yPanel = (): void => notInLite('The accessibility check');
export const openImageEditor = (): void => notInLite('The image editor');

// ---------- export ----------
export const createDocx = (): Promise<Blob> => unavailable('Word export');
export const fetchDocxImage = (): Promise<null> => Promise.resolve(null);
export const printDocument = (): Promise<void> => unavailable('Print and PDF');
export const htmlDocument = (): string => unavailable('HTML export');
export const absoluteUrls = (html: string): string => html;
export const downloadBlob = (): void => unavailable('Export');
export const fileName = (title: string, extension: string): string => `${title || 'document'}.${extension}`;

// ---------- emoji and special characters ----------
export const EMOJI_CATEGORIES: [] = [];
export const emojiData = (): [] => [];
export const searchEmoji = (): [] => [];
export const CHAR_CATEGORIES: [] = [];
export const charData = (): [] => [];
export const searchChars = (): [] => [];
