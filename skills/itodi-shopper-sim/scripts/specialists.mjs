#!/usr/bin/env node
// Two independent Apple-HIG design specialists review the run, then a joint panel writes shared recommendations.
// Usage: node scripts/specialists.mjs --run runs/x --apple-ui <dir of apple-ui skill> --apple-design <dir of apple-design skill> [--model opus]
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (v.startsWith('--') ? [...a, [v.slice(2), arr[i + 1]]] : a), []));
const RUN = path.resolve(args.run);
const model = args.model || 'opus';
const PANEL = path.join(RUN, 'panel'); fs.mkdirSync(path.join(PANEL, 'shots'), { recursive: true });
const agg = JSON.parse(fs.readFileSync(path.join(RUN, 'aggregate.json'), 'utf8'));
const verified = fs.existsSync(path.join(RUN, 'verified.json')) ? JSON.parse(fs.readFileSync(path.join(RUN, 'verified.json'), 'utf8')) : [];
const appleDirs = [args['apple-ui'], args['apple-design']].filter((d) => d && fs.existsSync(d)).map((d) => path.resolve(d));

// Representative screenshots: one session per device class, every stage.
const S = path.join(RUN, 'sessions');
const shots = [];
const byDev = {};
for (const id of fs.readdirSync(S)) { const f = path.join(S, id, 'journey.json'); if (!fs.existsSync(f)) continue; const j = JSON.parse(fs.readFileSync(f, 'utf8')); const cls = /iPhone|Pixel/.test(j.device) ? 'telefon' : /iPad/.test(j.device) ? 'tablet' : 'desktop'; (byDev[cls] = byDev[cls] || []).push([id, j]); }
for (const [cls, list] of Object.entries(byDev)) {
  const [id, j] = list.sort((a, b) => b[1].steps.length - a[1].steps.length)[0];
  for (const s of j.steps) { const name = `${cls}-${s.shot}`; fs.copyFileSync(path.join(S, id, s.shot), path.join(PANEL, 'shots', name)); shots.push(`shots/${name} (${cls}, ${j.device}, etap ${s.stage}, ${s.url})`); }
}

const common = `Kontekst: ITODI (itodi.pl) – polski producent mebli na wymiar z konfiguratorem 3D. Cel właściciela: sklep premium inspirowany Apple, intuicyjny konfigurator, wysoka konwersja.
Masz dane z badania: ${agg.nSessions} rzeczywistych sesji przeglądarki (pomiary = FAKTY) oraz ${agg.nJudged} ocen syntetycznych person LLM (= SYMULACJA, nie dane klientów). Plik: ../aggregate.json (przeczytaj w całości).
Zrzuty ekranu reprezentatywnych sesji (obejrzyj wszystkie narzędziem Read):
${shots.map((s) => '- ' + s).join('\n')}
Standard oceny: skille Apple w katalogach ${appleDirs.join(' oraz ')} – przeczytaj ich SKILL.md i potrzebne pliki references (zasady HIG: clarity, deference, depth, hierarchia, typografia, kolor, układ, feedback, przyciski; wzorce stron produktowych apple.com). Powołuj się na konkretne zasady.
${verified.length ? 'Ustalenia zweryfikowane ręcznie (mają pierwszeństwo przed interpretacją zrzutów):\n' + verified.map((v) => '- ' + v.finding + ' [' + v.status + ']').join('\n') + '\n' : ''}Rozróżniaj zawsze: [pomiar] – fakt zapisany liczbowo w aggregate.json (czasy, błędy JS/HTTP, ukryty „Dalej”, ceny); [zrzut] – coś widocznego na pojedynczym zrzucie (to chwila w czasie, np. obrazki mogły się jeszcze ładować – oznacz „do weryfikacji”, jeśli nie potwierdza tego pomiar); [symulacja] – opinia person; [ekspert] – Twój osąd. Nie przedstawiaj symulacji jako danych klientów. Pisz po polsku.`;

const roles = {
  'ui-designer': `Jesteś „Senior UI/UX Designer” z wieloletnim doświadczeniem w projektowaniu według Apple Human Interface Guidelines i stylu apple.com. Oceniasz NIEZALEŻNIE (nie znasz opinii drugiego specjalisty): hierarchię wizualną, typografię, kolor i kontrast, odstępy i siatkę, spójność komponentów, jakość zdjęć/podglądu 3D, czytelność konfiguratora, wersję mobilną (dotyk, rozmiary celów), mikrointerakcje i feedback.`,
  'conversion': `Jesteś „Senior UX & Conversion Specialist” (e-commerce premium, konfiguratory produktów, zasady Apple HIG dot. jasności, feedbacku i prowadzenia użytkownika). Oceniasz NIEZALEŻNIE (nie znasz opinii drugiego specjalisty): lejek i miejsca rezygnacji, tarcie w konfiguratorze, przejrzystość ceny, zaufanie (opinie, gwarancja, zwroty, termin), ścieżkę do koszyka i zamówienia, mobile, szybkość, komunikaty, wsparcie (konsultacja, próbki).`
};
const schemaOne = `Odpowiedz WYŁĄCZNIE obiektem JSON: {"role":"…","score":0-100,"summary":"3–4 zdania","strengths":["…"],"findings":[{"title":"…","evidence":"[pomiar]/[symulacja]/[ekspert] …","higPrinciple":"…","severity":"krytyczny|poważny|drobny","screens":["shots/…"]}],"recommendations":[{"title":"…","change":"konkretna zmiana projektowa","why":"…","expectedEffect":"…","effort":"S|M|L"}]}. 8–14 findings, 10–15 recommendations.`;

