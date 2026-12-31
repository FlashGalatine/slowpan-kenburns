// Controlled WebSockets exercise default and reserved ports without a network connection.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { browserLab, openPage, painted, starts } from './browser.mjs';
import { fixture, eventually, samples } from './test-lib.mjs';
import { mockBot } from './mock-sb-server.mjs';

const scripts = {};
for (const file of ['panel-client-sb.js', 'panel-core.js']) {
  scripts[file] = await readFile(new URL('../overlay/' + file, import.meta.url), 'utf8');
}

function simulated({ search = '?sbinstance=Studio', globals = {}, random = .5, node = false } = {}) {
  const sockets = [], messages = [], warnings = [], timers = new Map();
  let id = 0;
  const window = {
    ...globals,
    dispatchEvent: e => { messages.push(e); },
    addEventListener() {}, removeEventListener() {},
  };
  class Socket {
    static OPEN = 1;
    constructor(url) { this.url = String(url); sockets.push(this); this.sent = []; this.readyState = 0; }
    send(bytes) { assert.equal(this.readyState, 1); this.sent.push(JSON.parse(bytes)); }
    open() { this.readyState = 1; this.onopen?.({}); return this; }
    receive(data) { this.onmessage?.({ data: JSON.stringify(data) }); }
    hello(name = 'Studio') { this.receive({ request: 'Hello', info: { name, instanceId: 'clone' } }); }
    close() { if (this.readyState !== 3) { this.readyState = 3; this.onclose?.({}); } }
  }
  const location = { protocol: 'http:', host: '127.0.0.1:17090', search };
  runInNewContext(scripts[node ? 'panel-core.js' : 'panel-client-sb.js'], {
    window, location, URL, URLSearchParams, WebSocket: Socket,
    document: { readyState: 'complete', querySelector: () => ({ classList: { toggle() {} } }) },
    CustomEvent: class { constructor(type, { detail }) { this.type = type; this.detail = detail; } },
    Math: Object.assign(Object.create(Math), { random: () => random }),
    console: { warn: (...args) => warnings.push(args.join(' ')), log() {}, error: (...args) => warnings.push(args.join(' ')) },
    setTimeout(fn, ms) { timers.set(++id, { fn, ms }); return id; },
    clearTimeout(key) { timers.delete(key); },
  }, { timeout: 1500 });
  function tick() {
    const first = [...timers].sort(([, a], [, b]) => a.ms - b.ms)[0];
    assert.ok(first, 'expected a timer');
    timers.delete(first[0]);
    first[1].fn();
  }
  return { sockets, messages, warnings, timers, tick };
}

test('port bounds and exact configured action and instance are enforced before connecting', () => {
  for (const [query, port] of [['', 8080], ['&sbport=1', 1], ['&sbport=65535', 65535]]) {
    const lab = simulated({ search: '?sbinstance=Studio' + query });
    assert.equal(lab.sockets[0].url, 'ws://127.0.0.1:' + port + '/');
  }
  for (const input of ['', '0', '65536', 'abc', '8.5', '-1', '8e3', '8080/path', '8080&sbport=9999']) {
    assert.equal(simulated({ search: '?sbinstance=Studio&sbport=' + input }).sockets.length, 0, input);
  }
  for (const search of ['', '?sbinstance=', '?sbinstance=A&sbinstance=B', '?sbinstance=Studio&sbaction=Unrelated']) {
    assert.equal(simulated({ search }).sockets.length, 0, search);
  }
  assert.equal(simulated({ globals: { __SB_WS_URL: 'ws://outside.invalid/' } }).sockets.length, 0);
  assert.equal(simulated({ globals: { __SB_INSTANCE: 'Other' } }).sockets.length, 0);
  const local = simulated({
    search: '?sbaction=Studio%20Show',
    globals: { __SB_WS_URL: 'ws://127.0.0.1:24444/', __SB_INSTANCE: 'Studio', __SB_SYNC_ACTION: 'Studio Show' },
  });
  const socket = local.sockets[0].open();
  assert.equal(socket.url, 'ws://127.0.0.1:24444/');
  assert.equal(socket.sent.length, 0);
  socket.hello();
  socket.receive({ status: 'ok', id: socket.sent[0].id });
  assert.deepEqual(socket.sent[1].action, { name: 'Studio Show' });
});

