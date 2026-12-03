#!/usr/bin/env node
/**
 * Brainerce storefront behaviour check.
 *
 * Drives a real browser against ANY storefront (the starter, a vibe-coded store,
 * localhost, or a live shop) and checks that the cart and checkout BEHAVE
 * correctly. It does not judge design: it never looks at colours, fonts or
 * layout, only at what happens when a shopper uses the store.
 *
 *   curl -O https://brainerce.com/verify-storefront.mjs
 *   node verify-storefront.mjs --url https://shop.example.com
 *   node verify-storefront.mjs --url http://localhost:3000 --viewport 390x844 --locale he-IL --slow
 *
 * (A scaffolded starter store already has this file at scripts/verify-storefront.mjs and runs it with
 * `npm run verify:storefront -- --url http://localhost:3000`.)
 *
 * Needs Playwright with a Chromium build:  npm i -D playwright && npx playwright install chromium
 *
 * It adds items to an ANONYMOUS cart inside a throwaway browser profile and
 * navigates to the checkout page to inspect it. It never submits an order, never
 * enters payment details and never logs in.
 *
 * Options
 *   --url <base>          storefront base URL (default http://localhost:3000)
 *   --product <path>      product page path (default: discovered from the home page)
 *   --cart <path>         cart page path (default /cart)
 *   --checkout <path>     checkout page path (default /checkout)
 *   --viewport WxH        default 1440x900 (use 390x844 for a phone)
 *   --locale <tag>        browser locale, e.g. he-IL (default en-US)
 *   --slow                emulate a slow mobile network (150ms RTT, 1.6 Mbps) and verify it took effect
 *   --cpu <n>             CPU slowdown factor (default 1; 4 with --slow)
 *   --only a,b            run only the named checks
 *   --json                print a JSON report instead of the table
 *   --headed              show the browser
 *
 * Exit code 1 when any check FAILs. WARN means "worth fixing, not a hard rule".
 *
 * If the storefront uses the Brainerce cart store (`brainerce/react`), the page
 * exposes a read-only debug handle `window.__brainerce.cart` (status, pending
 * writes, item count: never tokens or cart bodies). The checks use it when it
 * exists and fall back to what the shopper can see and to network traffic when
 * it does not, so they also work on stores that do not use our library.
 */
import { createRequire } from 'node:module';
import path from 'node:path';

// ---------------------------------------------------------------- arguments
const argv = process.argv.slice(2);
function opt(name, fallback) {
  const i = argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  const v = argv[i + 1];
  return v === undefined || v.startsWith('--') ? true : v;
}
const BASE = String(opt('url', 'http://localhost:3000')).replace(/\/$/, '');
const [VW, VH] = String(opt('viewport', '1440x900'))
  .split('x')
  .map((n) => parseInt(n, 10));
const LOCALE = String(opt('locale', 'en-US'));
const SLOW = Boolean(opt('slow', false));
const CPU = Number(opt('cpu', SLOW ? 4 : 1));
const ONLY = opt('only', null) ? String(opt('only')).split(',') : null;
const AS_JSON = Boolean(opt('json', false));
const HEADED = Boolean(opt('headed', false));
const CART_PATH = String(opt('cart', '/cart'));
const CHECKOUT_PATH = String(opt('checkout', '/checkout'));
const PRODUCT_PATH = opt('product', null);
const IS_PHONE = VW <= 600;
const TIMEOUT = SLOW ? 45000 : 20000;
const NET = { latency: 150, down: (1.6 * 1024 * 1024) / 8, up: (750 * 1024) / 8 };

// Names a shopper would see, English and Hebrew. Matched against ACCESSIBLE NAMES,
// not class names, so any design works.
const ADD_RE = /add to (cart|bag|basket)|הוספה לסל|הוסף לסל|הוספה לעגלה|הוסף לעגלה/i;
const INC_RE = /increase|increment|plus|more|הגדל|עוד|^\+$|^＋$/i;
const DEC_RE = /decrease|decrement|minus|less|הפחת|פחות|^[-−–]$/i;
const CHECKOUT_RE = /checkout|proceed to (payment|checkout)|המשך לתשלום|לתשלום|סיום הזמנה|לקופה/i;
const RETRY_RE = /retry|try again|reload|נסה שוב|נסו שוב|טען מחדש|רענן/i;
const EMPTY_SRC =
  '(cart is empty|your cart is empty|no items in (your )?cart|הסל שלכם ריק|הסל שלך ריק|העגלה ריקה|הסל ריק|העגלה שלך ריקה)';
const ERROR_SRC = '(error|failed|something went wrong|שגיאה|נכשל|משהו השתבש|לא הצלחנו)';

// ------------------------------------------------------------- playwright
async function loadChromium() {
  for (const base of [import.meta.url, path.join(process.cwd(), 'noop.js')]) {
    const req = createRequire(base);
    for (const name of ['playwright', '@playwright/test', 'playwright-core']) {
      try {
        const m = req(name);
        if (m && m.chromium) return m.chromium;
      } catch {
        /* try the next one */
      }
    }
  }
  console.error(
    'Playwright was not found. Install it: npm i -D playwright && npx playwright install chromium'
  );
  process.exit(2);
}

