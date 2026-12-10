# Roadmap

**Stand:** 06.08.2026 · **Zeitbudget:** Vollzeit (30–40 h/Woche) · **Arbeitsweise:** vertikale Slices

Jeder Sprint liefert ein Feature komplett durch alle Schichten – Datenbank, Backend, API, Frontend, Tests –
statt eine Schicht nach der anderen. Ein Sprint gilt erst als fertig, wenn seine Definition of Done
vollständig erfüllt ist. Kein „mache ich später fertig".

---

## Sprint 0 – Fundament (Walking Skeleton)
**06.08. – 12.08.2026**

Eine hauchdünne Scheibe durch alle Schichten, die von Tag 1 läuft: Next.js → NestJS → Prisma →
Postgres im Container, dazu Tests und eine grüne CI-Pipeline.

**Definition of Done**
- [x] Git-Repository initialisiert, Branch-Strategie und Commit-Konvention dokumentiert
- [x] `docker compose up` startet PostgreSQL mit persistentem Volume
- [x] NestJS läuft, `/health` prüft die echte DB-Verbindung
- [x] Prisma-Schema angelegt, erste Migration ausgeführt
- [x] Next.js zeigt einen Wert an, der nachweislich aus Postgres kommt
- [x] ESLint, Prettier, Husky + lint-staged aktiv
- [x] GitHub Actions: Lint, Test und Build laufen grün (mit Postgres-Service-Container)
- [x] ADR-001 bis ADR-006 in `16_DECISIONS.md` geschrieben
- [x] Branch-Schutz auf `main`: Pflicht-Checks, kein Force-Push

**Abgeschlossen am 09.08.2026.** Pipeline im ersten Durchlauf grün (1 min 1 s).

---

## Sprint 1 – Authentifizierung & RBAC
**13.08. – 21.08.2026**

Registrierung, Login, Passwort-Hashing mit argon2, JWT mit Access-/Refresh-Token-Rotation,
Guards, geschützte Routen im Frontend.

**Kernthemen:** Warum niemals Klartext-Passwörter · JWT vs. Session-Cookies · warum Refresh-Token
rotieren · wo ein Token im Browser sicher liegt · Guards als NestJS-Pendant zu Spring Security Filtern.

**Parallel (nicht an den Schluss schieben):** GitHub-Profil aufräumen – Bio, Profil-README,
gepinnte Repos. LinkedIn aktualisieren.

**Abgeschlossen am 11.08.2026**, in sechs Scheiben plus einer nachgezogenen für Frontend-Tests:

- [x] Registrierung mit argon2id
- [x] Login mit JWT, Schutz gegen Timing-Angriffe
- [x] Refresh-Token mit Rotation und Wiederverwendungs-Erkennung
- [x] Globaler Guard (secure by default), `GET /auth/me`
- [x] Anmelde- und Registrierungsformular, geschütztes Dashboard
- [x] Frontend-Tests (Vitest), nachgezogen statt aufgeschoben
- [x] Rate Limiting, Security-Header, einheitliche Fehlerantworten

**155 Tests** (83 Backend-Unit, 48 Backend-E2E, 26 Frontend), alle in der CI.

---

## Sprint 2 – Organisationen, Teams & Multi-Tenancy
**24.08. – 01.09.2026**

Nutzer gehören zu Organisationen, Rollen pro Organisation (Owner / Admin / Member),
Einladungs-Flow. Jede Datenabfrage wird auf die aktive Organisation eingeschränkt.

**Kernthemen:** Mandantentrennung · Autorisierung auf Datenebene statt nur auf Endpoint-Ebene ·
Join-Tabellen mit zusätzlichen Attributen · warum „vergessener Tenant-Filter" die häufigste
kritische Sicherheitslücke in B2B-SaaS ist.

**Abgeschlossen am 11.08.2026** – zwei Wochen vor Plan, in zehn Scheiben:

