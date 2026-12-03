# Static file list (no server code)

Write the list by hand and point `listUrl` at it. Upload and delete stay hidden because
`uploadUrl` and `deleteUrl` are not set.

```js
WDSEditor.init({
  selector: '#content',
  fileManager: { listUrl: '/files.json' }
});
```

Only `url` and `name` are required for each file. A plain array also works:

```json
[{ "url": "/images/team.jpg", "name": "team.jpg" }]
```

Search runs in the browser because the file has no `"q"` field.
