import { describe, it, expect, afterEach, beforeAll } from 'vitest';
import { TextSelection } from 'prosemirror-state';
import { tokenize } from '../src/highlight';
import { markdownToHtml, docToMarkdown, looksLikeMarkdown, hasSemanticHtml } from '../src/markdown';
import { filterSlashItems } from '../src/ui/slash';
import { parseHtml, serializeHtml } from '../src/html';
import { WDSEditor } from '../src/editor';

beforeAll(() => {
  // jsdom has no layout: positions of menus and the bubble need these
  const rect = { x: 0, y: 0, top: 10, left: 10, right: 20, bottom: 20, width: 10, height: 10, toJSON: () => ({}) };
  Range.prototype.getClientRects ??= () => [rect] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect ??= () => rect as DOMRect;
});

const tokens = (code: string, lang: string) => tokenize(code, lang).map((t) => `${t.cls}:${code.slice(t.from, t.to)}`);

describe('code highlighting', () => {
  it('finds keywords, strings, comments, numbers and functions', () => {
    expect(tokens('const a = "x"; // note\nfoo(42)', 'js')).toEqual(['keyword:const', 'string:"x"', 'comment:// note', 'function:foo', 'number:42']);
    expect(tokens('SELECT name FROM users -- all', 'sql')).toEqual(['keyword:SELECT', 'keyword:FROM', 'comment:-- all']);
    expect(tokens('select 1', 'sql')).toEqual(['keyword:select', 'number:1']);
    expect(tokens('def f(x):\n  return None # done', 'python')).toEqual(['keyword:def', 'function:f', 'keyword:return', 'literal:None', 'comment:# done']);
  });

  it('tells CSS properties from selectors with pseudo-classes', () => {
    expect(tokens('a:hover { color: #fff; }', 'css')).toEqual(['property:color', 'number:#fff']);
  });

  it('highlights markup tags and attributes', () => {
    expect(tokens('<a href="/x">Hi</a><!-- c -->', 'html')).toEqual(['tag:<a', 'attr:href', 'string:="/x"', 'tag:>', 'tag:</a', 'tag:>', 'comment:<!-- c -->']);
  });

  it('returns nothing for unknown languages and plain text', () => {
    expect(tokenize('const a', 'brainfuck')).toEqual([]);
    expect(tokenize('const a', null)).toEqual([]);
  });
});

describe('markdown', () => {
  const roundTrip = (html: string) => serializeHtml(parseHtml(markdownToHtml(docToMarkdown(parseHtml(html)))));

  it('converts Markdown to schema HTML', () => {
    const html = serializeHtml(parseHtml(markdownToHtml('# Title\n\n- **a** and *b*\n- [link](https://x.dev)\n\n| A | B |\n| - | - |\n| 1 | 2 |\n\n```js\nlet x\n```')));
    expect(html).toContain('<h1>Title</h1>');
    expect(html).toContain('<ul><li><p><strong>a</strong> and <em>b</em></p></li>');
    expect(html).toContain('<a href="https://x.dev">link</a>');
    expect(html).toContain('<table>');
    expect(html).toContain('<pre><code class="language-js">let x</code></pre>');
  });

  it('drops scripts and unsafe links from Markdown', () => {
    const html = serializeHtml(parseHtml(markdownToHtml('<script>alert(1)</script>\n\n[x](javascript:alert(1)) <img src=x onerror=alert(1)>')));
    expect(html).not.toMatch(/script|javascript|onerror/);
  });

  it('writes Markdown that reads back to the same content', () => {
    const samples = [
      '<h2>Title</h2><p>Text with <strong>bold <em>both</em></strong> and <a href="https://x.dev/a_(b)">a link</a>.</p>',
      '<ul><li><p>One</p><ul><li><p>Nested</p></li></ul></li><li><p>Two</p></li></ul><ol start="3"><li><p>Three</p></li></ol>',
      '<blockquote><p>Quote</p><p>Second</p></blockquote><hr><pre><code class="language-ts">const a = `x`;\n```</code></pre>',
      '<p><u>under</u> <span style="color: #dc2626">red</span> <mark style="background-color: #fef08a">mark</mark> <s>gone</s> <code>a*b</code></p>',
      '<p>Line one<br>Line two</p><p>* not a list, 1. not a list, # not a heading</p>',
      '<table><tbody><tr><th><p>A</p></th><th><p>B | C</p></th></tr><tr><td><p>1</p></td><td><p><strong>2</strong></p></td></tr></tbody></table>',
      '<p><img src="/a.jpg" alt="An image"></p><figure><img src="/b.jpg" alt="B" width="300"><figcaption>Caption</figcaption></figure>'
    ];
    for (const html of samples) expect(roundTrip(html), html).toBe(serializeHtml(parseHtml(html)));
  });

  it('keeps spaces outside the delimiters', () => {
    expect(docToMarkdown(parseHtml('<p>a<strong> b </strong>c</p>'))).toBe('a **b** c\n');
  });

  it('recognises Markdown text and code-editor clipboard HTML', () => {
    expect(looksLikeMarkdown('# Title')).toBe(true);
    expect(looksLikeMarkdown('Some **bold** text')).toBe(true);
    expect(looksLikeMarkdown('- one\n- two')).toBe(true);
    expect(looksLikeMarkdown('Just a sentence. Nothing else, 3 * 4 = 12.')).toBe(false);
    expect(hasSemanticHtml('<div style="color:#000"><span>#</span><span> Title</span></div>')).toBe(false);
    expect(hasSemanticHtml('<p>Hello <b>you</b></p>')).toBe(true);
  });
});

