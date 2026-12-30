import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fixture, listen, startServer, connect, eventually } from './test-lib.mjs';
import { createServer } from 'node:net';

test('an explicit config and media directory isolate the server and its live reload', async t => {
  const dir = await fixture(t, { durationMs: 4300 });
  await writeFile(join(dir.media, 'sample', 'fixture-only.jpg'), 'fixture');
  const svc = await startServer(t, dir);
  const client = await connect(t, svc.socket);
  const { kenburns } = await client.next('sync');
  assert.equal(kenburns.config.durationMs, 4300);
  assert.ok(kenburns.manifests.sample.some(url => url.split('?')[0] === '/media/sample/fixture-only.jpg'));
  const config = JSON.parse(await readFile(dir.config, 'utf8'));
  await writeFile(dir.config, JSON.stringify({ ...config, durationMs: 6700 }));
  await eventually(() => client.messages.some(m => m.kenburns?.config.durationMs === 6700));
});

test('an occupied test port cannot substitute for a started server', async t => {
  const holder = createServer();
  const port = await listen(holder);
  t.after(() => holder.close());
  await assert.rejects(startServer(t, await fixture(t), { port }), /occupied/);
  assert.ok(holder.listening);
});

test('loss of the test runner pipe stops the child and frees the test port', async t => {
  const svc = await startServer(t, await fixture(t));
  const client = await connect(t, svc.socket);
  await client.next('sync');
  svc.child.stdin.end();
  await eventually(() => svc.child.exitCode !== null, 3000, 'server to stop after runner loss');
  const probe = createServer();
  t.after(() => probe.close());
  assert.equal(await listen(probe, svc.port), svc.port);
});
