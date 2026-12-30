import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { copyFile, mkdir, readFile, readdir, rename, symlink, utimes, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { EventEmitter } from 'node:events';
import { fixture, startServer, connect, samples, eventually } from './test-lib.mjs';

async function setup(t, settings, prepare) {
  const dir = await fixture(t, settings);
  if (prepare) await prepare(dir);
  const svc = await startServer(t, dir);
  const peer = await connect(t, svc.socket);
  const sync = (await peer.next('sync')).kenburns;
  return { dir, svc, peer, sync };
}

async function command(peer, type, id, config) {
  peer.send({ type, id, config });
  const result = await peer.next(type + ':result', 2500);
  assert.equal(result.id, id);
  return result;
}

const read = dir => readFile(dir.config, 'utf8').then(JSON.parse);
const updates = peer => peer.messages.filter(m => m.type === 'kenburns:update');
const nextState = async (peer, timeout) => (await peer.next('kenburns:update', timeout)).kenburns;

test('one save, no echo or unchanged rescan, full sync for a new peer', async t => {
  const { dir, svc, peer } = await setup(t);
  const other = await connect(t, svc.socket);
  await other.next('sync');
  const result = await command(peer, 'setConfig', 'save', { durationMs: 7400 });
  assert.equal(result.ok, true);
  assert.equal((await nextState(peer)).config.durationMs, 7400);
  assert.equal((await nextState(other)).config.durationMs, 7400);
  const later = new Date(Date.now() + 10000);
  await utimes(join(dir.media, 'sample', samples[0]), later, later);
  await utimes(dir.config, later, later);
  assert.ok((await command(peer, 'rescan', 'refresh')).ok);
  assert.ok((await command(peer, 'setConfig', 'again', { durationMs: 7400 })).ok);
  const late = await connect(t, svc.socket);
  assert.equal((await late.next('sync')).kenburns.config.durationMs, 7400);
  await delay(550);
  assert.deepEqual(peer.messages, []);
  assert.deepEqual(other.messages, []);
  assert.deepEqual(late.messages, []);
  await writeFile(dir.config, JSON.stringify({ ...await read(dir), durationMs: 6100 }));
  assert.equal((await nextState(peer)).config.durationMs, 6100);
});

test('overlapping edits merge with each other and with a pending external change', async t => {
  const { dir, svc, peer } = await setup(t);
  const other = await connect(t, svc.socket);
  await other.next('sync');
  await writeFile(dir.config, JSON.stringify({ ...await read(dir), zoomMin: 1.45, note: 'external' }));
  const results = await Promise.all([
    command(peer, 'setConfig', 1, { durationMs: 13000 }),
    command(other, 'setConfig', 2, { order: 'sequential' }),
  ]);
  assert.ok(results.every(r => r.ok));
  const saved = await read(dir);
  assert.equal(saved.durationMs, 13000);
  assert.equal(saved.order, 'sequential');
  assert.equal(saved.zoomMin, 1.45);
  assert.equal(saved.note, 'external');
  assert.deepEqual((await readdir(dir.root)).sort(), ['media', 'settings.json']);
  const rejected = await command(peer, 'setConfig', 3, { host: 'localhost' });
  assert.equal(rejected.ok, false);
  assert.ok(rejected.reason);
  assert.deepEqual(await read(dir), saved);
});

test('invalid files retain their bytes and playback until BOM-prefixed repair', async t => {
  const { dir, svc, peer } = await setup(t, { durationMs: 5700 });
  const valid = await read(dir);
  for (const bad of ['{', 'null', '[]', '{"durationMs":"oops"}']) {
    await writeFile(dir.config, bad);
    const failed = await command(peer, 'setConfig', 'bad', { durationMs: 11000 });
    assert.equal(failed.ok, false);
    assert.match(failed.reason, /config/i);
    assert.ok(!failed.reason.includes(dir.root));
    assert.equal(await readFile(dir.config, 'utf8'), bad);
  }
  await delay(500);
  assert.deepEqual(updates(peer), []);
  const late = await connect(t, svc.socket);
  assert.equal((await late.next('sync')).kenburns.config.durationMs, 5700);
  await writeFile(dir.config, '\uFEFF' + JSON.stringify({ ...valid, durationMs: 6700 }));
  assert.equal((await nextState(peer)).config.durationMs, 6700);
  assert.ok((await command(peer, 'setConfig', 'fixed', { durationMs: 8800 })).ok);
  assert.equal((await read(dir)).durationMs, 8800);
});

test('a failed replacement leaves playback intact and removes its temporary file', async t => {
  const { saveConfig } = await import('../src/settings.js');
  const dir = await fixture(t);
  const before = await readFile(dir.config, 'utf8');
  const fail = async (from, to) => {
    assert.equal(to, dir.config);
    assert.notEqual(from, to);
    assert.equal(JSON.parse(await readFile(from, 'utf8')).durationMs, 9300);
    throw new Error('simulated write failure');
  };
  await assert.rejects(saveConfig(dir.config, { durationMs: 9300 }, before, fail), /simulated write failure/);
  assert.equal(await readFile(dir.config, 'utf8'), before);
  assert.deepEqual((await readdir(dir.root)).sort(), ['media', 'settings.json']);
  await writeFile(dir.config, '{');
  await assert.rejects(saveConfig(dir.config, {}, before), /changed/);
  assert.equal(await readFile(dir.config, 'utf8'), '{');
});

test('a same-name replacement changes only its URL and returns the new pixels', async t => {
  const { dir, svc, peer, sync } = await setup(t);
  const sample = join(dir.media, 'sample');
  await copyFile(join(sample, samples[1]), join(sample, samples[0]));
  const kb = await nextState(peer);
  assert.notEqual(kb.manifests.sample[0], sync.manifests.sample[0]);
  assert.deepEqual(kb.manifests.sample.slice(1), sync.manifests.sample.slice(1));
  const body = await fetch(svc.http + kb.manifests.sample[0]).then(r => r.arrayBuffer());
  assert.deepEqual(Buffer.from(body), await readFile(join(sample, samples[1])));
  await delay(450);
  assert.deepEqual(updates(peer), []);
});

test('linked directories work, broken links and image-shaped directories are skipped', async t => {
  const { dir, svc, peer, sync } = await setup(t, { collection: 'empty', zoomMin: 1.8 }, async dir => {
    const target = join(dir.root, 'outside');
    await mkdir(target);
    await mkdir(join(dir.media, 'empty'));
    await mkdir(join(dir.media, 'sample', 'folder.png'));
    await copyFile(join(dir.media, 'sample', samples[1]), join(target, 'Zoë #.JPG'));
    await symlink(target, join(dir.media, 'link'), 'junction');
    await symlink(join(dir.root, 'dead'), join(dir.media, 'broken'), 'junction');
  });
  assert.deepEqual(sync.collections, ['empty', 'link', 'sample']);
  assert.equal(sync.config.collection, 'sample');
  assert.equal(sync.config.zoomMin, 1.8);
  assert.equal(sync.config.zoomMax, 1.8);
  assert.equal(sync.manifests.sample.length, 6);
  assert.match(sync.manifests.link[0], /^\/media\/link\/Zo%C3%AB%20%23\.JPG/);
  assert.equal((await fetch(svc.http + sync.manifests.link[0])).status, 200);
  assert.match(svc.log(), /empty/);
  await writeFile(join(dir.root, 'outside', 'new.webp'), 'new');
  assert.equal((await nextState(peer, 12500)).manifests.link.length, 2);
});

test('missing default uses first playable when sample is empty, then handles no media', async t => {
  const { peer, dir, sync, svc } = await setup(t, { collection: 'unknown' }, async dir => {
    await rename(join(dir.media, 'sample'), join(dir.media, 'constructor'));
    await mkdir(join(dir.media, 'sample'));
    await mkdir(join(dir.media, 'aaa'));
  });
  assert.equal(sync.config.collection, 'constructor');
  assert.match(svc.log(), /unknown/);
  await rename(join(dir.media, 'constructor'), join(dir.root, 'removed'));
  const kb = await nextState(peer);
  assert.deepEqual(kb.collections, ['aaa', 'sample']);
  assert.equal(kb.config.collection, '');
  assert.match(svc.log(), /no playable/i);
});

test('media root loss, recovery and a live config change re-arm the watcher', async t => {
  const { dir, peer } = await setup(t);
  const moved = join(dir.root, 'moved');
  await rename(dir.media, moved);
  assert.deepEqual((await nextState(peer, 6500)).collections, []);
  assert.equal((await command(peer, 'rescan', 'lost')).ok, false);
  await mkdir(join(dir.media, 'new'), { recursive: true });
  assert.deepEqual((await nextState(peer, 6500)).collections, ['new']);
  await writeFile(dir.config, JSON.stringify({ ...await read(dir), mediaDir: moved }));
  assert.deepEqual((await nextState(peer)).collections, ['sample']);
  await mkdir(join(moved, 'live'));
  assert.deepEqual((await nextState(peer, 2500)).collections, ['live', 'sample']);
});

test('watch failures close handles and switch to polling, including linked folders', async t => {
  const { monitor } = await import('../src/watch.js');
  let current;
  let attempts = 0;
  let polls = 0;
  let closed = 0;
  const log = [];
  const watcher = monitor({
    watchPath() {
      attempts++;
      if (attempts === 1) throw new Error('unsupported');
      current = new EventEmitter();
      current.close = () => { closed++; };
      return current;
    },
    refresh() { polls++; }, log: msg => log.push(msg), pollMs: 60,
  });
  t.after(() => watcher.close());
  watcher.arm('first');
  assert.match(log[0], /unsupported/);
  await eventually(() => polls > 0);
  watcher.arm('second');
  current.emit('error', new Error('lost'));
  assert.equal(closed, 1);
  assert.ok(log.some(msg => msg.includes('lost')));
  const seen = polls;
  await eventually(() => polls > seen);
  watcher.arm('third', true);
  const after = polls;
  await eventually(() => polls > after);
  watcher.arm(null);
  assert.equal(closed, 2);
});

test('continuous activity cannot keep a folder change pending forever', async t => {
  const { debounce } = await import('../src/watch.js');
  let fired = false;
  const pending = debounce(() => { fired = true; }, 75, 180);
  const burst = setInterval(pending, 15);
  t.after(() => { clearInterval(burst); pending.cancel(); });
  await eventually(() => fired, 400);
});
