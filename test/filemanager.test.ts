import { describe, it, expect, afterEach } from 'vitest';
import { normalizeList, matchesAccept, isImage, normalizePath, formatSize } from '../src/filemanager/api';
import { parseHtml, serializeHtml } from '../src/html';
import { WDSEditor } from '../src/editor';
import { NodeSelection } from 'prosemirror-state';

const roundTrip = (html: string) => serializeHtml(parseHtml(html));

describe('file list contract', () => {
  it('accepts the full object form', () => {
    const list = normalizeList({
      path: '/blog/',
      q: 'x',
      folders: [{ name: '2026', path: '/blog/2026' }, { name: 'bad' }],
      files: [
        { url: '/u/a.jpg', name: 'a.jpg', size: 10, width: 2, height: 1, type: 'IMAGE/JPEG', modified: '2026-12-01T10:00:00Z', thumb: '/u/t/a.jpg' },
        { url: 'javascript:alert(1)', name: 'evil' },
        { name: 'no-url.png' },
        { url: '/u/b.pdf', name: 'b.pdf', size: -1, modified: 'not a date', thumb: 'javascript:x' }
      ],
      hasMore: true
    });
    expect(list.path).toBe('/blog');
    expect(list.serverSearch).toBe(true);
    expect(list.hasMore).toBe(true);
    expect(list.folders).toEqual([{ name: '2026', path: '/blog/2026' }]);
    expect(list.files).toEqual([
      { url: '/u/a.jpg', name: 'a.jpg', size: 10, width: 2, height: 1, type: 'image/jpeg', modified: '2026-12-01T10:00:00Z', thumb: '/u/t/a.jpg' },
      { url: '/u/b.pdf', name: 'b.pdf' }
    ]);
  });

  it('accepts a plain array and garbage', () => {
    expect(normalizeList([{ url: '/a.png', name: 'a.png' }]).files).toHaveLength(1);
    expect(normalizeList([{ url: '/a.png', name: 'a.png' }]).serverSearch).toBe(false);
    expect(normalizeList(null).files).toEqual([]);
    expect(normalizeList('x', '/docs').path).toBe('/docs');
  });

  it('never keeps .. in paths', () => {
    expect(normalizePath('/a/../../b//c/')).toBe('/a/b/c');
    expect(normalizePath('')).toBe('/');
  });

  it('matches accept rules like <input accept>', () => {
    expect(matchesAccept({ name: 'a.JPG' }, 'image/*')).toBe(true);
    expect(matchesAccept({ name: 'a.pdf' }, 'image/*')).toBe(false);
    expect(matchesAccept({ name: 'a.pdf' }, 'image/*, .pdf')).toBe(true);
    expect(matchesAccept({ name: 'x', type: 'application/pdf' }, 'application/pdf')).toBe(true);
    expect(matchesAccept({ name: 'a.exe' }, '')).toBe(true);
    expect(isImage({ name: 'photo', url: '/p.webp' })).toBe(true);
    expect(isImage({ name: 'doc.pdf' })).toBe(false);
  });

  it('formats sizes', () => {
    expect(formatSize(512)).toBe('512 B');
    expect(formatSize(1536)).toBe('1.5 KB');
    expect(formatSize(5 * 1024 * 1024)).toBe('5.0 MB');
    expect(formatSize(undefined)).toBe('');
  });
});

describe('images in HTML', () => {
  it('round trips attributes and alignment', () => {
    expect(roundTrip('<p><img src="/a.jpg" alt="A" width="300" height="200" style="float: right"></p>')).toBe(
      '<p><img src="/a.jpg" alt="A" width="300" height="200" style="float: right; margin: 0 0 1em 1em"></p>'
    );
    expect(roundTrip('<p><img src="/a.jpg" style="display:block;margin-left:auto;margin-right:auto"></p>')).toContain('display: block');
  });

  it('drops unsafe sources and event handlers', () => {
    expect(roundTrip('<p>x<img src="javascript:alert(1)"><img src="data:image/png;base64,AAAA"><img src="/ok.png" onerror="alert(1)"></p>')).toBe(
      '<p>x<img src="/ok.png" alt=""></p>'
    );
  });

  it('wraps a top level image in a paragraph', () => {
    expect(roundTrip('<img src="/a.png" alt="">')).toBe('<p><img src="/a.png" alt=""></p>');
  });
});

describe('editor image and file API', () => {
  let editor: WDSEditor | null = null;
  afterEach(() => {
    editor?.destroy();
    editor = null;
    document.body.innerHTML = '';
  });

  const make = (html: string, fileManager = false) => {
    document.body.innerHTML = `<textarea id="c">${html}</textarea>`;
    editor = WDSEditor.init({ selector: '#c', fileManager: fileManager ? { listUrl: '/files.json' } : undefined });
    return editor;
  };

  it('inserts images and rejects unsafe ones', () => {
    const e = make('<p>a</p>');
    expect(e.insertImage({ src: '/x.png', alt: 'X', width: 120, align: 'center' })).toBe(true);
    expect(e.insertImage({ src: 'javascript:alert(1)' })).toBe(false);
    expect(e.getHTML()).toContain('<img src="/x.png" alt="X" width="120" style="display: block');
  });

  it('links selected text or inserts the file name', () => {
    const e = make('<p>hello</p>');
    e.insertFileLink({ url: '/files/a.pdf', name: 'a.pdf' });
    expect(e.getHTML()).toBe('<p><a href="/files/a.pdf">a.pdf</a>hello</p>');
  });

  it('shows the file button only with a file manager', () => {
    expect(make('<p>a</p>').root.querySelector('[data-item=file]')).toBeNull();
    editor!.destroy();
    const e = make('<p>a</p>', true);
    expect(e.root.querySelector('[data-item=file]')).not.toBeNull();
    expect(e.root.querySelector('[data-item=image]')).not.toBeNull();
  });

  it('marks the image button active when an image is selected', () => {
    const e = make('<p>a<img src="/x.png"></p>');
    const view = e.view;
    view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, 2)));
    expect(e.root.querySelector('[data-item=image]')!.classList.contains('is-active')).toBe(true);
  });
});
