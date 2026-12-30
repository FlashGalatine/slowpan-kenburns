import { isIP } from 'node:net';

const local = ['127.0.0.1', 'localhost', '::1'];
const dnsLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
const validName = value => typeof value === 'string' && value.length <= 253
  && (isIP(value) || value.split('.').every(part => dnsLabel.test(part)));
export const bracket = host => isIP(host) === 6 ? '[' + host + ']' : host;

export function listenSettings(raw, env = {}) {
  const host = env.SLOWPAN_HOST ?? raw.host ?? '127.0.0.1';
  const input = env.SLOWPAN_PORT ?? raw.port ?? 7090;
  const port = Number(input);
  if (!validName(host)) throw new Error('Invalid host. Check host and SLOWPAN_HOST.');
  if (!['string', 'number'].includes(typeof input) || !/^\d+$/.test(input) || !(port >= 1 && port <= 65535)) {
    throw new Error('Invalid port. Use 1–65535 in port or SLOWPAN_PORT.');
  }
  const lan = raw.allowLan === true;
  if (!local.includes(host.toLowerCase()) && !lan) {
    throw new Error('Non-loopback host requires allowLan and allowedHosts. Check host and SLOWPAN_HOST.');
  }
  const extra = lan ? raw.allowedHosts : [];
  if (lan && (!Array.isArray(extra) || !extra.length || !extra.every(validName))) {
    throw new Error('allowedHosts must list exact host names or IP addresses without ports.');
  }
  const hosts = new Set();
  for (const value of [...local, ...extra]) {
    const name = bracket(value.toLowerCase());
    hosts.add(name + ':' + port);
    if (port === 80) hosts.add(name);
  }
  return {
    host, port, hosts,
    warning: lan ? 'WARNING: LAN access enabled. Controls are unauthenticated. Trust every connected client.' : '',
    source: [env.SLOWPAN_HOST == null ? 'host' : 'SLOWPAN_HOST',
      env.SLOWPAN_PORT == null ? 'port' : 'SLOWPAN_PORT'].join(', '),
  };
}

// A browser must come from this exact authority. Native clients may omit Origin.
export function accepts(settings, headers, distinct) {
  const host = headers.host?.toLowerCase();
  if (!settings.hosts.has(host) || distinct?.host?.length > 1 || distinct?.origin?.length > 1) return false;
  if (headers.origin === undefined) return true;
  const origin = headers.origin.toLowerCase();
  const expected = 'http://' + host;
  return origin === expected || (settings.port === 80 && origin.replace(/:80$/, '') === expected.replace(/:80$/, ''));
}

export function segment(name) {
  return typeof name === 'string' && name.length > 0 && !/[. ]$/.test(name)
    && !/[\\/:\x00-\x1f]/.test(name);
}

export const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const fields = {
  collection: value => segment(value) && value.trim() === value,
  durationMs: Number.isFinite, transitionMs: Number.isFinite,
  zoomMin: Number.isFinite, zoomMax: Number.isFinite,
  order: value => value === 'random' || value === 'sequential',
};

export function validPatch(patch) {
  return record(patch) && Object.keys(patch).length > 0
    && Object.entries(patch).every(([key, value]) => Object.hasOwn(fields, key) && fields[key](value));
}
