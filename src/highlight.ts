import { Plugin, PluginKey, type EditorState } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView, type NodeView } from 'prosemirror-view';
import type { Node as PMNode } from 'prosemirror-model';

/**
 * Code blocks: a language picker and light syntax highlighting inside the editor.
 * The HTML stays <pre><code class="language-x">plain text</code></pre>, so the published page can use Prism or
 * highlight.js. The highlighter is a small set of regular expressions per language family, not a full parser.
 */

export interface CodeLanguage {
  value: string;
  label: string;
}

export const DEFAULT_CODE_LANGUAGES: CodeLanguage[] = [
  ['html', 'HTML'], ['css', 'CSS'], ['javascript', 'JavaScript'], ['typescript', 'TypeScript'], ['json', 'JSON'],
  ['php', 'PHP'], ['python', 'Python'], ['bash', 'Bash'], ['sql', 'SQL'], ['csharp', 'C#'], ['java', 'Java'],
  ['c', 'C'], ['cpp', 'C++'], ['go', 'Go'], ['rust', 'Rust'], ['ruby', 'Ruby'], ['xml', 'XML'], ['yaml', 'YAML'],
  ['markdown', 'Markdown']
].map(([value, label]) => ({ value, label }));

export function normalizeLanguages(list: Array<string | CodeLanguage> | undefined): CodeLanguage[] {
  if (!list) return DEFAULT_CODE_LANGUAGES;
  return list
    .map((item) => (typeof item === 'string' ? DEFAULT_CODE_LANGUAGES.find((l) => l.value === item) ?? { value: item, label: item } : item))
    .filter((item) => item && /^[\w+#-]+$/.test(item.value));
}

// ---------- tokenizer ----------

type Rule = [cls: string, source: string];

const C_COMMENT = String.raw`\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)`;
const HASH_COMMENT = String.raw`#[^\n]*`;
const STRING = String.raw`"(?:\\[\s\S]|[^"\\\n])*"?|'(?:\\[\s\S]|[^'\\\n])*'?`;
const TEMPLATE = '`(?:\\\\[\\s\\S]|[^`\\\\])*`?';
const NUMBER = String.raw`\b(?:0[xX][\da-fA-F]+|\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?)\b`;
const FUNCTION = String.raw`\b[A-Za-z_$][\w$]*(?=\s*\()`;
const words = (list: string) => String.raw`\b(?:${list.trim().split(/\s+/).join('|')})\b`;
/** Case-insensitive keywords (SQL) without the i flag, which would apply to every rule. */
const ciWords = (list: string) => words(list.replace(/[a-z]/g, (c) => `[${c}${c.toUpperCase()}]`));

const JS_KEYWORDS =
  'break case catch class const continue debugger default delete do else export extends finally for from function if import in instanceof let new of return static super switch this throw try typeof var void while with yield async await get set';
const TS_KEYWORDS = `${JS_KEYWORDS} interface type enum implements private public protected readonly declare namespace abstract as keyof infer satisfies`;
const LITERALS = 'true false null undefined NaN Infinity';
const C_KEYWORDS =
  'abstract as async await base bool break byte case catch char class const continue default delegate do double dyn else enum explicit extends extern final finally float fn for foreach func go goto if impl implements import in int interface internal is let long loop match mod move mut namespace new object operator out override package private protected pub public readonly ref return sealed self Self short signed sizeof static string struct super switch this throw throws trait try type typedef typeof uint unsafe unsigned use using var virtual void volatile where while yield chan defer map range select fallthrough';
const C_LITERALS = 'true false null nil None nullptr NULL';

const clike = (keywords: string, literals: string, extra: Rule[] = []): Rule[] => [
  ['comment', C_COMMENT],
  ...extra,
  ['string', `${STRING}|${TEMPLATE}`],
  ['keyword', words(keywords)],
  ['literal', words(literals)],
  ['number', NUMBER],
  ['function', FUNCTION]
];

const markup: Rule[] = [
  ['comment', String.raw`<!--[\s\S]*?(?:-->|$)`],
  ['keyword', String.raw`<![A-Za-z][^>]*>|<\?[\s\S]*?(?:\?>|$)`],
  ['tag', String.raw`<\/?[A-Za-z][\w:.-]*|\/?>`],
  ['attr', String.raw`[A-Za-z_:@][\w:.@-]*(?=\s*=)`],
  ['string', String.raw`=\s*(?:"[^"]*"?|'[^']*'?)`],
  ['number', String.raw`&#?\w+;`]
];

const LANGUAGES: Record<string, Rule[]> = {
  javascript: clike(JS_KEYWORDS, LITERALS),
  typescript: clike(TS_KEYWORDS, LITERALS),
  json: [
    ['attr', String.raw`"(?:\\[\s\S]|[^"\\\n])*"(?=\s*:)`],
    ['string', STRING],
    ['literal', words('true false null')],
    ['number', String.raw`-?${NUMBER}`]
  ],
  c: clike(C_KEYWORDS, C_LITERALS, [['keyword', String.raw`^\s*#\s*\w+`]]),
  php: clike(
    `${C_KEYWORDS} array clone echo elseif empty endif endforeach endfor endwhile endswitch fn foreach function global include include_once instanceof isset list print require require_once unset`,
    C_LITERALS,
    [
      ['comment', HASH_COMMENT],
      ['variable', String.raw`\$\w+`]
    ]
  ),
  python: [
    ['comment', HASH_COMMENT],
    ['string', String.raw`[rRbBfFuU]{0,2}(?:"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$))|[rRbBfFuU]{0,2}(?:${STRING})`],
    ['keyword', words('and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case self')],
    ['literal', words('True False None')],
    ['number', NUMBER],
    ['keyword', String.raw`@[\w.]+`],
    ['function', FUNCTION]
  ],
  ruby: [
    ['comment', HASH_COMMENT],
    ['string', STRING],
    ['keyword', words('alias and begin break case class def defined do else elsif end ensure for if in module next not or redo rescue retry return self super then undef unless until when while yield require attr_accessor attr_reader puts')],
    ['literal', words('true false nil')],
    ['variable', String.raw`[@$][\w]+|:\w+`],
    ['number', NUMBER],
    ['function', FUNCTION]
  ],
  bash: [
    ['comment', String.raw`(?:^|\s)#[^\n]*`],
    ['string', STRING],
    ['variable', String.raw`\$\{[^}\n]*\}?|\$\w+`],
    ['keyword', words('if then else elif fi for while until do done case esac in function return local export source echo exit cd sudo')],
    ['number', NUMBER]
  ],
  sql: [
    ['comment', String.raw`--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)`],
    ['string', STRING],
    ['keyword', ciWords('select from where insert into values update set delete create table alter drop index primary key foreign references join left right inner outer full cross on group by order having limit offset as and or not is in like between distinct union all case when then else end exists default unique view begin commit rollback returning with asc desc')],
    ['literal', words('NULL null TRUE FALSE true false')],
    ['number', NUMBER],
    ['function', FUNCTION]
  ],
  css: [
    ['comment', String.raw`\/\*[\s\S]*?(?:\*\/|$)`],
    ['string', STRING],
    ['keyword', String.raw`@[\w-]+|!important`],
    ['property', String.raw`--?[A-Za-z][\w-]*(?=\s*:[^;{}]*(?:;|\}|$))|[A-Za-z][\w-]*(?=\s*:[^;{}]*(?:;|\}|$))`],
    ['number', String.raw`#[\da-fA-F]{3,8}\b|-?(?:\d*\.)?\d+(?:px|em|rem|%|vh|vw|vmin|vmax|ch|ex|s|ms|deg|turn|fr|dpi|dppx)?\b`],
    ['function', String.raw`[\w-]+(?=\()`]
  ],
  markup,
  yaml: [
    ['comment', HASH_COMMENT],
    ['property', String.raw`[\w.-]+(?=\s*:(?:\s|$))`],
    ['string', STRING],
    ['literal', words('true false null yes no on off')],
    ['number', NUMBER]
  ],
  markdown: [
    ['keyword', String.raw`^#{1,6}[ \t][^\n]*|^\s*(?:[-*+]|\d+\.)(?=\s)|^\s*>`],
    ['string', '`[^`\\n]+`|^```[^\\n]*'],
    ['attr', String.raw`!?\[[^\]\n]*\]\([^)\n]*\)`],
    ['variable', String.raw`\*\*[^*\n]+\*\*|__[^_\n]+__`]
  ]
};

const ALIASES: Record<string, string> = {
  js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript', node: 'javascript',
  ts: 'typescript', tsx: 'typescript',
  html: 'markup', xml: 'markup', svg: 'markup', vue: 'markup', xhtml: 'markup', razor: 'markup', cshtml: 'markup',
  sh: 'bash', shell: 'bash', zsh: 'bash', console: 'bash', powershell: 'bash', ps1: 'bash',
  py: 'python', rb: 'ruby', yml: 'yaml', md: 'markdown',
  cpp: 'c', 'c++': 'c', h: 'c', hpp: 'c', csharp: 'c', cs: 'c', java: 'c', go: 'c', golang: 'c', rust: 'c', rs: 'c',
  kotlin: 'c', kt: 'c', swift: 'c', dart: 'c', scss: 'css', sass: 'css', less: 'css', postgresql: 'sql', mysql: 'sql'
};

const compiled = new Map<string, { regex: RegExp; classes: string[] } | null>();

function compile(language: string) {
  if (compiled.has(language)) return compiled.get(language)!;
  const name = ALIASES[language] ?? language;
  const rules = LANGUAGES[name];
  let result: { regex: RegExp; classes: string[] } | null = null;
  if (rules) {
    const source = rules.map(([, s]) => `(${s})`).join('|');
    result = { regex: new RegExp(source, 'gm'), classes: rules.map(([cls]) => cls) };
  }
  compiled.set(language, result);
  return result;
}

export interface Token {
  from: number;
  to: number;
  cls: string;
}

/** Splits code into highlighted ranges (unmatched text is left out). */
export function tokenize(code: string, language: string | null | undefined): Token[] {
  const lang = compile((language ?? '').toLowerCase());
  if (!lang || !code || code.length > 50_000) return [];
  const tokens: Token[] = [];
  const { regex, classes } = lang;
  regex.lastIndex = 0;
  for (let m = regex.exec(code); m; m = regex.exec(code)) {
    if (!m[0]) {
      regex.lastIndex++;
      continue;
    }
    const group = m.findIndex((g, i) => i > 0 && g !== undefined);
    if (group > 0) tokens.push({ from: m.index, to: m.index + m[0].length, cls: classes[group - 1] });
  }
  return tokens;
}

// ---------- decorations ----------

const cache = new WeakMap<PMNode, Token[]>();

function buildDecorations(doc: PMNode): DecorationSet {
  const decorations: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name !== 'code_block') return !node.isTextblock;
    let tokens = cache.get(node);
    if (!tokens) {
      tokens = tokenize(node.textContent, node.attrs.language as string | null);
      cache.set(node, tokens);
    }
    for (const token of tokens) decorations.push(Decoration.inline(pos + 1 + token.from, pos + 1 + token.to, { class: `wds-tok-${token.cls}` }));
    return false;
  });
  return DecorationSet.create(doc, decorations);
}

