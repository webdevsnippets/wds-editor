import { describe, it, expect, afterEach } from 'vitest';
import { createApp, defineComponent, h, nextTick, ref, type App } from 'vue';
import { WdsEditor, WdsEditorPlugin, WDSEditor } from '../src/index';

let app: App | null = null;

function mount(component: ReturnType<typeof defineComponent>, plugin = false) {
  const container = document.createElement('div');
  document.body.append(container);
  app = createApp(component);
  if (plugin) app.use(WdsEditorPlugin);
  app.mount(container);
  return container;
}

afterEach(() => {
  app?.unmount();
  app = null;
  document.body.innerHTML = '';
});

describe('wds-editor-vue', () => {
  it('supports v-model without echoing outside changes', async () => {
    const value = ref('<p>One</p>');
    const changes: string[] = [];
    let instance: WDSEditor | null = null;
    const container = mount(
      defineComponent({
        setup: () => () =>
          h(WdsEditor, {
            modelValue: value.value,
            'onUpdate:modelValue': (v: string) => (value.value = v),
            onChange: (v: string) => changes.push(v),
            onInit: (e: WDSEditor) => (instance = e)
          })
      })
    );
    expect(container.querySelectorAll('.wds-editor')).toHaveLength(1);
    const editor = instance!;
    expect(editor.getHTML()).toBe('<p>One</p>');

    editor.insertHTML('<p>Two</p>');
    await nextTick();
    expect(value.value).toContain('Two');
    expect(changes).toHaveLength(1);

    value.value = '<h2>Three</h2>';
    await nextTick();
    expect(editor.getHTML()).toBe('<h2>Three</h2>');
    expect(changes).toHaveLength(1);
  });

  it('passes options, disabled and theme, exposes the editor and cleans up', async () => {
    const disabled = ref(true);
    const theme = ref<'light' | 'dark'>('light');
    const comp = ref<{ editor: WDSEditor | null } | null>(null);
    mount(
      defineComponent({
        setup: () => () =>
          h(WdsEditor, { ref: comp, disabled: disabled.value, theme: theme.value, modelValue: '<p>x</p>', options: { toolbar: 'bold italic', wordCount: false } })
      })
    );
    const editor = comp.value!.editor!;
    expect(editor.isReadOnly()).toBe(true);
    expect(editor.root.querySelectorAll(':scope > .wds-toolbar button')).toHaveLength(2);
    expect(editor.root.querySelector('.wds-counter')).toBeNull();
    disabled.value = false;
    theme.value = 'dark';
    await nextTick();
    expect(editor.isReadOnly()).toBe(false);
    expect(editor.root.dataset.theme).toBe('dark');
    app!.unmount();
    app = null;
    expect(document.querySelector('.wds-editor')).toBeNull();
  });

  it('registers the component globally with the plugin', () => {
    const container = mount(defineComponent({ render: () => h('div', [h(WdsEditor, { modelValue: '<p>a</p>' })]) }), true);
    expect(container.querySelector('.wds-editor')).not.toBeNull();
    expect(app!.component('WdsEditor')).toBe(WdsEditor);
  });
});
