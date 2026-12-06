#!/usr/bin/env node
// Aggregates sessions (measured facts) and judgments (simulated opinions) into aggregate.json.
// Usage: node scripts/aggregate.mjs --persona-file personas.jsonl --run runs/x/sessions --out runs/x/aggregate.json
import fs from 'fs';
import path from 'path';
const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (v.startsWith('--') ? [...a, [v.slice(2), arr[i + 1]]] : a), []));
const RUN = args.run;
const personas = Object.fromEntries(fs.readFileSync(args['persona-file'], 'utf8').trim().split('\n').map(JSON.parse).map((p) => [p.id, p]));
const rows = fs.readdirSync(RUN).filter((d) => fs.existsSync(path.join(RUN, d, 'journey.json'))).map((d) => ({
  p: personas[d], j: JSON.parse(fs.readFileSync(path.join(RUN, d, 'journey.json'), 'utf8')),
  v: fs.existsSync(path.join(RUN, d, 'judgment.json')) ? JSON.parse(fs.readFileSync(path.join(RUN, d, 'judgment.json'), 'utf8')) : null
})).filter((r) => r.p);
const judged = rows.filter((r) => r.v);

const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const q = (a, f) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(f * s.length))]; };
const r1 = (x, d = 1) => (x == null ? null : Math.round(x * 10 ** d) / 10 ** d);
// Wilson 95% interval: honest uncertainty for small samples.
const wilson = (k, n) => { if (!n) return [null, null]; const z = 1.96, ph = k / n, den = 1 + z * z / n, c = ph + z * z / (2 * n), m = z * Math.sqrt(ph * (1 - ph) / n + z * z / (4 * n * n)); return [r1(100 * (c - m) / den), r1(100 * (c + m) / den)]; };
const to100 = (x) => (x == null ? null : r1(((x - 1) / 6) * 100, 0));
const groupBy = (arr, f) => arr.reduce((m, x) => ((m[f(x)] = m[f(x)] || []).push(x), m), {});

// ---------- Simulated (LLM persona) metrics ----------
const n = judged.length;
const atc = judged.filter((r) => r.v.decision?.addToCart).length;
const conv = judged.filter((r) => r.v.decision?.addToCart && r.v.decision?.checkoutComplete).length;
const STAGES = ['wejscie', 'kategoria', 'produkt', 'konfigurator-start', 'konfigurator-wymiary', 'konfigurator-material', 'konfigurator-podsumowanie', 'dodanie-do-koszyka', 'checkout'];
const abandon = Object.fromEntries(STAGES.map((s) => [s, 0]));
for (const r of judged) { const s = r.v.decision?.abandonStage; if (s && abandon[s] !== undefined) abandon[s]++; else if (s) abandon[s] = (abandon[s] || 0) + 1; }
let alive = n; const funnel = STAGES.map((s) => { const left = abandon[s] || 0; const row = { stage: s, reached: alive, abandoned: left, abandonPct: alive ? r1((100 * left) / alive) : 0 }; alive -= left; return row; });
const sc = (f) => judged.map(f).filter((x) => typeof x === 'number');
const scores = {
  firstImpression: mean(sc((r) => r.v.firstImpression?.score)), visualAppeal: mean(sc((r) => r.v.visualAppeal)), navigationEase: mean(sc((r) => r.v.navigationEase)),
  configuratorEase: mean(sc((r) => r.v.configuratorEase)), priceAcceptability: mean(sc((r) => r.v.priceAcceptability?.score)), trust: mean(sc((r) => r.v.trust?.score)),
  mobileComfort: mean(sc((r) => r.v.mobileComfort)), purchaseProbability: mean(sc((r) => r.v.decision?.purchaseProbability))
};
const experienceScore = r1(0.1 * to100(scores.firstImpression) + 0.1 * to100(scores.visualAppeal) + 0.15 * to100(scores.navigationEase) + 0.2 * to100(scores.configuratorEase) + 0.1 * to100(scores.priceAcceptability) + 0.15 * to100(scores.trust) + 0.2 * 100 * (scores.purchaseProbability || 0), 0);

const sevW = { krytyczny: 3, 'poważny': 2, drobny: 1 };
const probs = judged.flatMap((r) => (r.v.problems || []).map((x) => ({ ...x, persona: r.p.id, device: r.p.device })));
const byCat = Object.entries(groupBy(probs, (x) => x.category || 'inne')).map(([cat, xs]) => ({ category: cat, mentions: xs.length, agents: new Set(xs.map((x) => x.persona)).size, agentsPct: r1((100 * new Set(xs.map((x) => x.persona)).size) / n), weight: xs.reduce((a, x) => a + (sevW[x.severity] || 1), 0), critical: xs.filter((x) => x.severity === 'krytyczny').length, examples: xs.slice(0, 6).map((x) => `[${x.persona}, ${x.device}, ${x.where}] ${x.description}`) })).sort((a, b) => b.weight - a.weight);

