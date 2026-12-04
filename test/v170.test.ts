import { describe, it, expect, afterEach, beforeAll, vi } from 'vitest';
import { TextSelection } from 'prosemirror-state';
import { parseHtml, serializeHtml } from '../src/html';
import { cleanPastedHtml } from '../src/sanitize';
import { safeClass } from '../src/schema';
import { activeBlock, moveBlock } from '../src/ui/blockbar';
import { normalizeSnippetOptions, loadSnippets, filterSnippets, FRAMEWORK_CSS, type SnippetBlock } from '../src/snippets';
import { groupLabel } from '../src/ui/snippetpicker';
import { WDSEditor } from '../src/editor';
import { en, tr } from '../src/i18n';

const roundTrip = (html: string) => serializeHtml(parseHtml(html));

beforeAll(() => {
  const rect = { x: 0, y: 0, top: 10, left: 10, right: 20, bottom: 20, width: 10, height: 10, toJSON: () => ({}) };
  Range.prototype.getClientRects ??= () => [rect] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect ??= () => rect as DOMRect;
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
});

const editors: WDSEditor[] = [];
function make(content: string, options: Record<string, unknown> = {}): WDSEditor {
  const host = document.createElement('div');
  document.body.append(host);
  const editor = WDSEditor.init({ selector: host, content, ...options });
  editors.push(editor);
  return editor;
}

