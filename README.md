# QC-Review-App

Sichere Web-Oberfläche für die Content-Quality-Control des Wünsche-Marketing-Systems
(`full-ai-marketing-build` → `process/qc-system-spec.md`, Abschnitt „QC-Review-App").

**V2 (W2-Härtung + Typ-Tabs, 2026-07-02):** serverseitige Rechte-Prüfung (Item-Zuweisung, Modus-Rollen-Gate),
LockService gegen Races, Login-Rate-Limit + iteriertes Passwort-Hashing (Salt + Server-Pepper, Auto-Upgrade),
30%-Begründungs-Quote serverseitig, Screening ohne Login-Token (Test-Ref gegen `sheet-63` validiert, inkl.
NSFW-Consent-Zeitstempel), Typ-Tabs (Board je Content-Typ inkl. **Skript**), Skript-Items als Text,
XSS-sichere DOM-Erzeugung, Tastatur-Bedienung (A/R, 1–5, Enter), Notfall-Token-Revoke (`bumpTokenVersion()`).
Setup jetzt: `setup('EinmalAdminPasswort')` — kein Passwort mehr im Code.

**Ein Tool, drei Modi** (+ admin-only Ansichten Cockpit, Claude Live, Entscheidungen, Check-in, Tablet, Tablet neu):
- **Review** (Tier-0 Sandro / Tier-1 VAs) — Live-Queue `sheet-60-qc-queue` prüfen.
- **Spot-Check** (Sandro / Lead-VA, Meta-QC) — Stichprobe der VA-Entscheidungen re-reviewen (`sop-09-06`).
- **Screening** (Bewerber) — Golden-Set-Test (`sheet-64-qc-golden-set`), Auto-Scoring → `sheet-63` (`sop-09-07`).
- **Tablet** (Sandro, `ci.js`/`tbMount`, Direktlink `#tablet`, seit 13.09.2026) — Vollbild-Dashboard fürs
  Tablet: Streak + 7-Tage-Matrix + 30-T-Quoten groß, daneben eine eigene Agenda-Kachel aus dem Backend
  (`ci_agenda`: fällige/überfällige Google Tasks oben, darunter Termine heute + morgen mit Dauer und Farbe —
  Farbquelle wie in der Google-Oberfläche: **Label** (`eventLabelId` → `Calendars.get().labelProperties`) >
  `colorId` > Kalenderfarbe (alte → heutige Palette); Advanced Services Calendar v3 + Tasks v1, Scopes
  calendar.readonly + tasks; Fallback CalendarApp bzw. Google-Embed; abschaltbar, Zustand im
  localStorage). Termine, deren Ende mehr als 8 h zurückliegt, blendet die Agenda aus (ganztägige bleiben). Mehrtägige Termine (seit 14.09.2026) zeigen „Tag 4 von 9" + „noch 5 Tage" (ganztägige ab 2 Kalendertagen; zeitgebundene erst ab 24 h Dauer, dort „ab"/„bis" am ersten/letzten Tag — Nachtblöcke über Mitternacht bleiben ohne Zähler). Check-in-Teil rendert sofort, die Agenda lädt nach. Reihenfolge überall Business, Sport, Musik. Auto-Refresh alle 10 min + beim Sichtbarwerden, Bildschirm-Wachhalten per Screen Wake Lock
  (Chrome Android), Knopf „Check-in eintragen" wechselt in die Eingabe. Topbar ist ausgeblendet (`body.tablet-mode`),
  „Menü" blendet sie wieder ein. Check-in-Kacheln sind dort reine Anzeige. **Aufgaben abhaken (seit 14.09.2026):**
  Aufgabe antippen → darunter „✓ Erledigt" / „Abbrechen" → `ci_task_done` setzt sie in Google Tasks auf erledigt
  (nur der Status, nie Titel/Datum). Zwei Taps, damit ein Wisch nichts abhakt; die Zeile bleibt durchgestrichen mit
  „Rückgängig" stehen, bis die Agenda neu lädt. Ohne Task-IDs (älteres Backend) bleiben die Zeilen reine Anzeige.
- **Tablet neu** (Sandro, `t2.js`/`t2.css` + `backend/tablet2.gs`, Direktlink `#tablet2`, seit 24.10.2026) — zweite,
  umschaltbare Tablet-Ansicht („Neue Ansicht" ↔ „Klassische Ansicht"; die Wahl merkt sich `localStorage qc_tb_variante`,
  der Startbildschirm-Link `#tablet` öffnet dann die gewählte Variante). Eine Seite (1280×800 ohne Scrollen):
  **Tag** — Tagestyp Schicht/frei aus dem Kalender (Termin „DHL …", Schichttag = Kalendertag des Schichtendes;
  antippen = manuell umkehren) · Business-Timer Start/Stop, Ziel 3:00 h, unter 1:00 h rot · Workout Tag A/B im Wechsel
  nach jedem erledigten Workout, rot wenn der Vortag ausfiel · Deckel Games/Folgen/Videos je 3 → 0 (unter 90 min
  Business ausgegraut, aber antippbar; am Schichttag Games ab 07:00 gesperrt) · Nur-Daten-Felder Zigaretten und
  Aufstehzeit · Tageswahl bis 7 Tage zurück zum Korrigieren. **Woche** (Mo–So, Reset mit dem Montag, kein Übertrag) —
  21 h Ziel mit Resttagen, Streaks (Tage in Folge ≥ 3 h; Workout ohne 2 Pausen in Folge), Social-Treffen-Datum (leer =
  rot ab Sonntag), Sonntag Wochen-Review (Tabelle + Ziel nächste Woche, 1 Satz). **Belohnungsleiter** immer sichtbar
  (Coaching x/14, Kirei EG = Business-Ziel 1, Kirei ML = erster Euro, Latzug x/56; erreichte Stufen bleiben erreicht)
  + Business-Ziele 1–4 (umbenennbar). **Messwerte** vom PC: `os-data/tracker-auto.json` (schreibt nur
  `C:\Users\Claude\tracker\aw_tracker.py`, Task Scheduler alle 15 min: ActivityWatch + Claude-Code-Verläufe) —
  Business (Fenster, ohne AFK), Claude aktiv, Kontextwechsel/h, Minuten Aufstehen → Timer-Start; Messphase 14 Tage,
  danach Regeln ableiten. **Business-Zeit = Korrektur, sonst Vereinigung aus Timer-Sitzungen und Tracker-Business-
  Intervallen** (nichts doppelt); Games = Korrektur, sonst max(getippt, Tracker). Tagesgrenze 04:00 wie beim Check-in.
  „Termine" klappt die Agenda der klassischen Ansicht auf. Das Musik-Modul gibt es hier nicht.
- **Claude Live** (Sandro, `live.js`/`live.css` + `backend/claudelive.gs`, Direktlink `#live`, seit 21.12.2026) — was die
  Claude-Chats am PC liefern: **Laufende Aufgaben** (wartet auf dich / läuft / pausiert / fertig + ein Satz Stand; „fertig"
  nach 24 h, alles andere nach 7 Tagen ohne Meldung ausgeblendet, per Knopf wieder sichtbar) und **Ergebnisse** (Text,
  Tabellen, Bilder, Videos, Links, Anhänge; neueste oben, „neu" seit dem letzten Besuch). Auto-Refresh alle 45 s, solange
  die Ansicht sichtbar ist. **Reihenfolge (Sandro, 27.12.2026):** Entscheidungen (Stapel) → laufende
  Aufgaben → „warten auf dich“ → „Du wartest auf andere“ → Erledigt (letzte 4 Stunden) → Hinweis, wenn im
  Entscheidungs-Journal etwas zu bestätigen oder ein Rückblick fällig ist → Ergebnisse → Verlauf mit „Alle Dateien“.
  **Ganz oben steht nur, was Sandro entscheiden muss** (`live_stapel.js`): Einträge mit `frage`, sortiert nach Frist, dann
  nach Wartezeit. Entschieden oder bei jemand anderem → fällt heraus; ist nichts offen, fehlt der Block. Dateien ohne
  `frage` stehen nur bei ihrer Aufgabe und unter „Alle Dateien“ (Format und Befehle: `PC-Bruecke/LIVE-FORMAT.md`).
  **Schreibweg:** nur die Chats, über `agentic-os/collector/claude_live.py` → `os-data/claude-live.json` +
  `os-data/claude-live-media/` (Drive-for-Desktop-Sync, kein Token, kein Secret); die App liest nur.
- **Entscheidungs-Journal** (oben im Reiter Entscheidungen, `live.js`, seit 21.12.2026) — größere Entscheidungen nach festem
  Schema: Ziel · Annahmen · Rechnung (Kosten/Nutzen/Risiko, optional Wahrscheinlichkeit) · Erfolgskriterium ·
  Rückblick-Datum + Rückblick-Ergebnis (aufgegangen ja/nein/teilweise + Lehre). Claude füllt aus
  (`claude_live.py entscheidung|rueckblick` → `os-data/entscheidungs-journal.json`), Sandro tippt nur **Passt** oder schreibt
  einen kurzen Kommentar (`ej_ack` → `os-data/entscheidungs-journal-sandro.json`, mit Verlauf und Rückgängig). Ändert ein
  Chat den Eintrag (rev +1), steht er wieder auf „zu bestätigen". Fällige Rückblicke sind markiert und stehen auch in
  Claude Live. Die Entscheidungszentrale darunter (Gates, Verlauf) bleibt unverändert. **Mündlich (seit 21.12.2026):**
  Sandro liest die Einträge nicht selbst; der Sprach-Chat fasst sie in 1–2 Sätzen zusammen und holt sein „Passt“ im
  Sprachanruf ein. Der Chat trägt das mit `claude_live.py bestaetigen --wortlaut …` in den Eintrag ein (`e.muendlich`);
  das zählt wie der Passt-Tipp (die neuere Rückmeldung gilt), die App zeigt „Bestätigt per Sprachanruf" mit seinem Wortlaut.
- **Check-in** (Sandro, `ci.js`/`checkin.gs`, Direktlink `#checkin`) — Daily-Tracking des Minimaltag-Systems
  nach `os-data/checkins.json` im Drive; Tagesgrenze 04:00 Europe/Berlin (Nachtschicht), Streak-Regel
  „nie 2 rote Tage in Folge", Nachtrag ≤ 7 Tage. **Business wird in Stunden erfasst** (7 Pills 0–6 + Feld
  für krumme Werte, Viertelstunden); **der Tages-Status wird abgeleitet, nicht abgefragt:** ab 3 h =
  Kernblock = Grün, darunter eine Rückfrage „war das geplant?" → Joker/Rot (serverseitige Guards
  Stunden↔Kernblock↔Status; ein Eintrag pro Tag, Speichern ersetzt ihn komplett — die Karte zeigt
  „Gespeichert: Grün · 4 h · 19:51 Uhr"). Sport und Musik sind reine Statistik-Felder und brechen die
  Streak nie. Joker-Schnellknopf = 1 Tap. **7-Tage-Matrix** (seit 10.09.2026): Business (Stunden; ab 3 h
  grün, Joker orange, sonst rot), Sport und Musik (✓/–, grau = laut Kalender nicht geplant) mit den Tagen
  nebeneinander, dazu je Zeile eine **30-Tage-Quote** „erledigt / eingetragene Soll-Tage" (Business
  zusätzlich Ø h). **Soll = Kalender-Struktur:** Business Mo–Fr + So (Samstag Off-Day), Musik und HH+Sport
  täglich; Joker-Tage reduzieren das Soll; Tages-Ausnahmen (z. B. Musik an Spätschicht-Tagen gelöscht)
  kommen aus `os-data/checkin-soll.json` (gepflegt vom Scheduled Task `kalender-schichtregeln`, von
  `ci_get` mitgeliefert; fehlt die Datei, gelten die Standardregeln aus `ci.js`).
  **Der Schreibweg ist PC-unabhängig** (Pages → Apps Script → Drive; der lokale Rechner ist nur
  nachlaufender Sync-Spiegel). Admin-Sessions überleben 30 Tage und werden im localStorage gemerkt
  (Handy-Reminder ohne Neu-Login); VA-Tokens bleiben bei 12 h.

