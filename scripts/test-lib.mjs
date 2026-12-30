// Tests own their scratch files and listeners. Never point a fixture at an installed bot.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';

export const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
export const LOOPBACK = '127.0.0.1';
export const samples = ['01-slate.jpg', '02-violet.jpg', '03-aurora.jpg', '04-current.jpg', '05-sunset.jpg', '06-deepsea.jpg'];

// Stop clients and children before deleting folders watched by the server.
const cleanups = new WeakMap();
export function cleanup(t, fn) {
  if (!cleanups.has(t)) {
    const stack = [];
    cleanups.set(t, stack);
    t.after(async () => {
      const errors = [];
      for (const close of stack.reverse()) {
        try { await close(); } catch (err) { errors.push(err); }
      }
      if (errors.length) throw new AggregateError(errors, 'Test cleanup failed');
    });
  }
  cleanups.get(t).push(fn);
}

export async function fixture(t, settings = {}) {
  const root = await mkdtemp(join(tmpdir(), 'slowpan-test-'));
  cleanup(t, () => rm(root, { recursive: true, force: true, maxRetries: 5 }));
  const media = join(root, 'media');
  const config = join(root, 'settings.json');
  await mkdir(join(media, 'sample'), { recursive: true });
  for (const name of samples) {
    await copyFile(join(ROOT, 'collections', 'sample', name), join(media, 'sample', name));
  }
  await writeFile(config, JSON.stringify({ collection: 'sample', ...settings, mediaDir: media }));
  return { root, media, config };
}

export async function listen(server, port = 0) {
  assert.ok(port === 0 || (Number.isInteger(port) && port > 10000 && port <= 65535),
    'Tests require an unused side port above 10000');
  server.listen(port, LOOPBACK);
  await once(server, 'listening');
  const assigned = server.address().port;
  if (assigned <= 10000) {
    server.close();
    throw new Error('Unexpected test port');
  }
  return assigned;
}

async function sidePort(requested) {
  const reservation = createServer();
  try {
    const port = await listen(reservation, requested);
    await new Promise(resolve => reservation.close(resolve));
    return port;
  } catch (err) {
    if (err.code === 'EADDRINUSE') throw new Error(`Test port ${requested} is occupied`);
    throw err;
  }
}

export async function eventually(check, timeout = 5000, label = 'condition') {
  const end = Date.now() + timeout;
  do {
    if (await check()) return;
    await delay(25);
  } while (Date.now() < end);
  throw new Error('Timed out waiting for ' + label);
}

const children = new Set();
function terminate() {
  for (const child of children) child.kill();
}
process.once('exit', terminate);
for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143]]) {
  process.once(signal, () => { terminate(); process.exit(code); });
}

export async function startServer(t, dir, { port: requested = 0 } = {}) {
  const port = await sidePort(requested);
  // The pipe also closes if the parent is killed without running exit handlers.
  const child = spawn(process.execPath, ['--input-type=module', '-e', `
    process.stdin.once('end', () => process.exit(0)).resume();
    await import('./src/server.js');
  `], {
    cwd: ROOT, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, SLOWPAN_CONFIG: dir.config, SLOWPAN_PORT: String(port), SLOWPAN_HOST: LOOPBACK },
  });
  children.add(child);
  let log = '';
  const done = once(child, 'close').finally(() => children.delete(child));
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { log += chunk; });
  const stop = async () => {
    if (children.has(child)) child.kill();
    await done;
  };
  cleanup(t, stop);
  const http = `http://${LOOPBACK}:${port}`;
  await eventually(() => {
    if (child.exitCode !== null || child.signalCode) throw new Error('Server exited early\n' + log);
    return log.includes('SlowPan ready');
  }, 8000, 'server startup');
  return { port, http, socket: `ws://${LOOPBACK}:${port}/`, child, stop, log: () => log };
}

export async function connect(t, url, options = {}) {
  const parsed = new URL(url);
  assert.ok(parsed.hostname === LOOPBACK && Number(parsed.port) > 10000, 'Expected a test endpoint');
  const socket = new WebSocket(url, { handshakeTimeout: 3000, ...options });
  const messages = [];
  socket.on('message', bytes => messages.push(JSON.parse(bytes.toString())));
  cleanup(t, () => socket.terminate());
  await once(socket, 'open');
  return {
    socket, messages,
    send: message => socket.send(JSON.stringify(message)),
    async next(type, timeout = 5000) {
      await eventually(() => messages.some(m => m.type === type), timeout, type);
      return messages.splice(messages.findIndex(m => m.type === type), 1)[0];
    },
  };
}