test('missing or mismatched identity, an auth challenge and a failed subscription never fire an action', () => {
  for (const info of [{}, { name: 'Other', instanceId: 'clone' }, { name: 'Studio' }]) {
    const lab = simulated();
    const s = lab.sockets[0].open();
    s.receive({ request: 'Hello', info, authentication: info.name === 'Studio' ? {} : undefined });
    assert.deepEqual(s.sent, []);
    assert.ok(lab.warnings.length);
  }
  for (const scenario of ['missing', 'refused', 'silent']) {
    const lab = simulated();
    const s = lab.sockets[0].open();
    if (scenario !== 'missing') {
      s.hello();
      assert.deepEqual(s.sent.map(m => m.request), ['Subscribe']);
      s.receive({ id: 'different', status: 'ok' });
    }
    if (scenario === 'refused') s.receive({ id: s.sent[0].id, status: 'error' });
    else lab.tick();
    assert.ok(lab.warnings.some(w => /Hello|subscription/i.test(w)));
    assert.ok(!s.sent.some(m => m.request === 'DoAction'));
    if (s.sent.length) s.receive({ id: s.sent[0].id, status: 'ok' });
    assert.ok(!s.sent.some(m => m.request === 'DoAction'));
  }
});

test('a missing Hello retires even a connecting socket and schedules only one retry', () => {
  for (const opened of [false, true]) {
    const lab = simulated();
    const old = lab.sockets[0];
    if (opened) old.open();
    const delayedClose = old.onclose;
    old.onclose = null;
    lab.tick();
    assert.equal(old.readyState, 3);
    assert.equal(lab.timers.size, 1);
    assert.equal([...lab.timers.values()][0].ms, 2000);
    lab.tick();
    const next = lab.sockets[1].open();
    old.hello();
    delayedClose();
    assert.deepEqual(old.sent, []);
    assert.equal(lab.timers.size, 1);
    assert.deepEqual(next.sent, []);
    next.hello();
    next.receive({ id: next.sent[0].id, status: 'ok' });
    assert.deepEqual(next.sent.map(m => m.request), ['Subscribe', 'DoAction']);
  }
});

test('five sources stagger reconnects and retired sockets cannot request or forward state', () => {
  for (const node of [false, true]) {
    const delays = [];
    for (const random of [0, .25, .5, .75, 1 - Number.EPSILON]) {
      const lab = simulated({ random, node });
      const old = lab.sockets[0].open();
      if (!node) old.hello();
      old.close();
      assert.equal(lab.timers.size, 1);
      delays.push([...lab.timers.values()][0].ms);
      lab.tick();
      const next = lab.sockets[1].open();
      if (!node) old.receive({ id: old.sent[0].id, status: 'ok' });
      old.receive({ event: { source: 'General', type: 'Custom' }, data: { type: 'kenburns:update' } });
      old.receive({ type: 'sync', kenburns: {} });
      assert.deepEqual(next.sent, []);
      assert.equal(lab.messages.filter(m => m.type === 'svc:message').length, 0);
    }
    assert.equal(new Set(delays).size, 5);
    assert.ok(delays.every(ms => ms >= 1500 && ms <= 2500));
  }
});

