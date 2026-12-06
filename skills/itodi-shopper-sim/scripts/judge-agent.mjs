#!/usr/bin/env node
// LLM shopper agent: role-plays one persona over its own recorded browser session (screenshots + measured facts)
// and returns structured, simulated judgments. Uses the local Claude Code CLI headless (`claude -p`), Read-only tools.
// Usage: node scripts/judge-agent.mjs --persona-file personas.jsonl --run runs/x [--model sonnet] [--concurrency 3]
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (v.startsWith('--') ? [...a, [v.slice(2), arr[i + 1]]] : a), []));
const RUN = path.resolve(args.run);
const model = args.model || 'sonnet';
const conc = +(args.concurrency || 3);
const personas = Object.fromEntries(fs.readFileSync(args['persona-file'], 'utf8').trim().split('\n').map(JSON.parse).map((p) => [p.id, p]));
const ids = fs.readdirSync(RUN).filter((d) => fs.existsSync(path.join(RUN, d, 'journey.json')) && personas[d] && (args.force || !fs.existsSync(path.join(RUN, d, 'judgment.json'))));
const CATS = ['wydajność/ładowanie', 'nawigacja', 'wyszukiwarka', 'czytelność treści', 'wygląd/estetyka', 'konfigurator – kroki', 'konfigurator – wymiary', 'konfigurator – materiały', 'cena/przejrzystość ceny', 'zaufanie/marka', 'dostawa/termin/montaż', 'mobile/dotyk', 'komunikaty/język', 'koszyk/checkout', 'inne'];
const STAGES = ['wejscie', 'kategoria', 'produkt', 'konfigurator-start', 'konfigurator-wymiary', 'konfigurator-material', 'konfigurator-podsumowanie', 'dodanie-do-koszyka', 'checkout'];

function compactJourney(j) {
  return {
    device: j.device,
    steps: j.steps.map((s) => ({ stage: s.stage, screenshot: s.shot, url: s.url, loadMs: s.ms, h1: s.h1, navigation: s.navigation, productCount: s.productCount, priceShown: s.priceShown, configuratorCtas: s.configuratorCtas, visibleText: (s.aboveFoldText || '').slice(0, 700), infoOnPage: s.mentions })),
    configurator: j.configurator,
    note: 'Checkout i płatność NIE były obserwowane (sklep produkcyjny, przycisk „Dodaj do koszyka” tylko sprawdzony). Decyzję o koszyku i zamówieniu podejmij hipotetycznie na podstawie tego, co widziałeś.'
  };
}

