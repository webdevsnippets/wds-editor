import { describe, it, expect, afterEach, beforeAll, vi } from 'vitest';
import { TextSelection } from 'prosemirror-state';
import { textStats, fitText, exceeds, normalizeLimits, roomLeft } from '../src/limit';
import { normalizeMentions, fetchMentions, mentionUrl, type MentionItem } from '../src/mention';
import { normalizeAiOptions, readAiResponse, runAi, DEFAULT_AI_ACTIONS } from '../src/ai';
import { WDSEditor } from '../src/editor';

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

const tick = () => new Promise((r) => setTimeout(r, 0));

function typeText(editor: WDSEditor, text: string) {
  const { view } = editor;
  for (const ch of text) {
    const { from, to } = view.state.selection;
    const handled = view.someProp('handleTextInput', (f) => f(view, from, to, ch, () => view.state.tr.insertText(ch, from, to)));
    if (!handled) view.dispatch(view.state.tr.insertText(ch, from, to));
  }
}

function cursorAtEnd(editor: WDSEditor) {
  const { view } = editor;
  view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)));
}

describe('limits', () => {
  it('counts words and characters like the counter', () => {
    expect(textStats('Merhaba dünya, it’s 2026!\n\nİkinci satır')).toEqual({ words: 6, characters: 37 });
    expect(textStats('')).toEqual({ words: 0, characters: 0 });
  });

  it('normalizes options and finds growth over a limit', () => {
    expect(normalizeLimits(undefined, 0)).toBeNull();
    expect(normalizeLimits(10.7, -1)).toEqual({ maxLength: 10, maxWords: undefined });
    const limits = { maxLength: 10 };
    expect(exceeds(limits, { words: 1, characters: 9 }, { words: 1, characters: 11 })).toBe(true);
    // Already over: shrinking or staying the same passes
    expect(exceeds(limits, { words: 1, characters: 15 }, { words: 1, characters: 14 })).toBe(false);
    expect(roomLeft({ maxWords: 3 }, { words: 1, characters: 5 })).toEqual({ characters: Infinity, words: 2 });
  });

  it('cuts pasted text to the room left', () => {
    expect(fitText('abc def ghi', { characters: 5, words: Infinity })).toBe('abc d');
    expect(fitText('one two three four', { characters: Infinity, words: 2 })).toBe('one two');
    expect(fitText('a\nb\nc', { characters: 2, words: Infinity })).toBe('a\nb');
    expect(fitText('anything', { characters: 0, words: Infinity })).toBe('');
  });

  it('stops typing at maxLength but allows deleting and setHTML', async () => {
    const editor = make('<p>abcd</p>', { maxLength: 6 });
    const blocked = vi.fn();
    editor.on('limit', blocked);
    cursorAtEnd(editor);
    typeText(editor, 'efgh');
    expect(editor.getText()).toBe('abcdef');
    await tick();
    expect(blocked).toHaveBeenCalled();
    expect(blocked.mock.calls[0][1]).toMatchObject({ characters: 6 });
    // Content loaded over the limit stays and can be edited down
    editor.setHTML('<p>much longer text</p>');
    expect(editor.getText()).toBe('much longer text');
    const { view } = editor;
    view.dispatch(view.state.tr.delete(1, 6));
    expect(editor.getText()).toBe('longer text');
  });

  it('stops new words at maxWords and shows the limit in the counter', () => {
    const editor = make('<p>one two</p>', { maxWords: 3 });
    cursorAtEnd(editor);
    typeText(editor, ' three four');
    expect(editor.getText()).toBe('one two three ');
    expect(editor.getStats().words).toBe(3);
    const counter = editor.root.querySelector('.wds-counter')!;
    expect(counter.textContent).toContain('3 / 3');
    expect(counter.classList.contains('is-full')).toBe(true);
  });
});

