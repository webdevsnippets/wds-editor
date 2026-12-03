import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { createFileHandler } from './examples/node/wds-files.mjs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf-8'));
const define = { __WDS_VERSION__: JSON.stringify(pkg.version) };

// Two builds:
//  - default: ES module + UMD for bundlers and Node (npm "import"/"require")
//  - "iife":  single minified file for <script> tags / CDN, exposes window.WDSEditor
export default defineConfig(({ mode }) => {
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
