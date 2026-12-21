# Gate: load speed (perf/10x-load)

Baseline measured 2026-12-21 on a 200-scene synthetic fixture (port 4711):
first load 128 ms, 348 KB transferred uncompressed, `Cache-Control: no-cache`
with no ETag (every reload re-downloads everything), `bundle.js` 949 KB
unminified, `/api/project` 4.6 ms server-side. The API is not the bottleneck;
bytes and revalidation are.

## Criteria

- [x] Static `.js`/`.css`/`.html`/`.json`/`.svg` responses are gzip-compressed
      when the client sends `Accept-Encoding: gzip`; identity otherwise.
- [x] Static responses carry a weak `ETag` derived from size + mtime and
      `Cache-Control: private, no-cache`; a matching `If-None-Match` answers
      304 with no body.
- [x] Editing a static file changes its ETag (no stale 304).
- [x] Compressed bytes are cached in memory keyed by path + mtime + size.
- [x] `npm run build` minifies `web/bundle.js`.
- [x] `npm run check` passes; no existing test expectation edited.
- [x] Browser QA: reload transfers ~0 bytes for unchanged assets; editor
      opens (minified bundle loads).
- [x] `CHANGELOG.md` `[Unreleased]` entry; `ARCHITECTURE.md` static-serving note.
