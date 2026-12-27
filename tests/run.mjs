// Browser test suite for PTC Chart. No app build step: node tests/run.mjs
// Requires playwright-core (npm install) and a local Chrome/Chromium binary.
import { chromium } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIME = { '.html': 'text/html', '.js': 'application/javascript', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const failures = [];
function check(cond, msg) {
  if (cond) console.log('  PASS:', msg);
  else { failures.push(msg); console.log('  FAIL:', msg); }
}
function test(name, fn) {
  console.log('\n' + name);
  return fn();
}
function findChrome() {
  const candidates = [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].filter(Boolean);
  return candidates.find(p => fs.existsSync(p));
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  if (u.searchParams.get('status') === '500') { res.writeHead(500, { 'Content-Type': 'text/plain' }); return res.end('server error'); }
  const file = path.join(ROOT, u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname));
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const APP = `http://127.0.0.1:${server.address().port}/`;

const BASE = { EURUSD: 1.085, GBPUSD: 1.27, USDJPY: 155, XAUUSD: 3650 };

// Bars in the real biquote.io shape: newest first, forming candle marked isOpen:true.
function apiBars(base, tf = 5, opts = {}) {
  const step = tf * 60, now = Math.floor(Date.now() / 1000), slot = now - (now % step);
  const ageSteps = opts.ageSteps || 0;
  const last = slot - step * ageSteps;
  const out = [];
  for (let i = 299; i >= 0; i--) {
    const time = last - i * step;
    const o = base * (1 + Math.sin(i / 17) * 0.0005);
    const c = base * (1 + Math.sin((i + 1) / 17) * 0.0005);
    const bar = { openTime: new Date(time * 1000).toISOString(), open: o, high: Math.max(o, c) * 1.0002, low: Math.min(o, c) * 0.9998, close: c, isOpen: false };
    if (opts.formingClose != null && i === 0 && opts.includeForming !== false) bar.close = opts.formingClose;
    out.push(bar);
  }
  if (opts.includeForming !== false) out.unshift({
    openTime: new Date(last * 1000).toISOString(), open: base, high: base * 1.0002, low: base * 0.9998,
    close: opts.formingClose != null ? opts.formingClose : base, isOpen: true,
  });
  return out;
}

function mockFeed(page, opts = {}) {
  const counters = { ohlc: 0, quote: 0, aborted: 0, maxQuoteInFlight: 0 };
  let quoteInFlight = 0;
  page.on('requestfailed', r => { if (r.failure()?.errorText === 'net::ERR_ABORTED') counters.aborted++; });
  const tfOf = req => (new URL(req.url()).searchParams.get('interval') === '15m' ? 15 : 5);
  page.route('https://biquote.io/**', async route => {
    const req = route.request(), url = new URL(req.url()), sym = url.pathname.split('/')[2];
    const base = opts.base && opts.base[sym] != null ? opts.base[sym] : (BASE[sym] || 1.1);
    if (url.pathname.endsWith('/ohlc')) {
      counters.ohlc++;
      const delay = typeof opts.ohlcDelay === 'function' ? opts.ohlcDelay(sym) : (opts.ohlcDelay || 0);
      if (delay) await sleep(delay);
      if (opts.ohlcHang) return;
      if (opts.ohlcFail) return route.fulfill({ status: 503, contentType: 'application/json', body: '{"message":"down"}' }).catch(() => {});
      const body = typeof opts.ohlcBody === 'function'
        ? opts.ohlcBody(sym, base, tfOf(req))
        : { bars: apiBars(base, tfOf(req), opts) };
      try { await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) }); } catch {}
    } else {
      counters.quote++;
      quoteInFlight++;
      counters.maxQuoteInFlight = Math.max(counters.maxQuoteInFlight, quoteInFlight);
      if (opts.quoteDelay) await sleep(opts.quoteDelay);
      quoteInFlight--;
      if (opts.quoteHang) return;
      if (opts.quoteFail) return route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }).catch(() => {});
      const body = typeof opts.quoteBody === 'function' ? opts.quoteBody(base) : { last: base, mid: base, quoteAgeSeconds: 0, stale: false, marketState: 'open' };
      try { await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) }); } catch {}
    }
  });
  return counters;
}

