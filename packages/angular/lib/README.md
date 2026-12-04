# wds-editor-angular

Angular component for [WDS Editor](https://webdevsnippets.com/wds-editor), the free and open source (MIT) WYSIWYG HTML
editor with a built-in file manager. Works with `[(ngModel)]`, reactive forms and `[(value)]`.

```bash
npm install wds-editor wds-editor-angular
```

Add the stylesheet once, for example in `angular.json`:

```json
"styles": ["node_modules/wds-editor/dist/wds-editor.min.css", "src/styles.css"]
```

```ts
import { Component } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { WdsEditorComponent } from 'wds-editor-angular';

@Component({
  selector: 'app-post-form',
  standalone: true,
  imports: [WdsEditorComponent, FormsModule],
  template: `<wds-editor [(ngModel)]="html" [options]="{ height: 400, fileManager: { listUrl: '/files/list' } }"></wds-editor>`
})
export class PostFormComponent {
  html = '<p>Hello</p>';
}
```

Reactive forms: `<wds-editor [formControl]="content"></wds-editor>`. `disable()` makes the editor read-only and the
control is marked as touched when the editor loses focus.

Works with Angular 17 and later, with or without zone.js. Editor events run outside the Angular zone, so typing does
not trigger change detection. On the server (SSR) only the empty element is rendered.

## Inputs and outputs

| Input | Description |
| --- | --- |
| `value` | HTML content; `[(value)]` without forms. |
| `disabled` | Read-only mode; can change at any time. |
| `theme` | `"light"`, `"dark"` or `"auto"`; can change at any time. |
| `options` | All other [WDS Editor options](https://github.com/webdevsnippets/wds-editor#options): toolbar, language, fileManager, contentCss, templates, shortcodes, autosave and more. Read when the editor is created. |

| Output | Payload |
| --- | --- |
| `valueChange` | The clean HTML after every change made in the editor. |
| `init` | The `WDSEditor` instance. |
| `editorFocus` / `editorBlur` | The `WDSEditor` instance. |

The component's `editor` property is the `WDSEditor` instance with its full
[API](https://github.com/webdevsnippets/wds-editor#api), for example `@ViewChild(WdsEditorComponent)` and
`this.wds.editor?.openFileManager('image')`.

## License

MIT © [WebDevSnippets](https://webdevsnippets.com)