const seg = (key) => Object.fromEntries(Object.entries(groupBy(judged, (r) => r.p[key])).map(([k, rs]) => [k, { n: rs.length, addToCartPct: r1((100 * rs.filter((r) => r.v.decision?.addToCart).length) / rs.length), conversionPct: r1((100 * rs.filter((r) => r.v.decision?.addToCart && r.v.decision?.checkoutComplete).length) / rs.length), configuratorEase: r1(mean(rs.map((r) => r.v.configuratorEase).filter(Number.isFinite))), trust: r1(mean(rs.map((r) => r.v.trust?.score).filter(Number.isFinite))), purchaseProbability: r1(mean(rs.map((r) => r.v.decision?.purchaseProbability).filter(Number.isFinite)), 2) }]));

// ---------- Measured technical facts ----------
const ready = groupBy(rows.filter((r) => r.j.configurator?.readyMs), (r) => (r.p.device === 'desktop' ? 'desktop' : r.p.device));
const readyStats = Object.fromEntries(Object.entries(ready).map(([k, rs]) => { const a = rs.map((r) => r.j.configurator.readyMs); return [k, { n: a.length, medianMs: q(a, 0.5), p90Ms: q(a, 0.9), maxMs: Math.max(...a) }]; }));
const loads = groupBy(rows.flatMap((r) => r.j.steps.filter((s) => s.ms && !/^konfigurator/.test(s.stage)).map((s) => ({ stage: s.stage, ms: s.ms, device: r.p.device }))), (x) => x.stage);
const loadStats = Object.fromEntries(Object.entries(loads).map(([k, xs]) => [k, { n: xs.length, medianMs: q(xs.map((x) => x.ms), 0.5), p90Ms: q(xs.map((x) => x.ms), 0.9) }]));
const ownBlock = /net::ERR_FAILED|\[P24\]|przelewy24/;
const jsErr = groupBy(rows.flatMap((r) => r.j.tech.consoleErrors.filter((e) => !ownBlock.test(e.text)).map((e) => ({ ...e, persona: r.p.id }))), (e) => e.text.slice(0, 110));
const jsErrors = Object.entries(jsErr).map(([text, xs]) => ({ text, sessions: new Set(xs.map((x) => x.persona)).size, pages: [...new Set(xs.map((x) => x.url.replace('https://itodi.pl', '').split('?')[0]))].slice(0, 6) })).sort((a, b) => b.sessions - a.sessions);
const httpErr = groupBy(rows.flatMap((r) => r.j.tech.httpErrors.map((e) => ({ e, persona: r.p.id }))), (x) => x.e);
const cfgRows = rows.filter((r) => r.j.configurator);
const dimClamped = cfgRows.filter((r) => r.j.configurator.dims && Object.values(r.j.configurator.dims.result).some((d) => d.wanted !== d.accepted));
const hiddenNext = cfgRows.filter((r) => (r.j.configurator.hiddenNextObserved || []).length);
const matDisc = groupBy(cfgRows.filter((r) => r.j.configurator.material), (r) => `${r.p.device}: ${r.j.configurator.material.discoverability}`);
const overBudget = cfgRows.filter((r) => r.j.configurator.endPrice && r.j.configurator.endPrice > r.p.budgetMaxPLN);
const priceStatic = cfgRows.filter((r) => r.j.configurator.material && r.j.configurator.material.priceBefore === r.j.configurator.material.priceAfter && r.p.wantsMaterial !== 'laminat');
const techScore = (() => {
  const med = mean(Object.values(readyStats).map((x) => x.medianMs)) || 0;
  let s = 100;
  s -= Math.min(35, Math.max(0, (med - 3000) / 12000) * 35); // configurator time-to-interactive: 3 s = ok, 15 s = −35
  const pl = loadStats.wejscie?.medianMs || 0; s -= Math.min(15, Math.max(0, (pl - 2500) / 5000) * 15);
  s -= Math.min(15, jsErrors.length * 5);
  s -= Object.keys(httpErr).length ? 5 : 0;
  s -= hiddenNext.length / Math.max(1, cfgRows.length) > 0.2 ? 10 : 0;
  s -= dimClamped.length ? 5 : 0;
  return r1(Math.max(0, s), 0);
})();

const safety = { sessions: rows.length, addToCartClicks: rows.filter((r) => r.j.safety.addToCartClicked).length, blockedWriteAttempts: rows.reduce((a, r) => a + r.j.tech.blockedWrites.length, 0), nonGetRequestsToShop: rows.reduce((a, r) => a + r.j.tech.nonGetRequests, 0), thirdPartyBlocked: rows.reduce((a, r) => a + r.j.tech.blockedThirdParty, 0), sessionErrors: rows.filter((r) => r.j.error).map((r) => `${r.p.id}: ${r.j.error}`) };
const cost = { judgeUsd: r1(judged.reduce((a, r) => a + (r.v._meta?.costUsd || 0), 0), 2), perAgentUsd: r1(mean(judged.map((r) => r.v._meta?.costUsd || 0)), 3), model: judged[0]?.v._meta?.model };

