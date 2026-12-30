// SlowPan standalone server. HTTP, playback state and controls share one port.
import { watch } from 'node:fs';
import { resolve, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { WebSocketServer } from 'ws';
import { createHttp } from './http.js';
import { accepts, bracket, listenSettings, record, validPatch } from './policy.js';
import { directoryKey, scanner, selectCollection } from './collections.js';
import { defaults, playback, readConfig, saveConfig } from './settings.js';
import { monitor } from './watch.js';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const CONFIG = resolve(ROOT, process.env.SLOWPAN_CONFIG || 'config.json');
function log(msg) { console.log(`[${new Date().toISOString()}] [slowpan] ${msg}`); }

async function load() {
  try { return await readConfig(CONFIG); }
  catch (err) {
    log('Cannot read configuration. Repair the file before saving. ' + err.message);
    return null;
  }
}

let config = (await load())?.raw ?? {};
let settings;
try { settings = listenSettings(config, process.env); }
catch (err) { log(err.message); process.exit(1); }
if (settings.warning) log(settings.warning);

const mediaRoot = () => resolve(ROOT, config.mediaDir ?? defaults.mediaDir);
const httpServer = createHttp(settings, resolve(ROOT, 'overlay'), mediaRoot);
const wss = new WebSocketServer({
  server: httpServer,
  maxPayload: 64 * 1024,
  verifyClient({ req }, done) {
    done(accepts(settings, req.headers, req.headersDistinct), 403, 'Forbidden');
  },
});

function send(ws, data) {
  if (ws.readyState === 1) ws.send(data, err => { if (err) log('Send failed. ' + err.message); });
}

// All writes, reloads and scans use one queue. A slow scan must never overwrite
// the result of a later edit. New clients can read the last complete snapshot.
let pending = Promise.resolve();
function enqueue(work) {
  pending = pending.then(work).catch(err => log('Update failed. ' + err.message));
}
let state;
let rootKey;
const scan = scanner(log);
const media = monitor({
  log, refresh: () => enqueue(refresh),
  watchPath: changed => watch(mediaRoot(), { recursive: true }, changed),
});
const file = monitor({
  log,
  refresh: () => enqueue(async () => {
    const disk = await load();
    if (disk && !isDeepStrictEqual(config, disk.raw)) {
      config = disk.raw;
      await refresh();
    }
  }),
  watchPath: changed => watch(dirname(CONFIG), (_, name) => {
    if (!name || name === basename(CONFIG)) changed();
  }),
});

async function refresh() {
  const root = mediaRoot();
  rootKey = await directoryKey(root);
  media.arm(rootKey);
  const result = await scan(root);
  const { collections, manifests, available, linked } = result;
  media.arm(rootKey, linked);
  const effective = playback(config);
  const wanted = effective.collection;
  effective.collection = selectCollection(wanted, result);
  const next = { config: effective, collections, manifests };
  if (!isDeepStrictEqual(next, state)) {
    if (wanted !== effective.collection) {
      const reason = effective.collection ? 'using ' + effective.collection : 'no playable collection';
      log(`Collection "${wanted}" missing or empty, ${reason}.`);
    }
    state = next;
    const msg = JSON.stringify({ type: 'kenburns:update', kenburns: state });
    for (const ws of wss.clients) send(ws, msg);
  }
  return available;
}

async function apply(patch) {
  if (!validPatch(patch)) return 'Invalid playback settings.';
  // Re-read before each edit, even inside the file watcher debounce window.
  const disk = await load();
  if (!disk) return 'Repair the configuration file before applying changes.';
  const raw = { ...disk.raw };
  const effective = playback({ ...raw, ...patch });
  for (const key of Object.keys(patch)) raw[key] = effective[key];
  if (!isDeepStrictEqual(raw, disk.raw)) await saveConfig(CONFIG, raw, disk.bytes);
  config = raw;
  await refresh();
  return '';
}

wss.on('connection', ws => {
  ws.on('error', err => log('Client error. ' + err.message));
  send(ws, JSON.stringify({ type: 'sync', kenburns: state }));
  ws.on('message', (raw, binary) => {
    if (binary) return;
    let m;
    try { m = JSON.parse(raw.toString()); } catch { return; }
    if (!record(m) || (m.type !== 'setConfig' && m.type !== 'rescan')) return;
    const id = m.id ?? null;
    if (id !== null && !Number.isSafeInteger(id) && !(typeof id === 'string' && id.length <= 128)) return;
    enqueue(async () => {
      let reason = '';
      try {
        if (m.type === 'setConfig') reason = await apply(m.config);
        else if (!await refresh()) reason = 'Media folder unavailable.';
      } catch (err) {
        log('Request failed. ' + err.message);
        reason = m.type === 'setConfig' ? 'Could not save configuration. Check the file and retry.' : 'Rescan failed.';
      }
      send(ws, JSON.stringify({ type: m.type + ':result', id, ok: !reason, reason }));
    });
  });
});

const { host, port, source } = settings;
const address = bracket(host) + ':' + port;
function listenError(err) {
  const reason = err.code === 'EADDRINUSE' ? 'address is in use' : err.message;
  log(`Cannot listen on ${address}: ${reason}. Check ${source}.`);
  process.exit(1);
}
wss.on('error', listenError);
httpServer.on('error', listenError);

file.arm(dirname(CONFIG));
pending = refresh();
await pending;
setInterval(() => enqueue(async () => {
  if (await directoryKey(mediaRoot()) !== rootKey) await refresh();
}), 5000);

httpServer.listen(port, host, () => {
  const base = 'http://' + address;
  log('SlowPan ready');
  log(`Control panel:           ${base}/control.html`);
  log(`OBS Browser Source URL:  ${base}/kenburns-slideshow.html`);
  log(`media dir: ${mediaRoot()}  (default collection: "${state.config.collection}")`);
});