> **Reviewer-Entscheidung = nur `approve` / `reject` (OK / nicht-OK) + Grund.** Der Mensch entscheidet
> **nicht**, ob etwas überarbeitet oder neu erstellt wird — das macht die Prozess-Orchestrierung
> `sop-09-05-content-qc-orchestration` (z. B. Revision vs. Neu-Generierung, anhand Grund + Iterations-Zahl).
> Die App schreibt darum nur `QC-Status = approved/rejected`, kein `Final-Decision`/`revision`.

## Architektur (kein Supabase)

```
Front-end (diese SPA)                 Backend (Google Apps Script Web App)        Daten
─────────────────────                 ────────────────────────────────────        ─────
index.html / app.js / style.css  ──►  Code.gs  (JSON-API: login/next/submit)  ──►  Google Sheets
GitHub Pages (statisch)               + qc-users-Tab (salted Passwort-Hash)        sheet-60 (Queue)
                                      + Session-Token (HMAC, kurzlebig)           sheet-64 (Golden-Set)
                                      + Bild-URLs aus Google Drive                sheet-63 (Recruiting)
```

- **Front-end:** statische SPA (Vanilla JS, kein Build-Schritt) — deploybar auf GitHub Pages wie `intents-crew`.
- **Backend:** eine Google-Apps-Script-Web-App als JSON-API. Liest/schreibt die Sheets, serviert Drive-Bild-URLs.
- **Login mit eigenen Zugangsdaten:** `qc-users`-Tab (Username + Salt + SHA-256-Hash + Rolle + VA-ID). Nicht an Google-Konten gebunden — du gibst die Logins aus.
- **Kein Supabase, keine externe DB.** Die Entscheidungen landen direkt in `sheet-60`, sodass `sop-09-05/06/08` unverändert weiterlaufen.