afterEach(() => {
  editors.splice(0).forEach((e) => e.destroy());
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('class preserving content', () => {
  it('keeps framework classes and layout blocks', () => {
    const card = '<div class="card shadow-sm"><div class="card-body"><h3 class="card-title">Title</h3><p class="card-text">Text</p><p><a href="https://example.com" class="btn btn-primary">Go</a></p></div></div>';
    expect(roundTrip(card)).toBe(card);
    const grid = '<section class="py-5"><div class="row g-4"><div class="col-md-6"><p>A</p></div><div class="col-md-6"><p>B</p></div></div></section>';
    expect(roundTrip(grid)).toBe(grid);
    const tw = '<div class="rounded-xl bg-[#0f172a] p-6 md:p-8 hover:shadow-lg"><p class="text-sm/6 text-white">Hi</p></div>';
    expect(roundTrip(tw)).toBe(tw);
  });

  it('keeps classes on lists, tables, images and spans', () => {
    expect(roundTrip('<ul class="list-unstyled"><li class="mb-2"><p>One</p></li></ul>')).toBe('<ul class="list-unstyled"><li class="mb-2"><p>One</p></li></ul>');
    expect(roundTrip('<p><img class="img-fluid rounded" src="https://example.com/a.jpg" alt="A"></p>')).toContain('class="img-fluid rounded"');
    expect(roundTrip('<p>Price <span class="badge text-bg-success">New</span></p>')).toBe('<p>Price <span class="badge text-bg-success">New</span></p>');
    expect(roundTrip('<table class="table table-striped"><tbody><tr><td><p>1</p></td></tr></tbody></table>')).toContain('<table class="table table-striped">');
  });

  it('still unwraps plain divs and drops editor classes and unsafe tokens', () => {
    expect(roundTrip('<div><p>Plain</p></div>')).toBe('<p>Plain</p>');
    expect(safeClass('btn wds-block-active ProseMirror-selectednode btn')).toBe('btn');
    expect(safeClass('a"b <x> ok')).toBe('ok');
    expect(safeClass('')).toBeNull();
    expect(roundTrip('<div class="p-3" onclick="alert(1)" style="color:red"><p>x</p></div>')).toBe('<div class="p-3"><p>x</p></div>');
  });

  it('removes classes from pastes that do not come from the editor', () => {
    const pasted = cleanPastedHtml('<section class="hero"><div class="MsoNormal"><p class="lead">Text</p></div></section>');
    expect(pasted).not.toContain('class=');
    expect(pasted).not.toContain('<section');
    expect(pasted).toContain('Text');
  });
});

describe('block toolbar', () => {
  const doc = '<div class="alert alert-info"><p>First</p></div><div class="alert alert-warning"><p>Second</p></div><p>After</p>';

  it('finds the outermost layout block around the cursor', () => {
    const editor = make('<div class="card"><div class="card-body"><p>Inner</p></div></div><p>Plain</p>');
    const state = editor.view.state;
    const inner = state.doc.textContent.indexOf('Inner');
    let pos = 0;
    state.doc.descendants((node, p) => {
      if (node.isText && node.text === 'Inner') pos = p;
    });
    editor.view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, pos + 1)));
    const block = activeBlock(editor.view.state)!;
    expect(inner).toBeGreaterThanOrEqual(0);
    expect(block.pos).toBe(0);
    expect(block.node.attrs.class).toBe('card');
    editor.view.dispatch(editor.view.state.tr.setSelection(TextSelection.atEnd(editor.view.state.doc)));
    expect(activeBlock(editor.view.state)).toBeNull();
  });

  it('moves blocks up and down', () => {
    const editor = make(doc);
    const state = editor.view.state;
    const second = state.doc.child(0).nodeSize;
    const up = moveBlock(state, second, -1)!;
    expect(serializeHtml(up.tr.doc)).toBe('<div class="alert alert-warning"><p>Second</p></div><div class="alert alert-info"><p>First</p></div><p>After</p>');
    expect(up.pos).toBe(0);
    const down = moveBlock(state, 0, 1)!;
    expect(serializeHtml(down.tr.doc)).toBe(serializeHtml(up.tr.doc));
    expect(moveBlock(state, 0, -1)).toBeNull();
  });

  it('shows the toolbar and outline inside a block and edits its HTML', () => {
    const editor = make(doc);
    editor.view.focus();
    editor.view.dispatch(editor.view.state.tr.setSelection(TextSelection.create(editor.view.state.doc, 3)));
    vi.spyOn(editor.view, 'hasFocus').mockReturnValue(true);
    editor.view.dispatch(editor.view.state.tr);
    const bar = editor.root.querySelector<HTMLElement>('.wds-blockbar')!;
    expect(bar.hidden).toBe(false);
    expect(editor.view.dom.querySelector('.wds-block-active')?.textContent).toBe('First');
    const buttons = bar.querySelectorAll('button');
    expect(buttons[1].disabled).toBe(true); // first block cannot move up

    buttons[0].click(); // Edit HTML
    const area = editor.root.querySelector<HTMLTextAreaElement>('textarea.wds-code-input')!;
    expect(area.value).toContain('alert-info');
    area.value = '<div class="alert alert-success"><p>Changed</p></div>';
    area.closest('form')!.requestSubmit();
    expect(editor.getHTML()).toBe('<div class="alert alert-success"><p>Changed</p></div><div class="alert alert-warning"><p>Second</p></div><p>After</p>');
    // The HTML goes through the schema: scripts and handlers are dropped
    editor.view.dispatch(editor.view.state.tr.setSelection(TextSelection.create(editor.view.state.doc, 3)));
    bar.querySelectorAll('button')[0].click();
    const area2 = editor.root.querySelector<HTMLTextAreaElement>('textarea.wds-code-input')!;
    area2.value = '<div class="p-2" onmouseover="x()"><p>Safe</p><script>alert(1)</script></div>';
    area2.closest('form')!.requestSubmit();
    expect(editor.getHTML()).toContain('<div class="p-2"><p>Safe</p></div>');
    expect(editor.getHTML()).not.toContain('script');

    editor.view.dispatch(editor.view.state.tr.setSelection(TextSelection.create(editor.view.state.doc, 3)));
    bar.querySelectorAll('button')[3].click(); // Delete
    expect(editor.getHTML()).toBe('<div class="alert alert-warning"><p>Second</p></div><p>After</p>');
  });

  it('hides the toolbar outside blocks and in read-only mode', () => {
    const editor = make(doc, { readOnly: true });
    vi.spyOn(editor.view, 'hasFocus').mockReturnValue(true);
    editor.view.dispatch(editor.view.state.tr.setSelection(TextSelection.create(editor.view.state.doc, 3)));
    expect(editor.root.querySelector<HTMLElement>('.wds-blockbar')!.hidden).toBe(true);
    expect(editor.view.dom.querySelector('.wds-block-active')).toBeNull();
  });
});

