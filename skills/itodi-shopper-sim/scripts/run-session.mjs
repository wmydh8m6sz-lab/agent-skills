#!/usr/bin/env node
// One real Playwright browser session per persona. Observes and measures; never buys.
// Usage: node scripts/run-session.mjs --config config/itodi.json --persona-file personas.jsonl --ids P0001,P0002 --out runs/x
// Safety (enforced in code, not by prompt):
//  - analytics, ads, consent and payment hosts are blocked (no tracking pollution, no payment provider ever reached);
//  - non-GET requests to cart/order/contact/account/newsletter paths are aborted and logged;
//  - clicks on buttons whose text matches forbiddenClickText ("Dodaj do koszyka", "Zamów", "Zapłać", "Wyślij", consent...) throw;
//  - no form is submitted; the add-to-cart button is only inspected (visible/enabled), never pressed.
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = require(path.join(execSync('npm root -g').toString().trim(), 'playwright')); }
const { chromium, devices } = pw;

const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (v.startsWith('--') ? [...a, [v.slice(2), arr[i + 1]]] : a), []));
const cfg = JSON.parse(fs.readFileSync(args.config, 'utf8'));
const all = fs.readFileSync(args['persona-file'], 'utf8').trim().split('\n').map(JSON.parse);
const ids = args.ids ? new Set(args.ids.split(',')) : null;
const personas = all.filter((p) => !ids || ids.has(p.id));
const OUT = args.out;
const conc = +(args.concurrency || cfg.concurrency || 2);
fs.mkdirSync(OUT, { recursive: true });

const blockHosts = new RegExp(cfg.blockHosts, 'i');
const forbiddenClick = new RegExp(cfg.forbiddenClickText, 'i');
const forbiddenWrite = new RegExp(cfg.forbiddenWritePaths, 'i');
const base = cfg.baseUrl;
const baseHost = new URL(base).hostname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pause = () => sleep(cfg.pauseBetweenActionsMs[0] + Math.random() * (cfg.pauseBetweenActionsMs[1] - cfg.pauseBetweenActionsMs[0]));
const priceRe = /(\d{1,3}(?:[  ]?\d{3})*,\d{2})\s*zł/;
const num = (s) => (s ? +s.replace(/[  ]/g, '').replace(',', '.') : null);

function deviceFor(p, i) {
  if (p.device === 'phone') { const d = { ...devices[i % 2 ? 'Pixel 7' : 'iPhone 13'] }; delete d.defaultBrowserType; return { ctx: d, label: i % 2 ? 'Pixel 7' : 'iPhone 13', mobile: true }; }
  if (p.device === 'tablet') { const d = { ...devices['iPad (gen 7)'] }; delete d.defaultBrowserType; return { ctx: d, label: 'iPad', mobile: true }; }
  const vps = [[1366, 768], [1440, 900], [1920, 1080], [1536, 864]];
  const [w, h] = vps[i % vps.length];
  return { ctx: { viewport: { width: w, height: h } }, label: `desktop ${w}×${h}`, mobile: false };
}

