#!/usr/bin/env node
// Builds the Polish HTML report from aggregate.json + panel/*.json. Copies a few screenshots into report/img.
// Usage: node scripts/build-report.mjs --run runs/x [--title "…"]
import fs from 'fs';
import path from 'path';
const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (v.startsWith('--') ? [...a, [v.slice(2), arr[i + 1]]] : a), []));
const RUN = path.resolve(args.run);
const A = JSON.parse(fs.readFileSync(path.join(RUN, 'aggregate.json'), 'utf8'));
const rd = (f) => (fs.existsSync(path.join(RUN, 'panel', f)) ? JSON.parse(fs.readFileSync(path.join(RUN, 'panel', f), 'utf8')) : null);
const UI = rd('ui-designer.json'), CV = rd('conversion.json'), JT = rd('joint.json');
const OUT = path.join(RUN, 'report'); fs.mkdirSync(path.join(OUT, 'img'), { recursive: true });
const e = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const pct = (x) => (x == null ? '–' : String(x).replace('.', ',') + '%');
const ci = (c) => (c && c[0] != null ? `95%: ${String(c[0]).replace('.', ',')}–${String(c[1]).replace('.', ',')}%` : '');
const sec = (ms) => (ms == null ? '–' : (ms / 1000).toFixed(1).replace('.', ',') + ' s');
const S = A.simulated, M = A.measured;
const topStage = [...S.funnel].sort((a, b) => b.abandoned - a.abandoned)[0]?.stage;
const panelScore = JT?.scores?.joint ?? null;
const overall = Math.round(0.5 * (S.experienceScore ?? 0) + 0.25 * (M.techScore ?? 0) + 0.25 * (panelScore ?? S.experienceScore ?? 0));
const stageName = { wejscie: 'Wejście na stronę', kategoria: 'Kategoria / wyniki', produkt: 'Karta produktu', 'konfigurator-start': 'Konfigurator – start', 'konfigurator-wymiary': 'Konfigurator – wymiary', 'konfigurator-material': 'Konfigurator – materiały', 'konfigurator-podsumowanie': 'Konfigurator – podsumowanie', 'dodanie-do-koszyka': 'Dodanie do koszyka', checkout: 'Zamówienie (checkout)' };
const furnName = { wardrobe: 'szafa', sideboard: 'komoda', rtv_sideboard: 'szafka RTV', bookcase: 'regał', nightstand: 'szafka nocna', bathroom_cabinet: 'szafka łazienkowa' };

// screenshots: first session per device class, key stages
const sess = path.join(RUN, 'sessions'); const gallery = [];
const seen = new Set();
for (const id of fs.readdirSync(sess).sort()) {
  const f = path.join(sess, id, 'journey.json'); if (!fs.existsSync(f)) continue; const j = JSON.parse(fs.readFileSync(f, 'utf8'));
  const cls = /iPhone|Pixel/.test(j.device) ? 'Telefon' : /iPad/.test(j.device) ? 'Tablet' : 'Komputer';
  if (seen.has(cls)) continue; seen.add(cls);
  for (const s of j.steps.filter((s) => /konfigurator-(start|wymiary|material|podsumowanie)|wejscie|produkt/.test(s.stage))) {
    const name = `${cls}-${id}-${s.shot}`; fs.copyFileSync(path.join(sess, id, s.shot), path.join(OUT, 'img', name));
    gallery.push({ src: 'img/' + name, cap: `${cls} · ${j.device} · ${stageName[s.stage] || s.stage}` });
  }
}
const bars = (rows, max) => rows.map((r) => `<div class="bar" title="${e(r.tip || '')}"><span class="bl">${e(r.label)}</span><span class="bt"><i style="width:${max ? Math.max(1.5, (100 * r.value) / max) : 0}%"></i></span><span class="bv">${e(r.text)}</span></div>`).join('');
const list = (a) => (a && a.length ? `<ul>${a.map((x) => `<li>${e(x)}</li>`).join('')}</ul>` : '<p class="muted">brak</p>');

