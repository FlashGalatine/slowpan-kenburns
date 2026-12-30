import test from 'node:test';
import assert from 'node:assert/strict';
import { get } from 'node:http';
import { once } from 'node:events';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fixture, startServer, connect, LOOPBACK, ROOT, eventually } from './test-lib.mjs';

test('binding outside loopback requires opt-in and a list of exact host names', async () => {
  const { listenSettings, accepts } = await import('../src/policy.js');
  assert.throws(() => listenSettings({ host: '0.0.0.0' }), /allowLan/);
  assert.throws(() => listenSettings({ host: LOOPBACK }, { SLOWPAN_HOST: '::' }), /allowLan/);
  assert.throws(() => listenSettings({ host: '::', allowLan: true }), /allowedHosts/);
  for (const name of ['*', '', 'studio:9010', 'http://studio', 'sub.*', 4]) {
    assert.throws(() => listenSettings({ allowLan: true, allowedHosts: [name] }), /allowedHosts/);
  }
  for (const port of ['1.2', 'NaN', '0', '-1', '65536', '1e2']) {
    assert.throws(() => listenSettings({}, { SLOWPAN_PORT: port }), /port/i);
  }
  const lan = listenSettings({ allowLan: true, allowedHosts: ['studio.test'] },
    { SLOWPAN_HOST: '0.0.0.0', SLOWPAN_PORT: '80' });
  assert.ok(lan.warning.includes('unauthenticated'));
  assert.equal(lan.host, '0.0.0.0');
  assert.equal(lan.port, 80);
  assert.ok(accepts(lan, { host: 'Studio.Test:80', origin: 'http://studio.test' }));
  assert.ok(accepts(lan, { host: '[::1]', origin: 'http://[::1]' }));
  assert.ok(!accepts(lan, { host: 'studio.test:81' }));
  assert.equal(listenSettings({ host: '::1' }).warning, '');
});

function request(server, path, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = get(server.http + path, { headers, signal: AbortSignal.timeout(4000) }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.once('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      res.once('error', reject);
    });
    req.once('error', reject);
  });
}

test('HTTP and WebSocket handshakes check the address, port and browser origin', async t => {
  const svc = await startServer(t, await fixture(t));
  assert.equal((await request(svc, '/health', { Host: 'unlisted.invalid:' + svc.port })).status, 403);
  assert.equal((await request(svc, '/health', { Host: 'localhost:1' })).status, 403);
  assert.equal((await request(svc, '/health', { Origin: 'null' })).status, 403);
  for (const headers of [{ Origin: 'http://unlisted.invalid' }, { Origin: 'null' },
    { Host: 'unlisted.invalid:' + svc.port }, { Origin: 'http://localhost:' + svc.port }]) {
    await assert.rejects(connect(t, svc.socket, { headers }), /403/);
  }
  const allowed = await connect(t, svc.socket, { headers: { Origin: svc.http } });
  assert.equal((await allowed.next('sync')).kenburns.config.collection, 'sample');
  const native = await connect(t, svc.socket);
  await native.next('sync');
});

test('only a configured name at the listening port can be added to the local hosts', async t => {
  const svc = await startServer(t, await fixture(t, { allowLan: true, allowedHosts: ['studio.test'] }));
  assert.match(svc.log(), /unauthenticated/);
  const address = 'studio.test:' + svc.port;
  assert.equal((await request(svc, '/health', { Host: address })).status, 200);
  assert.equal((await request(svc, '/health', { Host: 'other.' + address })).status, 403);
  const peer = await connect(t, svc.socket, { headers: { Host: address, Origin: 'http://' + address } });
  await peer.next('sync');
});

test('a valid playback edit preserves settings owned by the file', async t => {
  const dir = await fixture(t, { port: 7997, allowLan: true, allowedHosts: ['studio.test'], note: 'keep' });
  const svc = await startServer(t, dir);
  const peer = await connect(t, svc.socket);
  await peer.next('sync');
  peer.send({ type: 'setConfig', config: { durationMs: 4400 } });
  const kb = (await peer.next('kenburns:update')).kenburns;
  assert.equal(kb.config.durationMs, 4400);
  assert.deepEqual(Object.keys(kb.config).sort(), ['collection', 'durationMs', 'order', 'transitionMs', 'zoomMax', 'zoomMin']);
  const saved = JSON.parse(await readFile(dir.config));
  assert.equal(saved.port, 7997);
  assert.equal(saved.mediaDir, dir.media);
  assert.equal(saved.allowLan, true);
  assert.deepEqual(saved.allowedHosts, ['studio.test']);
  assert.equal(saved.note, 'keep');
});

