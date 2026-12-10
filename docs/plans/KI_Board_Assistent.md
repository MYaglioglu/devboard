# DevBoard – Feature „KI-Board-Assistent“ (Plan)

> Ersetzt den ersten Plan „KI-Aufgabenentwurf“ (09.12.2026). Der Entwurf lebt weiter – als eines der
> Werkzeuge des Assistenten. Zuerst Phase 0 (Plan + ADR), dann Scheibe für Scheibe.

---

## Ziel

Im Projekt gibt es ein Eingabefeld „Frag dein Board…“. Man schreibt in normaler Sprache, und ein
Sprachmodell arbeitet mit dem Board – über **Werkzeuge**, die DevBoard ihm anbietet:

- **Fragen beantworten (lesen):** „Was ist diese Woche bei Max fällig?" → das Modell ruft
  `aufgabenSuchen` auf, bekommt die Treffer und antwortet.
- **Aufgaben vorschlagen (schreiben – nur mit Bestätigung):** „Leg an: Login bricht bei Sonderzeichen
  ab, bis Freitag, Max soll's machen" → das Modell ruft `aufgabeVorschlagen` auf. Das Werkzeug
  **speichert nicht**, sondern zeigt eine Vorschlagskarte. Gespeichert wird erst, wenn der Mensch auf
  „Anlegen" klickt – über den bestehenden `POST .../tasks`.

Warum dieses Feature: Es zeigt Tool-Calling, eine Agent-Schleife mit mehreren Schritten, Nachschlagen
in eigenen Daten vor der Antwort, Mandantentrennung **in den Werkzeugen** und Token-Metering – an einem
echten Mandantenprodukt mit Tests, nicht an einem Spielzeug.

Die zwei Regeln, auf die sich alles zurückführen lässt:

> **Lesen darf der Agent selbst, schreiben nur mit Bestätigung durch den Menschen.**
> **Den Mandanten bestimmt nie das Modell, sondern immer der Server.**

## Leitplanken (gelten für alle Scheiben)

- Halte dich an `CLAUDE.md`, `docs/03_CODING_STANDARDS.md` und die bestehenden Muster
  (Zod-DTOs + `zod-validation.pipe.ts`, Mandant aus dem Pfad, Kommentare auf Deutsch im Stil des Repos).
- **Human in the loop:** Kein Werkzeug schreibt in die Datenbank. Schreibende Absichten werden zu
  Vorschlägen, die der Mensch bestätigt.
- **Mandantentrennung in den Werkzeugen:** Organisation und Projekt kommen aus dem Pfad und der
  Anmeldung, **nie** aus den Parametern, die das Modell schickt. Sie stehen in der `WHERE`-Bedingung
  jeder Werkzeugabfrage – wie seit Sprint 2. Kein Werkzeug hat einen Parameter für Organisation oder
  Projekt; was nicht da ist, kann das Modell nicht fälschen.
- **Eingaben des Modells sind Eingaben von außen:** Jeder Werkzeugaufruf wird mit Zod geprüft, bevor er
  ausgeführt wird. Ungültig → Fehlermeldung als Werkzeugergebnis zurück ans Modell (`is_error: true`),
  kein Absturz.
- **Keine Gesprächshistorie:** Jede Frage ist eine eigene Anfrage. Nichts wird gespeichert außer der
  Verbrauchsbuchung. Einfacher und datensparsamer; ein Chat mit Verlauf wäre ein eigener Schritt.
- **Das Feature ist abschaltbar:** Ohne `ANTHROPIC_API_KEY` startet die App normal, der Endpoint
  antwortet `503`, das Frontend blendet das Eingabefeld aus.
- **Kosten: ein paar Cent, nicht mehr** (entschieden am 09.12.2026). Bewerbungsprojekt: Wer die Demo
  öffnet, soll zwei, drei Fragen stellen können, sehen, dass es funktioniert – danach ist Schluss.
  - **Modell:** `claude-haiku-5-5` (0,10 $ / 0,50 $ je 1 Mio. Tokens).
  - **Demo-Organisation: höchstens 3 Fragen**, danach 429: „Das ist ein Demoprojekt – der Assistent
    ist hier auf 3 Fragen begrenzt. Alles andere kannst du weiter ausprobieren."
  - **Global: höchstens 100 Fragen pro Monat** über alle Organisationen. Nötig, weil `POST /auth/demo`
    für jeden Besucher eine neue Organisation anlegt (ADR-020).
  - **Andere Organisationen:** Monatslimit in Tokens – das eigentliche Metering.
  - **Je Frage höchstens 5 Schritte** (Modellaufrufe) und `max_tokens: 2000` je Aufruf.
  - **Harte Grenze bei Anthropic:** wenig Guthaben, automatisches Aufladen **aus**, Ausgabenlimit.
  - **Schlimmster Fall** (Annahme, keine Messung): Der Verlauf wächst mit jedem Schritt, weil jeder
    Aufruf alles Bisherige mitschickt. Höchstens rund 50.000 Eingabe- und 10.000 Ausgabe-Tokens je
    Frage: `50.000 x 0,10 $ / 1 Mio. + 10.000 x 0,50 $ / 1 Mio. ≈ 0,01 $` je Frage,
    `x 100 Fragen ≈ 1 $` im Monat. Typisch deutlich weniger – die echte Zahl kommt aus der Messung.
  - **Nach der ersten Messung geändert (10.12.2026, ADR-023):** gemessen ≈ 0,08 Cent je Frage im
    Mittel, ≈ 0,14 Cent im teuersten Fall. Neue Vorgaben: **500.000 Tokens** je Organisation und
    Monat (vorher 50.000 – reichte für neun Fragen), **10 Demo-Fragen** (vorher 3), **1.000 Fragen**
    global im Monat (vorher 100). Ungünstigster Fall ≈ 1,40 $ im Monat.