- [x] Datenmodell: `Organization`, `Membership`, Rollen-Enum (ADR-008: Mandant als Pfad-Parameter)
- [x] Organisation anlegen und auflisten – erste Transaktion
- [x] `MitgliedschaftsGuard` und `@Rollen()` – **erster 403**, erster 404 durch Mandantenfilter
- [x] Mitgliederverwaltung mit Schutz der letzten `OWNER`-Mitgliedschaft (Zeilensperre)
- [x] Einladungen mit gehashten Token, an eine Adresse gebunden
- [x] Frontend: Liste, Anlegen, aktive Organisation
- [x] Frontend: Detailseite mit Mitgliederverwaltung
- [x] Frontend: Einladungen aussprechen und einlösen, Open-Redirect-Schutz
- [x] Politur: Umlaute in nutzersichtbaren Meldungen, Umbenennen
- [x] Zwischendurch behoben: doppelte Token-Erneuerung aus Sprint 1 (Single Flight)

**284 Tests** (98 Backend-Unit, 105 Backend-E2E, 81 Frontend), CI grün.

Drei Fehler wurden protokolliert – der veraltete Prisma-Client, ein Nebenläufigkeitstest, der nichts
bewachte, und die doppelte Token-Erneuerung. Der letzte stammte aus Sprint 1 und wurde erst
sichtbar, als die Anwendung tatsächlich gestartet wurde.

---

## Sprint 3 – Projekte, Tasks & Kanban-Board
**02.09. – 15.09.2026**

Der größte Sprint. Projekte innerhalb einer Organisation, Tasks mit Status und Reihenfolge,
Kanban-Board mit Drag & Drop und persistierter Sortierung.

**Abgeschlossen am 13.08.2026** – erneut vor Plan, in sieben Scheiben. **429 Tests**
(136 Backend-Unit, 155 Backend-E2E, 138 Frontend), CI grün.

Zwei ADRs entstanden: **ADR-009** (Fractional Indexing auf `numeric`) und **ADR-010**
(optimistisch beim Board, pessimistisch bei der Eigentümerregel).

Vier Fehler wurden protokolliert – der veraltete Prisma-Client als Wiederholungstäter, die
gerundete Decimal-Rechnung, eine Mutationsprobe mit kaputter Testumgebung und zwei E2E-Suiten, die
sich gegenseitig die Testdaten gelöscht haben. Der teuerste davon (`decimal.js` rundet ab 20
Stellen) wurde von einem **Grenzfalltest** gefunden, nicht vom Erfolgspfad.

**Kernthemen:** Sortier-Strategien (Integer-Positionen neu schreiben vs. fractional indexing) ·
Transaktionen · Race Conditions bei gleichzeitigem Verschieben · optimistische Updates im Frontend
mit Rollback bei Fehlern.

**Definition of Done** – die Scheiben, jede einzeln mergebar:

- [x] 3.1 Datenmodell: `Project`, `Task`, `TaskStatus`, `position`, `version` (12.08.2026)
- [x] 3.2 Projekte CRUD im Backend, mit negativen Tests (fremde Organisation ⇒ 404) (12.08.2026)
- [x] 3.3 Tasks CRUD, Zuweisung nur an Mitglieder derselben Organisation (13.08.2026)
- [x] 3.4 `PATCH …/tasks/:id/move` – Sortierlogik, 409 bei Versionskonflikt, Mutationsprobe (13.08.2026)
- [x] 3.5 Frontend: Projektliste und Projektdetail (13.08.2026)
- [x] 3.6 Frontend: Board mit dnd-kit, optimistisches Update mit Rollback (13.08.2026)
- [x] 3.7 Politur, Interviewfragen, Handbuch (13.08.2026)

**Entschieden in 3.1:**

- Sortierung per **fractional indexing** auf `numeric(65,30)` – ein `UPDATE` pro Verschiebung
  statt N. Begründung und Vergleichstabelle in `08_DATABASE.md`.
- Nebenläufigkeit **optimistisch** (Versionsspalte, 409), nicht pessimistisch wie in Sprint 2.
- Der Mandant wird über die Beziehung `project.organizationId` gefiltert, **nicht** auf `tasks`
  dupliziert – keine zweite Wahrheit im Mandantenfilter.

