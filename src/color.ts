/** Color helpers for the text color / highlight marks. Everything is stored as lower-case "#rrggbb". */

const NAMED: Record<string, string> = {
  black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00',
  orange: '#ffa500', purple: '#800080', pink: '#ffc0cb', gray: '#808080', grey: '#808080', silver: '#c0c0c0',
  navy: '#000080', teal: '#008080', maroon: '#800000', olive: '#808000', lime: '#00ff00', aqua: '#00ffff',
  cyan: '#00ffff', fuchsia: '#ff00ff', magenta: '#ff00ff', darkred: '#8b0000', darkblue: '#00008b',
  darkgreen: '#006400', lightgray: '#d3d3d3', lightgrey: '#d3d3d3', darkgray: '#a9a9a9', darkgrey: '#a9a9a9'
};

const hex2 = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');

/** "#F00", "rgb(255, 0, 0)", "rgb(255 0 0)", "red" -> "#ff0000". Transparent or unknown values -> null. */
export function normalizeColor(value: string | null | undefined): string | null {
  if (!value) return null;
  const v = value.trim().toLowerCase().replace(/\s*!important$/, '');
  if (NAMED[v]) return NAMED[v];
  let m = /^#([0-9a-f]{3})$/.exec(v);
  if (m) return '#' + [...m[1]].map((c) => c + c).join('');
  m = /^#([0-9a-f]{6})(ff)?$/.exec(v);
  if (m) return '#' + m[1];
  m = /^rgba?\(\s*(\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(v);
  if (m) {
    if (m[4] !== undefined) {
      const alpha = m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
      if (alpha < 1) return null; // transparent highlights from Google Docs and friends
    }
    return '#' + hex2(+m[1]) + hex2(+m[2]) + hex2(+m[3]);
  }
  return null;
}

/** Pasted text colors that are just "the default" are dropped (Word and Google Docs put black on everything). */
export function textColorFromCss(value: string | null | undefined): string | null {
  const color = normalizeColor(value);
  return color && color !== '#000000' ? color : null;
}

export function highlightFromCss(value: string | null | undefined): string | null {
  // "background" shorthand: take its color part
  const color = normalizeColor(value) ?? normalizeColor((value ?? '').split(/\s+(?![^(]*\))/).find((part) => normalizeColor(part)));
  return color && color !== '#ffffff' ? color : null;
}

export interface Swatch {
  color: string;
  /** i18n key or plain name used as the accessible label. */
  name: string;
}

export const DEFAULT_TEXT_COLORS: Swatch[] = [
  { color: '#dc2626', name: 'colorRed' },
  { color: '#ea580c', name: 'colorOrange' },
  { color: '#ca8a04', name: 'colorAmber' },
  { color: '#16a34a', name: 'colorGreen' },
  { color: '#0d9488', name: 'colorTeal' },
  { color: '#2563eb', name: 'colorBlue' },
  { color: '#7c3aed', name: 'colorPurple' },
  { color: '#db2777', name: 'colorPink' },
  { color: '#475569', name: 'colorSlate' },
  { color: '#94a3b8', name: 'colorGray' }
];

export const DEFAULT_HIGHLIGHT_COLORS: Swatch[] = [
  { color: '#fef08a', name: 'colorYellow' },
  { color: '#bbf7d0', name: 'colorGreen' },
  { color: '#bae6fd', name: 'colorBlue' },
  { color: '#fbcfe8', name: 'colorPink' },
  { color: '#fed7aa', name: 'colorOrange' },
  { color: '#e9d5ff', name: 'colorPurple' }
];