describe('snippet library', () => {
  const blocks: SnippetBlock[] = [
    { id: '1', title: 'Info callout', group: 'callouts', html: '<div class="alert alert-info"><p>Info</p></div>' },
    { id: '2', title: 'Three plans', group: 'pricing', html: '<div class="row"><div class="col"><p>Basic</p></div></div>' }
  ];

  it('normalizes options', () => {
    expect(normalizeSnippetOptions(undefined)).toBeNull();
    expect(normalizeSnippetOptions(false)).toBeNull();
    expect(normalizeSnippetOptions(true)).toEqual({
      framework: 'bootstrap5',
      url: 'https://webdevsnippets.com/api/editor/blocks?framework=bootstrap5',
      css: FRAMEWORK_CSS.bootstrap5
    });
    expect(normalizeSnippetOptions({ framework: 'tailwind', loadCss: false })!.css).toBeNull();
    expect(normalizeSnippetOptions({ framework: 'bootstrap6', url: '/my/blocks.json' })!.url).toBe('/my/blocks.json');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(normalizeSnippetOptions({ framework: 'foundation' as never })!.framework).toBe('bootstrap5');
    warn.mockRestore();
  });

  it('filters by words and group', () => {
    expect(filterSnippets(blocks, '', null)).toHaveLength(2);
    expect(filterSnippets(blocks, 'plans', null).map((b) => b.id)).toEqual(['2']);
    expect(filterSnippets(blocks, 'info call', null).map((b) => b.id)).toEqual(['1']);
    expect(filterSnippets(blocks, '', 'callouts').map((b) => b.id)).toEqual(['1']);
    expect(filterSnippets(blocks, 'plans', 'callouts')).toHaveLength(0);
  });

  it('labels groups in the UI language', () => {
    expect(groupLabel('cta', en)).toBe('Call to action');
    expect(groupLabel('pricing', tr)).toBe('Fiyatlandırma');
    expect(groupLabel('hero-banners', en)).toBe('Hero banners');
  });

  it('loads blocks once and cleans the response', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        blocks: [
          { id: 'a', title: 'A', group: 'Cards', html: '<p>A</p>', thumb: 'javascript:alert(1)' },
          { id: 'b', title: '', group: 'cards', html: '<p>B</p>' },
          { id: 'c', title: 'C', html: '<p>C</p>', thumb: 'https://webdevsnippets.com/c.webp' }
        ]
      })
    }));
    vi.stubGlobal('fetch', fetchMock);
    const list = await loadSnippets('https://test.local/blocks-1');
    await loadSnippets('https://test.local/blocks-1');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(list.map((b) => b.id)).toEqual(['a', 'c']);
    expect(list[0].group).toBe('cards');
    expect(list[0].thumb).toBeUndefined();
    expect(list[1].group).toBe('layout');
    expect(list[1].thumb).toBe('https://webdevsnippets.com/c.webp');
  });

  it('retries after a failed request', async () => {
    const fetchMock = vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(loadSnippets('https://test.local/blocks-2')).rejects.toThrow('HTTP 500');
    await expect(loadSnippets('https://test.local/blocks-2')).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('shows the button only with the option and inserts the chosen block as editable content', async () => {
    expect(make('<p>x</p>').root.querySelector('[data-item="snippets"]')).toBeNull();
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ blocks }) })));
    const editor = make('<p></p>', { snippets: { url: 'https://test.local/blocks-3', loadCss: false } });
    expect(editor.hasSnippets()).toBe(true);
    const button = editor.root.querySelector<HTMLButtonElement>('[data-item="snippets"]')!;
    expect(button).not.toBeNull();
    button.click();
    const dialog = editor.root.querySelector('.wds-snippets')!;
    await vi.waitFor(() => expect(dialog.querySelectorAll('.wds-snippet')).toHaveLength(2));
    const chips = [...dialog.querySelectorAll<HTMLButtonElement>('.wds-chip')].map((c) => c.textContent);
    expect(chips).toEqual(['All', 'Callouts', 'Pricing']);
    dialog.querySelectorAll<HTMLButtonElement>('.wds-chip')[2].click();
    expect(dialog.querySelectorAll('.wds-snippet')).toHaveLength(1);
    dialog.querySelector<HTMLButtonElement>('.wds-snippet')!.click();
    expect(editor.root.querySelector('.wds-snippets')).toBeNull();
    expect(editor.getHTML()).toBe('<div class="row"><div class="col"><p>Basic</p></div></div>');
  });

  it('shows an error when the library cannot be loaded', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) })));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = make('<p></p>', { snippets: { url: 'https://test.local/blocks-4', loadCss: false } });
    editor.openSnippets();
    await vi.waitFor(() => expect(editor.root.querySelector('.wds-snippets-status')!.textContent).toBe(en.snippetsFailed));
    warn.mockRestore();
  });
});
