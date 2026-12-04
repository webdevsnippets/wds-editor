// Builds the optional UI languages from src/lang/*.json into dist/lang/:
//   <code>.js     <script> / CDN file: registers itself with WDSEditor.addLanguage (or waits until the editor loads)
//   <code>.mjs    ES module for bundlers: import de from 'wds-editor/lang/de'
//   <code>.d.mts  types for the ES module
// English and Turkish are built into the editor and need no file.
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const src = new URL('../src/lang/', import.meta.url);
const out = new URL('../dist/lang/', import.meta.url);
mkdirSync(out, { recursive: true });

const codes = readdirSync(src)
  .filter((f) => f.endsWith('.json'))
  .map((f) => f.slice(0, -5))
  .sort();

for (const code of codes) {
  const messages = JSON.parse(readFileSync(new URL(`${code}.json`, src), 'utf-8'));
  const json = JSON.stringify(messages);
  writeFileSync(
    new URL(`${code}.js`, out),
    `/*! WDS Editor language: ${code} | MIT */\n` +
      `(function (g) {\n` +
      `  var m = ${json};\n` +
      `  (g.WDSEditorLang = g.WDSEditorLang || {})[${JSON.stringify(code)}] = m;\n` +
      `  if (g.WDSEditor && g.WDSEditor.addLanguage) g.WDSEditor.addLanguage(${JSON.stringify(code)}, m);\n` +
      `})(typeof globalThis !== 'undefined' ? globalThis : window);\n`
  );
  writeFileSync(new URL(`${code}.mjs`, out), `/*! WDS Editor language: ${code} | MIT */\nexport default ${json};\n`);
  writeFileSync(
    new URL(`${code}.d.mts`, out),
    `import type { Messages } from '../types/i18n';\ndeclare const messages: Messages;\nexport default messages;\n`
  );
}

console.log(`dist/lang: ${codes.join(', ')}`);