const funnelRows = S.funnel.filter((f) => f.reached > 0).map((f) => ({ label: stageName[f.stage] || f.stage, value: f.abandoned, text: `${f.abandoned} z ${f.reached} (${pct(f.abandonPct)})`, tip: `Dotarło ${f.reached}, zrezygnowało ${f.abandoned}` }));
const probRows = S.problemsByCategory.slice(0, 10).map((p) => ({ label: p.category, value: p.agentsPct, text: `${pct(p.agentsPct)} agentów`, tip: p.examples.slice(0, 2).join(' • ') }));
const readyRows = Object.entries(M.configuratorReady).map(([k, v]) => `<tr><td>${e(k)}</td><td class="n">${v.n}</td><td class="n">${sec(v.medianMs)}</td><td class="n">${sec(v.p90Ms)}</td><td class="n">${sec(v.maxMs)}</td></tr>`).join('');
const loadRows = Object.entries(M.pageLoad).map(([k, v]) => `<tr><td>${e(stageName[k] || k)}</td><td class="n">${v.n}</td><td class="n">${sec(v.medianMs)}</td><td class="n">${sec(v.p90Ms)}</td></tr>`).join('');
const segTable = (obj, title) => `<h4>${title}</h4><div class="scroll"><table><thead><tr><th>Grupa</th><th class="n">n</th><th class="n">Do koszyka</th><th class="n">Zamówienie</th><th class="n">Konfigurator 1–7</th><th class="n">Zaufanie 1–7</th></tr></thead><tbody>${Object.entries(obj).map(([k, v]) => `<tr><td>${e(furnName[k] || k)}</td><td class="n">${v.n}</td><td class="n">${pct(v.addToCartPct)}</td><td class="n">${pct(v.conversionPct)}</td><td class="n">${String(v.configuratorEase ?? '–').replace('.', ',')}</td><td class="n">${String(v.trust ?? '–').replace('.', ',')}</td></tr>`).join('')}</tbody></table></div>`;

const techBugs = [];
if (M.jsErrors.length) M.jsErrors.forEach((x) => techBugs.push([`Błąd JavaScript: „${x.text}”`, `${x.sessions} z ${A.nSessions} sesji; strony: ${x.pages.join(', ')}`, 'poważny']));
if (M.hiddenNextButton.sessions) techBugs.push(['W konfiguratorze znika główny przycisk „Dalej” (krok Wnętrze/Wypełnienie); zostaje tylko strzałka „następny segment” i duży „Dodaj do koszyka”', `${M.hiddenNextButton.sessions} z ${M.hiddenNextButton.of} sesji. ${M.hiddenNextButton.examples.slice(0, 2).join(' | ')}`, 'krytyczny']);
const medReady = Object.values(M.configuratorReady).map((v) => v.medianMs);
if (Math.max(...medReady) > 5000) techBugs.push(['Konfigurator gotowy do użycia dopiero po kilkunastu sekundach', Object.entries(M.configuratorReady).map(([k, v]) => `${k}: mediana ${sec(v.medianMs)}, p90 ${sec(v.p90Ms)}`).join('; '), 'krytyczny']);
if (M.httpErrors.length) techBugs.push(['Błędy HTTP na stronach sklepu', M.httpErrors.map((h) => `${h.error} (${h.sessions})`).join(', '), 'poważny']);
if (M.dimensionsClamped.length) techBugs.push(['Wymiary wpisane przez klienta zostały zmienione przez konfigurator', M.dimensionsClamped.map((d) => `${d.persona} ${furnName[d.furniture]}: ${Object.entries(d.result).filter(([, v]) => v.wanted !== v.accepted).map(([k, v]) => `${k} ${v.wanted}→${v.accepted}`).join(', ')}${d.messages.length ? ' (komunikat: ' + d.messages.join(' ') + ')' : ' (bez komunikatu)'}`).join('; '), 'poważny']);
if (M.materialPriceUnchanged.length) techBugs.push(['Cena nie zmieniła się po wyborze droższej rodziny materiału (do weryfikacji – możliwe, że wybór wymaga kliknięcia konkretnego dekoru)', M.materialPriceUnchanged.join('; '), 'do weryfikacji']);
const verified = fs.existsSync(path.join(RUN, 'verified.json')) ? JSON.parse(fs.readFileSync(path.join(RUN, 'verified.json'), 'utf8')) : [];
verified.forEach((v) => techBugs.push([v.finding, v.status, 'zweryfikowane']));
const matD = Object.entries(M.materialDiscoverability).map(([k, v]) => `${k} (${v})`).join(', ');

