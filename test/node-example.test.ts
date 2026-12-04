/// <reference types="node" />
// @vitest-environment node
// End-to-end check of examples/node/wds-files.mjs against the JSON contract v1 (+ folder / rename).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import { mkdtempSync, rmSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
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

  const post = (route: string, body: unknown) =>
    fetch(`${base}/files/${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  it('creates folders inside root only', async () => {
    const res = await post('folder', { path: '/blog', name: 'Yeni Klasör' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ folder: { name: 'yeni-klasor', path: '/blog/yeni-klasor' } });
    expect(existsSync(path.join(root, 'blog', 'yeni-klasor'))).toBe(true);
    const list = normalizeList(await (await fetch(`${base}/files/list?path=/blog`)).json());
    expect(list.folders).toEqual([{ name: 'yeni-klasor', path: '/blog/yeni-klasor' }]);

    const again = await post('folder', { path: '/blog', name: 'yeni klasor' });
    expect(again.status).toBe(409);
    expect((await again.json()).error).toBe('A folder with this name already exists.');
    expect((await post('folder', { path: '/', name: '..' })).status).toBe(400);
    expect((await post('folder', { path: '/', name: '  ' })).status).toBe(400);
    expect((await post('folder', { path: '/', name: '/' })).status).toBe(400);
    const escaped = await (await post('folder', { path: '/../../', name: 'evil' })).json();
    expect(escaped.folder.path).toBe('/evil'); // stays inside root
    expect(existsSync(path.join(root, 'evil'))).toBe(true);
  });

  it('answers 409 when a file has the folder name', async () => {
    mkdirSync(path.join(root, 'docs'), { recursive: true });
    writeFileSync(path.join(root, 'docs', 'archive'), 'x');
    expect((await post('folder', { path: '/docs', name: 'Archive' })).status).toBe(409);
  });

  it('renames files and always keeps the extension', async () => {
    const res = await post('rename', { url: '/uploads/blog/yaz-kampanyasi-1.txt', name: 'Plaj Fotoğrafı' });
    expect(res.status).toBe(200);
    const { file } = await res.json();
    expect(file).toMatchObject({ url: '/uploads/blog/plaj-fotografi.txt', name: 'plaj-fotografi.txt', size: 5, type: 'text/plain' });
    expect(existsSync(path.join(root, 'blog', 'yaz-kampanyasi-1.txt'))).toBe(false);
    expect(await (await fetch(`${base}/uploads/blog/plaj-fotografi.txt`)).text()).toBe('hello');

    // typing the same extension is fine
    const same = await (await post('rename', { url: file.url, name: 'beach.TXT' })).json();
    expect(same.file.name).toBe('beach.txt');
    // another extension can never be set
    const trick = await (await post('rename', { url: same.file.url, name: 'beach.php' })).json();
    expect(trick.file.name).toBe('beach-php.txt');
    expect((await (await post('rename', { url: trick.file.url, name: '../../x.html' })).json()).file.name).toBe('x-html.txt');
    // same name -> unchanged
    const unchanged = await post('rename', { url: '/uploads/blog/x-html.txt', name: 'x-html' });
    expect(unchanged.status).toBe(200);
    expect((await unchanged.json()).file.url).toBe('/uploads/blog/x-html.txt');
  });

  it('rejects rename conflicts, missing files and bad names', async () => {
    await upload('taken.txt', 'taken', '/blog');
    const conflict = await post('rename', { url: '/uploads/blog/x-html.txt', name: 'taken' });
    expect(conflict.status).toBe(409);
    expect((await conflict.json()).error).toBe('A file with this name already exists.');
    expect(existsSync(path.join(root, 'blog', 'x-html.txt'))).toBe(true);

    const missing = await post('rename', { url: '/uploads/blog/nope.txt', name: 'x' });
    expect(missing.status).toBe(404);
    expect((await missing.json()).error).toBe('File not found');
    expect((await post('rename', { url: '/uploads/blog/x-html.txt', name: '...' })).status).toBe(400);
    expect((await post('rename', { url: '/elsewhere/a.txt', name: 'x' })).status).toBe(400);
    expect((await post('rename', { url: '/uploads/../../package.json', name: 'x' })).status).toBeGreaterThanOrEqual(400);
    expect(existsSync(path.join(root, 'blog', 'x-html.txt'))).toBe(true);
  });

  it('checks authorize for the new endpoints', async () => {
    const locked = createFileHandler({ root, authorize: () => false });
    const srv = http.createServer((req, res) => locked(req, res));
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/files`;
    try {
      for (const route of ['folder', 'rename']) {
        const res = await fetch(`${url}/${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"path":"/","name":"x","url":"/uploads/blog/taken.txt"}' });
        expect(res.status).toBe(403);
      }
      expect(existsSync(path.join(root, 'x'))).toBe(false);
    } finally {
      srv.close();
    }
  });
});
