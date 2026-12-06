#!/usr/bin/env node
// Generates N synthetic shopper personas (fictional, seeded, reproducible) as JSONL on stdout.
// Usage: node scripts/gen-personas.mjs --n 20 --seed 42 > personas.jsonl
// Stratified: the first rows of each run cover every segment × device × furniture type before random fill.
const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (v.startsWith('--') ? [...a, [v.slice(2), arr[i + 1]]] : a), []));
const N = +(args.n || 20);
let seed = +(args.seed || 42);
const rnd = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const wpick = (obj) => { const e = Object.entries(obj); const s = e.reduce((a, [, w]) => a + w, 0); let r = rnd() * s; for (const [k, w] of e) { if ((r -= w) <= 0) return k; } return e[0][0]; };
const between = (a, b) => Math.round(a + rnd() * (b - a));
const round = (v, step) => Math.round(v / step) * step;

const FIRST = { f: ['Anna', 'Katarzyna', 'Magdalena', 'Agnieszka', 'Joanna', 'Monika', 'Ewa', 'Natalia', 'Zofia', 'Aleksandra', 'Karolina', 'Marta', 'Julia', 'Barbara', 'Paulina', 'Weronika', 'Iwona', 'Dorota'], m: ['Piotr', 'Tomasz', 'Paweł', 'Michał', 'Krzysztof', 'Marcin', 'Jakub', 'Łukasz', 'Adam', 'Mateusz', 'Andrzej', 'Kamil', 'Wojciech', 'Bartosz', 'Grzegorz', 'Szymon'] };
const CITY = { 'Warszawa': 18, 'Kraków': 9, 'Wrocław': 8, 'Poznań': 7, 'Gdańsk/Trójmiasto': 7, 'Łódź': 5, 'Katowice/Śląsk': 7, 'miasto 50–200 tys.': 20, 'małe miasto': 12, 'wieś': 7 };
const SEGMENT = { 'klient indywidualny': 80, 'architekt wnętrz': 10, 'projektant/stylista': 6, 'firma / wykonawca': 4 };
const DEVICE = { phone: 55, desktop: 37, tablet: 8 };
const FURN = { wardrobe: 32, sideboard: 18, rtv_sideboard: 14, bookcase: 14, nightstand: 9, bathroom_cabinet: 13 };
const STYLE = ['skandynawski', 'japandi', 'nowoczesny minimalistyczny', 'klasyczny', 'loft/industrialny', 'glamour', 'boho', 'modern classic', 'ponadczasowy biały'];
const ENTRY = { home: 34, category: 22, product: 20, search: 10, configurator: 14 };
const TIER = { ekonomiczny: 33, 'średni': 42, premium: 25 };
const ROOM = { wardrobe: ['przedpokój', 'sypialnia', 'garderoba', 'wnęka pod skosem', 'pokój dziecka'], sideboard: ['salon', 'sypialnia', 'jadalnia', 'przedpokój'], rtv_sideboard: ['salon', 'sypialnia'], bookcase: ['salon', 'gabinet', 'pokój dziecka', 'wnęka'], nightstand: ['sypialnia'], bathroom_cabinet: ['łazienka', 'toaleta'] };
// Plausible PLN budget bands per furniture type and tier (fictional persona assumption, not market data).
const BUDGET = { wardrobe: [2500, 5000, 9000, 16000], sideboard: [900, 2200, 4000, 7500], rtv_sideboard: [700, 1800, 3500, 6500], bookcase: [800, 2000, 4000, 8000], nightstand: [300, 700, 1300, 2500], bathroom_cabinet: [600, 1500, 3000, 5500] };
const DIMS = { wardrobe: [[60, 300], [200, 280], [35, 65]], sideboard: [[80, 240], [60, 100], [35, 50]], rtv_sideboard: [[120, 300], [35, 60], [30, 50]], bookcase: [[60, 260], [90, 260], [25, 40]], nightstand: [[35, 70], [40, 65], [30, 45]], bathroom_cabinet: [[40, 140], [40, 90], [30, 50]] };
const GOALS = {
  'klient indywidualny': ['zmieścić mebel w nietypowej wnęce', 'wymienić stary mebel na ładniejszy', 'urządzić nowe mieszkanie od dewelopera', 'więcej miejsca do przechowywania', 'mebel pasujący kolorem do reszty wnętrza', 'prezent / urządzanie pokoju dziecka'],
  'architekt wnętrz': ['wycenić mebel dla klienta i wysłać mu projekt', 'sprawdzić dostępne dekory i jakość wykończeń', 'znaleźć sprawdzonego producenta na wymiar'],
  'projektant/stylista': ['dobrać mebel do aranżacji pod sesję', 'sprawdzić kolory i uchwyty do moodboardu'],
  'firma / wykonawca': ['zamówić kilka mebli do mieszkań na wynajem', 'porównać cenę z lokalnym stolarzem']
};
const CRITERIA = ['cena końcowa', 'termin realizacji', 'jakość materiałów', 'dokładność wymiarów', 'wygląd / estetyka', 'opinie innych klientów', 'darmowa dostawa', 'montaż', 'gwarancja i zwroty', 'możliwość konsultacji', 'próbki kolorów', 'łatwość zamówienia na telefonie'];
const FEARS = ['że źle zmierzę i mebel nie będzie pasował', 'ukrytych kosztów dostawy/montażu', 'że kolor na żywo będzie inny', 'długiego czasu oczekiwania', 'braku możliwości zwrotu mebla na wymiar', 'nieznanej marki', 'skomplikowanego konfiguratora', 'płatności z góry za całość'];

