/// <reference types="node" />
// @vitest-environment node
// End-to-end check of examples/node/wds-files.mjs against the JSON contract v1.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
// @ts-expect-error plain JS example without type declarations
import { createFileHandler } from '../examples/node/wds-files.mjs';
import { normalizeList } from '../src/filemanager/api';

let server: http.Server;
let base = '';
let root = '';

beforeAll(async () => {
  root = mkdtempSync(path.join(tmpdir(), 'wds-files-'));
  const handler = createFileHandler({ root, publicUrl: '/uploads', apiBase: '/files', maxSize: 1024 });
  server = http.createServer((req, res) => handler(req, res, () => res.writeHead(404).end()));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.close();
  rmSync(root, { recursive: true, force: true });
});

const upload = (name: string, body: string, folder = '/') => {
  const form = new FormData();
  form.append('file', new Blob([body], { type: 'text/plain' }), name);
  form.append('path', folder);
  return fetch(`${base}/files/upload`, { method: 'POST', body: form });
};

describe('Node example (wds-files.mjs)', () => {
  it('uploads with a clean, unique file name', async () => {
    const first = await (await upload('Yaz Kampanyası (1).txt', 'hello', '/blog')).json();
    expect(first.file).toMatchObject({ url: '/uploads/blog/yaz-kampanyasi-1.txt', name: 'yaz-kampanyasi-1.txt', size: 5 });
    const second = await (await upload('Yaz Kampanyası (1).txt', 'again', '/blog')).json();
    expect(second.file.name).toBe('yaz-kampanyasi-1-1.txt');
  });

  it('lists folders and files in contract form', async () => {
    const data = await (await fetch(`${base}/files/list`)).json();
    const list = normalizeList(data);
    expect(list.folders).toEqual([{ name: 'blog', path: '/blog' }]);
    const blog = normalizeList(await (await fetch(`${base}/files/list?path=/blog&q=KAMP`)).json());
    expect(blog.files.map((f) => f.name).sort()).toEqual(['yaz-kampanyasi-1-1.txt', 'yaz-kampanyasi-1.txt']);
    expect(blog.serverSearch).toBe(true);
  });

  it('serves uploaded files with nosniff', async () => {
    const res = await fetch(`${base}/uploads/blog/yaz-kampanyasi-1.txt`);
    expect(await res.text()).toBe('hello');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('rejects bad types, big files and path tricks', async () => {
    expect((await upload('shell.php', '<?php')).status).toBe(415);
    expect((await upload('big.txt', 'x'.repeat(2048))).status).toBe(413);
    const escaped = await (await upload('a.txt', 'x', '/../../outside')).json();
    expect(escaped.file.url).toBe('/uploads/outside/a.txt'); // stays inside root
    expect(existsSync(path.join(root, 'outside', 'a.txt'))).toBe(true);
    const del = await fetch(`${base}/files/delete`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: '/uploads/../../etc/passwd' }) });
    expect(del.status).toBeGreaterThanOrEqual(400);
    expect((await fetch(`${base}/uploads/../package.json`)).status).toBe(404);
  });

  it('deletes files', async () => {
    const res = await fetch(`${base}/files/delete`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: '/uploads/blog/yaz-kampanyasi-1-1.txt' }) });
    expect(await res.json()).toEqual({ ok: true });
    expect(existsSync(path.join(root, 'blog', 'yaz-kampanyasi-1-1.txt'))).toBe(false);
    const missing = await fetch(`${base}/files/delete`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: '/uploads/blog/yaz-kampanyasi-1-1.txt' }) });
    expect(missing.status).toBe(404);
    expect((await missing.json()).error).toBe('File not found');
  });
});