test('the receipt and a valid broadcast must precede a decoded image confirmation', () => {
  for (const scenario of ['refused', 'timeout', 'queued', 'decode']) {
    const lab = simulated({ search: '?sbinstance=Studio&sbdebug=1' });
    const s = lab.sockets[0].open();
    s.hello();
    const broadcast = { event: { source: 'General', type: 'Custom' }, data: { type: 'kenburns:update', kenburns: {} } };
    s.receive(broadcast);
    assert.ok(!lab.messages.some(e => e.type === 'svc:message'));
    s.receive({ id: s.sent[0].id, status: 'ok' });
    const id = s.sent[1].id;
    if (scenario === 'refused') s.receive({ id, status: 'error' });
    else {
      if (scenario !== 'timeout') {
        s.receive({ id, status: 'ok', args: { queueName: 'Default' } });
        assert.ok(lab.warnings.some(w => w.includes('Default')));
      }
      s.receive({ event: broadcast.event, data: { type: 'other:update' } });
      if (scenario === 'decode') s.receive(broadcast);
      lab.tick();
    }
    const warnings = lab.warnings.join(' ');
    if (scenario === 'refused') assert.match(warnings, /action.*(rejected|unknown|refused)/i);
    if (scenario === 'timeout') assert.match(warnings, /action.*(reply|time)/i);
    if (scenario === 'queued') assert.match(warnings, /no.*update/i);
    if (scenario === 'decode') assert.match(warnings, /decod/i);
    assert.equal(lab.messages.filter(e => e.type === 'svc:message').length, scenario === 'decode' ? 1 : 0);
  }
});

test('visible sources clear both layers on disconnect and recover across a silent handoff in both directions', async t => {
  const bot = await mockBot(t, await fixture(t));
  let silent = false, withheld = 0;
  const lab = await browserLab(t, [bot.port], {
    endpoint: bot.endpoint,
    intercept(socket, server) {
      server.onMessage(data => {
        if (silent && JSON.parse(data).request === 'Hello') { withheld++; return; }
        socket.send(data);
      });
    },
  });
  const a = await openPage(lab, bot.overlay);
  const b = await openPage(lab, bot.overlay.replace('Test%20A', 'Test%20B') + '&collection=sample');
  const mismatch = page => page.waitForFunction(() => /instance/i.test(document.querySelector('#hint.show')?.textContent));
  await mismatch(b);
  for (const [outgoing, incoming, profile] of [[a, b, 'B'], [b, a, 'A']]) {
    await starts(outgoing, 2);
    await outgoing.evaluate(() => {
      window.addEventListener('slowpan:status', () => {
        window.atDisconnect = {
          visible: document.querySelectorAll('.kb-layer.visible').length,
          images: document.querySelectorAll('.kb-layer img[src]').length,
          animations: document.getAnimations().length,
          hint: !!document.querySelector('#hint.show'),
        };
      }, { once: true });
    });
    const before = bot.requests.length;
    bot.state.profile = profile;
    silent = profile === 'B';
    bot.disconnect();
    await outgoing.waitForFunction(() => window.atDisconnect);
    assert.deepEqual(await outgoing.evaluate(() => window.atDisconnect),
      { visible: 0, images: 0, animations: 0, hint: true });
    if (silent) {
      await eventually(() => withheld === 2);
      assert.equal(await outgoing.locator('.kb-layer img[src]').count(), 0);
      silent = false;
    }
    await eventually(() => bot.requests.slice(before).some(r => r.profile === profile && r.request === 'DoAction'),
      15000, 'fresh Push for ' + profile);
    await Promise.all([mismatch(outgoing), painted(incoming)]);
    assert.equal(await outgoing.locator('.kb-layer img[src]').count(), 0);
    assert.ok((await starts(incoming, 1)).every(s => s.decoded && bot.profiles[profile].files.includes(s.file)));
  }
  assert.deepEqual(bot.requests.filter(r => r.request === 'DoAction').map(r => r.profile), ['A', 'B', 'A']);
});

test('a cloned-ID A → B → A handoff never requests or shows the other profile', async t => {
  const bot = await mockBot(t, await fixture(t));
  const lab = await browserLab(t, [bot.port], { endpoint: bot.endpoint });
  const media = [];
  lab.context.on('request', r => { if (r.url().includes('slowpan-media')) media.push(r.url().split('/').pop()); });
  const page = await openPage(lab, bot.overlay + '&collection=sample&sbdebug=1');
  await painted(page);
  const before = media.length;
  bot.state.profile = 'B';
  bot.disconnect();
  await page.waitForFunction(() => /instance/i.test(document.querySelector('#hint.show')?.textContent), null, { timeout: 8000 });
  assert.equal(await page.locator('.kb-layer.visible').count(), 0);
  assert.equal(await page.locator('.kb-layer img[src]').count(), 0);
  bot.publish();
  assert.equal(media.length, before);
  assert.ok(!bot.requests.some(r => r.profile === 'B'));
  const cold = await openPage(lab, bot.overlay + '&collection=sample');
  await cold.waitForSelector('#hint.show');
  assert.ok(!bot.requests.some(r => r.profile === 'B'));
  await cold.close();
  bot.state.profile = 'A';
  bot.disconnect();
  await eventually(() => bot.requests.filter(r => r.request === 'DoAction').length === 2, 10000);
  await painted(page);
  assert.ok(media.every(file => samples.slice(0, 3).includes(file)));
  assert.ok((await starts(page, 2)).every(s => s.decoded && samples.slice(0, 3).includes(s.file)));
  assert.ok(!bot.requests.some(r => r.profile !== 'A'));
});

