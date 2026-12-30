// Required by default. A production-only install can explicitly request the
// eleven non-browser checks with --allow-missing-browser when the driver is absent.
import assert from 'node:assert/strict';
import { browserLab, openPage, painted } from './browser.mjs';
import { connect, fixture, startServer } from './test-lib.mjs';

let passed = 0, failed = 0, skipped = 0;
const checks = [];
const t = { after(fn) { checks.push(fn); } };
function check(label, ok) {
  if (ok) passed++;
  else failed++;
  console.log(ok ? 'PASS' : 'FAIL', label);
}

try {
  const dir = await fixture(t);
  const svc = await startServer(t, dir, { port: Number(process.env.SLOWPAN_PORT ?? 0) });
  console.log('Smoke server on test port', svc.port);
  const request = path => fetch(svc.http + path, { redirect: 'manual', signal: AbortSignal.timeout(5000) });
  const type = (res, mime) => res.status === 200 && res.headers.get('content-type')?.includes(mime);
  const overlay = await request('/kenburns-slideshow.html');
  check('overlay HTML', type(overlay, 'text/html'));
  check('overlay receives state events', (await overlay.text()).includes('svc:message'));
  check('Node transport script', type(await request('/panel-core.js'), 'javascript'));
  check('control panel HTML', type(await request('/control.html'), 'text/html'));
  check('sample JPEG', type(await request('/media/sample/01-slate.jpg'), 'image/jpeg'));
  const redirect = await request('/');
  check('root redirect', redirect.status === 302 && redirect.headers.get('location') === '/kenburns-slideshow.html');

  const client = await connect(t, svc.socket);
  const msg = await client.next('sync');
  const kb = msg.kenburns;
  check('initial sync', msg.type === 'sync');
  check('config and manifests', kb?.config && kb?.manifests);
  check('sample image count', kb?.manifests?.sample?.length === 6);
  check('same-origin sample URLs', kb?.manifests?.sample?.every(s => s.startsWith('/media/sample/')));
  check('default collection', kb?.config?.collection === 'sample');

  const lab = await browserLab(t, [svc.port], { allowMissing: process.argv.includes('--allow-missing-browser') });
  if (!lab) {
    console.log('SKIP image and panel checks (playwright-core missing)');
    skipped = 2;
  } else {
    console.log('Browser', lab.version);
    const source = await openPage(lab, svc.http + '/kenburns-slideshow.html');
    await painted(source);
    check('source paints a decoded image', true);
    const panel = await openPage(lab, svc.http + '/control.html');
    await panel.waitForFunction(() => document.querySelector('#dot.on') &&
      document.querySelector('#collection').value === 'sample');
    check('panel connects and selects sample', true);
  }
  assert.equal(svc.child.exitCode, null, 'server exited during checks');
} catch (err) {
  failed++;
  console.error(err);
} finally {
  for (const close of checks.reverse()) {
    try { await close(); } catch (err) { failed++; console.error(err); }
  }
}
console.log(`${passed} passed, ${failed} failed, ${skipped} skipped`);
if (failed || passed + skipped !== 13) process.exitCode = 1;
