# Deployment

> **Voraussetzungen:** `11_DEVOPS.md` – Docker, Compose, Pipeline.
>
> **Nicht hier:** Die Entscheidung ueber die Aufteilung (ADR-016) → `16_DECISIONS.md`

Wo DevBoard läuft, wie es dorthin kommt und was dabei schiefgehen kann.

Die Entscheidung über die Aufteilung steht in **ADR-016**. Diese Datei beschreibt die Umsetzung.

---

## Zielbild

```
Browser
   │
   ├──→ Vercel .................. Next.js (Frontend)
   │       │
   │       └──→ HTTPS
   │              ↓
   └──→ Hetzner ................. Reverse Proxy → NestJS im Container
                                                     │
                                                     └──→ Neon (PostgreSQL)
```

Drei Anbieter, aufgeteilt nach Schadenshöhe: Was nur eine Wiederholung kostet, betreiben wir selbst.
Was unwiederbringlich ist – die Daten – liegt bei jemandem mit Backups.

| Teil | Wo | Kosten |
|---|---|---|
| Frontend | Vercel (Hobby) | 0 € |
| Backend | Hetzner CX22 | ~4 €/Monat |
| Datenbank | Neon (Free) | 0 € |
| Domain | – | ~10 €/Jahr |

---

## Stand der Umsetzung

| Scheibe | Inhalt | Status |
|---|---|---|
| 6.1 | Produktions-Image für das Backend | **fertig** (16.08.2026) |
| 6.2 | Server, Neon, Backend, Caddy mit TLS | **fertig** (22.08.2026) |
| 6.3 | Staging als zweite Umgebung | offen |
| 6.4 | Deploy aus GitHub Actions, Migrationen | offen |
| 6.5 | Zero-Downtime, Health-Gate, Rollback | offen |
| 6.6 | Frontend auf Vercel, CORS, Webhook-URL | offen |
| 6.7 | Backups, Uptime-Wächter, Doku | offen |

---

## 6.1 – Das Produktions-Image

`backend/Dockerfile`, fünf Stufen. Gebaut wird mit vollem Werkzeug, ausgeliefert wird nur das
Ergebnis.

```bash
docker build -t devboard-backend:lokal ./backend
```

### Warum Alpine hier gefahrlos ist

Bis Prisma 6 war Alpine ein Minenfeld: Die Query-Engine ist eine Rust-Binärdatei gegen **glibc**,
Alpine benutzt **musl**. Seit Prisma 7 spricht DevBoard über einen **Driver Adapter**
(`@prisma/adapter-pg`), also über den Node-Treiber `pg`. Es gibt keine Engine mehr, die zur
Plattform passen müsste. Die Entscheidung aus Sprint 1 zahlt hier zum ersten Mal aus.

### Die Größe – gemessen, nicht geschätzt

| Fassung | Image | `node_modules` |
|---|---|---|
| Erster Entwurf, Prisma-CLI im Image | **743 MB** | 385 MB |
| Ausgeliefert | **390 MB** | 115 MB |

Der Unterschied sind rund 270 MB Werkzeug, das **einmal pro Deploy** gebraucht wird:
`@prisma/engines`, `@prisma/dev` (enthält ein komplettes PostgreSQL als WebAssembly), `effect`
und `typescript`.

Der erste Entwurf hatte den Prisma-CLI mitgeliefert, damit `prisma migrate deploy` im Container
laufen kann – dafür mussten `prisma` und `dotenv` von den `devDependencies` zu den `dependencies`
wandern. Die Messung hat die Entscheidung widerlegt. Weil die Datenbank bei Neon liegt und damit
vom GitHub-Actions-Runner erreichbar ist (ADR-016), läuft die Migration in der Pipeline, und der
CLI bleibt draußen.

### Die Falle mit `--omit`

`npm ci --omit=dev` allein entfernt den Prisma-CLI **nicht**. Grund: `@prisma/client` führt `prisma`
und `typescript` als *optionale Peer-Abhängigkeiten*, und npm vermerkt sie im Lockfile als
`devOptional`. Der Eintrag gehört damit zu zwei Bäumen gleichzeitig.

Der naheliegende nächste Griff – `--omit=optional` – wirkt, **zerstört aber die Anwendung**:
`@node-rs/argon2` liefert seine native Binärdatei (`argon2.linux-x64-musl.node`) als
`optionalDependency` aus. So verteilen native Module ihre plattformabhängigen Varianten: Es sind
mehrere Pakete deklariert, und npm installiert schweigend nur das passende. Ohne die Datei startet
der Container nicht.

