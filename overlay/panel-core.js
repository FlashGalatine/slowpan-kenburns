// The bundled server replays a complete sync on every connection.
(function () {
  'use strict';
  const url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host;
  let current;
  let delay = 2000;

  function report(message) {
    console.warn('[SlowPan]', message);
    window.dispatchEvent(new CustomEvent('slowpan:status', { detail: { kind: 'problem', message } }));
  }

  function connect() {
    const ws = new WebSocket(url);
    current = ws;
    const timer = setTimeout(() => {
      if (current === ws) report('No slideshow update. Check the bundled server.');
    }, 8000);
    ws.onmessage = event => {
      if (ws !== current) return;
      let data;
      try { data = JSON.parse(event.data); } catch { return; }
      if (!data?.kenburns || !['sync', 'kenburns:update'].includes(data.type)) return;
      clearTimeout(timer);
      delay = 2000;
      window.dispatchEvent(new CustomEvent('svc:message', { detail: data }));
    };
    ws.onclose = () => {
      clearTimeout(timer);
      if (ws !== current) return;
      current = null;
      report('Slideshow server offline. Reconnecting…');
      setTimeout(connect, Math.round(delay * (.75 + .5 * Math.random())));
      delay = Math.min(delay * 1.5, 15000);
    };
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', connect, { once: true });
  else connect();
})();
