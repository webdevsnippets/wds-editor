import { describe, it, expect, afterEach, beforeAll, vi } from 'vitest';
import { WDSEditor } from '../src/editor';
import { DEFAULT_TOOLBAR, TOOLBAR_PRESETS, toolbarItems } from '../src/toolbar';

beforeAll(() => {
  const rect = { x: 0, y: 0, top: 10, left: 10, right: 20, bottom: 20, width: 10, height: 10, toJSON: () => ({}) };
  Range.prototype.getClientRects ??= () => [rect] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect ??= () => rect as DOMRect;
});

const editors: WDSEditor[] = [];
function make(options: Record<string, unknown> = {}): WDSEditor {
  const host = document.createElement('div');
  document.body.append(host);
  const editor = WDSEditor.init({ selector: host, content: '<p>Hi</p>', ...options });
  editors.push(editor);
  return editor;
}

afterEach(() => {
  editors.splice(0).forEach((e) => e.destroy());
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

/** Item names shown in the main toolbar, in order. */
const items = (editor: WDSEditor) =>
  [...editor.root.querySelectorAll<HTMLElement>(':scope > .wds-toolbar [data-item]')].map((el) => el.dataset.item);

const typeSlash = (editor: WDSEditor) => {
  const { view } = editor;
  const at = view.state.selection.from;
  view.someProp('handleTextInput', (f) => f(view, at, at, '/', () => view.state.tr.insertText('/', at, at)));
};

describe('1.9.0 presets', () => {
  it('every preset item exists and the lists are nested basic < standard < advanced', () => {
    for (const list of Object.values(TOOLBAR_PRESETS)) {
      for (const name of list) if (name !== '|') expect(toolbarItems[name], name).toBeDefined();
    }
    const real = (list: readonly string[]) => list.filter((n) => n !== '|');
    for (const name of real(TOOLBAR_PRESETS.basic)) expect(TOOLBAR_PRESETS.standard).toContain(name);
    for (const name of real(TOOLBAR_PRESETS.standard)) expect(TOOLBAR_PRESETS.advanced).toContain(name);
    expect(TOOLBAR_PRESETS.advanced).toBe(DEFAULT_TOOLBAR);
    expect(WDSEditor.presets).toBe(TOOLBAR_PRESETS);
  });

  it('without a preset the toolbar stays the full default one', () => {
    const editor = make();
    expect(items(editor)).toContain('fontFamily');
    expect(items(editor)).toContain('charmap');
  });

  it('preset "basic" shows a short toolbar, a short bubble toolbar and no "/" menu', () => {
    const editor = make({ preset: 'basic' });
    expect(items(editor)).toEqual(TOOLBAR_PRESETS.basic.filter((n) => n !== '|'));
    const bubble = [...editor.root.querySelectorAll<HTMLElement>('.wds-bubble [data-item]')].map((el) => el.dataset.item);
    expect(bubble).toEqual(['bold', 'italic', 'link']);
    editor.view.focus();
    typeSlash(editor);
    expect(document.querySelector('.wds-slash:not([hidden])')).toBeNull();
  });

  it('preset "standard" hides items whose option is not set', () => {
    const editor = make({ preset: 'standard' });
    const shown = items(editor);
    expect(shown).toContain('table');
    expect(shown).toContain('source');
    expect(shown).not.toContain('fontFamily');
    for (const name of ['file', 'template', 'snippets', 'shortcode', 'ai']) expect(shown).not.toContain(name);
    const withAi = make({ preset: 'standard', ai: { url: '/ai' } });
    expect(items(withAi)).toContain('ai');
  });

  it('the toolbar option wins over the preset and also takes a preset name', () => {
    expect(items(make({ preset: 'basic', toolbar: 'bold italic' }))).toEqual(['bold', 'italic']);
    expect(items(make({ toolbar: 'standard' }))).not.toContain('fontFamily');
    expect(items(make({ toolbar: [...WDSEditor.presets.basic, '|', 'image'] }))).toContain('image');
    const slashOn = make({ preset: 'basic', slashMenu: true });
    slashOn.view.focus();
    typeSlash(slashOn);
    expect(document.querySelector('.wds-slash:not([hidden])')).not.toBeNull();
  });

  it('custom buttons join a preset toolbar, and addButton does not change the shared lists', () => {
    const before = [...DEFAULT_TOOLBAR];
    const button = { label: 'Save', onClick: () => {} };
    const editor = make({ preset: 'basic', buttons: { save: button } });
    expect(items(editor)).toContain('save');
    const full = make();
    full.addButton('extra', { label: 'Extra', onClick: () => {} });
    expect(items(full)).toContain('extra');
    expect(DEFAULT_TOOLBAR).toEqual(before);
    expect(items(make())).not.toContain('extra');
  });

  it('an unknown preset warns and falls back to the full toolbar', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = make({ preset: 'tiny' });
    expect(warn).toHaveBeenCalledOnce();
    expect(items(editor)).toContain('fontFamily');
  });
});

import { VersionStore, diffBlocks, diffWords, versionBlocks } from '../src/versions';
import { undo } from 'prosemirror-history';

const lastItems = (editor: WDSEditor) =>
  [...editor.root.querySelectorAll<HTMLElement>('.wds-toolbar [data-item]')].map((el) => el.dataset.item);

describe('1.9.0 inline mode', () => {
  function inline(html = '<p>Hello <strong>page</strong></p>', options: Record<string, unknown> = {}) {
    const host = document.createElement('article');
    host.className = 'post-body';
    host.innerHTML = html;
    document.body.append(host);
    const editor = WDSEditor.init({ selector: host, inline: true, ...options });
    editors.push(editor);
    return { host, editor };
  }

  it('edits the element in place with a floating panel', () => {
    const { host, editor } = inline();
    expect(editor.root.parentElement).toBe(host);
    expect(editor.root.classList.contains('wds-inline')).toBe(true);
    expect(editor.root.classList.contains('wds-site-styles')).toBe(true);
    const panel = editor.root.querySelector(':scope > .wds-inline-panel')!;
    expect(panel.querySelector('.wds-toolbar')).not.toBeNull();
    expect(panel.querySelector('.wds-branding')).not.toBeNull();
    expect(lastItems(editor)).not.toContain('fullscreen');
    expect(editor.getHTML()).toBe('<p>Hello <strong>page</strong></p>');
    editor.toggleFullscreen();
    expect(editor.root.classList.contains('is-fullscreen')).toBe(false);
  });

  it('shows the panel while focused and hides it after focus leaves', () => {
    vi.useFakeTimers();
    try {
      const { editor } = inline();
      editor.view.dom.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      expect(editor.root.classList.contains('is-active')).toBe(true);
      editor.view.dom.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
      vi.advanceTimersByTime(200);
      expect(editor.root.classList.contains('is-active')).toBe(false);
      editor.setReadOnly(true);
      editor.view.dom.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      expect(editor.root.classList.contains('is-active')).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('puts the edited HTML back into the element on destroy', () => {
    const { host, editor } = inline('<p>Old</p>');
    editor.setHTML('<h2>New</h2><p>Text</p>');
    editor.destroy();
    expect(host.innerHTML).toBe('<h2>New</h2><p>Text</p>');
  });

  it('a textarea keeps the normal editor', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const area = document.createElement('textarea');
    area.value = '<p>x</p>';
    document.body.append(area);
    const editor = WDSEditor.init({ selector: area, inline: true });
    editors.push(editor);
    expect(warn).toHaveBeenCalledOnce();
    expect(editor.root.classList.contains('wds-inline')).toBe(false);
  });
});

describe('1.9.0 version history', () => {
  afterEach(() => localStorage.clear());

  it('stores versions newest first, skips duplicates and keeps at most max', () => {
    const store = new VersionStore({ key: 't1', max: 3 }, 'x');
    expect(store.save('<p>a</p>', 'manual', undefined, 1)).not.toBeNull();
    expect(store.save('<p>a</p>', 'manual', 'Named', 2)!.time).toBe(1);
    expect(store.list()[0].label).toBe('Named');
    store.save('<p>b c</p>', 'auto', undefined, 3);
    store.save('<p>d</p>', 'auto', undefined, 4);
    store.save('<p>e</p>', 'auto', undefined, 5);
    expect(store.list().map((v) => v.html)).toEqual(['<p>e</p>', '<p>d</p>', '<p>b c</p>']);
    expect(store.list()[2].words).toBe(2);
    store.remove(store.list()[0].id);
    expect(store.list()).toHaveLength(2);
    store.clear();
    expect(store.list()).toEqual([]);
  });

  it('keeps the opened content on the first change, then one version per interval', () => {
    const store = new VersionStore({ key: 't2', interval: 5 }, 'x');
    expect(store.changed('<p>1</p>', '<p>0</p>', 1000)).toBeNull();
    expect(store.list().map((v) => [v.kind, v.html])).toEqual([['opened', '<p>0</p>']]);
    expect(store.changed('<p>2</p>', '<p>0</p>', 1000 + 60_000)).toBeNull();
    expect(store.changed('<p>3</p>', '<p>0</p>', 1000 + 5 * 60_000)!.kind).toBe('auto');
    expect(store.leave('<p>4</p>', 1000 + 6 * 60_000)!.html).toBe('<p>4</p>');
    expect(store.leave('<p>4</p>')).toBeNull();
    const fresh = new VersionStore({ key: 't3' }, 'x');
    expect(fresh.leave('<p>x</p>')).toBeNull(); // nothing edited in this session
  });

  it('drops the oldest versions when storage is full', () => {
    const store = new VersionStore({ key: 't4' }, 'x');
    store.save('<p>old</p>', 'auto', undefined, 1);
    const setItem = Storage.prototype.setItem;
    let calls = 0;
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
      if (++calls === 1) throw new DOMException('full', 'QuotaExceededError');
      setItem.call(this, k, v);
    });
    store.save('<p>new</p>', 'auto', undefined, 2);
    spy.mockRestore();
    expect(store.list().map((v) => v.html)).toEqual(['<p>new</p>']);
  });

  it('compares word by word and block by block', () => {
    expect(diffWords('the quick fox', 'the slow fox')).toEqual([
      { type: 'same', text: 'the ' },
      { type: 'removed', text: 'quick' },
      { type: 'added', text: 'slow' },
      { type: 'same', text: ' fox' }
    ]);
    const before = versionBlocks('<h2>Title</h2><p>one two</p><p>keep</p><p>gone</p>');
    const after = versionBlocks('<h2>Title</h2><p>one three</p><p><strong>keep</strong></p><ul><li><p>new</p></li></ul>');
    const diff = diffBlocks(before, after)!;
    expect(diff.map((b) => b.type)).toEqual(['same', 'changed', 'format', 'changed']);
    const added = diffBlocks(versionBlocks('<p>a</p>'), versionBlocks('<p>a</p><p>b</p>'))!;
    expect(added.map((b) => b.type)).toEqual(['same', 'added']);
    const removed = diffBlocks(versionBlocks('<p>a</p><p>b</p>'), versionBlocks('<p>a</p>'))!;
    expect(removed.map((b) => b.type)).toEqual(['same', 'removed']);
  });

  it('editor: toolbar button, save, restore with undo, and the form submit', () => {
    const form = document.createElement('form');
    const area = document.createElement('textarea');
    area.id = 'post';
    area.value = '<p>First</p>';
    form.append(area);
    document.body.append(form);
    const editor = WDSEditor.init({ selector: area, versions: { key: 'post-1' } });
    editors.push(editor);
    expect(items(editor)).toContain('versions');
    expect(items(make())).not.toContain('versions');

    editor.setHTML('<p>Second</p>');
    expect(editor.getVersions().map((v) => v.kind)).toEqual(['opened']);
    const saved = editor.saveVersion('Draft A')!;
    expect(saved.label).toBe('Draft A');
    editor.setHTML('<p>Third</p>');
    expect(editor.restoreVersion(saved.id)).toBe(true);
    expect(editor.getHTML()).toBe('<p>Second</p>');
    expect(editor.getVersions()[0]).toMatchObject({ kind: 'restore', html: '<p>Third</p>' });
    undo(editor.view.state, editor.view.dispatch);
    expect(editor.getHTML()).toBe('<p>Third</p>');

    form.dispatchEvent(new Event('submit'));
    expect(editor.getVersions()[0].kind).toBe('restore'); // same content as the newest: not saved twice
    editor.setHTML('<p>Fourth</p>');
    form.dispatchEvent(new Event('submit'));
    expect(editor.getVersions()[0]).toMatchObject({ kind: 'submit', html: '<p>Fourth</p>' });
  });

  it('editor: the dialog lists versions, shows the differences and restores', () => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      this.removeAttribute('open');
    };
    const editor = make({ content: '<p>alpha beta</p>', versions: { key: 'dlg' } });
    editor.setHTML('<p>alpha gamma</p><p>extra</p>');
    editor.openVersions();
    const dialog = editor.root.querySelector('dialog.wds-versions')!;
    expect(dialog.querySelectorAll('.wds-versions-item')).toHaveLength(1);
    const preview = dialog.querySelector('.wds-versions-preview')!;
    expect(preview.querySelector('ins')!.textContent).toBe('beta');
    expect(preview.querySelector('del')!.textContent).toBe('gamma');
    expect(preview.querySelector('.wds-diff-removed')!.textContent).toBe('extra');
    expect(dialog.querySelector('.wds-versions-summary')!.textContent).toContain('1 removed');
    dialog.querySelector<HTMLButtonElement>('.wds-dialog-footer .wds-button-primary')!.click();
    expect(editor.getHTML()).toBe('<p>alpha beta</p>');
    expect(editor.root.querySelector('dialog.wds-versions')).toBeNull();
  });
});
