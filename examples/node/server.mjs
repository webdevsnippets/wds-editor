// Minimal demo server: node examples/node/server.mjs  ->  http://localhost:3000
// Serves the demo page, the built editor (dist/), the file manager API and the AI assistant (/ai). Run "npm run build" first.
// The assistant needs "npm install" in this folder and ANTHROPIC_API_KEY; without them the rest still works.
import http from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFileHandler } from './wds-files.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.resolve(here, '../../dist');
const port = Number(process.env.PORT) || 3000;

const files = createFileHandler({
  root: path.join(here, 'uploads'),
  publicUrl: '/uploads',
  apiBase: '/files',
  // authorize: (req) => isLoggedIn(req),   // add your own check on a real site
});

// The AI endpoint is loaded only when the Anthropic SDK is installed
const ai = await import('./wds-ai.mjs')
  .then((m) => m.createAiHandler({ path: '/ai' /* , authorize: (req) => isLoggedIn(req) */ }))
  .catch(() => (req, res, next) =>
    new URL(req.url, 'http://local').pathname === '/ai'
      ? res.writeHead(501, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'Run npm install in examples/node to use the assistant.' }))
      : next());

const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html; charset=utf-8', '.map': 'application/json' };

http
  .createServer((req, res) =>
    ai(req, res, () => files(req, res, async () => {
      const url = new URL(req.url, 'http://local');
      const file = url.pathname === '/' ? path.join(here, 'index.html') : url.pathname.startsWith('/dist/') ? path.join(dist, path.basename(url.pathname)) : null;
      const body = file && (await fs.readFile(file).catch(() => null));
      if (!body) {
        res.writeHead(404).end('Not found');
        return;
      }
      res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' }).end(body);
    }))
  )
  .listen(port, () => console.log(`WDS Editor demo: http://localhost:${port}`));
