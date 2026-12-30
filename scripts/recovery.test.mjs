import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { browserLab, openPage, painted, starts } from './browser.mjs';
import { fixture, samples, startServer } from './test-lib.mjs';
import { mockBot } from './mock-sb-server.mjs';

async function mapped(t, query = '') {
  const dir = await fixture(t);
  const bot = await mockBot(t, dir);
  bot.state.action = 'receipt-only';
  const lab = await browserLab(t, [bot.port], { endpoint: bot.endpoint });
  // Establish the transport timers before controlling the image retry clock.
  const receipt = lab.context.waitForEvent('console', { predicate: msg => msg.text().includes('Push queued.') });
  const page = await openPage(lab, bot.overlay + '&sbdebug=1' + query.replace('?', '&'));
  await receipt;
  const warnings = [];
  page.on('console', msg => { if (msg.type() === 'warning') warnings.push(msg.text()); });
  const kb = bot.payload().kenburns;
  return { dir, bot, page, warnings, kb, list: kb.manifests.sample };
}

const update = (page, kenburns) => page.evaluate(kenburns => {
  window.dispatchEvent(new CustomEvent('svc:message', { detail: { type: 'kenburns:update', kenburns } }));
}, kenburns);
const hint = page => page.locator('#hint');

test('empty defaults, unknown URL pins and inherited names use a playable fallback', async t => {
  const { page, warnings, kb, list } = await mapped(t, '?collection=constructor');
  await update(page, { ...kb, config: { ...kb.config, collection: 'empty' },
    manifests: { empty: [], first: [list[1]], sample: [list[2]] } });
  await painted(page);
  assert.equal((await starts(page, 1))[0].file, samples[2]);
  assert.ok(warnings.some(w => w.includes('pin')));
  assert.ok(warnings.some(w => w.includes('default')));
  assert.equal(await hint(page).isVisible(), false);
  await update(page, { ...kb, manifests: { sample: [], z: [list[2]], a: [list[0]] } });
  assert.equal((await starts(page, 2))[1].file, samples[0]);
  await update(page, { ...kb, manifests: { sample: [list[0]], constructor: [list[1]] } });
  assert.equal((await starts(page, 3))[2].file, samples[1]);
});

test('bad snapshots leave a good playlist running and URLs stay on the intended server', async t => {
  const { page, kb, list } = await mapped(t);
  await update(page, { ...kb, manifests: { sample: [
    'https://outside.invalid/blocked.jpg', 'data:text/plain,bad', 'file:///unavailable',
    123, null, list[0], list[1],
  ] } });
  await painted(page);
  await update(page, { ...kb, manifests: { sample: 'wrong type' } });
  await update(page, { ...kb, manifests: { sample: ['https://outside.invalid/blocked.jpg'] } });
  await update(page, { ...kb, config: { durationMs: null, order: 'bad' } });
  await page.evaluate(kenburns => {
    kenburns.config.zoomMin = Infinity;
    window.dispatchEvent(new CustomEvent('svc:message', { detail: { type: 'sync', kenburns } }));
  }, kb);
  const run = await starts(page, 2, 6000);
  assert.deepEqual(run.slice(0, 2).map(s => s.file), samples.slice(0, 2));
  assert.equal(await hint(page).isVisible(), false);
});

test('finite settings stay within range and a partial zoom pair remains ordered', async t => {
  const { page, kb } = await mapped(t);
  await update(page, { ...kb, config: { ...kb.config, durationMs: -5, transitionMs: 9999, zoomMin: 1.8 } });
  const run = await starts(page, 1);
  assert.equal(run[0].duration, 12000);
  const transforms = await page.evaluate(() => document.querySelector('.visible img')
    .getAnimations()[0].effect.getKeyframes().map(f => f.transform));
  assert.ok(transforms.every(value => value.includes('scale(1.8')));
});

