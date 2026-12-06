# Metoda i definicje metryk

## Dwa rodzaje danych – zawsze oddzielone

| Rodzaj | Skąd | Przykłady | Jak traktować |
|---|---|---|---|
| **[pomiar]** | rzeczywiste sesje Playwright na itodi.pl | czas gotowości konfiguratora, czas ładowania stron, błędy JS/HTTP, ukryty przycisk „Dalej”, przyjęte wymiary, cena przed/po zmianie | fakty techniczne, powtarzalne |
| **[symulacja]** | agent LLM odgrywający personę na zrzutach własnej sesji | oceny 1–7, decyzja „do koszyka”, etap i powód rezygnacji, cytaty | hipotezy jakościowe; NIE są danymi klientów |
| **[ekspert]** | dwaj specjaliści Apple-HIG + wspólny panel | rekomendacje, priorytety, wpływ na sprzedaż | osąd ekspercki z jawnymi założeniami |

## Wskaźniki symulowane

- **Symulowane dodanie do koszyka** = % person z `decision.addToCart = true`.
- **Symulowana konwersja** = % person z `addToCart && checkoutComplete`. Checkout nie jest obserwowany na produkcji – decyzja jest hipotetyczna (na podstawie informacji widocznych przed koszykiem).
- **Porzucone koszyki** = (do koszyka − zamówienie) / do koszyka.
- **Przedziały 95%** – Wilson; przy 20 agentach są szerokie (±15–20 pp) – pilot służy kalibracji, nie wnioskowaniu.
- Oceny 1–7 przeliczane na 0–100: (x−1)/6·100.
- **Ocena doświadczenia (0–100)** = 10% pierwsze wrażenie + 10% atrakcyjność + 15% nawigacja + 20% konfigurator + 10% akceptacja ceny + 15% zaufanie + 20% średnie prawdopodobieństwo zakupu.
- **Mapa rezygnacji** – lejek etapów; dla każdego etapu: ilu agentów dotarło i ilu tam zrezygnowało.

Uwaga: modele językowe mają znane skrzywienia (zwykle są bardziej „rozsądne” i krytyczne wobec ceny niż ludzie, rzadziej kupują impulsowo). Wartości bezwzględne konwersji są mniej wiarygodne niż **porównanie przed/po** zmianie przy tym samym `--seed` oraz ranking problemów.

## Wskaźniki mierzone

- **Konfigurator gotowy** – od wejścia na URL do pojawienia się aktywnego przycisku „Dalej” (mediana, p90 per typ urządzenia).
- **Ładowanie stron** – `domcontentloaded` + `load` (bez trackerów, które są blokowane – realni klienci mają wolniej).
- **Błędy JS** – bez błędów spowodowanych naszym blokowaniem (`net::ERR_FAILED`, skrypty Przelewy24).
- **Ocena techniczna (0–100)** – start 100; minus do 35 pkt za gotowość konfiguratora (3 s = 0, 15 s = −35), do 15 pkt za ładowanie strony wejścia (2,5 s = 0, 7,5 s = −15), 5 pkt za każdy unikalny błąd JS (max 15), 5 pkt za błędy HTTP, 10 pkt gdy >20% sesji trafia na ukryty „Dalej”, 5 pkt gdy wymiary są obcinane bez komunikatu.

## Ocena łączna (0–100)

`0,5 × ocena doświadczenia [symulacja] + 0,25 × ocena techniczna [pomiar] + 0,25 × ocena wspólna panelu [ekspert]`.

## Skalowanie

- 20 agentów (pilot): sprawdzenie, czy sesje i oceny są poprawne; próbka stratyfikowana (nadreprezentacja tabletów i profesjonalistów, żeby każdy segment wystąpił).
- 100 agentów: rozkład ważony (telefon ~55%, desktop ~37%, tablet ~8%; klienci indywidualni ~80%); przedziały ±8–10 pp.
- 1000 agentów: przedziały ±3 pp, stabilny ranking problemów per segment. Zalecany model `haiku` dla person + `sonnet` dla próbki kontrolnej 10%.
