# Node.js example

No dependencies, Node.js 18 or newer.

```bash
npm run build                    # in the repository root, builds dist/
node examples/node/server.mjs    # http://localhost:3000
```

`wds-files.mjs` is the part you copy into your project. It works with `node:http`, Express and Connect:

```js
import express from 'express';
import { createFileHandler } from './wds-files.mjs';

const app = express();
app.use(createFileHandler({
  root: './public/uploads',   // where files are stored
  publicUrl: '/uploads',      // URL of that folder
  apiBase: '/files',          // /files/list, /files/upload, /files/delete, /files/folder, /files/rename
  authorize: (req) => !!req.session?.user   // only logged-in users
}));
```

Endpoints (all JSON, errors as `{ "error": "message" }`):

- `GET /files/list?path=/&q=&page=1` and `POST /files/upload` (multipart `file`, `path`) and `POST /files/delete` (`{ url }`)
- `POST /files/folder` `{ path, name }` -> `{ folder: { name, path } }`; 409 if the name is taken
- `POST /files/rename` `{ url, name }` -> `{ file }`; the file always keeps its extension (`beach.php` on a JPG becomes `beach-php.jpg`), 409 if the name is taken

Pass `folderUrl: '/files/folder'` and `renameUrl: '/files/rename'` to `fileManager` to show the New folder and Rename buttons.

What it already does for you: keeps every path inside `root` (no `..`), allows only a list of extensions
(SVG is left out because it can carry scripts), limits the size (10 MB), cleans file names and never overwrites
an existing file. You still have to add authentication (`authorize`) and, if you use cookies, CSRF protection.
