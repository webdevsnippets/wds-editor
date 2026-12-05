# Changelog

## 1.11.0 (unreleased)

- Lite build for pages that need a smaller editor: `dist/wds-editor.lite.min.js` (about 410 KB, 130 KB gzip,
  instead of 580 KB and 190 KB). Same API, CSS, languages and options. It keeps text formatting, headings, lists,
  checklists, quotes, code blocks, links, images and the file manager, video, tables, colors, fonts, alignment,
  the HTML source view, full screen, the "/" menu, the selection toolbar, inline mode, presets, autosave and limits.
  Left out: Markdown paste and conversion, code colors, find and replace, emoji and special characters, the image editor, the accessibility check, the AI assistant, mentions, the snippet library, templates, shortcodes, version history and Word/PDF/HTML export. Their toolbar buttons are hidden, their options log a
  warning, and `WDSEditor.lite` is `true`.

## 1.10.0 (2026-12-05)

- Word export (`export` toolbar menu, `exportDocx()`, `downloadDocx(filename?)`): a real .docx file made in the
  browser, with no server and no extra library. Headings, formatting, colors, fonts, links, lists (nested, numbered
  from any start), checklists, quotes, code, tables with merged cells and header rows, images (WebP and SVG are
  converted to PNG), captions and right-to-left text are kept; videos become links. Images from other sites need CORS
  or the `export.loadImage` option; images that cannot be loaded keep their alt text and a notice says how many.
- PDF and print (`print()`, `print` toolbar item): the browser's print dialog with only the content and a clean page
  layout, where "Save as PDF" makes a PDF with selectable text. With `contentCss` the page uses your site's CSS.
- HTML file (`downloadHtml(filename?)`, `getHtmlDocument()`): the content as a complete page with absolute image and
  link addresses.
- `export` option: `title` (file name and document title; default the first heading), `pageSize` (`'a4'` or
  `'letter'`) and `loadImage`. New event `export` with `{ format, filename? }`.
- The npm build loads the Word writer only when it is used (about 9 KB gzip).
- 6 new UI texts in all 11 languages.
- Types `Version`, `VersionOptions` and `VersionKind` are now exported.

## 1.9.0 (2026-12-05)

- Presets by use (`preset` option): `"basic"` for comments and forum posts (short toolbar, no "/" menu),
  `"standard"` for blog posts and CMS pages, `"advanced"` for everything (the default, unchanged). The `toolbar`
  option also takes a preset name, and `WDSEditor.presets` holds the lists to start your own toolbar from:
  `toolbar: [...WDSEditor.presets.basic, '|', 'image']`. `toolbar`, `bubbleToolbar` and `slashMenu` still win.
- Inline mode (`inline: true`): edit a section of the page in place instead of a textarea. There is no frame, the
  content keeps the page's own CSS, and the toolbar floats above the element while it has focus (it sticks to the top
  of the window in long sections). `destroy()` leaves the edited HTML in the element.
- Version history (`versions` option, `versions` toolbar item): snapshots in the browser every few minutes while
  writing, when the form is sent, before a restore and with Save version. The dialog lists them, shows what differs
  from the current content word by word, and restores a version as one undo step. API: `getVersions()`,
  `saveVersion(label?)`, `restoreVersion(id)`, `clearVersions()`, `openVersions()`, event `versionRestore`.
- 17 new UI texts in all 11 languages.
- Fixed: `addButton()` on an editor with the default toolbar changed the toolbar of editors created after it.

## 1.8.0 (2026-12-05)

- AI assistant (`ai` option, `ai` toolbar item, selection toolbar and "/" menu): improve, fix spelling and grammar,
  shorten, lengthen, simplify, change the tone, summarize, translate, continue writing or follow your own instruction.
  The answer streams into a panel; nothing changes until you choose Replace or Insert below, and you can ask for
  changes first. Bring your own server: the editor posts `{ action, text, prompt?, language?, locale? }` to `ai.url`
  (or calls `ai.request`) and reads JSON, plain text or server-sent events. Your prompts and API key stay on the
  server. Ready endpoints using Claude for ASP.NET Core, Node.js, Python (Flask) and PHP in `examples/`.