const combos = [];
for (const seg of Object.keys(SEGMENT)) for (const dev of Object.keys(DEVICE)) combos.push([seg, dev]);
const furnKeys = Object.keys(FURN);

const out = [];
for (let i = 0; i < N; i++) {
  // Stratified first pass: rotate segment×device and furniture so a small pilot still covers the space.
  const strat = i < combos.length * 1;
  const segment = strat ? combos[i % combos.length][0] : wpick(SEGMENT);
  const device = strat ? combos[i % combos.length][1] : wpick(DEVICE);
  const furniture = i < furnKeys.length * 3 ? furnKeys[i % furnKeys.length] : wpick(FURN);
  const sex = rnd() < 0.62 ? 'f' : 'm';
  const pro = segment !== 'klient indywidualny';
  const age = pro ? between(27, 58) : wpick({ a: 22, b: 34, c: 24, d: 12, e: 8 }) === 'a' ? between(24, 30) : between(31, 70);
  const tier = pro ? wpick({ ekonomiczny: 15, 'średni': 40, premium: 45 }) : wpick(TIER);
  const ti = ['ekonomiczny', 'średni', 'premium'].indexOf(tier);
  const b = BUDGET[furniture];
  const budgetMax = round(between(b[ti], b[ti + 1]), 100);
  const [W, H, D] = DIMS[furniture];
  const niche = rnd() < 0.55;
  const dims = { width: between(W[0], W[1]), height: between(H[0], H[1]), depth: between(D[0], D[1]) };
  const digital = age > 60 ? wpick({ niskie: 6, 'średnie': 3, wysokie: 1 }) : age < 35 ? wpick({ niskie: 1, 'średnie': 3, wysokie: 6 }) : wpick({ niskie: 2, 'średnie': 5, wysokie: 3 });
  const decisive = rnd() < (pro ? 0.6 : 0.4);
  const crit = [...CRITERIA].sort(() => rnd() - 0.5).slice(0, 4);
  if (tier === 'ekonomiczny' && !crit.includes('cena końcowa')) crit[0] = 'cena końcowa';
  out.push({
    id: `P${String(i + 1).padStart(4, '0')}`,
    name: `${pick(FIRST[sex])} (persona fikcyjna)`,
    sex, age, city: wpick(CITY), segment, device,
    priceTier: tier, budgetMaxPLN: budgetMax,
    furniture, room: pick(ROOM[furniture]), style: pick(STYLE),
    needsCustomSize: niche || pro, dims, nicheNote: niche ? 'wnęka/nietypowe miejsce, wymiary zmierzone' : 'wymiary orientacyjne',
    digitalSkill: digital, onlineFurnitureBefore: rnd() < (pro ? 0.85 : 0.45),
    decisiveness: decisive ? 'zdecydowany' : 'niezdecydowany',
    patience: decisive ? (digital === 'niskie' ? 'średnia' : 'wysoka') : pick(['niska', 'średnia']),
    entry: wpick(ENTRY), usesSearch: digital === 'wysokie' ? rnd() < 0.5 : rnd() < 0.2,
    goal: pick(GOALS[segment]), criteria: crit, fear: pick(FEARS),
    wantsMaterial: tier === 'premium' ? pick(['fornir', 'drewno lite', 'MDF lakierowany']) : tier === 'średni' ? pick(['MDF lakierowany', 'laminat']) : 'laminat'
  });
}
for (const p of out) process.stdout.write(JSON.stringify(p) + '\n');
process.stderr.write(`Wygenerowano ${out.length} person (seed ${args.seed || 42}).\n`);
