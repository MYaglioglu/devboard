# Fehler & Learnings

> **Voraussetzungen:** Keine. Jeder Eintrag nennt seinen Zusammenhang selbst.
>
> **Nicht hier:** Die daraus entstandenen Entscheidungen → `16_DECISIONS.md`

Fehler festhalten und daraus lernen. Jeder Eintrag: was passiert ist, warum, wie behoben,
was daraus folgt.

---

## 2026-08-07 – Falscher Volume-Mount bei PostgreSQL 18

**Symptom:** Der Container `devboard-db` startete nicht, sondern lief in einer Neustart-Schleife.
`docker compose ps` zeigte `Restarting (1)`, `docker inspect` meldete `Health: unhealthy` und neun
Neustarts in 38 Sekunden.

**Ursache:** Der Mount lag auf `/var/lib/postgresql/data`. Das war bis PostgreSQL 17 korrekt.
Ab Version 18 legt das offizielle Image die Daten in einem versionsbenannten Unterverzeichnis ab
(`/var/lib/postgresql/18/docker`), damit spätere `pg_upgrade`-Migrationen nicht an einer
Mount-Grenze scheitern. Der Mount muss deshalb eine Ebene höher sitzen: auf `/var/lib/postgresql`.

**Behebung:** Mount-Pfad in `docker-compose.yml` korrigiert, `docker compose down -v` (das leere,
halb angelegte Volume verwarf), neu gestartet. Danach `Health: healthy`, 0 Neustarts.

**Learnings:**

1. **Logs vor Google.** Die Fehlermeldung des Containers benannte Ursache, Lösung und
   Hintergrunddiskussion vollständig. `docker logs <name>` ist der erste Schritt bei jedem
   Container-Problem, nicht der letzte.
2. **„Denke es funktioniert" ist kein Status.** Ein neustartender Container wirkt auf den ersten
   Blick beschäftigt. Verifiziert wird auf drei Stufen: Container läuft, Container ist *healthy*,
   Datenbank beantwortet eine echte Abfrage.
3. **Versionswechsel ändern Konventionen, nicht nur Funktionen.** Der Pfad war jahrelang stabil und
   steht so in hunderten Tutorials. Genau deshalb wird die Version gepinnt – siehe ADR-004.
4. **Persistenz beweist man, man nimmt sie nicht an.** Test: Tabelle anlegen, `docker compose down`
   (ohne `-v`), neu starten, Zeile abfragen. Erst dann ist das Volume verifiziert.
5. **`-v` unterscheidet Stoppen von Vernichten.** `docker compose down` beendet Container.
   `docker compose down -v` löscht zusätzlich die Volumes – und damit die Datenbank.

---

## 2026-08-08 – Geraten statt nachgeschlagen

**Symptom:** Beim Schreiben der `docker-compose.yml` habe ich die Umgebungsvariablen des
Postgres-Images erfunden: `POSTGRES_DATE`, `POSTGRES_AGE`. Beides existiert nicht.

**Ursache:** Diese Namen legt das Image fest, nicht ich. Sie sind nicht ableitbar, nur nachlesbar –
sie stehen in der Image-Dokumentation unter *Environment Variables*.

**Learning:** *Primärquelle finden statt raten.* Im Backend hängt vieles von Konventionen ab, die
andere festgelegt haben: Variablennamen, Pfade, Optionen, Statuscodes. Wer rät, verliert Zeit und
gewöhnt sich an, Halbwissen für Wissen zu halten.

Nützlicher Trick, den ich mitgenommen habe: Ein Image kann sich selbst erklären. `docker run --rm
postgres:18-alpine` startet, scheitert an der fehlenden Pflichtvariable und schreibt in die Logs,
was es erwartet.

---

## 2026-08-08 – Drei Sackgassen bei Prisma 7

**Kontext:** Prisma 7 ist eine junge Hauptversion. Drei Dinge verhalten sich anders als in jeder
Anleitung, die man im Netz findet – jedes Mal war die Fehlermeldung selbst die Lösung.

**1. `.env` wird nicht mehr automatisch geladen.**
Prisma 7 liest keine `.env`-Dateien mehr von sich aus. Die Datei wird explizit in `prisma.config.ts`
geladen – bei uns zeigend auf die Wurzel-`.env`, damit Docker Compose, das ConfigModule und Prisma
dieselbe Quelle nutzen.

**2. Der generierte Client war ESM, NestJS kompiliert nach CommonJS.**
Fehlerbild: `SyntaxError: Cannot use 'import.meta' outside a module`, danach
`Cannot find module './internal/class.js'`. Gelöst über zwei Generator-Optionen im Schema:
`moduleFormat = "cjs"` und `importFileExtension = ""`.

**3. Der Query-Compiler wird als WASM per dynamischem Import geladen.**
Fehlerbild: `A dynamic import callback was invoked without --experimental-vm-modules`. Betrifft nur
Jest – im echten Node-Prozess funktioniert es. Der Fix gehört deshalb ins Test-Skript
(`NODE_OPTIONS=--experimental-vm-modules` über `cross-env`), **nicht** in den Anwendungscode.

**Learnings:**

1. **Wo der Fehler auftritt, ist nicht zwingend, wo der Fix hingehört.** Punkt 3 war ein reines
   Testlaufzeit-Problem. Wer ihn im Anwendungscode „behebt", verbiegt die Anwendung für das
   Werkzeug.
2. **Bei neuen Hauptversionen ist die Suchmaschine gefährlicher als die Fehlermeldung.** Fast alle
   Treffer im Netz beschrieben Prisma 6 – die Lösungen dort funktionieren nicht mehr. Die
   Fehlermeldungen und der generierte Code selbst waren die verlässliche Quelle.
3. **Generierten Code lesen ist erlaubt.** Die Antwort auf „wie übergebe ich die Verbindung?" stand
   als Beispiel im Kommentar des generierten Clients.

---

## 2026-08-08 – TS1272: `import type` bei dekorierten Signaturen

**Symptom:** Der Build brach ab mit
`TS1272: A type referenced in a decorated signature must be imported with 'import type'`.

**Ursache:** `emitDecoratorMetadata` schreibt die Typen dekorierter Methoden als **Laufzeit**-Metadaten
ins JavaScript. Ein `interface` existiert zur Laufzeit aber nicht. Mit `isolatedModules` kompiliert
TypeScript jede Datei einzeln und kann nicht erkennen, ob ein Import ein Typ oder ein Wert ist –
also muss man es hinschreiben: `import type { HealthStatus } from './health.service';`

**Learning:** Der Fehler wirkte auf den ersten Blick wie Compiler-Schikane, hing aber direkt an dem
Mechanismus, über den NestJS überhaupt weiß, was es injizieren muss. Fehlermeldungen, die man nicht
versteht, decken oft genau die Konzepte auf, die man noch nicht verstanden hat.

---

## 2026-08-09 – Push und Merge verkettet, PR mit veraltetem Stand gemergt

**Symptom:** Nach `git push` und `gh pr merge --rebase --delete-branch` fehlten auf `main` die
letzten beiden Commits. Im Arbeitsverzeichnis war die gesamte Prisma-Integration verschwunden – die
Dateien standen wieder auf dem Stand davor.

**Ursache:** Beide Befehle liefen in einem einzigen Block ohne Prüfung dazwischen. GitHub hat den
Pull Request mit dem Stand gemergt, den es zu diesem Zeitpunkt kannte – ohne die frisch gepushten
Commits. `--delete-branch` hat den Branch anschließend entfernt, samt der beiden Commits, die nur
dort hingen.

**Behebung:**

```bash
git reflog                                  # Commits gefunden: d93ad36, 28402ee
git switch -c feat/prisma-health            # neuer Branch von main
git cherry-pick d93ad36 28402ee             # Commits uebertragen
npm run build; npm test; npm run test:e2e   # verifiziert
git push -u origin feat/prisma-health
git log --oneline origin/feat/prisma-health # Push geprueft
gh pr view 3 --json headRefOid              # PR-Kopf mit lokalem Stand verglichen
gh pr merge 3 --rebase --delete-branch
git log --oneline -3                        # Ergebnis geprueft
```

**Learnings:**

1. **Push und Merge nie verketten.** Zwischen beiden gehört eine Prüfung: Zeigt der PR wirklich auf
   den Commit, den ich meine? `gh pr view <nr> --json headRefOid` beantwortet das in einer Sekunde.
2. **Zwischen jedem unumkehrbaren Schritt verifizieren.** Es ist derselbe Reflex wie bei
   `docker compose ps` – nicht annehmen, nachsehen. Nur ist der Preis hier höher, weil
   `--delete-branch` den Sicherheitsgurt entfernt.
3. **Nichts ist verloren, solange der Reflog existiert.** Git protokolliert jede Bewegung von `HEAD`.
   Commits ohne Branch verschwinden nicht sofort, sondern werden erst nach Wochen von der
   Garbage Collection abgeräumt. `git reflog` ist der erste Griff, wenn Arbeit „weg" ist – nicht
   Panik und nicht Neuschreiben.
4. **`cherry-pick` überträgt einzelne Commits** auf einen anderen Branch. Hier ideal: Die Inhalte des
   Ziel-Branches waren identisch, deshalb ließen sich beide Commits konfliktfrei aufsetzen.
5. **Automatisierung ersetzt kein Nachsehen.** Mehrere Befehle in einem Block sparen Sekunden und
   kosten im Fehlerfall Stunden. Bei allem, was auf einem Server oder Remote wirkt, gilt: ein
   Schritt, eine Prüfung.

---

## 2026-08-10 – Middleware in `main.ts` statt im Modul

**Symptom:** Vier E2E-Tests für den Refresh-Endpoint schlugen mit `401` statt `200` fehl. Von Hand
über den laufenden Server funktionierte alles einwandfrei.

**Ursache:** `app.use(cookieParser())` stand in `main.ts`. E2E-Tests bauen die Anwendung aber mit
`Test.createTestingModule()` **direkt aus dem Modul** – `bootstrap()` läuft dabei nie. Ohne
`cookieParser` blieb `request.cookies` leer, der Controller bekam `undefined` und antwortete
korrekt mit 401.

**Behebung:** `AppModule` implementiert `NestModule` und registriert die Middleware in `configure()`.
Damit gilt sie für die echte Anwendung *und* für jeden Test.

```ts
configure(consumer: MiddlewareConsumer): void {
  consumer.apply(cookieParser()).forRoutes('{*splat}');
}
```

**Learnings:**

1. **In `main.ts` gehört nur, was den PROZESS betrifft** – Port, Logger, Shutdown-Hooks. Alles, was
   die **Anwendung** ausmacht, gehört ins Modul. Sonst testet man eine andere Anwendung als die, die
   später läuft.
2. **Der Test hatte recht.** Der erste Reflex war, den Test für kaputt zu halten, weil es „von Hand
   ja funktioniert". Tatsächlich war die Anwendung falsch zusammengebaut – und der Test hat genau
   den Unterschied zwischen Test- und Produktionsaufbau aufgedeckt, für den es ihn gibt.
3. **Express 5 hat die Wildcard-Schreibweise geändert:** `'*'` wurde zu `'{*splat}'`. NestJS 11
   verwendet Express 5 – ältere Beispiele im Netz funktionieren nicht mehr. Wieder ein Fall von
   „Hauptversion ändert Konventionen, nicht nur Funktionen".

---

## 2026-08-10 – Zwei Fehler, gefunden von den ersten Frontend-Tests

Die Frontend-Tests waren keine halbe Stunde alt, als sie zwei echte Defekte aufdeckten – beide in
Code, der von Hand ausprobiert einwandfrei funktioniert hatte.

### Fehler 1: `finally` statt `catch` beim Abmelden

**Ursprünglich:**

```ts
try   { await api('/auth/logout', { method: 'POST' }); }
finally { verwerfe(); }
```

**Symptom:** Der Test „meldet auch dann lokal ab, wenn der Server nicht erreichbar ist" schlug mit
`TypeError: Failed to fetch` fehl.

