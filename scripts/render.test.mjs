import assert from 'node:assert/strict';
import test from 'node:test';
import { browserLab, openPage, painted, starts } from './browser.mjs';
import { eventually, fixture, startServer } from './test-lib.mjs';
import { mockBot } from './mock-sb-server.mjs';

test('Node presents sequential images, then applies a change from the actual panel', async t => {
  const server = await startServer(t, await fixture(t, { order: 'sequential', durationMs: 2000, transitionMs: 200 }));
  const lab = await browserLab(t, [server.port]);
  const source = await openPage(lab, server.http + '/kenburns-slideshow.html');
  await painted(source);
  await source.waitForFunction(() => window.slideStarts.some(s => s.file === '02-violet.jpg'));
  const slides = await starts(source, 2);
  assert.equal(slides[0].file, '01-slate.jpg');
  assert.ok(slides.every(s => s.decoded));
  const client = await openPage(lab, server.http + '/control.html');
  await client.waitForSelector('#dot.on');
  await client.locator('#duration').focus();
  await client.keyboard.press('End');
  assert.equal(await client.inputValue('#duration'), '30');
  await client.click('#apply');
  await source.waitForFunction(() => window.slideStarts.at(-1)?.duration >= 30000);
  await painted(source);
});

test('a mapped overlay subscribes, requests a push and decodes the returned media', async t => {
  const bot = await mockBot(t, await fixture(t));
  const lab = await browserLab(t, [bot.port], { endpoint: bot.endpoint });
  const page = await openPage(lab, bot.overlay);
  await painted(page);
  assert.deepEqual(bot.requests.map(r => r.request), ['Subscribe', 'DoAction']);
  assert.deepEqual(bot.requests[1].args, { reason: 'overlay-connect' });
  assert.equal((await starts(page, 1))[0].file, '01-slate.jpg');
  assert.deepEqual(lab.sockets, [bot.endpoint]);
});

test('test guard catches unintended HTTP and socket requests, including subframes', async t => {
  const bot = await mockBot(t, await fixture(t));
  const lab = await browserLab(t, [bot.port], { endpoint: bot.endpoint });
  const page = await openPage(lab, bot.overlay);
  await painted(page);
  await page.evaluate(() => {
    const frame = document.createElement('iframe');
    frame.srcdoc = '<script>new WebSocket("ws://outside.invalid/")</script>';
    document.body.append(frame);
    fetch('http://outside.invalid/').catch(() => {});
  });
  await eventually(() => lab.violations.length >= 2);
  assert.deepEqual(lab.violations.splice(0).sort(), ['http://outside.invalid', 'ws://outside.invalid']);
});