function prompt(p, j) {
  return `Jesteś symulowanym klientem sklepu z meblami na wymiar ITODI (itodi.pl). To badanie UX z syntetycznymi personami – NIE jesteś prawdziwym klientem i to wiesz, ale masz wiernie odegrać poniższą personę: jej budżet, cierpliwość, umiejętności cyfrowe, obawy i kryteria.

PERSONA (fikcyjna):
${JSON.stringify(p, null, 1)}

TWOJA SESJA (prawdziwa sesja przeglądarki na ${j.device}; pomiary są faktami, nie opiniami):
${JSON.stringify(compactJourney(j), null, 1)}

Zrzuty ekranu są w bieżącym katalogu (pliki .jpg wymienione w polu "screenshot"). Obejrzyj KAŻDY z nich narzędziem Read, zanim ocenisz – oceniasz to, co widać na ekranie tego urządzenia.

Zasady:
- Reaguj jak ta persona: np. osoba 64 lata z niskimi umiejętnościami cyfrowymi inaczej niż architekt na desktopie. Uwzględnij czasy ładowania (loadMs; ~>4000 ms frustruje, konfigurator gotowy po readyMs).
- Cena: porównaj cenę z konfiguratora (configurator.endPrice) z budgetMaxPLN.
- Zrzut to jedna chwila: jeśli coś wygląda na niedoładowane (szare kafelki, puste miejsca), opisz to jako wrażenie, ale nie zakładaj, że strona jest zepsuta.
- Nie wymyślaj elementów, których nie ma na zrzutach/w tekście. Jeśli czegoś nie widziałeś (np. opinii), napisz, że tego brakowało albo nie zauważyłeś.
- Bądź szczery i krytyczny, ale sprawiedliwy – wskaż też, co Ci się podobało.
- Etapy (stage) używaj wyłącznie z listy: ${STAGES.join(', ')}.
- Kategorie problemów wyłącznie z listy: ${CATS.join(' | ')}.

Odpowiedz WYŁĄCZNIE jednym obiektem JSON (bez komentarza, bez bloku kodu) o strukturze:
{"persona":"${p.id}",
 "stages":[{"stage":"…","impression":1-7,"clarity":1-7,"thought":"≤25 słów, pierwsza osoba","would_continue":true/false}],
 "firstImpression":{"score":1-7,"comment":"…"},
 "visualAppeal":1-7, "navigationEase":1-7, "configuratorEase":1-7, "mobileComfort":1-7 lub null gdy desktop,
 "configuratorConfusions":["…"],
 "priceAcceptability":{"price":liczba|null,"vsBudget":"poniżej|w budżecie|powyżej|nie wiem","score":1-7,"comment":"…"},
 "trust":{"score":1-7,"missingToTrust":["…"]},
 "decision":{"addToCart":true/false,"checkoutComplete":true/false,"abandonStage":"etap z listy lub null gdy kupuje","abandonReason":"…","purchaseProbability":0.0-1.0,"nextAction":"np. odkładam, dzwonię na konsultację, zamawiam próbki, porównuję z konkurencją"},
 "problems":[{"category":"…","severity":"krytyczny|poważny|drobny","where":"etap","description":"…"}],
 "liked":["…"], "wishes":["…"],
 "quote":"jedno zdanie, jak powiedziałaby to persona"}`;
}

function runClaude(cwd, text) {
  return new Promise((resolve) => {
    const c = spawn('claude', ['-p', '--model', model, '--output-format', 'json', '--allowedTools', 'Read', '--disallowedTools', 'Bash,Write,Edit,WebFetch,WebSearch,Task', '--max-turns', '20'], { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    c.stdout.on('data', (d) => (out += d)); c.stderr.on('data', (d) => (err += d));
    c.on('close', (code) => resolve({ code, out, err }));
    c.stdin.end(text);
  });
}

function extractJson(s) {
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b < 0) throw new Error('brak JSON');
  return JSON.parse(s.slice(a, b + 1));
}

let i = 0, totalCost = 0;
await Promise.all(Array.from({ length: conc }, async () => {
  while (i < ids.length) {
    const id = ids[i++]; const dir = path.join(RUN, id);
    const j = JSON.parse(fs.readFileSync(path.join(dir, 'journey.json'), 'utf8'));
    const t0 = Date.now();
    for (let attempt = 1; attempt <= 2; attempt++) {
      const r = await runClaude(dir, prompt(personas[id], j));
      try {
        const env = JSON.parse(r.out);
        const judgment = extractJson(env.result || '');
        judgment._meta = { model, costUsd: env.total_cost_usd, usage: env.usage, durationMs: Date.now() - t0, turns: env.num_turns, simulated: true };
        fs.writeFileSync(path.join(dir, 'judgment.json'), JSON.stringify(judgment, null, 1));
        totalCost += env.total_cost_usd || 0;
        console.error(`${id} ok ${(Date.now() - t0) / 1000}s $${(env.total_cost_usd || 0).toFixed(3)} kup=${judgment.decision?.addToCart} porzuca=${judgment.decision?.abandonStage}`);
        break;
      } catch (e) {
        console.error(`${id} próba ${attempt} nieudana: ${e.message} ${r.err.slice(0, 200)} ${r.out.slice(0, 200)}`);
      }
    }
  }
}));
console.error(`Razem (równowartość API): $${totalCost.toFixed(2)}`);