describe('editor 1.4.0', () => {
  let editor: WDSEditor | null = null;
  afterEach(() => {
    editor?.destroy();
    editor = null;
    document.body.innerHTML = '';
  });
  const make = (html = '<p>x</p>', options: Record<string, unknown> = {}) => {
    document.body.innerHTML = `<textarea id="c">${html}</textarea>`;
    editor = WDSEditor.init({ selector: '#c', language: 'en', ...options });
    return editor;
  };

  it('shows a language picker on code blocks and highlights them', () => {
    const e = make('<pre><code class="language-js">const a = 1;</code></pre>');
    const select = e.root.querySelector<HTMLSelectElement>('.wds-code-lang select')!;
    expect(select.value).toBe('js');
    expect(e.root.querySelector('.wds-tok-keyword')?.textContent).toBe('const');
    select.value = 'python';
    select.dispatchEvent(new Event('change'));
    expect(e.getHTML()).toBe('<pre><code class="language-python">const a = 1;</code></pre>');
    select.value = '';
    select.dispatchEvent(new Event('change'));
    expect(e.getHTML()).toBe('<pre><code>const a = 1;</code></pre>');
    expect(e.root.querySelector('.wds-tok-keyword')).toBeNull();
  });

  it('limits the language list and can turn highlighting off', () => {
    const e = make('<pre><code class="language-js">const a</code></pre>', { codeLanguages: ['php', { value: 'twig', label: 'Twig' }], codeHighlight: false });
    const values = [...e.root.querySelectorAll<HTMLOptionElement>('.wds-code-lang option')].map((o) => o.value);
    expect(values).toEqual(['', 'php', 'twig', 'js']);
    expect(e.root.querySelector('.wds-tok-keyword')).toBeNull();
  });

  it('inserts two spaces with Tab in a code block', () => {
    const e = make('<pre><code>a</code></pre>');
    e.view.dispatch(e.view.state.tr.setSelection(TextSelection.create(e.view.state.doc, 2)));
    e.view.someProp('handleKeyDown', (f) => f(e.view, new KeyboardEvent('keydown', { key: 'Tab' })));
    expect(e.getHTML()).toBe('<pre><code>a  </code></pre>');
  });

  it('reads and writes Markdown', () => {
    const e = make('<p>x</p>');
    e.setMarkdown('## Hello\n\nSome *text*');
    expect(e.getHTML()).toBe('<h2>Hello</h2><p>Some <em>text</em></p>');
    expect(e.getMarkdown()).toBe('## Hello\n\nSome *text*\n');
  });

  it('converts pasted Markdown, but not inside code blocks or in plain paste mode', () => {
    const paste = (e: WDSEditor, text: string, html = '') => {
      const event = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', {
        value: { getData: (type: string) => (type === 'text/plain' ? text : type === 'text/html' ? html : ''), files: [], types: html ? ['text/plain', 'text/html'] : ['text/plain'] }
      });
      e.view.dom.dispatchEvent(event);
    };
    const e = make('<p></p>');
    paste(e, '# Title\n\n- **one**\n- two');
    expect(e.getHTML()).toBe('<h1>Title</h1><ul><li><p><strong>one</strong></p></li><li><p>two</p></li></ul>');

    e.setHTML('<pre><code></code></pre>');
    e.view.dispatch(e.view.state.tr.setSelection(TextSelection.create(e.view.state.doc, 1)));
    paste(e, '# not a heading');
    expect(e.getHTML()).toBe('<pre><code># not a heading</code></pre>');

    e.setHTML('<p></p>');
    e.togglePlainPaste(true);
    paste(e, '**plain**');
    expect(e.getHTML()).toBe('<p>**plain**</p>');
  });

  it('opens the "/" menu, filters it and inserts the chosen block', () => {
    const e = make('<p></p>');
    const view = e.view;
    const type = (text: string) => {
      for (const ch of text) {
        const { from, to } = view.state.selection;
        const handled = view.someProp('handleTextInput', (f) => f(view, from, to, ch, () => view.state.tr.insertText(ch, from, to)));
        if (!handled) view.dispatch(view.state.tr.insertText(ch, from, to));
      }
    };
    type('/');
    const menu = e.root.querySelector<HTMLElement>('.wds-slash')!;
    expect(menu.hidden).toBe(false);
    expect(menu.querySelectorAll('.wds-slash-item').length).toBeGreaterThan(8);
    type('h2');
    expect([...menu.querySelectorAll('.wds-slash-item')].map((i) => i.textContent)).toEqual(['H2Heading 2']);
    view.someProp('handleKeyDown', (f) => f(view, new KeyboardEvent('keydown', { key: 'Enter' })));
    expect(e.getHTML()).toBe('<h2></h2>');
    expect(menu.hidden).toBe(true);

    // Not after a letter (paths, dates), and Escape keeps the typed text
    e.setHTML('<p>and</p>');
    view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)));
    type('/or');
    expect(menu.hidden).toBe(true);
    type(' /');
    expect(menu.hidden).toBe(false);
    view.someProp('handleKeyDown', (f) => f(view, new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(menu.hidden).toBe(true);
    expect(e.getHTML()).toBe('<p>and/or /</p>');
  });

  it('filters "/" items by label, id and keywords', () => {
    const items = ['Paragraph', 'Heading 1', 'Bulleted list', 'Table'].map((label, i) => ({ id: `i${i}`, label, icon: '', keywords: i === 1 ? 'h1 title' : '', run: () => {} }));
    expect(filterSlashItems(items, 'ta').map((i) => i.label)).toEqual(['Table']);
    expect(filterSlashItems(items, 'title').map((i) => i.label)).toEqual(['Heading 1']);
    expect(filterSlashItems(items, 'list').map((i) => i.label)).toEqual(['Bulleted list']);
  });

  it('shows the bubble toolbar for selected text and can be turned off', () => {
    const e = make('<p>Hello world</p>');
    const bubble = e.root.querySelector<HTMLElement>('.wds-bubble')!;
    expect(bubble.hidden).toBe(true);
    e.view.focus();
    e.view.dispatch(e.view.state.tr.setSelection(TextSelection.create(e.view.state.doc, 1, 6)));
    expect(bubble.hidden).toBe(false);
    (bubble.querySelector('[data-item=bold]') as HTMLButtonElement).click();
    expect(e.getHTML()).toBe('<p><strong>Hello</strong> world</p>');
    e.view.dispatch(e.view.state.tr.setSelection(TextSelection.create(e.view.state.doc, 3)));
    expect(bubble.hidden).toBe(true);
    editor!.destroy();
    expect(make('<p>x</p>', { bubbleToolbar: false }).root.querySelector('.wds-bubble')).toBeNull();
  });
});