- Mentions and tags (`mentions` option): `@` suggests people, `#` tags, from a list, a URL (`?q=`) or a function,
  with avatars and descriptions. They are saved as `<a data-mention="@" data-id="…">` (or `span`), so your server
  can find them; `getMentions()` lists them and `insertMention()` adds one.
- Character and word limits (`maxLength`, `maxWords`): typing and pasting stop at the limit (pastes are cut to fit),
  the counter shows `n / max` and turns amber near the limit and red at it, and the `limit` event fires. Content
  loaded over the limit can still be edited down. `getStats()` returns the counts.
- 35 new UI texts in all 11 languages.

## 1.7.0 (2026-12-05)

- Snippet library (`snippets` option, `snippets` toolbar item and "/" menu entry): ready content blocks from
  webdevsnippets.com — callouts, cards, buttons, features, pricing, testimonials, calls to action, FAQ, stats, team,
  media and layout — for Bootstrap 5, Bootstrap 6 or Tailwind. Blocks use framework classes only, so their text stays
  editable. Without `contentCss` the content area loads the framework CSS. `url` points the picker at your own list.
- Classes are kept: `class` on paragraphs, headings, lists, list items, quotes, tables, images and links, classed `span`s,
  and layout blocks (`div`, `section`, `article`, `header`, `footer`, `aside` with a class). Classless divs are still
  unwrapped. Content pasted from other sites and Word still loses its classes.
- Block toolbar on the layout block around the cursor: edit its HTML, move it up or down, delete it.
- 25 new UI texts in all 11 languages.

## 1.6.0 (2026-12-05)

- Fonts: `fontFamily`, `fontSize` and `lineHeight` dropdowns in the default toolbar, with the `fontFamilies`,
  `fontSizes` and `lineHeights` options for your own lists. Output: `<span style="font-family|font-size">` and
  `line-height` on paragraphs and headings.
- Subscript and superscript (`subscript`, `superscript` toolbar items, `Ctrl+,` / `Ctrl+.`).
- Special characters picker (`charmap` toolbar item): punctuation, currency, math, arrows, accented letters, Greek
  and symbols, with search and recently used.
- Checklists (`taskList` toolbar item, "/" menu, type `[ ] ` or `[x] `): clickable checkboxes in the editor; the HTML
  carries inline styles so it reads well on any site. Markdown task lists (`- [x]`) are read and written.
- File manager: "New folder" and "Rename" with the new optional endpoints `folderUrl` and `renameUrl`. Renamed files
  keep their extension (checked by the server). All four server examples (ASP.NET Core, PHP, Node.js, Python) have them.
- Paste: Word list paragraphs become real nested lists; fonts, font sizes and line heights of the source document are
  dropped (content copied from the editor keeps them). Excel tables paste as tables.
- npm builds load the emoji and special character data only when the picker opens (the CDN file stays one file).
- The "Powered by WDS Editor" link is always shown; the `branding` option is ignored. The editor stays free and MIT
  licensed; the link is how it is paid for.
- 25 new UI texts in all 11 languages.

## 1.5.0 (2026-12-04)

- Image editor: crop (free or 1:1, 4:3, 3:2, 16:9, 3:4, 9:16), rotate, flip, resize and convert to WebP, JPEG or PNG
  in the browser. Opens from the file manager ("Edit image", saved as a copy) and from the image dialog (replaces the
  image). The crop area works with the mouse, touch and the keyboard. Needs `fileManager.uploadUrl`.
- Upload processing (`images` option): `maxWidth`, `maxHeight`, `format` and `quality` scale down and convert images
  before upload, also for pasted and dropped images. GIF and SVG stay as they are.
- Accessibility check: new `a11y` toolbar button and `editor.checkAccessibility()` / `openAccessibilityCheck()`.
  Finds images without alt text, videos without a title, empty and skipped headings, vague link texts
  ("click here" in all 11 languages), tables without a header row and low text contrast (WCAG 4.5:1 and 3:1),
  with quick fixes and "Show".
