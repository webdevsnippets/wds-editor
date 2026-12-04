import { describe, it, expect, afterEach, vi } from 'vitest';
import { createElement, StrictMode, act, useState, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { WdsEditor, WDSEditor } from '../src/index';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLElement;

async function render(element: ReturnType<typeof createElement>) {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root!.render(element));
}

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

describe('wds-editor-react', () => {
  it('creates one editor, also in StrictMode, and removes it on unmount', async () => {
    const onInit = vi.fn();
    await render(createElement(StrictMode, null, createElement(WdsEditor, { defaultValue: '<p>Hi</p>', onInit, id: 'body' })));
    expect(container.querySelectorAll('.wds-editor')).toHaveLength(1);
    const editor = WDSEditor.get('#body')!;
    expect(editor.getHTML()).toBe('<p>Hi</p>');
    expect(onInit).toHaveBeenLastCalledWith(editor);
    await act(async () => root!.unmount());
    root = null;
    expect(document.querySelector('.wds-editor')).toBeNull();
  });

  it('works as a controlled component', async () => {
    let setValue: (v: string) => void = () => {};
    const changes: string[] = [];
    function App() {
      const [value, set] = useState('<p>One</p>');
      setValue = set;
      return createElement(WdsEditor, {
        value,
        id: 'c',
        onChange: (html: string) => {
          changes.push(html);
          set(html);
        }
      });
    }
    await render(createElement(App));
    const editor = WDSEditor.get('#c')!;
    expect(editor.getHTML()).toBe('<p>One</p>');

    // Typing in the editor reports the HTML once
    await act(async () => editor.insertHTML('<p>Two</p>'));
    expect(changes).toHaveLength(1);
    expect(changes[0]).toContain('Two');

    // A new value from outside replaces the content without echoing it back as a change
    await act(async () => setValue('<h2>Three</h2>'));
    expect(editor.getHTML()).toBe('<h2>Three</h2>');
    expect(changes).toHaveLength(1);
    await act(async () => editor.insertHTML('<p>Four</p>'));
    expect(changes).toHaveLength(2);
  });

  it('passes options, disabled, theme and the ref', async () => {
    const ref = createRef<WDSEditor | null>();
    function App({ disabled, theme }: { disabled: boolean; theme: 'light' | 'dark' }) {
      return createElement(WdsEditor, { ref, disabled, theme, defaultValue: '<p>x</p>', options: { toolbar: 'bold italic', wordCount: false } });
    }
    await render(createElement(App, { disabled: true, theme: 'light' }));
    const editor = ref.current!;
    expect(editor).toBeInstanceOf(WDSEditor);
    expect(editor.isReadOnly()).toBe(true);
    expect(editor.root.querySelectorAll(':scope > .wds-toolbar button')).toHaveLength(2);
    expect(editor.root.querySelector('.wds-counter')).toBeNull();
    await act(async () => root!.render(createElement(App, { disabled: false, theme: 'dark' })));
    expect(editor.isReadOnly()).toBe(false);
    expect(editor.root.dataset.theme).toBe('dark');
    await act(async () => root!.unmount());
    root = null;
    expect(ref.current).toBeNull();
  });
});