const top20 = (JT?.top20 || []).map((r) => `<tr><td class="n">${r.rank}</td><td><b>${e(r.title)}</b><div class="muted">${e(r.problem)}</div></td><td>${e(r.change)}<div class="ev">${e(r.evidence)}</div><div class="hig">${e(r.higPrinciple)}</div></td><td><span class="pill p-${e(r.priority)}">${e(r.priority)}</span></td><td>${e(r.impact)}</td><td>${e(r.effort)}</td></tr>`).join('');
const road = JT?.roadmap ? Object.entries(JT.roadmap).map(([k, v]) => `<div class="road"><h4><span class="pill p-${k}">${k}</span> ${e(v.horizon)}</h4>${list(v.items)}</div>`).join('') : '';
const design = (JT?.designProposals || []).map((d) => `<div class="card"><h4>${e(d.area)}</h4><p>${e(d.proposal)}</p>${list(d.details)}</div>`).join('');
const impact = JT?.salesImpact;
const spec = (X, name) => (X ? `<div class="card"><h4>${name} <span class="score">${X.score}/100</span></h4><p>${e(X.summary)}</p><h5>Mocne strony</h5>${list(X.strengths)}<h5>Najważniejsze ustalenia</h5><ul>${(X.findings || []).slice(0, 8).map((f) => `<li><b>${e(f.title)}</b> <span class="sev">${e(f.severity)}</span><br><span class="muted">${e(f.evidence)} · ${e(f.higPrinciple)}</span></li>`).join('')}</ul></div>` : '');