**Parallel:** GitHub-Profil – Bio geschärft, Bootcamp-Repos entpinnen. Nicht wieder verschieben.

---

## Sprint 4 – Dashboard & Aktivitäts-Feed
**16.09. – 22.09.2026**

Aggregierte Kennzahlen pro Organisation, chronologischer Aktivitäts-Feed.

**Abgeschlossen am 14.08.2026** – in sieben Scheiben. **494 Tests** (156 Backend-Unit,
176 Backend-E2E, 162 Frontend), CI grün.

Zwei ADRs entstanden: **ADR-011** (eigene Tabelle statt Ableitung, ausdrücklich *kein* Event
Sourcing) und **ADR-012** (Protokoll in der Transaktion statt im Event-Listener).

Der Sprint hat vor allem **Nachweise** hinterlassen statt Behauptungen: die N+1-Messung
(202 ⇒ 4 Abfragen bei 100 Projekten), die Ausführungspläne beider Feed-Pfade mit Gegenprobe, und
zwei Mutationsproben – von denen eine **gar nichts rot machte** und damit einen Test überführte,
der nur wie eine Prüfung aussah.

**Kernthemen:** N+1-Queries erkennen und beheben · Indizes · `EXPLAIN ANALYZE` lesen ·
Paginierung (Offset vs. Cursor) · Domain Events.

Kein großer Feature-Sprint, sondern ein **Datenmodell- und Performance-Sprint in
Feature-Verkleidung**. Genau darüber wird im Gespräch am liebsten gesprochen, weil „keine
N+1-Queries" fast jeder behauptet und fast niemand belegen kann.

**Entschieden vor 4.1** (ADR-011, ADR-012):

- Der Feed hat eine **eigene Tabelle** `activities`, er wird nicht aus `updatedAt` abgeleitet.
  Ein überschriebener Zeitstempel weiß nicht, *was* sich geändert hat und *wer* es getan hat.
- Einträge entstehen **inline in derselben Transaktion** wie die Änderung, nicht über
  `EventEmitter2`. Ein Feed, der Dinge behauptet, die zurückgerollt wurden, ist kaputt – und
  diese Garantie gibt es nur innerhalb der Transaktion. Der Preis ist Kopplung, und er wird in
  ADR-012 ausdrücklich bezahlt statt versteckt.
- Der Feed ist **zusätzlich nach Projekt filterbar**. Das kostet einen zweiten Index, einen
  zweiten Abfragepfad und einen eigenen negativen Test (fremdes Projekt *innerhalb* der eigenen
  Organisation ⇒ 404).

**Definition of Done** – die Scheiben, jede einzeln mergebar:

- [x] 4.1 Datenmodell `activities`, Migration, zwei Indizes, ADR-011 (14.08.2026)
- [x] 4.2 Aktivitäten schreiben: Projekte und Tasks protokollieren in ihrer Transaktion, ADR-012 (14.08.2026)
- [x] 4.3 `GET …/activity` mit Cursor-Paginierung, negative Tests, Cursor gegen Manipulation (14.08.2026)
- [x] 4.4 `GET …/dashboard/stats` – zuerst naiv, N+1 im Query-Log belegt, dann `groupBy` (14.08.2026)
- [x] 4.5 Frontend: Kennzahlen auf dem Dashboard (14.08.2026)
- [x] 4.6 Frontend: Feed mit „Mehr laden" (14.08.2026)
- [x] 4.7 `EXPLAIN ANALYZE` für beide Feed-Pfade protokolliert, Politur, Interviewfragen, Handbuch (14.08.2026)

**Der Nachweis, nicht die Behauptung.** In 4.4 wird die Kennzahlen-Abfrage **absichtlich zuerst
mit der N+1-Schleife** gebaut, das Prisma-Query-Log eingeschaltet und die Anzahl der Abfragen
notiert. Erst danach wird umgebaut. Beide Zahlen kommen in `12_TESTING.md` – „vorher 47 Abfragen,
nachher 2" ist belastbar, die Behauptung allein nicht.

