# Changelog

Alle nennenswerten Änderungen am Projekt. Neueste zuerst.
Format angelehnt an [Keep a Changelog](https://keepachangelog.com/de/1.1.0/).

---

## [Unreleased]

### Behoben
- **Der `HEALTHCHECK` im Image hält die Datenbank nicht mehr wach** – neuer Endpoint `/health/live`
  ohne Datenbankabfrage; `/health` prüft die Datenbank weiterhin und dient dem Nachweis nach dem Deploy

### Geändert
- **Die Oberfläche duzt durchgehend** – 15 Texte im Frontend und 4 Fehlermeldungen des Backends,
  passend zum Board-Assistenten

### Hinzugefügt
- **Kalender: Termin per Drag verschieben** (K.4) – Maus und Tastatur, optimistisch mit Rollback,
  dieselbe Uhrzeit am neuen Tag auch über die Zeitumstellung, deutsche Ansagen für Screenreader
- **Board-Assistent** (ADR-022, ADR-023), in Produktion seit 10.12.2026: „Frag dein Board“ auf der
  Projektseite. Eigene Agent-Schleife mit zwei Werkzeugen – `aufgabenSuchen` liest,
  `aufgabeVorschlagen` erzeugt nur eine Karte, gespeichert wird per Klick über den Anlegen-Dialog.
  Verbrauch je Mandant in `ai_usage`, drei Grenzen, Notbremse über das Guthaben bei Anthropic.
- **Nach der ersten Messung** (13 Fragen, rund 0,08 Cent je Frage): Grenzen angehoben (ADR-023);
  ein Vorschlag lässt sich nicht mehr zweimal anlegen; jedes Werkzeugfeld ist Pflicht und darf
  `null` sein, weil das Modell im strikten Modus ein optionales Feld übersprang; Kennungen statt
  Inhalte im Log; gleicher Titel ersetzt statt doppelter Karte; Anrede „du“ im Prompt
- **Sprint 4 abgeschlossen** – Dashboard und Aktivitäts-Feed, 494 Tests. Ab hier gilt das Projekt
  laut Roadmap als vorzeigbar.
- **Sprint 4, Scheibe 4.5/4.6:** Dashboard mit Kennzahlen-Kacheln und Aktivitäts-Feed samt
  „Mehr laden"; die Seite zeigte bis dahin die Antwort von `GET /auth/me`
- **Sprint 4, Scheibe 4.4:** `GET …/dashboard/stats` mit `groupBy` und `REPEATABLE READ`;
  Messskripte `messung:dashboard` und `erklaere:feed`
- **Sprint 4, Scheibe 4.3:** `GET …/activity` mit Cursor-Paginierung und optionalem Projektfilter
- **Sprint 4, Scheibe 4.2:** Projekte und Aufgaben protokollieren ihre Änderungen in derselben
  Transaktion (ADR-012); `AktiveMitgliedschaft` trägt jetzt `userId`
- **Sprint 4, Scheibe 4.1:** Tabelle `activities` mit zwei Indizes (ADR-011)

### Geändert
- Die Lint-Skripte des Backends erfassen jetzt auch `scripts/` – die Messskripte liefen bis dahin
  ungeprüft
- Idempotenz beim Archivieren gilt jetzt auch für den Feed: Das zweite `DELETE` schreibt keinen
  zweiten Eintrag
- `TasksService.loesche` läuft in einer Transaktion, weil der Titel vor dem `DELETE` gelesen werden
  muss

### Belegt statt behauptet
- **N+1:** 202 ⇒ 4 Abfragen bei 100 Projekten (`npm run messung:dashboard`)
- **Indizes:** `Index Scan Backward` für den Feed, `Rows Removed by Filter: 931` in der Gegenprobe
  ohne den zweiten Index (`npm run erklaere:feed`)
- **Mutationsproben:** eine überführte den eigenen Paginierungstest, der den Grenzfall nie erreichte

---

## Sprint 3 (13.08.2026) – nachgetragen

Dieser Eintrag fehlte; der Changelog endete bei Sprint 2.

- **Sprint 3 abgeschlossen** – Projekte, Aufgaben und Kanban-Board, 429 Tests
- Sortierung per fractional indexing auf `numeric(65,30)` (ADR-009)
- Optimistisches Sperren beim Verschieben mit `409` (ADR-010)
- Board mit dnd-kit, optimistisches Update mit Rollback, Tastaturbedienung
- Behoben: `decimal.js` rundete bei 20 Stellen, obwohl die Spalte 30 fasst

---

## [Vorher]

### Hinzugefügt
- **Sprint 2 abgeschlossen** – Organisationen, Rollen und Mandantentrennung von der Datenbank bis
  zur UI, 284 Tests
- **Sprint 2, Scheibe 10:** Organisation umbenennen; Umlaute in nutzersichtbaren Fehlermeldungen
  (Quelltext bleibt ASCII, die Oberfläche nicht)
- **Sprint 2, Scheibe 9:** Einladungen aussprechen, zurückziehen und einlösen; einmalige Anzeige des
  Tokens; `?weiter=` mit Open-Redirect-Schutz
- **Sprint 2, Scheibe 8:** Detailseite mit Mitgliederverwaltung – Rollenwechsel, Entfernen,
  Organisation verlassen
- **Sprint 2, Scheibe 7:** Organisationsliste, Anlegen, aktive Organisation über `localStorage`
- **Sprint 2, Scheibe 6:** Einladungs-Flow im Backend – Token nur als SHA-256-Hash, an eine
  E-Mail-Adresse gebunden, keine User Enumeration
- **Sprint 2, Scheibe 5:** Mitgliederverwaltung mit Schutz der letzten `OWNER`-Mitgliedschaft,
  abgesichert über eine Zeilensperre
- **Sprint 2, Scheibe 3:** `MitgliedschaftsGuard` und `@Rollen()` – erster `403` im Projekt,
  fremde Organisation ⇒ `404` mit wortgleicher Meldung
- **Sprint 2, Scheibe 2:** `POST` und `GET /organizations`, Ersteller wird `OWNER` in einer
  Transaktion
- **Sprint 2, Scheibe 1:** Datenmodell `Organization` und `Membership`, ADR-008 (Mandant als
  Pfad-Parameter)

### Behoben
- **Doppelte Token-Erneuerung** (Sprint-1-Fehler): Gleichzeitige Aufrufe von `erneuere()` erzeugten
  zwei gültige Refresh-Token derselben Familie – und lösten zeitweise die
  Wiederverwendungs-Erkennung aus, die die ganze Familie widerrief. Behoben mit Single Flight.
  Gefunden beim ersten Start der Anwendung seit Sprint 1, nicht von einem Test.

### Hinzugefügt (Sprint 1)
- **Sprint 1 abgeschlossen** – Authentifizierung von der Datenbank bis zur UI, 155 Tests
- **Sprint 1, Scheibe 6:** Rate Limiting (5/min für Anmelden), Helmet-Security-Header,
  globaler Exception-Filter ohne Stacktraces nach außen
- **Sprint 1, Scheibe 5b:** Vitest-Suite fürs Frontend (26 Tests) – fand sofort zwei echte Fehler
- **Sprint 1, Scheibe 5:** Anmelde- und Registrierungsformular (React Hook Form + Zod),
  Access-Token im Arbeitsspeicher, stilles Erneuern über das httpOnly-Cookie, geschütztes Dashboard
  mit TanStack Query
- **Sprint 1, Scheibe 4:** Globaler Access-Token-Guard (secure by default), `GET /auth/me`
- **Sprint 1, Scheibe 3:** Refresh-Token mit Rotation und Wiederverwendungs-Erkennung,
  `POST /auth/refresh` und `POST /auth/logout`
- **Sprint 1, Scheibe 2:** `POST /auth/login` mit JWT, Schutz gegen Timing-Angriffe
- **Sprint 1, Scheibe 1:** `POST /auth/register` mit argon2id
- ADR-007: Access-Token im Speicher, Refresh-Token im httpOnly-Cookie
- Interviewfragen 36–57 zu Passwörtern, JWT, Sitzungen und Guards
- **Sprint 0 abgeschlossen**
- GitHub-Actions-Pipeline: Lint, Unit-Tests, E2E-Tests und Build für Backend und Frontend,
  mit PostgreSQL-18-Service-Container
- Husky + lint-staged: Formatierung der geänderten Dateien vor jedem Commit
- Branch-Schutz auf `main`: Pflicht-Checks `Backend` und `Frontend`, kein Force-Push
- Interviewfragen 29–35 zu CI/CD, Glossarteil CI/CD
- Next.js-Frontend auf Port 3001 mit Statusseite, die `/health` abfragt
- CORS im Backend über `CORS_ORIGIN` konfigurierbar, restriktiv statt `*`
- Walking Skeleton geschlossen: Browser → Next.js → NestJS → Prisma → PostgreSQL
- Fehlerprotokoll: Push und Merge nie verketten (Wiederherstellung über reflog und cherry-pick)
- Interviewfragen 24–28 zu CORS, Server/Client Components und `NEXT_PUBLIC_`
- Prisma 7 mit PostgreSQL-Driver-Adapter, erste Migration (`users`)
- `GET /health` prüft die echte Datenbankverbindung, liefert 503 bei Ausfall
- Umgebungsvariablen werden beim Start mit Zod validiert (fail fast)
- ADR-006: Prisma als ORM
- Datenbank-, API- und Testing-Dokumentation; Interviewfragen 18–23
- NestJS-Grundgerüst in `backend/` (verifiziert: HTTP 200 auf Port 3000)
- ADR-005: Ein Repository, zwei getrennte npm-Projekte, npm als Paketmanager
- Architekturdokument: Schichten, Dependency Injection, feature-basierte Modulstruktur
- Lerntagebuch Session 2, Interviewfragen 11–17, Glossarteil NestJS
- Lerntagebuch, Interviewfragen mit Antworten, DevOps-Referenz und Glossar (Sprint 0, Session 1)
- PostgreSQL 18 als Docker-Compose-Service mit Healthcheck und persistentem Volume
- `.env` / `.env.example`-Paar für Konfigurationswerte
- ADR-004: PostgreSQL im Container statt lokaler Installation
- Fehlerprotokoll zum Volume-Mount-Wechsel ab PostgreSQL 18
- Roadmap mit 8 Sprints, verbindlicher Feature-Umfang, Backlog mit begründeten Streichungen
- ADR-001 bis ADR-003: TypeScript statt Java, NestJS als Framework, Scope-Schnitt
- Git-Konfiguration: `.gitignore`, `.gitattributes` (Zeilenenden-Normalisierung)

### Geändert
- Dokumentation von Java/Spring Boot auf TypeScript/NestJS umgestellt

---

## Sprint-Fortschritt

| Sprint | Inhalt | Status |
|---|---|---|
| 0 | Fundament (Walking Skeleton) | **abgeschlossen** 09.08.2026 |
| 1 | Authentifizierung & RBAC | **abgeschlossen** 11.08.2026 |
| 2 | Organisationen & Multi-Tenancy | **abgeschlossen** 11.08.2026 |
| 3 | Projekte, Tasks & Kanban | offen |
| 4 | Dashboard & Aktivitäts-Feed | offen |
| 5 | GitHub-Integration | offen |
| 6 | Deployment & Staging | offen |
| 7 | Politur & Portfolio | offen |