**Ursache:** `finally` räumt zwar lokal auf, **lässt den Fehler aber weiterfliegen**. Im Dashboard
steht danach `router.replace('/login')` – diese Zeile wurde nie erreicht. Bei nicht erreichbarem
Server wäre der Nutzer lokal abgemeldet, bliebe aber auf der geschützten Seite stehen. Dazu eine
unbehandelte Promise-Ablehnung in der Konsole.

**Behebung:** `catch` statt `finally` – ein fehlgeschlagener Serveraufruf darf das Abmelden nicht
verhindern.

**Learning:** `finally` bedeutet „führe das auch im Fehlerfall aus", **nicht** „schlucke den
Fehler". Ein häufiger Irrtum, weil beides oft gleich aussieht – bis jemand den Rückgabewert
weiterverwendet.

### Fehler 2: Fehlermeldung im `<label>` verfälscht den Feldnamen

**Symptom:** `getByLabelText('E-Mail')` fand das Feld nicht mehr, **sobald ein Fehler angezeigt
wurde** – in allen anderen Tests derselben Datei aber schon.

**Ursache:** Die Komponente umschloss Beschriftung, Eingabefeld und Fehlermeldung mit einem
gemeinsamen `<label>`. Der **zugängliche Name** eines Feldes ist der gesamte Textinhalt seines
Labels – also hieß das Feld plötzlich „E-Mail Bitte eine gueltige E-Mail-Adresse angeben". Genau das
liest ein Screenreader als Feldnamen vor.

**Behebung:** Trennung der Zuständigkeiten:

| Attribut | Aufgabe |
|---|---|
| `htmlFor` / `id` | verbindet Label und Feld → der **Name** |
| `aria-describedby` | verbindet Fehler und Feld → die **Beschreibung** |
| `aria-invalid` | markiert den Fehlerzustand |

**Learnings:**

1. **Testing Library fragt so ab, wie ein Screenreader liest.** Dass die Abfrage fehlschlug, war
   kein Test-Problem, sondern die korrekte Meldung eines Zugänglichkeitsfehlers. Wer solche Tests
   mit `getByTestId` „repariert", schaltet genau diese Warnung ab.
2. **Zugänglichkeit ist testbar** – und zwar nebenbei, ohne eigenes Werkzeug.
3. **Beide Fehler waren von Hand nicht auffindbar.** Der erste braucht einen nicht erreichbaren
   Server, der zweite einen Screenreader. Genau dafür gibt es automatisierte Tests: für die Fälle,
   die man beim Ausprobieren nicht herstellt.

---

## 2026-08-11 – `ConfigModule.forRoot()` wird beim Import ausgewertet

**Symptom:** Nach Einführung des Rate Limitings schlugen zwölf E2E-Tests mit `429 Too Many Requests`
fehl – die Suite meldet sich dutzendfach an und sperrte sich selbst aus. Der naheliegende Versuch,
das Limit im Test abzuschalten, wirkte nicht:

```ts
beforeAll(async () => {
  process.env.THROTTLE_LIMIT = '0';        // wirkungslos
  const modul = await Test.createTestingModule({ imports: [AppModule] }).compile();
```

**Ursache:** `ConfigModule.forRoot({...})` steht als Argument im `@Module`-Decorator. Dieses Argument
wird ausgewertet, **sobald `app.module.ts` importiert wird** – also beim Laden der Testdatei, lange
bevor `beforeAll` läuft. Jede Zuweisung an `process.env` dort kommt grundsätzlich zu spät.

**Zweiter Fehlversuch:** `overrideGuard(ThrottlerGuard)`. Wirkt ebenfalls nicht – über `APP_GUARD`
registrierte Guards hängen am Token `APP_GUARD`, nicht an ihrer eigenen Klasse.

**Behebung:** Die garantierte Reihenfolge von Import-Nebenwirkungen ausnutzen. Das npm-Skript für
E2E setzt `THROTTLE_LIMIT=0`; die eine Datei, die das Limit prüfen will, importiert vorher ein
Modul, das den Wert wieder hochsetzt:

```ts
import './aktiviere-throttling';              // setzt process.env, läuft zuerst
import { AppModule } from '../src/app.module';
```

**Learnings:**

1. **Decorator-Argumente laufen beim Import, nicht beim Instanziieren.** Das gilt für jedes
   `forRoot()` in einem `@Module`. Wer Konfiguration im Test ändern will, muss vor dem Import daran
   sein – oder das Modul dynamisch laden.
2. **Import-Reihenfolge ist eine Zusicherung, keine Kosmetik.** Ein Import allein für seine
   Nebenwirkung sieht ungewöhnlich aus und braucht deshalb einen Kommentar, der erklärt, warum er
   ganz oben stehen muss.
