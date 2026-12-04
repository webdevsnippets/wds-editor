import { describe, it, expect, beforeEach } from 'vitest';
import { WDSEditor } from '../src/editor';
import { safeUrl, normalizeLinkInput, cleanPastedHtml } from '../src/sanitize';
import { parseHtml, serializeHtml } from '../src/html';

const roundTrip = (html: string) => serializeHtml(parseHtml(html));

describe('sanitize', () => {
  it('blocks dangerous URL schemes', () => {
    expect(safeUrl('javascript:alert(1)')).toBeNull();
    expect(safeUrl(' JaVa\nScRiPt:alert(1)')).toBeNull();
    expect(safeUrl('data:text/html,hi')).toBeNull();
    expect(safeUrl('vbscript:x')).toBeNull();
  });
  it('keeps safe and relative URLs', () => {
    expect(safeUrl('https://example.com')).toBe('https://example.com');
    expect(safeUrl('/page')).toBe('/page');
    expect(safeUrl('#top')).toBe('#top');
    expect(safeUrl('mailto:a@b.co')).toBe('mailto:a@b.co');
  });
  it('normalizes typed links', () => {
    expect(normalizeLinkInput('example.com')).toBe('https://example.com');
    expect(normalizeLinkInput('info@example.com')).toBe('mailto:info@example.com');
    expect(normalizeLinkInput('javascript:alert(1)')).toBeNull();
    expect(normalizeLinkInput('  ')).toBeNull();
  });
  it('strips office clipboard noise', () => {
    expect(cleanPastedHtml('<p>a<o:p></o:p></p><!--x--><style>p{}</style>')).toBe('<p>a</p>');
  });
});

describe('html round trip', () => {
  it('removes scripts, event handlers and unsafe links', () => {
    const html = roundTrip('<p onclick="x()">Hi <a href="javascript:alert(1)">bad</a><script>alert(1)</script><img src=x onerror=alert(1)></p>');
    expect(html).toBe('<p>Hi bad<img src="x" alt=""></p>'); // the image stays, its onerror handler is gone
  });
  it('keeps supported formatting', () => {
    const html = '<h2>T</h2><p style="text-align: center"><strong>b</strong> <em>i</em> <u>u</u> <s>s</s> <code>c</code></p><ul><li><p>x</p></li></ul><blockquote><p>q</p></blockquote><hr><pre><code>let a;</code></pre>';
    expect(roundTrip(html).replace("center;", "center")).toBe(html);
  });
  it('adds rel to new-tab links', () => {
    expect(roundTrip('<p><a href="https://a.com" target="_blank">a</a></p>')).toBe('<p><a href="https://a.com" target="_blank" rel="noopener noreferrer">a</a></p>');
  });
  it('folds h5/h6 into h4', () => {
    expect(roundTrip('<h6>x</h6>')).toBe('<h4>x</h4>');
  });
  it('returns an empty string for an empty document', () => {
    expect(roundTrip('')).toBe('');
  });
});

describe('WDSEditor', () => {
  beforeEach(() => {
    document.body.innerHTML = '<form><textarea id="c" name="c"><p>Hello</p></textarea></form>';
  });

  it('mounts after a textarea and keeps it in sync', () => {
    const editor = WDSEditor.init({ selector: '#c', language: 'en' });
    const ta = document.getElementById('c') as HTMLTextAreaElement;
    expect(ta.style.display).toBe('none');
    expect(editor.getHTML()).toBe('<p>Hello</p>');
    editor.setHTML('<p>World</p>');
    expect(ta.value).toBe('<p>World</p>');
    editor.destroy();
    expect(ta.style.display).toBe('');
    expect(ta.value).toBe('<p>World</p>');
  });

  it('returns the same instance for the same element', () => {
    const a = WDSEditor.init({ selector: '#c' });
    const b = WDSEditor.init({ selector: '#c' });
    expect(a).toBe(b);
    a.destroy();
  });

  it('fires change and onChange', () => {
    const seen: string[] = [];
    const editor = WDSEditor.init({ selector: '#c', onChange: (html) => seen.push(html) });
    let events = 0;
    editor.on('change', () => events++);
    editor.setHTML('<p>x</p>');
    expect(seen).toEqual(['<p>x</p>']);
    expect(events).toBe(1);
    editor.destroy();
  });

  it('always shows branding (branding:false is ignored since 1.6.0)', () => {
    const a = WDSEditor.init({ selector: '#c' });
    expect(a.root.querySelector('.wds-branding')?.getAttribute('href')).toBe('https://webdevsnippets.com/wds-editor');
    a.destroy();
    const b = WDSEditor.init({ selector: '#c', branding: false, wordCount: false });
    expect(b.root.querySelector('.wds-branding')).not.toBeNull();
    b.destroy();
  });

  it('uses Turkish labels', () => {
    const editor = WDSEditor.init({ selector: '#c', language: 'tr' });
    expect(editor.root.querySelector('[data-item="bold"]')?.getAttribute('aria-label')).toBe('Kalın');
    editor.destroy();
  });

  it('applies source view edits', () => {
    const editor = WDSEditor.init({ selector: '#c' });
    editor.toggleSource();
    (editor.root.querySelector('.wds-source') as HTMLTextAreaElement).value = '<h3>From source</h3>';
    editor.toggleSource();
    expect(editor.getHTML()).toBe('<h3>From source</h3>');
    editor.destroy();
  });
});