const html = `<!DOCTYPE html><html lang="pl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(args.title || `ITODI – symulacja ${A.nSessions} agentów`)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=DM+Sans:opsz,wght@9..40,400;9..40,500;9..40,700&family=Newsreader:opsz,wght@6..72,500&display=swap" rel="stylesheet">
<style>
/* VOICE: rzeczowy raport badawczy, jak dział analiz dobrej redakcji
   IDEA: karta z badań użyteczności – lejek, fakty i opinie wyraźnie rozdzielone
   PICTURE: wynik 0–100 i mapa rezygnacji w pierwszym ekranie
   COLOUR and TYPE: bordo ITODI #37111C, ciepła biel; Newsreader do tytułów, DM Sans do treści
   LAYOUT: pasma pełnej szerokości, treść do 1180px, tabele przewijane na telefonie */
:root{color-scheme:light dark;--bg:light-dark(#fbf8f5,#171112);--ink:light-dark(#1d1416,#f1e9e6);--mut:light-dark(#6d5f60,#b7a9a7);--acc:light-dark(#37111c,#e7b8c2);--soft:light-dark(#f1e8e3,#251b1d);--line:light-dark(#e3d8d2,#3a2e30);--card:light-dark(#fff,#1f1719);--sim:light-dark(#7a5a14,#e5c47c);--mea:light-dark(#0f5a4a,#86d4bf)}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 "DM Sans",system-ui,sans-serif;overflow-x:clip}
.band{padding:clamp(28px,4vw,60px) max(5vw,16px)}.w{max-width:1180px;margin:0 auto}
h1,h2,h3{font-family:Newsreader,Georgia,serif;font-weight:500;line-height:1.08;text-wrap:balance;margin:0 0 .5em}h1{font-size:clamp(32px,5vw,50px)}h2{font-size:clamp(26px,3.4vw,36px)}h3{font-size:22px}h4{font-size:17px;margin:.2em 0 .5em}h5{font-size:14px;margin:1em 0 .3em;color:var(--mut)}
.hero{background:var(--acc);color:light-dark(#fff,#1d1416)}.hero p{max-width:70ch}.hero .note{opacity:.85;font-size:14px}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,200px),1fr));gap:14px;margin-top:24px}
.kpi{background:light-dark(rgba(255,255,255,.1),rgba(0,0,0,.08));border:1px solid light-dark(rgba(255,255,255,.25),rgba(0,0,0,.2));border-radius:14px;padding:16px}.kpi b{display:block;font-size:clamp(30px,4vw,44px);font-family:Newsreader,serif;font-weight:500;line-height:1.1;white-space:nowrap}.kpi span{font-size:13px;opacity:.9}
.tag{display:inline-block;font-size:12px;border-radius:99px;padding:1px 8px;margin-left:6px;vertical-align:2px;font-weight:500}.t-sim{background:light-dark(#f6ecd4,#3b3018);color:var(--sim)}.t-mea{background:light-dark(#dcefe9,#163a32);color:var(--mea)}.t-exp{background:var(--soft);color:var(--acc)}
.hero .tag{background:rgba(255,255,255,.18);color:inherit}
.nav{position:sticky;top:0;z-index:5;background:var(--bg);border-bottom:1px solid var(--line)}.nav .w{display:flex;gap:6px;overflow-x:auto;padding:8px 0}.nav a{flex:none;color:var(--ink);text-decoration:none;font-size:14px;padding:8px 12px;border-radius:99px}.nav a:hover{background:var(--soft)}
.grid2{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr));gap:20px}
.card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:20px}
.bar{display:grid;grid-template-columns:minmax(0,13em) minmax(0,1fr) 9.5em;gap:10px;align-items:center;padding:5px 0;font-size:15px}.bt{height:14px;background:var(--soft);border-radius:4px;overflow:hidden}.bt i{display:block;height:100%;background:var(--acc);border-radius:0 4px 4px 0}.bv{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
@media(max-width:600px){.bar{grid-template-columns:1fr 7.5em}.bt{grid-column:1/-1;order:3}}
table{width:100%;border-collapse:collapse;font-size:15px}th,td{text-align:left;padding:9px 8px;border-bottom:1px solid var(--line);vertical-align:top}th{font-weight:500;color:var(--mut);font-size:13px}.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.muted{color:var(--mut);font-size:14px}.ev{font-size:13px;color:var(--mut);margin-top:4px}.hig{font-size:13px;color:var(--acc);margin-top:2px}.sev{font-size:12px;color:var(--acc)}
.pill{display:inline-block;padding:2px 9px;border-radius:99px;font-size:13px;font-weight:700}.p-P0{background:var(--acc);color:light-dark(#fff,#1d1416)}.p-P1{background:var(--soft);color:var(--acc)}.p-P2{border:1px solid var(--line)}
.score{float:right;font-family:Newsreader,serif;font-size:22px;color:var(--acc)}
.gal{display:flex;gap:12px;overflow-x:auto;scroll-snap-type:x mandatory;padding-bottom:8px}.gal figure{flex:none;scroll-snap-align:start;margin:0;width:min(78vw,420px)}.gal img{width:100%;border-radius:10px;border:1px solid var(--line);display:block}.gal figcaption{font-size:13px;color:var(--mut);margin-top:4px}
.warn{border-left:4px solid var(--sim);padding:10px 14px;background:light-dark(#fbf4e3,#2b2415);border-radius:6px;font-size:15px}
.quote{font-family:Newsreader,serif;font-size:18px;margin:0 0 4px}.road{margin-bottom:14px}
pre,.scroll{overflow-x:auto}html{scroll-padding-top:64px}
@media(max-width:600px){table{font-size:13px}.stack thead{display:none}.stack tr{display:grid;padding-block:10px}.stack td{display:flow-root;border:0;padding:3px 0;padding-inline-start:8em;text-align:start}.stack td::before{content:attr(data-l);float:inline-start;width:7.5em;margin-inline-start:-8em;white-space:normal;color:var(--mut)}.stack td:empty{display:none}}
</style><script>new MutationObserver(()=>{for(const c of document.querySelectorAll('.stack td:not([data-l])')){let i=0,p=c;while(p=p.previousElementSibling)i+=p.colSpan;c.dataset.l=c.closest('table').rows[0].cells[i]?.textContent||''}}).observe(document,{childList:true,subtree:true})</script></head><body>
<header class="band hero"><div class="w">
<p class="note">Raport z ${e(args.label || 'pilotażu')} · ${new Date(A.generatedAt).toLocaleDateString('pl-PL')} · ${A.nSessions} sesji przeglądarki, ${A.nJudged} agentów-person</p>
<h1>ITODI: ${overall}/100. Najwięcej agentów rezygnuje na etapie „${e(stageName[topStage] || topStage)}”.</h1>
<p>${e(JT?.scores?.comment || '')}</p>
<div class="kpis">
<div class="kpi"><b>${overall}</b><span>ocena łączna 0–100 (50% symulacja, 25% pomiar, 25% eksperci)</span></div>
<div class="kpi"><b>${pct(S.conversionPct)}</b><span>symulowana konwersja <span class="tag">symulacja</span><br>${ci(S.conversionCI95)}</span></div>
<div class="kpi"><b>${pct(S.addToCartPct)}</b><span>symulowane dodanie do koszyka<br>${ci(S.addToCartCI95)}</span></div>
<div class="kpi"><b>${pct(S.cartAbandonmentPct)}</b><span>porzucone koszyki <span class="tag">symulacja</span></span></div>
<div class="kpi"><b>${sec(Math.max(...medReady))}</b><span>konfigurator gotowy (najwolniejsza mediana) <span class="tag">pomiar</span></span></div>
</div>
<p class="note" style="margin-top:20px">Liczby oznaczone „symulacja” pochodzą od syntetycznych person (agentów AI) i nie są danymi prawdziwych klientów ITODI. Przy ${A.nJudged} agentach przedziały niepewności są szerokie – pilot sprawdza metodę i wskazuje problemy, nie mierzy rynku.</p>
</div></header>
<nav class="nav"><div class="w scroll"><a href="#lejek">Mapa rezygnacji</a><a href="#problemy">Problemy</a><a href="#konfigurator">Konfigurator</a><a href="#bledy">Błędy techniczne</a><a href="#opinie">Opinie agentów</a><a href="#eksperci">Eksperci</a><a href="#top20">Top 20</a><a href="#plan">Priorytety</a><a href="#design">Nowy design</a><a href="#sprzedaz">Wpływ na sprzedaż</a><a href="#metoda">Metoda i koszty</a></div></nav>

<section class="band" id="lejek"><div class="w grid2">
<div><h2>Mapa miejsc rezygnacji <span class="tag t-sim">symulacja</span></h2><p class="muted">Etap, na którym agent zdecydował, że nie kupi. Najedź na pasek, aby zobaczyć szczegóły.</p>${bars(funnelRows, Math.max(1, ...funnelRows.map((r) => r.value)))}</div>
<div><h3>Dlaczego rezygnowali</h3><ul>${S.abandonReasons.slice(0, 9).map((r) => `<li><b>${e(stageName[r.stage] || r.stage)}</b> – ${e(r.reason)} <span class="muted">(${e(r.persona)}, ${e(r.segment)}, ${e(r.device)})</span></li>`).join('')}</ul></div>
</div></section>

<section class="band" id="problemy" style="background:var(--soft)"><div class="w grid2">
<div><h2>Najczęstsze problemy <span class="tag t-sim">symulacja</span></h2><p class="muted">Odsetek agentów, którzy zgłosili problem w danej kategorii (posortowane wg wagi: krytyczny = 3, poważny = 2, drobny = 1).</p>${bars(probRows, 100)}</div>
<div><h3>Czego brakowało do zaufania</h3><ul>${S.missingToTrust.slice(0, 10).map((m) => `<li>${e(m.item)} <span class="muted">(${m.count})</span></li>`).join('')}</ul>
<h3>Oceny (0–100)</h3><div class="scroll"><table><tbody>${Object.entries({ firstImpression: 'Pierwsze wrażenie', visualAppeal: 'Atrakcyjność wizualna', navigationEase: 'Nawigacja', configuratorEase: 'Konfigurator', priceAcceptability: 'Akceptacja ceny', trust: 'Zaufanie do marki', mobileComfort: 'Wygoda na telefonie/tablecie' }).map(([k, l]) => `<tr><td>${l}</td><td class="n">${S.scores100[k] ?? '–'}</td></tr>`).join('')}<tr><td>Średnie prawdopodobieństwo zakupu</td><td class="n">${Math.round((S.scores.purchaseProbability || 0) * 100)}%</td></tr></tbody></table></div></div>
</div></section>

<section class="band" id="konfigurator"><div class="w">
<h2>Ocena konfiguratora</h2>
<div class="grid2"><div class="card"><h4>Fakty z sesji <span class="tag t-mea">pomiar</span></h4>
<div class="scroll"><table><thead><tr><th>Urządzenie</th><th class="n">n</th><th class="n">Mediana</th><th class="n">p90</th><th class="n">Max</th></tr></thead><tbody>${readyRows}</tbody></table></div>
<ul><li>Ukryty „Dalej”: ${M.hiddenNextButton.sessions} z ${M.hiddenNextButton.of} sesji.</li><li>Liczba kroków: ${Object.entries(M.configuratorSteps).map(([k, v]) => `${furnName[k]} ${v.steps}`).join(', ')}.</li><li>Wybór rodziny materiału: ${e(matD || '–')}.</li><li>Cena powyżej budżetu persony: ${M.priceOverBudget.sessions} z ${M.priceOverBudget.of} konfiguracji.</li><li>Informacja w podsumowaniu: ${e(M.summaryDeliveryInfo.join(' / ') || 'brak')}.</li><li>„Dodaj do koszyka” widoczny w podsumowaniu: ${M.addToCartVisible} z ${M.hiddenNextButton.of} (nie klikano).</li></ul></div>
<div class="card"><h4>Co myliło agentów <span class="tag t-sim">symulacja</span></h4><ul>${S.configuratorConfusions.slice(0, 14).map((c) => `<li>${e(c)}</li>`).join('')}</ul></div></div>
</div></section>

<section class="band" id="bledy" style="background:var(--soft)"><div class="w">
<h2>Rzeczywiste błędy techniczne <span class="tag t-mea">pomiar</span></h2>
<p class="muted">Zmierzone w prawdziwych sesjach przeglądarki, niezależnie od opinii agentów. Ocena techniczna: <b>${M.techScore}/100</b>.</p>
<div class="scroll"><table class="stack"><thead><tr><th>Błąd</th><th>Dowód</th><th>Waga</th></tr></thead><tbody>${techBugs.map((b) => `<tr><td><b>${e(b[0])}</b></td><td>${e(b[1])}</td><td>${e(b[2])}</td></tr>`).join('')}</tbody></table></div>
<h3 style="margin-top:28px">Czasy ładowania stron</h3><div class="scroll"><table><thead><tr><th>Etap</th><th class="n">n</th><th class="n">Mediana</th><th class="n">p90</th></tr></thead><tbody>${loadRows}</tbody></table></div>
<p class="muted">Czasy zmierzono z zablokowanymi skryptami analitycznymi i reklamowymi, więc u prawdziwych klientów strony ładują się wolniej. Serwer testowy jest poza Polską.</p>
</div></section>

<section class="band" id="opinie"><div class="w">
<h2>Opinie agentów <span class="tag t-sim">symulacja</span></h2>
<div class="grid2">${S.quotes.slice(0, 8).map((q) => `<div class="card"><p class="quote">„${e(q.quote)}”</p><p class="muted">${e(q.persona)} · ${e(q.who)} (persona fikcyjna)</p></div>`).join('')}</div>
<div class="grid2" style="margin-top:20px"><div>${segTable(A.sample.device, 'Według urządzenia')}${segTable(A.sample.segment, 'Według segmentu')}</div><div>${segTable(A.sample.priceTier, 'Według budżetu')}${segTable(A.sample.furniture, 'Według mebla')}</div></div>
<div class="grid2" style="margin-top:20px"><div class="card"><h4>Co się podobało</h4>${list(S.liked.slice(0, 10))}</div><div class="card"><h4>Czego chcieli</h4>${list(S.wishes.slice(0, 10))}</div></div>
</div></section>

<section class="band" id="eksperci" style="background:var(--soft)"><div class="w"><h2>Dwie niezależne oceny ekspertów <span class="tag t-exp">ekspert</span></h2>
<div class="grid2">${spec(UI, 'Senior UI/UX Designer')}${spec(CV, 'Senior UX &amp; Conversion Specialist')}</div>
${JT ? `<div class="grid2" style="margin-top:20px"><div class="card"><h4>Zgodni co do</h4>${list(JT.agreements)}</div><div class="card"><h4>Różnice i rozstrzygnięcia</h4><ul>${(JT.disagreements || []).map((d) => `<li><b>${e(d.topic)}</b><br><span class="muted">UI: ${e(d.uiView)}<br>Konwersja: ${e(d.conversionView)}</span><br>→ ${e(d.resolution)}</li>`).join('')}</ul></div></div>` : ''}
</div></section>

<section class="band" id="top20"><div class="w"><h2>20 najważniejszych rekomendacji <span class="tag t-exp">wspólne</span></h2>
<div class="scroll"><table class="stack"><thead><tr><th class="n">#</th><th>Problem</th><th>Zmiana i dowód</th><th>Priorytet</th><th>Wpływ</th><th>Nakład</th></tr></thead><tbody>${top20}</tbody></table></div></div></section>

<section class="band" id="plan" style="background:var(--soft)"><div class="w"><h2>Priorytety wdrożenia</h2><div class="grid2">${road}</div></div></section>

<section class="band" id="design"><div class="w"><h2>Propozycje nowego designu</h2><div class="grid2">${design}</div>
<h3 style="margin-top:28px">Zrzuty z sesji</h3><div class="gal" tabindex="0">${gallery.map((g) => `<figure><img src="${g.src}" alt="${e(g.cap)}" loading="lazy"><figcaption>${e(g.cap)}</figcaption></figure>`).join('')}</div></div></section>

<section class="band" id="sprzedaz" style="background:var(--soft)"><div class="w"><h2>Przewidywany wpływ na sprzedaż <span class="tag t-exp">szacunek</span></h2>
${impact ? `<div class="grid2"><div class="card"><h4>Scenariusze (względny wzrost konwersji)</h4><div class="scroll"><table><thead><tr><th>Scenariusz</th><th class="n">Wzrost</th><th>Co go daje</th></tr></thead><tbody>${impact.scenarios.map((s) => `<tr><td>${e(s.name)}</td><td class="n">+${e(s.relativeConversionLiftPct?.[0])}–${e(s.relativeConversionLiftPct?.[1])}%</td><td>${e(s.drivers)}</td></tr>`).join('')}</tbody></table></div><p class="muted">${e(impact.howToVerify)}</p></div><div class="card"><h4>Założenia</h4>${list(impact.assumptions)}<h4>Zastrzeżenia</h4>${list(impact.caveats)}</div></div>` : '<p>Panel ekspertów nie został uruchomiony.</p>'}
<p class="warn">To szacunek ekspercki oparty na symulacji i wzorcach branżowych, a nie prognoza z danych sprzedażowych ITODI. Wiarygodną miarę da test A/B albo porównanie analityki przed i po zmianie.</p>
</div></section>

<section class="band" id="metoda"><div class="w grid2">
<div><h2>Metoda</h2><ol><li>${A.nJudged} fikcyjnych person (wiek, budżet, styl, segment, urządzenie, doświadczenie, zdecydowanie, potrzeby i obawy). Próba pilotażowa jest warstwowa: celowo więcej tabletów i profesjonalistów, żeby każdy segment wystąpił.</li><li>Każda persona miała własną, prawdziwą sesję Chromium (Playwright) na itodi.pl: wejście, nawigacja, karta produktu, konfigurator z wymiarami i materiałem persony, podsumowanie, pusty koszyk.</li><li>Agent AI (model ${e(A.cost.model)}) odegrał personę na zrzutach ekranu i pomiarach własnej sesji.</li><li>Dwóch specjalistów AI oceniło wyniki niezależnie według skilli Apple HIG, a potem wspólnie ustaliło rekomendacje.</li></ol>
<p class="muted">Ograniczenia: modele językowe kupują ostrożniej niż ludzie i mocniej reagują na cenę. Checkout nie był obserwowany, więc decyzja o zamówieniu jest hipotetyczna. Bardziej wiarygodne niż wartości bezwzględne są ranking problemów i porównanie przed/po przy tym samym zestawie person.</p></div>
<div><h2>Bezpieczeństwo i koszty</h2><div class="scroll"><table><tbody>
<tr><td>Kliknięcia „Dodaj do koszyka”</td><td class="n">${A.safety.addToCartClicks}</td></tr>
<tr><td>Zablokowane próby zapisu (koszyk/zamówienie/formularze)</td><td class="n">${A.safety.blockedWriteAttempts}</td></tr>
<tr><td>Zablokowane zapytania do analityki, reklam i płatności</td><td class="n">${A.safety.thirdPartyBlocked}</td></tr>
<tr><td>Zgody cookies</td><td class="n">0</td></tr>
<tr><td>Koszt agentów (równowartość API)</td><td class="n">$${String(A.cost.judgeUsd).replace('.', ',')}</td></tr>
<tr><td>Koszt na agenta</td><td class="n">$${String(A.cost.perAgentUsd).replace('.', ',')}</td></tr>
<tr><td>Koszt panelu ekspertów</td><td class="n">$${String(Math.round(((UI?._meta?.costUsd || 0) + (CV?._meta?.costUsd || 0) + (JT?._meta?.costUsd || 0)) * 100) / 100).replace('.', ',')}</td></tr>
</tbody></table></div>
<p class="muted">Sklep nie był modyfikowany. Ruch był niski: 2 przeglądarki naraz, z ludzkimi przerwami. Skrypty analityczne były zablokowane, więc statystyki ITODI nie zostały zanieczyszczone.</p></div>
</div></section>
<script>{const g=document.querySelector('.gal');g&&g.addEventListener('keydown',ev=>{if(ev.key==='ArrowRight')g.scrollBy({left:300,behavior:'smooth'});if(ev.key==='ArrowLeft')g.scrollBy({left:-300,behavior:'smooth'})})}</script>
</body></html>`;
fs.writeFileSync(path.join(OUT, 'index.html'), html);
console.error('raport: ' + path.join(OUT, 'index.html') + ' (' + gallery.length + ' zrzutów)');