const out = {
  generatedAt: new Date().toISOString(), nSessions: rows.length, nJudged: n,
  disclaimer: 'Wartości w sekcji "simulated" pochodzą od syntetycznych person (LLM) i NIE są danymi prawdziwych klientów. Sekcja "measured" to pomiary z rzeczywistych sesji przeglądarki.',
  sample: { device: seg('device'), segment: seg('segment'), priceTier: seg('priceTier'), furniture: seg('furniture'), entry: seg('entry'), decisiveness: seg('decisiveness') },
  simulated: {
    addToCartPct: r1((100 * atc) / n), addToCartCI95: wilson(atc, n), conversionPct: r1((100 * conv) / n), conversionCI95: wilson(conv, n),
    cartAbandonmentPct: atc ? r1((100 * (atc - conv)) / atc) : null, cartAbandonmentCI95: wilson(atc - conv, atc),
    scores: Object.fromEntries(Object.entries(scores).map(([k, v]) => [k, k === 'purchaseProbability' ? r1(v, 2) : r1(v)])), scores100: Object.fromEntries(Object.entries(scores).filter(([k]) => k !== 'purchaseProbability').map(([k, v]) => [k, to100(v)])),
    experienceScore, funnel, abandonReasons: judged.filter((r) => r.v.decision?.abandonStage).map((r) => ({ persona: r.p.id, device: r.p.device, segment: r.p.segment, stage: r.v.decision.abandonStage, reason: r.v.decision.abandonReason, next: r.v.decision.nextAction })),
    problemsByCategory: byCat, configuratorConfusions: judged.flatMap((r) => (r.v.configuratorConfusions || []).map((c) => `[${r.p.id}, ${r.p.device}] ${c}`)),
    missingToTrust: Object.entries(groupBy(judged.flatMap((r) => r.v.trust?.missingToTrust || []), (x) => x.toLowerCase().slice(0, 40))).map(([k, v]) => ({ item: v[0], count: v.length })).sort((a, b) => b.count - a.count).slice(0, 15),
    liked: judged.flatMap((r) => r.v.liked || []).slice(0, 40), wishes: judged.flatMap((r) => r.v.wishes || []).slice(0, 40),
    quotes: judged.map((r) => ({ persona: r.p.id, who: `${r.p.age} l., ${r.p.segment}, ${r.p.device}`, quote: r.v.quote }))
  },
  measured: {
    techScore, configuratorReady: readyStats, pageLoad: loadStats, jsErrors, httpErrors: Object.entries(httpErr).map(([e, xs]) => ({ error: e, sessions: xs.length })),
    hiddenNextButton: { sessions: hiddenNext.length, of: cfgRows.length, examples: hiddenNext.slice(0, 5).map((r) => `${r.p.id} ${r.j.device} ${r.p.furniture}: ${r.j.configurator.hiddenNextObserved.join('; ')}`) },
    dimensionsClamped: dimClamped.map((r) => ({ persona: r.p.id, furniture: r.p.furniture, result: r.j.configurator.dims.result, messages: r.j.configurator.dims.messages })),
    materialDiscoverability: Object.fromEntries(Object.entries(matDisc).map(([k, v]) => [k, v.length])),
    materialPriceUnchanged: priceStatic.map((r) => `${r.p.id} ${r.p.furniture} ${r.p.wantsMaterial}: ${r.j.configurator.material.priceBefore} → ${r.j.configurator.material.priceAfter}`),
    priceOverBudget: { sessions: overBudget.length, of: cfgRows.filter((r) => r.j.configurator.endPrice).length, note: 'cena z konfiguratora vs budżet persony (budżet jest założeniem persony)' },
    configuratorSteps: Object.fromEntries(Object.entries(groupBy(cfgRows, (r) => r.p.furniture)).map(([k, rs]) => [k, { steps: rs[0].j.configurator.totalSteps, stepNames: rs[0].j.configurator.stepNames, priceStart: rs[0].j.configurator.startPrice }])),
    summaryDeliveryInfo: [...new Set(cfgRows.map((r) => r.j.configurator.summary?.deliveryInfo).filter(Boolean))],
    addToCartVisible: cfgRows.filter((r) => r.j.configurator.addToCart?.visible).length,
    productToConfiguratorCta: rows.flatMap((r) => r.j.steps.filter((s) => s.stage === 'produkt' || (s.stage === 'wejscie' && /produkty/.test(s.url)))).map((s) => (s.configuratorCtas || []).join(' / ') || '(brak widocznego CTA)'),
    navigation: rows.flatMap((r) => r.j.steps.filter((s) => s.navigation).map((s) => `${r.p.device}: ${s.navigation}`))
  },
  safety, cost
};
fs.writeFileSync(args.out, JSON.stringify(out, null, 1));
console.error(`agregat: ${rows.length} sesji, ${n} ocen; koszyk ${out.simulated.addToCartPct}% konwersja ${out.simulated.conversionPct}% UX ${experienceScore} tech ${techScore}`);
