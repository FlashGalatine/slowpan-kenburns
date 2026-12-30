import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, mkdir, writeFile } from 'node:fs/promises';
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
  const message = JSON.parse(raw);
  return { result, action, selection, warnings, message, kb: message.kenburns };
}

test('Push returns ordered image files and UTF-8 encoded media paths', () => {
  const { result, message, kb, warnings } = probe();
  assert.equal(result, 'ok');
  assert.equal(message.type, 'kenburns:update');
  assert.equal(warnings, '');
  assert.equal(kb.config.collection, 'sample');
  assert.deepEqual(kb.collections, ['Tokyo #', 'empty', 'sample']);
  assert.deepEqual(kb.manifests.sample.map(url => decodeURIComponent(url.split('/').at(-1))),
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
