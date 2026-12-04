import { describe, it, expect, afterEach, beforeAll } from 'vitest';
import { TextSelection } from 'prosemirror-state';
import {
  normalizeImageOptions, canEditType, mimeFromName, outputType, renameFile, rotatedSize, centeredCrop, clampCrop,
  resizeCrop, flipCrop, fitSize, needsProcessing, prepareUpload
} from '../src/image';
import { checkAccessibility, contrastRatio, luminance } from '../src/a11y';
import { parseHtml } from '../src/html';
import { FileApi } from '../src/filemanager/api';
import { WDSEditor } from '../src/editor';
import { en } from '../src/i18n';

beforeAll(() => {
  const rect = { x: 0, y: 0, top: 10, left: 10, right: 20, bottom: 20, width: 10, height: 10, toJSON: () => ({}) };
  Range.prototype.getClientRects ??= () => [rect] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect ??= () => rect as DOMRect;
  // jsdom has no <dialog> methods
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
});

describe('image options and file types', () => {
  it('normalizes the options', () => {
    expect(normalizeImageOptions(undefined)).toEqual({ edit: true, maxWidth: null, maxHeight: null, format: 'keep', quality: 0.85 });
    expect(normalizeImageOptions({ edit: false, maxWidth: 1600.4, maxHeight: -5, format: 'webp', quality: 3 })).toEqual({ edit: false, maxWidth: 1600, maxHeight: null, format: 'webp', quality: 1 });
    expect(normalizeImageOptions({ format: 'gif' as never, quality: 0.01 })).toMatchObject({ format: 'keep', quality: 0.1 });
  });

  it('edits raster images only', () => {
    expect(canEditType('image/jpeg')).toBe(true);
    expect(canEditType('IMAGE/PNG')).toBe(true);
    expect(canEditType('image/gif')).toBe(false);
    expect(canEditType('image/svg+xml')).toBe(false);
    expect(canEditType(undefined, 'photo.WEBP')).toBe(true);
    expect(canEditType(undefined, 'logo.svg')).toBe(false);
    expect(mimeFromName('a.JPG')).toBe('image/jpeg');
    expect(mimeFromName('a.txt')).toBe('');
  });

  it('chooses the output type and file name', () => {
    expect(outputType('image/jpeg', 'keep')).toBe('image/jpeg');
    expect(outputType('image/bmp', 'keep')).toBe('image/png');
    expect(outputType('image/png', 'webp')).toBe('image/webp');
    expect(renameFile('photo.png', 'image/webp')).toBe('photo.webp');
    expect(renameFile('my.photo.jpeg', 'image/jpeg', '-edited')).toBe('my.photo-edited.jpg');
    expect(renameFile('', 'image/png')).toBe('image.png');
  });
});

