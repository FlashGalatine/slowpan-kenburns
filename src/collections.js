import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { isImage } from './http.js';
import { segment } from './policy.js';

export async function directoryKey(path) {
  try {
    const s = await stat(path, { bigint: true });
    return s.isDirectory() ? `${path}:${s.dev}:${s.ino}:${s.birthtimeNs}` : null;
  } catch { return null; }
}

// Version each URL by content. File metadata only decides when to re-read it.
// This also defeats a browser's decoded-image cache after a same-name edit.
async function version(path, cache, next) {
  const info = await stat(path, { bigint: true });
  if (!info.isFile()) return null;
  const key = `${info.dev}:${info.ino}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`;
  let entry = cache.get(path);
  if (entry?.key !== key) {
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(path)) hash.update(chunk);
    entry = { key, version: hash.digest('hex').slice(0, 24) };
  }
  next.set(path, entry);
  return entry.version;
}

export function scanner(log) {
  let cache = new Map();
  return async function scan(root) {
    const next = new Map();
    const manifests = Object.create(null);
    let linked = false;
    let available = true;
    const entries = path => readdir(path, { withFileTypes: true });
    try {
      const dirs = (await entries(root)).filter(d => segment(d.name) && (d.isDirectory() || d.isSymbolicLink()));
      for (const dir of dirs) {
        const folder = join(root, dir.name);
        if (dir.isSymbolicLink()) {
          linked = true;
          if (!await directoryKey(folder)) {
            log('Skipping unavailable collection link ' + dir.name);
            continue;
          }
        }
        try {
          const names = (await entries(folder)).filter(f => f.isFile() && isImage(f.name)).map(f => f.name).sort();
          const urls = [];
          for (const name of names) {
            try {
              const revision = await version(join(folder, name), cache, next);
              if (revision) urls.push(`/media/${encodeURIComponent(dir.name)}/${encodeURIComponent(name)}?v=${revision}`);
            } catch (err) { log('Skipping unreadable image. ' + err.message); }
          }
          manifests[dir.name] = urls;
        } catch (err) { log('Skipping unreadable collection. ' + err.message); }
      }
    } catch (err) {
      available = false;
      log('Media folder unavailable. ' + err.message);
    }
    cache = next;
    const collections = Object.keys(manifests).sort();
    return { linked, available, collections, manifests };
  };
}

export function selectCollection(wanted, { manifests, collections }) {
  if (manifests[wanted]?.length) return wanted;
  if (manifests.sample?.length) return 'sample';
  return collections.find(name => manifests[name].length) || '';
}