async function runOne(p, idx, browser) {
  const dir = path.join(OUT, p.id); fs.mkdirSync(dir, { recursive: true });
  const dev = deviceFor(p, idx);
  const ctx = await browser.newContext({ ...dev.ctx, locale: 'pl-PL', extraHTTPHeaders: { 'Accept-Language': 'pl-PL,pl;q=0.9' } });
  const J = { persona: p.id, device: dev.label, startedAt: new Date().toISOString(), steps: [], tech: { consoleErrors: [], httpErrors: [], failed: [], blockedWrites: [], nonGetRequests: 0, blockedThirdParty: 0 }, safety: { addToCartClicked: false, formsSubmitted: 0 } };
  await ctx.route('**/*', (route) => {
    const req = route.request(); let u; try { u = new URL(req.url()); } catch { return route.continue(); }
    if (blockHosts.test(u.hostname + u.pathname)) { J.tech.blockedThirdParty++; return route.abort(); }
    if (req.method() !== 'GET' && u.hostname.endsWith(baseHost)) {
      J.tech.nonGetRequests++;
      if (forbiddenWrite.test(u.pathname + u.search)) { J.tech.blockedWrites.push(req.method() + ' ' + u.pathname); return route.abort(); }
    }
    return route.continue();
  });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') J.tech.consoleErrors.push({ url: page.url(), text: m.text().slice(0, 200) }); });
  page.on('pageerror', (e) => J.tech.consoleErrors.push({ url: page.url(), text: 'pageerror: ' + e.message.slice(0, 200) }));
  page.on('response', (r) => { try { const u = new URL(r.url()); if (r.status() >= 400 && u.hostname.endsWith(baseHost)) J.tech.httpErrors.push(r.status() + ' ' + u.pathname.slice(0, 120)); } catch {} });
  page.on('requestfailed', (r) => { const f = r.failure()?.errorText || ''; if (!/ERR_FAILED|ERR_ABORTED/.test(f)) J.tech.failed.push(f + ' ' + r.url().slice(0, 120)); }); // our own route.abort() shows as ERR_FAILED

  let n = 0;
  const vis = async (loc) => (await loc.count().catch(() => 0)) > 0 && (await loc.first().isVisible().catch(() => false));
  async function observe(stage, extra = {}) {
    await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {}); // let lazy images settle so screenshots are fair
    await page.waitForTimeout(700);
    const shot = `${String(++n).padStart(2, '0')}-${stage}.jpg`;
    await page.screenshot({ path: path.join(dir, shot), type: 'jpeg', quality: 55 }).catch(() => {});
    const o = await page.evaluate(() => {
      const v = (e) => { const r = e.getBoundingClientRect(); return e.offsetParent !== null && r.width > 0 && r.bottom > 0 && r.top < innerHeight; };
      const t = document.body ? document.body.innerText : '';
      return {
        title: document.title, h1: [...document.querySelectorAll('h1')].map((h) => h.innerText.trim()).filter(Boolean).slice(0, 2),
        aboveFoldText: [...document.querySelectorAll('h1,h2,h3,p,a,button,label,span')].filter(v).map((e) => e.innerText.replace(/\s+/g, ' ').trim()).filter((s) => s && s.length < 120).filter((s, i, a) => a.indexOf(s) === i).slice(0, 45).join(' | '),
        ctaAboveFold: [...document.querySelectorAll('a,button')].filter(v).map((e) => e.innerText.replace(/\s+/g, ' ').trim()).filter((s) => s && s.length < 40).slice(0, 20),
        pageHeight: document.documentElement.scrollHeight, viewport: [innerWidth, innerHeight],
        mentions: { dostawa: /dostaw/i.test(t), zwrot: /zwrot/i.test(t), terminRealizacji: /tygodni|dni roboczych|czas realizacji|termin/i.test(t), opinie: /opini|recenzj|gwiazdk|Trusted/i.test(t), gwarancja: /gwarancj/i.test(t), konsultacja: /konsultac/i.test(t), raty: /rat[yay]|leasing/i.test(t), probki: /próbk/i.test(t) }
      };
    }).catch(() => ({}));
    const step = { stage, url: page.url().replace(base, ''), shot, ms: extra.ms, ...o, ...extra };
    J.steps.push(step); return step;
  }
  async function gotoTimed(url) {
    const t0 = Date.now(); let status = 0;
    try { const r = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 }); status = r?.status() || 0; await page.waitForLoadState('load', { timeout: 30000 }).catch(() => {}); } catch (e) { J.tech.failed.push('goto ' + url + ' ' + e.message.slice(0, 80)); }
    return { ms: Date.now() - t0, status };
  }
  async function safeClick(loc, label) {
    const txt = ((await loc.innerText().catch(() => '')) + ' ' + ((await loc.getAttribute('aria-label').catch(() => '')) || '')).trim();
    if (forbiddenClick.test(txt)) throw new Error('SAFETY: blocked click on "' + txt.slice(0, 40) + '"');
    await loc.click({ timeout: 8000 }); await pause();
  }

  const cat = cfg.categories[p.furniture];
  try {
    // 1. Entry point
    let entryUrl = base + cfg.homePath;
    if (p.entry === 'category') entryUrl = base + cat.categoryPath;
    if (p.entry === 'search') entryUrl = base + cfg.searchPath + encodeURIComponent(cat.search);
    if (p.entry === 'configurator') entryUrl = base + cat.configurator;
    if (p.entry === 'product') {
      // A "landing from Google" on a product page: resolve the first product link on the category page.
      const r = await page.request.get(base + cat.categoryPath).catch(() => null);
      const html = r ? await r.text() : '';
      const m = html.match(/href="(https:\/\/itodi\.pl\/produkty\/[^"]+\.html)"/);
      entryUrl = m ? m[1] : base + cat.categoryPath;
    }
    const g = await gotoTimed(entryUrl);
    await observe('wejscie', { ms: g.ms, status: g.status, entryType: p.entry });

    // 2. Navigation towards the furniture type (menu or search), unless already in a deeper entry
    if (p.entry === 'home') {
      const t0 = Date.now(); let how = 'nie znaleziono';
      if (p.usesSearch) {
        const s = page.locator('input[name=s]:visible').first();
        if (!(await vis(s))) { const ic = page.locator('header button[aria-label*="zuk" i]:visible, header a[aria-label*="zuk" i]:visible, header [class*=search] button:visible').first(); if (await vis(ic)) await ic.click().catch(() => {}); await pause(); }
        if (await vis(page.locator('input[name=s]:visible'))) { await page.locator('input[name=s]:visible').first().fill(cat.search); await page.keyboard.press('Enter'); await page.waitForLoadState('load').catch(() => {}); how = 'wyszukiwarka'; }
      }
      if (how === 'nie znaleziono') {
        if (dev.mobile) { const burger = page.locator('button.menu-trigger:visible, header button[aria-label*="enu" i]:visible').first(); if (await vis(burger)) { await burger.click().catch(() => {}); await pause(); } }
        const link = page.locator(`a[href$="${cat.categoryPath}"]:visible`).first();
        if (await vis(link)) {
          try { await safeClick(link); how = dev.mobile ? 'menu (hamburger)' : 'menu główne'; }
          catch (err) { if (/SAFETY/.test(err.message)) throw err; await gotoTimed(base + cat.categoryPath); how = 'link w menu nieklikalny (zasłonięty) – wejście bezpośrednie'; }
          await page.waitForLoadState('load').catch(() => {}); }
        else { await gotoTimed(base + cat.categoryPath); how = 'nie znalazł w menu – wejście bezpośrednie'; }
      }
      await observe('kategoria', { ms: Date.now() - t0, navigation: how, productCount: await page.locator('a[href*="/produkty/"]').count().catch(() => 0) });
    }

    // 3. Product page (except direct-to-configurator entries)
    if (p.entry !== 'configurator') {
      if (!/\/produkty\//.test(page.url())) {
        const prod = page.locator('a[href*="/produkty/"]:visible').first();
        if (await vis(prod)) { const t0 = Date.now(); await safeClick(prod).catch(() => {}); await page.waitForLoadState('load').catch(() => {}); await observe('produkt', { ms: Date.now() - t0 }); }
      }
      const prodStep = J.steps.at(-1);
      prodStep.priceShown = num((prodStep.aboveFoldText || '').match(priceRe)?.[1]);
      // Look for the way from the product page into the 3D configurator
      const cta = page.locator('a:visible, button:visible').filter({ hasText: /Skonfiguruj|Zaprojektuj|Dostosuj|Zmień wymiary|konfigurator|Twój model 3D|na wymiar/i });
      const ctaTxt = (await cta.allInnerTexts().catch(() => [])).map((s) => s.trim()).filter((s) => s && s.length < 40).slice(0, 5);
      J.steps.at(-1).configuratorCtas = ctaTxt;
    }

    // 4. Configurator
    const t0 = Date.now();
    await gotoTimed(base + cat.configurator);
    const next = page.locator('button[aria-label^="Następny krok"]:visible, nav button:visible:has-text("Dalej")').last();
    const nextName = async () => ((await next.getAttribute('aria-label', { timeout: 1500 }).catch(() => '')) || '').replace('Następny krok: ', '');
    const ready = await next.waitFor({ timeout: 60000 }).then(() => true).catch(() => false);
    const readyMs = Date.now() - t0;
    const priceNow = async () => num(((await page.evaluate(() => document.body.innerText).catch(() => '')).match(priceRe) || [])[1]);
    const stepNow = async () => { const t = await page.evaluate(() => document.body.innerText).catch(() => ''); return ((t.match(/Krok (\d+) z (\d+)/) || t.match(/☰\s*(\d+)\s*\/\s*(\d+)/) || []).slice(1).map(Number)); };
    const startPrice = await priceNow(); const [, totalSteps] = await stepNow();
    await observe('konfigurator-start', { ms: readyMs, ready, startPrice, totalSteps });
    const cfgLog = { readyMs, ready, totalSteps, startPrice, dims: null, material: null, stepsVisited: 1, endPrice: null, addToCart: null, summary: null, problems: [] };
    J.configurator = cfgLog;
    if (ready) {
      // 4a. Dimensions
      for (let k = 0; k < 4 && !(await vis(page.locator('#widthNumber'))); k++) { await next.click({ timeout: 5000 }).catch(() => {}); await pause(); cfgLog.stepsVisited++; }
      if (await vis(page.locator('#widthNumber'))) {
        const before = await priceNow(); const res = {};
        for (const [dim, id] of [['width', '#widthNumber'], ['height', '#heightNumber'], ['depth', '#depthNumber']]) {
          const inp = page.locator(id).first(); if (!(await vis(inp))) continue;
          await inp.fill(String(p.dims[dim])); await inp.press('Tab').catch(() => {}); await page.waitForTimeout(1400);
          res[dim] = { wanted: p.dims[dim], accepted: +(await inp.inputValue().catch(() => '0')) };
        }
        const msg = await page.locator('[role=alert]:visible, [class*=error]:visible, [class*=warning]:visible, [class*=toast]:visible').allInnerTexts().catch(() => []);
        cfgLog.dims = { result: res, priceBefore: before, priceAfter: await priceNow(), messages: msg.map((s) => s.trim()).filter(Boolean).slice(0, 4) };
        await observe('konfigurator-wymiary', { dims: cfgLog.dims });
      } else cfgLog.problems.push('nie znaleziono pól wymiarów w pierwszych krokach');
      // 4b. Walk the remaining steps; choose the material family the persona wants
      // Two material UIs exist: accordion families (Laminat / MDF lakierowany / Fornir / Drewno lite) and a segmented row (Jednokolorowy / Dekor drewna / MDF / Fornir / Drewno lite).
      const matLabel = { laminat: /^\s*(Laminat|Jednokolorowy)/, 'MDF lakierowany': /^\s*MDF/, fornir: /^\s*Fornir/, 'drewno lite': /^\s*Drewno\s+lite/ }[p.wantsMaterial];
      cfgLog.stepNames = [];
      for (let k = 0; k < 16; k++) {
        const nm = await nextName(); if (nm) cfgLog.stepNames.push(nm);
        const onMaterials = await vis(page.locator('button:visible, h2:visible, h3:visible, h4:visible').filter({ hasText: /^(Laminat|Dekory drewna|Kolory jednolite|Zobacz wszystkie)/ })) || /^Materiały/.test(cfgLog.stepNames.at(-2) || '');
        if (!cfgLog.material && onMaterials) {
          const before = await priceNow(); let how = 'nie znaleziono';
          let matBtn = page.locator('button:visible').filter({ hasText: matLabel });
          if (await vis(matBtn)) how = 'widoczna od razu';
          else { const all = page.locator('button:visible', { hasText: 'Zobacz wszystkie' }).first(); if (await vis(all)) { await all.click().catch(() => {}); await pause(); if (await vis(matBtn)) how = 'dopiero po „Zobacz wszystkie”'; } }
          let swatch = null;
          if (how !== 'nie znaleziono') {
            const head = matBtn.first();
            if ((await head.getAttribute('aria-expanded').catch(() => null)) !== 'true') await safeClick(head).catch(() => {});
            await page.waitForTimeout(800);
            // A family heading only expands the list; the price changes when a concrete decor (swatch) is chosen.
            let sw = page.locator('[class*=family-heading][aria-expanded=true] ~ * [class*=swatch]:visible, [class*=family-heading][aria-expanded=true] + * [class*=swatch]:visible');
            if (!(await sw.count().catch(() => 0))) sw = page.locator('[class*=swatch]:visible');
            const styleHint = { 'ponadczasowy biały': /biał|white/i, skandynawski: /biał|jasn|light/i, japandi: /dąb|oak|natur/i, 'loft/industrialny': /czarn|antracyt|grafit|black/i, glamour: /zielon|bordo|granat|złot|czarn/i, klasyczny: /orzech|dąb|brąz|walnut/i, boho: /natur|honey|dąb/i }[p.style];
            const labels = await sw.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') || e.title || '')).catch(() => []);
            let idx = styleHint ? labels.findIndex((l) => styleHint.test(l)) : -1; if (idx < 0) idx = 0;
            if (labels.length) { await sw.nth(idx).click().catch(() => {}); swatch = labels[idx]; await page.waitForTimeout(3500); } // price recalculates with a delay
          }
          cfgLog.material = { wanted: p.wantsMaterial, discoverability: how, swatch, priceBefore: before, priceAfter: await priceNow() };
          cfgLog.material.priceChanged = cfgLog.material.priceAfter !== before;
          await observe('konfigurator-material', { material: cfgLog.material });
          await page.keyboard.press('Escape').catch(() => {});
        }
        if (!(await next.isVisible().catch(() => false))) {
          // Some steps hide the main "Dalej" and show "Następny segment" until every segment is visited.
          const seg = page.locator('button[aria-label="Następny segment"]:visible').first();
          let hops = 0;
          while ((await vis(seg)) && (await seg.isEnabled().catch(() => false)) && !(await next.isVisible().catch(() => false)) && hops < 8) { await seg.click().catch(() => {}); await pause(); hops++; }
          cfgLog.hiddenNextObserved = cfgLog.hiddenNextObserved || [];
          if (hops) { cfgLog.segmentHops = (cfgLog.segmentHops || 0) + hops; cfgLog.hiddenNextObserved = (cfgLog.hiddenNextObserved || []).concat(`${(await stepNow())[0] || '?'}: główny przycisk „Dalej” ukryty, ${hops}× „Następny segment”`); }
          if (!(await next.isVisible().catch(() => false))) {
            // Fallback a persistent user would try: the step tabs at the top (desktop only).
            // The hidden "Dalej" still carries the next step's name in its aria-label.
            const want = ((await page.locator('button[aria-label^="Następny krok"]').last().getAttribute('aria-label', { timeout: 1500 }).catch(() => '')) || '').replace('Następny krok: ', '');
            const tab = page.locator(`button[aria-label^="Krok"][aria-label$="${want}"]:visible`).first();
            if (want && (await vis(tab))) { await tab.click().catch(() => {}); await pause(); cfgLog.stepsVisited++; cfgLog.hiddenNextObserved.push(`brak „Dalej” – przejście zakładką „${want}” u góry`); if (want) cfgLog.stepNames.push(want); continue; }
            break; // last step: "Dalej" replaced by "Podsumowanie"
          }
        }
        if (!(await next.isEnabled({ timeout: 2000 }).catch(() => false))) { cfgLog.problems.push(`przycisk Dalej nieaktywny (krok ${(await stepNow())[0] || '?'})`); break; }
        await next.click({ timeout: 5000 }).catch(() => {}); await pause(); cfgLog.stepsVisited++;
        if (k === 3) await observe('konfigurator-srodek');
      }
      cfgLog.totalSteps = cfgLog.totalSteps || cfgLog.stepsVisited;
      const sum = page.locator('button:visible', { hasText: 'Podsumowanie' }).last();
      if (await vis(sum)) { await sum.click().catch(() => {}); await page.waitForTimeout(1800); }
      cfgLog.endPrice = await priceNow();
      const sumText = await page.evaluate(() => document.body.innerText.replace(/\n+/g, ' | ')).catch(() => '');
      cfgLog.summary = { deliveryInfo: (sumText.match(/[^|]{0,60}(tygodni|dni robocz|realizac)[^|]{0,60}/i) || [''])[0].trim(), mentionsDelivery: /dostaw/i.test(sumText), mentionsAssembly: /montaż/i.test(sumText) };
      const atc = page.locator('button:visible', { hasText: 'Dodaj do koszyka' }).last();
      cfgLog.addToCart = { visible: await vis(atc), enabled: await atc.isEnabled().catch(() => false), clicked: false, note: 'Przycisk tylko sprawdzony – NIE kliknięty (tryb produkcyjny, bez zapisu koszyka).' };
      await observe('konfigurator-podsumowanie', { endPrice: cfgLog.endPrice, addToCart: cfgLog.addToCart, overBudget: cfgLog.endPrice ? cfgLog.endPrice > p.budgetMaxPLN : null });
    }

    // 5. Cart and trust information (read-only views)
    const gc = await gotoTimed(base + cfg.cartPath);
    await observe('koszyk-pusty', { ms: gc.ms, note: 'Widok koszyka bez produktów – checkout nie jest testowany na produkcji.' });
  } catch (e) {
    J.error = e.message.slice(0, 300);
  }
  J.finishedAt = new Date().toISOString();
  J.tech.consoleErrors = J.tech.consoleErrors.slice(0, 30); J.tech.httpErrors = [...new Set(J.tech.httpErrors)].slice(0, 30); J.tech.failed = [...new Set(J.tech.failed)].slice(0, 20);
  fs.writeFileSync(path.join(dir, 'journey.json'), JSON.stringify(J, null, 1));
  await ctx.close();
  console.error(`${p.id} ${dev.label} ${p.furniture} entry=${p.entry} steps=${J.steps.length} cfgReady=${J.configurator?.readyMs}ms price ${J.configurator?.startPrice}→${J.configurator?.endPrice} ${J.error ? 'ERR ' + J.error : 'ok'}`);
}

const browser = await chromium.launch();
let i = 0;
await Promise.all(Array.from({ length: conc }, async () => {
  while (i < personas.length) {
    const idx = i++; const p = personas[idx];
    if (fs.existsSync(path.join(OUT, p.id, 'journey.json')) && !args.force) { console.error(p.id + ' już jest – pomijam'); continue; }
    await runOne(p, idx, browser).catch((e) => console.error(p.id, 'FAIL', e.message));
    await sleep(cfg.pauseBetweenSessionsMs);
  }
}));
await browser.close();
