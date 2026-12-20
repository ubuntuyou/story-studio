import test from 'node:test';
import assert from 'node:assert/strict';
import { checkRequest } from '../server/request-guard.js';

const P = 4599;
const base = { method: 'GET', host: `127.0.0.1:${P}`, origin: undefined, contentType: undefined, hasBody: false, port: P };
const check = (over) => checkRequest({ ...base, ...over });

test('S4 host: 127.0.0.1 and localhost on the listen port pass', () => {
  assert.deepEqual(check({}), { ok: true });
  assert.deepEqual(check({ host: `localhost:${P}` }), { ok: true });
  assert.deepEqual(check({ host: `LOCALHOST:${P}` }), { ok: true });
});

test('S4 host: foreign host, wrong port, missing host → 403 forbidden-host', () => {
  for (const host of ['evil.example', `evil.example:${P}`, '127.0.0.1:1', `localhost:${P + 1}`, '127.0.0.1', '', undefined]) {
    const r = check({ host });
    assert.equal(r.ok, false, String(host));
    assert.equal(r.status, 403);
    assert.equal(r.reason, 'forbidden-host');
    assert.ok(r.message);
  }
});

test('S4 origin: absent passes; same-origin forms pass', () => {
  assert.equal(check({ origin: undefined }).ok, true);
  assert.equal(check({ origin: `http://127.0.0.1:${P}` }).ok, true);
  assert.equal(check({ origin: `http://localhost:${P}` }).ok, true);
});

test('S4 origin: foreign, wrong port, https, null → 403 forbidden-origin', () => {
  for (const origin of ['http://evil.example', `http://evil.example:${P}`, 'http://localhost:1', `https://localhost:${P}`, 'null']) {
    const r = check({ method: 'PUT', origin });
    assert.equal(r.ok, false, origin);
    assert.equal(r.status, 403);
    assert.equal(r.reason, 'forbidden-origin');
  }
});

test('S4 host is checked before origin', () => {
  assert.equal(check({ host: 'evil.example', origin: 'http://evil.example' }).reason, 'forbidden-host');
});

test('S4 content type: application/json passes, with parameters too', () => {
  for (const contentType of ['application/json', 'application/json; charset=utf-8', 'Application/JSON']) {
    assert.equal(check({ method: 'POST', hasBody: true, contentType }).ok, true, contentType);
  }
});

test('S4 content type: other types with a body → 415', () => {
  for (const contentType of ['text/plain', 'text/plain;charset=UTF-8', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=x', 'application/jsonx', '', undefined]) {
    const r = check({ method: 'POST', hasBody: true, contentType });
    assert.equal(r.ok, false, String(contentType));
    assert.equal(r.status, 415);
    assert.equal(r.reason, 'unsupported-media-type');
  }
});

test('S4 content type: bodyless writes and GET/HEAD are not checked', () => {
  assert.equal(check({ method: 'POST', hasBody: false }).ok, true);
  assert.equal(check({ method: 'DELETE', hasBody: false, contentType: 'text/plain' }).ok, true);
  assert.equal(check({ method: 'GET', hasBody: true, contentType: 'text/plain' }).ok, true);
  assert.equal(check({ method: 'HEAD', hasBody: true, contentType: 'text/plain' }).ok, true);
});
