# wds-editor-react

React component for [WDS Editor](https://webdevsnippets.com/wds-editor), the free and open source (MIT) WYSIWYG HTML
editor with a built-in file manager.

```bash
npm install wds-editor wds-editor-react
```

```tsx
import { useState } from 'react';
import { WdsEditor } from 'wds-editor-react';
import 'wds-editor/style.css';

export function PostForm() {
  const [html, setHtml] = useState('<p>Hello</p>');
  return (
    <WdsEditor
      value={html}
      onChange={setHtml}
      options={{ height: 400, placeholder: 'Start writing…', fileManager: { listUrl: '/files/list' } }}
    />
  );
}
```

Works with React 17, 18 and 19. The editor is created in an effect, so server rendering (Next.js, Remix) only outputs
an empty element; the file starts with `'use client'` for the Next.js App Router.

## Props

| Prop | Description |
| --- | --- |
| `value` | HTML content (controlled). A new value replaces the content without calling `onChange`. |
| `defaultValue` | Initial HTML for an uncontrolled editor. |
| `onChange(html, editor)` | Called with the clean HTML after every change. |
| `onInit(editor)` | Called when the editor is ready. |
| `onFocus(editor)` / `onBlur(editor)` | Focus events. |
| `disabled` | Read-only mode; can change at any time. |
| `theme` | `"light"`, `"dark"` or `"auto"`; can change at any time. |
| `options` | All other [WDS Editor options](https://github.com/webdevsnippets/wds-editor#options): toolbar, language, fileManager, contentCss, templates, shortcodes, autosave and more. Read when the editor is created; change the `key` prop to apply new ones. |
| `id`, `className`, `style` | For the host element. `id` is also used as the autosave key. |

## The editor instance

A ref gives the `WDSEditor` instance with its full [API](https://github.com/webdevsnippets/wds-editor#api):

```tsx
const editor = useRef<WDSEditor | null>(null);

<WdsEditor ref={editor} defaultValue="<p>Hi</p>" />
<button onClick={() => editor.current?.openFileManager('image')}>Add image</button>
```

## Languages

```tsx
import { WDSEditor } from 'wds-editor';
import de from 'wds-editor/lang/de';

WDSEditor.addLanguage('de', de);

<WdsEditor options={{ language: 'de' }} />
```

## License

MIT © [WebDevSnippets](https://webdevsnippets.com)