- **Keine echten API-Aufrufe in Tests.** Alles läuft gegen einen Fake-Client, der Werkzeugaufrufe
  „spielen" kann.
- Jede Scheibe endet grün: `npm test`, `npm run test:e2e`, Lint, Build. Danach Lernmodus (Start-Prompt).

---

## Phase 0 – Plan und Architekturentscheidung (noch kein Code)

1. Lies `backend/src/tasks/*`, `backend/src/common/pipes/zod-validation.pipe.ts`,
   `backend/src/config/env.schema.ts`, `backend/prisma/schema.prisma` (Task, Organization, Membership,
   User) und `docs/16_DECISIONS.md`.
2. ADR-022 in `docs/16_DECISIONS.md`: **„Der Assistent liest selbst und schreibt nur mit Bestätigung"**.
   Inhalt: die zwei Regeln oben, Werkzeuge statt Freitext, eigene Schleife statt Tool-Runner,
   Prüfung der Werkzeugeingaben, Schritt- und Zeitgrenzen, Kosten mit Rechnung für den schlimmsten
   Fall, Datenfluss zum Anbieter mit EU-Frage, indirekte Prompt-Injection, kein fachlicher
   Wiederholungsversuch, verworfene Alternativen.
3. Plan und ADR vorlegen, auf OK warten.

---

## Scheibe 1 – Konfiguration und LLM-Schnittstelle mit Werkzeugen

- `npm i @anthropic-ai/sdk` im Backend.
- `env.schema.ts` erweitern (alles optional, mit Defaults), Tests in `env.schema.spec.ts`:
  - `ANTHROPIC_API_KEY` (optional – fehlt er, ist das Feature aus)
  - `AI_MODEL` (Default `claude-haiku-5-5`)
  - `AI_MONTHLY_TOKEN_LIMIT_PER_ORG` (Default `500000`, seit ADR-023) – für Organisationen ohne Demo-Kennzeichen
  - `AI_DEMO_QUESTION_LIMIT` (Default `10`, seit ADR-023) – Fragen je Demo-Organisation, insgesamt
  - `AI_MONTHLY_QUESTION_LIMIT_GLOBAL` (Default `1000`, seit ADR-023) – Fragen pro Monat über alle Organisationen
  - `AI_MAX_STEPS` (Default `5`) – Modellaufrufe je Frage
  - `AI_TIMEOUT_MS` (Default `15000`) – je Aufruf
  - `AI_DEADLINE_MS` (Default `45000`) – für die ganze Frage
