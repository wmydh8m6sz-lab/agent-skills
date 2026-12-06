---
name: itodi-shopper-sim
description: Runs a safe multi-agent shopper simulation of the ITODI furniture e-shop (itodi.pl) — synthetic personas drive real Playwright browser sessions (home, category, product, 3D configurator, cart view), Claude agents judge each session as their persona, and two Apple-HIG design specialists write joint recommendations into a Polish report. Use after every ITODI update or when asked to "przetestuj sklep agentami", "symulacja klientów ITODI", "pilotaż 20 agentów", "uruchom 100/1000 agentów", "raport konwersji ITODI".
---

# ITODI Shopper Simulation

Synthetic customers (personas) visit the live shop in real browsers, an LLM agent role-plays each persona over its own recorded session, and two Apple-HIG specialists review everything independently before agreeing on joint recommendations. The output separates **measured technical facts** from **simulated opinions**; simulated numbers are never customer data.

## How It Works

1. `gen-personas.mjs` – seeded, reproducible personas (age, budget, style, segment: individual / architect / designer / company, price tier, device phone/tablet/desktop, digital skill, decisiveness, entry point, needs and fears). The first rows are stratified so a 20-agent pilot covers every segment × device × furniture type.
2. `run-session.mjs` – one real Playwright session per persona: entry (home / category / product "from Google" / search / configurator) → navigation (menu, hamburger or search) → product page → configurator (sets the persona's own dimensions, picks its material family, walks every step to the summary) → empty cart view. Records screenshots, load times, configurator readiness, price changes, JS/HTTP errors.
3. `judge-agent.mjs` – `claude -p` (Read-only tools) role-plays the persona over its screenshots and facts → `judgment.json` (scores, thoughts per stage, price acceptability, trust, simulated add-to-cart / order decision, abandonment stage and reason, problems by category).
4. `aggregate.mjs` – simulated conversion and cart abandonment with Wilson 95% intervals, abandonment funnel, problem frequency, segment splits; measured technical facts and a technical score; safety audit; API-equivalent cost.
5. `specialists.mjs` – "Senior UI/UX Designer" and "Senior UX & Conversion Specialist" review independently against the Apple skills (`apple-ui`, `apple-design`), then a joint panel writes Top 20, roadmap P0–P2, design proposals and a sales-impact range with assumptions.
6. `build-report.mjs` – Polish HTML report (`report/index.html`).

## Safety (enforced in code)

- Production by default: **no add-to-cart click, no checkout, no forms, no payments**. The add-to-cart button is only inspected.
- Blocks analytics/ads/consent hosts (no pollution of the shop's statistics) and payment providers; aborts and logs any non-GET request to cart/order/contact/account/newsletter paths; refuses clicks on buying/sending/consent buttons.
- Low load: concurrency 2, human-like pauses, pause between sessions. 1000 agents ≈ 15–20k page views spread over hours — run off-peak and only with the owner's consent.
- Never accept cookies. Never change the shop.
- Cart and checkout can be tested only on a staging copy: set `baseUrl` to staging and `allowCartWrites` in a copy of the config (not implemented for production on purpose).

## Usage

```bash
SK=skills/itodi-shopper-sim; RUN=runs/$(date +%F)-pilot20
mkdir -p $RUN
node $SK/scripts/gen-personas.mjs --n 20 --seed 42 > $RUN/personas.jsonl
node $SK/scripts/run-session.mjs --config $SK/config/itodi.json --persona-file $RUN/personas.jsonl --out $RUN/sessions --concurrency 2
node $SK/scripts/judge-agent.mjs --persona-file $RUN/personas.jsonl --run $RUN/sessions --model sonnet --concurrency 3
node $SK/scripts/aggregate.mjs --persona-file $RUN/personas.jsonl --run $RUN/sessions --out $RUN/aggregate.json
node $SK/scripts/specialists.mjs --run $RUN --apple-ui <path>/apple-skill/skills/apple-ui --apple-design <path>/apple-design-skill --model opus
node $SK/scripts/build-report.mjs --run $RUN
```

**Arguments:**
- `--n` number of personas (20 pilot → 100 → 1000); `--seed` keeps runs comparable between shop versions (same personas before/after a change).
- `--model` for persona agents: `sonnet` (default, best quality/cost) or `haiku` (≈20× cheaper, for 1000 runs); specialists use `opus`.
- Sessions and judgments are resumable: existing `journey.json` / `judgment.json` are skipped (`--force 1` to redo).

**Examples:**
- Pilot: `--n 20`. Scale-up: `--n 100`, then `--n 1000` (only after owner approval).
- Before/after a release: run the same `--seed` and compare the two `aggregate.json` files.

Requirements: Node 18+, Playwright with Chromium, Claude Code CLI (`claude`) logged in. No other API key needed.

## Output

```
P0002 desktop 1440×900 sideboard entry=home steps=7 cfgReady=13101ms price 1910.49→2845.13 ok
P0002 ok 26s $0.188 kup=false porzuca=konfigurator-material
agregat: 20 sesji, 20 ocen; koszyk 25% konwersja 15% UX 52 tech 61
```

Report sections: score 0–100, simulated conversion and cart abandonment (with 95% intervals), abandonment map, most frequent problems, configurator assessment, real technical bugs (measured) vs agents' opinions (simulated), independent specialist reviews, Top 20, priorities, design proposals, sales impact with uncertainty, method, safety audit, cost.

## Present Results to User

Lead with the score, the three most important measured bugs and the three biggest simulated abandonment reasons. Always label numbers as **[pomiar]** or **[symulacja]**, give intervals for simulated rates, link the report, and state cost and safety audit (0 cart clicks, 0 blocked writes). Ask for approval before scaling up.

## Troubleshooting

- Foreign IPs are redirected to `/en/` – the config uses `/?id_lang=1` and `Accept-Language: pl-PL`.
- Configurator selectors live in `run-session.mjs` (`#widthNumber`, `button[aria-label^="Następny krok"]`, step tabs `Krok N: …`, `Następny segment`). If ITODI renames them, sessions log `problems` – update the selectors.
- `claude -p` failing: run `claude` once interactively to log in. Cost per persona agent with Sonnet ≈ $0.2 (API-equivalent).
- See `references/method.md` for metric definitions and `references/costs.md` for scaling estimates.
