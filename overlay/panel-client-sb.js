// Raw Streamer.bot WebSocket client. Each connection owns its own timers,
// request IDs and subscription. A name check prevents local profile mix-ups.
// It does not authenticate the client or replace access control.
(function () {
  'use strict';

  const params = new URLSearchParams(location.search);
  const debug = params.get('sbdebug') === '1' || window.__SB_DEBUG;
  const log = (...args) => { if (debug) console.log('[SlowPan]', ...args); };
  const emit = (type, detail) => window.dispatchEvent(new CustomEvent(type, { detail }));
  function problem(message, kind = 'problem') {
    console.warn('[SlowPan]', message);
    emit('slowpan:status', { kind, message });
  }

  function options() {
    for (const key of ['sbport', 'sbinstance', 'sbaction']) {
      if (params.getAll(key).length > 1) throw new Error('Duplicate Streamer.bot setting. Check the source URL.');
    }
    const instance = window.__SB_INSTANCE ?? params.get('sbinstance');
    if (typeof instance !== 'string' || !instance.trim() ||
        (params.has('sbinstance') && params.get('sbinstance') !== instance)) {
      throw new Error('Set sbinstance to the exact Streamer.bot instance name.');
    }
    // Query strings may confirm the intended action, never select an unrelated one.
    const action = window.__SB_SYNC_ACTION ?? 'Kenburns Push';
    if (typeof action !== 'string' || (action && !action.trim()) ||
        (params.has('sbaction') && params.get('sbaction') !== action)) {
      throw new Error('Check the configured Push action and sbaction.');
    }
    const port = params.get('sbport') ?? '8080';
    if (!/^\d+$/.test(port) || +port < 1 || +port > 65535) {
      throw new Error('Use a numeric sbport between 1 and 65535.');
    }
    let url;
    try { url = new URL(window.__SB_WS_URL ?? ('ws://127.0.0.1:' + Number(port) + '/')); }
    catch { throw new Error('Invalid Streamer.bot WebSocket URL.'); }
    if (!['ws:', 'wss:'].includes(url.protocol) ||
        !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
        url.port === '0' || url.username || url.password || url.hash ||
        (params.has('sbport') && Number(url.port || (url.protocol === 'ws:' ? 80 : 443)) !== +port)) {
      throw new Error('Check the local Streamer.bot endpoint and port.');
    }
    return { endpoint: url.href, instance, action };
  }

  let current, config;
  let delay = 2000;
  let seq = 0;

  function connect() {
    const socket = new WebSocket(config.endpoint);
    current = socket;
    let phase = 'hello';
    let timer, requestId, snapshot, early;
    function active() { return socket === current && socket.readyState === WebSocket.OPEN; }
    function fail(message, kind) {
      clearTimeout(timer);
      phase = 'failed';
      snapshot = early = null;
      problem(message, kind);
    }
    function expect(step, ms, error) {
      phase = step;
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (socket !== current || phase !== step) return;
        if (step === 'hello') {
          // A starting server can accept a socket without sending Hello.
          // Retire it before closing so a late close cannot retry twice.
          reconnect(error);
          socket.close();
        } else if (step === 'update' || step === 'decode') {
          // Remain subscribed. An operator can push again after fixing the mapping.
          problem(error);
        } else fail(error);
      }, ms);
    }
    function request(name, extra) {
      requestId = String(++seq);
      socket.send(JSON.stringify({ request: name, id: requestId, ...extra }));
    }
    function expectUpdate() {
      expect('update', 8000, 'No slideshow update. Check the Push action and blocking queue.');
    }
    function deliver(data) {
      if (data.type === 'kenburns:error') {
        clearTimeout(timer);
        snapshot = null;
      } else {
        if (!data.kenburns || typeof data.kenburns !== 'object') return;
        if (phase !== 'ready') {
          snapshot = data.kenburns;
          expect('decode', 10000, 'No image decoded. Check the media mapping.');
        }
      }
      emit('svc:message', data);
    }
    function rendered(event) {
      if (!active() || phase !== 'decode' || !snapshot || snapshot !== event.detail) return;
      clearTimeout(timer);
      phase = 'ready';
      snapshot = null;
      delay = 2000;
      log('Sync complete. An image decoded for the current update.');
    }
    window.addEventListener('slowpan:rendered', rendered);
    expect('hello', 5000, 'No Streamer.bot Hello. Server may be offline. Reconnecting…');
    socket.onmessage = event => {
      if (!active() || phase === 'failed') return;
      let m;
      try { m = JSON.parse(event.data); } catch { return; }
      if (!m || typeof m !== 'object') return;
      if (m.request === 'Hello') {
        if (m.info?.name !== config.instance) return fail('Wrong Streamer.bot instance. Check the active profile.', 'mismatch');
        if (m.authentication) return fail('Authentication requires another transport. Use the bundled server.', 'mismatch');
        if (phase !== 'hello') return;
        log('Instance matched. Subscribing to General.Custom.');
        expect('subscribe', 4000, 'Subscription timed out. Check Streamer.bot.');
        request('Subscribe', { events: { general: ['Custom'] } });
        return;
      }
      if (requestId && m.id === requestId && !m.event) {
        if (phase === 'subscribe') {
          if (m.status !== 'ok') return fail('Subscription refused. Check Streamer.bot permissions.');
          if (!config.action) { expectUpdate(); return; }
          expect('action', 5000, 'No action reply. Check Kenburns Push.');
          request('DoAction', { action: { name: config.action }, args: { reason: 'overlay-connect' } });
        } else if (phase === 'action') {
          if (m.status !== 'ok') return fail('Push action rejected. Check its name and that it is enabled.');
          const queue = m.args?.queueName ?? m.queueName;
          if (debug && queue === 'Default') console.warn('[SlowPan] Default queue. Use a dedicated blocking queue.');
          log('Push queued. Waiting for an update and image.');
          expectUpdate();
          if (early) { deliver(early); early = null; }
        }
        return;
      }
      if (phase === 'hello' || phase === 'subscribe' || m.event?.source !== 'General' || m.event.type !== 'Custom') return;
      let data = m.data;
      if (typeof data === 'string') {
        try { data = JSON.parse(data); } catch { return; }
      }
      if (!['kenburns:update', 'kenburns:error'].includes(data?.type)) return;
      if (phase === 'action') early = data;
      else deliver(data);
    };
    socket.onerror = () => log('Stream socket unavailable.');
    socket.onclose = () => reconnect('Streamer.bot offline. Reconnecting…');
    function reconnect(message) {
      if (current !== socket) return;
      current = null;
      clearTimeout(timer);
      window.removeEventListener('slowpan:rendered', rendered);
      problem(message, 'pause');
      setTimeout(connect, Math.round(delay * (.75 + .5 * Math.random())));
      delay = Math.min(delay * 1.5, 15000);
    }
  }

  function start() {
    try { config = options(); }
    catch (err) { problem(err.message, 'mismatch'); return; }
    connect();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