export const highlightKey = new PluginKey<DecorationSet>('wds-highlight');

export function codeHighlight(): Plugin<DecorationSet> {
  return new Plugin<DecorationSet>({
    key: highlightKey,
    state: {
      init: (_config, state: EditorState) => buildDecorations(state.doc),
      apply: (tr, set) => (tr.docChanged ? buildDecorations(tr.doc) : set)
    },
    props: { decorations: (state) => highlightKey.getState(state) }
  });
}

// ---------- node view ----------

export class CodeBlockView implements NodeView {
  dom: HTMLElement;
  contentDOM: HTMLElement;
  private select: HTMLSelectElement;
  private node: PMNode;

  constructor(node: PMNode, view: EditorView, getPos: () => number | undefined, languages: CodeLanguage[], labels: { language: string; plain: string }) {
    this.node = node;
    this.dom = document.createElement('div');
    this.dom.className = 'wds-code-block';

    const bar = document.createElement('div');
    bar.className = 'wds-code-lang';
    bar.contentEditable = 'false';
    this.select = document.createElement('select');
    this.select.setAttribute('aria-label', labels.language);
    this.select.title = labels.language;
    this.select.append(new Option(labels.plain, ''));
    for (const language of languages) this.select.append(new Option(language.label, language.value));
    bar.append(this.select);

    const pre = document.createElement('pre');
    pre.spellcheck = false; // identifiers are not words
    this.contentDOM = document.createElement('code');
    pre.append(this.contentDOM);
    this.dom.append(bar, pre);

    this.select.addEventListener('change', () => {
      const pos = getPos();
      if (pos === undefined || !view.editable) return this.sync();
      view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...this.node.attrs, language: this.select.value || null }));
      view.focus();
    });
    this.sync();
  }

  private sync(): void {
    const language = (this.node.attrs.language as string | null) ?? '';
    if (language && ![...this.select.options].some((o) => o.value === language)) this.select.append(new Option(language, language));
    this.select.value = language;
    // Not class="language-x" while editing: Prism / highlight.js styles on the admin page would restyle the editor.
    // The saved HTML gets the class (schema toDOM).
    if (language) this.contentDOM.dataset.language = language;
    else delete this.contentDOM.dataset.language;
  }

  update(node: PMNode): boolean {
    if (node.type !== this.node.type) return false;
    this.node = node;
    this.sync();
    return true;
  }

  stopEvent(event: Event): boolean {
    return this.select.contains(event.target as Node) || event.target === this.select.parentNode;
  }

  ignoreMutation(mutation: MutationRecord | { type: 'selection'; target: Node }): boolean {
    return mutation.type !== 'selection' && !this.contentDOM.contains(mutation.target);
  }
}