- Custom toolbar buttons: `buttons` option and `editor.addButton(name, { label, icon, onClick, isActive, isEnabled })`.
- Custom "/" menu entries: `slashItems` option and `editor.addSlashItem({ label, icon, keywords, run })`.
- Custom upload function: `fileManager.upload(file, path, onProgress)` instead of `uploadUrl` (S3, Firebase, signed URLs).
  Images may use `blob:` URLs of the page for previews.
- New exported types: `CustomButton`, `CustomSlashItem`, `ImageOptions`, `A11yIssue`.
- 36 new UI texts in all 11 languages.

## 1.4.0 (2026-12-04)

- "/" menu: type `/` at the start of a paragraph to insert headings, lists, quotes, code blocks, tables, images, videos
  and templates; filter by typing (`slashMenu` option).
- Toolbar above selected text with bold, italic, underline, strike, code, link and colors (`bubbleToolbar` option).
- Code blocks: language picker, syntax colors while editing (`codeLanguages`, `codeHighlight`), `Tab` inserts spaces.
  The HTML stays `<pre><code class="language-x">` for Prism or highlight.js.
- Markdown: `getMarkdown()`, `setMarkdown()`, `insertMarkdown()`, pasted Markdown text is formatted (`markdownPaste`),
  `markdownToHtml` and `htmlToMarkdown` exports. Uses marked for Markdown → HTML.
- 4 new UI texts in all 11 languages.

## 1.3.1 (2026-12-04)

- The `Template`, `ShortcodeDefinition` and `AutosaveOptions` types are exported from the package.
- New official framework components (separate packages, version 1.0.0): `wds-editor-react` (React 17+),
  `wds-editor-vue` (Vue 3.3+) and `wds-editor-angular` (Angular 17+, ngModel and reactive forms).

## 1.3.0 (2026-12-04)

- Emoji picker: new `emoji` toolbar button with search, eight categories and recently used emoji.
- Templates: `templates` option and `template` toolbar button; dialog with live preview, inline HTML or a URL loaded
  on demand. Templates are inserted as whole blocks (`editor.insertBlocks`).
- Shortcodes: `shortcodes` option shows configured codes such as `[gallery id="3"]` as chips that cannot be broken by
  accident; the HTML keeps them as plain text. `shortcode` toolbar button and `editor.insertShortcode`.
- The word counter includes shortcode text.
- 17 new UI texts in all 11 languages.

## 1.2.0 (2026-12-04)

- Site styles: `contentCss`, `contentClass` and `contentStyle` show the content with your site's CSS (Bootstrap,
  compiled Tailwind with `prose`, your own stylesheet). Rules are scoped to the editor content, so the rest of the page
  is not affected.
- Video: new `video` toolbar button for YouTube (youtube-nocookie.com) and Vimeo; responsive `<iframe>` output.
  Other iframes are still removed. API: `editor.insertVideo(url)`.
- Find and replace: `Ctrl+F` / `Cmd+F` or the `find` toolbar item; match case, replace all in one undo step.
- Autosave: `autosave` option keeps a draft in localStorage and offers to restore it; removed on form submit or with
  `editor.clearDraft()`.
- 20 new UI texts in all 11 languages.

## 1.1.0 (2026-12-04)

- New UI languages as separate files: German, French, Spanish, Portuguese (Brazil), Italian, Russian, Chinese
  (Simplified), Japanese and Arabic (`dist/lang/<code>.js` for the CDN, `wds-editor/lang/<code>` for npm).
  The main file does not grow.
- Right-to-left support: new `dir` option (`"auto"` by default). Arabic switches the editor to right-to-left; toolbar,
  menus, lists, quotes and arrow keys follow the direction. Alignment buttons treat the starting side as the default.
- Region codes fall back to the language (`"de-AT"` → `de`), unknown languages to English.
- File manager errors now show a translated reason for network failures and unexpected server responses.

## 1.0.1 (2026-12-04)

- Source view: tables, list items and nested lists are now indented properly. List items and table cells with a single
  paragraph stay on one line, so the HTML is easier to read and edit. The HTML output itself is unchanged.

## 1.0.0 (2026-12-04)

- First release: WYSIWYG editor on ProseMirror, file manager (JSON list), images with captions and resize handle,
  tables, text color and highlight, paste cleanup, source view, light/dark theme, English and Turkish UI.
