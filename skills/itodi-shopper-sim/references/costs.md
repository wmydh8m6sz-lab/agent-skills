# Koszty i obciążenie (szacunki)

Ceny modeli (Claude API, za 1 mln tokenów, stan 11.2026): Haiku 5.5 $0.10 / $0.50, Sonnet 5.5 $2 / $10, Opus 5.5 $4 / $20. Batch API −50%, odczyt cache ~10% ceny wejścia.

Koszt jednego agenta-persony (≈7 zrzutów ekranu + fakty, ≈60–90 tys. tokenów wejścia, ≈3 tys. wyjścia) – zmierzony w pilocie przez `claude -p` (`total_cost_usd`, równowartość API):

| Skala | Persony Sonnet | Persony Haiku | Panel ekspertów (Opus, 3 wywołania) | Razem (Sonnet) | Razem (Haiku + 10% Sonnet kontrolnie) | Czas (2 przeglądarki) |
|---|---|---|---|---|---|---|
| 20 | ≈ $4–5 | ≈ $0.3 | ≈ $3–6 | ≈ $8–11 | – | ≈ 20–30 min |
| 100 | ≈ $20–25 | ≈ $1.5 | ≈ $4–7 | ≈ $25–32 | ≈ $8–10 | ≈ 1,5–2,5 h |
| 1000 | ≈ $200–250 | ≈ $15 | ≈ $5–8 | ≈ $210–260 | ≈ $40–45 | ≈ 14–20 h (lub 4 przeglądarki ≈ 7–10 h, nocą) |

Uwagi:
- W tej konfiguracji wywołania idą przez zalogowany Claude Code (`claude -p`) – rozliczenie według planu/konta, na którym działa Claude Code; kwoty powyżej to równowartość cen API.
- Z kluczem API i Batch API koszt person spada o połowę (np. 1000 × Sonnet ≈ $100–125).
- Obciążenie sklepu: ≈ 12–18 wyświetleń stron na sesję (z zasobami; trackery zablokowane). 1000 sesji ≈ 15 tys. wyświetleń rozłożonych na wiele godzin – porównywalne z 1–2 dniami zwykłego ruchu; uruchamiać poza szczytem, za zgodą właściciela. Na środowisku testowym (staging) można zwiększyć współbieżność i testować koszyk/checkout.
- Bezpieczeństwo kodu: skrypty używają wyłącznie Playwright i lokalnego `claude` CLI; agenci LLM mają tylko narzędzie Read (bez Bash/Write/sieci). Nie są instalowane żadne zewnętrzne pakiety.
