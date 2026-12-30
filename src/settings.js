import { randomUUID } from 'node:crypto';
import { readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { record, validPatch } from './policy.js';

export const defaults = {
  host: '127.0.0.1', port: 7090, mediaDir: './collections',
  collection: 'sample', order: 'random', durationMs: 8000, transitionMs: 1500,
  zoomMin: 1, zoomMax: 1.25,
};

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function playback(raw) {
  const c = { ...defaults, ...raw };
  const zoomMin = clamp(c.zoomMin, 1, 2);
  return {
    collection: c.collection, order: c.order,
    durationMs: clamp(c.durationMs, 2000, 30000),
    transitionMs: clamp(c.transitionMs, 200, 5000),
    zoomMin, zoomMax: clamp(c.zoomMax, zoomMin, 2.5),
  };
}

async function contents(path) {
  try { return await readFile(path, 'utf8'); }
  catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

export async function readConfig(path) {
  const bytes = await contents(path);
  const raw = bytes === null ? {} : JSON.parse(bytes.replace(/^\uFEFF/, ''));
  if (!record(raw)) throw new Error('Expected a configuration object');
  const { collection, order, durationMs, transitionMs, zoomMin, zoomMax, mediaDir } = { ...defaults, ...raw };
  if (!validPatch({ collection, order, durationMs, transitionMs, zoomMin, zoomMax }) ||
      typeof mediaDir !== 'string' || !mediaDir.trim() || mediaDir.includes('\0')) {
    throw new Error('Invalid playback or media settings');
  }
  return { raw, bytes };
}

// Keep the temporary file on the same volume. Check for an editor save while
// preparing the replacement, and never publish a failed write to the clients.
export async function saveConfig(path, raw, previous, replace = rename) {
  const tmp = path + '.' + randomUUID() + '.tmp';
  const bytes = JSON.stringify(raw, null, 2) + '\n';
  try {
    await writeFile(tmp, bytes, { flag: 'wx', mode: 0o600 });
    if (await contents(path) !== previous) throw new Error('Configuration changed during save');
    await replace(tmp, path);
    return bytes;
  } finally {
    await unlink(tmp).catch(err => { if (err.code !== 'ENOENT') throw err; });
  }
}