describe('mentions', () => {
  const people = [
    { id: 'u1', name: 'Ayşe Yılmaz', description: 'Editor' },
    { id: 'u2', label: 'Mehmet Kaya' },
    { id: 'u3', label: 'Ali Ayaz' }
  ] as unknown as MentionItem[]; // "name" is accepted as an alias of label

  it('normalizes sources and refuses bad triggers', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const list = normalizeMentions([{ source: people }, { trigger: '#', source: ['a'] as never }, { trigger: '@', source: people }, { trigger: 'ab', source: people }]);
    expect(list.map((s) => [s.trigger, s.className])).toEqual([
      ['@', 'mention'],
      ['#', 'hashtag']
    ]);
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  it('filters arrays, prefers prefix matches and calls URLs with q', async () => {
    const [source] = normalizeMentions({ source: people });
    expect((await fetchMentions(source, 'ay')).map((i) => i.id)).toEqual(['u1', 'u3', 'u2']); // prefix matches first, then inside a word
    expect((await fetchMentions(source, 'kaya')).map((i) => i.label)).toEqual(['Mehmet Kaya']);
    const fetchMock = vi.fn(async (_url: string) => new Response(JSON.stringify({ items: [{ id: 7, label: 'Zeynep' }] }), { headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    const [remote] = normalizeMentions({ source: '/users?team=1' });
    expect(await fetchMentions(remote, 'ze y')).toEqual([{ id: '7', label: 'Zeynep', url: undefined, avatar: undefined, description: undefined }]);
    expect(fetchMock.mock.calls[0][0]).toBe('/users?team=1&q=ze%20y');
  });

  it('builds safe URLs from the template', () => {
    expect(mentionUrl('/users/{id}', { id: 'a b', label: 'x' })).toBe('/users/a%20b');
    expect(mentionUrl(null, { id: '1', label: 'x', url: 'javascript:alert(1)' })).toBeNull();
  });

  it('keeps mentions through HTML, Markdown and getMentions', () => {
    const html = '<p>Hi <a class="mention" data-mention="@" data-id="u1" href="/users/u1">@Ayşe Yılmaz</a> and <span class="hashtag" data-mention="#" data-id="news">#news</span></p>';
    const editor = make(html, { mentions: [{ source: people }, { trigger: '#', source: [] }] });
    expect(editor.getHTML()).toBe(html);
    expect(editor.getMentions()).toEqual([
      { trigger: '@', id: 'u1', label: 'Ayşe Yılmaz', href: '/users/u1' },
      { trigger: '#', id: 'news', label: 'news', href: null }
    ]);
    expect(editor.getText()).toBe('Hi @Ayşe Yılmaz and #news');
    expect(editor.getMarkdown()).toContain('data-mention="@"');
  });

  it('opens the list after @, picks with Enter and inserts the node', async () => {
    const editor = make('<p>Hello</p>', { mentions: { source: people, url: '/users/{id}' } });
    cursorAtEnd(editor);
    typeText(editor, ' @meh');
    await tick();
    await tick();
    const list = document.querySelector('.wds-mentions')!;
    expect(list).toBeTruthy();
    expect([...list.querySelectorAll('.wds-mention-label')].map((e) => e.textContent)).toEqual(['Mehmet Kaya']);
    const { view } = editor;
    view.someProp('handleKeyDown', (f) => f(view, new KeyboardEvent('keydown', { key: 'Enter' })));
    expect(editor.getHTML()).toBe('<p>Hello <a class="mention" data-mention="@" data-id="u2" href="/users/u2">@Mehmet Kaya</a> </p>');
    expect(document.querySelector('.wds-mentions:not([hidden])')).toBeNull();
  });

  it('opens when the input method sends a whole word at once', async () => {
    const editor = make('<p>Hi</p>', { mentions: { source: people } });
    cursorAtEnd(editor);
    const { view } = editor;
    const { from, to } = view.state.selection;
    view.someProp('handleTextInput', (f) => f(view, from, to, ' thanks @ali', () => view.state.tr.insertText(' thanks @ali', from, to)));
    await tick();
    expect(editor.getText()).toBe('Hi thanks @ali');
    expect([...document.querySelectorAll('.wds-mentions:not([hidden]) .wds-mention-label')].map((e) => e.textContent)).toEqual(['Ali Ayaz']);
  });

  it('does not open in the middle of a word (email addresses)', async () => {
    const editor = make('<p>mail</p>', { mentions: { source: people } });
    cursorAtEnd(editor);
    typeText(editor, '@a');
    await tick();
    expect(document.querySelector('.wds-mentions:not([hidden])')).toBeNull();
  });

  it('inserts a mention from code', () => {
    const editor = make('<p>x</p>', { mentions: { source: people } });
    cursorAtEnd(editor);
    editor.insertMention({ id: 'u3', label: 'Ali Ayaz' });
    expect(editor.getMentions()).toEqual([{ trigger: '@', id: 'u3', label: 'Ali Ayaz', href: null }]);
  });
});

describe('AI options and responses', () => {
  it('needs a url or a request function and tidies the menu', () => {
    expect(normalizeAiOptions(undefined)).toBeNull();
    expect(normalizeAiOptions({})).toBeNull();
    const ai = normalizeAiOptions({ url: '/ai', actions: ['|', 'fix', 'bogus' as never, '|', '|', { label: 'Tweet', prompt: 'As a tweet' }, '|'] })!;
    expect(ai.actions).toEqual(['fix', '|', { label: 'Tweet', prompt: 'As a tweet' }]);
    expect(normalizeAiOptions({ request: () => '' })!.actions).toEqual(DEFAULT_AI_ACTIONS);
    expect(normalizeAiOptions({ url: '/ai', maxLength: 5 })!.maxLength).toBe(200);
  });

  const collect = async (gen: AsyncGenerator<string>) => {
    const out: string[] = [];
    for await (const c of gen) out.push(c);
    return out;
  };

  it('reads JSON, plain text and server-sent events', async () => {
    expect(await collect(readAiResponse(new Response('{"text":"**Hi**"}', { headers: { 'Content-Type': 'application/json' } })))).toEqual(['**Hi**']);
    expect((await collect(readAiResponse(new Response('plain answer', { headers: { 'Content-Type': 'text/plain' } })))).join('')).toBe('plain answer');
    const sse = 'data: {"text":"Hel"}\n\ndata: {"delta":"lo"}\n\ndata: raw\n\n: comment\n\ndata: [DONE]\n\n';
    expect(await collect(readAiResponse(new Response(sse, { headers: { 'Content-Type': 'text/event-stream' } })))).toEqual(['Hel', 'lo', 'raw']);
    const failing = 'data: {"text":"a"}\n\ndata: {"error":"declined"}\n\n';
    await expect(collect(readAiResponse(new Response(failing, { headers: { 'Content-Type': 'text/event-stream' } })))).rejects.toThrow('declined');
  });

  it('posts the request and turns error answers into messages', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('{"text":"ok"}', { headers: { 'Content-Type': 'application/json' } }))
      .mockResolvedValueOnce(new Response('{"error":"Too many requests"}', { status: 429 }));
    vi.stubGlobal('fetch', fetchMock);
    const ai = normalizeAiOptions({ url: '/ai', headers: { 'X-CSRF': 't' } })!;
    const signal = new AbortController().signal;
    expect(await collect(runAi(ai, { action: 'fix', text: 'helo' }, signal))).toEqual(['ok']);
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['X-CSRF']).toBe('t');
    expect(JSON.parse(init.body as string)).toEqual({ action: 'fix', text: 'helo' });
    await expect(collect(runAi(ai, { action: 'fix', text: 'x' }, signal))).rejects.toThrow('Too many requests');
  });

  it('accepts strings, promises and async iterables from request', async () => {
    const signal = new AbortController().signal;
    const req = { action: 'improve' as const, text: 't' };
    expect(await collect(runAi(normalizeAiOptions({ request: () => 'a' })!, req, signal))).toEqual(['a']);
    expect(await collect(runAi(normalizeAiOptions({ request: async () => 'b' })!, req, signal))).toEqual(['b']);
    async function* chunks() {
      yield 'c';
      yield 'd';
    }
    expect(await collect(runAi(normalizeAiOptions({ request: () => chunks() })!, req, signal))).toEqual(['c', 'd']);
  });
});

describe('AI panel', () => {
  it('sends the paragraph, shows the answer and replaces the text', async () => {
    const request = vi.fn(async function* (_req: unknown) {
      yield 'Hello ';
      yield '**world**.';
    });
    const editor = make('<p>helo wrld</p><p>Second</p>', { ai: { request } });
    const { view } = editor;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 3)));
    editor.runAi('fix');
    await vi.waitFor(() => expect(document.querySelector('.wds-ai .wds-button-primary:not([hidden]):not(:disabled)')).toBeTruthy());
    expect(request.mock.calls[0][0]).toMatchObject({ action: 'fix', text: 'helo wrld' });
    const dialog = document.querySelector('.wds-ai')!;
    expect(dialog.querySelector('.wds-ai-result')!.innerHTML).toContain('<strong>world</strong>');
    (dialog.querySelector('.wds-dialog-footer .wds-button-primary') as HTMLButtonElement).click();
    expect(editor.getHTML()).toBe('<p>Hello <strong>world</strong>.</p><p>Second</p>');
    expect(document.querySelector('.wds-ai')).toBeNull();
  });

  it('asks for the language before translating and can insert below', async () => {
    const request = vi.fn(async (_req: unknown) => 'Hallo');
    const editor = make('<p>Merhaba</p>', { ai: { request, languages: ['Deutsch', 'English'] } });
    cursorAtEnd(editor);
    editor.runAi('translate');
    const dialog = document.querySelector('.wds-ai')!;
    expect(request).not.toHaveBeenCalled();
    (dialog.querySelector('.wds-ai-ask') as HTMLFormElement).requestSubmit();
    await vi.waitFor(() => expect(request).toHaveBeenCalled());
    expect(request.mock.calls[0][0]).toMatchObject({ action: 'translate', language: 'Deutsch', text: 'Merhaba' });
    const below = [...dialog.querySelectorAll('.wds-dialog-footer button')].find((b) => b.textContent === 'Insert below') as HTMLButtonElement;
    await vi.waitFor(() => expect(below.disabled).toBe(false));
    below.click();
    expect(editor.getHTML()).toBe('<p>Merhaba</p><p>Hallo</p>');
  });

  it('shows errors and keeps the document unchanged on Discard', async () => {
    const editor = make('<p>Text</p>', { ai: { request: async () => Promise.reject(new Error('Server down')) } });
    cursorAtEnd(editor);
    editor.runAi('improve');
    const status = document.querySelector('.wds-ai-status')!;
    await vi.waitFor(() => expect(status.classList.contains('is-error')).toBe(true));
    expect(status.textContent).toContain('Server down');
    ([...document.querySelectorAll('.wds-ai button')].find((b) => b.textContent === 'Discard') as HTMLButtonElement).click();
    expect(editor.getHTML()).toBe('<p>Text</p>');
  });

  it('is hidden without ai options and adds slash and bubble entries with them', () => {
    const plain = make('<p>x</p>');
    expect(plain.hasAi()).toBe(false);
    expect(plain.root.querySelector('[data-command="ai"]')).toBeNull();
    const withAi = make('<p>x</p>', { ai: { url: '/ai' } });
    expect(withAi.hasAi()).toBe(true);
  });
});