describe('image geometry', () => {
  it('swaps the size for quarter turns', () => {
    expect(rotatedSize(400, 300, 90)).toEqual({ width: 300, height: 400 });
    expect(rotatedSize(400, 300, 180)).toEqual({ width: 400, height: 300 });
  });

  it('centers a crop with a ratio', () => {
    expect(centeredCrop(400, 300, null)).toEqual({ x: 0, y: 0, w: 400, h: 300 });
    expect(centeredCrop(400, 300, 1)).toEqual({ x: 50, y: 0, w: 300, h: 300 });
    expect(centeredCrop(400, 300, 16 / 9)).toEqual({ x: 0, y: 38, w: 400, h: 225 });
  });

  it('keeps a crop inside the image', () => {
    expect(clampCrop({ x: -10, y: 280, w: 100, h: 50 }, 400, 300)).toEqual({ x: 0, y: 250, w: 100, h: 50 });
    expect(clampCrop({ x: 0, y: 0, w: 2, h: 900 }, 400, 300)).toEqual({ x: 0, y: 0, w: 8, h: 300 });
  });

  it('resizes from a corner and keeps the opposite corner', () => {
    const crop = { x: 100, y: 100, w: 100, h: 100 };
    expect(resizeCrop(crop, 'se', 50, 20, 400, 300, null)).toEqual({ x: 100, y: 100, w: 150, h: 120 });
    expect(resizeCrop(crop, 'nw', -50, -50, 400, 300, null)).toEqual({ x: 50, y: 50, w: 150, h: 150 });
    // Limited by the image edge, never smaller than minSize
    expect(resizeCrop(crop, 'se', 500, 500, 400, 300, null)).toEqual({ x: 100, y: 100, w: 300, h: 200 });
    expect(resizeCrop(crop, 'ne', -500, 0, 400, 300, null, 16)).toMatchObject({ x: 100, w: 16 });
    // With a ratio the height follows the width
    expect(resizeCrop(crop, 'se', 100, 0, 400, 300, 2)).toEqual({ x: 100, y: 100, w: 200, h: 100 });
    expect(resizeCrop(crop, 'se', 300, 0, 400, 300, 1)).toEqual({ x: 100, y: 100, w: 200, h: 200 });
  });

  it('mirrors a crop', () => {
    expect(flipCrop({ x: 10, y: 20, w: 100, h: 50 }, 400, 300, 'h')).toEqual({ x: 290, y: 20, w: 100, h: 50 });
    expect(flipCrop({ x: 10, y: 20, w: 100, h: 50 }, 400, 300, 'v')).toEqual({ x: 10, y: 230, w: 100, h: 50 });
  });

  it('scales down but never up', () => {
    expect(fitSize(4000, 3000, 1600, null)).toEqual({ width: 1600, height: 1200 });
    expect(fitSize(4000, 3000, 1600, 900)).toEqual({ width: 1200, height: 900 });
    expect(fitSize(800, 600, 1600, 1600)).toEqual({ width: 800, height: 600 });
  });

  it('knows when an upload has to be processed', () => {
    const opts = normalizeImageOptions({ maxWidth: 1600 });
    expect(needsProcessing({ type: 'image/jpeg', width: 4000, height: 3000 }, opts)).toBe(true);
    expect(needsProcessing({ type: 'image/jpeg', width: 1200, height: 900 }, opts)).toBe(false);
    expect(needsProcessing({ type: 'image/gif', width: 4000, height: 3000 }, opts)).toBe(false);
    const webp = normalizeImageOptions({ format: 'webp' });
    expect(needsProcessing({ type: 'image/png', width: 10, height: 10 }, webp)).toBe(true);
    expect(needsProcessing({ type: 'image/webp', width: 10, height: 10 }, webp)).toBe(false);
  });

  it('returns files that need no work unchanged', async () => {
    const pdf = new File(['x'], 'a.pdf', { type: 'application/pdf' });
    expect(await prepareUpload(pdf, normalizeImageOptions({ maxWidth: 10, format: 'webp' }))).toBe(pdf);
    const gif = new File(['x'], 'a.gif', { type: 'image/gif' });
    expect(await prepareUpload(gif, normalizeImageOptions({ format: 'webp' }))).toBe(gif);
    const jpg = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
    expect(await prepareUpload(jpg, normalizeImageOptions({}))).toBe(jpg);
  });
});

describe('upload prepare hook', () => {
  it('runs prepare before the upload and falls back to the original file', async () => {
    const api = new FileApi({ listUrl: '/files', uploadUrl: '/upload' });
    const sent: string[] = [];
    api.uploadAsIs = (file: File) => {
      sent.push(file.name);
      return Promise.resolve({ url: `/u/${file.name}`, name: file.name });
    };
    api.prepare = (file) => Promise.resolve(new File([file], 'small.webp', { type: 'image/webp' }));
    expect((await api.upload(new File(['x'], 'big.png', { type: 'image/png' }), '/')).name).toBe('small.webp');
    api.prepare = () => Promise.reject(new Error('no canvas'));
    expect((await api.upload(new File(['x'], 'big.png', { type: 'image/png' }), '/')).name).toBe('big.png');
    expect(sent).toEqual(['small.webp', 'big.png']);
  });
});