const chrome = findChrome();
const browser = await chromium.launch({ ...(chrome ? { executablePath: chrome } : {}), headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const ctx = async (viewport = { width: 1280, height: 800 }) => browser.newContext({ viewport, permissions: ['clipboard-read', 'clipboard-write'] });

await test('1. Slow fetch: pair/timeframe changes cancel old requests and never lose a change', async () => {
  const c = await ctx(); const page = await c.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const n = mockFeed(page, { ohlcDelay: sym => sym === 'EURUSD' ? 1200 : 50 });
  await page.goto(APP, { waitUntil: 'domcontentloaded' });
  await page.selectOption('#pair', 'GBP/USD');
  await page.selectOption('#pair', 'USD/JPY');
  await page.click('.seg button[data-tf="15"]');
  await sleep(1500);
  const s = await page.evaluate(() => ({ pair: st.pair, tf: st.tf, close: lastBar.close, mode, busy }));
  check(s.pair === 'USD/JPY' && s.tf === 15 && Math.abs(s.close - 155) < 0.3 && s.mode === 'live' && !s.busy, `final state USD/JPY 15m live (${JSON.stringify(s)})`);
  check(n.aborted >= 2, `old in-flight requests aborted (${n.aborted})`);
  check(errors.length === 0, 'no page errors');
  await c.close();
});

await test('2. 8s timeout on hanging fetch, busy released in finally, one tick at a time', async () => {
  const c = await ctx(); const page = await c.newPage();
  mockFeed(page);
  await page.goto(APP, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => mode === 'live' && !busy && !ticking);
  await page.unroute('https://biquote.io/**');
  await page.route('https://biquote.io/api/EURUSD?*', () => {});
  const t0 = Date.now();
  await page.evaluate(() => tick());
  const ms = Date.now() - t0;
  const s = await page.evaluate(() => ({ ticking, busy, mode, quoteBroken }));
  check(ms >= 7800 && ms < 10000, `hanging quote times out near 8s (${ms}ms)`);
  check(!s.ticking && !s.busy && s.mode === 'live' && s.quoteBroken, `finally released locks, no sample fallback (${JSON.stringify(s)})`);
  await c.close();

  const c2 = await ctx(); const p2 = await c2.newPage();
  const n2 = mockFeed(p2, { quoteDelay: 400 });
  await p2.goto(APP, { waitUntil: 'domcontentloaded' });
  await p2.waitForFunction(() => mode === 'live' && !busy && !ticking);
  await p2.evaluate(() => { for (let i = 0; i < 6; i++) tick(); });
  await sleep(700);
  check(n2.maxQuoteInFlight === 1 && await p2.evaluate(() => !ticking), `only one tick in flight (max=${n2.maxQuoteInFlight})`);
  await c2.close();
});

await test('3. Three states: live, stale/closed (real candles), sample only when no real bars', async () => {
  // stale/closed: real bars displayed with adapted banner, copy blocked
  const c = await ctx({ width: 360, height: 740 }); const page = await c.newPage();
  mockFeed(page, { ageSteps: 30, quoteBody: () => ({ stale: true, marketState: 'closed', quoteAgeSeconds: 300 }) });
  await page.goto(APP, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!lastBar && !busy);
  let s = await page.evaluate(() => ({
    mode, close: lastBar.close, staleWarn: !$('#stalewarn').hidden, sampleWarn: !$('#samplewarn').hidden,
    text: $('#stalewarn').textContent.trim(), copies: [...document.querySelectorAll('#panel .copy,#copyall')].every(b => b.disabled),
    scrollW: document.documentElement.scrollWidth,
  }));
  check(s.mode === 'stale' && s.staleWarn && !s.sampleWarn && s.copies && s.scrollW <= 360 && Math.abs(s.close - 1.085) < 0.01, `stale/closed shows real candles + banner at 360px (${JSON.stringify(s)})`);

  // /ohlc failure after real candles were loaded -> keep real candles in stale mode, not invented
  await page.unroute('https://biquote.io/**');
  mockFeed(page, { ohlcFail: true, quoteFail: true });
  await page.click('#go');
  await page.waitForFunction(() => !busy);
  s = await page.evaluate(() => ({ mode, close: lastBar.close, sampleWarn: !$('#samplewarn').hidden, staleWarn: !$('#stalewarn').hidden }));
  check(s.mode === 'stale' && !s.sampleWarn && s.staleWarn && Math.abs(s.close - 1.085) < 0.01, `failed /ohlc reuses cached real candles, not sample (${JSON.stringify(s)})`);
  await c.close();

  // no real bars ever available -> sample
  const c2 = await ctx(); const p2 = await c2.newPage();
  mockFeed(p2, { ohlcFail: true, quoteFail: true });
  await p2.goto(APP, { waitUntil: 'domcontentloaded' });
  await p2.waitForFunction(() => !!lastBar && !busy);
  s = await p2.evaluate(() => ({ mode, sampleWarn: !$('#samplewarn').hidden, staleWarn: !$('#stalewarn').hidden, copies: [...document.querySelectorAll('#panel .copy,#copyall')].every(b => b.disabled) }));
  check(s.mode === 'sample' && s.sampleWarn && !s.staleWarn && s.copies, `sample only when no real bars exist (${JSON.stringify(s)})`);
  await c2.close();
});

await test('4. Quote failure shows "cotation interrompue", recovers only on a healthy quote', async () => {
  const c = await ctx(); const page = await c.newPage();
  mockFeed(page);
  await page.goto(APP, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => mode === 'live' && !busy && !ticking);
  await page.unroute('https://biquote.io/**');
  mockFeed(page, { quoteFail: true });
  await page.evaluate(() => tick());
  await page.waitForFunction(() => quoteBroken === true);
  let s = await page.evaluate(() => ({
    mode, quoteBroken, label: $('#statusText').textContent, quotewarn: !$('#quotewarn').hidden,
    sampleWarn: !$('#samplewarn').hidden, copies: [...document.querySelectorAll('#panel .copy,#copyall')].every(b => b.disabled),
  }));
  check(s.mode === 'live' && s.quoteBroken && s.label === 'cotation interrompue' && s.quotewarn && !s.sampleWarn && s.copies, `tick failure ≠ sample (${JSON.stringify(s)})`);
  await page.evaluate(() => navigator.clipboard.writeText('SENTINEL').catch(() => {}));
  await page.click('#copyall', { force: true }).catch(() => {});
  check(await page.evaluate(() => navigator.clipboard.readText()) === 'SENTINEL', 'copy blocked while quote is interrupted');

  // Advance to a new candle while quote is broken, then restore a healthy quote
  await page.evaluate(() => { lastClosedBar.time -= 300; });
  await page.unroute('https://biquote.io/**');
  mockFeed(page);
  await page.waitForFunction(() => !ticking);
  await page.evaluate(() => tick());
  await page.waitForFunction(() => quoteBroken === false);
  s = await page.evaluate(() => ({
    mode, quoteBroken, levelsStale, refreshWarn: !$('#refreshwarn').hidden,
    text: $('#refreshwarn').textContent.trim(),
    copies: [...document.querySelectorAll('#panel .copy,#copyall')].every(b => b.disabled),
  }));
  check(s.mode === 'live' && !s.quoteBroken && s.levelsStale && s.refreshWarn && /Niveaux à actualiser/.test(s.text) && s.copies, `healthy quote restores live with refresh banner (${JSON.stringify(s)})`);
  await page.click('#go');
  await page.waitForFunction(() => !busy && !levelsStale);
  check(await page.evaluate(() => !$('#panel .copy').disabled), 'Refresh clears the banner and re-enables copy');
  await c.close();
});

await test('5. Levels use closed candles; /ohlc without forming candle allows copy after Refresh', async () => {
  const c = await ctx(); const page = await c.newPage();
  mockFeed(page, { formingClose: 1.085 * 3 });
  await page.goto(APP, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => mode === 'live' && !busy && !ticking);
  let s = await page.evaluate(() => ({ last: lastA.last, closed: lastClosedBar.close, forming: lastBar.close }));
  check(Math.abs(s.last - 1.085) < 0.01 && Math.abs(s.closed - s.last) < 1e-9 && s.forming > 3, `levels from last closed candle only (${JSON.stringify(s)})`);

  // Now /ohlc does not include the forming candle and a new candle has started
  await page.evaluate(() => { lastClosedBar.time -= 300; levelsStale = true; status(); });
  await page.unroute('https://biquote.io/**');
  mockFeed(page, { includeForming: false });
  await page.click('#go');
  await page.waitForFunction(() => !busy && mode === 'live');
  s = await page.evaluate(() => ({
    levelsStale, refreshHidden: $('#refreshwarn').hidden, lastClosedTime: lastClosedBar.time,
    lastBarTime: lastBar.time, copies: [...document.querySelectorAll('#panel .copy,#copyall')].every(b => b.disabled),
  }));
  check(!s.levelsStale && s.refreshHidden && !s.copies, `/ohlc without forming candle: copy possible after Refresh (${JSON.stringify(s)})`);
  await c.close();
});

await test('6. Offline app shell + service worker caching rules', async () => {
  const c = await ctx(); const page = await c.newPage();
  mockFeed(page);
  await page.goto(APP, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => mode === 'live' && !busy && !ticking);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.unroute('https://biquote.io/**');
  await c.setOffline(true);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await sleep(300);
  let s = await page.evaluate(() => ({ hasLib: typeof LightweightCharts !== 'undefined', mode, staleWarn: !$('#stalewarn').hidden, copies: [...document.querySelectorAll('#panel .copy,#copyall')].every(b => b.disabled) }));
  check(s.hasLib && s.mode === 'stale' && s.staleWarn && s.copies, `offline reload uses cached real bars + local library (${JSON.stringify(s)})`);

  await c.setOffline(false);
  await page.evaluate(async () => { const cache = await caches.open('ptc-shell-v3'); await cache.delete('./index.html'); });
  const resp = await page.goto(APP + '?status=500', { waitUntil: 'domcontentloaded' });
  const cached = await page.evaluate(async () => { const cache = await caches.open('ptc-shell-v3'); return !!(await cache.match('./index.html')); });
  check(resp.status() === 500 && !cached, 'non-ok navigation is not cached');
  await c.close();
});

await test('7. Copy click re-checks newCandleSince() and refuses to copy on a closed candle', async () => {
  const c = await ctx(); const page = await c.newPage();
  mockFeed(page);
  await page.goto(APP, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => mode === 'live' && !busy && !ticking);
  await page.evaluate(() => { tick = () => {}; }); // isolate the click-time check from the poll timer

  // Normal copy still works when no candle has closed since the levels were computed
  await page.evaluate(() => navigator.clipboard.writeText('SENTINEL').catch(() => {}));
  const expected = await page.getAttribute('#panel .copy', 'data-copy');
  await page.click('#panel .copy');
  check(await page.evaluate(() => navigator.clipboard.readText()) === expected, `copy works with fresh levels (${expected})`);

  // A candle closes after the levels were computed, before any tick ran
  await page.evaluate(() => { lastClosedBar.time -= 300; });
  await page.evaluate(() => navigator.clipboard.writeText('SENTINEL').catch(() => {}));
  await page.click('#panel .copy');
  let s = await page.evaluate(async () => ({
    levelsStale, refreshWarn: !$('#refreshwarn').hidden,
    copies: [...document.querySelectorAll('#panel .copy,#copyall')].every(b => b.disabled),
    clip: await navigator.clipboard.readText(),
  }));
  check(s.levelsStale && s.refreshWarn && s.copies && s.clip === 'SENTINEL', `copy click detects closed candle, blocks copy and flags refresh (${JSON.stringify(s)})`);

  // Same guard on the "Copy order ticket" button
  await page.click('#go');
  await page.waitForFunction(() => !busy && !levelsStale);
  await page.evaluate(() => { lastClosedBar.time -= 300; navigator.clipboard.writeText('SENTINEL').catch(() => {}); });
  await page.click('#copyall');
  s = await page.evaluate(async () => ({ levelsStale, clip: await navigator.clipboard.readText() }));
  check(s.levelsStale && s.clip === 'SENTINEL', `Copy order ticket also re-checks newCandleSince() (${JSON.stringify(s)})`);
  await c.close();
});

if (process.argv.includes('--live')) {
  await test('Live API probe: does /ohlc include the forming candle?', async () => {
    const r = await fetch('https://biquote.io/api/EURUSD/ohlc?interval=5m&limit=5');
    const j = await r.json();
    const open = (j.bars || []).filter(b => b.isOpen === true);
    console.log('  API /ohlc bars:', j.bars?.length, '| isOpen:true bars:', open.length, '| first:', j.bars?.[0]?.openTime);
    check(Array.isArray(j.bars) && open.length === 1 && j.bars.length > 1, 'live /ohlc includes the forming candle with isOpen:true');
  });
}

await browser.close();
server.close();
console.log(failures.length ? `\n${failures.length} FAILED` : '\nALL PASS');
process.exit(failures.length ? 1 : 0);