3. **Zustandsbehaftete Tests sind nicht beliebig umsortierbar.** Der Zähler des Rate Limiters liegt
   im Arbeitsspeicher; die Tests, die ihn aufbrauchen, mussten ans Ende der Datei. Und die
   Erwartungen dürfen nicht auf einem unberührten Zähler beruhen – geprüft wird die **Aussage**
   („irgendwann kommt 429, und dann bleibt es dabei"), nicht die Buchhaltung.
4. **Zwei der Fehlschläge waren falsche Erwartungen, kein Codefehler.** Ein Test, der etwas prüft,
   das der Code bewusst nicht tut (hier: E-Mail-Format beim Login), ist selbst der Fehler.

---

## 2026-08-11 – Der Prisma-Client war nach der Migration veraltet

**Situation:** Nach `npm run db:migrate` für die Tabellen `organizations` und `memberships` meldete
Prisma „Your database is now in sync with your schema." Lint, 83 Unit-Tests, 48 E2E-Tests und der
Build liefen grün durch. Alles sah fertig aus.

**Der Fehler:** Der generierte Client kannte die neuen Modelle **nicht**. In
`src/generated/prisma/enums.ts` stand weiterhin:

```ts
// This file is empty because there are no enums in the schema.
export {}
```

Und `src/generated/prisma/models/` enthielt nur `User.ts` und `RefreshToken.ts`.

**Warum es niemandem aufgefallen wäre:** Weil noch kein einziger Codepfad `Role` oder
`prisma.organization` benutzte. Der Compiler hatte nichts zu prüfen, die Tests nichts auszuführen.
Der Fehler wäre erst in der nächsten Scheibe aufgeschlagen – als „`Property 'organization' does not
exist`", also mit einer Meldung, die auf das Schema zeigt, obwohl das Schema korrekt war. Genau die
Sorte Fehlersuche, die eine Stunde frisst.

**Behebung:** `npm run db:generate`. Danach waren `Role`, `Organization.ts` und `Membership.ts` da.

**Learnings:**

1. **„Datenbank ist in sync" heißt nicht „Client ist in sync".** Das sind zwei Artefakte:
   das Schema in PostgreSQL und der generierte TypeScript-Client. Eine Migration bringt zwingend
   nur das erste auf Stand.
2. **Eine grüne Testsuite beweist nur, was sie berührt.** Kein Test schlug fehl, weil kein Test
   die neuen Modelle benutzte. Grün heißt „nichts Bekanntes kaputt", nicht „alles in Ordnung".
3. **Verifiziert wird am Artefakt, nicht an der Erfolgsmeldung.** Ein `grep` nach `OWNER` im
   generierten Verzeichnis hat die Frage in zwei Sekunden beantwortet. Der Werkzeug-Output war
   nicht falsch – er beantwortete nur eine andere Frage als die, die ich hatte.
4. **In der CI konnte das nicht auffallen.** `src/generated/` ist gitignored, die Pipeline generiert
   den Client bei jedem Lauf neu. Der veraltete Stand existierte ausschließlich lokal – eine
   Fehlerklasse, die sich strukturell nur auf dem eigenen Rechner zeigt.

---

## 2026-08-11 – Ein Nebenläufigkeitstest, der nichts bewacht hat

**Situation:** Scheibe 2.4 schützt die letzte `OWNER`-Mitgliedschaft. Das Muster ist *lesen,
entscheiden, schreiben* – und damit angreifbar durch zwei gleichzeitige Anfragen:

```
A: zählt OWNER → 2 → "einer darf weg" → entfernt sich
B: zählt OWNER → 2 → "einer darf weg" → entfernt sich
```

Beide in einer Transaktion, beide atomar, danach **null** Eigentümer. Gelöst mit
`SELECT … FOR UPDATE` auf der Organisationszeile.

Dazu ein E2E-Test: zwei `OWNER` verlassen gleichzeitig per `Promise.all`, danach muss genau einer
übrig sein. Grün. Sah nach einem soliden Nachweis aus.

**Der Fehler:** Die Gegenprobe. Sperre entfernt, Test dreimal gelaufen – **jedes Mal grün**.

Der Test belegte gar nichts. Zwei Anfragen über HTTP verschränken sich nur selten so eng, dass
beide ihre Zählung abschließen, bevor die andere schreibt. Jede Anfrage durchläuft Guard,
Controller, mehrere Datenbankrunden; das Zeitfenster für die Kollision ist winzig. Die Race
Condition ist **echt** – über diesen Weg nur nicht zuverlässig auslösbar.

Hätte ich nicht gegengeprüft, stünde jetzt im Repository ein Test mit dem Namen
„laesst bei zwei gleichzeitigen Austritten genau einen OWNER uebrig", der beim Entfernen des
Schutzes weiter grün leuchtet. Das ist schlimmer als kein Test: Er hätte künftige Änderungen
abgesegnet, die die Sperre entfernen.

**Behebung:** Zweiter Test, der den Konflikt **erzwingt** statt auf Zufall zu hoffen. Eine eigene
Transaktion nimmt die Sperre und hält sie 500 ms. Nimmt der Endpoint dieselbe Sperre, *muss* er
warten – gemessen wird die Dauer seiner Antwort.

Gegenprobe dazu: ohne `FOR UPDATE` antwortet er nach **60 ms** statt nach über 300 – der Test wird
rot. Erst damit bewacht er etwas.

Der ursprüngliche Test bleibt, aber mit ehrlichem Kommentar: Er sichert die **Invariante** („es
bleibt ein `OWNER`"), er beweist nicht die Sperre.

**Learnings:**

1. **Ein Test, der mit und ohne den Schutz grün ist, bewacht ihn nicht.** Das lässt sich nicht
   ansehen – man muss es ausprobieren. Eine Mutationsprobe kostet zwei Minuten.
2. **Nebenläufigkeit lässt sich nicht durch „gleichzeitig aufrufen" testen.** `Promise.all` erzeugt
   keine Verschränkung, es erzeugt nur die Möglichkeit einer. Wer einen Race verlässlich prüfen
   will, muss ihn **erzwingen** – durch eine gehaltene Sperre, eine künstliche Pause an der
   kritischen Stelle oder einen Test direkt auf der Datenbankebene.
3. **Ein grüner Test kann gefährlicher sein als gar keiner.** Er erzeugt Vertrauen, das durch
   nichts gedeckt ist, und segnet spätere Änderungen ab.
4. **Zeitmessungen in Tests sind vertretbar, wenn die Größenordnungen weit auseinanderliegen.**
   Hier: „sofort" (60 ms) gegen „hat eine halbe Sekunde gewartet". Brüchig wäre eine Messung, die
   prüft, ob etwas *schnell genug* ist.

---

## 2026-08-11 – `setState` im Effekt, vom React-Compiler abgefangen

**Situation:** Die zuletzt gewählte Organisation soll in `localStorage` überleben. Erste Fassung –
der Reflex aus React 18:

```ts
const [gemerkteId, setGemerkteId] = useState<string | null>(null);

useEffect(() => {
  setGemerkteId(window.localStorage.getItem(SCHLUESSEL));
}, []);
```

Tests grün, Build grün. `npm run lint:ci` nicht:

```
Avoid calling setState() directly within an effect   react-hooks/set-state-in-effect
```

**Warum die Regel recht hat:** Die Komponente rendert **zweimal** – einmal mit `null`, dann mit dem
echten Wert. Sichtbar wird das als kurzes Flackern: Erst ist keine Organisation aktiv, einen
Frame später die richtige. Bei einem Wert, der die Anzeige steuert, ist das ein echter Fehler und
keine Stilfrage.

**Die eigentliche Erkenntnis:** `localStorage` ist ein **externer Speicher**. Er liegt außerhalb von
React, ändert sich ohne dessen Zutun – auch aus einem *anderen Browser-Tab* – und existiert beim
serverseitigen Rendern überhaupt nicht. Für genau diesen Fall gibt es `useSyncExternalStore`:

```ts
const gemerkteId = useSyncExternalStore(abonniere, leseImBrowser, leseAufServer);
```

Drei Argumente, und jedes beantwortet eine Frage, die die `useEffect`-Variante offengelassen hatte:

| Argument | Frage |
|---|---|
| `abonniere` | Woher erfahre ich von Änderungen? (auch aus anderen Tabs) |
| `leseImBrowser` | Was ist der aktuelle Wert? |
| `leseAufServer` | Was gilt, wenn es kein `window` gibt? |

Das dritte ist der Grund, warum es den Haken gibt: Es *zwingt* dazu, den Serverfall zu beantworten,
statt dort abzustürzen oder unterschiedliches Markup zu erzeugen.

**Nebenbei gefunden:** `localStorage.setItem` löst im **eigenen** Tab kein `storage`-Ereignis aus,
nur in den anderen. Ohne eigene Benachrichtigung hätte sich der Speicher geändert und die Oberfläche
wäre stehen geblieben – ein Fehler, den die `useEffect`-Variante gar nicht erst sichtbar gemacht
hätte, weil sie ohnehin nur einmal beim Aufbau liest.

**Learnings:**

1. **Eine Lint-Regel, die man nicht versteht, ist ein Hinweis – keine Schikane.** Der schnelle
   Ausweg wäre `// eslint-disable-next-line` gewesen. Die Regel hat auf ein doppeltes Rendern und
   auf den falschen Haken gezeigt.
2. **Nicht jeder Zustand gehört in `useState`.** Wer Daten aus einer Quelle liest, die React nicht
   gehört – `localStorage`, `matchMedia`, ein WebSocket, `navigator.onLine` –, braucht
   `useSyncExternalStore`.
3. **Der React-Compiler in Next 16 prüft schärfer als React 18.** Muster, die jahrelang üblich
   waren, sind jetzt Fehler. Das ist der Grund, warum in `frontend/AGENTS.md` steht, vor dem
   Schreiben die mitgelieferte Doku zu lesen statt aus dem Gedächtnis zu arbeiten.
4. **Lint lief nach den Tests.** Grüne Tests und ein grüner Build haben den Fehler nicht bemerkt –
   er war kein Fehlverhalten, sondern ein Muster mit absehbaren Folgen. Genau dafür gibt es
   statische Analyse neben Tests.

---

## 2026-08-11 – Doppelte Token-Erneuerung: der Fehler, den keine Testsuite gefunden hat

**Situation:** Nach Abschluss von Scheibe 2.7 wurde die Anwendung zum ersten Mal seit Sprint 1
tatsächlich **gestartet**. 155 Tests grün, CI grün, alle Scheiben gemergt. Ein Blick in die
Netzwerkansicht bei einem einfachen Seitenneuladen:

```
POST /auth/refresh → 200 OK
POST /auth/refresh → 200 OK
```

**Zwei Erneuerungen für einen Seitenaufruf.** Bestätigt in der Datenbank:

```
createdAt                | widerrufen
2026-08-11 12:06:56.628  | f
2026-08-11 12:06:56.638  | f     ← zehn Millisekunden später
```

Zwei **gleichzeitig gültige** Refresh-Token in derselben Familie. Das Cookie hält nur einen davon –
der andere ist eine Waise, 30 Tage lang gültig, ohne Besitzer. Genau das, was Rotation verhindern
soll.

**Warum das kein Schönheitsfehler ist:** Je nach Zeitablauf gibt es zwei Ausgänge.

| Ablauf | Folge |
|---|---|
| **parallel** | Beide lesen den Token, bevor der andere ihn entwertet. Zwei neue Token, einer verwaist. |
| **versetzt** | Der zweite legt den bereits entwerteten Token vor → Wiederverwendungs-Erkennung → **die ganze Familie wird widerrufen** → der Nutzer fliegt aus der Sitzung. |

Der zweite Fall ist im Verlauf dieser Sitzung **tatsächlich eingetreten**: Nach einigen Neuladungen
waren alle zehn Token der Familie widerrufen, und die Anmeldung war weg – ohne dass jemand etwas
falsch gemacht hatte.

**Ursache:** `erneuere()` in `auth-context.tsx` fasste gleichzeitige Aufrufe nicht zusammen. Jeder
Aufrufer schickte seine eigene Anfrage.

Sichtbar gemacht hat es der StrictMode von Next im Entwicklungsmodus, der Effekte doppelt ausführt.
**Das ist aber nur der Auslöser, nicht die Ursache.** In Produktion genügt: zwei parallele Abfragen
laufen gleichzeitig in ein `401` und rufen beide `erneuere()`. Oder der Nutzer öffnet zwei Tabs.
Mit dem Ausbau in Sprint 3 (Board lädt Projekte, Tasks und Mitglieder gleichzeitig) wäre es
zwangsläufig aufgetreten.

**Behebung – Single Flight:** Der erste Aufrufer startet die Anfrage, alle weiteren bekommen
**dasselbe Promise** und warten mit.

```ts
const laufendeErneuerung = useRef<Promise<boolean> | null>(null);

const erneuere = useCallback(async () => {
  if (laufendeErneuerung.current) return laufendeErneuerung.current;

  const versuch = (async () => { /* … */ })();
  laufendeErneuerung.current = versuch;

  try {
    return await versuch;
  } finally {
    laufendeErneuerung.current = null;   // ohne das bliebe es für immer stehen
  }
}, [uebernehme, verwerfe]);
```

Nachgewiesen auf drei Wegen: neuer Unit-Test (zwei parallele `authFetch` → **eine** Erneuerung),
Gegenprobe (Zusammenfassung entfernt → Test rot), und in der laufenden Anwendung – nach der Korrektur
genau ein Token pro Neuladen statt zwei.

**Learnings:**

1. **Eine grüne Testsuite ist kein Ersatz dafür, die Anwendung zu benutzen.** 155 Tests, und keiner
   konnte diesen Fehler finden: Er entsteht aus dem *Zusammenspiel* von React-Lebenszyklus,
   Netzwerk-Zeitverhalten und einer serverseitigen Sicherheitsfunktion. Jeder Teil für sich war
   korrekt und getestet.
2. **Ein Sicherheitsmechanismus kann zur Ausfallursache werden.** Die Wiederverwendungs-Erkennung
   ist richtig und bleibt. Aber wer sie einbaut, übernimmt die Pflicht, **jeden** Weg zu prüfen, auf
   dem ein Token zweimal vorgelegt werden könnte – auch die harmlosen.
3. **Jede Operation, die einen Zustand rotiert, braucht Single Flight.** Token erneuern, ein Gerät
   registrieren, eine Sitzung aufbauen: Sobald der Aufruf beim zweiten Mal ein *anderes* Ergebnis
   hat als beim ersten, darf er nicht parallel laufen.
4. **Der Entwicklungsmodus ist ein Werkzeug, kein Störenfried.** Der doppelte Effektaufruf im
   StrictMode ist genau dafür da, solche Annahmen aufzudecken. Der bequeme Weg wäre gewesen, ihn
   abzuschalten – und den Fehler in Produktion zu erleben.
5. **Netzwerkansicht und Datenbank sind Diagnosewerkzeuge.** Die Oberfläche sah einwandfrei aus. Der
   Beweis stand in zwei Zeilen SQL.

---

## 2026-08-12 – Derselbe veraltete Prisma-Client, ein Sprint später

**Situation:** Scheibe 3.1 legte `Project` und `Task` an, die Migration lief sauber durch
(„Your database is now in sync with your schema."). In Scheibe 3.2 meldete ESLint dann 39 Fehler
der Sorte *„Unsafe member access `.create` on a type that cannot be resolved"* – der generierte
Client kannte `prisma.project` nicht.

**Das Ärgerliche:** Genau dieser Fehler steht seit dem 11.08. in dieser Datei. Die Lehre war
notiert, die Konsequenz nicht gezogen.

**Behebung:** `npm run db:generate`, danach alles grün.

**Warum es diesmal passierte:** Der erste `migrate dev`-Aufruf lief in eine Zeitüberschreitung und
wurde abgebrochen; der zweite legte die Migration an und meldete Erfolg, ohne dass eine Zeile über
die Client-Erzeugung in der Ausgabe stand. Die genaue Ursache ist nicht abschließend geklärt – und
das ist der Punkt: Sie muss es auch nicht sein, wenn die Prüfung nicht am Werkzeug-Output hängt.

**Learnings:**

1. **Eine notierte Lehre ist keine umgesetzte Lehre.** Der Eintrag vom 11.08. endet mit „verifiziert
   wird am Artefakt". Getan hat das niemand, weil nichts daran erinnert hat. Ein Learning, das nur
   in einer Datei steht, wirkt beim zweiten Mal genauso wenig wie beim ersten.
2. **Wiederholte Fehler sind ein Prozessproblem, kein Wissensproblem.** Die richtige Antwort ist
   nicht „besser aufpassen", sondern die Schritte zusammenzubinden, die zusammengehören: Migration
   und Client-Erzeugung sind ein Vorgang, nicht zwei. Als Konsequenz vorgemerkt in `06_BACKLOG.md`.
3. **Immerhin hat der Fehler diesmal früh und laut geschlagen** – beim ersten Codepfad, der die
   neuen Modelle benutzt, mit 39 Meldungen statt einer stillen Fehlfunktion. Ein Fehler, den das
   Typsystem findet, ist der billigste, den es gibt.

---

## 2026-08-12 – Eine Mutationsprobe, die sich selbst überführt hat

**Situation:** Nachweis, dass der Mandantenfilter in `ProjectsService.findeEines` bewacht ist:
`organizationId` aus der `WHERE`-Bedingung entfernt, Tests laufen lassen. Ergebnis: **alle 17 Tests
der Datei rot.**

**Der Denkfehler, der beinahe passiert wäre:** Das als Erfolg zu verbuchen. Es sah nach einem sehr
wirksam bewachten Schutz aus – tatsächlich war die Probe kaputt.

**Die Ursache:** Aufgerufen wurde `npx jest --config ./test/jest-e2e.json` statt
`npm run test:e2e`. Das npm-Skript setzt `THROTTLE_LIMIT=0`; ohne diese Variable lief das Rate
Limiting mit und wies bereits die Registrierungen im Testaufbau ab. Die Tests scheiterten **vor**
der Stelle, um die es ging.

**Mit der richtigen Umgebung:** genau ein E2E-Test und ein Unit-Test rot – die beiden, die den
Mandantenfilter prüfen. Das ist der Nachweis.

**Learnings:**

1. **Ein zu breites Rot ist genauso verdächtig wie ein ausbleibendes.** Beide bedeuten, dass der
   Test etwas anderes misst als angenommen. Bei einer Mutationsprobe gehört deshalb zur Auswertung
   nicht nur „wurde etwas rot", sondern „**wurde genau das rot, was ich erwartet habe**".
2. **npm-Skripte sind Teil der Testumgebung, nicht nur Tipparbeit.** Was in `package.json` an
   Umgebungsvariablen steht, gehört zum Testaufbau. Das Werkzeug direkt aufzurufen heißt, einen
   anderen Test zu fahren als die CI.
3. **Die Probe selbst braucht eine Erwartung, bevor sie läuft.** „Ich erwarte, dass Test X und Y rot
   werden" vorher aufzuschreiben, macht den Unterschied zwischen einem Nachweis und einem Gefühl.

---

## 2026-08-13 – `decimal.js` rundet bei 20 Stellen, die Spalte fasst 30

**Situation:** Scheibe 3.3, die Positionsberechnung. Die Spalte ist `numeric(65,30)` – ausdrücklich
so gewählt, weil `float8` nach etwa 50 Halbierungen die Genauigkeit verliert. Ein Unit-Test sollte
nachweisen, dass exakt gerechnet wird:

```ts
new Prisma.Decimal('0.000000000000000000000000000001').plus(1000)
```

**Erwartet:** `1000.000000000000000000000000000001`
**Bekommen:** `1000`

**Die Ursache:** Prisma bringt `decimal.js` mit, und dessen Voreinstellung ist `precision: 20` –
zwanzig **signifikante** Stellen. Die Rechnung rundete also, bevor die Datenbank überhaupt gefragt
wurde.

**Warum das besonders bitter gewesen wäre:** Genau der Präzisionsverlust, gegen den `numeric`
gewählt wurde – nur eine Schicht höher. Die Datenbank hätte den Wert halten können; es kam nur nie
einer an. Und sichtbar geworden wäre es erst nach etwa 20 Verschiebungen an dieselbe Stelle, also
frühestens beim echten Benutzen des Boards, vermutlich als „die Karte springt zurück".

**Behebung:** Ein eigener Decimal-Typ mit `Prisma.Decimal.clone({ precision: 80 })`. `clone()` statt
`Decimal.set()`, weil ein `set` beim Laden der Datei **jeden** Decimal im Prozess umkonfiguriert
hätte – eine Fernwirkung, die niemand vermutet, der diese eine Datei nicht kennt.

Zusätzlich muss der von Prisma **gelesene** Wert umhüllt werden (`new Genau(zeile.position)`): Er
kommt mit der Voreinstellung zurück, und `decimal.js` übernimmt bei einer Rechnung die Einstellung
des linken Operanden.

**Learnings:**

1. **Eine Entscheidung in der Datenbank gilt nicht automatisch im Code.** `numeric(65,30)` in
   PostgreSQL und `precision: 20` in der Bibliothek sind zwei getrennte Einstellungen, die niemand
   gegeneinander prüft. Wer sich für Genauigkeit entscheidet, muss die **ganze Kette** prüfen:
   Spalte, Treiber, Rechenbibliothek, Serialisierung.
2. **Voreinstellungen von Bibliotheken sind Annahmen über einen Anwendungsfall, der nicht meiner
   sein muss.** 20 Stellen sind für Geldbeträge großzügig und für fractional indexing zu wenig.
3. **Der Test hat ihn gefunden, weil er einen Grenzfall geprüft hat, nicht den Normalfall.**
   `1000 + 1000 = 2000` wäre grün geblieben – und der Fehler hätte bis ins Board überlebt.
4. **Ein Wert wandert über mehrere Schichten.** Deshalb steht in `tasks.e2e-spec.ts` zusätzlich ein
   Test, der die Genauigkeit über den *gesamten* Weg prüft: PostgreSQL → Prisma → Service → JSON →
   Testcode. Der Unit-Test allein hätte eine gerundete JSON-Serialisierung nicht bemerkt.

---

## 2026-08-13 – Die siebte Testsuite hat die sechste gelöscht

**Situation:** Nach dem Hinzufügen von `tasks.e2e-spec.ts` schlug ein Test in
`organizations.e2e-spec.ts` fehl – einer Datei, die in dieser Scheibe niemand angefasst hatte:

```
Foreign key constraint violated on the constraint: `memberships_userId_fkey`
```

Also: eine Mitgliedschaft für einen Nutzer, den es nicht mehr gab – **mitten im Testlauf**.

**Die Ursache:** Jede E2E-Suite trennt ihre Testdaten über eine Kennung, und die war überall
`Date.now()`. Aufgeräumt wird am Ende mit `email: { contains: '-<kennung>@' }` – ein Filter, der
**nicht** nach der Suite unterscheidet. Starten zwei Suiten in derselben Millisekunde, löscht das
Aufräumen der einen die Testdaten der anderen, während diese noch läuft.

Mit vier Suiten war das unwahrscheinlich genug, um nie aufzufallen. Mit sieben parallel startenden
Suiten wurde es zum realen Fall.

**Behebung:** `` `${Date.now()}-${randomUUID().slice(0, 8)}` `` in **allen** sechs Suiten – nicht
nur in den neuen. Eine Kollision setzt jetzt denselben Zeitstempel *und* dieselben acht Hex-Zeichen
voraus.

**Learnings:**

1. **Eine Testisolierung, die auf Zeit beruht, ist keine Isolierung.** Sie ist eine Wette auf die
   Auflösung der Uhr – und die Wette wird schlechter, je mehr Suiten parallel starten. Eindeutigkeit
   muss man erzeugen, nicht ableiten.
2. **Der Fehler zeigte sich in der Datei, die ihn nicht verursacht hat.** Das ist typisch für
   gemeinsam genutzten Zustand: Die Symptomstelle und die Ursache liegen auseinander. Wer nur die
   fehlgeschlagene Datei ansieht, sucht am falschen Ort.
3. **Behoben wurde die Klasse, nicht der Fall.** Nur die beiden neuen Dateien anzupassen, hätte
   dieselbe Kollision zwischen den vier alten weiterhin zugelassen – seltener, aber genauso
   möglich.
4. **Der Zufallsfehler kam während einer Mutationsprobe** und hat sich fast als „Schutz wirkt breit"
   getarnt. Die vorher notierte Erwartung („genau diese zwei Tests werden rot") hat ihn als das
   entlarvt, was er war.

---

## 2026-08-14 – Der Paginierungstest, der den Gleichstand nie erreicht hat

**Was passiert ist**

Der Feed paginiert per Cursor über `(createdAt, id)`. Die Keyset-Bedingung hat zwei Zweige:

```ts
{ createdAt: { lt: stelle.createdAt } },                    // älter
{ createdAt: stelle.createdAt, id: { lt: stelle.id } },     // gleiche Millisekunde
```

Der zweite Zweig ist der ganze Grund, warum `id` überhaupt im Index und im Cursor steht. Dazu gab
es einen E2E-Test, der fünf Einträge über drei Seiten liest und prüft, dass jeder **genau einmal**
vorkommt – dem Anschein nach die vollständige Prüfung.

Die Mutationsprobe hat den zweiten Zweig entfernt. Ergebnis: **16 von 16 Tests grün.**

**Warum**

Die fünf Einträge entstanden aus fünf getrennten HTTP-Anfragen und lagen deshalb Millisekunden
auseinander. Der Gleichstand, gegen den der zweite Zweig schützt, **trat schlicht nie ein**. Der
Test prüfte die Paginierung – aber nur in dem Fall, in dem sie ohnehin funktioniert.

Das ist exakt dasselbe Muster wie beim ersten Nebenläufigkeitstest in Sprint 2: `Promise.all`
erzeugte keine Verschränkung, nur die *Möglichkeit* einer. Beide Male sah der Test aus, als decke
er den kritischen Fall ab, weil er die richtigen Zutaten enthielt – ohne sie je zusammenzubringen.

**Was geändert wurde**

Ein Test, der den Fall **erzwingt**, statt auf ihn zu hoffen: Fünf Einträge werden direkt über
Prisma geschrieben, alle mit exakt demselben `createdAt`. Damit entscheidet ausschließlich die `id`
über die Reihenfolge, und die Seitengrenze fällt garantiert mitten in die Gruppe.

Die Gegenprobe: Schutz noch einmal entfernt, **genau ein** Test rot – und die Zahl war sprechend.
Statt 6 Einträgen kamen 3 an: die erste Seite plus der Eintrag aus dem Aufbau, die drei übrigen
gleichzeitigen wurden übersprungen.

**Die Lehre**

> **Ein Test, der einen Grenzfall nur *wahrscheinlich* erreicht, prüft ihn nicht.** Wenn die
> Bedingung von einer Uhr, einer Reihenfolge oder einem Scheduler abhängt, muss der Test sie
> herstellen – nicht abwarten.

Das ist die dritte Ausprägung derselben Sache in diesem Projekt: `Promise.all` ohne Verschränkung
(Sprint 2), `Date.now()` als Testisolierung (Sprint 3), und jetzt eine Seitengrenze, die den
Gleichstand nie trifft. Jedes Mal war die Uhr oder der Zufall stillschweigend Teil der
Testbedingung.

Und die zweite, unbequemere Hälfte: **Ohne die Mutationsprobe wäre das nicht aufgefallen.** Der
Test war grün, sah gründlich aus und hätte jede spätere Änderung an der Keyset-Bedingung
abgesegnet – gefährlicher als gar kein Test.

---

## 2026-08-16 – Fünf gleichzeitige Anfragen waren nicht gleichzeitig genug

**Zum fünften Mal dieselbe Lehre – aber diesmal vor der Auslieferung gefunden.**

### Was passiert ist

Scheibe 5.4 sollte nachweisen, dass eine wiederholt zugestellte `X-GitHub-Delivery` nur eine Zeile
erzeugt. Der Schutz liegt im `UNIQUE (connectionId, deliveryId)` und im Abfangen der Verletzung –
ausdrücklich **nicht** in einem `findFirst` davor, weil zwischen Lesen und Schreiben zwei
gleichzeitige Zustellungen durchpassen.

Der Test dazu schickte **fünf** Anfragen ohne `await` dazwischen, per `Promise.all`. Er war grün.

Dann kam die Mutationsprobe: Ich habe die Umsetzung durch die **naive Fassung** ersetzt – erst
`findFirst`, dann `create`, also genau die Lücke, die der Test finden sollte.

**Ergebnis: alle 13 Tests grün.** Die naive Fassung bestand die gesamte Suite.

### Warum das schlimmer ist als ein roter Test

Ein roter Test sagt, dass etwas kaputt ist. Ein Test, der eine kaputte Umsetzung durchwinkt, sagt
gar nichts – sieht aber aus, als sagte er etwas. Er hieß „schreibt auch bei fünf gleichzeitigen
Zustellungen nur eine Zeile", stand im Abschnitt *Idempotenz*, und niemand hätte ihn im Review
beanstandet.

Fünf Anfragen reichten schlicht nicht, um die Verschränkung herbeizuführen. Bei **30** fiel die
naive Fassung zuverlässig – und dann auch nur an dieser einen Stelle.

### Und dann kam der zweite Befund

Mit 30 gleichzeitigen HTTP-Anfragen war der Test lokal grün. **In der CI scheiterte er an
`read ECONNRESET`.** `supertest` bindet je Anfrage einen eigenen Port; 30 gleichzeitig sprengen auf
dem GitHub-Runner die Socket-Grenzen.

Das ist die unangenehmere Sorte Fehlschlag:

> **Ein Test, der aus einem Grund scheitert, der mit seiner Aussage nichts zu tun hat, ist
> schlimmer als kein Test.** Er erzeugt Rauschen, das man irgendwann wegklickt – und dann übersieht
> man den Lauf, in dem er etwas Echtes meldet.

Die Lösung war nicht, die Zahl wieder zu senken, sondern die **Ebene** zu wechseln. Das Wettrennen
liegt nicht im HTTP-Stapel, sondern zwischen `findFirst` und `create` – also im Dienst und in der
Datenbank. Der Test ruft deshalb jetzt `WebhookEmpfangService.nimmAn` direkt auf, ohne Netzwerk.

Damit fällt die Socket-Grenze weg, und die höhere Zahl kostet nichts. Nötig war sie trotzdem: Auch
am Dienst blieb die Mutationsprobe bei **zehn** Aufrufen grün. Erst bei **50** fällt die naive
Fassung.

> **Prüfe eine Nebenläufigkeit auf der Ebene, auf der sie stattfindet.** Jede Schicht darüber
> bringt eigene Grenzen mit, die mit der Frage nichts zu tun haben.

### Die Lehre, zum fünften Mal

| Sprint | Der Test, der den Grenzfall nur *wahrscheinlich* traf |
|---|---|
| 2 | `Promise.all` ohne echte Verschränkung |
| 3 | `Date.now()` als Testisolierung |
| 4 | Die Seitengrenze, die den Gleichstand nie erreichte |
| 5 | Fünf gleichzeitige Anfragen, die nicht gleichzeitig genug waren |

> **Ein Test, der einen Grenzfall nur *wahrscheinlich* erreicht, prüft ihn nicht.** Hängt die
> Bedingung von einer Uhr, einer Reihenfolge oder einem Scheduler ab, muss der Test sie
> **herstellen**, nicht abwarten.

### Was ich diesmal anders gemacht habe

Die vier Male davor kam der Fund durch Zufall oder erst im nächsten Sprint. Diesmal kam er aus der
**Mutationsprobe**, also aus einem Verfahren, das ich absichtlich laufen lasse – und bevor ich dem
Test vertraut habe.

Das ist der praktische Wert der Regel „Schutz entfernen, Tests laufen lassen, Schutz zurückbauen".
Sie prüft nicht den Code, sondern die Tests.

### Was daraus im Code steht

Die eigentliche Konsequenz ist nicht die 30. Auch 30 ist eine Zahl aus einer Messung, keine
Garantie. Deshalb steht die **Zusicherung selbst** jetzt in einem eigenen, deterministischen Test:

```ts
await prisma.webhookDelivery.create({ data: zeile });

await expect(
  prisma.webhookDelivery.create({ data: zeile }),
).rejects.toMatchObject({ code: 'P2002' });
```

Der geht an der API vorbei direkt in die Datenbank und hängt von **keiner** Verschränkung ab. Er
sagt: Der Constraint existiert und weist eine doppelte Kombination ab. Das ist die Aussage, die
zählt.

Der nebenläufige Test daneben beweist etwas Kleineres, und das steht jetzt so in seinem Kommentar:
dass der Endpoint die Verletzung unter Last **richtig beantwortet** – 202 statt 500 –, statt sie
durchzureichen.

> **Trenne die Zusicherung von ihrer Belastungsprobe.** Die Zusicherung muss deterministisch
> prüfbar sein; die Belastungsprobe darf probabilistisch sein, solange man weiß, dass sie es ist.

Und der Satz, den ich mir für das Gespräch merke: Ein Nebenläufigkeitstest, der nie rot wird, ist
kein Nebenläufigkeitstest. Er ist ein Erfolgspfad mit einem irreführenden Namen.

---

## 2026-08-16 – Dieselbe Zustellung zweimal verarbeitet

**Ein echter Entwurfsfehler, gefunden von einem Test, der eigentlich etwas anderes prüfen sollte.**

### Was passiert ist

Scheibe 5.5 übersetzt angenommene Zustellungen in Feed-Einträge. Der Controller stößt die
Verarbeitung nach der Quittung an – ohne `await`, weil GitHub binnen zehn Sekunden eine Antwort
erwartet.

Der E2E-Test schickte eine Zustellung über HTTP und rief danach die Verarbeitung ausdrücklich auf.
Erwartet war `versuche: 1`. Tatsächlich stand da **`versuche: 2`**.

### Die Ursache

Der Anstoß aus dem Controller und der ausdrückliche Aufruf im Test lasen **dieselbe offene Zeile**,
bevor einer von beiden schrieb:

```
Durchlauf A: SELECT ... WHERE status = 'ACCEPTED'   -> findet Zeile X
Durchlauf B: SELECT ... WHERE status = 'ACCEPTED'   -> findet Zeile X ebenfalls
Durchlauf A: schreibt Feed-Eintrag, setzt X auf PROCESSED
Durchlauf B: schreibt Feed-Eintrag NOCH EINMAL, setzt X wieder auf PROCESSED
```

Der Feed-Eintrag stünde doppelt da. In der Anwendung wäre das kein Testartefakt: Zwei Zustellungen,
die kurz nacheinander eintreffen, lösen zwei überlappende Durchläufe aus.

### Warum die Idempotenz aus Scheibe 5.4 nicht hilft

Das ist der Teil, den ich mir merke. Der `UNIQUE (connectionId, deliveryId)` schützt gegen doppelte
**Zustellungen** – GitHub schickt dieselbe Nachricht noch einmal. Er sagt nichts über doppelte
**Verarbeitung** derselben Zustellung.

> **Eine Idempotenz-Zusage gilt für genau den Vorgang, für den sie formuliert wurde.** Zwei
> Vorgänge, die beide „doppelt" heißen, sind deshalb noch lange nicht durch dieselbe Zusage
> abgedeckt.

### Die Behebung

Der Zustandswechsel beansprucht die Zeile, **bevor** der Eintrag geschrieben wird – und zwar mit
dem alten Zustand in der Bedingung:

```ts
const beansprucht = await tx.webhookDelivery.updateMany({
  where: { id: zustellung.id, status: 'ACCEPTED' },   // <- die Bedingung
  data: { status: 'PROCESSED', ... },
});

if (beansprucht.count === 0) {
  return false;      // ein anderer Durchlauf war schneller
}
```

`updateMany` statt `update`, weil nur `updateMany` eine Bedingung neben der ID erlaubt und über
`count` sagt, ob sie zutraf.

Die Reihenfolge ist nicht beliebig: Der Anspruch steht **vor** dem Schreiben. Andersherum hätte der
Verlierer des Rennens den Eintrag bereits geschrieben und müsste ihn über einen Fehler zurückrollen
– also über einen Weg, der die Zeile als `FAILED` markiert, obwohl nichts schiefgegangen ist.

### Zum fünften Mal dieselbe Regel

> **Die Bedingung gehört ins `WHERE`, nicht in ein `if` davor.**

| Stelle | Bedingung im `WHERE` |
|---|---|
| ADR-010, Board | `version` beim Verschieben |
| ADR-012, Protokoll | `count` statt vorher gelesener Wert |
| Scheibe 5.2 | `create` mit abgefangenem P2002 statt `findFirst` |
| Scheibe 5.3/5.4 | `UNIQUE (connectionId, deliveryId)` |
| Scheibe 5.5 | `status: 'ACCEPTED'` beim Beanspruchen |

Es ist im Kern immer dieselbe Frage: **Kann sich zwischen meinem Lesen und meinem Schreiben etwas
ändern?** Wenn ja, muss die Bedingung mit ins Schreiben.

### Und eine Lehre über Tests

Der Test hat den Fehler gefunden, obwohl er ihn nicht gesucht hat – er prüfte den Erfolgspfad der
Verarbeitung. Gefunden hat er ihn nur, weil er `versuche` mitgeprüft hat, also ein Feld, das nicht
zur eigentlichen Frage gehörte.

Danach wurde er umgebaut: Die Verarbeitungstests legen die Zeile jetzt **direkt** an, statt über den
Endpoint zu gehen. Ein Test, der einen Hintergrundvorgang neben sich laufen hat, prüft dessen
Zeitverhalten mit – und das ist genau die Sorte Test, die in Scheibe 5.4 auf die harte Tour
besichtigt wurde.

---

## 2026-08-16 – `npm run start:prod` war seit Sprint 1 kaputt, 441 Tests haben es nicht gemerkt

**Was passiert ist.** Das frisch gebaute Docker-Image startete nicht:

```
Error: Cannot find module '/app/dist/main'
```

Im Image lag die Datei unter `dist/src/main.js`. Der erste Verdacht war das Dockerfile – falsch.
Lokal war es **genauso**, und zwar seit jeher.

**Die Ursache.** TypeScript leitet das Wurzelverzeichnis der Ausgabe aus dem gemeinsamen Nenner
aller kompilierten Dateien ab. `tsconfig.build.json` schloss `test` und `**/*spec.ts` aus, aber
nicht `prisma.config.ts` und `scripts/` – und die liegen **neben** `src/`. Damit war der gemeinsame
Nenner das Projektverzeichnis, und alles rutschte eine Ebene tiefer. `"start:prod": "node
dist/main"` zeigte ins Leere.

**Warum es niemand gemerkt hat.** Weil das Skript nie aufgerufen wurde:

- In der Entwicklung läuft `nest start --watch` – der kompiliert im Speicher und benutzt `dist/`
  gar nicht.
- In der CI läuft `npm run build`. Der Build war **grün**: Er hat ja fehlerfrei kompiliert. Nur
  eben nach einem anderen Pfad, als das Startskript erwartete.
- Die 441 Tests laufen über `ts-jest` gegen den Quelltext, nie gegen `dist/`.

Es gab also keinen einzigen Moment, in dem jemand das **Bauergebnis ausgeführt** hat. Das Docker-
Image war die erste Gelegenheit dazu – und hat den Fehler in der ersten Sekunde gefunden.

**Das Learning.** Zum dritten Mal dieselbe Lehre, jetzt in einer neuen Ausprägung:

> **Die Anwendung wird gestartet, nicht nur getestet.** In Sprint 2 hieß das: im Browser aufrufen.
> In Sprint 5: das Layout ansehen. Hier: das *Artefakt* ausführen, nicht nur bauen.

Ein grüner Build beweist, dass der Compiler zufrieden war. Er beweist nicht, dass das Ergebnis
startet. Das sind zwei verschiedene Aussagen, und die CI prüfte bisher nur die erste.

**Was sich geändert hat.** `scripts` und `prisma.config.ts` stehen jetzt in `exclude`, das Ergebnis
liegt unter `dist/main.js`. Beide werden nicht aus `dist/` heraus benutzt: Die Prisma-Konfiguration
liest der CLI direkt als TypeScript, die Skripte laufen über ts-node.

**Was noch offen ist.** Die CI baut weiterhin nur. Ein Schritt, der das gebaute Image **startet**
und `/health` abfragt, gehört in Scheibe 6.4 – sonst ist die nächste Fassung dieses Fehlers wieder
erst in Produktion sichtbar.

---

## 2026-08-16 – Ein Schalter, der 350 MB spart und das Passwort-Hashing mitnimmt

**Was passiert ist.** Das Produktions-Image war 743 MB groß. Die Messung im Container zeigte, woran
es lag: der Prisma-CLI mit `@prisma/engines`, `@prisma/dev` (darin ein vollständiges PostgreSQL als
WebAssembly), `effect` und `typescript` – rund 270 MB für einen Befehl, der einmal pro Deploy läuft.

Der Versuch, das mit `npm ci --omit=dev` zu lösen, änderte **exakt nichts**: 743 MB, Byte für Byte.
`@prisma/client` führt `prisma` und `typescript` als optionale Peer-Abhängigkeiten, npm vermerkt sie
im Lockfile als `devOptional`, und `--omit=dev` lässt solche Einträge stehen.

Der nächste Griff war `--omit=optional`. Er wirkte – 389 MB – und zerstörte die Anwendung:

```
Error: Cannot find module './argon2.linux-x64-musl.node'
```

`@node-rs/argon2` verteilt seine plattformabhängigen Binärdateien als `optionalDependencies`. Mit
dem Prisma-CLI flog auch das Passwort-Hashing raus.

**Der eigentliche Fehler war nicht der Schalter, sondern die Prüfung.** Nach dem ersten Umbau war
der Nachweis: „Image ist kleiner, Paket `@node-rs` ist im Verzeichnis vorhanden." Beides stimmte,
und beides sagte nichts. Der Health-Check hasht kein Passwort – er hätte auch bei kaputtem argon2
`200` gemeldet, wenn das Modul nur später geladen worden wäre.

**Das Learning.**

> **Ein Nachweis muss den Pfad benutzen, den er absichern soll.** „Die Datei ist da" ist keine
> Aussage über „die Funktion arbeitet". Dieselbe Lehre wie bei der Mutationsprobe aus Sprint 2, nur
> von der anderen Seite: Dort war ein Test grün, obwohl der Schutz fehlte. Hier war eine Prüfung
> grün, obwohl die Funktion fehlte.

Der zweite Anlauf prüft deshalb `POST /auth/register`, `POST /auth/login` mit richtigem Passwort
(`200`) und mit falschem (`401`). Der letzte Fall ist der interessante: Er beweist, dass argon2
tatsächlich **rechnet** und nicht bloß irgendetwas zurückgibt.

**Was sich geändert hat.** `--omit=dev --omit=optional` bleibt, und die native argon2-Binärdatei
wird gezielt aus der Bau-Stufe zurückgeholt – lockfile-genau statt per `npm install`
nachinstalliert, sonst könnte im Image eine andere Version landen als die getestete.

**Nebenbefund für Scheibe 6.5.** Bei der Durchsicht von `main.ts` fiel auf, dass
`app.enableShutdownHooks()` fehlt. Ohne den Aufruf läuft `onModuleDestroy` beim Herunterfahren nicht
– `$disconnect()` bleibt liegen und Verbindungen hängen im Pool. Kein Fehler dieses Sprints, aber
einer, den erst das Nachdenken über SIGTERM sichtbar gemacht hat.

---

## 2026-08-22 – Ein doppelter Eintrag in der `.env`, der beinahe die Produktionsdaten gekostet hätte

**Was passiert ist.** Für die Migrationen gegen Neon war ein einmalig gesetzter Umgebungswert
vorgesehen. Stattdessen wurde die Neon-Adresse direkt in die lokale `.env` geschrieben – neben die
bereits vorhandene Zeile für die Entwicklungsdatenbank. Die Datei enthielt danach `DATABASE_URL`
**zweimal**:

```
Zeile 27  →  ep-fragrant-wind-...neon.tech
Zeile 31  →  localhost:5432
```

`prisma migrate deploy` meldete anschließend „Database schema is up to date!" – und das stimmte
sogar. Nur eben für `localhost`. **In Neon stand weiterhin nichts.**

**Die Ursache.** Bei `.env`-Dateien gewinnt der **letzte** Eintrag. Kein Syntaxfehler, keine
Warnung, kein Hinweis – eine stille Überschreibung. Der Fehler war ausschließlich an einer Zeile der
Ausgabe zu erkennen:

```
Datasource "db": PostgreSQL database "devboard", schema "public" at "localhost:5432"
```

**Warum das gefährlicher war, als es aussieht.** Der falsche Zielort der Migration wäre lästig
gewesen, mehr nicht. Das eigentliche Risiko war die Zeile selbst: Solange eine Produktions-URL in
der lokalen `.env` steht, trifft sie **jeden** lokalen Befehl. `npm run test:e2e` räumt zwischen den
Tests Tabellen leer. Ein einziger Testlauf hätte die Produktionsdatenbank ausgeräumt – ohne
Rückfrage, in Sekunden.

Dass nichts passiert ist, lag daran, dass zufällig der *harmlose* der beiden Einträge gewonnen hat.
Kein Verdienst, sondern Glück.

**Das Learning.**

> **Produktionszugangsdaten kommen nie in eine Datei, die bei jedem Befehl gelesen wird.** Für einen
> einmaligen Produktionsbefehl wird der Wert für genau diesen Aufruf gesetzt und danach vergessen.

Und, allgemeiner: **Wenn ein Werkzeug sagt, wohin es sich verbindet, ist das keine Zierde.** Prisma
schreibt die Datenquelle in die erste Zeile seiner Ausgabe. Wer sie liest, findet diesen Fehler in
zwei Sekunden; wer sie überliest, glaubt an eine erfolgreiche Migration, die nie stattgefunden hat.

**Was sich geändert hat.** Die Neon-Zeile wurde aus der lokalen `.env` entfernt, die Migration lief
mit einem nur für diesen Aufruf gesetzten Wert, und der Nachweis war diesmal die Zieladresse in der
Ausgabe – `...aws.neon.tech`, nicht `localhost`.

---

## 2026-08-22 – `sslmode=require` verschlüsselt, aber es prüft nichts

**Was passiert ist.** Beim ersten Produktionsstart stand unter den Startmeldungen eine Warnung des
PostgreSQL-Treibers:

> *The SSL modes 'prefer', 'require', and 'verify-ca' are treated as aliases for 'verify-full'. In
> the next major version these modes will adopt standard libpq semantics, which have weaker security
> guarantees.*

Der Verbindungsstring kam so aus dem Neon-Dashboard und enthielt `sslmode=require`. Die Anwendung
lief einwandfrei – es war kein Fehler, nur eine Warnung.

**Was dahintersteckt.** `require` bedeutet bei PostgreSQL nicht „sichere Verbindung", sondern nur
„verschlüssele":

| Modus | verschlüsselt | prüft Zertifikat | prüft Hostname |
|---|---|---|---|
| `require` | ja | **nein** | **nein** |
| `verify-ca` | ja | ja | nein |
| `verify-full` | ja | ja | ja |

Eine Verbindung mit `require` schützt gegen Mitlesen, aber nicht gegen jemanden, der sich
dazwischenschaltet und einfach ein eigenes Zertifikat vorzeigt. Bei einer Datenbank, die über das
offene Internet erreicht wird, ist das der Fall, auf den es ankommt.

Der Treiber `pg` legt `require` derzeit noch streng aus – die Verbindung war also tatsächlich
geprüft. Ab der nächsten Hauptversion nicht mehr.

**Das Learning.**

> **Ein `npm update` hätte diese Verbindung stillschweigend abgeschwächt.** Sicherheitsverhalten,
> das nur aus der großzügigen Auslegung einer Bibliothek folgt, ist nicht abgesichert – es muss
> ausgeschrieben werden, damit es eine Entscheidung ist und kein Zufall.

Dieselbe Lehre wie an mehreren Stellen zuvor, nur an anderem Material: Was nicht ausdrücklich
dasteht, gilt nicht verlässlich.

**Was sich geändert hat.** `DATABASE_URL` benutzt in Produktion `sslmode=verify-full`. Nach dem
Neustart war die Warnung weg und die Verbindung stand unverändert. Die Vorlage
`.env.produktion.example` schreibt die strenge Variante samt Begründung vor, damit der Wert aus dem
Neon-Dashboard nicht unbesehen übernommen wird.

---

## 2026-08-24 – Elf Knöpfe ohne Zeiger, gemeldet an einem

**Was passiert ist.** Beim Ausprobieren der frisch veröffentlichten Startseite fiel auf, dass der
Demo-Knopf beim Überfahren keinen Handzeiger zeigt – anders als die Links daneben. Der naheliegende
Reflex wäre gewesen, `cursor-pointer` an diesen einen Knopf zu schreiben.

**Die Ursache.** **Tailwind v4 setzt `cursor: pointer` auf `<button>` nicht mehr.** Das ist keine
Nachlässigkeit, sondern eine bewusste Änderung: Das Preflight richtet sich nach dem
Standardverhalten der Browser, und die zeigen auf einer Schaltfläche seit jeher den normalen Pfeil.
Links sind nicht betroffen, deshalb fällt es nur an Knöpfen auf – und dort erst, wenn jemand genau
hinsieht.

Betroffen war damit **jede Schaltfläche der Anwendung**, verteilt über elf Dateien: Anmeldung,
Registrierung, das Board, der Feed, die Seitenleiste. Gemeldet wurde einer.

**Das Learning.**

> **Ein Fehler, der an einer Stelle auffällt, ist selten an einer Stelle.** Die Frage nach der
> Meldung ist nicht „wo behebe ich das", sondern „wie viele gibt es davon". Wer den einen Knopf
> repariert, hat zehn übersehen – und der zwölfte bekommt die Klasse dann auch nicht.

Behoben mit **einer Regel** in `globals.css` statt elf Klassen. `:not(:disabled)` gehört dazu, weil
gesperrte Knöpfe `disabled:cursor-not-allowed` tragen – ohne die Ausnahme käme es auf die
Spezifität an, und der Zeiger widerspräche dem gesperrten Zustand.

**Der allgemeinere Punkt.** Beim Sprung auf eine neue Hauptversion ändern sich Vorgaben, nicht nur
Schnittstellen. Ein solcher Wechsel bricht nichts, was einen Fehler wirft – er verändert still das
Verhalten. Die Tests waren grün, der Build war grün, 211 Tests haben es nicht bemerkt, weil kein
Test einen Mauszeiger hat.

Damit steht dieselbe Lehre wie in Sprint 5 zum dritten Mal: **Die Anwendung wird angesehen, nicht
nur getestet.** Dort war es eine Seitenleiste, die auf 68 Pixel zusammenfiel.

---

## 2026-08-24 – Ein rotes Banner auf jeder Projektseite, gemeldet als Aufgaben-Fehler

**Was passiert ist.** Beim Ausprobieren der frisch veröffentlichten Demo meldete der Nutzer: „Wenn
ich eine leere Aufgabe erstellen will, kommt eine rote Fehlermeldung." Auf dem Bildschirmfoto stand:

> Die Repository-Verbindung konnte nicht geladen werden.

Die Meldung hatte mit Aufgaben nichts zu tun. Gemessen gegen die Live-API ergab sich:

| Aufruf | Antwort |
|---|---|
| `GET .../repository` | `200` mit **leerem Körper** |
| `POST` leere Aufgabe | `400`, „Der Titel muss mindestens 2 Zeichen lang sein" |

Der Server machte beides richtig. Und das Board bricht bei weniger als zwei Zeichen ab, **bevor**
eine Anfrage rausgeht – beim Klick auf `+` passierte also schlicht gar nichts.

**Die eigentliche Ursache.** `api.ts` behandelte `204 No Content` gesondert, einen `200` mit leerem
Körper aber nicht. NestJS serialisiert ein zurückgegebenes `null` **nicht** als die vier Zeichen
`"null"`, sondern sendet einen leeren Körper. `antwort.json()` wirft daraufhin
`Unexpected end of JSON input`, React Query wertet das als Fehler – und das Banner erschien auf
**jeder** Projektseite ohne GitHub-Verbindung. Also im Normalfall, seit es die Verbindung gibt.

**Warum 211 Tests es nicht bemerkt haben.** Die Attrappen der Komponententests lieferten brav den
Wert `null` zurück. Der Unterschied zwischen dem Wert `null` und einem leeren Körper entsteht erst
**auf der Leitung** – und dort hatte niemand hingesehen.

**Zwei Learnings, und das zweite ist das wichtigere.**

> **Eine Fehlermeldung sagt, was schiefging – nicht, wodurch sie ausgelöst wurde.** Der Nutzer
> verband sie mit seiner letzten Handlung, weil sie zeitlich zusammenfielen. Der erste Schritt war
> deshalb nicht, den Code zum Anlegen von Aufgaben zu lesen, sondern **beide Aufrufe einzeln zu
> messen**. Danach war klar, dass zwei unabhängige Dinge vorlagen.

> **Eine Attrappe, die den Wert liefert statt der Antwort, prüft die Schicht darunter nicht mit.**
> `mockResolvedValue(null)` und ein leerer HTTP-Körper sind zwei verschiedene Dinge. Der neue Test
> in `api.test.ts` setzt deshalb an der Antwort an, nicht am Wert.

**Was sich geändert hat.** `api.ts` liest den Körper als Text und deutet einen leeren als `null`.
Fünf neue Tests, darunter der Grenzfall, dass auch ein *Fehler*status ohne Körper sauber wirft –
sonst verdeckt ein Parserfehler die eigentliche Ursache.

Mutationsprobe: Ohne den Fix fällt genau der Test „deutet einen leeren Körper als null".

**Nebenbei behoben:** Der `+`-Knopf im Board ist jetzt gesperrt, solange der Titel zu kurz ist.
Vorher brach das Absenden still ab – ein Klick tat nichts, ohne jede Rückmeldung. Genau diese
Stille hat den Nutzer die fremde Fehlermeldung falsch zuordnen lassen.

---

## 2026-08-24 – Die Pipeline war syntaktisch gültig und trotzdem falsch

**Was passiert ist.** Der allererste Lauf des automatischen Deployments scheiterte nach neun
Sekunden:

```
ERROR: invalid tag "ghcr.io/MYaglioglu/devboard-backend:6b2ffd8…":
       repository name must be lowercase
```

Der Workflow benutzte `github.repository_owner`. Das liefert den Kontonamen in der Schreibweise, in
der er angelegt wurde – **`MYaglioglu`**, mit zwei Großbuchstaben. Registry-Namen müssen nach der
OCI-Spezifikation aber kleingeschrieben sein.

In der Compose-Datei stand von Hand `ghcr.io/myaglioglu/...`, also klein. Genau die eine Stelle, an
der GitHub den Namen selbst einsetzt, war übersehen worden.

**Was vorher geprüft worden war – und warum es nicht gereicht hat.** Vor dem Merge lief:

- YAML mit `yaml.safe_load` geparst, Struktur und Abhängigkeiten kontrolliert
- `docker compose config` gegen die Produktionsdatei, mit und ohne gesetzte Kennung
- der Deploy-Schlüssel gegen den Server, mit `BatchMode=yes` wie in der Pipeline

Alles grün. **Keine dieser Prüfungen konnte den Fehler finden**, weil er erst entsteht, wenn GitHub
seine eigenen Variablen einsetzt – und das passiert nur in einem echten Lauf.

**Das Learning.**

> **Eine Pipeline lässt sich nicht trockenüben.** Man kann ihre Syntax prüfen, ihre Struktur und
> jede Voraussetzung einzeln – der erste echte Lauf bleibt trotzdem der erste Test.

Damit steht zum vierten Mal dieselbe Lehre, nur auf einer neuen Ebene: In Sprint 2 wurde die
Anwendung nicht gestartet, in Sprint 5 das Layout nicht angesehen, in Sprint 6.1 das Bauergebnis nie
ausgeführt – und hier die Pipeline nie laufen gelassen. Jedes Mal war das Geprüfte grün und die
Ebene darüber ungeprüft.

Der praktische Schluss ist nicht „mehr prüfen", sondern: **Beim ersten Lauf zuschauen.** Ein
Deployment, das man startet und nicht beobachtet, ist kein Deployment, sondern eine Hoffnung.

**Was sich geändert hat.** Der Name wird einmal in einem eigenen Schritt gebildet und
kleingeschrieben (`${GITHUB_REPOSITORY_OWNER,,}`), statt an zwei Stellen abgeschrieben zu werden –
eine davon würde beim nächsten Mal vergessen. Die Fehlermeldung steht jetzt in der Fehlertabelle in
`11_DEVOPS.md`.

---

## 2026-09-02 – Eine Index-Entscheidung, die ich ausführlich begründet und falsch getroffen habe

**Was passiert ist**

Für die Kalenderabfrage (`alle Aufgaben dieser Organisation zwischen X und Y`) stellte sich die
Frage, ob `tasks` eine eigene `organizationId` bekommt. In Sprint 4 war dieselbe Frage bei
`activities` mit **Ja** beantwortet worden.

Ich habe sie mit **Nein** beantwortet und die Begründung ausführlich ins Schema geschrieben – drei
Argumente, sauber gegen ADR-011 abgegrenzt, mit dem Satz „Belegt statt behauptet: Der
Ausführungsplan steht in `12_TESTING.md`".

Der Plan stand da noch nicht. Als er eine Stunde später vorlag, sagte er das Gegenteil.

**Was der Plan zeigte**

Bei 80.000 Aufgaben in 10 Organisationen und einem 92-Tage-Fenster:

| Fassung | Zeit | Aus `tasks` gelesen |
|---|---|---|
| meine Entscheidung: Index `(dueDate)`, Mandant über den Verbund | 3,90 ms | **6.740** |
| die abgelehnte Variante: Index `(organizationId, dueDate)` | **0,91 ms** | **674** |

Das tragende Argument war gewesen: „Die Selektivität liegt am Datum, nicht am Mandanten." Sie liegt
am Mandanten. Das Datumsfenster wählt die Aufgaben **aller** Mandanten, und erst der Verbund wirft
neun Zehntel weg.

**Ursache**

Ich habe die Selektivität **geschätzt statt gerechnet** – und dabei die Rechnung im Kopf für einen
einzelnen Mandanten gemacht statt für die Tabelle. Bei 10 Mandanten ist das ein Faktor 10, bei 1.000
ein Faktor 1.000. Genau die Zahl, um die es geht, kam in meiner Überlegung nicht vor.

Der zweite Teil der Ursache ist ärgerlicher: Die Begründung war **gut formuliert**. Drei nummerierte
Argumente, ein sauberer Vergleich mit einer früheren Entscheidung, ein Verweis auf eine Messung, die
es noch nicht gab. Sie las sich wie ein Beleg und war eine Meinung.

**Learning**

> **Ein Verweis auf eine Messung ist keine Messung.** Wer „belegt in 12_TESTING.md" schreibt, bevor
> dort etwas steht, hat den Beleg nicht erbracht, sondern versprochen. Die Reihenfolge muss
> umgekehrt sein: erst messen, dann begründen.

Und ein zweites, unbequemeres:

> **Je besser eine Begründung formuliert ist, desto weniger sagt ihre Überzeugungskraft über ihre
> Richtigkeit.** Drei sauber nummerierte Argumente fühlen sich an wie ein Beweis. Der Unterschied
> zwischen „gut begründet" und „richtig" ist genau die Messung – und sie kostete zwanzig Minuten.

**Was daraus geworden ist**

Der Umbau (ADR-021) ist besser als die ursprüngliche Fassung *und* besser als die Variante, die ich
abgelehnt hatte: Weil die Redundanz jetzt begründet werden musste, kam die Frage auf, wer sie
garantiert. Die Antwort ist ein zusammengesetzter Fremdschlüssel auf `projects(id, organizationId)`
– die Datenbank erzwingt die Übereinstimmung, statt dass jede künftige Schreibstelle daran denken
muss.

Ohne den Fehler wäre die Spalte einfach mitgeschrieben und gehofft worden.

**Nebenbei, zum vierten Mal:** Nach dem Wechsel auf einen anderen Branch war der erzeugte
Prisma-Client veraltet, und `npm run build` scheiterte an vier Fehlern, die mit der eigenen
Änderung nichts zu tun hatten. `npx prisma generate` ist die Antwort. Der Wiederholungstäter aus
Sprint 2, 3 und 5.

**Und noch ein kleiner:** Beim ersten Anlauf der Mutationsprobe wurden 12 von 12 Tests rot. Ursache
war nicht der entfernte Schutz, sondern ein Aufruf per `npx jest` statt über `npm run test:e2e` –
ohne `THROTTLE_LIMIT=0` scheitert schon die Registrierung am Rate Limiting. Ohne die vorher
aufgeschriebene Erwartung („7 rot, 5 grün") wäre das als „der Schutz wirkt sehr breit" durchgegangen.
Dieselbe Falle wie in Sprint 3 mit dem nicht laufenden Docker-Daemon.

---

## 2026-10-14 – Zum zweiten Mal den Messkanal für das Ergebnis gehalten

**Was passiert ist**

Nach dem Einbau der Kapitelübergänge wurde das erzeugte PDF geprüft. Die Übergänge standen drin,
aber die deutschen Anführungszeichen erschienen als `�`:

```
Weiter mit �Architektur�. Zuerst das Gesamtbild: …
```

Ein Zählen ergab: **0 Ersatzzeichen im Bestand, aber welche in den neuen Sätzen.** Das sah nach
einem echten Zeichenfehler aus – falsch kodierte Anführungszeichen in frisch erzeugtem Text.

**Ursache**

Keiner. Die Zeichen waren korrekt. Was sie zerstörte, war die Ausgabe auf die Konsole: Git Bash
unter Windows kann `U+201E` nicht darstellen und ersetzt es bei der Ausgabe.

Der Beleg war, die Zeichen **nicht mehr zu drucken**, sondern ihre Codepunkte zu prüfen:

```
U+201E enthalten: True
U+FFFD enthalten: False
```

Dass die erste Zählung *0 im Bestand* ergab, war ebenfalls richtig und hat trotzdem in die Irre
geführt: Sie zählte `U+FFFD` im String – also nichts. Gesehen wurde das `�` erst beim **Drucken**,
und die beiden Beobachtungen wurden für dieselbe gehalten.

**Learning**

> **Wer durch einen Kanal misst, misst den Kanal mit.** Eine Konsole, die Zeichen ersetzt, ist für
> eine Aussage über Zeichen das falsche Werkzeug – so wie eine Messung mitten in einer
> Übergangsanimation keine Aussage über den Endzustand ist.

Das ist der **zweite** Fall derselben Sorte. Der erste steht in `18_FRONTEND.md` unter *Ein Wort zum
Messen im Browser*: Dort zeigte `getComputedStyle` eine Deckkraft von 0 an einem gerade fokussierten
Knopf – abgelesen 150 Millisekunden zu früh.

Beide Male war die Regel dieselbe und beide Male fiel sie erst beim zweiten Hinsehen auf:

> **Bevor man einen Fehler meldet, prüft man das Messgerät.** Und man prüft ihn auf dem Weg, der am
> wenigsten dazwischen liegt – Codepunkte statt Bildschirmausgabe, DOM-Abfrage statt Screenshot.

---

## 2026-12-09 – Typfehler, die niemand gesehen hat, weil niemand nach ihnen gefragt hat

**Was passiert ist.** Beim Bau des LLM-Clients lief zum ersten Mal `tsc` über das **ganze**
Backend statt nur über den Build. Es meldete Fehler an drei Stellen, die alle schon länger bestanden:

- `scripts/messung-dashboard.ts`: Beim Anlegen der Aufgaben fehlte `organizationId`. Seit ADR-021
  trägt jede Aufgabe ihren Mandanten selbst – das Messskript wurde dabei vergessen und war seitdem
  nicht mehr lauffähig.
- `auth.service.spec.ts` und `refresh-token.service.spec.ts`: Zwei Tests fingen den erwarteten Fehler
  mit `.catch((e: Error) => e)` ab und verglichen danach `.message`.
- `webhooks.e2e-spec.ts`: Ein Testhelfer gab `Record<string, unknown>` in eine JSON-Spalte.

**Warum es niemand bemerkt hat.** Jede Prüfung war grün, und keine war zuständig:

- Der Build (`tsconfig.build.json`) lässt Tests und `scripts/` bewusst aus.
- Jest übersetzt die Tests, **ohne** ihre Typen zu prüfen – die fehlerhaften Tests liefen grün.
- ESLint prüft Stil und einige Regeln, aber keine Typzuweisungen.
- Das Skript wird nur von Hand gestartet, und seit ADR-021 hatte es niemand gestartet.

**Der Typfehler in den Tests war kein Formalismus.** `.catch((e: Error) => e)` liefert „Fehler
*oder* Erfolgswert“. Läuft der Aufruf versehentlich durch, ist `.message` auf beiden Seiten
`undefined`, und `expect(undefined).toBe(undefined)` ist grün. Im Auth-Test hätte die zweite Zeile
das noch abgefangen, weil sie den Wortlaut prüft. Im Refresh-Test gab es nur den Vergleich – dort
hätte der Test nichts mehr bewacht. Der Compiler hatte also recht, nur hatte ihn niemand gefragt.

**Das Learning.**

> **Eine Prüfung, die nicht läuft, ist keine Prüfung – auch dann nicht, wenn das Werkzeug dafür
> schon im Projekt liegt.** `tsc` war die ganze Zeit installiert. Es wurde nur nie über die Dateien
> geschickt, in denen die Fehler lagen.

Das ist dieselbe Familie wie *die Anwendung wird gestartet, nicht nur getestet* (Sprint 2) und
*ein Bauergebnis, das nie ausgeführt wird, ist ungetestet* (Sprint 6.1): Geprüft war, was die
Pipeline zufällig anfasste – nicht, was im Repository liegt.

**Was sich geändert hat.**

- `npm run typecheck` (`tsc --noEmit -p tsconfig.json`) prüft alle Dateien und ist ein eigener
  Schritt in der CI, direkt nach dem Lint.
- Die beiden Auth-Tests benutzen `fehlerVon()`: Die Hilfsfunktion lässt den Test scheitern, wenn
  kein Fehler kommt. Mutationsprobe: Ersetzt man den Aufruf durch ein erfolgreiches Promise, wird
  genau dieser eine Test rot – mit der Meldung der Hilfsfunktion.
- Das Messskript setzt `organizationId` und wurde einmal gestartet: wieder 42 gegen 4 Abfragen,
  Ergebnisse identisch.

## 2026-12-10 – Ein Vorschlag, der sich zweimal anlegen ließ

**Was passiert ist.** Beim ersten Ausprobieren des Board-Assistenten in Produktion hat Murat einen
Vorschlag übernommen und angelegt. Die Karte bot danach weiter „Übernehmen“ an, ein zweiter Klick
legte dieselbe Aufgabe noch einmal an. Auf dem Board stand „Testaufgabe Datum“ zweimal.

**Warum die Tests es nicht bemerkt haben.** Die Tests aus Scheibe 4b prüften jeden Schritt für sich:
Die Karte reicht eine Vorlage nach oben, der Dialog öffnet vorausgefüllt, „Anlegen“ schickt den
Aufruf. Alle grün, alle richtig. Was keiner prüfte, war der Zustand **danach** – und den gab es auch
im Code nicht: Der Dialog meldete der Seite nur „geschlossen“, nie „angelegt“. Die Karte konnte von
einem erfolgreichen Anlegen gar nichts wissen.

**Das Learning.**

> **Ein Ablauf ist erst getestet, wenn auch der Zustand nach dem letzten Schritt geprüft ist.**
> Bei einer Aktion, die etwas Bleibendes erzeugt, gehört dazu die Frage: Was bietet die Oberfläche
> danach noch an – und darf man es ein zweites Mal tun?

Gefunden hat es kein Test, sondern ein Mensch, der das Produkt benutzt hat – zehn Minuten nach dem
Einschalten. Das ist dieselbe Lehre wie aus Sprint 2 (*die Anwendung wird gestartet, nicht nur
getestet*), nur eine Ebene höher: nicht starten, sondern **benutzen**.

**Was sich geändert hat.** Der Dialog meldet ein erfolgreiches Anlegen über `beimAngelegt`, und nur
dann. Die Karte zeigt „Angelegt ✓“ statt des Knopfes und bleibt stehen, damit der Antworttext
darüber weiter zu den Karten passt. Acht neue Tests, darunter die beiden Gegenfälle: Abbrechen und ein
gescheitertes Anlegen markieren nichts. Mutationsproben in `12_TESTING.md`.

## 2026-12-10 – Eine Grenze, die nach neun Fragen zu war, und eine 3, die der Kommentar nicht kannte

**Was passiert ist.** Eine Stunde nach dem Einschalten des Board-Assistenten antwortete er Murats
eigener Organisation: „Kontingent für diesen Monat aufgebraucht". Neun Fragen, weniger als ein Cent.
Die Grenze von 50.000 Tokens je Organisation stammte aus ADR-022 – und war dort ausdrücklich als
Schätzung markiert. Die Messung ergab rund 6.000 Tokens je Frage.

Beim Anheben der Grenzen fiel ein zweiter Fehler auf: Im Frontend stand über dem Demo-Hinweis der
Kommentar „die ZAHL kommt vom Server, der Satz von hier" – und im Satz darunter eine feste **3**. Mit
10 Demo-Fragen hätte der Zähler „noch 0 von 10" gezeigt und der Hinweis „auf 3 Fragen begrenzt".

**Warum es niemand bemerkt hat.** Die Grenze war richtig gebaut und richtig getestet – getestet
wurde, *dass* sie greift, nicht *wann*. Ob 50.000 Tokens viel oder wenig sind, kann kein Test sagen;
das sagt nur eine echte Frage. Die feste 3 fiel nicht auf, weil sie zufällig gleich der Vorgabe war:
Ein Test mit `gesamt: 3` und dem Text „3 Fragen" ist grün, egal woher die 3 kommt.

**Das Learning.**

> **Eine geschätzte Grenze ist eine Vermutung mit Wirkung.** Die Messung gehört direkt hinter das
> Einschalten, nicht irgendwann.
>
> **Ein Testwert, der gleich der Vorgabe ist, prüft nicht, woher der Wert kommt.** Der neue Test
> benutzt `gesamt: 7` – weder die alte noch die neue Vorgabe.

**Was sich geändert hat.** Neue Vorgaben aus der Messung (ADR-023), der Demo-Satz nimmt die Zahl vom
Server, und beide E2E-Suiten lesen die Grenzen aus der Konfiguration.

## 2026-12-10 – Eine Antwort, die ihrer eigenen Karte widersprach, und ein Log, das nichts sagen durfte

**Was passiert ist.** „Leg an: Einladung erneut senden, für Murat, bis 20.12.“ ergab in Produktion
dreimal hintereinander zwei gleiche Karten ohne Datum. Die Antwort darüber behauptete einmal das
Datum, später entschuldigte sie sich für einen „Fehler“. „bis morgen“ funktionierte.

**Warum es sich nicht einordnen ließ.** Zwei Entscheidungen, jede für sich richtig, griffen
ineinander:
- Das Werkzeug meldete dem Modell nur „angezeigt“. Was auf der Karte stand, wusste es nicht – es
  berichtete seine eigene Eingabe.
- Ins Log kommen bewusst keine Fragen und keine Werkzeugergebnisse (ADR-022, Punkt 8). Die Logzeile
  nannte nur die Namen der Werkzeuge. Ob das Modell kein Datum geschickt hatte, eines aus dem
  falschen Jahr oder eines im falschen Format, war damit **von außen nicht zu unterscheiden**.

**Das Learning.**

> **Ein Log ohne Inhalte muss trotzdem genug sagen, um einen Fehler einzuordnen.** Datenschutz und
> Diagnose sind kein Widerspruch, wenn das Log Kennungen statt Werte enthält: *was* passiert ist,
> nicht *worum* es ging.
>
> **Ein Werkzeug gibt dem Modell das Ergebnis zurück, nicht eine Quittung über den Auftrag.** Sonst
> fasst das Modell zusammen, was es gemeint hat.

**Was sich geändert hat.** Kennungen je Werkzeugaufruf im Log, `angezeigt` im Werkzeugergebnis,
gleicher Titel ersetzt.

**Die Ursache** fand sich noch am selben Tag, nicht im Log, sondern durch zwei Fragen mit
vertauschter Satzstellung: Name vor Datum ⇒ kein Datum. Im strikten Modus waren beide Felder
optional; das Modell schreibt in Schema-Reihenfolge und überspringt ein optionales Feld, an das es
nicht mehr zurückkommt (beobachtet, nicht dokumentiert). Jetzt ist jedes Feld Pflicht und darf
`null` sein.

> **Eine Vermutung ist billiger zu prüfen als zu belegen.** Zwei gezielte Fragen mit vertauschter
> Satzstellung haben entschieden, was ohne sie eine Diskussion über Log-Kennungen geworden wäre.

## 2026-12-10 – Ein Zeitzonen-Test, der in der CI anders gerechnet hätte als hier

**Was passiert ist.** Der Test für `aufTagVerschoben` sollte die Zeitumstellung erzwingen und setzte
dafür in `beforeAll` die Zone auf `Europe/Berlin`. Die Termine standen aber als **Konstanten** im
`describe`-Block: `const termin = new Date(2026, 9, 24, 14, 0)`. Lokal grün – der Rechner steht
ohnehin in Berlin.

**Warum es falsch war.** `new Date(jahr, monat, …)` wird in der Zone ausgewertet, die gilt, **wenn die
Zeile läuft**. Konstanten im `describe` laufen beim Einlesen der Datei, also **vor** `beforeAll`. In
der CI (UTC) wäre der Termin 14:00 UTC gewesen, nach dem Umschalten also 16:00 Berliner Zeit – und
„behält 14:00“ wäre rot geworden, ohne dass der Code einen Fehler hat.

**Wie es auffiel.** Beim Durchlesen vor dem Commit, nicht durch die CI. Bestätigt durch Läufe unter
`TZ=UTC`, `Europe/Berlin` und `America/New_York`; seitdem sind die Daten Funktionen.

Ein zweiter Fehlversuch derselben Scheibe: Der Komponententest wartete auf die Ansage „Abgabe
aufgenommen.“. In jsdom ist jede Zelle 0 × 0 Pixel groß, der Termin liegt sofort „über“ einer davon,
und dnd-kit ersetzt die Ansage im selben Augenblick durch „Über Montag, …“. Der Test prüft jetzt den
sichtbaren Zustand (blasse Kachel).

**Das Learning.**

> **Wer in einem Test die Umgebung umstellt, muss wissen, welche Zeilen davor laufen.** Ein Test, der
> nur in der Zeitzone des Entwicklers grün ist, prüft den Entwickler, nicht den Code.

## 2026-12-10 – „So wie die ganze Oberfläche“ – eine Begründung, die nicht stimmte

**Was passiert ist.** In PR 79 bekam der Prompt des Board-Assistenten die Regel „Sprich den Nutzer
mit ‚du‘ an, nie mit ‚Sie‘ – so wie die ganze Oberfläche.“ Die Regel war richtig, der Nachsatz
falsch: Die Oberfläche **siezte**. Gezählt beim Bau von K.4: 15 Texte mit „Sie“ im Frontend, dazu 4
Fehlermeldungen des Backends, die unverändert angezeigt werden – gegen 2 Stellen mit „du“.

**Warum es durchrutschte.** Der Nachsatz stammte aus der Erinnerung an einzelne Texte („Frag dein
Board“), nicht aus einer Suche. Er klang plausibel, und kein Test prüft eine Begründung.

**Was sich geändert hat.** Alles auf du – die Entscheidung von Murat, weil es zu einem
Entwicklerwerkzeug passt. Der Nachsatz im Prompt stimmt damit jetzt. Die Regel „nutzersichtbare
Texte duzen“ steht neben der Umlaut-Regel in der Arbeitsanweisung.

**Das Learning.**

> **Eine Begründung ist auch eine Behauptung.** „So wie überall“ lässt sich mit einer Suche prüfen –
> und eine Suche kostet weniger als der Satz, der sie ersetzt. Dieselbe Lehre wie bei der Messung in
> K.1: Je selbstverständlicher ein Satz klingt, desto seltener wird er nachgesehen.

## 2026-12-24 – Ein Health-Check, der die Datenbank nie schlafen ließ

**Was passiert ist.** Seit dem 17.12.2026, 20:12 UTC, wies Neon jede Abfrage ab: „exceeded the quota“.
`/health` antwortete eine Woche lang mit `503`, der Container stand auf `unhealthy`. Aufgefallen ist es
erst am 24.12., zufällig, bei Arbeiten für ein anderes Projekt auf demselben Server.

**Die wahrscheinliche Ursache.** Der `HEALTHCHECK` im Image rief alle 30 Sekunden `/health` auf, und der
schickt jedes Mal ein `SELECT 1`. Neon legt die Datenbank nur schlafen, wenn minutenlang nichts kommt.
So lief sie rund um die Uhr. Das passt zum Zeitpunkt des Ausfalls, ist aber nicht an den
Verbrauchszahlen von Neon nachgeprüft.

**Was sich geändert hat.** Docker fragt jetzt `/health/live`, ohne Datenbank. Ein Test sichert ab, dass
dieser Endpoint die Datenbank nicht anfasst. Weiter offen: Niemand wird benachrichtigt, wenn `/health`
rot ist. Eine Überwachung von außen darf nicht im Minutentakt `/health` abfragen, sonst entsteht
dasselbe Problem neu.

**Das Learning.**

> **Ein Check, den niemand liest, kostet nur.** Der Container wusste eine Woche lang, dass etwas nicht
> stimmt, und hat es niemandem gesagt – aber jede seiner Fragen hielt die Datenbank wach.