> **Der Unterschied in einem Satz:** `optional` sind Pakete, die fehlen *dürfen*. `peer` sind
> Pakete, die der Anwender bereitstellen *soll*. Der Prisma-CLI ist das Zweite, die
> argon2-Binärdatei das Erste. npm wirft sie im Lockfile trotzdem in einen Topf.

Gelöst durch gezieltes Zurückholen aus der Bau-Stufe:

```dockerfile
COPY --from=abhaengigkeiten /app/node_modules/@node-rs ./node_modules/@node-rs
```

Bewusst **nicht** per `npm install` nachinstalliert – das umginge das Lockfile und könnte eine
andere Version ziehen als die getestete.

### Was das Image außerdem tut

- **Läuft als `node` (UID 1000), nicht als root.** Der häufigste vermeidbare Fehler in
  Produktions-Images. Wer eine Lücke in der Anwendung findet, steht sonst als root im Container.
- **`HEALTHCHECK` gegen `/health/live`.** Der Endpoint sagt nur, dass der Prozess antwortet, und fragt
  die Datenbank nicht. Bis zum 24.12.2026 war es `/health` mit `SELECT 1` alle 30 Sekunden; das hielt
  die Datenbank bei Neon dauerhaft wach (Kapitel 17). Die Datenbank prüft der Deploy über `/health`.
  `node -e` statt `curl`, weil Alpine kein curl mitbringt.
- **Exec-Form beim `CMD`**, kein `npm run start:prod`. In der Shell-Form wäre PID 1 eine Shell, die
  SIGTERM nicht weiterreicht – der Prozess würde beim Deploy nach Ablauf der Frist hart
  abgeschossen statt sauber herunterzufahren.

### Nachweis

Kein „startet vermutlich". Gegen das lokale PostgreSQL geprüft:

| Prüfung | Ergebnis |
|---|---|
| `GET /health` | `200`, `{"database":"up"}` |
| `POST /auth/register` | `201` |
| `POST /auth/login`, richtiges Passwort | `200` |
| `POST /auth/login`, falsches Passwort | `401` |
| Benutzer im Container | `uid=1000(node)` |

Registrierung und Login stehen bewusst in der Liste: Der Health-Check hasht kein Passwort. Ohne sie
wäre die argon2-Binärdatei nur *vorhanden* gewesen, nicht *nachweislich funktionsfähig* – und genau
darin bestand der Fehler des zweiten Entwurfs.

---

## 6.2 – Der Server, die Datenbank und der erste Produktionsstart

**Stand 22.08.2026:** Das Backend läuft auf `devboard-prod` und spricht mit Neon. Es fehlt allein
der Reverse Proxy – nicht aus technischen Gründen, sondern weil die frisch registrierte Domain
`devboard.info` noch nicht aufgelöst wird und Let's Encrypt ohne DNS kein Zertifikat ausstellt.

### Was auf dem Server steht

| | |
|---|---|
| Server | Hetzner CX23, Nürnberg, Ubuntu 24.04 LTS |
| Härtung | eigener Benutzer, `PermitRootLogin no`, `PasswordAuthentication no`, `ufw` (22/80/443, v4 **und** v6) |
| Docker | 29.7.2, aus dem offiziellen Repository |
| Datenbank | Neon, Region Frankfurt, Branch `production`, 8 Migrationen angewendet |

Die Einrichtung als abarbeitbare Befehlsfolge steht in `11_DEVOPS.md`.

### Der Nachweis

```
[PrismaService] Datenbankverbindung hergestellt
[NestApplication] Nest application successfully started
```

Und formal über den Health-Status des Containers. **`healthy` ist hier keine Formalie, sondern der
kompakteste mögliche Beweis** – es sagt in einem Wort:

- Das mehrstufige Image aus 6.1 läuft nicht nur lokal, sondern auf einem fremden Rechner
- Der Container erreicht Neon in Frankfurt von Nürnberg aus, über eine geprüfte TLS-Verbindung
- Das Schema passt – der Check fragt die Datenbank mit `SELECT 1`
- Die Konfiguration ist vollständig; die Fail-Fast-Prüfung hätte den Start sonst verweigert

Ein `docker ps` mit Status `running` hätte nichts davon belegt.

