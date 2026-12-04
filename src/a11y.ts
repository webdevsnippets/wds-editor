import type { Node as PMNode } from 'prosemirror-model';
import { normalizeColor } from './color';

/**
 * Accessibility check of the content: problems a screen reader or keyboard user would meet on the published page.
 * Based on WCAG 2.2 success criteria (1.1.1 non-text content, 1.3.1 info and relationships, 1.4.3 contrast,
 * 2.4.4 link purpose, 2.4.6 headings and labels, 4.1.2 name of frames).
 */

export type A11yRule = 'image-alt' | 'heading-empty' | 'heading-order' | 'link-text' | 'table-header' | 'contrast' | 'video-title';

export interface A11yIssue {
  rule: A11yRule;
  /** Document position of the node (images, videos, headings, tables) or the start of the text. */
  pos: number;
  /** End of the range to select. */
  to: number;
  /** Short excerpt that identifies the place: heading text, link text, image source. */
  excerpt: string;
  /** Extra values for the message: heading levels, contrast ratio. */
  data?: Record<string, string>;
}

/** Link texts that say nothing about the target (English and the editor's UI languages). */
const VAGUE_LINKS = new Set([
  'click here', 'here', 'click', 'read more', 'more', 'link', 'this link', 'this', 'learn more', 'details', 'continue', 'go',
  'buraya tıklayın', 'buraya tıkla', 'tıklayın', 'tıkla', 'burada', 'buraya', 'devamı', 'devamını oku', 'daha fazla', 'detaylar',
  'hier klicken', 'hier', 'mehr', 'weiterlesen', 'cliquez ici', 'ici', 'en savoir plus', 'lire la suite', 'haga clic aquí', 'aquí',
  'leer más', 'más', 'clique aqui', 'aqui', 'saiba mais', 'leia mais', 'clicca qui', 'qui', 'leggi di più', 'altro',
  'нажмите здесь', 'здесь', 'подробнее', 'далее', '点击这里', '这里', '更多', 'ここをクリック', 'こちら', '詳細', 'اضغط هنا', 'هنا', 'المزيد'
]);

const channel = (value: number) => {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

/** Relative luminance of a #rrggbb color (WCAG). */
export function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

/** Contrast ratio of two colors, 1 – 21. */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const excerptOf = (text: string, max = 60) => {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
};

const fileName = (src: string) => {
  const name = src.split(/[?#]/)[0].split('/').pop() || src;
  try {
    return excerptOf(decodeURIComponent(name), 40);
  } catch {
    return excerptOf(name, 40);
  }
};

/**
 * Checks a document. background is the page color the text is shown on (default white);
 * text with a highlight is measured against the highlight color.
 */
export function checkAccessibility(doc: PMNode, options: { background?: string } = {}): A11yIssue[] {
  const background = normalizeColor(options.background ?? '#ffffff') ?? '#ffffff';
  const issues: A11yIssue[] = [];
  let lastLevel = 0;
  const seenContrast = new Set<string>();

  doc.descendants((node, pos) => {
    const type = node.type.name;

    if (type === 'image' || type === 'figure') {
      if (!String(node.attrs.alt ?? '').trim()) {
        issues.push({ rule: 'image-alt', pos, to: pos + node.nodeSize, excerpt: fileName(String(node.attrs.src)) });
      }
      return false;
    }

    if (type === 'video') {
      if (!String(node.attrs.title ?? '').trim()) issues.push({ rule: 'video-title', pos, to: pos + node.nodeSize, excerpt: excerptOf(String(node.attrs.src), 50) });
      return false;
    }

    if (type === 'heading') {
      const level = Number(node.attrs.level) || 1;
      const text = node.textContent.trim();
      if (!text) issues.push({ rule: 'heading-empty', pos, to: pos + node.nodeSize, excerpt: `H${level}`, data: { level: String(level) } });
      // Going down more than one level (H2 -> H4) breaks the outline; going up is fine
      else if (lastLevel && level > lastLevel + 1) {
        issues.push({ rule: 'heading-order', pos, to: pos + node.nodeSize, excerpt: excerptOf(text), data: { level: String(level), previous: String(lastLevel), expected: String(lastLevel + 1) } });
      }
      if (text) lastLevel = level;
    }

    if (type === 'table') {
      let hasHeader = false;
      node.descendants((cell) => {
        if (cell.type.name === 'table_header') hasHeader = true;
        return !hasHeader && cell.type.name !== 'table_cell';
      });
      if (!hasHeader) issues.push({ rule: 'table-header', pos, to: pos + node.nodeSize, excerpt: excerptOf(node.firstChild?.textContent ?? '') });
    }

    if (node.isTextblock) {
      // Links: whole link text, even when it is split by other marks
      let link: { href: string; from: number; to: number; text: string } | null = null;
      const flush = () => {
        if (link && VAGUE_LINKS.has(link.text.trim().toLocaleLowerCase().replace(/[.!…:»›→]+$/u, '').trim())) {
          issues.push({ rule: 'link-text', pos: link.from, to: link.to, excerpt: excerptOf(link.text), data: { href: link.href } });
        }
        link = null;
      };
      node.forEach((child, offset) => {
        const from = pos + 1 + offset;
        // Inline images live inside paragraphs
        if (child.type.name === 'image' && !String(child.attrs.alt ?? '').trim()) {
          issues.push({ rule: 'image-alt', pos: from, to: from + child.nodeSize, excerpt: fileName(String(child.attrs.src)) });
        }
        const mark = child.marks.find((m) => m.type.name === 'link');
        if (mark && child.isText) {
          const href = String(mark.attrs.href);
          if (link && link.href === href && link.to === from) {
            link.to = from + child.nodeSize;
            link.text += child.text ?? '';
          } else {
            flush();
            link = { href, from, to: from + child.nodeSize, text: child.text ?? '' };
          }
        } else {
          flush();
        }

        if (child.isText && child.text?.trim()) {
          const colorMark = child.marks.find((m) => m.type.name === 'textColor');
          if (colorMark) {
            const color = normalizeColor(String(colorMark.attrs.color));
            const highlight = child.marks.find((m) => m.type.name === 'highlight');
            const back = (highlight && normalizeColor(String(highlight.attrs.color))) || background;
            if (color) {
              const ratio = contrastRatio(color, back);
              // Large text (headings) needs 3:1, body text 4.5:1
              const needed = type === 'heading' && Number(node.attrs.level) <= 3 ? 3 : 4.5;
              const key = `${pos}:${color}:${back}`;
              if (ratio < needed && !seenContrast.has(key)) {
                seenContrast.add(key);
                issues.push({
                  rule: 'contrast',
                  pos: from,
                  to: from + child.nodeSize,
                  excerpt: excerptOf(child.text),
                  data: { ratio: ratio.toFixed(1), needed: String(needed), color, background: back }
                });
              }
            }
          }
        }
      });
      flush();
      return false;
    }
    return true;
  });

  return issues.sort((a, b) => a.pos - b.pos);
}