describe('accessibility check', () => {
  const rules = (html: string) => checkAccessibility(parseHtml(html)).map((i) => i.rule);

  it('computes WCAG contrast', () => {
    expect(luminance('#ffffff')).toBeCloseTo(1);
    expect(luminance('#000000')).toBe(0);
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21);
    expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.48, 1);
  });

  it('finds images without alt text and videos without a title', () => {
    expect(rules('<p><img src="/a.png" alt="A cat"></p>')).toEqual([]);
    const issues = checkAccessibility(parseHtml('<p><img src="/img/photo%201.png"></p>'));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ rule: 'image-alt', excerpt: 'photo 1.png' });
  });

  it('checks headings: empty and skipped levels', () => {
    expect(rules('<h2>A</h2><h3>B</h3><h2>C</h2><h3>D</h3>')).toEqual([]);
    expect(rules('<h1>A</h1><h2></h2>')).toEqual(['heading-empty']);
    const [issue] = checkAccessibility(parseHtml('<h2>A</h2><h4>B</h4>'));
    expect(issue).toMatchObject({ rule: 'heading-order', excerpt: 'B', data: { level: '4', previous: '2', expected: '3' } });
  });

  it('finds vague link texts in several languages, also when split by marks', () => {
    expect(rules('<p><a href="/a">Pricing plans</a></p>')).toEqual([]);
    expect(rules('<p><a href="/a">Click here</a> and <a href="/b">devamını oku</a> and <a href="/c">Read <strong>more</strong>…</a></p>')).toEqual(['link-text', 'link-text', 'link-text']);
  });

  it('finds tables without a header row', () => {
    expect(rules('<table><tbody><tr><td>a</td></tr></tbody></table>')).toEqual(['table-header']);
    expect(rules('<table><tbody><tr><th>h</th></tr><tr><td>a</td></tr></tbody></table>')).toEqual([]);
  });

  it('checks the contrast of colored text, against the highlight when there is one', () => {
    expect(rules('<p><span style="color: #bbbbbb">light</span></p>')).toEqual(['contrast']);
    expect(rules('<p><span style="color: #333333">dark</span></p>')).toEqual([]);
    // Large text needs only 3:1
    expect(rules('<h2><span style="color: #888888">Title</span></h2>')).toEqual([]);
    expect(rules('<p><span style="color: #888888">Body</span></p>')).toEqual(['contrast']);
    const [issue] = checkAccessibility(parseHtml('<p><mark style="background-color: #000000"><span style="color: #333333">x</span></mark></p>'));
    expect(issue?.data).toMatchObject({ color: '#333333', background: '#000000' });
  });
});