test('a cold error is safe, recovery hides it and later errors preserve the picture', async t => {
  const { page, kb } = await mapped(t);
  const report = () => page.evaluate(() => {
    const detail = { type: 'kenburns:error', message: 'C:\\private\\folder - raw exception' };
    window.dispatchEvent(new CustomEvent('svc:message', { detail }));
  });
  await report();
  assert.equal(await hint(page).isVisible(), true);
  assert.doesNotMatch(await hint(page).textContent(), /private|exception/);
  await update(page, { ...kb, manifests: { sample: [] } });
  assert.match(await hint(page).textContent(), /no playable/i);
  await update(page, kb);
  await painted(page);
  await report();
  await update(page, { ...kb, manifests: { sample: [] } });
  assert.equal(await hint(page).isVisible(), false);
  assert.ok(await page.locator('.visible img').evaluate(img => img.naturalWidth > 0));
});

test('bad mappings and undecodable bytes retry by pass, cap at 30 s and recover', async t => {
  const { dir, page, kb, list, warnings } = await mapped(t);
  const attempts = [];
  let fixed = false;
  const content = await readFile(join(dir.media, 'sample', samples[1]));
  await page.route(list[0], route => {
    attempts.push(0);
    return route.fulfill({ status: 404, body: '' });
  });
  await page.route(list[1], route => {
    attempts.push(1);
    return route.fulfill({ contentType: 'image/jpeg', body: fixed ? content : Buffer.from('broken') });
  });
  // Run retries on demand. Neither a failed decode nor a cached 404 is a slide.
  await page.evaluate(() => {
    window.waits = [];
    const schedule = window.setTimeout;
    window.setTimeout = (fn, ms, ...args) => {
      if (ms >= 2000 && ms <= 30000) {
        window.waits.push({ ms, run: () => fn(...args) });
        return 0;
      }
      return schedule(fn, ms, ...args);
    };
  });
  await update(page, { ...kb, manifests: { sample: list.slice(0, 2) } });
  for (const [i, delay] of [2000, 4000, 8000, 16000, 30000, 30000].entries()) {
    await page.waitForFunction(() => window.waits.length > 0, null, { timeout: 3000 });
    assert.equal(await page.evaluate(() => window.waits[0].ms), delay);
    assert.deepEqual(attempts.slice(i * 2), [0, 1]);
    assert.equal(await page.evaluate(() => window.slideStarts.length), 0);
    assert.ok(await hint(page).isVisible());
    if (i === 5) fixed = true;
    await page.evaluate(() => window.waits.shift().run());
  }
  await painted(page);
  assert.equal((await starts(page, 1))[0].file, samples[1]);
  assert.ok(warnings.some(line => /mapping/i.test(line)));
  assert.equal(await hint(page).isVisible(), false);
});

test('a repeated relative URL reuses a decoded layer and all four edges fill the viewport', async t => {
  const dir = await fixture(t, { durationMs: 2000, transitionMs: 200, order: 'sequential' });
  const svc = await startServer(t, dir);
  const lab = await browserLab(t, [svc.port]);
  const page = await openPage(lab, svc.http + '/kenburns-slideshow.html');
  await painted(page);
  await page.evaluate(() => {
    window.assignments = [];
    const descriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
    Object.defineProperty(HTMLImageElement.prototype, 'src', { ...descriptor, set(value) {
      window.assignments.push(value);
      descriptor.set.call(this, value);
    } });
  });
  const file = '/media/sample/' + samples[1];
  await update(page, { config: { collection: 'sample' }, manifests: { sample: [file] } });
  const run = await starts(page, 4);
  assert.deepEqual(run.slice(1, 4).map(s => s.decoded), [true, true, true]);
  assert.equal(await page.evaluate(() => window.assignments.length), 2);
  const geometry = await page.evaluate(() => {
    const elements = ['#stage', '.kb-layer', '.kb-layer img', '#hint'];
    return elements.map(sel => {
      const style = getComputedStyle(document.querySelector(sel));
      return [style.top, style.right, style.bottom, style.left];
    });
  });
  assert.ok(geometry.flat().every(value => value === '0px'));
  assert.doesNotMatch(await readFile(new URL('../overlay/kenburns-slideshow.html', import.meta.url), 'utf8'), /\binset\s*:/);
});
