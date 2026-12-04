import { describe, it, expect, afterEach } from 'vitest';
import { scopeSelector, splitSelectors } from '../src/contentcss';
import { videoEmbedUrl } from '../src/video';
import { findMatches } from '../src/find';
import { parseHtml, serializeHtml } from '../src/html';
import { WDSEditor } from '../src/editor';

describe('site styles: selector scoping', () => {
  const s = (sel: string) => scopeSelector(sel, ':where(.x)');

  it('splits selector lists only at top-level commas', () => {
    expect(splitSelectors('a, :is(b, c), [title="d,e"]')).toEqual(['a', ':is(b, c)', '[title="d,e"]']);
  });

  it('prefixes ordinary selectors', () => {
    expect(s('h2, .h2')).toBe(':where(.x) h2, :where(.x) .h2');
    expect(s('*, ::before, ::after')).toBe(':where(.x) *, :where(.x) ::before, :where(.x) ::after');
    expect(s('.prose :where(h2):not(:where(.not-prose *))')).toBe(':where(.x) .prose :where(h2):not(:where(.not-prose *))');
  });

  it('maps the document roots to the content wrapper', () => {
    expect(s(':root')).toBe(':where(.x)');
    expect(s('body')).toBe(':where(.x)');
    expect(s(':root, :host')).toBe(':where(.x), :where(.x)');
    expect(s('html body > p')).toBe(':where(.x) > p');
    expect(s('html > body')).toBe(':where(.x)');
    expect(s('html[data-theme=dark] a')).toBe(':where(.x)[data-theme=dark] a');
    expect(s('bodyguard')).toBe(':where(.x) bodyguard');
  });
});