describe('editor 1.5.0', () => {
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
  const toolButton = (e: WDSEditor, label: string) => e.root.querySelector<HTMLButtonElement>(`.wds-toolbar button[aria-label="${label}"]`);

  it('adds custom buttons from the option before "source" and runs them', () => {
    const clicks: string[] = [];
    const e = make('<p>x</p>', {
      buttons: {
        signature: { label: 'Signature', onClick: (ed: WDSEditor) => { clicks.push('sig'); ed.insertHTML('<p>— Deniz</p>'); } },
        star: { label: 'Star', icon: '<svg viewBox="0 0 24 24"></svg>', onClick: () => clicks.push('star'), isActive: () => true, isEnabled: () => false }
      }
    });
    const sig = toolButton(e, 'Signature')!;
    expect(sig.querySelector('.wds-tool-text')?.textContent).toBe('Signature');
    const star = toolButton(e, 'Star')!;
    expect(star.querySelector('svg')).not.toBeNull();
    expect(star.disabled).toBe(true);
    expect(star.classList.contains('is-active')).toBe(true);
    const labels = [...e.root.querySelectorAll('.wds-toolbar button')].map((b) => b.getAttribute('aria-label'));
    expect(labels.indexOf('Star')).toBeLessThan(labels.indexOf(en.source));
    expect(labels.indexOf('Signature')).toBeGreaterThan(labels.indexOf(en.a11yCheck));
    sig.click();
    expect(clicks).toEqual(['sig']);
    expect(e.getHTML()).toContain('— Deniz');
  });

  it('escapes the label of text buttons and needs onClick', () => {
    const e = make('<p>x</p>', { buttons: { x: { label: '<b>Bold</b>', onClick: () => {} } } });
    expect(e.root.querySelector('.wds-tool-text')!.innerHTML).toBe('&lt;b&gt;Bold&lt;/b&gt;');
    expect(() => e.addButton('bad', { label: 'Bad' } as never)).toThrow(/onClick/);
  });

  it('adds a button later with addButton()', () => {
    const e = make('<p>x</p>', { toolbar: ['bold', 'italic'] });
    let ran = 0;
    const toolbars = e.root.querySelectorAll('.wds-toolbar').length;
    e.addButton('hello', { label: 'Hello', onClick: () => ran++ });
    const btn = toolButton(e, 'Hello')!;
    expect(btn).not.toBeNull();
    expect(e.root.querySelectorAll('.wds-toolbar').length).toBe(toolbars);
    btn.click();
    expect(ran).toBe(1);
  });

  it('adds custom entries to the "/" menu', () => {
    const e = make('<p></p>', { slashItems: [{ label: 'Call to action', keywords: 'cta button', run: (ed: WDSEditor) => ed.insertHTML('<p>CTA</p>') }] });
    e.addSlashItem({ label: 'Note', icon: '<b>N</b>', run: (ed) => ed.insertHTML('<p>Note</p>') });
    const view = e.view;
    const type = (text: string) => {
      for (const ch of text) {
        const { from, to } = view.state.selection;
        const handled = view.someProp('handleTextInput', (f) => f(view, from, to, ch, () => view.state.tr.insertText(ch, from, to)));
        if (!handled) view.dispatch(view.state.tr.insertText(ch, from, to));
      }
    };
    type('/cta');
    const menu = e.root.querySelector<HTMLElement>('.wds-slash')!;
    expect([...menu.querySelectorAll('.wds-slash-item')].map((i) => i.textContent)).toEqual(['CCall to action']);
    view.someProp('handleKeyDown', (f) => f(view, new KeyboardEvent('keydown', { key: 'Enter' })));
    expect(e.getHTML()).toContain('CTA');
    e.setHTML('<p></p>');
    type('/note');
    expect([...menu.querySelectorAll('.wds-slash-item')].map((i) => i.textContent)).toEqual(['NNote']);
  });

  it('has the accessibility check in the default toolbar and returns issues', () => {
    const e = make('<h2>A</h2><h4>B</h4><p><img src="/a.png"></p>');
    expect(toolButton(e, en.a11yCheck)).not.toBeNull();
    expect(e.checkAccessibility().map((i) => i.rule)).toEqual(['heading-order', 'image-alt']);
  });

  it('fixes problems from the panel: alt text, heading level, header row', () => {
    const e = make('<h2>A</h2><h4>B</h4><p><img src="/a.png"></p><table><tbody><tr><td>a</td><td>b</td></tr><tr><td>1</td><td>2</td></tr></tbody></table>');
    toolButton(e, en.a11yCheck)!.click();
    const panel = document.querySelector<HTMLDialogElement>('.wds-a11y')!;
    expect(panel.open).toBe(true);
    expect(panel.querySelector('.wds-a11y-summary')!.textContent).toBe('Problems found: 3');

    // Alt text
    const form = panel.querySelector<HTMLFormElement>('.is-image-alt form')!;
    form.querySelector('input')!.value = 'A red apple';
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(e.getHTML()).toContain('alt="A red apple"');

    // Heading level
    panel.querySelector<HTMLButtonElement>('.is-heading-order .wds-a11y-actions .wds-button')!.click();
    expect(e.getHTML()).toContain('<h3>B</h3>');

    // Header row
    const tableFix = panel.querySelector<HTMLButtonElement>('.is-table-header .wds-a11y-actions .wds-button')!;
    expect(tableFix.textContent).toBe(en.a11yFixTable);
    tableFix.click();
    expect(e.getHTML()).toMatch(/<th[^>]*>.*a.*<\/th>/);
    expect(e.checkAccessibility()).toEqual([]);
    expect(panel.querySelector('.wds-a11y-summary')!.textContent).toBe(en.a11yNoIssues);

    panel.querySelector<HTMLButtonElement>('.wds-dialog-footer .wds-button-primary')!.click();
    expect(document.querySelector('.wds-a11y')).toBeNull();
  });

  it('selects the problem with "Show"', () => {
    const e = make('<p>Hello <a href="/x">click here</a></p>');
    e.openAccessibilityCheck();
    document.querySelector<HTMLButtonElement>('.wds-a11y .is-link-text .wds-a11y-actions .wds-button')!.click();
    const { from, to } = e.view.state.selection;
    expect(e.view.state.doc.textBetween(from, to)).toBe('click here');
    expect(document.querySelector('.wds-a11y')).toBeNull();
  });

  it('does not fix in read-only mode', () => {
    const e = make('<h2>A</h2><h4>B</h4>', { readOnly: true });
    e.openAccessibilityCheck();
    document.querySelector<HTMLButtonElement>('.wds-a11y .is-heading-order .wds-a11y-actions .wds-button')!.click();
    expect(e.getHTML()).toContain('<h4>B</h4>');
  });

  it('wires image processing to the file manager only when asked', () => {
    const plain = make('<p>x</p>', { fileManager: { listUrl: '/files', uploadUrl: '/upload' } }) as unknown as { fileManager: { api: FileApi; editImage: unknown } };
    expect(plain.fileManager.api.prepare).toBeNull();
    expect(typeof plain.fileManager.editImage).toBe('function');
    editor!.destroy();
    const sized = make('<p>x</p>', { fileManager: { listUrl: '/files', uploadUrl: '/upload' }, images: { maxWidth: 1600, edit: false } }) as unknown as { fileManager: { api: FileApi; editImage: unknown } };
    expect(typeof sized.fileManager.api.prepare).toBe('function');
    expect(sized.fileManager.editImage).toBeNull();
  });
});