> **Sicherheits-Trade-off (bewusst, `qc-system-spec.md` D21):** selbstgebaute Auth (Apps Script) ist weniger gehärtet als ein dedizierter Auth-Provider. Für ein internes QC-Tool mit ausgegebenen Logins vertretbar (HTTPS via GitHub Pages + Apps Script, salted Passwort-Hash, signiertes kurzlebiges Token). Später auf einen gehärteten Provider hebbar, ohne das Front-end zu ändern.

## Sofort ansehen (Demo-Modus)

`app.js` startet mit `CONFIG.DEMO_MODE = true` → läuft **komplett ohne Backend** mit Mock-Daten. `index.html` im Browser öffnen, einsteigen:

| Login | Passwort | Rolle |
|---|---|---|
| `sandro` | `demo` | admin (Review + Spot-Check) |
| `va-007` | `demo` | va (Review) |
| *(Screening)* | — | `index.html?mode=screening` öffnen (kein Login) |

Live durchklickbar: **2-Button-Entscheidung (Approve / Reject)**, Pflicht-Begründung bei Reject, laufende **30 %-Begründungs-Quote**, Creator-Approved-Referenz-Galerie (wechselt je Creator), Tages-Stats.

## Deploy (live, gegen die echten Sheets)

> Voraussetzung: die QC-Sheets (`sheet-60`/`63`/`64` …) sind als Live-Google-Sheets angelegt (via `sheets-sync`), und du hast ihre Spreadsheet-IDs.