> **Ab hier ist das Projekt vorzeigbar.** Alles danach steigert die Qualität, ist aber
> keine Voraussetzung mehr für ein Bewerbungsgespräch.

---

## Sprint 5 – GitHub-Integration
**23.09. – 01.10.2026** · vorgezogen auf den **16.08.2026**

Eine echte Integration statt vier angedeuteter: GitHub-Webhooks empfangen, verifizieren und
in den Aktivitäts-Feed einspeisen.

**Kernthemen:** Webhook-Signaturprüfung (HMAC) · Idempotenz bei mehrfach zugestellten Events ·
Retry-Verhalten · asynchrone Verarbeitung · Secrets sicher speichern.

Der erste Sprint, in dem **fremder Code unseren Server aufruft**. Alles bisher Gebaute lief in eine
Richtung: Unser Frontend fragt, unser Backend antwortet, und wer fragen darf, klärt ein Token. Hier
ruft GitHub an – ohne Konto, ohne Sitzung, ohne unseren Guard. Die Anfrage weist sich mit einer
Signatur aus, nicht mit einer Identität. Das ist der eigentliche Lehrinhalt.

**Entschieden vor 5.1** (ADR-013, ADR-014, ADR-015):

- **Repository-Webhook je Projekt**, keine GitHub App. Der Installationsablauf einer App bräuchte
  eine öffentlich erreichbare URL, die es vor Sprint 6 nicht gibt – und die Lehrinhalte sind bei
  beiden Wegen identisch.
- Das Geheimnis wird **verschlüsselt** abgelegt, nicht gehasht. Ein HMAC muss *nachgerechnet*
  werden, und dafür braucht man den Klartext. Damit lautet die Regel schärfer als bisher:
  **Wiedererkennen ⇒ hashen, nachrechnen ⇒ verschlüsseln.**
- Der Endpoint **quittiert und verarbeitet danach**. Signatur prüfen, Zustellung wegschreiben,
  `202`. Das ist die **Inbox**, nicht die Outbox – Sprint 5 empfängt nur.

**Zwei Dinge, die aus dem Bestand nachgezogen werden müssen:**

1. **`Activity` braucht eine Herkunft.** `actorId` ist heute genau dann `NULL`, wenn ein Konto
   gelöscht wurde – das Frontend schreibt dafür „Ein entferntes Mitglied". Ein GitHub-Ereignis hat
   ebenfalls keinen DevBoard-Nutzer. Ohne unterscheidendes Feld behauptet der Feed also, ein
   ausgetretener Kollege habe gepusht. Es braucht `Activity.source` (`APP` | `GITHUB`) und den
   GitHub-Anmeldenamen im `payload`.
2. **Der Feed muss unbekannte Typen ertragen** – tut er bereits. `ereignisSatz` fällt auf einen
   allgemeinen Satz zurück, `payload` wird als `unknown` gelesen. Die Entscheidung aus Sprint 4
   zahlt hier zum ersten Mal ein und wird durch einen Test festgehalten, statt vorausgesetzt.

**Definition of Done** – die Scheiben, jede einzeln mergebar:

- [x] 5.1 Datenmodell: `RepositoryConnection`, `WebhookDelivery`, `Activity.source`, neue
      Ereignistypen, Migration, `UNIQUE` auf `deliveryId` (16.08.2026)
- [x] 5.2 Repository verbinden und trennen – Endpoints, Geheimnis erzeugen und verschlüsseln,
      **einmalige** Klartextanzeige, negative Tests (fremde Organisation ⇒ 404, `MEMBER` ⇒ 403)
      (16.08.2026)
- [x] 5.3 `POST /webhooks/github/:connectionId` – Rohrumpf, Signaturprüfung mit `timingSafeEqual`,
      `ping`, Zustellung wegschreiben, `202`. Mutationsprobe: Prüfung entfernt, genau die vier
      vorhergesagten Tests wurden rot (16.08.2026)
