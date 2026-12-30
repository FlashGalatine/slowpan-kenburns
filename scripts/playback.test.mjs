import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { browserLab, openPage, painted, starts } from './browser.mjs';
import { connect, eventually, fixture, samples, startServer } from './test-lib.mjs';
import { mockBot } from './mock-sb-server.mjs';

const fast = { order: 'sequential', durationMs: 2000, transitionMs: 200 };
const sampleUrls = samples.map(name => '/media/sample/' + name);
const files = slides => slides.map(slide => slide.file);
const state = (page, config, urls = sampleUrls) => page.evaluate(({ config, urls }) => {
  window.dispatchEvent(new CustomEvent('svc:message', { detail: {
    type: 'kenburns:update', kenburns: {
      config: { collection: 'sample', ...config },
      collections: ['sample'], manifests: { sample: urls },
    },
  } }));
}, { config, urls });

async function local(t, options = fast) {
  const dir = await fixture(t, options);
  const server = await startServer(t, dir);
  const lab = await browserLab(t, [server.port]);
  const url = server.http + '/kenburns-slideshow.html';
  return { lab, dir, server, url };
}

test('rescan, duplicate sync, timing edits and another folder preserve the pinned sequence', async t => {
  const { lab, dir, server, url } = await local(t);
  const peer = await connect(t, server.socket);
  const sync = await peer.next('sync');
  const page = await openPage(lab, url + '?collection=sample');
  await starts(page, 2);
  peer.send({ type: 'rescan', id: 'refresh' });
  assert.ok((await peer.next('rescan:result')).ok);
  await page.evaluate(detail => window.dispatchEvent(new CustomEvent('svc:message', { detail })), sync);
  await mkdir(join(dir.media, 'unrelated'));
  await peer.next('kenburns:update');
  peer.send({ type: 'setConfig', id: 'timing', config: { durationMs: 3200, transitionMs: 700, zoomMin: 1.8 } });
  assert.ok((await peer.next('setConfig:result')).ok);
  const slides = await starts(page, 3);
  assert.deepEqual(files(slides), samples.slice(0, 3));
  assert.equal(slides[2].duration, 4600);
  const zoom = await page.evaluate(() => {
    const motion = document.querySelector('.visible img').getAnimations()[0];
    return motion.effect.getKeyframes().map(f => f.transform);
  });
  assert.ok(zoom.every(value => value.includes('scale(1.8')));
  await page.waitForFunction(when => performance.now() >= when, slides[2].time + 400);
  const outgoing = await page.evaluate(() => {
    const layer = document.querySelector('.kb-layer:not(.visible)');
    const motion = layer.querySelector('img').getAnimations()[0];
    return { fading: Number(getComputedStyle(layer).opacity) > 0, moving: motion.playState === 'running' };
  });
  assert.deepEqual(outgoing, { fading: true, moving: true });
});

test('another Streamer.bot source and a reconnect do not restart the first source', async t => {
  const bot = await mockBot(t, await fixture(t));
  const lab = await browserLab(t, [bot.port], { endpoint: bot.endpoint });
  const first = await openPage(lab, bot.overlay);
  await starts(first, 2);
  const second = await openPage(lab, bot.overlay);
  await painted(second);
  assert.deepEqual(files((await starts(first, 3)).slice(0, 3)), samples.slice(0, 3));
  await second.close();
  await starts(first, 5);
  bot.disconnect();
  await eventually(() => bot.requests.filter(r => r.request === 'DoAction').length >= 3, 7500);
  assert.deepEqual(files((await starts(first, 6)).slice(3, 6)), samples.slice(0, 3));
});

test('one and two image sequences decode for at least three starts', async t => {
  const { lab, url } = await local(t);
  await Promise.all([1, 2].map(async count => {
    const page = await openPage(lab, url);
    await painted(page);
    await state(page, fast, sampleUrls.slice(0, count));
    const run = (await starts(page, 4)).slice(1, 4);
    assert.deepEqual(files(run), [samples[0], samples[1 % count], samples[0]]);
    assert.ok(run.every(slide => slide.decoded && slide.opacity === 0));
  }));
});

test('two-image random playlists avoid immediate repeats over 200 wraps', async t => {
  const { lab, url } = await local(t);
  const page = await openPage(lab, url);
  await painted(page);
  // Only this test accelerates the hold and fades. Use the real shuffle and decoder.
  await page.evaluate(() => {
    const schedule = window.setTimeout;
    window.setTimeout = (fn, ms, ...args) => schedule(fn, ms === 2000 ? 1 : ms, ...args);
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...args) {
      const tween = animate.apply(this, args);
      if (this.matches('.kb-layer')) tween.finish();
      return tween;
    };
  });
  await state(page, { ...fast, order: 'random' }, sampleUrls.slice(0, 2));
  const list = files((await starts(page, 403, 22000)).slice(1));
  assert.ok(list.slice(1).every((name, i) => name !== list[i]));
});

