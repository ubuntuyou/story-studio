import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import net from 'node:net';

async function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const p = srv.address().port;
      srv.close(() => resolve(p));
    });
    srv.on('error', reject);
  });
}

/** Synthetic two-scene project + one missing scene — never touches the real vault. */
function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-report-'));
  const project = path.join(dir, 'Test Novel');
  fs.mkdirSync(path.join(project, 'Beats'), { recursive: true });
  fs.writeFileSync(path.join(project, 'Test Novel Manuscript.md'), [
    '---',
    'longform:',
    '  title: Test Novel',
    '  sceneFolder: Beats',
    '  scenes:',
    '    - First Scene',
    '    - Second Scene',
    '    - Missing Scene',
    '---',
    '',
  ].join('\n'));
  fs.writeFileSync(path.join(project, 'Beats', 'First Scene.md'), [
    '---',
    'tags: [Beats]',
    '---',
    '',
    'The rain was falling softly on the street. It was warm.',
    '',
    'She really felt like staying. There were just so many things to look at.',
    '',
  ].join('\n'));
  fs.writeFileSync(path.join(project, 'Beats', 'Second Scene.md'), [
    '---',
    'tags: [Beats]',
    '---',
    '',
    'One quiet sentence here. Another follows after it.',
    '',
  ].join('\n'));
  // Missing Scene.md intentionally absent.
  return { dir, project, projectPath: project };
}

async function withServer(t, fn) {
  const { dir, projectPath } = fixture();
  const port = await freePort();
  const child = spawn(process.execPath, ['server/index.js'], {
    env: { ...process.env, VAULT: dir, PORT: String(port) },
    stdio: 'ignore',
  });
  t.after(() => { child.kill('SIGTERM'); fs.rmSync(dir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 8000;
  for (;;) {
    try {
      const res = await fetch(`${base}/api/config`, { headers: { 'x-project-path': projectPath } });
      if (res.ok) break;
    } catch {}
    if (Date.now() > deadline) throw new Error('server did not start');
    await new Promise(r => setTimeout(r, 100));
  }
  await fn({ base, projectPath });
}

test('API /api/report: honest per-scene stats, missing scene marked, book sums', async (t) => {
  await withServer(t, async ({ base, projectPath }) => {
    const res = await fetch(`${base}/api/report`, { headers: { 'x-project-path': projectPath } });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.ok(Array.isArray(data.scenes));
    assert.equal(data.scenes.length, 3);
    assert.equal(data.scenes[2].missing, true);
    assert.equal(data.scenes[2].words, 0);
    assert.ok(data.scenes[0].words > 0 && data.scenes[0].sentences === 2 + 2);
    assert.ok(data.book.words > 0);
    assert.ok(data.book.sentences >= 3);
    assert.equal(data.book.missing, 1);
    assert.equal(data.book.present, 2);
    // Book-level top words exist and contain no stopwords.
    assert.ok(data.book.topWords.length > 0);
    assert.ok(data.book.topWords.every((w) => w.word.length >= 4));
  });
});

test('API /api/report: missing header is a 400', async (t) => {
  await withServer(t, async ({ base }) => {
    const res = await fetch(`${base}/api/report`);
    assert.equal(res.status, 400);
    const data = await res.json();
    assert.ok(data.error);
  });
});

test('API /api/report: invalid project path is a 400', async (t) => {
  await withServer(t, async ({ base }) => {
    const res = await fetch(`${base}/api/report`, { headers: { 'x-project-path': '/nonexistent/no-project' } });
    assert.equal(res.status, 400);
  });
});