test('a refused subscription and an unknown action produce safe visible hints on cold start', async t => {
  const bot = await mockBot(t, await fixture(t));
  const lab = await browserLab(t, [bot.port], { endpoint: bot.endpoint });
  bot.state.subscribe = 'error';
  const sub = await openPage(lab, bot.overlay);
  await sub.waitForSelector('#hint.show', { timeout: 2500 });
  assert.match(await sub.textContent('#hint'), /subscription/i);
  assert.ok(!bot.requests.some(r => r.request === 'DoAction'));
  await sub.close();
  bot.state.subscribe = 'ok';
  bot.state.action = 'error';
  const action = await openPage(lab, bot.overlay);
  await action.waitForSelector('#hint.show', { timeout: 2500 });
  assert.match(await action.textContent('#hint'), /action/i);
  bot.state.action = 'ok';
  bot.disconnect();
  await painted(action);
  assert.equal(await action.locator('#hint.show').count(), 0);
});

test('a queued action cannot confirm sync before a decoded image', async t => {
  const bot = await mockBot(t, await fixture(t));
  const lab = await browserLab(t, [bot.port], { endpoint: bot.endpoint });
  bot.state.action = 'receipt-only';
  bot.state.queue = 'Default';
  const events = [];
  lab.context.on('console', msg => events.push(msg.text()));
  const page = await openPage(lab, bot.overlay + '&sbdebug=1');
  await eventually(() => events.some(line => line.includes('Default')));
  assert.ok(!events.some(line => line.includes('Sync complete')));
  const invalid = bot.payload();
  invalid.kenburns.manifests.sample = [bot.http + '/slowpan-media/sample/missing.jpg'];
  bot.publish(invalid);
  await page.waitForSelector('#hint.show');
  assert.ok(!events.some(line => line.includes('Sync complete')));
  bot.publish();
  await painted(page);
  await eventually(() => events.some(line => line.includes('Sync complete')));
});

test('both transports report an offline start and a missing initial message', () => {
  for (const node of [false, true]) {
    const lab = simulated({ node });
    const s = lab.sockets[0].open();
    lab.tick();
    assert.ok(lab.messages.some(m => m.type === 'slowpan:status' && /No .*Hello|No .*update/i.test(m.detail.message)));
    s.close();
    assert.ok(lab.messages.some(m => m.type === 'slowpan:status' && /offline/i.test(m.detail.message)));
  }
});

test('an early broadcast waits for its receipt and a retired action reply is ignored', () => {
  const lab = simulated();
  const s = lab.sockets[0].open();
  s.hello();
  s.receive({ id: s.sent[0].id, status: 'ok' });
  const update = { event: { source: 'General', type: 'Custom' },
    data: JSON.stringify({ type: 'kenburns:update', kenburns: { config: {}, manifests: {} } }) };
  s.receive(update);
  const delivered = () => lab.messages.filter(e => e.type === 'svc:message').length;
  assert.equal(delivered(), 0);
  s.receive({ id: s.sent[1].id, status: 'ok' });
  assert.equal(delivered(), 1);
  s.close();
  lab.tick();
  const other = lab.sockets[1].open();
  other.hello('Other');
  s.receive({ id: s.sent[1].id, status: 'ok' });
  s.receive(update);
  other.receive(update);
  assert.equal(delivered(), 1);
  assert.equal(other.sent.length, 0);
});