describe('video embeds', () => {
  it('accepts YouTube and Vimeo addresses', () => {
    const yt = 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ';
    expect(videoEmbedUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=x')).toBe(yt);
    expect(videoEmbedUrl('youtu.be/dQw4w9WgXcQ')).toBe(yt);
    expect(videoEmbedUrl('https://m.youtube.com/shorts/dQw4w9WgXcQ')).toBe(yt);
    expect(videoEmbedUrl('https://youtu.be/dQw4w9WgXcQ?t=1m5s')).toBe(`${yt}?start=65`);
    expect(videoEmbedUrl('<iframe width="560" src="https://www.youtube.com/embed/dQw4w9WgXcQ?si=abc"></iframe>')).toBe(yt);
    expect(videoEmbedUrl('https://vimeo.com/76979871')).toBe('https://player.vimeo.com/video/76979871');
    expect(videoEmbedUrl('https://vimeo.com/76979871/8272103f6e')).toBe('https://player.vimeo.com/video/76979871?h=8272103f6e');
    expect(videoEmbedUrl('https://player.vimeo.com/video/76979871?h=abc123')).toBe('https://player.vimeo.com/video/76979871?h=abc123');
  });

  it('rejects everything else', () => {
    for (const bad of ['https://evil.example/embed/dQw4w9WgXcQ', 'https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ', 'javascript:alert(1)', 'https://www.youtube.com/watch?v=short', 'https://vimeo.com/about', '']) {
      expect(videoEmbedUrl(bad), bad).toBeNull();
    }
  });

  it('keeps only YouTube and Vimeo iframes in the HTML', () => {
    const html = serializeHtml(parseHtml('<iframe src="https://evil.example/x"></iframe><iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ" width="640" title="Demo"></iframe>'));
    expect(html).not.toContain('evil');
    expect(html).toContain('src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"');
    expect(html).toContain('title="Demo"');
    expect(html).toContain('max-width: 640px');
    expect(serializeHtml(parseHtml(html))).toBe(html);
  });
});

describe('find', () => {
  it('finds text inside blocks, with and without case', () => {
    const doc = parseHtml('<p>The cat and the <strong>Cat</strong></p><p>cat</p>');
    expect(findMatches(doc, 'cat', false)).toHaveLength(3);
    expect(findMatches(doc, 'cat', true)).toHaveLength(2);
    const [first] = findMatches(doc, 'cat', true);
    expect(doc.textBetween(first.from, first.to)).toBe('cat');
    expect(findMatches(doc, '', false)).toEqual([]);
  });
});

describe('editor options', () => {
  let editor: WDSEditor | null = null;
  afterEach(() => {
    editor?.destroy();
    editor = null;
    localStorage.clear();
    document.body.innerHTML = '';
  });
  const make = (options: Record<string, unknown>, html = '<p>x</p>') => {
    document.body.innerHTML = `<form><textarea id="c" name="body">${html}</textarea></form>`;
    editor = WDSEditor.init({ selector: '#c', language: 'en', ...options });
    return editor;
  };

  it('contentClass switches to site styles', () => {
    const e = make({ contentClass: 'prose lg:prose-lg' });
    expect(e.root.classList.contains('wds-site-styles')).toBe(true);
    expect(e.view.dom.className).toContain('prose lg:prose-lg');
    editor!.destroy();
    expect(make({}).root.classList.contains('wds-site-styles')).toBe(false);
  });

  it('insertVideo accepts only video addresses', () => {
    const e = make({});
    expect(e.insertVideo('https://example.com/video')).toBe(false);
    expect(e.insertVideo('https://youtu.be/dQw4w9WgXcQ', { title: 'Demo' })).toBe(true);
    expect(e.getHTML()).toContain('youtube-nocookie.com/embed/dQw4w9WgXcQ');
  });

  it('autosave offers a saved draft and the form submit removes it', async () => {
    localStorage.setItem('wds-editor:draft:post-1', JSON.stringify({ html: '<p>draft</p>', time: Date.now() }));
    const e = make({ autosave: { key: 'post-1', delay: 10 } });
    const bar = e.root.querySelector('.wds-draft')!;
    expect(bar).not.toBeNull();
    (bar.querySelector('.wds-button-primary') as HTMLButtonElement).click();
    expect(e.getHTML()).toBe('<p>draft</p>');
    e.setHTML('<p>newer</p>');
    await new Promise((r) => setTimeout(r, 30));
    expect(JSON.parse(localStorage.getItem('wds-editor:draft:post-1')!).html).toBe('<p>newer</p>');
    document.querySelector('form')!.dispatchEvent(new Event('submit'));
    expect(localStorage.getItem('wds-editor:draft:post-1')).toBeNull();
  });

  it('ignores expired drafts and drafts equal to the content', () => {
    localStorage.setItem('wds-editor:draft:a', JSON.stringify({ html: '<p>old</p>', time: Date.now() - 8 * 86_400_000 }));
    expect(make({ autosave: { key: 'a' } }).root.querySelector('.wds-draft')).toBeNull();
    expect(localStorage.getItem('wds-editor:draft:a')).toBeNull();
    editor!.destroy();
    localStorage.setItem('wds-editor:draft:b', JSON.stringify({ html: '<p>x</p>', time: Date.now() }));
    expect(make({ autosave: { key: 'b' } }).root.querySelector('.wds-draft')).toBeNull();
  });
});

describe('1.3.0: emoji, templates, shortcodes', () => {
  let editor: WDSEditor | null = null;
  afterEach(() => {
    editor?.destroy();
    editor = null;
    document.body.innerHTML = '';
  });
  const make = (options: Record<string, unknown>, html = '<p>x</p>') => {
    document.body.innerHTML = `<textarea id="c">${html}</textarea>`;
    editor = WDSEditor.init({ selector: '#c', language: 'en', ...options });
    return editor;
  };

  it('searches emoji by keyword prefixes', async () => {
    const { searchEmoji, emojiData, EMOJI_CATEGORIES } = await import('../src/emoji-data');
    expect(searchEmoji('heart red').map((e) => e.emoji)).toEqual(['❤️']);
    expect(searchEmoji('thu').map((e) => e.emoji)).toContain('👍');
    expect(searchEmoji('')).toEqual([]);
    for (const c of EMOJI_CATEGORIES) expect(emojiData()[c].length).toBeGreaterThan(40);
  });

  it('turns configured shortcodes into chips and keeps them as text in the HTML', () => {
    const html = '<p>A [gallery id="3"] B [button url="/x"]Buy[/button] [note] <code>[gallery]</code></p>';
    const e = make({ shortcodes: ['gallery', { name: 'button' }] }, html);
    expect([...e.root.querySelectorAll('.wds-shortcode')].map((el) => el.textContent)).toEqual(['[gallery id="3"]', '[button url="/x"]', '[/button]']);
    expect(e.getHTML()).toBe(html);
    expect(e.getText()).toContain('[gallery id="3"]');
  });

  it('converts shortcodes added later and leaves them alone without the option', () => {
    const e = make({ shortcodes: ['gallery'] });
    e.insertShortcode('[gallery ids="1,2"]');
    expect(e.root.querySelectorAll('.wds-shortcode')).toHaveLength(1);
    e.setHTML('<p>[gallery]</p><p>[gallery]</p>');
    expect(e.root.querySelectorAll('.wds-shortcode')).toHaveLength(2);
    editor!.destroy();
    const plain = make({}, '<p>[gallery]</p>');
    expect(plain.root.querySelectorAll('.wds-shortcode')).toHaveLength(0);
    expect(plain.getHTML()).toBe('<p>[gallery]</p>');
  });

  it('shows the template and shortcode buttons only when configured', () => {
    let e = make({});
    expect(e.root.querySelector('[data-item=template]')).toBeNull();
    expect(e.root.querySelector('[data-item=shortcode]')).toBeNull();
    expect(e.root.querySelector('[data-item=emoji]')).not.toBeNull();
    editor!.destroy();
    e = make({ templates: [{ title: 'A', html: '<p>a</p>' }], shortcodes: ['gallery'] });
    expect(e.root.querySelector('[data-item=template]')).not.toBeNull();
    expect(e.root.querySelector('[data-item=shortcode]')).not.toBeNull();
  });

  it('inserts blocks after the current paragraph or in place of an empty one', () => {
    // jsdom has no layout; scrollIntoView needs these
    const rect = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) };
    Range.prototype.getClientRects ??= () => [rect] as unknown as DOMRectList;
    Range.prototype.getBoundingClientRect ??= () => rect as DOMRect;
    const e = make({}, '<p>Intro</p>');
    e.insertBlocks('<h2>Title</h2><p>Body</p>');
    expect(e.getHTML()).toBe('<p>Intro</p><h2>Title</h2><p>Body</p>');
    e.setHTML('<p></p>');
    e.insertBlocks('<h2>Only</h2>');
    expect(e.getHTML()).toBe('<h2>Only</h2>');
  });
});