// Keep TextSelection import used for editors that need a cursor in future tests
void TextSelection;

describe('custom upload function', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('uploads with the function, fills in missing fields and reports errors', async () => {
    const progress: number[] = [];
    const api = new FileApi({
      listUrl: '/files',
      upload: (file, path, onProgress) => {
        onProgress(0.5);
        return Promise.resolve({ url: `/u${path}${file.name}` });
      }
    });
    expect(api.canUpload).toBe(true);
    const item = await api.upload(new File(['abc'], 'a.png', { type: 'image/png' }), '/x/', (f) => progress.push(f));
    expect(item).toEqual({ url: '/u/x/a.png', name: 'a.png', size: 3, type: 'image/png' });
    expect(progress).toEqual([0.5]);

    const failing = new FileApi({ listUrl: '/files', upload: () => Promise.reject(new Error('Quota exceeded')) });
    await expect(failing.upload(new File(['x'], 'a.png'), '/')).rejects.toThrow('Quota exceeded');
    const unsafe = new FileApi({ listUrl: '/files', upload: () => Promise.resolve({ url: 'javascript:alert(1)' }) });
    await expect(unsafe.upload(new File(['x'], 'a.png'), '/')).rejects.toThrow('Invalid upload response');
  });

  it('accepts blob: image URLs from the page but never in links or other schemes', async () => {
    const api = new FileApi({ listUrl: '/files', upload: () => Promise.resolve({ url: 'blob:https://example.com/1234-5678' }) });
    expect((await api.upload(new File(['x'], 'a.png'), '/')).url).toBe('blob:https://example.com/1234-5678');
    expect(parseHtml('<p><img src="blob:https://example.com/1234" alt="x"></p>').textContent).toBe('');
    const html = (await import('../src/html')).serializeHtml(parseHtml('<p><img src="blob:https://example.com/1234" alt="x"><a href="blob:https://example.com/1234">x</a><img src="blob:javascript:1"></p>'));
    expect(html).toBe('<p><img src="blob:https://example.com/1234" alt="x">x</p>');
  });
});
