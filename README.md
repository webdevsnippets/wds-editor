# WDS Editor

[![npm](https://img.shields.io/npm/v/wds-editor)](https://www.npmjs.com/package/wds-editor)
[![license](https://img.shields.io/npm/l/wds-editor)](LICENSE)

A free, open source (MIT) WYSIWYG HTML editor with a **free built-in file manager**. No license key, no account, no load limits.
Built on [ProseMirror](https://prosemirror.net).

**[Live demo](https://webdevsnippets.com/wds-editor#demo)** ·
**[Documentation](https://webdevsnippets.com/wds-editor#install)** ·
**[Options](https://webdevsnippets.com/wds-editor#options)** ·
**[API](https://webdevsnippets.com/wds-editor#api)** ·
**[Compare with TinyMCE, CKEditor, Quill…](https://webdevsnippets.com/wds-editor/compare)**

## Quick start (CDN)

```html
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/wds-editor@1/dist/wds-editor.min.css">
<script src="https://cdn.jsdelivr.net/npm/wds-editor@1/dist/wds-editor.min.js"></script>

<form method="post">
  <textarea id="content" name="content"><p>Hello world</p></textarea>
  <button>Save</button>
</form>

<script>
  const editor = WDSEditor.init({ selector: '#content' });
</script>
```

The editor keeps the textarea in sync, so normal form posts keep working.

Need a smaller file? `wds-editor.lite.min.js` (about 130 KB gzip instead of 190 KB) has the same API and leaves out
Markdown, AI, mentions, the snippet library, templates, version history, export and a few other extras.
[What is in the lite build](https://webdevsnippets.com/wds-editor#lite)

## npm

```bash
npm install wds-editor
```

```js
import { WDSEditor } from 'wds-editor';
import 'wds-editor/style.css';

const editor = WDSEditor.init({ selector: '#content' });
```

## React, Vue and Angular

| Package | Use |
| --- | --- |
| [`wds-editor-react`](packages/react) | `<WdsEditor value={html} onChange={setHtml} />` (React 17+) |
| [`wds-editor-vue`](packages/vue) | `<WdsEditor v-model="html" />` (Vue 3.3+) |
| [`wds-editor-angular`](packages/angular/lib) | `<wds-editor [(ngModel)]="html">`, reactive forms (Angular 17+) |

Examples: [React, Vue and Angular docs](https://webdevsnippets.com/wds-editor#frameworks).

## Features

Each link goes to the documentation with examples.

- **[AI assistant](https://webdevsnippets.com/wds-editor#ai-assistant)**: improve, fix, shorten, translate, summarize or continue text with your own AI endpoint; the answer streams into a panel and you choose what goes in. Ready Claude endpoints for ASP.NET Core, Node.js, Python and PHP in [`examples/`](examples).
- **[Mentions and limits](https://webdevsnippets.com/wds-editor#mentions-limits)**: `@` people and `#` tags from a list or your API; character and word limits with a live counter.
- **[Snippet library](https://webdevsnippets.com/wds-editor#snippet-library)**: insert ready blocks (callouts, cards, pricing, FAQ, testimonials…) written with Bootstrap 5, Bootstrap 6 or Tailwind classes; their text stays editable, and a block toolbar edits, moves or deletes them.
- **[Fonts and checklists](https://webdevsnippets.com/wds-editor#fonts-checklists)**: font, size and line spacing lists, subscript and superscript, special characters, checklists with checkboxes.
- **[File manager](https://webdevsnippets.com/wds-editor#file-manager)**: browse, upload, create folders, rename, paste and drop images; your server returns a simple JSON list. Ready server code for ASP.NET Core, PHP, Node.js and Python (Flask) in [`examples/`](examples).
- **[Image editor](https://webdevsnippets.com/wds-editor#image-editor)**: crop, rotate, flip, resize and convert to WebP in the browser; scale down large uploads automatically.
- **[Accessibility check](https://webdevsnippets.com/wds-editor#accessibility)**: missing alt text, skipped headings, vague links, low contrast, with quick fixes.
- **[Inline mode and version history](https://webdevsnippets.com/wds-editor#inline-versions)**: edit page sections in place with a floating toolbar; compare and restore earlier versions.
- **[Word, PDF and HTML export](https://webdevsnippets.com/wds-editor#export)**: download the content as a .docx file made in the browser, print or save it as PDF, or save a complete HTML page.
- **[Presets](https://webdevsnippets.com/wds-editor#presets)**: `basic`, `standard` or `advanced` toolbars by use, from comment boxes to full page editing.
- **[Custom buttons and "/" menu entries](https://webdevsnippets.com/wds-editor#custom-buttons)**: add your own toolbar buttons and block shortcuts.
- **[Tables, images and paste](https://webdevsnippets.com/wds-editor#tables-images)**: merge and split cells, image captions and resize, clean paste from Word (lists included), Google Docs and Excel.
- **[Markdown, code blocks and the "/" menu](https://webdevsnippets.com/wds-editor#markdown-code)**: Markdown import, export and paste, a code language picker with syntax colors, a selection toolbar.
- **[Site styles](https://webdevsnippets.com/wds-editor#site-styles)**: load your Bootstrap, Tailwind or own CSS so the content looks like the published page.
- **[Video, find and replace, autosave](https://webdevsnippets.com/wds-editor#video-find-autosave)**: YouTube and Vimeo embeds, `Ctrl+F`, drafts in localStorage.
- **[Emoji, templates and shortcodes](https://webdevsnippets.com/wds-editor#templates-shortcodes)**: ready content blocks and CMS shortcodes like `[gallery id="3"]`.
- **[11 languages and right-to-left](https://webdevsnippets.com/wds-editor#languages)**: English and Turkish built in; de, fr, es, pt, it, ru, zh, ja and ar as 4 KB files.
- **[Keyboard shortcuts](https://webdevsnippets.com/wds-editor#shortcuts)**, light and dark themes, word count, read-only mode.

## Security

Pasted and loaded HTML goes through a strict schema: scripts, event handlers and unknown tags are removed.
Always sanitize HTML on the server as well. See [security and Content Security Policy](https://webdevsnippets.com/wds-editor#security).

## Development

```bash
npm install
npm run dev        # demo with a working file manager (files go to .dev-uploads/)
npm test           # unit tests (Vitest + jsdom)
npm run e2e        # browser tests in the installed Microsoft Edge, desktop + phone size
npm run e2e:all    # also Chromium, Firefox, WebKit (run "npx playwright install" once first)
npm run build      # dist/: ESM, UMD, IIFE (wds-editor.min.js), CSS, types
```

The framework components live in `packages/react`, `packages/vue` and `packages/angular`; each has its own
`npm install`, `npm test` and `npm run build`. Build the core first, the packages use it from the repository root.

Issues and pull requests are welcome.

## License

MIT © [WebDevSnippets](https://webdevsnippets.com)

The editor shows a small "Powered by WDS Editor" link in its status bar. It appears only in the editor, never in the HTML you publish.