**1 — Backend (Apps Script):**
1. [script.google.com](https://script.google.com) → neues Projekt → Inhalt von `backend/Code.gs` einfügen; `backend/appsscript.json` als Manifest (Projekt-Einstellungen → „appsscript.json im Editor anzeigen").
2. `CONFIG`-Block oben füllen: Spreadsheet-IDs (`QUEUE_SSID` = sheet-60, `GOLDEN_SSID` = sheet-64, `RECRUIT_SSID` = sheet-63) + Tab-Namen + `DRIVE_FOLDER_ID`.
3. Einmal **`setup()`** ausführen (legt `qc-users` an, erzeugt das Token-Secret, legt Admin `sandro` an — Passwort in `setup()` setzen, danach ändern). Berechtigungen (Sheets + Drive) zulassen.
4. **Deploy → Neue Bereitstellung → Web-App** · „Ausführen als: Ich" · „Zugriff: Jeder". Die `/exec`-URL kopieren.

**2 — Front-end (GitHub Pages):**
1. Repo pushen, GitHub Pages auf den Branch zeigen.
2. In `app.js` `BACKEND_URL = '<die /exec-URL>'` setzen, `DEMO_MODE = false`.

**3 — VAs anlegen:** im Apps-Script-Editor `createUser('va-008','StartPasswort','va','va-008','Maria')` (pro VA). Übergabe der Zugangsdaten an den VA via `sop-09-07` (Onboarding-Mail).

**Wo die Benutzer liegen:** in einer eigenen, privaten Tabelle `qc-review-users (privat)` unter `Claude Code/.credentials/qc-review/` (`CONFIG.USERS_SSID`). **Nicht** mehr als Tab im QUEUE-Spreadsheet — `sheet-60-qc-queue` liegt unter `full-ai-marketing-build` und ist an `bodo.buschick@exasync.ai` und ein exasync-Dienstkonto freigegeben (am 04.08.2026 über die Drive-API gemessen); Benutzerliste, Rollen, Salts und Hashes waren dort mitlesbar. `setup()` legt den Tab weiterhin dort an, wo `USERS_SSID` hinzeigt.

**Passwort ändern: in der App, nicht hier.** Schlüssel-Symbol in der Topbar → altes + neues Passwort. `createUser(...)` im Editor ist nur zum **Anlegen** und für vergessene Passwörter gedacht — ein Passwortwechsel darüber würde den Klartext in den Projektcode schreiben, und der landet per clasp im Git-Repo und in der Versionshistorie. Der App-Weg prüft das alte Passwort serverseitig, ist wie der Login gedrosselt (`LOGIN_MAX_FAILS`/`LOGIN_LOCK_MIN`), verlangt `PW_MIN_LEN` Zeichen und setzt einen neuen Salt. Admins können dabei optional alle Sitzungen beenden (globale Token-Version — betrifft auch die VAs).

## API-Vertrag (Front-end ↔ Backend)

Alle Calls: `POST <BACKEND_URL>` mit JSON-Body, Antwort `{ ok: bool, ... }`.

| action | Body | Antwort |
|---|---|---|
| `login` | `{action, username, password}` | `{ok, token, role, name, vaId}` |
| `next` | `{action, token, mode}` | `{ok, item, reference, stats}` · `item:null` = Queue leer |
| `submit` | `{action, token, mode, itemId, decision, rating, begruendung}` | `{ok, stats}` |
| `ci_get` | `{action, token}` (admin) | `{ok, days:{"YYYY-MM-DD":{status,kernblock,stunden?,musik,sport,notiz,gespeichert}}, heute, soll}` · `soll` = Inhalt von `checkin-soll.json` oder `null` |
| `ci_save` | `{action, token, datum, stunden, status, kernblock, musik, sport, notiz}` (admin) | `{ok, days, heute, soll}` · idempotent pro Datum, Fenster heute−7 T, Guards stunden↔kernblock (ab 3 h) und status↔kernblock; `stunden` Viertelstunden 0–24, optional (Alt-Client ohne Stunden → kernblock wie gesendet) |
| `ci_agenda` | `{action, token}` (admin) | `{ok, heute, stand, quelle, events:[{t,tag,s,e,sMs,eMs,allDay,farbe,fq,label,kal}], tasks:[{t,due,liste,notiz,id,lid}], warnungen, tasksFehler}` · Termine heute + morgen, offene Aufgaben fällig ≤ morgen |
| `ci_task_done` | `{action, token, lid, id, rueckgaengig?}` (admin) | `{ok, status, schon, due, completed?, um}` · setzt nur den Status (`completed`, mit `rueckgaengig:true` wieder `needsAction`); idempotent (`schon:true`, wenn der Status schon stimmt) |
| `t2_get` | `{action, token}` (admin) | `{ok, heute, jetzt, daten, auto, schichten}` · `daten` = `os-data/tablet2.json` (`start, timer.laeuft, tage{datum:{timer:[[sMs,eMs]], z:{games,folgen,videos,zigaretten}, typ?, aufstehzeit?, business_min?, games_korr?, workout?:{typ,um}}}, wochen{montag:{social?,ziel?,review_um?}}, leiter{kirei_ml, ziele[4]{name,ok}, erreicht{coaching,latzug}}`) · `auto` = `tracker-auto.json` (letzte 70 Tage) oder `null` · `schichten.tage{datum:[{s,e,sMs,eMs}]}` (DHL-Termine heute−8 bis morgen, 15 min gecacht) |
| `t2_save` | `{action, token, op, …}` (admin) | `{ok, heute, jetzt, daten}` · genau eine Änderung: `timer_start` · `timer_stop` (Sitzung an 04:00-Grenzen geteilt, max. 16 h) · `timer_verwerfen` · `sitzung_loeschen{datum,idx}` · `zaehler{datum,key,delta:±1}` · `setzen{datum,feld:typ\|aufstehzeit\|business_min\|games_korr,wert\|null}` · `workout{datum,erledigt,typ?}` (Typ sonst A/B im Wechsel) · `woche{montag,feld:social\|ziel\|review,wert}` · `leiter{feld:kirei_ml\|ziel1–4,wert}` · `ziel_name{nr,name}` · `erreicht{feld:coaching\|latzug,datum}` (einmalig); Tagesfelder heute−7 T, Wochen Vor-/diese/nächste Woche |
| `cl_get` | `{action, token}` (admin) | `{ok, jetzt, heute, geaendert, feed, feed_gesamt, aufgaben, ausblenden, journal}` · `feed` = neueste 80 aus `os-data/claude-live.json` (`[{id, ts, von, titel, text?, tabelle?{head,rows}, bilder?, videos?, dateien?, links?[{label,url}], session?}]`) · `aufgaben` = `{sessionId:{thema, chat?, status: wartet\|laeuft\|pausiert\|fertig\|fehler, stand?, ts, quelle, auf?, seit?, nachhaken?, bis?, bis_ca?, ab?, punkt?}}` (Zusatzfelder nur bei `wartet`: `auf` = Name, auf den Sandro wartet, fehlt er, wartet es auf Sandro; Daten als JJJJ-MM-TT; `punkt` = Kurzname in `PC-Bruecke/Offene-Punkte`; das Backend reicht sie unverändert durch) plus PC-Brücken-Aufträge als `pc-<auftrags-id>` (Status aus `PC-Bruecke/Ergebnisse/<id>.md`, eigene Meldung der Sitzung gewinnt, wenn neuer) · `journal` = `{gesamt, zu_bestaetigen[], rueckblick_faellig[], rueckblick_zu_bestaetigen[], bei_claude, fehler}` · halb synchronisierte Datei → `{ok:false, weich:true}` (die App zeigt den letzten Stand weiter) |
| `cl_media` | `{action, token, name, nur_link?}` (admin) | `{ok, name, groesse, link, mime?, b64?}` · Datei aus `os-data/claude-live-media/` (Name streng geprüft, kein Pfad); Bilder ≤ 6 MB und Videos mp4/webm ≤ 12 MB direkt als base64 (die App macht eine Blob-URL daraus), sonst nur Drive-Link · `{ok:false, fehlt:true}`, solange der Sync noch läuft |
| `cl_puls` | `{action, token, seq?, offen?{nr,projekt,v}}` (admin) | `{ok, jetzt, stapel{projekt, seq, sprung?{nr,seq,ts}, eintraege[{nr, projekt, typ: video\|bild\|vergleich\|link\|tabelle\|text, titel, stand: offen\|freigegeben\|aendern, notiz, fassung, v, aufgabe, bereich, frage, frist, frist_ca, seit, medien[{id,name,mime,groesse,teile,link,nur_link?}], text?, link?, tabelle?, anzeige?}], gezeigt[{… wie eintraege, nur_zeigen:true}], wartet, meldung?}, alle?, cl_stand}` · `eintraege` = nur offene Entscheidungen aus allen Projekten, Frist zuerst, dann am längsten wartend (seit v29) · `gezeigt` = auf Zuruf eingeblendet (15 min, ohne Entscheidung) · `wartet` = Dateinamen, deren Upload noch läuft (Befehl wartet bis 10 min) · alle ~3 s, solange Claude Live sichtbar ist · wendet neue Befehlsdateien aus Drive `PC-Bruecke/Live/` an (Format `PC-Bruecke/LIVE-FORMAT.md`), Zustand in `PC-Bruecke/Live/_stapel.json` (ScriptLock, ein Schreiber) · `alle` (alle Einträge mit Fassungen + Drive-Links) nur, wenn sich `seq` geändert hat · `offen` → `_gerade-offen.json` (nur bei Änderung geschrieben) · Medien nur aus der Ablage „Claude Code“, nie `.credentials`/„privat“ · `cl_stand` = Änderungszeit von `claude-live.json` (App lädt `cl_get` dann sofort nach) |
| `cl_datei` | `{action, token, id, teil}` (admin) | `{ok, teil, teile, groesse, b64}` · Teil (6 MB roh) eines Mediums, das im Stapel-Zustand vorkommt; bis 48 MB; die App lädt bis zu 4 Teile parallel, spielt als Blob-URL, lädt den nächsten Eintrag vor |
| `ej_get` | `{action, token}` (admin) | `{ok, heute, jetzt, eintraege:[{e, rm, st}]}` · `e` = Eintrag aus `os-data/entscheidungs-journal.json` (`id, titel, datum, entscheidung?, ziel, annahmen[], rechnung{kosten,nutzen,risiko,wahrscheinlichkeit?}, erfolgskriterium, rueckblick_datum, rueckblick?{ergebnis: ja\|nein\|teilweise, lehre, datum, rev}, rev, quelle?`) · `rm` = Sandros Rückmeldungen `{eintrag?, rueckblick?}` je `{art, kommentar, rev, ts}` — App-Tipps aus `entscheidungs-journal-sandro.json` plus mündliche Bestätigung aus `e.muendlich` (`{art:"passt", muendlich:true, wortlaut, via, rev, ts}`), je Teil gilt die neuere · `st.eintrag` = zu_bestaetigen\|bestaetigt\|kommentiert · `st.rueckblick` = ohne\|geplant\|faellig\|zu_bestaetigen\|abgeschlossen\|kommentiert |
| `ej_ack` | `{action, token, id, teil: eintrag\|rueckblick, art: passt\|kommentar\|rueckgaengig, kommentar?, rev}` (admin) | wie `ej_get` + `gespeichert` · `rev` = die Version, die Sandro gesehen hat — passt sie nicht mehr: `{ok:false, veraltet:true}`; `passt` auf einen noch leeren Rückblick wird abgewiesen (Kommentar geht) · schreibt nur `os-data/entscheidungs-journal-sandro.json` (LockService, Verlauf max. 3000) |

- `mode`: `review` \| `spotcheck` \| `screening`. `decision`: **`approve` \| `reject`** (keine `revision`-Option für den Reviewer).
- `item`: `{itemId, contentTyp, sourceSop, creatorId, creatorName, assetUrl, vaDecision?}` (`vaDecision` nur im Spot-Check).
- `reference`: `[{url, label}]` — Approved-/Persona-Referenz des Creators.
- `stats`: `{done, agreementPct, describedToday, neededToday, earningsToday}`.
- **Schreib-Mapping:** Review → `VA-Decision` (approve/reject) + `VA-Rating`/`VA-Begruendung`/`Reviewed-At` + `QC-Status` (approved/rejected) in `sheet-60`; **`Final-Decision` + Revision-Entscheidung gehören `sop-09-05`** (nicht der App). Spot-Check → `Sandro-Spot-Check`/`Sandro-Begruendung`. Screening → Score gegen `sheet-64:Ground-Truth-Decision` → `sheet-63`.
- **Regeln (Front-end erzwungen + Backend gegengeprüft):** Begründung Pflicht bei `reject` (bzw. bei Spot-Check-Abweichung); laufende Mindest-Quote `qc-begruendung-quote-prozent` (Default 30 %) über alle Entscheidungen.

## Dateien

```
qc-review/
├─ index.html        # App-Shell (Login + Review-Workspace)
├─ style.css         # Styling
├─ app.js            # Front-end-Logik (Demo + echte API), 3 Modi, Regeln
├─ live.js/live.css  # Claude Live (#live) + Entscheidungs-Journal (oben im Reiter Entscheidungen)
├─ README.md         # diese Datei
└─ backend/
   ├─ Code.gs        # Apps-Script-JSON-API (login/next/submit + Auth + Sheet-I/O)
   ├─ claudelive.gs  # cl_get/cl_media/ej_get/ej_ack (admin-only; liest os-data, schreibt nur Sandros Rückmeldungen)
   ├─ claudelive_flaeche.gs  # Helfer (Datei finden/prüfen) + PC-Brücken-Aufgaben in cl_get
   ├─ claudelive_stapel.gs   # Entscheidungen (Stapel): cl_puls/cl_datei, Befehle aus PC-Bruecke/Live, _stapel.json
   └─ appsscript.json# Apps-Script-Manifest
```
