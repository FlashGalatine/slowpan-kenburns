import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, mkdir, rename, symlink, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROOT } from './test-lib.mjs';

if (process.platform !== 'win32') throw new Error('verify:cs requires Windows and .NET Framework 4.x');
const dir = await mkdtemp(join(tmpdir(), 'slowpan-action-'));
after(() => rm(dir, { recursive: true, force: true, maxRetries: 3 }));
const media = join(dir, 'media');
const exe = join(dir, 'test.exe');
const base = 'http://127.0.0.1:48971/slowpan-media';
const run = (file, args) => execFileSync(file, args, {
  cwd: dir, timeout: 15000, encoding: 'utf8', windowsHide: true,
});
const inject = source => source.replace(/public class CPHInline\s*\{/, '$& public Probe CPH;');

before(async () => {
  const push = await readFile(join(ROOT, 'streamerbot/kenburns-push.cs'), 'utf8');
  const guide = await readFile(join(ROOT, 'docs/STREAMERBOT.md'), 'utf8');
  const snippet = guide.replaceAll('\r', '').split('\x60\x60\x60csharp\n')[1].split('\n\x60\x60\x60')[0];
  const copy = inject(push)
    .replace('C:\\path\\to\\SlowPan\\collections', () => media)
    .replace('http://127.0.0.1:7474/slowpan-media', base);
  assert.ok(copy.includes(media) && copy.includes(base));
  await writeFile(join(dir, 'push.cs'), '\uFEFF' + copy);
  await writeFile(join(dir, 'switch.cs'), '\uFEFF' + inject(snippet).replace('class CPHInline', 'class Switch'));
  const csc = join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
  run(csc, ['/nologo', '/out:test.exe', 'push.cs', 'switch.cs', join(ROOT, 'tools/cs/Probe.cs')]);
  for (const name of ['sample', 'Tokyo #', 'empty']) await mkdir(join(media, name), { recursive: true });
  for (const file of ['B.jpeg', 'A #.jpg', 'Zoë + 🔥.avif', 'c.webp', 'e.GIF', 'd.PNG', 'ignore.txt']) {
    await writeFile(join(media, 'sample', file), 'fixture');
  }
  await mkdir(join(media, 'sample/folder.png'));
  await writeFile(join(media, 'Tokyo #/1.jpg'), 'fixture');
});

function probe({ globals = {}, args = {}, switching = false } = {}) {
  const input = [switching ? 'switch' : 'push'];
  for (const [key, value] of Object.entries(globals)) input.push('global', 'kenburns.' + key, value);
  for (const [key, value] of Object.entries(args)) input.push('arg', key, value);
  const [result, ...fields] = run(exe, input).trim().split('|');
  const [action, selection, warnings, raw] = fields.map(v => Buffer.from(v, 'base64').toString('utf8'));
  const message = raw ? JSON.parse(raw) : null;
  return { result, action, selection, warnings, message, kb: message?.kenburns };
}

// Model Streamer.bot 1.0.7 reading the URL path, then decoding form escapes.
function mappedSegment(segment) {
  return decodeURIComponent(decodeURIComponent(segment).replaceAll('+', ' '));
}

test('Push returns ordered image files and UTF-8 encoded media paths', () => {
  const { result, message, kb, warnings } = probe();
  assert.equal(result, 'ok');
  assert.equal(message.type, 'kenburns:update');
  assert.equal(warnings, '');
  assert.equal(kb.config.collection, 'sample');
  assert.deepEqual(kb.collections, ['Tokyo #', 'empty', 'sample']);
  assert.deepEqual(kb.manifests.sample.map(url => mappedSegment(url.split('/').at(-1))),
    ['A #.jpg', 'B.jpeg', 'Zoë + 🔥.avif', 'c.webp', 'd.PNG', 'e.GIF']);
  assert.deepEqual(kb.manifests['Tokyo #'], [base + '/Tokyo%20%23/1.jpg']);
});

test('Push uses arguments before globals, clamps zoom and duration, and respects order', () => {
  const { kb } = probe({ globals: { collection: 'sample', zoomMin: '1.8', order: 'sequential', durationMs: '75000' },
    args: { 'kenburns.collection': 'Tokyo #' } });
  assert.deepEqual(kb.config, { collection: 'Tokyo #', order: 'sequential', zoomMin: 1.8,
    zoomMax: 1.8, durationMs: 30000, transitionMs: 1500 });
});

test('the documented switch persists value before requesting Push', () => {
  const r = probe({ switching: true, args: { value: ' Tokyo # ' } });
  assert.equal(r.action, 'Kenburns Push');
  assert.equal(r.selection, 'Tokyo #');
  assert.equal(r.kb.config.collection, 'Tokyo #');
});

test('an empty or unknown selection falls back without changing the requested global', () => {
  for (const name of ['empty', 'absent', 'Sample']) {
    const r = probe({ globals: { collection: name } });
    assert.equal(r.kb.config.collection, 'sample');
    assert.match(r.warnings, /collection/i);
  }
  const switched = probe({ switching: true, args: { value: 'unknown' } });
  assert.equal(switched.selection, 'unknown');
  assert.equal(switched.kb.config.collection, 'sample');
  assert.match(switched.warnings, /collection/i);
});

test('invalid and non-finite fields log warnings and produce valid invariant JSON', () => {
  for (const zoom of ['NaN', 'Infinity', '-Infinity', '1e999', '1,5']) {
    const r = probe({ globals: { order: 'invalid', zoomMin: zoom, zoomMax: zoom, durationMs: '8,000', transitionMs: 'oops' } });
    assert.deepEqual(r.kb.config, { collection: 'sample', order: 'random', zoomMin: 1, zoomMax: 1.25,
      durationMs: 8000, transitionMs: 1500 });
    for (const field of ['zoomMin', 'zoomMax', 'durationMs', 'transitionMs', 'order']) assert.ok(r.warnings.includes(field));
  }
  const r = probe({ globals: { zoomMin: '1.2', zoomMax: '1.4', durationMs: '8000' },
    args: { 'kenburns.durationMs': '5600', 'kenburns.zoomMax': '1.95' } });
  assert.equal(r.kb.config.zoomMin, 1.2);
  assert.equal(r.kb.config.zoomMax, 1.95);
  assert.equal(r.kb.config.durationMs, 5600);
});

test('switching without a value does not write or invoke Push', () => {
  for (const args of [{}, { value: '  ' }]) {
    const r = probe({ switching: true, globals: { collection: 'Tokyo #' }, args });
    assert.equal(r.result, 'failed');
    assert.equal(r.action, '');
    assert.equal(r.selection, '');
    assert.equal(r.message, null);
    assert.match(r.warnings, /value/);
  }
});

test('literal plus, spaces and percent sequences select different images on mapped HTTP', async () => {
  const list = ['album 2026', 'album+2026', 'album%202026', '100%', 'album%2B2026', 'Café+☀ #'];
  for (const name of list) await writeFile(join(media, 'sample', name + '.png'), name);
  const urls = probe().kb.manifests.sample;
  const names = urls.map(url => mappedSegment(url.split('/').at(-1)));
  for (const name of list) assert.ok(names.includes(name + '.png'), name);
  assert.equal(names.length, new Set(names).size);
});

test('Node and Push agree on links, UTF-8 names, fallback and zoom on the same tree', async t => {
  const real = join(dir, 'target');
  const link = join(media, 'linked');
  const dead = join(media, 'broken');
  await mkdir(real);
  await writeFile(join(real, 'second + #.png'), 'fixture');
  await symlink(real, link, 'junction');
  t.after(() => unlink(link));
  await symlink(join(dir, 'absent'), dead, 'junction');
  t.after(() => unlink(dead));

  const { scanner, selectCollection } = await import('../src/collections.js');
  const { playback } = await import('../src/settings.js');
  const scan = scanner(() => {});
  const node = await scan(media);
  const { kb, warnings } = probe({ globals: { collection: 'empty', zoomMin: '1.8' } });
  assert.deepEqual(kb.collections, node.collections);
  assert.deepEqual(kb.config, playback({ collection: selectCollection('empty', node), zoomMin: 1.8 }));
  const names = url => new URL(url, base).pathname.split('/').slice(-2)
    .map(url.startsWith(base) ? mappedSegment : decodeURIComponent).join('/');
  for (const key of node.collections) {
    assert.deepEqual(kb.manifests[key].map(names), node.manifests[key].map(names));
  }
  assert.match(warnings, /broken/i);
});

test('an empty sample uses the first playable folder, then handles all empty and a missing root', async () => {
  await rename(join(media, 'sample'), join(dir, 'sample'));
  await mkdir(join(media, 'sample'));
  assert.equal(probe().kb.config.collection, 'Tokyo #');
  await rename(join(media, 'Tokyo #'), join(dir, 'Tokyo #'));
  const empty = probe();
  assert.equal(empty.kb.config.collection, '');
  assert.match(empty.warnings, /no playable/i);
  await rename(media, join(dir, 'moved'));
  const r = probe();
  assert.equal(r.result, 'failed');
  assert.ok(r.warnings.includes(media));
  assert.equal(r.message.type, 'kenburns:error');
  assert.ok(!r.message.message.includes(dir));
  assert.doesNotMatch(r.message.message, /[a-z]:|\\|Exception/i);
});
