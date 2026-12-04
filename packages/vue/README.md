# wds-editor-vue

Vue 3 component for [WDS Editor](https://webdevsnippets.com/wds-editor), the free and open source (MIT) WYSIWYG HTML
editor with a built-in file manager.

```bash
npm install wds-editor wds-editor-vue
```

```vue
<script setup>
import { ref } from 'vue';
import { WdsEditor } from 'wds-editor-vue';
import 'wds-editor/style.css';

const html = ref('<p>Hello</p>');
</script>

<template>
  <WdsEditor v-model="html" :options="{ height: 400, placeholder: 'Start writing…', fileManager: { listUrl: '/files/list' } }" />
</template>
```

Works with Vue 3.3 and later. The editor is created in `onMounted`, so server rendering (Nuxt) only outputs an empty
element. To register the component globally: `app.use(WdsEditorPlugin)`.

## Props and events

| Prop | Description |
| --- | --- |
| `v-model` (`modelValue`) | HTML content. A new value replaces the content without emitting `change`. |
| `disabled` | Read-only mode; can change at any time. |
| `theme` | `"light"`, `"dark"` or `"auto"`; can change at any time. |
| `options` | All other [WDS Editor options](https://github.com/webdevsnippets/wds-editor#options): toolbar, language, fileManager, contentCss, templates, shortcodes, autosave and more. Read when the editor is created; change the `key` to apply new ones. |

| Event | Payload |
| --- | --- |
| `update:modelValue` | The clean HTML. |
| `change` | `(html, editor)` after every change made in the editor. |
| `init` | The `WDSEditor` instance. |
| `focus` / `blur` | The `WDSEditor` instance. |

## The editor instance

A template ref exposes `editor`, the `WDSEditor` instance with its full
[API](https://github.com/webdevsnippets/wds-editor#api):

```vue
<script setup>
import { ref } from 'vue';
const wds = ref();
</script>

<template>
  <WdsEditor ref="wds" v-model="html" />
  <button @click="wds.editor.openFileManager('image')">Add image</button>
</template>
```

## License

MIT © [WebDevSnippets](https://webdevsnippets.com)
