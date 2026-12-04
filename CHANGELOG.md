# Changelog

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
