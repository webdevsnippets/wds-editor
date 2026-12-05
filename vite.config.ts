import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createFileHandler } from './examples/node/wds-files.mjs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf-8'));
const define = { __WDS_VERSION__: JSON.stringify(pkg.version), __WDS_LITE__: 'false' };

// Lite build: the editor's imports of these modules go to src/lite/stubs.ts, so the features are left out.
// mention and shortcode are only replaced for editor.ts (the schema still needs their node types).
const src = path.dirname(fileURLToPath(import.meta.url)) + '/src/';
const LITE_STUBBED = ['markdown', 'highlight', 'find', 'ai', 'snippets', 'versions', 'a11y', 'docx', 'print', 'emoji-data', 'charmap', 'ui/aipanel', 'ui/snippetpicker', 'ui/blockbar', 'ui/a11ypanel', 'ui/versionpanel', 'ui/templates', 'ui/imageeditor'];
const LITE_EDITOR_ONLY = ['mention', 'shortcode'];
const stubs = src + 'lite/stubs.ts';
const litePlugin = {
  name: 'wds-lite-stubs',
  enforce: 'pre' as const,
  async resolveId(this: { resolve: (s: string, i?: string, o?: object) => Promise<{ id: string } | null> }, source: string, importer?: string) {
    if (!importer || !source.startsWith('.')) return null;
    const resolved = await this.resolve(source, importer, { skipSelf: true });
    if (!resolved) return null;
    const rel = path.relative(src, resolved.id).split(path.sep).join('/').replace(/\.ts$/, '');
    const fromEditor = path.relative(src, importer).split(path.sep).join('/') === 'editor.ts';
    if (LITE_STUBBED.includes(rel) || (fromEditor && LITE_EDITOR_ONLY.includes(rel))) return stubs;
    return null;
  }
};

// Two builds:
//  - default: ES module + UMD for bundlers and Node (npm "import"/"require")
//  - "iife":  single minified file for <script> tags / CDN, exposes window.WDSEditor
export default defineConfig(({ mode }) => {
  if (mode === 'lite') {
    return {
      define: { ...define, __WDS_LITE__: 'true' },
      plugins: [litePlugin],
      build: {
        emptyOutDir: false,
        sourcemap: true,
        lib: {
          entry: 'src/global.ts',
          name: 'WDSEditor',
          formats: ['iife'],
          fileName: () => 'wds-editor.lite.min.js',
          cssFileName: 'wds-editor.min'
        },
        rollupOptions: { output: { exports: 'default' } }
      }
    };
  }
  if (mode === 'iife') {
    return {
      define,
      build: {
        emptyOutDir: false,
        sourcemap: true,
        lib: {
          entry: 'src/global.ts',
          name: 'WDSEditor',
          formats: ['iife'],
          fileName: () => 'wds-editor.min.js',
          cssFileName: 'wds-editor.min'
        },
        rollupOptions: { output: { exports: 'default' } }
      }
    };
  }
  return {
    define,
    // npm run dev: the Node example serves /files/* and /uploads/* from .dev-uploads (for the demo page)
    plugins: [
      {
        name: 'wds-dev-files',
        apply: 'serve',
        configureServer(server) {
          server.middlewares.use(createFileHandler({ root: process.env.WDS_DEV_UPLOADS || '.dev-uploads', publicUrl: '/uploads', apiBase: '/files' }));
        }
      }
    ],
    build: {
      sourcemap: true,
      lib: {
        entry: 'src/index.ts',
        name: 'WDSEditor',
        formats: ['es', 'umd'],
        fileName: (format) => (format === 'es' ? 'wds-editor.js' : 'wds-editor.umd.cjs'),
        cssFileName: 'wds-editor.min'
      },
      // npm builds leave ProseMirror to the consumer's bundler (deduplicated, tree-shaken);
      // the iife build above bundles everything into one file.
      rollupOptions: {
        external: (id) => id.startsWith('prosemirror-'),
        output: {
          globals: (id) => id.replace(/^prosemirror-(\w)/, (_m, c) => 'PM' + c.toUpperCase())
        }
      }
    }
  };
});
