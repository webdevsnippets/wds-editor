// Special characters for the character map: "char name words;…" per category (English names, used by the search box).

export const CHAR_CATEGORIES = ['typography', 'currency', 'math', 'arrows', 'latin', 'greek', 'symbols'] as const;
export type CharCategory = (typeof CHAR_CATEGORIES)[number];

const DATA: Record<CharCategory, string> = {
  typography:
    '– en dash;— em dash;‐ hyphen;… ellipsis;“ left double quote;” right double quote;‘ left single quote;’ right single quote apostrophe;„ low double quote;‚ low single quote;« left guillemet angle quote;» right guillemet angle quote;‹ left single guillemet;› right single guillemet;• bullet;· middle dot;† dagger;‡ double dagger;§ section;¶ pilcrow paragraph;¡ inverted exclamation;¿ inverted question;‰ per mille;′ prime minute feet;″ double prime second inches;‽ interrobang;№ numero number',
  currency:
    '€ euro;£ pound sterling;¥ yen yuan;₺ lira turkish;$ dollar;¢ cent;₹ rupee indian;₽ ruble;₩ won;₪ shekel;₫ dong;₴ hryvnia;₦ naira;₱ peso;฿ baht;₿ bitcoin;¤ currency sign',
  math:
    '± plus minus;× multiply times;÷ divide division;− minus;≠ not equal;≈ approximately;≤ less or equal;≥ greater or equal;∞ infinity;√ square root;∑ sum sigma;∏ product;∫ integral;∂ partial;∆ delta increment;∇ nabla;∈ element of;∉ not element;∩ intersection;∪ union;⊂ subset;⊃ superset;∀ for all;∃ exists;∅ empty set;¬ not;∧ and;∨ or;° degree;‰ per mille;½ half;⅓ one third;⅔ two thirds;¼ quarter;¾ three quarters;¹ superscript one;² squared superscript two;³ cubed superscript three;µ micro',
  arrows:
    '← left arrow;→ right arrow;↑ up arrow;↓ down arrow;↔ left right arrow;↕ up down arrow;⇐ double left arrow;⇒ double right arrow implies;⇔ double left right arrow iff;↩ return arrow;↪ hook arrow;⤴ up curve arrow;⤵ down curve arrow;➔ heavy right arrow;▲ up triangle;▼ down triangle;◀ left triangle;▶ right triangle play',
  latin:
    'Ç c cedilla;ç c cedilla;Ğ g breve;ğ g breve;İ i dot;ı dotless i;Ö o umlaut;ö o umlaut;Ş s cedilla;ş s cedilla;Ü u umlaut;ü u umlaut;Ä a umlaut;ä a umlaut;ß sharp s eszett;À a grave;à a grave;Á a acute;á a acute;Â a circumflex;â a circumflex;Ã a tilde;ã a tilde;Å a ring;å a ring;Æ ae;æ ae;È e grave;è e grave;É e acute;é e acute;Ê e circumflex;ê e circumflex;Ë e umlaut;ë e umlaut;Í i acute;í i acute;Î i circumflex;î i circumflex;Ñ n tilde;ñ n tilde;Ó o acute;ó o acute;Ô o circumflex;ô o circumflex;Õ o tilde;õ o tilde;Ø o slash;ø o slash;Œ oe;œ oe;Ú u acute;ú u acute;Û u circumflex;û u circumflex;Ý y acute;ý y acute;Ÿ y umlaut;ÿ y umlaut;Ł l stroke;ł l stroke;Ž z caron;ž z caron;Š s caron;š s caron;Č c caron;č c caron',
  greek:
    'α alpha;β beta;γ gamma;δ delta;ε epsilon;ζ zeta;η eta;θ theta;ι iota;κ kappa;λ lambda;μ mu;ν nu;ξ xi;ο omicron;π pi;ρ rho;σ sigma;τ tau;υ upsilon;φ phi;χ chi;ψ psi;ω omega;Γ gamma capital;Δ delta capital;Θ theta capital;Λ lambda capital;Π pi capital;Σ sigma capital;Φ phi capital;Ψ psi capital;Ω omega capital ohm',
  symbols:
    '© copyright;® registered;™ trademark;℠ service mark;℗ sound recording copyright;✓ check mark;✔ heavy check;✗ ballot x;✘ heavy ballot x;★ star black;☆ star white;♥ heart;♦ diamond;♣ club;♠ spade;☐ ballot box;☑ ballot box check;☒ ballot box x;● circle black;○ circle white;■ square black;□ square white;◆ diamond black;◇ diamond white;♪ note music;♫ notes music;☎ telephone;✉ envelope mail;⌘ command;⌥ option;⇧ shift;⌫ backspace;⏎ enter return;℃ celsius;℉ fahrenheit;Ω ohm'
};

export interface CharItem {
  emoji: string;
  keywords: string;
}

let cache: Record<CharCategory, CharItem[]> | null = null;

export function charData(): Record<CharCategory, CharItem[]> {
  if (cache) return cache;
  cache = {} as Record<CharCategory, CharItem[]>;
  for (const category of CHAR_CATEGORIES) {
    cache[category] = DATA[category].split(';').map((entry) => {
      const space = entry.indexOf(' ');
      return { emoji: entry.slice(0, space), keywords: entry.slice(space + 1) };
    });
  }
  return cache;
}

/** Characters whose name contains every word of the query, or the character itself. */
export function searchChars(query: string, limit = 80): CharItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const words = q.split(/\s+/);
  const seen = new Set<string>();
  const out: CharItem[] = [];
  for (const list of Object.values(charData())) {
    for (const item of list) {
      if (seen.has(item.emoji)) continue;
      if (item.emoji === query.trim() || words.every((w) => item.keywords.split(' ').some((k) => k.startsWith(w)))) {
        seen.add(item.emoji);
        out.push(item);
        if (out.length >= limit) return out;
      }
    }
  }
  return out;
}
