import { createServer } from 'node:http';
import { lstat, open } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { accepts, segment } from './policy.js';

const pages = new Set(['control.html', 'kenburns-slideshow.html', 'panel-client-sb.js', 'panel-core.js']);
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif',
};

export const isImage = name => segment(name) && mime[extname(name).toLowerCase()]?.startsWith('image/');

function unchanged(headers, etag, mtime) {
  const tags = headers['if-none-match'];
  if (tags !== undefined) {
    return tags.split(',').some(tag => tag.trim() === '*' || tag.trim().replace(/^W\//, '') === etag.slice(2));
  }
  return Date.parse(headers['if-modified-since']) >= Date.parse(mtime);
}

async function serve(req, res, path) {
  if (!(await lstat(path)).isFile()) return res.writeHead(404).end();
  const handle = await open(path, 'r');
  try {
    const info = await handle.stat({ bigint: true });
    if (!info.isFile()) return res.writeHead(404).end();
    const mtime = info.mtime.toUTCString();
    const etag = `W/"${info.ino}-${info.size}-${info.mtimeNs}-${info.ctimeNs}"`;
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('ETag', etag);
    res.setHeader('Last-Modified', mtime);
    if (unchanged(req.headers, etag, mtime)) return res.writeHead(304).end();
    res.writeHead(200, {
      'Content-Type': mime[extname(path).toLowerCase()],
      'Content-Length': info.size.toString(),
    });
    if (req.method === 'HEAD') return res.end();
    await pipeline(handle.createReadStream(), res);
  } finally {
    await handle.close();
  }
}

export function createHttp(settings, overlayDir, mediaRoot) {
  return createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (!accepts(settings, req.headers, req.headersDistinct)) return res.writeHead(403).end();
    if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    let parts;
    try { parts = req.url.split('?')[0].split('/').map(decodeURIComponent); }
    catch { return res.writeHead(400).end(); }
    const [root, route, folder, file] = parts;
    if (root !== '') return res.writeHead(400).end();
    try {
      if (parts.length === 2) {
        if (route === '' || route === 'control') {
          return res.writeHead(302, { location: route ? '/control.html' : '/kenburns-slideshow.html' }).end();
        }
        if (route === 'health') return res.writeHead(200, { 'X-SlowPan-Panel': '1' }).end('ok');
        if (pages.has(route)) return await serve(req, res, join(overlayDir, route));
      }
      if (route === 'media' && parts.length === 4 && segment(folder) && isImage(file)) {
        return await serve(req, res, join(mediaRoot(), folder, file));
      }
      res.writeHead(404).end();
    } catch (err) {
      if (res.destroyed) return;
      if (res.headersSent) return res.destroy();
      res.writeHead(['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM', 'ELOOP'].includes(err.code) ? 404 : 500).end();
    }
  });
}