- [x] 5.4 Idempotenz **nachweisen**: deterministischer Test auf den Constraint, nebenläufiger Test
      am Dienst, Mutationsprobe gegen die naive Fassung – die bei fünf gleichzeitigen Anfragen
      **nichts** rot machte und den Test als Nebenläufigkeitstest überführt hat (16.08.2026)
      *Der Code dafür ist bereits in 5.3 entstanden* – das Abfangen der Constraint-Verletzung ließ
      sich nicht sinnvoll herauslassen, ohne einen 500er bei jeder Wiederholung stehen zu lassen.
      Diese Scheibe ist deshalb der Beweis, nicht die Umsetzung. Ehrlicher, als den Schnitt
      nachträglich so zu erzählen, als hätte er gepasst.
- [x] 5.5 Verarbeitung: `push` und `pull_request` in Feed-Einträge übersetzen, Zustand je Zeile,
      gescheiterte Zustellungen wiederholbar. Dabei einen echten Entwurfsfehler gefunden –
      dieselbe Zustellung wurde zweimal verarbeitet (16.08.2026)
- [x] 5.6 Frontend: Repository auf der Projektseite verbinden, GitHub-Ereignisse im Feed mit
      eigener Herkunftskennzeichnung (16.08.2026)
- [x] 5.7 `10_SECURITY.md`, Aufbewahrungsfrist für `webhook_deliveries`, Interviewfragen, Handbuch
      (16.08.2026)

**Abgeschlossen am 16.08.2026** – in sieben Scheiben, plus einer außerplanmäßigen: der App-Hülle
mit Seitenleiste, die aus dem Backlog vorgezogen wurde. **642 Tests** (220 Backend-Unit,
221 Backend-E2E, 201 Frontend), CI grün.

Drei ADRs entstanden: **ADR-013** (Repository-Webhook statt GitHub App), **ADR-014** (Geheimnis
verschlüsselt statt gehasht) und **ADR-015** (Zustellung annehmen und quittieren – die Inbox, nicht
die Outbox).

Der Sprint hat **drei Fehler protokolliert**, und alle drei waren lehrreicher als das Feature:

1. Ein Nebenläufigkeitstest, der eine kaputte Umsetzung durchwinkte – und dessen Nachfolger dann in
   der CI an `ECONNRESET` scheiterte, also aus einem Grund, der mit seiner Aussage nichts zu tun
   hatte.
2. Dieselbe Zustellung wurde zweimal verarbeitet, weil zwei Durchläufe dieselbe offene Zeile lasen.
   Die Idempotenz aus 5.4 half nicht: Sie schützt gegen doppelte *Zustellungen*, nicht gegen
   doppelte *Verarbeitung*.
3. Die Projektliste in der neuen Seitenleiste fiel auf 68 Pixel zusammen – von 201 grünen Tests
   nicht bemerkt, im Browser sofort sichtbar.

> **Was bleibt:** Die Regel „die Bedingung gehört ins `WHERE`, nicht in ein `if` davor" steht jetzt
> an fünf Stellen im Projekt. Und die Lehre aus Sprint 2 hat eine neue Ausprägung bekommen: Die
> Anwendung wird gestartet, nicht nur getestet – bei Layout gilt das doppelt.

**Nicht gebaut, ausdrücklich:** eine Rückmeldung an GitHub. Sie wäre das, was das
**Outbox**-Muster erst verdient. Bis dahin ist die Inbox die richtige Antwort.

**Die Mutationsprobe ist in 5.3 nicht optional.** Eine Signaturprüfung ist der einzige Schutz eines
öffentlichen Endpoints – und der Erfolgspfad ist auch dann grün, wenn sie gar nichts prüft. Dieselbe
Lehre wie beim Mandantenfilter in Sprint 2, mit dem Unterschied, dass hier das ganze Internet
zusehen darf.