test('long fades and defaults have a full hold, continuous motion and zero-opacity reuse', async t => {
  const { lab, url } = await local(t, { ...fast, durationMs: 8000, transitionMs: 1500 });
  await Promise.all([[2000, 5000], [3000, 4000], [8000, 1500]].map(async ([hold, fade]) => {
    const page = await openPage(lab, url);
    await starts(page, 1);
    const offset = hold === 8000 ? 0 : 1;
    if (offset) await state(page, { ...fast, durationMs: hold, transitionMs: fade }, sampleUrls.slice(1));
    const initial = (await starts(page, offset + 1))[offset];
    assert.equal(initial.duration, hold + 2 * fade);
    await page.waitForFunction(i => window.slideStarts[i].full, offset, { timeout: 10000 });
    const full = await page.evaluate(i => window.slideStarts[i].full, offset);
    assert.equal(full.opacity, 1);
    assert.ok(full.time - initial.time >= fade - 25);
    const snapshot = () => page.evaluate(() => {
      const layer = document.querySelector('.kb-layer.visible');
      const motion = layer.querySelector('img').getAnimations()[0];
      return { opacity: Number(getComputedStyle(layer).opacity), moving: motion.playState === 'running' };
    });
    assert.deepEqual(await snapshot(), { opacity: 1, moving: true });
    await page.waitForFunction(end => performance.now() >= end, full.time + hold - 200, { timeout: 11000 });
    assert.deepEqual(await snapshot(), { opacity: 1, moving: true });
    const slides = (await starts(page, offset + 3, 16000)).slice(offset, offset + 3);
    for (const [i, slide] of slides.entries()) {
      assert.equal(slide.opacity, 0, 'layer reused during its outgoing fade');
      assert.equal(slide.duration, hold + 2 * fade);
      if (i) {
        const gap = slide.time - slides[i - 1].time;
        assert.equal(slides[i - 1].full.opacity, 1);
        assert.ok(slide.time - slides[i - 1].full.time >= hold - 25, 'shortened full-opacity hold');
        assert.ok(gap >= hold + fade - 25 && gap < hold + fade + 900, 'unexpected cadence ' + gap);
      }
    }
  }));
});

test('switching 250 ms into a crossfade waits for a hidden layer before replacement', async t => {
  const { lab, url } = await local(t, { ...fast, transitionMs: 1500 });
  const page = await openPage(lab, url);
  const second = (await starts(page, 2))[1];
  await page.waitForFunction(when => performance.now() >= when, second.time + 250);
  const during = await page.evaluate(() => Array.from(document.querySelectorAll('.kb-layer'),
    layer => Number(getComputedStyle(layer).opacity)));
  assert.ok(during.every(value => value > 0 && value < 1));
  await state(page, fast, sampleUrls.slice(4));
  const third = (await starts(page, 3))[2];
  assert.equal(third.file, samples[4]);
  assert.equal(third.opacity, 0);
  assert.ok(third.time - second.time >= 1475);
});

test('extreme pan endpoints and intermediate frames cover portrait and landscape stages', async t => {
  const { lab, url } = await local(t);
  const page = await lab.context.newPage();
  // Served only on this fixture's loopback path. Exercise both object-fit crops.
  await page.route(url.split('/kenburns')[0] + '/media/sample/portrait.png', route =>
    route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="360" height="800"><rect width="100%" height="100%" fill="red"/></svg>' }));
  await page.goto(url);
  await painted(page);
  const sizes = [{ width: 1920, height: 1080 }, { width: 540, height: 960 }];
  let count = 1;
  for (const size of sizes) {
    await page.setViewportSize(size);
    for (const portrait of [false, true]) {
      for (const max of [1.25, 2.5]) {
        await page.evaluate(() => {
          const sequence = [1 - Number.EPSILON, .15, 0, 1, 1, 0];
          Math.random = () => sequence.shift() ?? 0;
        });
        const file = portrait ? '/media/sample/portrait.png' : sampleUrls[0];
        await state(page, { ...fast, durationMs: 30000, zoomMin: max === 1.25 ? 1 : 2, zoomMax: max },
          [file, sampleUrls[max === 1.25 ? 2 : 3]]);
        await starts(page, ++count);
        const result = await page.evaluate(() => {
          const img = document.querySelector('.visible img');
          const animation = img.getAnimations()[0];
          animation.pause();
          const gaps = [];
          for (let i = 0; i <= 20; i++) {
            animation.currentTime = animation.effect.getTiming().duration * i / 20;
            const b = img.getBoundingClientRect();
            gaps.push(b.top, b.left, innerWidth - b.right, innerHeight - b.bottom);
          }
          return { portrait: img.naturalHeight > img.naturalWidth,
            crop: getComputedStyle(img).objectFit, gap: Math.max(...gaps) };
        });
        assert.equal(result.portrait, portrait);
        assert.equal(result.crop, 'cover');
        assert.ok(result.gap < 0.01, 'uncovered pixels ' + result.gap);
      }
    }
  }
});
