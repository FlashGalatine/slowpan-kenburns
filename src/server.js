// SlowPan standalone server — one process, one port.
//
// Serves the overlay + its transport client + the image collections over HTTP,
// and runs a WebSocket endpoint on the SAME port that replays current state
// (config + image manifests) to every overlay on connect and rebroadcasts on any
// change. This is the self-contained equivalent of the StreamService relay +
// ControlPanel static server, collapsed into one shareable tool.
//
//   npm start        # then add the printed URL as an OBS Browser Source
//
// No StreamService, no ControlPanel. The only dependency is `ws` (MIT).

import { createHttp, isImage } from './http.js';
import { accepts, bracket, listenSettings, record, validPatch } from './policy.js';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { watch, readFileSync } from 'node:fs';
import { resolve, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const OVERLAY_DIR = resolve(ROOT, 'overlay');
const CONFIG_PATH = resolve(ROOT, process.env.SLOWPAN_CONFIG || 'config.json');
const CONFIG_EXAMPLE = resolve(ROOT, 'config.example.json');

const DEFAULTS = {
  port: 7090,
  host: '127.0.0.1',
  mediaDir: './collections',
  collection: 'sample',
  durationMs: 8000,
  transitionMs: 1500,
  zoomMin: 1.0,
  zoomMax: 1.25,
  order: 'random',
};

// ── Config ───────────────────────────────────────────────────────────────────
function clamp(v, lo, hi, dflt) {
  const n = Number(v);
  if (!Number.isFinite(n)) return dflt;
  return Math.min(hi, Math.max(lo, n));
}

function sanitize(raw) {
  if (!record(raw)) return { ...DEFAULTS };
  const c = { ...DEFAULTS, ...raw };
  for (const key of ['collection', 'mediaDir']) {
    c[key] = typeof raw[key] === 'string' && raw[key].trim() ? raw[key].trim() : DEFAULTS[key];
  }
  c.durationMs = clamp(raw.durationMs, 2000, 30000, DEFAULTS.durationMs);
  c.transitionMs = clamp(raw.transitionMs, 200, 5000, DEFAULTS.transitionMs);
  c.zoomMin = clamp(raw.zoomMin, 1.0, 2.0, DEFAULTS.zoomMin);
  c.zoomMax = clamp(raw.zoomMax, c.zoomMin, 2.5, DEFAULTS.zoomMax);
  c.order = raw.order === 'sequential' ? 'sequential' : 'random';
  return c;
}

function loadConfigSync() {
  for (const p of [CONFIG_PATH, CONFIG_EXAMPLE]) {
    try { return sanitize(JSON.parse(readFileSync(p, 'utf-8'))); } catch { /* try next */ }
  }
  return { ...DEFAULTS };
}

let config = loadConfigSync();
let settings;
try { settings = listenSettings(config, process.env); }
catch (err) { log(err.message); process.exit(1); }
if (settings.warning) log(settings.warning);
// The overlay's config subset (what the render logic reads).
function overlayConfig() {
  const { collection, durationMs, transitionMs, zoomMin, zoomMax, order } = config;
  return { collection, durationMs, transitionMs, zoomMin, zoomMax, order };
}

// ── Collection scan ──────────────────────────────────────────────────────────
function mediaRoot() { return resolve(ROOT, config.mediaDir); }

async function scanCollections() {
  const collections = [];
  const manifests = {};
  try {
    const dirents = await readdir(mediaRoot(), { withFileTypes: true });
    for (const d of dirents) {
      if (!d.isDirectory()) continue;
      let files = [];
      try {
        files = (await readdir(resolve(mediaRoot(), d.name))).filter(isImage).sort();
      } catch { /* unreadable — treat as empty */ }
      collections.push(d.name);
      // Same-origin, host-independent URLs — no hardcoded localhost.
      manifests[d.name] = files.map(
        (f) => `/media/${encodeURIComponent(d.name)}/${encodeURIComponent(f)}`,
      );
    }
  } catch (err) {
    if (err.code !== 'ENOENT') log(`scan error: ${err.message}`);
  }
  collections.sort();
  return { collections, manifests };
}

async function buildPayload(type) {
  const scan = await scanCollections();
  return { type, kenburns: { config: overlayConfig(), ...scan } };
}

const httpServer = createHttp(settings, OVERLAY_DIR, mediaRoot);
const wss = new WebSocketServer({
  server: httpServer,
  maxPayload: 64 * 1024,
  verifyClient({ req }, done) {
    done(accepts(settings, req.headers, req.headersDistinct), 403, 'Forbidden');
  },
});

wss.on('connection', ws => {
  ws.on('error', err => log(`client error: ${err.message}`));
  buildPayload('sync').then(msg => {
    if (ws.readyState === 1) ws.send(JSON.stringify(msg));
  }).catch(err => log(`sync failed: ${err.message}`));
  ws.on('message', async (raw, binary) => {
    if (binary) return;
    let m;
    try { m = JSON.parse(raw.toString()); } catch { return; }
    if (!record(m)) return;
    try {
      if (m.type === 'setConfig' && validPatch(m.config)) {
        const next = sanitize({ ...config, ...m.config });
        await writeFile(CONFIG_PATH, JSON.stringify(next, null, 2));
        config = next;
        await broadcastUpdate();
      } else if (m.type === 'rescan') {
        await broadcastUpdate();
      }
    } catch (err) { log(`request failed: ${err.message}`); }
  });
});

async function broadcastUpdate() {
  const msg = JSON.stringify(await buildPayload('kenburns:update'));
  for (const ws of wss.clients) { if (ws.readyState === 1) { try { ws.send(msg); } catch {} } }
}

// Live reload: reload config.json + rescan media on change (debounced, best-effort).
let reloadTimer = null;
function scheduleReload(why) {
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(async () => {
    config = loadConfigSync();
    await broadcastUpdate();
    log(`reloaded (${why})`);
  }, 250);
}
try { watch(dirname(CONFIG_PATH), (_e, f) => { if (f === basename(CONFIG_PATH)) scheduleReload('config.json'); }); } catch {}
try { watch(mediaRoot(), { recursive: true }, () => scheduleReload('media')); } catch { /* recursive watch may be unsupported */ }

// ── Start ──────────────────────────────────────────────────────────────────────
function log(msg) { console.log(`[${new Date().toISOString()}] [slowpan] ${msg}`); }

const { host, port, source } = settings;
const address = bracket(host) + ':' + port;
function listenError(err) {
  const reason = err.code === 'EADDRINUSE' ? 'address is in use' : err.message;
  log(`Cannot listen on ${address}: ${reason}. Check ${source}.`);
  process.exit(1);
}
wss.on('error', listenError);
httpServer.on('error', listenError);

httpServer.listen(port, host, () => {
  const base = 'http://' + address;
  log('SlowPan ready');
  log(`Control panel:           ${base}/control.html`);
  log(`OBS Browser Source URL:  ${base}/kenburns-slideshow.html`);
  log(`media dir: ${mediaRoot()}  (default collection: "${config.collection}")`);
});