**Ausdrücklich nicht in diesem Sprint:** eine Rückmeldung an GitHub (Kommentar am Pull Request,
wenn eine Aufgabe auf „Erledigt" wandert). Sie wäre das, was das **Outbox**-Muster erst verdient –
und damit ein eigener Baustein, kein Anhängsel. Falls am Ende Zeit bleibt, ist sie der beste
Kandidat dafür.

---

## Sprint 6 – Deployment & Staging
**02.10. – 08.10.2026** · vorgezogen auf den **16.08.2026**

DevBoard geht online. Multi-Stage-Dockerfile, Reverse Proxy mit TLS, Staging neben Produktion,
automatisches Deployment aus GitHub Actions.

**Kernthemen:** Warum Staging existiert (siehe `17_MISTAKES_AND_LESSONS.md`) · Build- vs.
Laufzeit-Umgebungsvariablen · Zero-Downtime-Deployment · Rollback-Strategie · Backups.

**Abweichung vom ursprünglichen Plan (ADR-016).** Geplant war „alles auf dem eigenen
Hetzner-Server". Gebaut wird stattdessen dreigeteilt – aufgeteilt nach **Schadenshöhe**, nicht nach
Bequemlichkeit:

```
Browser
   │
   ├──→ Vercel .......... Next.js          (Ausfall kostet eine Neubereitstellung)
   │
   └──→ Hetzner ......... NestJS im Container  ← hier liegt der Lerninhalt
              │
              └──→ Neon .. PostgreSQL       (Datenverlust ist nicht reparierbar)
```

Ein abgestürztes Backend startet neu, eine verlorene Datenbank ist weg. Selbst betriebene Backups
sind erst dann Backups, wenn sie einmal zurückgespielt wurden – deshalb liegt das unwiederbringliche
Risiko bei einem Anbieter, der davon lebt.

**Voraussetzungen, die nicht im Repository entstehen:** ein Hetzner-Server (CX22) mit hinterlegtem
SSH-Schlüssel und eine Domain. Beides blockiert ab 6.2.

**Definition of Done** – die Scheiben, jede einzeln mergebar:

- [x] 6.1 Produktions-Image fürs Backend: mehrstufiges Dockerfile, `.dockerignore`, Benutzer `node`,
      HEALTHCHECK. Größe gemessen statt geschätzt (743 MB → 390 MB). Nachgewiesen mit echtem
      Registrierungs- und Login-Durchlauf, nicht nur mit `/health`. Dabei zwei Fehler gefunden:
      `npm run start:prod` war seit Sprint 1 kaputt, und `--omit=optional` entfernt die native
      argon2-Binärdatei (16.08.2026)
- [x] 6.2 Server aufsetzen: SSH gehärtet (`sshd -T` als Nachweis, nicht `grep`), Firewall in zwei
      Schichten, Docker, Neon angebunden, Caddy mit automatischem TLS. Von außen geprüft: `200` mit
      gültigem Let's-Encrypt-Zertifikat, `308` von HTTP auf HTTPS, Port 3000 geschlossen. Zwei
      Funde: `sslmode=require` prüft weder Zertifikat noch Hostname, und ein doppelter
      `DATABASE_URL`-Eintrag ließ die Produktionsmigration still gegen `localhost` laufen
      (22.08.2026)
- [ ] 6.3 Staging als zweite Umgebung – eigene Subdomain, eigener Neon-Branch, getrennte Geheimnisse
- [x] 6.4 Deploy aus GitHub Actions: Image bauen, nach ghcr.io schieben, Migration gegen Neon, per
      SSH umschalten – und **von außen prüfen, bis `/health` mit `database: up` antwortet**. Der
      Job hängt über `needs` an beiden Test-Jobs; ein roter Test rollt nicht aus, weil der Job gar
      nicht erst startet. Getaggt wird mit der Commit-Kennung statt `latest`, damit 6.5 einen
      Rückweg hat (24.08.2026)
- [ ] 6.5 Zero-Downtime: `enableShutdownHooks()`, Health-Gate vor dem Umschalten, Rollback auf die
      vorige Fassung, Regeln für abwärtskompatible Migrationen (Expand/Contract)
- [ ] 6.6 Frontend auf Vercel, CORS auf die echte Domain, GitHub-Webhooks auf die öffentliche URL
      umstellen – erstmals ohne Tunnel
- [ ] 6.7 Backups prüfen (einmal zurückspielen, nicht nur einrichten), Uptime-Wächter,
      `11_DEVOPS.md`, `10_SECURITY.md`, Handbuch

**Nicht in diesem Sprint:** Coolify oder ein anderes selbst gehostetes PaaS. Es nähme genau den
Teil ab, der hier der Lerninhalt ist. Vermerkt im Backlog.

---

## Sprint 7 – Politur & Portfolio
**09.10. – 14.10.2026**

README mit Screenshots und Architekturdiagramm, Doku-Export als PDF, Aufräumen,
Interviewfragen aus `07_INTERVIEW_NOTES.md` durchgehen.

**Teilweise vorgezogen auf den 23./24.08.2026.** Grund: Sobald die Anwendung öffentlich erreichbar
war, war die erste Seite das Wichtigste am ganzen Projekt – und sie zeigte eine
Systemstatus-Anzeige. Gemessen am Ziel (ein Recruiter sieht die Arbeit) war das dringender als die
verbleibenden Betriebsscheiben 6.4, 6.5 und 6.7.

- [x] 7.1 Startseite: was die Anwendung kann, wie sie gebaut ist, woraus sie besteht. Statisch
      vorgerendert, der Live-Status wandert in die Fußzeile (23.08.2026)
- [x] 7.2 README mit Live-Adresse, Betriebsarchitektur und einem Abschnitt, was für einen echten
      Betrieb noch fehlt (23.08.2026)
- [x] 7.3 Demo-Zugang: `POST /auth/demo` legt je Besucher eine eigene, gefüllte Organisation an und
      meldet sofort darin an. Aufgeräumt wird ohne Zeitplaner beim nächsten Start (ADR-020).
      Mutationsprobe bestätigt, dass die `isDemo`-Bedingung bewacht ist (24.08.2026)
- [ ] 7.4 Screenshots im README – jetzt möglich, weil es eine Demo mit Daten gibt
- [ ] 7.5 Hinweisband in der Anwendung: „Demo-Umgebung, wird nach 24 Stunden gelöscht". Braucht
      `isDemo` im Token oder in `GET /auth/me`
- [ ] 7.6 Interviewfragen durchgehen, Handbuch bauen

**Weiterhin offen aus Sprint 6:** 6.3 (Staging, Dateien fertig, Ausrollen vertagt), 6.4
(Deployment aus GitHub Actions), 6.5 (`enableShutdownHooks`, Zero-Downtime, Rollback), 6.7
(Uptime-Wächter, Backup-Probe).

---

## Sprint 8 – Kalender & Termine
**ab 02.09.2026** · nachträglich aufgenommen

Nicht in der ursprünglichen Roadmap. Aufgenommen, weil das Fälligkeitsdatum seit Sprint 3 in
Datenbank, DTO und Service existiert und im Frontend **an keiner einzigen Stelle** setzbar oder
sichtbar war – ein Feld, das nur in Tests vorkommt.

**Kernthemen:** Zeitzonen (UTC in der Datenbank, Kalendertag beim Betrachter) · Bereichsabfragen und
zusammengesetzte Indizes (Gleichheit vor Bereich) · denormalisierte Spalten, abgesichert durch einen
zusammengesetzten Fremdschlüssel · reine Rechnung getrennt von der Anzeige (`monatsraster`).

**Entschieden vor K.1:**

- Der Kalender hängt an der **Organisation**, nicht an einem Projekt. Auf demselben Dienstag liegen
  Aufgaben aus mehreren Projekten – das ist sein Zweck.
- Der Zeitraum ist **halboffen** und **Pflicht**, höchstens 92 Tage breit.
- `dueDate` bleibt ein **Zeitstempel mit Uhrzeit**, kein reines Datum. Ausdrücklich gewünscht;
  der Preis ist, daß jede Ansicht die Zone des Betrachters selbst umrechnet.
- Der Monatskalender wird **von Hand** gebaut, ohne Kalenderbibliothek. Das Monatsraster ist eine
  reine Funktion und damit ohne React prüfbar – wie `positionen.ts` und `board-logik.ts`.

**Definition of Done** – die Scheiben, jede einzeln mergebar:

- [x] K.1 `GET …/calendar?von=&bis=` – Zeitraum-Prüfung, Mandantenfilter im `WHERE`, negative
      Tests, Mutationsprobe, `EXPLAIN` (02.09.2026)
- [x] K.1b Nachgezogen: `tasks.organizationId` mit zusammengesetztem Fremdschlüssel, nachdem die
      Messung die Index-Entscheidung aus K.1 widerlegt hat – ADR-021 (02.09.2026)
- [x] K.2 Seite `/kalender`: `monatsraster()` als reine Funktion mit Tests, Termine in den Tagen (07.09.2026)
- [x] K.3 Klick auf einen Tag ⇒ Aufgabe anlegen: Projekt, Titel, Datum **mit Uhrzeit**,
      **Zuständiger** – beide Felder gab es im Backend seit Sprint 3 und im Frontend nicht (08.09.2026)
- [x] K.4 Termin per Drag auf einen anderen Tag ziehen, optimistisch mit Rollback – Maus und
      Tastatur, Uhrzeit bleibt auch über die Zeitumstellung, nur `dueDate` ohne `version` (10.12.2026)
- [ ] K.5 Wochenleiste über dem Feed auf dem Dashboard, filtert nach Datum
- [ ] K.6 ADR zur Zeitzonen-Aufteilung, Doku, Interviewfragen, Handbuch

**Stand 10.12.2026:** K.1 bis K.4 sind auf `main`. Termine lassen sich per Maus oder Tastatur auf
einen anderen Tag ziehen; scheitert das Speichern, springt der Termin zurück und eine Meldung sagt
es. Offen sind K.5 und K.6.

**Stand 14.10.2026:** K.1 bis K.3 sind auf `main`. Der Kalender ist lesend **und** schreibend –
sichtbar unter `/kalender`, ein Klick auf einen freien Tag legt eine Aufgabe mit Termin an.

**Aus K.3:** Die Anlege-Fläche ist ein echter `<button>` in der Zelle, kein `onClick` am `<td>` –
eine Tabellenzelle ist nicht fokussierbar und existierte für Tastatur und Screenreader nicht. Der
Dialog ist ein natives `<dialog>` mit `showModal()`; Fokusfalle, Escape, `inert` und `::backdrop`
kommen von der Plattform. Im Browser nachgemessen: `:modal` greift, der Fokus landet im ersten Feld.

**Aus K.2:** Das Raster hat **immer sechs Wochen**, auch wenn der Monat in vier passt – sonst
aendert der Kalender beim Blaettern seine Hoehe und der Knopf springt unter dem Mauszeiger weg.
Abgefragt wird das **Raster**, nicht der Monat, sonst blieben die sichtbaren Vor- und Nachlauftage
leer. Die Zeitzonen-Umrechnung passiert an genau einer Stelle im Frontend; belegt im Browser mit
einem Termin, der als `2026-08-31 22:00 UTC` gespeichert ist und im Kalender am **1. September**
steht.

**Der Fund aus K.1.** Die Index-Entscheidung wurde ausführlich begründet, ins Schema geschrieben –
und von der eigenen Messung widerlegt. Die alte Fassung las 6.740 Zeilen, um 674 zu liefern, weil
das Datumsfenster über **alle** Mandanten wählt. Protokolliert in `17_MISTAKES_AND_LESSONS.md`,
entschieden in ADR-021.

Der Umbau ist dabei besser geworden als beide ursprünglichen Varianten: Weil die Redundanz begründet
werden mußte, kam die Frage auf, wer sie garantiert – und die Antwort ist ein zusammengesetzter
Fremdschlüssel statt eines Versprechens im Service.

---

## Nicht in dieser Roadmap

Alles, was im Fernziel stand, aber bewusst nicht gebaut wird, steht mit Begründung in
`06_BACKLOG.md`. Nichts davon ist verworfen – es ist geparkt.