function runClaude(text, cwd) {
  return new Promise((resolve) => {
    const a = ['-p', '--model', model, '--output-format', 'json', '--allowedTools', 'Read,Glob,Grep', '--disallowedTools', 'Bash,Write,Edit,WebFetch,WebSearch,Task', '--max-turns', '60'];
    for (const d of appleDirs) a.push('--add-dir', d);
    a.push('--add-dir', RUN);
    const c = spawn('claude', a, { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    c.stdout.on('data', (d) => (out += d)); c.stderr.on('data', (d) => (err += d));
    c.on('close', () => resolve({ out, err })); c.stdin.end(text);
  });
}
const extract = (s) => JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1));
async function ask(name, text) {
  for (let k = 1; k <= 2; k++) {
    const t0 = Date.now(); const r = await runClaude(text, PANEL);
    try { const env = JSON.parse(r.out); const j = extract(env.result); j._meta = { model, costUsd: env.total_cost_usd, durationMs: Date.now() - t0 }; fs.writeFileSync(path.join(PANEL, name + '.json'), JSON.stringify(j, null, 1)); console.error(`${name} ok $${(env.total_cost_usd || 0).toFixed(2)} ${(Date.now() - t0) / 1000}s`); return j; }
    catch (e) { console.error(`${name} próba ${k}: ${e.message} ${r.err.slice(0, 300)} ${r.out.slice(0, 300)}`); }
  }
  throw new Error(name + ' failed');
}

const [ui, conv] = await Promise.all(Object.entries(roles).map(([k, v]) => (fs.existsSync(path.join(PANEL, k + '.json')) && !args.force ? JSON.parse(fs.readFileSync(path.join(PANEL, k + '.json'))) : ask(k, `${v}\n\n${common}\n\n${schemaOne}`))));

const joint = `Jesteście panelem dwóch ekspertów: „Senior UI/UX Designer” i „Senior UX & Conversion Specialist”. Każdy z Was ocenił ITODI niezależnie – oceny są w plikach ui-designer.json i conversion.json (bieżący katalog). Przeczytajcie je, ../aggregate.json oraz w razie potrzeby zrzuty z katalogu shots/ i skille Apple.
${common}
Zadanie: wspólne rekomendacje. Gdzie się zgadzacie – połączcie; gdzie się różnicie – pokażcie oba stanowiska i rozstrzygnięcie. Przewidywany wpływ na sprzedaż podajcie jako przedziały z jawnymi założeniami i niepewnością (to szacunek ekspercki, nie prognoza z danych sprzedażowych; dane o realnej konwersji ITODI nie są znane).
Odpowiedz WYŁĄCZNIE obiektem JSON:
{"scores":{"ui":0-100,"conversion":0-100,"joint":0-100,"comment":"…"},
 "agreements":["…"],"disagreements":[{"topic":"…","uiView":"…","conversionView":"…","resolution":"…"}],
 "top20":[{"rank":1,"title":"…","problem":"…","change":"…","evidence":"[pomiar] … / [symulacja] …","higPrinciple":"…","impact":"wysoki|średni|niski","effort":"S|M|L","priority":"P0|P1|P2"}],
 "roadmap":{"P0":{"horizon":"0–2 tygodnie","items":["…"]},"P1":{"horizon":"2–6 tygodni","items":["…"]},"P2":{"horizon":"6–12 tygodni","items":["…"]}},
 "designProposals":[{"area":"strona główna|lista produktów|karta produktu|konfigurator – start|konfigurator – kroki|konfigurator – podsumowanie|koszyk/checkout|mobile","proposal":"…","details":["…"]}],
 "salesImpact":{"assumptions":["…"],"scenarios":[{"name":"ostrożny|bazowy|optymistyczny","relativeConversionLiftPct":[min,max],"drivers":"…"}],"caveats":["…"],"howToVerify":"…"}}
Dokładnie 20 pozycji w top20, posortowanych od najważniejszej.`;
await ask('joint', joint);
console.error('panel gotowy');
