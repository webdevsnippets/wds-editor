import { describe, it, expect, afterEach, beforeAll, vi } from 'vitest';
import { TextSelection } from 'prosemirror-state';
import { parseHtml, serializeHtml } from '../src/html';
import { cleanPastedHtml } from '../src/sanitize';
import { safeFontSize, safeFontFamily, safeLineHeight, schema } from '../src/schema';
import { toggleList, toggleTaskChecked, setMarkValue, setLineHeight, markValue, currentLineHeight, indent } from '../src/commands';
import { htmlToMarkdown, markdownToCleanHtml } from '../src/markdown';
import { normalizeFontOptions, DEFAULT_FONT_FAMILIES } from '../src/fonts';
import { searchChars, charData, CHAR_CATEGORIES } from '../src/charmap';
import { FileApi, FileApiError } from '../src/filemanager/api';
import { WDSEditor } from '../src/editor';
import { en } from '../src/i18n';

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

describe('font values', () => {
  it('accepts safe sizes, fonts and line heights only', () => {
    expect(safeFontSize('18px')).toBe('18px');
    expect(safeFontSize('1.25REM')).toBe('1.25rem');
    expect(safeFontSize('12pt')).toBe('12pt');
    expect(safeFontSize('large')).toBeNull();
    expect(safeFontSize('0px')).toBeNull();
    expect(safeFontSize('expression(alert(1))')).toBeNull();
    expect(safeFontFamily('"Times New Roman", serif')).toBe("'Times New Roman', serif");
    expect(safeFontFamily('Arial;color:red')).toBeNull();
    expect(safeFontFamily('url(x)')).toBeNull();
    expect(safeLineHeight('1.5')).toBe('1.5');
    expect(safeLineHeight('24px')).toBe('24px');
    expect(safeLineHeight('normal')).toBeNull();
    expect(safeLineHeight('0')).toBeNull();
  });

  it('normalizes option lists and drops unsafe entries', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(normalizeFontOptions(['14px', 'huge', { value: '2rem', label: 'Big' }], [], 'size')).toEqual([
      { value: '14px', label: '14px' },
      { value: '2rem', label: 'Big' }
    ]);
    expect(normalizeFontOptions(['Georgia, serif'], [], 'family')).toEqual([{ value: 'Georgia, serif', label: 'Georgia' }]);
    expect(normalizeFontOptions(undefined, DEFAULT_FONT_FAMILIES, 'family')).toHaveLength(DEFAULT_FONT_FAMILIES.length);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});

describe('schema 1.6.0', () => {
  it('keeps font family, font size and color on one span', () => {
    const html = roundTrip('<p><span style="color: #dc2626; font-size: 20px; font-family: Georgia, serif">Hi</span></p>');
    expect(html).toContain('color: #dc2626');
    expect(html).toContain('font-size: 20px');
    expect(html).toContain('font-family: Georgia, serif');
    expect(parseHtml('<p><font face="Verdana">x</font></p>').firstChild!.firstChild!.marks.map((m) => m.type.name)).toContain('fontFamily');
  });

  it('drops unsafe font values', () => {
    expect(roundTrip('<p><span style="font-size: large">x</span></p>')).toBe('<p>x</p>');
  });

  it('reads and writes subscript and superscript', () => {
    expect(roundTrip('<p>H<sub>2</sub>O x<sup>2</sup></p>')).toBe('<p>H<sub>2</sub>O x<sup>2</sup></p>');
    expect(roundTrip('<p><span style="vertical-align: super">a</span></p>')).toBe('<p><sup>a</sup></p>');
  });

  it('keeps line height with alignment', () => {
    expect(roundTrip('<p style="text-align: center; line-height: 1.5">x</p>')).toBe('<p style="text-align: center; line-height: 1.5">x</p>');
    expect(roundTrip('<h2 style="line-height: 2">x</h2>')).toBe('<h2 style="line-height: 2">x</h2>');
    expect(roundTrip('<p style="line-height: normal">x</p>')).toBe('<p>x</p>');
  });

  it('round-trips checklists with inline styles', () => {
    const html = roundTrip('<ul data-type="taskList"><li data-checked="true"><div><p>Done</p></div></li><li data-checked="false"><div><p>Open</p></div></li></ul>');
    expect(html).toContain('<ul class="wds-checklist" data-type="taskList" style="list-style: none; padding-left: 0">');
    expect(html).toContain('<li data-checked="true"');
    expect(html).toMatch(/<input type="checkbox" disabled="" checked="" style="margin: 0">/);
    expect(html).toContain('<li data-checked="false"');
    expect(roundTrip(html)).toBe(html);
  });

  it('reads GitHub task lists (Markdown) as checklists', () => {
    const doc = parseHtml('<ul><li><input type="checkbox" checked disabled> one</li><li><input type="checkbox"> two</li></ul>');
    const list = doc.firstChild!;
    expect(list.type.name).toBe('task_list');
    expect(list.child(0).attrs.checked).toBe(true);
    expect(list.child(1).attrs.checked).toBe(false);
    expect(list.child(1).textContent.trim()).toBe('two');
    expect(parseHtml('<ul><li>plain</li></ul>').firstChild!.type.name).toBe('bullet_list');
  });

  it('writes and reads checklists as Markdown', () => {
    const md = htmlToMarkdown('<ul data-type="taskList"><li data-checked="true"><div><p>Buy milk</p></div></li><li data-checked="false"><div><p>Call</p></div></li></ul>');
    expect(md).toBe('- [x] Buy milk\n- [ ] Call\n');
    expect(markdownToCleanHtml(md)).toContain('data-type="taskList"');
  });
});

describe('paste cleanup', () => {
  it('drops fonts, sizes and line heights of other documents', () => {
    const out = cleanPastedHtml('<p style="line-height:1.38;margin-top:0pt"><span style="font-size:11pt;font-family:Arial;color:#ff0000">x</span></p>');
    expect(out).not.toMatch(/font-size|font-family|line-height/);
    expect(out).toContain('color');
  });

  it('keeps them when the content comes from an editor', () => {
    const html = '<p data-pm-slice="1 1 []"><span style="font-size: 20px">x</span></p>';
    expect(cleanPastedHtml(html)).toContain('font-size: 20px');
  });

  it('turns Word list paragraphs into nested lists', () => {
    const word =
      `<p class=MsoListParagraphCxSpFirst style='text-indent:-18.0pt;mso-list:l0 level1 lfo1'><span style='font-family:Symbol;mso-list:Ignore'>·<span>&nbsp;&nbsp;</span></span>One</p>` +
      `<p class=MsoListParagraphCxSpMiddle style='mso-list:l0 level2 lfo1'><span style='mso-list:Ignore'>o<span>&nbsp;</span></span>Inner</p>` +
      `<p class=MsoListParagraphCxSpLast style='mso-list:l0 level1 lfo1'><span style='mso-list:Ignore'>·<span>&nbsp;</span></span>Two</p>` +
      `<p class=MsoNormal>After</p>` +
      `<p class=MsoListParagraph style='mso-list:l1 level1 lfo2'><span style='mso-list:Ignore'>1.<span>&nbsp;</span></span>First</p>`;
    const doc = parseHtml(cleanPastedHtml(word));
    expect(doc.child(0).type.name).toBe('bullet_list');
    expect(doc.child(0).childCount).toBe(2);
    expect(doc.child(0).child(0).child(1).type.name).toBe('bullet_list');
    expect(doc.child(0).child(0).child(1).textContent).toBe('Inner');
    expect(doc.child(1).textContent).toBe('After');
    expect(doc.child(2).type.name).toBe('ordered_list');
    expect(doc.child(2).textContent).toBe('First');
    expect(doc.textContent).not.toContain('·');
  });

  it('keeps Excel tables', () => {
    const excel = '<table><col width=64><tr height=20><td class=xl65 style="font-size:11pt">A</td><td>B</td></tr><tr><td>1</td><td>2</td></tr></table>';
    const doc = parseHtml(cleanPastedHtml(excel));
    expect(doc.firstChild!.type.name).toBe('table');
    expect(doc.firstChild!.childCount).toBe(2);
  });
});

describe('character map data', () => {
  it('has every category and finds characters by name', () => {
    const data = charData();
    for (const id of CHAR_CATEGORIES) expect(data[id].length).toBeGreaterThan(5);
    expect(searchChars('euro')[0].emoji).toBe('€');
    expect(searchChars('em dash')[0].emoji).toBe('—');
    expect(searchChars('©')[0].emoji).toBe('©');
    expect(searchChars('')).toEqual([]);
  });
});

describe('file api: folders and rename', () => {
  const respond = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
  afterEach(() => vi.unstubAllGlobals());

  it('creates folders and renames files', async () => {
    const api = new FileApi({ listUrl: '/files', folderUrl: '/files/folder', renameUrl: '/files/rename' });
    expect(api.canCreateFolder).toBe(true);
    expect(api.canRename).toBe(true);
    let fetch = respond(200, { folder: { name: 'new-folder', path: '/a//new-folder/' } });
    vi.stubGlobal('fetch', fetch);
    expect(await api.createFolder('/a', 'New folder')).toEqual({ name: 'new-folder', path: '/a/new-folder' });
    expect(JSON.parse((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)).toEqual({ path: '/a', name: 'New folder' });
    fetch = respond(200, { file: { url: '/uploads/beach.jpg', name: 'beach.jpg' } });
    vi.stubGlobal('fetch', fetch);
    expect(await api.rename('/uploads/photo.jpg', 'beach')).toEqual({ url: '/uploads/beach.jpg', name: 'beach.jpg' });
  });

  it('passes server errors on and rejects bad responses', async () => {
    const api = new FileApi({ listUrl: '/files', folderUrl: '/f', renameUrl: '/r' });
    vi.stubGlobal('fetch', respond(409, { error: 'A folder with this name already exists.' }));
    await expect(api.createFolder('/', 'x')).rejects.toThrow('A folder with this name already exists.');
    vi.stubGlobal('fetch', respond(200, { file: { url: 'javascript:alert(1)', name: 'x' } }));
    await expect(api.rename('/u/a.jpg', 'x')).rejects.toBeInstanceOf(FileApiError);
    expect(new FileApi({ listUrl: '/files' }).canRename).toBe(false);
  });
});

describe('editor 1.6.0', () => {
  let editor: WDSEditor | null = null;
  afterEach(() => {
    editor?.destroy();
    editor = null;
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
  });
  const make = (html = '<p>x</p>', options: Record<string, unknown> = {}) => {
    document.body.innerHTML = `<textarea id="c">${html}</textarea>`;
    editor = WDSEditor.init({ selector: '#c', language: 'en', ...options });
    return editor;
  };
  const selectAll = (e: WDSEditor) => e.view.dispatch(e.view.state.tr.setSelection(TextSelection.create(e.view.state.doc, 1, e.view.state.doc.content.size - 1)));

  it('has the new toolbar items in the default toolbar', () => {
    const e = make();
    for (const label of [en.subscript, en.superscript, en.charmap, en.taskList]) {
      expect(e.root.querySelector(`.wds-toolbar button[aria-label="${label}"]`), label).not.toBeNull();
    }
    for (const label of [en.fontFamily, en.fontSize, en.lineHeight]) {
      expect(e.root.querySelector(`.wds-toolbar select[aria-label="${label}"]`), label).not.toBeNull();
    }
  });

  it('applies a font size from the dropdown and shows the current value', () => {
    const e = make('<p>Hello</p>', { fontSizes: ['14px', '24px'] });
    selectAll(e);
    const select = e.root.querySelector<HTMLSelectElement>(`select[aria-label="${en.fontSize}"]`)!;
    expect([...select.options].filter((o) => !o.hidden).map((o) => o.value)).toEqual(['', '14px', '24px']);
    select.value = '24px';
    select.dispatchEvent(new Event('change'));
    expect(e.getHTML()).toBe('<p><span style="font-size: 24px">Hello</span></p>');
    selectAll(e);
    expect(select.value).toBe('24px');
    expect(markValue(e.view.state, 'fontSize')).toBe('24px');
    e.exec(setMarkValue('fontSize', null));
    expect(e.getHTML()).toBe('<p>Hello</p>');
  });

  it('shows values that are not in the list', () => {
    const e = make('<p><span style="font-size: 13px">x</span></p>');
    selectAll(e);
    const select = e.root.querySelector<HTMLSelectElement>(`select[aria-label="${en.fontSize}"]`)!;
    expect(select.value).toBe('13px');
    expect(select.selectedOptions[0].textContent).toBe('13px');
  });

  it('sets the line height of the selected paragraphs', () => {
    const e = make('<p>a</p><p>b</p>');
    selectAll(e);
    expect(e.exec(setLineHeight('1.5'))).toBe(true);
    expect(e.getHTML()).toBe('<p style="line-height: 1.5">a</p><p style="line-height: 1.5">b</p>');
    expect(currentLineHeight(e.view.state)).toBe('1.5');
  });

  it('toggles checklists, converts lists and checks items', () => {
    const e = make('<ul><li><p>a</p></li><li><p>b</p></li></ul>');
    e.view.dispatch(e.view.state.tr.setSelection(TextSelection.create(e.view.state.doc, 3)));
    e.exec(toggleList(schema.nodes.task_list));
    expect(e.view.state.doc.firstChild!.type.name).toBe('task_list');
    expect(e.view.state.doc.firstChild!.childCount).toBe(2);
    expect(e.exec(toggleTaskChecked())).toBe(true);
    expect(e.getHTML()).toContain('data-checked="true"');
    // The checkbox in the editor toggles the item too
    const box = e.root.querySelector<HTMLInputElement>('.wds-task-check input')!;
    expect(box.checked).toBe(true);
    box.click();
    expect(e.view.state.doc.firstChild!.firstChild!.attrs.checked).toBe(false);
    e.exec(toggleList(schema.nodes.bullet_list));
    expect(e.view.state.doc.firstChild!.type.name).toBe('bullet_list');
    expect(e.getHTML()).not.toContain('checkbox');
  });

  it('starts a checklist with "[ ] " and continues it with Enter', () => {
    const e = make('<p></p>');
    const view = e.view;
    const type = (text: string) => {
      const { from, to } = view.state.selection;
      const handled = view.someProp('handleTextInput', (f) => f(view, from, to, text, () => view.state.tr.insertText(text, from, to)));
      if (!handled) view.dispatch(view.state.tr.insertText(text, from, to));
    };
    for (const ch of '[x] ') type(ch);
    expect(view.state.doc.firstChild!.type.name).toBe('task_list');
    expect(view.state.doc.firstChild!.firstChild!.attrs.checked).toBe(true);
    type('one');
    view.someProp('handleKeyDown', (f) => f(view, new KeyboardEvent('keydown', { key: 'Enter' })));
    expect(view.state.doc.firstChild!.childCount).toBe(2);
    expect(view.state.doc.firstChild!.child(1).attrs.checked).toBe(false);
    type('two');
    expect(e.exec(indent)).toBe(true);
    expect(view.state.doc.firstChild!.childCount).toBe(1);
  });

  it('keeps the branding link even with branding:false', () => {
    const e = make('<p>x</p>', { branding: false });
    expect(e.root.querySelector('.wds-branding')).not.toBeNull();
  });

  it('shows "New folder" and "Rename" when the endpoints are set', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ files: [{ url: '/u/a.jpg', name: 'a.jpg' }] }), { status: 200 })));
    const e = make('<p>x</p>', { fileManager: { listUrl: '/files', folderUrl: '/f', renameUrl: '/r', uploadUrl: '/up' } });
    e.openFileManager('file');
    await new Promise((r) => setTimeout(r, 0));
    const dialog = e.root.querySelector('.wds-fm')!;
    expect(dialog.querySelector(`button[aria-label="${en.fmNewFolder}"]`)).not.toBeNull();
    dialog.querySelector<HTMLButtonElement>('.wds-fm-item[data-url="/u/a.jpg"]')!.click();
    const rename = dialog.querySelector<HTMLButtonElement>('.wds-fm-rename')!;
    expect(rename.textContent).toBe(en.fmRename);
    rename.click();
    const input = dialog.querySelector<HTMLInputElement>('.wds-fm-inline input')!;
    expect(input.value).toBe('a');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ file: { url: '/u/b.jpg', name: 'b.jpg' } }), { status: 200 })));
    input.value = 'b';
    input.form!.requestSubmit();
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    expect(dialog.querySelector('.wds-fm-item[data-url="/u/b.jpg"]')).not.toBeNull();
    expect(dialog.querySelector('.wds-fm-filename')!.textContent).toBe('b.jpg');
  });
});
