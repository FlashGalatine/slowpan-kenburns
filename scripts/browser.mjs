import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { cleanup, LOOPBACK } from './test-lib.mjs';

function launchOptions() {
  const selected = process.env.SLOWPAN_BROWSER;
  if (selected === 'msedge' || selected === 'chrome') return { channel: selected };
  if (selected) return { executablePath: selected };
  if (process.platform === 'win32') {
    for (const [channel, file] of [
      ['msedge', 'Microsoft/Edge/Application/msedge.exe'],
      ['chrome', 'Google/Chrome/Application/chrome.exe'],
    ]) {
      if ([process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]
        .some(root => root && existsSync(root + '/' + file))) return { channel };
    }
  }
  return {};
}

// Register both guards before any page or frame can load the transport.
export async function browserLab(t, ports, { endpoint, allowMissing = false, intercept, localPage } = {}) {
  assert.ok(ports.length && ports.every(p => Number.isInteger(p) && p > 10000 && p <= 65535));
  const allowed = new Set(ports.map(p => LOOPBACK + ':' + p));
  let chromium;
  try {
    ({ chromium } = await import('playwright-core'));
  } catch (err) {
    if (allowMissing && err.code === 'ERR_MODULE_NOT_FOUND' &&
        err.message.includes("Cannot find package 'playwright-core'")) return null;
    throw err;
  }
  const browser = await chromium.launch({ headless: true, ...launchOptions() });
  cleanup(t, () => browser.close());
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 960, height: 540 } });
  context.setDefaultTimeout(8000);
  const violations = [];
  const errors = [];
  const sockets = [];
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.protocol === 'file:' && url.href === localPage) return route.continue();
    if (url.protocol === 'http:' && allowed.has(url.host)) return route.continue();
    violations.push(url.origin);
    return route.abort();
  });
  await context.routeWebSocket(/.*/, socket => {
    const url = new URL(socket.url());
    if (url.protocol === 'ws:' && allowed.has(url.host)) {
      sockets.push(url.href);
      const server = socket.connectToServer();
      if (intercept) intercept(socket, server);
    } else {
      violations.push(url.origin);
      return socket.close();
    }
  });
  context.on('page', page => page.on('pageerror', err => errors.push(err.message)));
  await context.addInitScript(endpoint => {
    if (endpoint) window.__SB_WS_URL = endpoint;
    window.slideStarts = [];
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (frames, timing) {
      if (this.matches('.kb-layer img')) {
        window.slideStarts.push({
          file: new URL(this.src).pathname.split('/').pop(), layer: this.parentElement.id,
          time: performance.now(), duration: timing.duration, decoded: this.naturalWidth > 0,
          opacity: Number(getComputedStyle(this.parentElement).opacity),
        });
      }
      const animation = animate.call(this, frames, timing);
      if (this.matches('.kb-layer.visible')) {
        const slide = window.slideStarts.at(-1);
        animation.finished.then(() => {
          slide.full = { time: performance.now(), opacity: Number(getComputedStyle(this).opacity) };
        }, () => { /* Profile mismatch cancelled the fade. */ });
      }
      return animation;
    };
  }, endpoint);
  cleanup(t, async () => {
    await context.close();
    assert.deepEqual(violations, [], 'Browser attempted a request outside the test endpoints');
    assert.deepEqual(errors, [], 'Uncaught page errors');
  });
  return { context, sockets, violations, version: browser.version() };
}

export async function openPage(lab, url) {
  const page = await lab.context.newPage();
  const response = await page.goto(url);
  assert.equal(response.status(), 200);
  return page;
}

export async function starts(page, count, timeout = 10000) {
  await page.waitForFunction(count => window.slideStarts.length >= count, count, { timeout });
  return page.evaluate(() => window.slideStarts);
}

export async function painted(page) {
  await page.waitForFunction(() => {
    const layer = document.querySelector('.kb-layer.visible');
    const image = layer?.querySelector('img');
    return image?.complete && image.naturalWidth > 0 && Number(getComputedStyle(layer).opacity) >= 0.99;
  });
}