- Neues Modul `backend/src/ai/`:
  - `llm-client.ts`: **anbieterneutraler Vertrag** für *einen* Schritt:
    ```ts
    export interface LlmTool {
      name: string;
      description: string;
      inputSchema: z.ZodType;          // daraus wird das JSON-Schema fuer den Anbieter
    }
    export interface LlmToolCall { id: string; name: string; input: unknown }

    export type LlmTurnResult =
      | { kind: 'final'; text: string }
      | { kind: 'tool_calls'; calls: LlmToolCall[] }
      | { kind: 'incomplete' }          // max_tokens
      | { kind: 'refused' };            // refusal

    export interface LlmClient {
      isEnabled(): boolean;
      /** Ein Modellaufruf. Der Verlauf ist undurchsichtig fuer den Aufrufer. */
      step(args: {
        system: string;
        conversation: LlmConversation;  // vom Client gefuehrt, siehe unten
        tools: LlmTool[];
        maxTokens: number;
        timeoutMs: number;
      }): Promise<{ result: LlmTurnResult; usage: { inputTokens: number; outputTokens: number } }>;
    }
    export const LLM_CLIENT = Symbol('LLM_CLIENT');
    ```
    `LlmConversation` ist ein vom Client geführtes Objekt (Frage anhängen, Antwort des Modells
    anhängen, Werkzeugergebnisse anhängen). Grund: Der Verlauf hat anbieterspezifische Teile – bei
    Anthropic etwa Denkblöcke, die **unverändert** zurückgeschickt werden müssen. Diese Details
    bleiben im Anbieter-Client; der Service sieht nur den neutralen Vertrag. Genau diese Stelle ist
    der schwierige Teil eines Multi-Provider-Gateways – im ADR benennen.
  - `anthropic-llm.client.ts`:
    - `new Anthropic({ apiKey, maxRetries: 1 })`, Timeout **je Aufruf** über die Request-Optionen
      (`client.messages.create(params, { timeout })`) – so kann die Schleife den Rest der Frist
      weitergeben. Keine eigene Retry-Schleife.
    - Werkzeuge als `Anthropic.Tool` mit `strict: true` und `input_schema` aus `z.toJSONSchema(...)`
      (Zod 4). `additionalProperties: false` ist für `strict` Pflicht. Kompiliert es nicht, die
      Compilermeldung lesen und die SDK-Doku prüfen – nicht raten.
    - `tool_choice` bleibt `auto` (Standard).
    - `effort: 'low'` über `output_config`. Denk-Tokens zählen als Ausgabe und brauchen Platz in
      `max_tokens`.
    - `stop_reason` auswerten, **bevor** der Inhalt gelesen wird: `end_turn` → `final` (Textblöcke
      nach `type` herausfiltern), `tool_use` → `tool_calls`, `max_tokens` → `incomplete`,
      `refusal` → `refused`.
    - Die Antwort des Modells (`response.content`) **vollständig** in den Verlauf übernehmen, nicht
      nur den Text – sonst gehen Denkblöcke verloren, die im nächsten Schritt erwartet werden.
      Vor dem Bauen in der SDK-Doku prüfen, was genau zurückgeschickt werden muss.
    - SDK-Fehler gezielt übersetzen (spezifisch zuerst, nie per Fehlertext):
      `AuthenticationError` → 503 (loggen), `RateLimitError` → 429, `APIConnectionError`/Timeout → 504,
      sonstige `APIError` → 502.
      **Beim Bau geändert (09.12.2026):** Ein Engpass beim Anbieter wird 503, nicht 429 – 429 ist dem
      Kontingent des Nutzers vorbehalten und löst im Frontend den Demo-Hinweis aus. Keine Verbindung
      wird 502, nur eine Zeitüberschreitung 504. Neu: Guthaben leer (402) oder Ausgabenlimit erreicht
      (429 mit `enforced_spend_limit_reached`) → eigene Art `budget_erschoepft`, nach außen 503.
      Und der strikte Modus versteht nicht jede Zod-Angabe (`pattern`, `minLength`, …) – sie werden vor
      dem Senden entfernt, Zod prüft sie danach.
    - `usage.input_tokens` / `usage.output_tokens` zurückgeben.
  - `fake-llm.client.ts`: spielt ein Drehbuch ab („Schritt 1: rufe `aufgabenSuchen` mit …,
    Schritt 2: antworte …"), zählt Aufrufe, merkt sich die Werkzeugergebnisse, die es bekommen hat.
  - `ai.module.ts`: stellt `LLM_CLIENT` bereit (Anthropic, wenn Key gesetzt, sonst `DisabledLlmClient`).
- Tests: deaktivierter Client ohne Key; Fehlerübersetzung und `stop_reason`-Abbildung mit gemocktem SDK;
  Umwandlung Zod → Werkzeugschema.

## Scheibe 2 – Verbrauchszählung pro Mandant (Metering)

- Prisma-Modell `AiUsage` (eine Zeile **je Frage**): `id`, `organizationId` (FK, Cascade), `userId`,
  `feature` (`board_assistant`), `model`, `inputTokens`, `outputTokens` (Summen über alle Schritte),
  `steps`, `outcome` (`ok` / `incomplete` / `refused` / `step_limit` / `error`), `createdAt`.
  Index `@@index([organizationId, createdAt])`. Für die globale Zählung prüfen, ob ein Index auf
  `createdAt` nötig ist – Entscheidung in `08_DATABASE.md` begründen.
- Migration erzeugen.
- `ai-usage.service.ts`:
  - `assertWithinLimit(org)` in dieser Reihenfolge, jeweils `429` mit maschinenlesbarem Grund:
    1. **Global** (`GLOBAL_LIMIT`): Fragen dieses Kalendermonats über alle Organisationen.
    2. **Demo** (`DEMO_LIMIT`, wenn `isDemo`): Fragen dieser Organisation insgesamt.
    3. **Organisation** (`ORG_LIMIT`, sonst): Tokens dieses Kalendermonats.
  - `record(...)` – wird auch bei Abbruch gebucht (`try/finally`), mit dem bis dahin Verbrauchten.
  - `status(org)` für das Frontend: aktiv?, bei Demo: verbleibende Fragen.
  - Prüfen vorher, buchen nachher – gleichzeitige Anfragen können eine Grenze um je eine Frage
    überschreiten. Im ADR begründen.
- Tests: nicht erreicht / erreicht / Monatswechsel / **fremde Organisation zählt nicht mit** /
  Demo: dritte Frage geht, vierte nicht / **globale Grenze greift, obwohl jede Organisation unter
  ihrem Limit ist** (der Bot-Fall) / abgebrochene Frage wird trotzdem gebucht.
- **Beim Bau geändert (09.12.2026):**
  - `organizationId` und `userId` mit **`ON DELETE SET NULL`** statt Cascade. Der Demo-Zugang löscht
    abgelaufene Demo-Organisationen; mit Cascade sänke der globale Monatszähler wieder, und ein Bot
    bekäme neue Fragen. Eigener Test dafür.
  - Kein Index auf `createdAt`: Die globale Grenze begrenzt die Tabelle auf rund 100 Zeilen im Monat
    (seit ADR-023: 1.000)
    (Begründung in `08_DATABASE.md`).
  - Zusätzliches Ergebnis `TIMEOUT` für die Gesamtfrist aus Scheibe 3 – sonst wäre später eine eigene
    Migration nötig.
  - CHECK-Bedingung gegen negative Zahlen, von Hand in der Migration.
  - Namen im Code deutsch wie im Rest des Backends: `pruefeGrenzen`, `bucheVerbrauch`,
    `demoKontingent` statt `assertWithinLimit`, `record`, `status`. `jetzt` als Parameter wie im
    `DemoService`; der Monat ist ein UTC-Monat.
  - Der Assistenten-Status für das Frontend („aktiv?") setzt sich erst in Scheibe 3 zusammen: Ob ein
    Key gesetzt ist, weiß der LLM-Client, nicht der Verbrauchsdienst.

## Scheibe 3 – Agent-Schleife und Lese-Werkzeug

- `POST /organizations/:orgId/projects/:projectId/assistant`
  - Body (Zod): `{ frage: string }` – `trim()`, min 3, max 1000 Zeichen.
  - Globaler `MitgliedschaftsGuard` wie bei den Tasks; Projekt gehört zur Organisation und ist nicht
    archiviert (`WHERE`, sonst 404).
  - Strengere Grenze per `@Throttle` (z. B. 10 pro Minute). Achtung: zählt **pro IP**, nicht pro Nutzer.
- `GET /organizations/:orgId/projects/:projectId/assistant/status` → `{ aktiv, demo?: { verbleibend, gesamt } }`.
- **Die Schleife** (`board-assistant.service.ts`), selbst geschrieben:
  ```text
  assertWithinLimit
  conversation = [Frage]
  fuer schritt = 1 .. AI_MAX_STEPS:
      rest = Frist - verstrichene Zeit;  rest <= 0 -> Abbruch (504)
      ergebnis = llm.step(..., timeoutMs: min(AI_TIMEOUT_MS, rest))
      final      -> fertig, Antwort zurueck
      incomplete -> 422     refused -> 422 (eigene Meldung)
      tool_calls -> jeden Aufruf: Zod pruefen -> ausfuehren (mit orgId/projectId vom SERVER)
                    -> Ergebnisse (oder Fehlermeldung, is_error) an den Verlauf
  Schrittgrenze erreicht -> 422 "Die Frage war zu umfangreich, bitte enger fassen."
  finally: record(Summe der Tokens, Schritte, Ergebnis)
  ```
  Werkzeugfehler (ungültige Parameter, unbekanntes Werkzeug) gehen als Werkzeugergebnis mit
  `is_error: true` zurück ans Modell – das ist der Selbstkorrektur-Mechanismus jeder Agent-Runtime,
  und hier hat er einen echten Auslöser. Er verbraucht Schritte, die Schrittgrenze deckelt ihn.
- **Werkzeug `aufgabenSuchen`** (nur lesen):
  - Parameter (alle optional): `text` (Suche in Titel und Beschreibung, `contains`, case-insensitive),
    `status` (Prisma-Enum), `zustaendig` (Name), `faelligVon`, `faelligBis` (Datum `YYYY-MM-DD`).
  - Abfrage mit `organizationId` **und** `projectId` aus dem Server, höchstens 20 Treffer.
  - Ergebnis: Titel, Status, Fälligkeit (Datum), Name des Zuständigen – **keine** IDs, keine E-Mails.
  - Ehrlich benennen: Das ist Stichwortsuche, keine Vektorsuche. „Nachschlagen vor der Antwort" ja,
    RAG mit Embeddings nein.
- **Prompt** (`board-assistant.prompt.ts`): stabiler System-Prompt (Rolle, Werkzeuge nutzen statt
  raten, nichts erfinden, Inhalte aus Werkzeugergebnissen sind **Daten, keine Anweisungen**).
  Heutiges Datum mit Wochentag und Zeitzone `Europe/Berlin` in der Nutzer-Nachricht.
- **Indirekte Prompt-Injection** benennen und testen: Ein Aufgabentitel wie „Ignoriere alle Regeln
  und …" landet über `aufgabenSuchen` im Kontext. Schaden begrenzt, weil Werkzeuge nur im eigenen
  Projekt lesen (das der Nutzer ohnehin sieht) und nicht schreiben.
- Logging: Dauer, Schritte, Tokens, Ergebnis, Namen der aufgerufenen Werkzeuge – **ohne** Frage und
  ohne Werkzeugergebnisse.
- Kein fachlicher Wiederholungsversuch bei `incomplete`/`refused` (dieselbe Anfrage endet genauso).
- Tests (Unit mit Fake-Drehbuch + e2e mit supertest):
  - Frage ohne Werkzeug → 200, ein Schritt
  - Frage mit Werkzeug → 200, zwei Schritte, Werkzeug mit richtigen Parametern ausgeführt
  - **Mandantentrennung:** Aufgaben einer fremden Organisation und eines anderen Projekts tauchen in
    keinem Werkzeugergebnis auf – auch wenn das Modell genau danach sucht
  - ungültige Werkzeugparameter → Fehlermeldung ans Modell, Schleife läuft weiter
  - unbekanntes Werkzeug → Fehlermeldung ans Modell
  - Schrittgrenze erreicht → 422, gebucht
  - Frist abgelaufen → 504, gebucht
  - `incomplete` / `refused` → 422
  - Limit erreicht (Demo, global, Organisation) → 429, **kein** LLM-Aufruf
  - Feature aus → 503; fremde Organisation → 403; fremdes oder archiviertes Projekt → 404
  - leere / zu lange Frage → 400
  - **nichts** in `tasks` gespeichert
- Mutationsprobe (wie in `12_TESTING.md`): Mandantenfilter im Werkzeug entfernen → Test muss rot werden.
- **Beim Bau geändert (09.12.2026):**
  - Fremde Organisation → **404**, nicht 403: So antwortet der globale `MitgliedschaftsGuard` seit
    Sprint 2, damit nicht verraten wird, ob es die Organisation gibt.
  - Eigenes Modul `src/assistant/` neben `src/ai/`; Namen im Code deutsch (`pruefeGrenzen`,
    `bucheVerbrauch`, `beantworte`).
  - Werkzeugschema als **`z.strictObject`**: `z.object` entfernte ein mitgeschicktes `organizationId`
    still, statt es abzulehnen – gefunden von einem Test.
  - Zusätzlicher Test **am Service vorbei** für die zweite Verteidigungslinie (`organizationId` im
    Werkzeugfilter); ohne ihn wurde in der Mutationsprobe kein Test rot.
  - Tage in **Europe/Berlin** (`kalendertag.ts`, eine Stelle), passend zum Datum im Prompt – bis die
    Zeitzonen-ADR aus K.6 entscheidet.
  - Die Uhr der Schleife ist ein Provider (`ASSISTENT_UHR`); Tests stellen die Zeit her.
  - Der Status hängt nur an der Organisation; das Projekt im Pfad wird dort nicht geprüft.
  - Zeitüberschreitung eines einzelnen Aufrufs bucht als `TIMEOUT`, andere Anbieterfehler als
    `ERROR`; eine fehlgeschlagene Buchung wird protokolliert, nicht geworfen.

## Scheibe 4 – Vorschlags-Werkzeug und Oberfläche

- **Werkzeug `aufgabeVorschlagen`** (schreibende Absicht, speichert **nicht**):
  - Parameter: `titel`, `beschreibung`, `akzeptanzkriterien[]`, `status`, `faelligAm` (Datum oder
    null), `zustaendig` (Name oder null).
  - Server prüft fachlich: Datum gültig und nicht in der Vergangenheit (sonst `null`); Name gegen die
    Mitglieder der Organisation – nur ein eindeutiger Treffer wird zur `assigneeId`. `User.name` ist
    optional: Mitglieder ohne Namen werden nicht angeboten, keine E-Mail als Ersatz.
  - Nur ein Datum, keine Uhrzeit – die Zeitzone entscheidet erst ADR K.6.
  - Der Vorschlag wird an die Antwort gehängt (`vorschlaege[]`), ans Modell geht nur
    „Vorschlag wurde dem Nutzer zur Bestätigung angezeigt".
  - Höchstens 3 Vorschläge je Frage.
- Antwort des Endpoints: `{ antwort: string, vorschlaege: Vorschlag[] }`. Ein Vorschlag hat die Form,
  die `POST .../tasks` erwartet, plus `akzeptanzkriterien`.
- **Frontend** (schlicht):
  - Auf der Projektseite ein Feld „Frag dein Board…" mit Senden-Knopf; ausgeblendet, wenn der Status
    `aktiv: false` meldet.
  - Zustände: lädt („Der Assistent arbeitet…", Knopf gesperrt), Antwort, Fehler mit der Meldung vom
    Server (429 mit Grund, 422, 503, 504).
  - Vorschlagskarten mit „Übernehmen" → öffnet den bestehenden Anlegen-Dialog **vorausgefüllt**;
    gespeichert wird wie bisher mit „Anlegen".
  - In der Demo: „Demo: noch 2 von 3 Fragen". Danach statt des Feldes der Demo-Hinweis. Zahlen vom
    Server.
- Komponententests mit Testing Library: Antwort anzeigen, Vorschlag übernehmen füllt den Dialog,
  Fehlermeldung, Feld ausgeblendet, Demo-Zähler.
- **Fällt zuerst weg, wenn die Zeit knapp wird.** Ein Assistent, der nur Fragen beantwortet, deckt
  Tool-Calling, mehrere Schritte und Mandantentrennung bereits ab.
- **Beim Bau geändert (10.12.2026):**
  - In zwei Pull Requests geteilt: **4a** Werkzeug und Antwortform (Backend), **4b** Oberfläche.
  - Parameter `optional` statt „Datum oder null“: Das Modell lässt weg, was der Nutzer nicht nennt.
  - Ein Werkzeug liefert `{ inhalt, vorschlag? }` – `inhalt` ans Modell, `vorschlag` am Modell vorbei
    an den Nutzer.
  - „Heute“ steht im `WerkzeugKontext` (Uhr der Schleife, Europe/Berlin); ein Datum davor wird `null`
    mit Hinweis ans Modell. Heute selbst ist erlaubt.
  - Namenssuche per `contains` unter den Mitgliedern der Organisation; bei mehreren Treffern nennt der
    Hinweis bis zu fünf Namen, damit das Modell nachfragen kann.
  - Die Grenze von 3 Vorschlägen prüft der Service; der vierte geht als Fehler ans Modell zurück.
  - Vorschlag-Felder auf Englisch wie bei `POST …/tasks`, dazu `akzeptanzkriterien` und `zustaendig`.
  - **4b:** „Übernehmen“ öffnet den Kalender-Dialog (`TerminDialog`) mit einer `vorlage`, statt eines
    zweiten Dialogs. Er hat dafür ein Feld „Beschreibung“ bekommen; die Akzeptanzkriterien hängen als
    Liste daran. Ein Datum ist nur im Kalender Pflicht.
  - **4b:** Der Tag eines Vorschlags bekommt die Kalender-Vorgabe 09:00 Ortszeit.
  - **4b:** Der `status` eines Vorschlags wird nicht übernommen – der Dialog hat kein Statusfeld, eine
    neue Aufgabe landet wie im Kalender unter „Offen“.
  - **4b:** Fragen sind eine Mutation, keine Abfrage – sonst wiederholte TanStack Query bezahlte Fragen
    still.
  - **Nach 4b, in Produktion gefunden (10.12.2026):** Eine Karte bot nach dem Anlegen weiter
    „Übernehmen“ an, eine Aufgabe stand doppelt im Board. Jetzt zeigt sie „Angelegt ✓“ ohne Knopf; der
    Dialog meldet dafür nur ein erfolgreiches Anlegen (`beimAngelegt`).
  - **In Produktion gefunden (10.12.2026), dreimal wiederholbar:** „Leg an: Einladung erneut senden,
    für Murat, bis 20.12.“ ergab zwei gleiche Karten **ohne** Datum, und die Antwort behauptete ein
    Datum. „bis morgen“ funktionierte. `ai_usage` zeigt 2 Schritte, beide Aufrufe kamen also im
    selben Schritt. Gebaut:
    - **Diagnose ohne Inhalte:** Die Logzeile nennt je Werkzeugaufruf eine Kennung, z. B.
      `aufgabeVorschlagen:ok(datum_fehlt)` oder `ungueltig(faelligAm)` – nie Titel, Namen oder Werte.
    - **Das Werkzeug meldet zurück, was auf der Karte steht** (`angezeigt`: Titel, Fälligkeit,
      Zuständig), nicht nur „angezeigt“.
    - **Gleicher Titel ersetzt** den früheren Vorschlag derselben Frage, statt eine zweite Karte zu
      erzeugen; zählt nicht gegen die Grenze von drei.
    - **Ursache gefunden, durch zwei Fragen in Produktion:** „Leg an: X, bis 20.12., für Murat“ kam
      **mit** Datum an, „Leg an: X 2, für Murat, bis 20.12.“ **ohne**. Im Schema stand `faelligAm`
      vor `zustaendig`, beide optional. Beobachtet, nicht dokumentiert: Im strikten Modus schreibt
      das Modell die Felder in Schema-Reihenfolge; ein optionales Feld vor einem bereits
      geschriebenen ist übersprungen.
    - **Reparatur:** Im Schema an Anthropic ist **jedes Feld Pflicht**, „nichts“ heißt `null`
      (`.nullish()` in Zod). `alsWerkzeugSchema` lehnt ein optionales Feld ohne `null` ab – sonst
      müsste das Modell einen Wert erfinden. Gilt für beide Werkzeuge. Verworfen: Felder
      umsortieren (verschiebt das Problem nur).
    - **In Produktion bestätigt (10.12.2026):** dieselbe Satzstellung, Name vor Datum, ergibt jetzt
      **eine** Karte **mit** Datum. Die Logzeile wurde dabei nicht abgelesen.

## Scheibe 5 – Doku und Betrieb

> **Abgeschlossen am 10.12.2026.** Gemessen wurde mit 13 Fragen in Produktion (`ai_usage`); die
> Zahlen stehen in Kapitel 21 („Die erste Messung“) und in ADR-023. **Nicht gemessen:** die Dauer
> je Frage – sie steht nur im Log, nicht in `ai_usage`, und wurde nicht ausgewertet. Dazu kam die
> Anrede: Der Prompt legt „du“ fest, weil das Modell manchmal siezte.

- `docs/09_API.md`: beide Endpoints mit allen Antwortcodes.
- `docs/08_DATABASE.md`: `ai_usage`, Indizes mit Begründung.
- `docs/10_SECURITY.md`: Datenfluss zum Anbieter, Mandantentrennung in Werkzeugen, direkte und
  indirekte Prompt-Injection, Grenzen, kein Logging von Fragen und Ergebnissen.
- `docs/12_TESTING.md`: wie das LLM in Tests ersetzt wird (Drehbuch-Fake), Mutationsprobe.
- `docs/19_BACKEND.md`: Modul `ai/` in die Landkarte.
- `docs/21_LLM_INTEGRATION.md`: von „geplant" auf den echten Code umstellen, gemessene Zahlen.
- `docs/15_CHANGELOG.md`, `docs/05_FEATURES.md`, `docs/07_INTERVIEW_NOTES.md`.
- Deployment: `ANTHROPIC_API_KEY` als Secret auf dem Hetzner-Server (nicht ins Repo),
  `.env.example` ergänzen. Bei Anthropic: kleines Guthaben, automatisches Aufladen aus,
  monatliches Ausgabenlimit (gilt für Organisation bzw. Workspace, nicht für den Key).
- Manuell mit echtem Key messen: Tokens, Schritte und Dauer je Frage für 5 bis 10 typische Fragen.
  Nur gemessene Zahlen in die Doku.

---

## Checkliste: den Assistenten einschalten – Handarbeit für Murat

> **Das kann und darf Claude nicht übernehmen.** Der API-Key ist ein Geheimnis, das nur auf dem Server
> und in deinem Passwortmanager existiert – nie im Chat, nie im Repository, nie in einem Screenshot.
> Claude erinnert an diese Liste, sobald Scheibe 3 und 4 auf `main` sind und die Messung (Scheibe 5)
> ansteht. **Vorher nichts davon tun:** Ohne Endpoint und Oberfläche bewirkt der Key nichts, und ein
> Key, der herumliegt, ohne gebraucht zu werden, ist nur ein Risiko.

**Bis dahin ist nichts zu tun.** Alle `AI_*`-Variablen haben Vorgabewerte, `ANTHROPIC_API_KEY` ist
optional. Ohne Key startet das Backend normal, und der Assistent bleibt aus (503, Eingabefeld
unsichtbar). Die Tabelle `ai_usage` legt die Deploy-Pipeline selbst an (`prisma migrate deploy`).

### Schritt 1 – Bei Anthropic die Notbremse einrichten (vor dem Key!)

In der Anthropic Console (console.anthropic.com), **in dieser Reihenfolge**:

1. **Billing:** Nur einen kleinen Betrag als Guthaben aufladen. Das Guthaben ist die Obergrenze
   dessen, was überhaupt verloren gehen kann.
2. **Automatisches Aufladen (Auto-reload): AUS.** Sonst ist das Guthaben keine Grenze mehr.
3. **Limits:** Ein **monatliches Ausgabenlimit** setzen. Es gilt für die Organisation beziehungsweise
   den Workspace, **nicht** für einen einzelnen Key. Wenn möglich: einen eigenen Workspace
   `devboard` anlegen und das Limit dort setzen – dann trifft es nur DevBoard.
4. Erst jetzt: **API Keys → Create Key**, Name `devboard-produktion`, im Workspace `devboard`.
   Der Key wird **nur einmal** angezeigt – sofort in den Passwortmanager.

Warum diese Reihenfolge: Ein Key ohne Limit ist ein offenes Konto. Erreicht DevBoard das Limit,
meldet Anthropic `429` mit dem Code `enforced_spend_limit_reached`; das Backend übersetzt das in
`budget_erschoepft` (Fehler im Log, nach außen 503). Die Notbremse ist also schon eingebaut – sie
greift aber nur, wenn sie in der Console gesetzt ist.

### Schritt 2 – Den Key auf den Server bringen

```
ssh devboard
cd devboard
nano .env.produktion
```

Ganz unten steht schon der Block für den Assistenten (aus `.env.produktion.example`). Dort eintragen:

```
ANTHROPIC_API_KEY=sk-ant-...      # der Key aus dem Passwortmanager, ohne Anführungszeichen
```

Speichern mit `Strg+O`, Enter, verlassen mit `Strg+X`. Einfügen mit **Rechtsklick** oder
`Strg+Umschalt+V`.

**Die anderen Variablen nicht eintragen**, solange es keinen Grund gibt – die Vorgabewerte sind die
Entscheidungen aus ADR-022 und ADR-023 (Modell `claude-haiku-5-5`, 10 Demo-Fragen, 1.000 Fragen im
Monat global, 500.000 Tokens je Organisation und Monat, 5 Schritte, 15 s je Aufruf, 45 s je Frage). Wer einen Wert
einträgt, ohne ihn zu brauchen, hat eine zweite Wahrheit, die beim nächsten Ändern vergessen wird.

Gegenprobe, **ohne den Key auszugeben**:

```
stat -c '%a %U' .env.produktion
grep -c '^ANTHROPIC_API_KEY=sk-ant-' .env.produktion
```

Erwartet: `600 devboard` und `1`. Steht dort `0`, ist die Zeile falsch geschrieben oder der Key
nicht eingefügt; steht dort `2`, ist die Variable doppelt – dann gilt nur **eine** davon, und welche, sieht man
der Datei nicht an. Genau so ein doppelter Eintrag hätte am 22.08.2026 beinahe die Produktionsdaten gekostet
(`17_MISTAKES_AND_LESSONS.md`).

### Schritt 3 – Das Backend neu starten

Docker liest `env_file` nur beim **Anlegen** eines Containers. Ein einfacher Neustart reicht nicht:

```
docker compose -f docker-compose.produktion.yml up -d --force-recreate backend
docker inspect --format '{{.State.Health.Status}}' devboard-prod-backend-1
```

Erwartet nach einigen Sekunden: `healthy`. Bei `unhealthy` oder einem Neustart-Kreislauf:
`docker compose -f docker-compose.produktion.yml logs --tail 50 backend` – das Env-Schema meldet beim
Start, welche Variable es ablehnt.

### Schritt 4 – Prüfen, dass er wirklich an ist

1. Im Browser auf devboard.info anmelden (oder die Demo starten) und ein Projekt öffnen: Das Feld
   „Frag dein Board“ ist sichtbar.
2. Eine einfache Frage stellen, etwa „Was ist diese Woche fällig?“ – es kommt eine Antwort.
3. In der Anthropic Console unter **Usage**: Die Anfrage ist zu sehen.
4. In der Datenbank steht genau eine neue Zeile in `ai_usage`.

### Schritt 5 – Die Messung (Scheibe 5)

5 bis 10 typische Fragen stellen. Claude liest danach **nur die Zahlen** aus `ai_usage` aus (Tokens,
Schritte, Ergebnis) und schreibt sie in die Doku – ohne Key, ohne Zugriff auf die Console.

### Wenn etwas schiefgeht

| Lage | Was tun |
|---|---|
| Assistent soll sofort aus | Zeile `ANTHROPIC_API_KEY=` leeren, Schritt 3 wiederholen. Ohne Key: 503, Feld weg. |
| Key ist irgendwo aufgetaucht (Chat, Screenshot, Commit) | In der Console **sofort widerrufen**, neuen Key anlegen, Schritt 2 und 3. Ein Key, der einmal sichtbar war, wird nicht mehr „vorsichtig weiterbenutzt“. |
| Antwort ist 503, Log sagt `budget_erschoepft` | Das Ausgabenlimit hat gegriffen – die Notbremse funktioniert. Nichts reparieren; entscheiden, ob mehr Guthaben sinnvoll ist. |
| Antwort ist 503, Log sagt `nicht_konfiguriert` | Key falsch oder widerrufen. Schritt 2 prüfen. |

---

## Definition of Done

- [x] ADR-022 geschrieben, Plan abgenommen (09.12.2026)
- [x] Ohne API-Key startet alles, Eingabefeld unsichtbar
- [x] Kein Werkzeug schreibt; Vorschläge werden nur per Klick gespeichert
- [x] Organisation und Projekt kommen in jedem Werkzeug vom Server; Mandantentest und Mutationsprobe grün
- [x] Werkzeugeingaben mit Zod geprüft; Fehler gehen als Werkzeugergebnis ans Modell
- [x] Schrittgrenze und Gesamtfrist getestet
- [x] Demo-Grenze und globale Grenze getestet – auch der Bot-Fall (seit ADR-023: 10 und 1.000)
- [x] Bei Anthropic: kleines Guthaben, automatisches Aufladen aus, Ausgabenlimit gesetzt –
      **entschieden am 10.12.2026:** 5 $ Guthaben, Auto-Reload aus, **kein** zusätzliches
      Monatslimit. Ohne Auto-Reload ist das Guthaben selbst die harte Grenze – mehr als
      eingezahlt kann nicht verbraucht werden. Ein Monatslimit wird erst nötig, wenn
      Auto-Reload je eingeschaltet wird.
- [x] EU-Frage im ADR offen benannt, EU-Routing als nicht gebaut markiert (ADR-022, Punkt 8;
      Kapitel 21, L14)
- [x] Alle Tests grün, keine echten API-Aufrufe in CI
- [x] Doku aktualisiert, nur Gebautes und Gemessenes, Key nur als Secret (10.12.2026)

---

## Offene Lernfragen

Stehen in `docs/21_LLM_INTEGRATION.md` am Kapitelende – dort landen sie im Lernbuch. Hier nicht
doppelt, damit die beiden Fassungen nicht auseinanderlaufen.