### Zwei Funde beim ersten Start

**`sslmode=require` prüft nichts.** Der Verbindungsstring aus dem Neon-Dashboard kommt mit
`sslmode=require`, und der Treiber warnte beim Start, dass dieser Modus künftig nach
libpq-Bedeutung ausgelegt wird – dann verschlüsselt er, prüft aber weder Zertifikat noch Hostname.
Umgestellt auf `verify-full`. Ausführlich in `17_MISTAKES_AND_LESSONS.md`.

**Ein doppelter `DATABASE_URL`-Eintrag in der lokalen `.env`** hat dazu geführt, dass die
Produktionsmigration gegen `localhost` lief und Neon leer blieb – ohne jede Fehlermeldung. Ebenfalls
dort protokolliert, samt der Frage, was passiert wäre, wenn statt der Migration ein `test:e2e`
gelaufen wäre.

### Öffentlich erreichbar seit dem 22.08.2026

Caddy hat das Zertifikat ohne weiteres Zutun geholt. Von außen geprüft, am eigenen DNS-Cache vorbei:

| Prüfung | Ergebnis |
|---|---|
| `GET https://api.devboard.info/health` | `200` · `{"status":"ok","checks":{"database":"up"}}` |
| Zertifikatsprüfung | `0` – gültig, Kette vollständig |
| Aussteller / Gültigkeit | Let's Encrypt · 22.08. bis 20.11.2026 |
| `http://` | `308` auf `https://` – von niemandem konfiguriert |
| Port 3000 von außen | geschlossen |

Der vollständige Weg dorthin – jeder Befehl, jede Entscheidung, jeder Fehler – steht als Protokoll
in `11_DEVOPS.md`.

### Was noch aussteht
- **`CORS_ORIGIN`** zeigt vorläufig auf die Domain; der richtige Wert ist die Vercel-Adresse des
  Frontends (Scheibe 6.6).
- **Der Server baut das Image selbst.** Vorläufig, siehe Kommentar in
  `docker-compose.produktion.yml`. Ab 6.4 baut GitHub Actions und der Server zieht nur noch.

---

### Caddy teilt sich den Server mit einem zweiten Projekt

Seit dem 11.12.2026 laufen auf demselben Server auch Demo und Produktion der Betriebssoftware Riss und Wisch.
Caddy bleibt der einzige Dienst auf den Ports 80/443 und bindet am Ende des Caddyfile
`import /etc/caddy/weitere/*.caddy` ein. Dazu gibt es zwei Ergänzungen im Compose:

- Der Ordner `~/caddy-weitere` ist schreibgeschützt eingebunden. Jedes Projekt legt dort seine eigene
  `*.caddy`-Datei ab und lädt Caddy per `caddy reload` neu, ohne Unterbrechung.
- Caddy hängt zusätzlich im externen Netz `proxy`, in dem die Frontends des anderen Projekts unter
  eindeutigen Namen erreichbar sind. Das DevBoard-Backend hängt nicht darin, bleibt also nur über das
  interne Netz erreichbar.

Ist der Ordner leer, meldet Caddy eine Warnung und läuft unverändert weiter. Das Netz `proxy` muss vor dem
Start existieren (`docker network create proxy`), sonst bricht Compose ab.

## Offen: was ab 6.2 gebraucht wird

Beides muss von Hand angelegt werden und blockiert 6.2:

1. **Hetzner Cloud Server** (CX22, Standort Nürnberg oder Falkenstein), SSH-Schlüssel hinterlegt,
   Passwort-Anmeldung abgeschaltet.
2. **Eine Domain.** Ohne sie kein TLS-Zertifikat.

---

## Bekannte Baustelle: Graceful Shutdown

Das Image reicht SIGTERM korrekt an Node weiter – aber `main.ts` ruft **`app.enableShutdownHooks()`
nicht auf**. Ohne diesen Aufruf führt NestJS beim Herunterfahren `onModuleDestroy` nicht aus, und
`PrismaService.$disconnect()` bleibt liegen.

Folge: Bei jedem Deploy bleiben Verbindungen im Pool der Datenbank hängen, bis sie auslaufen. Bei
Neon mit begrenzter Verbindungszahl ist das keine Kosmetik.

Gehört nach **Scheibe 6.5** (Zero-Downtime), zusammen mit der Frage, wie lange der Reverse Proxy
eine Instanz nach dem Signal noch bedienen darf.
