# WDS Editor

A free, open source (MIT) WYSIWYG HTML editor by [WebDevSnippets](https://webdevsnippets.com/wds-editor).
Built on [ProseMirror](https://prosemirror.net): clean HTML output, safe paste from Word and Google Docs,
tables (merge / split cells, header row), images with captions and a resize handle, light and dark themes,
English and Turkish UI, and a **free built-in file manager** that works from a simple JSON list.

Docs and live demo: https://webdevsnippets.com/wds-editor

## Quick start (CDN / script tag)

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

When the target is a `<textarea>`, the editor keeps it in sync, so normal form posts keep working.

## npm

```bash
npm install wds-editor
```

```js
import { WDSEditor } from 'wds-editor';
import 'wds-editor/style.css';

const editor = WDSEditor.init({ selector: '#content', language: 'en' });
```

## React, Vue and Angular

Official components, each a thin wrapper with two-way binding, `disabled`, `theme` and all options:

| Package | Use |
| --- | --- |
| [`wds-editor-react`](packages/react) | `<WdsEditor value={html} onChange={setHtml} />` (React 17+) |
| [`wds-editor-vue`](packages/vue) | `<WdsEditor v-model="html" />` (Vue 3.3+) |
| [`wds-editor-angular`](packages/angular/lib) | `<wds-editor [(ngModel)]="html">`, reactive forms (Angular 17+) |

```bash
npm install wds-editor wds-editor-react   # or wds-editor-vue, wds-editor-angular
```

## Options

| Option | Default | Description |
| --- | --- | --- |
| `selector` | – | CSS selector or element. A `<textarea>` is recommended. |
| `height` / `minHeight` | auto / `240` | Fixed height, or minimum height of an auto-growing editor. |
| `content` | textarea value | Initial HTML. |
| `placeholder` | – | Text shown while the editor is empty. |
| `language` | browser language | `"en"`, `"tr"`, a language file you loaded (see Languages), a language added with `WDSEditor.addLanguage`, or a messages object. |
| `dir` | `"auto"` | `"auto"` switches to right-to-left for Arabic and other RTL languages; `"ltr"` or `"rtl"` forces a direction. |
| `theme` | `"light"` | `"light"`, `"dark"` or `"auto"`. |
| `toolbar` | `"default"` | `"bold italic \| link"`, an array of item names, or `false`. |
| `branding` | `true` | Shows the "Powered by WDS Editor" link. |
| `wordCount` | `true` | Shows the word and character counter. |
| `readOnly` | `false` | Starts in read-only mode. |
| `contentCss` | – | Stylesheet URL(s) of your site, so the content looks like the published page. See "Site styles". |
| `contentClass` | – | Classes for the content element, e.g. `"prose"` (Tailwind Typography). |
| `contentStyle` | – | Extra CSS for the content area. |
| `templates` | – | `[{ title, description, html }]` or `{ title, url }`: content for the template button. |
| `shortcodes` | – | `['gallery', { name: 'button', label: 'Button', insert: '[button url=""]Text[/button]' }]` |
| `codeLanguages` | 19 languages | Languages of the code block picker: `['javascript', 'php', { value: 'twig', label: 'Twig' }]`. |
| `codeHighlight` | `true` | Syntax colors in code blocks while editing; the HTML stays plain. |
| `markdownPaste` | `true` | Pasted plain text that looks like Markdown becomes formatted content. |
| `slashMenu` | `true` | `/` at the start of a paragraph opens a menu of blocks. |
| `bubbleToolbar` | bold … highlight | Items of the small toolbar above selected text (like `toolbar`), or `false`. |
| `autosave` | `false` | `true` or `{ key, delay, expires }`: keeps a draft in localStorage. See "Autosave". |
| `fileManager` | – | Enables the file manager, see below. |
| `colors` | built-in palettes | `{ text: ['#dc2626', ...], highlight: ['#fef08a', ...] }`, hex colors only. |
| `onChange` | – | `(html, editor) => void` |

Toolbar items: `undo redo blocks bold italic underline strike code textColor highlight link image file video emoji table template shortcode blockquote bulletList orderedList outdent indent alignLeft alignCenter alignRight alignJustify hr clear pasteText find source fullscreen`. `find` is not in the default toolbar; `Ctrl+F` opens it anyway. `template` and `shortcode` only appear when their option is set.

## Languages

English and Turkish are built in. German, French, Spanish, Portuguese (Brazil), Italian, Russian, Chinese (Simplified),
Japanese and Arabic come as small separate files (about 4 KB each), so the main file stays the same size.

CDN: load the language file next to the editor (before or after it) and pick the language:

```html
<script src="https://cdn.jsdelivr.net/npm/wds-editor@1/dist/wds-editor.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/wds-editor@1/dist/lang/de.js"></script>
<script>
  WDSEditor.init({ selector: '#content', language: 'de' });
</script>
```

npm:

```js
import { WDSEditor } from 'wds-editor';
import de from 'wds-editor/lang/de';

WDSEditor.addLanguage('de', de);
WDSEditor.init({ selector: '#content', language: 'de' });
```

Codes: `de fr es pt it ru zh ja ar`. Region codes fall back to the language (`"de-AT"` uses `de`), and unknown
languages fall back to English. With `language: 'ar'` the editor switches to right-to-left: the toolbar, menus, lists
and arrow keys follow the direction, and "align right" becomes the default alignment. The HTML source view stays
left-to-right. Missing keys in your own language objects fall back to English.

## Site styles (Bootstrap, Tailwind, your own CSS)

By default the editor uses its own neutral typography. Give it the stylesheets of the site where the HTML is published
and the content area looks exactly like the page: headings, fonts, colors, spacing.

```js
// Bootstrap
WDSEditor.init({
  selector: '#content',
  contentCss: 'https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css'
});

// Tailwind CSS with the Typography plugin: your compiled CSS file and the prose class
WDSEditor.init({ selector: '#content', contentCss: '/css/site.css', contentClass: 'prose' });

// Your site CSS, plus the class your templates put around articles
WDSEditor.init({ selector: '#content', contentCss: ['/css/site.css'], contentClass: 'article-body' });
```

- Every rule is scoped to the editor content, so the stylesheet does not change the rest of the page (your admin
  panel keeps its own look). `:root`, `html` and `body` rules apply to the content area.
- The files are loaded with `fetch`: same origin, or a CDN that sends CORS headers (jsDelivr, unpkg, cdnjs).
  A strict `connect-src` Content Security Policy must allow that host. `@import` rules are skipped; list each file.
- When the page already loads the site CSS, `contentClass` alone is enough: it switches off the editor's own
  typography so the page styles show.
- Tailwind's preflight removes list bullets and heading sizes; use the Typography plugin (`prose`) for article content.

## Video

The video button embeds YouTube and Vimeo videos from a watch page, a short link (`youtu.be`), a Shorts link or
pasted embed code. The output is a responsive `<iframe>`; YouTube uses the privacy-enhanced `youtube-nocookie.com`
player. Any other iframe is removed from loaded and pasted HTML. Pages that show the HTML with a Content Security
Policy need `frame-src https://www.youtube-nocookie.com https://player.vimeo.com`.

## Find and replace

`Ctrl+F` (`Cmd+F` on macOS) inside the editor, or the `find` toolbar item, opens a find and replace bar with
"match case", next / previous and "replace all" (one undo step).

## Autosave

```js
WDSEditor.init({ selector: '#content', autosave: { key: 'post-42' } });
```

The content is saved in the browser (localStorage) one second after each change. When the page is opened again with a
different content, a bar offers to restore or discard the draft. Submitting the form removes it; after saving with
`fetch`, call `editor.clearDraft()`. Use one `key` per document; the default is the page path plus the textarea id or
name. Drafts older than `expires` days (default 7) are ignored. Drafts stay on the user's device and are never sent
anywhere.

## Emoji

The emoji button opens a picker with search (English keywords), eight categories and the recently used emoji.
Emoji are inserted as text, so they work in any HTML.

## Templates

```js
WDSEditor.init({
  selector: '#content',
  templates: [
    { title: 'Product review', description: 'Title, rating, pros and cons', html: '<h2>Product</h2><p>Rating: 4/5</p>' },
    { title: 'Press release', url: '/templates/press-release.html' }   // loaded when chosen
  ]
});
```

The template button opens a dialog with a live preview. The template is inserted as whole blocks after the paragraph
with the cursor (or in place of an empty one). Template HTML goes through the same schema as everything else, so
scripts and unknown tags are removed. API: `editor.openTemplates()`, `editor.insertBlocks(html)`.

## Shortcodes

```js
WDSEditor.init({
  selector: '#content',
  shortcodes: ['gallery', { name: 'button', label: 'Button', insert: '[button url=""]Click me[/button]' }]
});
```

`[gallery id="3"]`, `[button url="/x"]` and `[/button]` become small chips that cannot be broken by typing; double
click one to edit it. The HTML keeps them as plain text, so your CMS renders them as before. Only the configured names
are recognized, and codes inside inline code stay text. API: `editor.insertShortcode('[gallery id="3"]')`.

## Code blocks

Pick the language in the corner of a code block; the editor colors the code while you write and `Tab` inserts two
spaces. The HTML stays plain, `<pre><code class="language-php">…</code></pre>`, so Prism or highlight.js on your site
does the final highlighting. Limit the list with `codeLanguages`, turn the colors off with `codeHighlight: false`.

## Markdown

```js
editor.getMarkdown();                        // GitHub-flavored Markdown
editor.setMarkdown('# Title\n\nSome **bold** text');
editor.insertMarkdown('- one\n- two');
```

Pasting text that looks like Markdown (from a README, a chat or a code editor) formats it; plain paste mode and code
blocks keep it as text, and `markdownPaste: false` turns this off. What Markdown cannot express (underline, colors,
captions, videos, sized images) is written as inline HTML. Markdown goes through the same safe schema as HTML.
`markdownToHtml(md)` and `htmlToMarkdown(html)` are exported for use outside an editor.

## "/" menu and selection toolbar

Type `/` at the start of a paragraph (or after a space) to insert a heading, list, quote, code block, table, image,
video or template; keep typing to filter, `Enter` inserts. Selecting text shows a small toolbar above it with bold,
italic, underline, strike, code, link and colors. Change its items with `bubbleToolbar: 'bold italic link'`, or turn
the features off with `slashMenu: false` and `bubbleToolbar: false`.

## Tables, images and paste

- **Tables:** the table button shows a size picker; inside a table it opens the row / column menu
  (insert, delete, header row / column, merge and split cells, delete table). Drag across cells to select them.
  `Tab` moves to the next cell and adds a row in the last one.
- **Images:** click to select, drag the corner handle to resize, double-click for alt text, width, alignment and
  **caption** (`<figure>` + `<figcaption>`). Alignment is written as inline styles, so it works on any site.
- **Colors:** text color and highlight use a small palette (10 text colors, 6 highlights) so content stays
  consistent. Output: `<span style="color: #2563eb">` and `<mark style="background-color: #fef08a">`.
  Pasted colors are kept only when they are real colors (black text and white backgrounds are dropped).
- **Paste:** Word and Google Docs noise is removed automatically. The paste-as-text button (or `Ctrl+Shift+V`)
  inserts plain paragraphs only.

## File manager

Point the editor at an endpoint that returns your files as JSON. Upload and delete are optional.

```js
WDSEditor.init({
  selector: '#content',
  fileManager: {
    listUrl: '/files/list',          // required (a static /files.json works too)
    uploadUrl: '/files/upload',      // optional: shows the Upload button, enables paste / drop uploads
    deleteUrl: '/files/delete',      // optional: shows the Delete button
    headers: { 'X-CSRF-TOKEN': token },
    withCredentials: false,
    accept: 'image/*'                // what the image button lists (default image/*)
  }
});
```

The image button opens the file manager (or a URL dialog without one). The file button lists every file
and inserts a link. Double-click an image in the content to edit its alt text, width and alignment.

### JSON contract (v1)

`GET {listUrl}?path=/&q=&page=1`

```json
{
  "path": "/",
  "folders": [{ "name": "blog", "path": "/blog" }],
  "files": [
    { "url": "/uploads/cover.jpg", "name": "cover.jpg", "size": 184320, "type": "image/jpeg",
      "width": 1200, "height": 800, "thumb": "/uploads/thumbs/cover.jpg", "modified": "2026-12-01T10:20:00Z" }
  ],
  "hasMore": false
}
```

- Only `files[].url` and `files[].name` are required. A plain array of files works too.
- Echo `"q"` when your server searches; otherwise the editor filters the loaded list by name.
- `hasMore: true` shows a "Load more" button that requests the next `page`.

`POST {uploadUrl}` (multipart: `file`, `path`) returns `{ "file": { ...file object } }`.
`POST {deleteUrl}` (JSON: `{ "url": "..." }`) returns `{ "ok": true }`.
Errors: any 4xx/5xx status, optionally with `{ "error": "Message" }`, which is shown to the user.

### Server examples

Ready to copy, in [`examples/`](examples):

- [`node`](examples/node): no dependencies, works with `node:http`, Express and Connect (covered by the test suite)
- [`aspnetcore`](examples/aspnetcore): minimal API
- [`php`](examples/php): one file, no framework
- [`static`](examples/static): a hand-written `files.json`

Each keeps paths inside the upload folder, allows only listed extensions (no SVG), limits the size, cleans file
names and never overwrites files. **Add your own authentication before going live.**

## API

```js
editor.getHTML();            // clean HTML ("" when empty)
editor.setHTML('<p>Hi</p>');
editor.insertHTML('<strong>at cursor</strong>');
editor.getMarkdown();              // and setMarkdown(md), insertMarkdown(md)
editor.insertImage({ src: '/img/a.jpg', alt: 'A', width: 400, align: 'center' });
editor.insertImage({ src: '/img/b.jpg', alt: 'B', caption: true });   // <figure>
editor.openFileManager('image');   // or 'file'
editor.insertVideo('https://youtu.be/…', { title: 'Demo', width: 640 });
editor.openFind();
editor.openTemplates();
editor.insertBlocks('<h2>Title</h2><p>Text</p>');
editor.insertShortcode('[gallery id="3"]');
editor.clearDraft();               // autosave: after saving with fetch
editor.togglePlainPaste(true);
editor.getText();
editor.isEmpty();
editor.focus();
editor.setReadOnly(true);
editor.toggleSource();
editor.toggleFullscreen();
editor.on('change', (e) => console.log(e.getHTML()));
editor.on('upload', (e, file) => console.log('uploaded', file.url));
editor.on('fileSelect', (e, file) => console.log('inserted', file.url));
editor.destroy();

WDSEditor.initAll('.wds');   // every matching element
WDSEditor.get(element);      // existing instance
WDSEditor.version;
```

## Keyboard and markdown shortcuts

`Ctrl+B / I / U`, `Ctrl+K` (link), `Ctrl+F` (find and replace), `Ctrl+Z / Y`, `Tab / Shift+Tab` in lists.
Typing `# ` … `#### ` makes a heading, `> ` a quote, `- ` or `1. ` a list, three backticks a code block and `---` a rule. `/` opens the block menu; `Tab` in a code block inserts two spaces.

## Security

Pasted and loaded HTML is parsed into a strict schema: scripts, event handlers, styles and unknown tags are dropped,
and `javascript:` style URLs are rejected. Always sanitize HTML on the server as well.

**Content Security Policy:** the editor needs no `unsafe-eval` and no inline scripts. Colors, image alignment and
image width are written as `style` attributes, so a strict CSP needs `style-src 'self' 'unsafe-inline'`
(or at least `style-src-attr 'unsafe-inline'`) on the page with the editor.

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

## License

MIT © WebDevSnippets