test('disallowed edits never partially apply or reach the configuration file', async t => {
  const dir = await fixture(t);
  const original = await readFile(dir.config);
  const svc = await startServer(t, dir);
  const peer = await connect(t, svc.socket);
  await peer.next('sync');
  for (const config of [{ port: 8111, durationMs: 4000 }, { mediaDir: dir.root }, { host: 'localhost' },
    { allowLan: true }, { collection: 'nested/folder' }, { collection: '..' }, { order: 'bad' },
    { durationMs: null }, { zoomMin: 'bad' }, []]) {
    peer.send({ type: 'setConfig', config });
  }
  peer.send({ type: 'rescan' });
  await eventually(() => peer.messages.length > 0);
  const other = await connect(t, svc.socket);
  assert.equal((await other.next('sync')).kenburns.config.durationMs, 8000);
  assert.deepEqual(await readFile(dir.config), original);
});

test('invalid HTTP paths return an error and the server remains available', async t => {
  const svc = await startServer(t, await fixture(t));
  assert.equal((await request(svc, '/bad%')).status, 400);
  assert.equal((await request(svc, '/health')).status, 200);
});

test('a rejected frame affects only its client', async t => {
  const svc = await startServer(t, await fixture(t));
  const other = await connect(t, svc.socket);
  const peer = await connect(t, svc.socket);
  await other.next('sync');
  await peer.next('sync');
  const closed = once(peer.socket, 'close', { signal: AbortSignal.timeout(4000) });
  peer.send(null);
  peer.send([]);
  peer.socket.send('not-json');
  peer.send({ type: 'unknown', text: 'x'.repeat(65536) });
  assert.equal((await closed)[0], 1009);
  assert.equal((await request(svc, '/health')).status, 200);
  other.send({ type: 'setConfig', config: { durationMs: 6400 } });
  assert.equal((await other.next('kenburns:update')).kenburns.config.durationMs, 6400);
});

test('a bind conflict reports the effective host and overridden port', async t => {
  const dir = await fixture(t);
  const svc = await startServer(t, dir);
  const result = spawnSync(process.execPath, ['src/server.js'], {
    windowsHide: true, cwd: ROOT, encoding: 'utf8', timeout: 5000,
    env: { ...process.env, SLOWPAN_CONFIG: dir.config, SLOWPAN_PORT: String(svc.port), SLOWPAN_HOST: LOOPBACK },
  });
  assert.equal(result.status, 1);
  const log = result.stdout + result.stderr;
  assert.match(log, /in use/);
  assert.match(log, /SLOWPAN_PORT/);
  assert.ok(log.includes(LOOPBACK) && log.includes(String(svc.port)));
  assert.equal((await request(svc, '/health')).status, 200);
});

test('the image route serves only images and revalidates unchanged and replaced bytes', async t => {
  const dir = await fixture(t);
  const svc = await startServer(t, dir);
  const name = '/media/sample/01-slate.jpg';
  await writeFile(join(dir.media, 'sample', 'notes.txt'), 'not an image');
  assert.equal((await request(svc, '/media/sample/notes.txt')).status, 404);
  const image = await request(svc, name);
  assert.equal(image.status, 200);
  assert.equal(image.headers['content-type'], 'image/jpeg');
  assert.equal(Number(image.headers['content-length']), image.body.length);
  assert.equal(image.headers['cache-control'], 'no-cache');
  assert.ok(image.headers.etag && image.headers['last-modified']);
  const headers = { 'If-None-Match': image.headers.etag };
  assert.equal((await request(svc, name, headers)).status, 304);
  assert.equal((await request(svc, name, { 'If-Modified-Since': image.headers['last-modified'] })).status, 304);
  for (const ext of ['jpeg', 'png', 'webp', 'gif', 'avif']) {
    await writeFile(join(dir.media, 'sample', 'type.' + ext), 'type check');
    const response = await request(svc, '/media/sample/type.' + ext);
    assert.equal(response.headers['content-type'], 'image/' + ext);
  }
  const replacement = await readFile(join(dir.media, 'sample', '02-violet.jpg'));
  await writeFile(join(dir.media, 'sample', '01-slate.jpg'), replacement);
  const updated = await request(svc, name, headers);
  assert.equal(updated.status, 200);
  assert.deepEqual(updated.body, replacement);
  assert.notEqual(updated.headers.etag, image.headers.etag);
});
