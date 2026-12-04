import { safeFontFamily, safeFontSize, safeLineHeight } from './schema';

export interface FontOption {
  /** CSS value: "18px", "Georgia, serif", "1.5". */
  value: string;
  /** Text shown in the list. Default: the value (the first font name for font stacks). */
  label?: string;
}

export const DEFAULT_FONT_SIZES = ['12px', '14px', '16px', '18px', '20px', '24px', '30px', '36px', '48px'];

/** Font stacks that work without web fonts on Windows, macOS, Linux, Android and iOS. */
export const DEFAULT_FONT_FAMILIES: FontOption[] = [
  { label: 'Sans-serif', value: "system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif" },
  { label: 'Serif', value: "Georgia, 'Times New Roman', serif" },
  { label: 'Monospace', value: "ui-monospace, Consolas, 'Courier New', monospace" },
  { label: 'Arial', value: 'Arial, Helvetica, sans-serif' },
  { label: 'Georgia', value: 'Georgia, serif' },
  { label: 'Tahoma', value: 'Tahoma, Verdana, sans-serif' },
  { label: 'Times New Roman', value: "'Times New Roman', Times, serif" },
  { label: 'Trebuchet MS', value: "'Trebuchet MS', sans-serif" },
  { label: 'Verdana', value: 'Verdana, Geneva, sans-serif' }
];

export const DEFAULT_LINE_HEIGHTS = ['1', '1.15', '1.5', '1.75', '2'];

const firstFont = (stack: string) => stack.split(',')[0].trim().replace(/^'|'$/g, '');

/** Cleans a user list; unsafe values are dropped with a warning. */
export function normalizeFontOptions(
  list: Array<string | FontOption> | undefined,
  defaults: Array<string | FontOption>,
  kind: 'size' | 'family' | 'lineHeight'
): Array<Required<FontOption>> {
  const clean = kind === 'size' ? safeFontSize : kind === 'family' ? safeFontFamily : safeLineHeight;
  const out: Array<Required<FontOption>> = [];
  for (const entry of list ?? defaults) {
    const raw = typeof entry === 'string' ? { value: entry } : entry;
    const value = clean(raw?.value);
    if (!value) {
      console.warn(`[WDS Editor] Ignored ${kind} value "${String(raw?.value)}".`);
      continue;
    }
    out.push({ value, label: raw.label ?? (kind === 'family' ? firstFont(value) : value) });
  }
  return out;
}
