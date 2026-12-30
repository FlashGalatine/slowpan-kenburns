// Test-only HTTP mappings and Streamer.bot WebSocket peer. No live actions.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { WebSocketServer } from 'ws';
import { cleanup, listen, LOOPBACK, ROOT, samples } from './test-lib.mjs';

export async function mockBot(t, dir) {
  const requests = [];
  const profiles = {
    A: { name: 'Test A', instanceId: 'fixture-clone', files: samples.slice(0, 3) },
    B: { name: 'Test B', instanceId: 'fixture-clone', files: samples.slice(3) },
  };
  const state = { profile: 'A', subscribe: 'ok', action: 'ok', queue: 'SlowPan', delay: 0 };
  const server = createServer(async (req, res) => {
    const [, mapping, name, file] = new URL(req.url, 'http://localhost').pathname.split('/');
    try {
      if (mapping === 'slowpan-overlay' && ['kenburns-slideshow.html', 'control.html', 'panel-client-sb.js', 'panel-core.js'].includes(name)) {
        res.setHeader('Content-Type', name.endsWith('.js') ? 'text/javascript' : 'text/html');
        return res.end(await readFile(join(ROOT, 'overlay', name)));
      }
      if (mapping === 'slowpan-media' && name === 'sample' && samples.includes(file)) {
        res.setHeader('Content-Type', 'image/jpeg');
        return res.end(await readFile(join(dir.media, 'sample', file)));
      }
    } catch { /* missing test image */ }
    res.writeHead(404).end();
  });
  const wss = new WebSocketServer({ server });
  const port = await listen(server);
  const http = `http://${LOOPBACK}:${port}`;
  const endpoint = `ws://${LOOPBACK}:${port}/`;
  const overlay = http + '/slowpan-overlay/kenburns-slideshow.html?sbinstance=Test%20A';
  const timers = new Set();
  const send = (peer, message) => {
    if (peer.readyState === 1) peer.send(JSON.stringify(message));
  };
  function payload() {
    const urls = profiles[state.profile].files.map(file => http + '/slowpan-media/sample/' + file);
    return { type: 'kenburns:update', kenburns: {
      config: { collection: 'sample', durationMs: 2000, transitionMs: 200, order: 'sequential' },
      collections: ['sample'], manifests: { sample: urls },
    } };
  }
  function publish(data = payload()) {
    for (const client of wss.clients) {
      if (client.subscribed) send(client, { event: { source: 'General', type: 'Custom' }, data });
    }
  }
  function disconnect() {
    for (const client of wss.clients) client.terminate();
  }
  wss.on('connection', peer => {
    const profile = profiles[state.profile];
    send(peer, { request: 'Hello', info: { name: profile.name, version: '1.0.7', instanceId: profile.instanceId } });
    peer.on('message', raw => {
      const msg = JSON.parse(raw);
      const { id, request } = msg;
      requests.push({ ...msg, profile: state.profile, time: Date.now() });
      if (request === 'Subscribe') {
        peer.subscribed = msg.events?.general?.includes('Custom') && state.subscribe === 'ok';
        if (state.subscribe !== 'silent') send(peer, { id, status: peer.subscribed ? 'ok' : 'error' });
      } else if (request === 'DoAction') {
        if (state.action === 'silent') return;
        if (state.action === 'error' || msg.action?.name !== 'Kenburns Push') {
          return send(peer, { id, status: 'error', error: 'Action not found' });
        }
        send(peer, { id, status: 'ok', args: { queueName: state.queue } });
        if (state.action === 'receipt-only') return;
        const snapshot = payload();
        const timer = setTimeout(() => {
          timers.delete(timer);
          publish(snapshot);
        }, state.delay);
        timers.add(timer);
      }
    });
  });
  cleanup(t, async () => {
    for (const timer of timers) clearTimeout(timer);
    disconnect();
    wss.close();
    await new Promise(resolve => {
      server.close(resolve);
      server.closeAllConnections();
    });
  });
  return { port, http, endpoint, overlay, profiles, requests, state, publish, payload, disconnect };
}
