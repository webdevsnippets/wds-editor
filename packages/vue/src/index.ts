import { defineComponent, h, onBeforeUnmount, onMounted, ref, shallowRef, watch, type App, type PropType } from 'vue';
import { WDSEditor, type Theme, type WDSEditorOptions } from 'wds-editor';

export { WDSEditor };

/** Editor options without the ones the component manages itself. */
export type WdsEditorOptions = Omit<WDSEditorOptions, 'selector' | 'content' | 'onChange' | 'readOnly' | 'theme'>;

/**
 * WDS Editor as a Vue 3 component.
 *
 * ```vue
 * <WdsEditor v-model="html" :options="{ height: 400 }" />
 * ```
 */
export const WdsEditor = defineComponent({
  name: 'WdsEditor',
  props: {
    /** HTML content, for v-model. */
    modelValue: { type: String, default: undefined },
    /** Read-only mode; can change at any time. */
    disabled: { type: Boolean, default: false },
    /** "light", "dark" or "auto"; can change at any time. */
    theme: { type: String as PropType<Theme>, default: undefined },
    /** All other WDS Editor options. They are read when the editor is created: change the component key to apply new ones. */
    options: { type: Object as PropType<WdsEditorOptions>, default: undefined }
  },
  emits: {
    'update:modelValue': (_html: string) => true,
    change: (_html: string, _editor: WDSEditor) => true,
    init: (_editor: WDSEditor) => true,
    focus: (_editor: WDSEditor) => true,
    blur: (_editor: WDSEditor) => true
  },
  setup(props, { emit, expose }) {
    const host = ref<HTMLElement>();
    const editor = shallowRef<WDSEditor | null>(null);
    // The HTML the editor holds: a modelValue equal to it needs no update (no cursor jump)
    let html = props.modelValue ?? '';
    // True while modelValue is written into the editor: that is not a user change
    let applying = false;

    onMounted(() => {
      const instance = new WDSEditor(host.value!, {
        ...props.options,
        content: html,
        readOnly: props.disabled,
        theme: props.theme,
        onChange: (value, e) => {
          html = value;
          if (applying) return;
          emit('update:modelValue', value);
          emit('change', value, e);
        }
      });
      instance.on('focus', (e) => emit('focus', e));
      instance.on('blur', (e) => emit('blur', e));
      editor.value = instance;
      emit('init', instance);
    });

    onBeforeUnmount(() => {
      editor.value?.destroy();
      editor.value = null;
    });

    watch(
      () => props.modelValue,
      (value) => {
        if (!editor.value || value === undefined || value === html) return;
        html = value;
        applying = true;
        try {
          editor.value.setHTML(value);
        } finally {
          applying = false;
        }
      }
    );
    watch(
      () => props.disabled,
      (value) => editor.value?.setReadOnly(value)
    );
    watch(
      () => props.theme,
      (value) => {
        if (editor.value && value) editor.value.root.dataset.theme = value;
      }
    );

    /** The WDSEditor instance (null before mount), through a template ref. */
    expose({ editor });
    return () => h('div', { ref: host });
  }
});

/** app.use(WdsEditorPlugin) registers <WdsEditor> globally. */
export const WdsEditorPlugin = {
  install(app: App): void {
    app.component('WdsEditor', WdsEditor);
  }
};

export default WdsEditor;
