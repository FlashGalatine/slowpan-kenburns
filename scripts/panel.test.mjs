import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { browserLab, openPage } from './browser.mjs';
import { eventually, fixture, startServer, ROOT, samples } from './test-lib.mjs';
import { mockBot } from './mock-sb-server.mjs';

async function panels(t, { intercept = false } = {}) {
  const dir = await fixture(t);
  const folder = join(dir.media, 'Test #2');
  await mkdir(folder);
  await copyFile(join(dir.media, 'sample', samples[1]), join(folder, samples[1]));
  const server = await startServer(t, dir);
  const sent = [];
  const lab = await browserLab(t, [server.port], {
    intercept(client, backend) {
      client.onMessage(raw => {
        const msg = JSON.parse(raw);
        sent.push({ client, msg });
        if (!intercept) backend.send(raw);
      });
    },
  });
  async function open() {
    const page = await openPage(lab, server.http + '/control.html');
    await page.waitForSelector('#dot.on');
    await page.waitForFunction(() => document.querySelector('#collection').value === 'sample');
    return page;
  }
  return { open, dir, server, sent };
}

async function slider(page, id, value) {
  await page.locator('#' + id).evaluate((input, value) => {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}
const status = (page, text) => page.waitForFunction(text =>
  document.querySelector('#feedback')?.textContent.toLowerCase().includes(text), text, { timeout: 4000 });

test('a second operator keeps the first selection and 13 s Hold while changing order', async t => {
  const { dir, open, sent } = await panels(t);
  const [a, b] = await Promise.all([open(), open()]);
  await b.click('[data-order="sequential"]');
  await a.selectOption('#collection', 'Test #2');
  await slider(a, 'duration', 13);
  await a.click('#apply');
  await status(a, 'applied');
  await b.waitForFunction(() => document.querySelector('#duration').value === '13');
  assert.equal(await b.inputValue('#collection'), 'Test #2');
  assert.equal(await b.locator('#order .active').textContent(), 'Sequential');
  await b.click('#apply');
  await status(b, 'applied');
  const saved = JSON.parse(await readFile(dir.config, 'utf8'));
  assert.equal(saved.collection, 'Test #2');
  assert.equal(saved.durationMs, 13000);
  assert.equal(saved.order, 'sequential');
  assert.deepEqual(sent.map(s => s.msg.config), [{ collection: 'Test #2', durationMs: 13000 }, { order: 'sequential' }]);
  await a.click('#rescan');
  await status(a, 'rescanned');
});

test('Escape reverts the focused setting and zoom is sent as a pair', async t => {
  const { open, sent } = await panels(t);
  const page = await open();
  await slider(page, 'duration', 13);
  await slider(page, 'zoomMin', 1.8);
  await page.focus('#duration');
  await page.keyboard.press('Escape');
  assert.equal(await page.inputValue('#duration'), '8');
  assert.equal(await page.inputValue('#zoomMax'), '1.8');
  await page.click('#apply');
  await status(page, 'applied');
  assert.deepEqual(sent[0].msg.config, { zoomMin: 1.8, zoomMax: 1.8 });
  await page.click('[data-order="sequential"]');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#order .active').textContent(), 'Random');
  assert.ok(await page.isDisabled('#apply'));
});

test('failed saves retain edits and going offline disables Apply and Rescan', async t => {
  const { dir, server, open } = await panels(t);
  const page = await open();
  const valid = await readFile(dir.config, 'utf8');
  await writeFile(dir.config, '{');
  await slider(page, 'duration', 13);
  await page.click('#apply');
  await status(page, 'config');
  assert.equal(await readFile(dir.config, 'utf8'), '{');
  assert.equal(await page.inputValue('#duration'), '13');
  assert.ok(await page.isEnabled('#apply'));
  await writeFile(dir.config, valid);
  await page.click('#apply');
  await status(page, 'applied');
  assert.equal(JSON.parse(await readFile(dir.config, 'utf8')).durationMs, 13000);
  await server.stop();
  await page.waitForFunction(() => !document.querySelector('#dot.on'));
  await slider(page, 'duration', 12);
  assert.ok(await page.isDisabled('#apply'));
  assert.ok(await page.isDisabled('#rescan'));
  assert.match(await page.textContent('#statusText'), /offline/i);
});

test('late, wrong and stale results cannot confirm a newer edit or clear unsaved work', async t => {
  const { open, sent } = await panels(t, { intercept: true });
  const page = await open();
  const result = (n, extra) => {
    const { client, msg } = sent[n];
    client.send(JSON.stringify({ type: msg.type + ':result', id: msg.id, ok: true, ...extra }));
  };
  await page.click('#rescan');
  await eventually(() => sent.length === 1);
  assert.ok(sent[0].msg.id);
  result(0, { id: 'unrelated' });
  result(0, { type: 'setConfig:result' });
  await status(page, 'no confirmation');
  assert.ok(await page.isEnabled('#rescan'));
  await slider(page, 'duration', 13);
  await page.click('#apply');
  await eventually(() => sent.length === 2);
  assert.notEqual(sent[0].msg.id, sent[1].msg.id);
  result(0);
  assert.ok(await page.isDisabled('#apply'));
  assert.ok(await page.isDisabled('#rescan'));
  await slider(page, 'duration', 15);
  result(1);
  await status(page, 'applied');
  assert.equal(await page.inputValue('#duration'), '15');
  await page.click('#apply');
  await eventually(() => sent.length === 3);
  assert.deepEqual(sent[2].msg.config, { durationMs: 15000 });
  result(2, { ok: false, reason: 'Could not save configuration. Check the file and retry.' });
  await status(page, 'could not save');
  assert.equal(await page.inputValue('#duration'), '15');
  assert.ok(await page.isEnabled('#apply'));
  await page.click('#apply');
  await status(page, 'no confirmation');
  result(3);
  await delay(100);
  assert.doesNotMatch(await page.textContent('#feedback'), /applied/i);
});

test('copy confirms each URL only after success and leaves manual text on failure', async t => {
  const { open, server } = await panels(t);
  const page = await open();
  await page.selectOption('#collection', 'Test #2');
  const base = server.http + '/kenburns-slideshow.html';
  for (const [id, expected] of [['urlBase', base], ['urlColl', base + '?collection=Test%20%232']]) {
    const button = page.locator('[data-copy="' + id + '"]');
    for (const mode of ['denied', 'unavailable', 'success']) {
      await page.evaluate(mode => {
        window.copied = null;
        const value = mode === 'unavailable' ? undefined : { writeText: async text => {
          if (mode === 'denied') throw new Error('denied');
          window.copied = text;
        } };
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value });
      }, mode);
      await button.click();
      const success = mode === 'success';
      assert.equal(await page.evaluate(() => window.copied), success ? expected : null);
      assert.equal((await button.textContent()) === 'Copied', success);
      assert.equal(await page.textContent('#' + id), expected);
      if (!success) {
        assert.match(await page.textContent('#copyStatus'), /manually/i);
        assert.equal(await page.evaluate(() => getSelection().toString()), expected);
      }
    }
  }
});

test('mapped, local and unrelated root panels never open a preview or socket', async t => {
  const bot = await mockBot(t, await fixture(t));
  const local = pathToFileURL(join(ROOT, 'overlay', 'control.html')).href;
  const lab = await browserLab(t, [bot.port], { endpoint: bot.endpoint, localPage: local });
  const unrelated = bot.http + '/control.html';
  await lab.context.route(unrelated, route => route.fulfill({ contentType: 'text/html', path: join(ROOT, 'overlay', 'control.html') }));
  for (const url of [bot.http + '/slowpan-overlay/control.html', local, unrelated]) {
    const page = await openPage(lab, url);
    await page.waitForFunction(() => /bundled server/i.test(document.querySelector('#statusText').textContent), null,
      { timeout: 3500 });
    assert.ok(await page.isDisabled('#apply'));
    assert.ok(await page.isDisabled('#rescan'));
    assert.equal(await page.getAttribute('#preview', 'src'), null);
    assert.deepEqual(lab.sockets, []);
    assert.deepEqual(bot.requests, []);
    await page.close();
  }
});