// ------------------------------------------------------------------ report
const results = [];
function record(id, title, status, detail, evidence) {
  results.push({ id, title, status, detail, evidence: evidence ?? null });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Cart API traffic only (fetch/xhr), never page documents.
const isCartApi = (u, rt) =>
  (rt === 'fetch' || rt === 'xhr') &&
  /\/cart(\/|\?|$)/.test(new URL(u).pathname) &&
  !/\/customers\/me\/cart/.test(u);

function attachNetworkLog(page) {
  const log = { reqs: [], bodies: [] };
  page.on('request', (req) => {
    if (isCartApi(req.url(), req.resourceType())) {
      log.reqs.push({
        id: req,
        m: req.method(),
        url: req.url(),
        t: Date.now(),
        end: null,
        status: null,
      });
    }
  });
  page.on('response', async (res) => {
    const req = res.request();
    const entry = log.reqs.find((r) => r.id === req);
    if (!entry) return;
    entry.end = Date.now();
    entry.status = res.status();
    try {
      const body = await res.json();
      if (body && Array.isArray(body.items))
        log.bodies.push({ t: Date.now(), m: req.method(), url: req.url(), body });
    } catch {
      /* not JSON */
    }
  });
  page.on('requestfailed', (req) => {
    const entry = log.reqs.find((r) => r.id === req);
    if (entry) {
      entry.end = Date.now();
      entry.status = 0;
    }
  });
  return log;
}
const writesOf = (log, since = 0) =>
  log.reqs.filter((r) => r.t >= since && r.m !== 'GET' && r.m !== 'OPTIONS');
const readsOf = (log, since = 0) => log.reqs.filter((r) => r.t >= since && r.m === 'GET');
const brief = (r) =>
  `${r.m} ${new URL(r.url).pathname.replace(/^.*\/cart/, '/cart')}${r.status != null ? ` -> ${r.status}` : ''}`;

async function idle(page, log, quietMs = 1500, max = TIMEOUT) {
  const start = Date.now();
  let lastActivity = Date.now();
  let seen = log.reqs.length;
  while (Date.now() - start < max) {
    await sleep(150);
    const pending = log.reqs.some((r) => r.end == null);
    if (log.reqs.length !== seen || pending) {
      seen = log.reqs.length;
      lastActivity = Date.now();
    }
    if (!pending && Date.now() - lastActivity >= quietMs) return true;
  }
  return false;
}

async function handle(page) {
  return page.evaluate(() => {
    const h = window.__brainerce && window.__brainerce.cart;
    if (!h) return null;
    const call = (f) => {
      try {
        return h[f]();
      } catch {
        return null;
      }
    };
    return {
      status: call('status'),
      pending: call('pendingCount'),
      syncing: call('isSyncing'),
      itemCount: call('itemCount'),
      writesSent: call('writesSent'),
      lastErrorCode: call('lastErrorCode'),
    };
  });
}

// Shopper-visible helpers -------------------------------------------------
async function visibleButtons(page, re, scope = 'main') {
  const loc = page.locator(`${scope} button, ${scope} [role="button"]`);
  const n = await loc.count();
  const out = [];
  for (let i = 0; i < n; i++) {
    const el = loc.nth(i);
    if (!(await el.isVisible().catch(() => false))) continue;
    const name = (
      (await el.getAttribute('aria-label')) ||
      (await el.innerText().catch(() => '')) ||
      ''
    ).trim();
    if (name && name.length <= 40 && re.test(name)) out.push({ el, name });
  }
  return out;
}

// Click the way a shopper does: bring the control into view, make sure NOTHING is on top of it at its
// centre, then use a real mouse click. Pages differ (sticky headers, scroll-driven sections), so a few
// scroll positions are tried; a control that is covered in all of them is reported as such.
async function clickAt(page, el) {
  const scrollers = [
    (e) => e.scrollIntoView({ block: 'nearest', inline: 'nearest' }),
    (e) => e.scrollIntoView({ block: 'center', inline: 'center' }),
    (e) => e.scrollIntoView({ block: 'start', inline: 'nearest' }),
    (e) => e.scrollIntoView({ block: 'end', inline: 'nearest' }),
  ];
  let coveredBy = null;
  for (const scroll of scrollers) {
    await el.evaluate(scroll).catch(() => {});
    await page.waitForTimeout(150);
    const box = await el.boundingBox();
    if (!box || box.width < 2 || box.height < 2) continue;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const hit = await el.evaluate(
      (e, pt) => {
        if (pt.y < 0 || pt.y > innerHeight || pt.x < 0 || pt.x > innerWidth)
          return { ok: false, by: 'outside the viewport' };
        const top = document.elementFromPoint(pt.x, pt.y);
        if (top && (top === e || e.contains(top) || top.contains(e))) return { ok: true };
        return {
          ok: false,
          by: top
            ? `${top.tagName.toLowerCase()}${top.className && typeof top.className === 'string' ? '.' + top.className.split(' ')[0] : ''}`
            : 'nothing',
        };
      },
      { x, y }
    );
    if (hit.ok) {
      await page.mouse.click(x, y);
      return;
    }
    coveredBy = hit.by;
  }
  throw new Error(
    `control is covered by ${coveredBy || 'another element'} at every scroll position`
  );
}

// Anchors to a path that a shopper could really click right now (inside the viewport and not covered).
async function clickableLinks(page, hrefEndsWith) {
  const loc = page.locator(`a[href$="${hrefEndsWith}"], a[href*="${hrefEndsWith}?"]`);
  const n = await loc.count();
  const out = [];
  for (let i = 0; i < n; i++) {
    const el = loc.nth(i);
    if (!(await el.isVisible().catch(() => false))) continue;
    const ok = await el
      .evaluate((e) => {
        const r = e.getBoundingClientRect();
        if (
          r.width < 4 ||
          r.height < 4 ||
          r.bottom < 0 ||
          r.top > innerHeight ||
          r.right < 0 ||
          r.left > innerWidth
        )
          return false;
        const top = document.elementFromPoint(
          Math.min(Math.max(r.x + r.width / 2, 1), innerWidth - 1),
          Math.min(Math.max(r.y + r.height / 2, 1), innerHeight - 1)
        );
        return Boolean(top && (top === e || e.contains(top) || top.contains(e)));
      })
      .catch(() => false);
    if (ok) out.push(el);
  }
  return out;
}

async function findProductPath(page) {
  if (PRODUCT_PATH && PRODUCT_PATH !== true) return String(PRODUCT_PATH);
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded', timeout: TIMEOUT });
  await page.waitForTimeout(1500);
  const href = await page.evaluate(() => {
    const a = [...document.querySelectorAll('a[href]')].find(
      (x) =>
        /\/products?\/[^/?#]+/.test(x.getAttribute('href')) &&
        !/\/products?\/?$/.test(x.getAttribute('href'))
    );
    return a ? a.getAttribute('href') : null;
  });
  if (!href) throw new Error('no product link found on the home page; pass --product /path');
  return new URL(href, BASE).pathname;
}

// The "add to cart" button appears once the page has hydrated: slow on a cold dev server and on a slow
// network. Wait for it (up to about 20 seconds) instead of guessing a delay.
async function waitForAddButtons(page) {
  let adds = [];
  for (let i = 0; i < 80 && !adds.length; i++) {
    await page.waitForTimeout(i === 0 ? 800 : 250);
    adds = await visibleButtons(page, ADD_RE, 'body');
    if (!adds.length) {
      const byRole = page.getByRole('button', { name: ADD_RE }).first();
      if (await byRole.isVisible().catch(() => false)) adds = [{ el: byRole, name: 'add' }];
    }
  }
  return adds;
}

async function addToCartFromProduct(page, productPath) {
  await page.goto(BASE + productPath, { waitUntil: 'domcontentloaded', timeout: TIMEOUT });
  const adds = await waitForAddButtons(page);
  if (!adds.length) throw new Error('no "add to cart" button found on ' + productPath);
  // The click must really reach the store: wait for the write it triggers.
  let sent = false;
  const onReq = (r) => {
    if (r.method() === 'POST' && isCartApi(r.url(), r.resourceType())) sent = true;
  };
  page.on('request', onReq);
  try {
    await clickAt(page, adds[0].el);
    for (let i = 0; i < 40 && !sent; i++) await sleep(150);
  } finally {
    page.off('request', onReq);
  }
  if (!sent)
    throw new Error(
      'clicking "add to cart" sent no cart request (the product may need a variant or option chosen first)'
    );
}

// Init script: records what the cart page SHOWS from the first moment of load.
const SAMPLER = `(() => {
  const EMPTY = new RegExp(${JSON.stringify(EMPTY_SRC)}, 'i');
  const INC = ${INC_RE.toString()};
  const vf = (window.__vf = { states: [], emptySeen: false, itemsSeen: false, emptyAt: null, itemsAt: null, statusSeq: [] });
  let last = '';
  const sample = () => {
    const h = window.__brainerce && window.__brainerce.cart;
    let status = null;
    try { status = h ? h.status() : null; } catch {}
    const main = document.querySelector('main') || document.body;
    if (!main) return;
    const text = main.innerText || '';
    const emptyVisible = EMPTY.test(text);
    let itemsVisible = false;
    for (const b of main.querySelectorAll('button,[role=button]')) {
      const n = (b.getAttribute('aria-label') || b.innerText || '').trim();
      if (n && n.length <= 40 && INC.test(n) && b.offsetParent !== null) { itemsVisible = true; break; }
    }
    const key = status + '|' + emptyVisible + '|' + itemsVisible;
    if (key === last) return;
    last = key;
    const t = Math.round(performance.now());
    vf.states.push({ t, status, emptyVisible, itemsVisible });
    if (status && vf.statusSeq[vf.statusSeq.length - 1] !== status) vf.statusSeq.push(status);
    if (emptyVisible && !vf.emptySeen) { vf.emptySeen = true; vf.emptyAt = t; }
    if (itemsVisible && !vf.itemsSeen) { vf.itemsSeen = true; vf.itemsAt = t; }
  };
  const start = () => {
    new MutationObserver(sample).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true });
    sample();
    const loop = () => { sample(); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();`;

// ------------------------------------------------------------------ checks
async function main() {
  const chromium = await loadChromium();
  const browser = await chromium.launch({ headless: !HEADED });
  const context = await browser.newContext({
    viewport: { width: VW, height: VH },
    locale: LOCALE,
    ignoreHTTPSErrors: true,
    isMobile: IS_PHONE,
    hasTouch: IS_PHONE,
  });
  context.setDefaultTimeout(TIMEOUT);
  await context.addInitScript(SAMPLER);

  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  let throttle = { requested: SLOW, effective: null, measuredRttMs: null };
  if (SLOW) {
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: NET.latency,
      downloadThroughput: NET.down,
      uploadThroughput: NET.up,
    });
  }
  if (CPU > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });

  const want = (id) => !ONLY || ONLY.includes(id);
  let net = attachNetworkLog(page);
  let productPath;

  try {
    productPath = await findProductPath(page);
  } catch (e) {
    record('setup', 'Discover a product page', 'FAIL', String(e.message));
    return finish(browser, throttle);
  }

  if (SLOW) {
    // Prove the throttle took effect: a tiny request must take at least ~the RTT we asked for.
    const rtts = [];
    for (let i = 0; i < 3; i++) {
      rtts.push(
        await page.evaluate(async (u) => {
          const t = performance.now();
          try {
            await fetch(u, { method: 'HEAD', cache: 'no-store' });
          } catch {}
          return performance.now() - t;
        }, `${BASE}/favicon.ico?vf=${Date.now()}${i}`)
      );
    }
    const med = rtts.sort((a, b) => a - b)[1];
    throttle = {
      requested: true,
      effective: med >= NET.latency * 0.8,
      measuredRttMs: Math.round(med),
    };
    record(
      'throttle',
      'Network throttle took effect',
      throttle.effective ? 'PASS' : 'FAIL',
      `median probe RTT ${Math.round(med)}ms vs requested ${NET.latency}ms`,
      throttle
    );
  }

  // Seed the cart: the first add creates a server cart, the second is the measured one.
  try {
    await addToCartFromProduct(page, productPath);
    await idle(page, net);
  } catch (e) {
    record('setup', 'Add a product to the cart through the UI', 'FAIL', String(e.message));
    return finish(browser, throttle);
  }

  // 1. Navigation must not reload the document ---------------------------------
  if (want('nav-no-reload')) {
    try {
      await page.goto(BASE + productPath, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(1500);
      await page.evaluate(() => {
        window.scrollTo(0, 0);
        window.__vfMarker = 'alive';
      });
      // A link that is really clickable; on a phone the cart is often reached through a drawer, so
      // open the header's cart control first when no link is clickable.
      let links = await clickableLinks(page, CART_PATH);
      if (!links.length) {
        const opener = await visibleButtons(page, /cart|basket|bag|סל|עגלה|הזמנה/i, 'header');
        if (opener.length) {
          await clickAt(page, opener[0].el);
          await page.waitForTimeout(900);
          links = await clickableLinks(page, CART_PATH);
        }
      }
      let viaFallback = false;
      if (!links.length) {
        // The cart is only reachable through something this check cannot open (a drawer with its own
        // animation, a hidden menu). The property being tested is "an internal header link does not
        // reload the page", so any clickable internal link in the header or nav proves it.
        const here = new URL(page.url()).pathname;
        const candidates = await page.locator('header a[href^="/"], nav a[href^="/"]').all();
        for (const c of candidates) {
          const href = (await c.getAttribute('href')) || '';
          if (!href || href.startsWith('//') || href === here) continue;
          const ok = await c
            .evaluate((e) => {
              const r = e.getBoundingClientRect();
              if (r.width < 4 || r.height < 4 || r.bottom < 0 || r.top > innerHeight) return false;
              const t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
              return Boolean(t && (t === e || e.contains(t) || t.contains(e)));
            })
            .catch(() => false);
          if (ok) {
            links = [c];
            viaFallback = true;
            break;
          }
        }
      }
      if (!links.length) {
        // On a phone the navigation sits behind a menu button: open it, then look again.
        const menuButtons = await visibleButtons(page, /menu|navigation|תפריט/i, 'body');
        if (menuButtons.length) {
          await clickAt(page, menuButtons[0].el);
          await page.waitForTimeout(900);
          const here = new URL(page.url()).pathname;
          const candidates = await page.locator('a[href^="/"]').all();
          for (const c of candidates) {
            const href = (await c.getAttribute('href')) || '';
            if (!href || href.startsWith('//') || href === here) continue;
            const ok = await c
              .evaluate((e) => {
                const r = e.getBoundingClientRect();
                if (r.width < 4 || r.height < 4 || r.bottom < 0 || r.top > innerHeight)
                  return false;
                const t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
                return Boolean(t && (t === e || e.contains(t) || t.contains(e)));
              })
              .catch(() => false);
            if (ok) {
              links = [c];
              viaFallback = true;
              break;
            }
          }
        }
      }
      if (!links.length) throw new Error('no clickable internal link in the header');
      await clickAt(page, links[0]);
      if (viaFallback)
        await page
          .waitForURL((u) => u.pathname !== new URL(BASE).pathname, { timeout: TIMEOUT })
          .catch(() => {});
      else await page.waitForURL(`**${CART_PATH}**`, { timeout: TIMEOUT });
      await page.waitForTimeout(1200);
      const m1 = await page.evaluate(() => window.__vfMarker || 'LOST');
      await page.evaluate(() => {
        window.__vfMarker2 = 'alive';
      });
      const homeLinks = await clickableLinks(page, '/');
      let m2 = 'n/a';
      if (homeLinks.length) {
        await clickAt(page, homeLinks[0]);
        await page.waitForURL(/\/$|\/\?/, { timeout: TIMEOUT }).catch(() => {});
        await page.waitForTimeout(1200);
        m2 = await page.evaluate(() => window.__vfMarker2 || 'LOST');
      }
      const lost = m1 === 'LOST' || m2 === 'LOST';
      record(
        'nav-no-reload',
        'Header navigation is client-side (no full page reload)',
        lost ? 'FAIL' : 'PASS',
        lost
          ? 'A full document load happened on a header click, so all loaded state (cart, scroll, JS memory) was thrown away. Use the framework router link (Next: next/link) for every internal link.'
          : 'navigation kept the page alive',
        { toCart: m1, toHome: m2 }
      );
    } catch (e) {
      record(
        'nav-no-reload',
        'Header navigation is client-side (no full page reload)',
        'SKIP',
        String(e.message)
      );
    }
  }

  // 2. Add to cart = one write, no extra reads ------------------------------------
  if (want('add-requests')) {
    try {
      net = attachNetworkLog(page);
      await page.goto(BASE + productPath, { waitUntil: 'domcontentloaded' });
      const adds = await waitForAddButtons(page);
      await idle(page, net, 1000);
      const since = Date.now();
      if (!adds.length) throw new Error('no add button');
      await clickAt(page, adds[0].el);
      await idle(page, net, 1800);
      const seq = net.reqs.filter((r) => r.t >= since);
      const w = seq.filter((r) => r.m !== 'GET').length;
      const g = seq.filter((r) => r.m === 'GET').length;
      const status = w === 1 && g === 0 ? 'PASS' : w >= 1 && seq.length <= 2 ? 'WARN' : 'FAIL';
      record(
        'add-requests',
        'Adding to the cart costs one request (the mutation response is the cart)',
        status,
        status === 'PASS'
          ? '1 write, 0 reads'
          : `sequence: ${seq.map(brief).join('  ->  ')}. The write already returns the updated cart: do not read the cart before or after it.`,
        { writes: w, reads: g, sequence: seq.map(brief) }
      );
    } catch (e) {
      record('add-requests', 'Adding to the cart costs one request', 'SKIP', String(e.message));
    }
  }

  // 3. The cart page must never flash "empty" while it has items --------------------
  if (want('cart-first-paint')) {
    try {
      const p = await context.newPage();
      const n = attachNetworkLog(p);
      await p.goto(BASE + CART_PATH, { waitUntil: 'commit', timeout: TIMEOUT });
      await p
        .waitForFunction(() => window.__vf && window.__vf.itemsSeen, null, { timeout: TIMEOUT })
        .catch(() => {});
      await p.waitForTimeout(600);
      const vf = await p.evaluate(() => window.__vf);
      const h = await handle(p);
      const handleEmptyFirst =
        Array.isArray(vf?.statusSeq) &&
        vf.statusSeq.includes('empty') &&
        vf.statusSeq.indexOf('empty') < vf.statusSeq.indexOf('ready');
      const flash = vf && vf.emptySeen && vf.itemsSeen;
      const never = vf && !vf.itemsSeen;
      const status = never ? 'FAIL' : flash || handleEmptyFirst ? 'FAIL' : 'PASS';
      record(
        'cart-first-paint',
        'Cart page never shows "empty"/zero totals before the real cart arrives',
        status,
        never
          ? 'the items never became visible'
          : status === 'FAIL'
            ? `the page showed an EMPTY cart ${Math.round(vf.itemsAt - vf.emptyAt)}ms before the items appeared. A shopper with items sees "0" and thinks the cart was lost. Render a loading skeleton until the server has answered; only then decide empty.`
            : `items visible at ${vf.itemsAt}ms with no empty state before`,
        {
          emptyAtMs: vf?.emptyAt,
          itemsAtMs: vf?.itemsAt,
          statusSequence: vf?.statusSeq,
          debugHandle: Boolean(h),
          cartRequests: n.reqs.map(brief),
        }
      );
      await p.close();
    } catch (e) {
      record(
        'cart-first-paint',
        'Cart page never shows "empty" before the real cart arrives',
        'SKIP',
        String(e.message)
      );
    }
  }

  // helper: make sure the throwaway cart still has a line (earlier checks may have changed it)
  async function reseed() {
    const p = await context.newPage();
    try {
      await addToCartFromProduct(p, productPath);
      await idle(p, attachNetworkLog(p), 1500);
    } finally {
      await p.close();
    }
  }

  // helper: a cart page ready for interaction
  async function openCart() {
    await reseed();
    const p = await context.newPage();
    const n = attachNetworkLog(p);
    await p.goto(BASE + CART_PATH, { waitUntil: 'domcontentloaded', timeout: TIMEOUT });
    await p
      .waitForFunction(() => window.__vf && window.__vf.itemsSeen, null, { timeout: TIMEOUT })
      .catch(() => {});
    await idle(p, n, 1200);
    return { p, n };
  }

  // 4. Burst of taps: right result, few requests -----------------------------------
  if (want('burst-taps')) {
    let ctx;
    try {
      ctx = await openCart();
      const { p, n } = ctx;
      const incs = await visibleButtons(p, INC_RE);
      if (!incs.length) throw new Error('no quantity "+" control found on the cart page');
      const before = new Map();
      const snapshot = () => {
        const last = n.bodies[n.bodies.length - 1];
        return last ? new Map(last.body.items.map((i) => [i.id, i.quantity])) : new Map();
      };
      for (const [k, v] of snapshot()) before.set(k, v);
      const since = Date.now();
      const TAPS = 5;
      const box = await incs[0].el.boundingBox();
      await incs[0].el.scrollIntoViewIfNeeded().catch(() => {});
      const b2 = await incs[0].el.boundingBox();
      for (let i = 0; i < TAPS; i++) {
        await p.mouse.click(b2.x + b2.width / 2, b2.y + b2.height / 2);
        await sleep(70);
      }
      await idle(p, n, SLOW ? 3500 : 2200);
      const writes = writesOf(n, since).filter((r) => /\/items\//.test(r.url));
      const touched = writes.length ? (writes[0].url.match(/\/items\/([^/?#]+)/) || [])[1] : null;
      const after = snapshot();
      const startQty = touched ? before.get(touched) : null;
      const finalQty = touched ? after.get(touched) : null;
      const correct = touched != null && startQty != null && finalQty === startQty + TAPS;
      let status = correct && writes.length <= 2 ? 'PASS' : correct ? 'WARN' : 'FAIL';
      if (!touched) status = 'FAIL';
      record(
        'burst-taps',
        `${TAPS} quick taps on "+" end with the right quantity in few requests`,
        status,
        !touched
          ? 'no write reached the server'
          : correct
            ? `${writes.length} request(s) for ${TAPS} taps` +
              (writes.length > 2
                ? '; taps are not coalesced: send the latest value once the first request returns'
                : '')
            : `quantity went ${startQty} -> ${finalQty}, expected ${startQty + TAPS} (if the product is stock-limited this can be a false alarm)`,
        {
          requests: writes.map(brief),
          startQty,
          finalQty,
          expected: startQty != null ? startQty + TAPS : null,
        }
      );
      // put the quantity back (by the amount that really changed, never below where it started)
      // so the next checks still have a line in the cart
      const decs = await visibleButtons(p, DEC_RE);
      const back =
        touched && startQty != null && finalQty != null ? Math.max(0, finalQty - startQty) : 0;
      if (decs.length && back) {
        for (let i = 0; i < back; i++) {
          const d = await decs[0].el.boundingBox();
          await p.mouse.click(d.x + d.width / 2, d.y + d.height / 2);
          await idle(p, n, SLOW ? 1800 : 900);
        }
      }
    } catch (e) {
      record(
        'burst-taps',
        'Quick taps on "+" end with the right quantity in few requests',
        'SKIP',
        String(e.message)
      );
    } finally {
      if (ctx) await ctx.p.close();
    }
  }

  // 5. A failed write must roll back and say so (never look like an empty cart) --------
  if (want('write-failure')) {
    let ctx;
    try {
      ctx = await openCart();
      const { p, n } = ctx;
      const incs = await visibleButtons(p, INC_RE);
      if (!incs.length) throw new Error('no quantity "+" control found');
      const hBefore = await handle(p);
      const digits = () =>
        p.evaluate(() =>
          ((document.querySelector('main') || document.body).innerText || '')
            .replace(/\D+/g, ' ')
            .trim()
        );
      const digitsBefore = await digits();
      await p.route(
        (u) => /\/cart\/[^/]+\/items\//.test(u.pathname),
        (route) =>
          ['PATCH', 'PUT', 'DELETE'].includes(route.request().method())
            ? route.abort('failed')
            : route.continue()
      );
      await clickAt(p, incs[0].el);
      await p.waitForTimeout(SLOW ? 6000 : 3500);
      const hAfter = await handle(p);
      const view = await p.evaluate(
        (src) => {
          const main = document.querySelector('main') || document.body;
          const t = main.innerText || '';
          const hasControls = [...main.querySelectorAll('button,[role=button]')].some((b) =>
            /increase|plus|\+|עוד|הגדל/i.test(b.getAttribute('aria-label') || b.innerText || '')
          );
          const alert = main.querySelector('[role=alert],[aria-live=assertive]');
          return {
            empty: new RegExp(src.empty, 'i').test(t),
            hasControls,
            errorText: new RegExp(src.err, 'i').test(t),
            alert: Boolean(alert && alert.innerText.trim()),
          };
        },
        { empty: EMPTY_SRC, err: ERROR_SRC }
      );
      const digitsAfter = await digits();
      // Without the debug handle: if the numbers on screen are back to what they were, the page is not
      // showing a change the server never accepted.
      const rolledBack =
        hBefore && hAfter ? hAfter.itemCount === hBefore.itemCount : digitsAfter === digitsBefore;
      const surfaced = view.alert || view.errorText || (hAfter && hAfter.lastErrorCode != null);
      let status;
      if (view.empty || !view.hasControls) status = 'FAIL';
      else if (rolledBack === false) status = 'FAIL';
      else status = surfaced ? 'PASS' : 'WARN';
      record(
        'write-failure',
        'A failed update rolls back and tells the shopper',
        status,
        status === 'FAIL'
          ? view.empty || !view.hasControls
            ? 'after a failed update the cart turned empty or lost its controls'
            : 'the optimistic quantity stayed on screen although the server never accepted it'
          : status === 'WARN'
            ? 'rolled back, but nothing told the shopper the update failed (expose an error and a retry)'
            : 'rolled back with an error shown',
        { rolledBack, surfaced: Boolean(surfaced), handle: hAfter }
      );
      await p.unroute(/.*/).catch(() => {});
    } catch (e) {
      record(
        'write-failure',
        'A failed update rolls back and tells the shopper',
        'SKIP',
        String(e.message)
      );
    } finally {
      if (ctx) await ctx.p.close();
    }
  }

  // 6. A failed cart load must not look like an empty cart ----------------------------
  if (want('load-failure')) {
    try {
      const p = await context.newPage();
      await p.route(
        (u) => /\/cart\/[^/]+(\?|$)/.test(u.pathname + u.search) && !/\/items\//.test(u.pathname),
        (route) => (route.request().method() === 'GET' ? route.abort('failed') : route.continue())
      );
      await p.goto(BASE + CART_PATH, { waitUntil: 'domcontentloaded', timeout: TIMEOUT });
      await p.waitForTimeout(SLOW ? 12000 : 7000);
      const h = await handle(p);
      const view = await p.evaluate(
        (src) => {
          const main = document.querySelector('main') || document.body;
          const t = main.innerText || '';
          const retry = [...main.querySelectorAll('button,a,[role=button]')].some((b) =>
            new RegExp(src.retry, 'i').test(
              (b.getAttribute('aria-label') || b.innerText || '').trim()
            )
          );
          const spinner = Boolean(
            main.querySelector(
              '[aria-busy=true],[role=progressbar],.animate-spin,.animate-pulse,[class*=skeleton]'
            )
          );
          return {
            empty: new RegExp(src.empty, 'i').test(t),
            retry,
            spinner,
            errorText: new RegExp(src.err, 'i').test(t),
          };
        },
        { empty: EMPTY_SRC, retry: RETRY_RE.source, err: ERROR_SRC }
      );
      let status;
      let why;
      if (h && h.status === 'error') {
        status = view.retry ? 'PASS' : 'WARN';
        why = view.retry
          ? 'status error with a retry control'
          : 'status is error but no visible retry control was found';
      } else if (view.empty) {
        status = 'FAIL';
        why =
          'when the cart request fails the page says the cart is EMPTY: a shopper believes their items are gone. Show an error with a retry instead.';
      } else if (view.spinner && !view.retry && !view.errorText) {
        status = 'FAIL';
        why = 'the page is still loading forever after the cart request failed';
      } else if (view.retry || view.errorText) {
        status = 'PASS';
        why = 'an error or retry is shown';
      } else {
        status = 'WARN';
        why = 'nothing recognisable was shown for the failure';
      }
      record(
        'load-failure',
        'A failed cart load shows an error with retry (not "empty", not an endless spinner)',
        status,
        why,
        { handle: h, view }
      );
      await p.close();
    } catch (e) {
      record(
        'load-failure',
        'A failed cart load shows an error with retry',
        'SKIP',
        String(e.message)
      );
    }
  }

  // 7. Checkout while an update is still pending must wait ---------------------------
  if (want('checkout-waits')) {
    let ctx;
    try {
      ctx = await openCart();
      const { p } = ctx;
      const incs = await visibleButtons(p, INC_RE);
      const ctas = (await visibleButtons(p, CHECKOUT_RE, 'main')).concat(
        await visibleButtons(p, CHECKOUT_RE, 'body')
      );
      const linkCtas = p.locator(`main a[href*="${CHECKOUT_PATH}"]:visible`);
      if (!incs.length) throw new Error('no "+" control');
      let ctaEl = ctas[0] && ctas[0].el;
      if (!ctaEl && (await linkCtas.count())) ctaEl = linkCtas.first();
      if (!ctaEl) throw new Error('no checkout button/link found');
      // Some shops disable checkout below a minimum order. Raise the quantity (like a shopper) until it opens.
      for (let i = 0; i < 10 && (await ctaEl.isDisabled().catch(() => false)); i++) {
        await clickAt(p, incs[0].el);
        await idle(p, ctx.n, SLOW ? 2500 : 1200);
      }
      if (await ctaEl.isDisabled().catch(() => false))
        throw new Error(
          'the checkout control stays disabled (minimum order or unavailable item?), so this check cannot run'
        );
      let patchEnd = null;
      let navAt = null;
      await p.route(
        (u) => /\/cart\/[^/]+\/items\//.test(u.pathname),
        async (route) => {
          if (route.request().method() === 'PATCH') await sleep(1600);
          await route.continue();
        }
      );
      p.on('response', (r) => {
        if (r.request().method() === 'PATCH' && /\/items\//.test(r.url())) patchEnd = Date.now();
      });
      p.on('framenavigated', (f) => {
        if (f === p.mainFrame() && f.url().includes(CHECKOUT_PATH) && !navAt) navAt = Date.now();
      });
      await clickAt(p, incs[0].el);
      const disabledAfterTap = await ctaEl.isDisabled().catch(() => false);
      let ctaError = null;
      await clickAt(p, ctaEl).catch((e) => {
        ctaError = String(e.message).slice(0, 120);
      });
      await p.waitForTimeout(SLOW ? 7000 : 4000);
      let status;
      let why;
      let secondClickWorked = null;
      if (disabledAfterTap) {
        status = 'PASS';
        why = 'the checkout control is disabled while an update is pending';
      } else if (navAt && patchEnd && navAt >= patchEnd - 30) {
        status = 'PASS';
        why = 'checkout waited for the pending update';
      } else if (navAt && (!patchEnd || navAt < patchEnd)) {
        status = 'FAIL';
        why =
          'checkout opened while the quantity update was still in flight, so the order can be built from a stale cart';
      } else {
        // Nothing opened. Is that a silently ignored click? Click once more, now that the update is done.
        try {
          await clickAt(p, ctaEl);
        } catch {
          /* reported below */
        }
        await p.waitForTimeout(SLOW ? 6000 : 3500);
        secondClickWorked = Boolean(navAt);
        status = 'WARN';
        why = secondClickWorked
          ? 'the first click on checkout was IGNORED while the update was pending and nothing told the shopper: disable the button (or wait for the update, then continue) so the click is never lost'
          : 'checkout did not open even after the update finished; verify by hand';
      }
      record('checkout-waits', 'Checkout waits for a pending cart update', status, why, {
        disabledAfterTap,
        patchEnd,
        navAt,
        ctaError,
        secondClickWorked,
      });
    } catch (e) {
      record(
        'checkout-waits',
        'Checkout waits for a pending cart update',
        'SKIP',
        String(e.message)
      );
    } finally {
      if (ctx) await ctx.p.close();
    }
  }

  // 8. Nothing may cover the controls a shopper needs (mostly a phone problem) ---------
  if (want('floaters-overlap')) {
    try {
      await reseed();
      const out = [];
      for (const [label, route] of [
        ['cart', CART_PATH],
        ['checkout', CHECKOUT_PATH],
      ]) {
        const p = await context.newPage();
        await p.goto(BASE + route, { waitUntil: 'domcontentloaded', timeout: TIMEOUT });
        // Popups and chat bubbles usually appear a few seconds after load: give them time to show up.
        await p.waitForTimeout(SLOW ? 12000 : 10000);
        const covered = await p.evaluate(async () => {
          const targets = [
            ...document.querySelectorAll(
              'main button, main [role=button], main input, main select, main textarea'
            ),
          ].filter((e) => e.offsetParent !== null && !e.disabled && e.type !== 'hidden');
          const hits = [];
          for (const el of targets.slice(0, 40)) {
            el.scrollIntoView({ block: 'center' });
            await new Promise((r) => setTimeout(r, 60));
            const r = el.getBoundingClientRect();
            if (r.width < 4 || r.height < 4) continue;
            const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            if (top && top !== el && !el.contains(top) && !top.contains(el)) {
              hits.push({
                target: (el.getAttribute('aria-label') || el.name || el.type || el.tagName)
                  .toString()
                  .slice(0, 30),
                coveredBy:
                  `${top.tagName.toLowerCase()}${top.id ? '#' + top.id : ''}${top.className && typeof top.className === 'string' ? '.' + top.className.split(' ')[0] : ''}`.slice(
                    0,
                    60
                  ),
              });
            }
          }
          return hits;
        });
        out.push({ page: label, covered });
        await p.close();
      }
      const total = out.reduce((a, b) => a + b.covered.length, 0);
      record(
        'floaters-overlap',
        'No popup, chat or widget covers a cart control or form field',
        total ? 'FAIL' : 'PASS',
        total
          ? out
              .filter((o) => o.covered.length)
              .map(
                (o) =>
                  `${o.page}: ${o.covered.map((c) => `${c.target} covered by ${c.coveredBy}`).join('; ')}`
              )
              .join(' | ') +
              '. Hide floating widgets on /cart and /checkout, or keep them clear of the controls.'
          : 'every control is reachable',
        out
      );
    } catch (e) {
      record(
        'floaters-overlap',
        'No popup, chat or widget covers a cart control or form field',
        'SKIP',
        String(e.message)
      );
    }
  }

  // 9. Checkout fields must be autofillable -------------------------------------------------
  if (want('checkout-fields')) {
    try {
      await reseed();
      const p = await context.newPage();
      await p.goto(BASE + CHECKOUT_PATH, { waitUntil: 'domcontentloaded', timeout: TIMEOUT });
      // The form renders once the page has hydrated and the cart answered: wait for the first field.
      await p
        .waitForSelector('main input:not([type=hidden]), body input:not([type=hidden])', {
          state: 'visible',
          timeout: SLOW ? 25000 : 15000,
        })
        .catch(() => {});
      await p.waitForTimeout(1200);
      const f = await p.evaluate(() => {
        const main = document.querySelector('main') || document.body;
        const inputs = [
          ...main.querySelectorAll(
            'input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select, textarea'
          ),
        ].filter((e) => e.offsetParent !== null);
        const label = (e) =>
          (
            (e.labels && e.labels[0] && e.labels[0].innerText) ||
            e.getAttribute('aria-label') ||
            e.placeholder ||
            e.name ||
            e.id ||
            ''
          )
            .trim()
            .slice(0, 28);
        return inputs.map((e) => ({
          label: label(e),
          type: e.type || e.tagName.toLowerCase(),
          ac: e.getAttribute('autocomplete') || '',
          im: e.getAttribute('inputmode') || '',
          name: e.getAttribute('name') || '',
        }));
      });
      const kind = (x) =>
        x.type === 'email' || /email|אימייל|מייל/i.test(x.label)
          ? 'email'
          : x.type === 'tel' || /phone|tel|טלפון|נייד/i.test(x.label)
            ? 'tel'
            : /first|given|שם פרטי|^name$|שם מלא|full name/i.test(x.label)
              ? 'name'
              : /postal|zip|מיקוד/i.test(x.label)
                ? 'postal'
                : /last|family|שם משפחה/i.test(x.label)
                  ? 'family'
                  : null;
      const missing = [];
      const soft = [];
      for (const x of f) {
        const k = kind(x);
        if (!k) continue;
        if (!x.ac || x.ac === 'off')
          (['email', 'tel', 'name', 'family'].includes(k) ? missing : soft).push(
            `${x.label || x.type} (${k})`
          );
        else if ((k === 'tel' || k === 'email') && !x.im && x.type === 'text')
          soft.push(`${x.label} (inputmode)`);
      }
      const status = !f.length ? 'SKIP' : missing.length ? 'FAIL' : soft.length ? 'WARN' : 'PASS';
      record(
        'checkout-fields',
        'Checkout fields carry autocomplete so phones can autofill',
        status,
        status === 'SKIP'
          ? 'no form fields found (is the cart empty?)'
          : missing.length
            ? `missing autocomplete on: ${missing.join(', ')}. Add autocomplete="email|tel|given-name|family-name|name|postal-code|address-line1" and inputmode.`
            : soft.length
              ? `nice to have: ${soft.join(', ')}`
              : 'all recognised fields are autofillable',
        { fields: f }
      );
      await p.close();
    } catch (e) {
      record('checkout-fields', 'Checkout fields carry autocomplete', 'SKIP', String(e.message));
    }
  }

  // 10. No sideways scroll (RTL and phones) ---------------------------------------------
  if (want('no-overflow')) {
    try {
      const out = [];
      for (const route of ['/', productPath, CART_PATH, CHECKOUT_PATH]) {
        const p = await context.newPage();
        await p.goto(BASE + route, { waitUntil: 'domcontentloaded', timeout: TIMEOUT });
        await p.waitForTimeout(2500);
        const r = await p.evaluate(() => ({
          sw: document.documentElement.scrollWidth,
          iw: innerWidth,
          dir: document.documentElement.dir || getComputedStyle(document.body).direction,
        }));
        out.push({ route, ...r, overflow: r.sw > r.iw + 1 });
        await p.close();
      }
      const bad = out.filter((o) => o.overflow);
      record(
        'no-overflow',
        'No horizontal overflow on home, product, cart and checkout',
        bad.length ? 'FAIL' : 'PASS',
        bad.length
          ? bad.map((b) => `${b.route}: content ${b.sw}px wide in a ${b.iw}px viewport`).join(' | ')
          : `checked at ${VW}px, direction ${out[0]?.dir}`,
        out
      );
    } catch (e) {
      record('no-overflow', 'No horizontal overflow', 'SKIP', String(e.message));
    }
  }

  return finish(browser, throttle);
}

async function finish(browser, throttle) {
  await browser.close().catch(() => {});
  const summary = {
    url: BASE,
    viewport: `${VW}x${VH}`,
    locale: LOCALE,
    slow: SLOW,
    cpu: CPU,
    throttle,
    results,
  };
  if (AS_JSON) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    const icon = { PASS: 'PASS', FAIL: 'FAIL', WARN: 'WARN', SKIP: 'SKIP' };
    console.log(
      `\nBrainerce storefront check: ${BASE}  (${VW}x${VH}, ${LOCALE}${SLOW ? ', slow network' : ''}${CPU > 1 ? `, CPU x${CPU}` : ''})\n`
    );
    for (const r of results) {
      console.log(`${icon[r.status]}  ${r.title}`);
      if (r.detail) console.log(`      ${r.detail}`);
    }
    const c = (s) => results.filter((r) => r.status === s).length;
    console.log(
      `\n${c('PASS')} passed, ${c('FAIL')} failed, ${c('WARN')} warnings, ${c('SKIP')} skipped\n`
    );
  }
  process.exit(results.some((r) => r.status === 'FAIL') ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(2);
});
