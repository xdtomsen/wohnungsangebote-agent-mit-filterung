# ⚓ WG-Suche Hamburg

Ein Agent, der automatisch **WG-Gesucht** und **Kleinanzeigen** nach WG-Zimmern in
Hamburg durchsucht, nach deinen Kriterien filtert und bewertet und die Treffer auf
einer **Webseite** zeigt (GitHub Pages). Läuft auf GitHub etwa alle 30 Minuten,
ganz ohne eigenen Computer.

**Aktuelle Suche** (änderbar in `config.yaml`):

| Kriterium | Wert | Art |
|---|---|---|
| Ort | Hamburg | Suche |
| Art | WG-Zimmer | Filter |
| Miete | bis 650 € (Wunsch: 500–650 €) | Filter + Wunsch |
| Einzug | Juni/Juli 2027 | Wunsch → Reiter „Passend für Juli 2027“ |
| Mitbewohner | max. 5 (also bis 6er WG) | Wunsch |
| Anbindung | U-/S-Bahn im Stadtteil | Wunsch |
| Arbeitsweg | ≤ 6 km Luftlinie zum Ballindamm | Wunsch |
| Befristung | unbefristet bevorzugt; Zimmer, die vor Ende 2027 enden, fliegen raus | Filter + Wunsch |

*Filter* sortieren Inserate aus. *Wünsche* geben Häkchen (✓ 5/6) und bestimmen die Reihenfolge.

> **Öffentlich:** Alles in diesem Projekt kann jeder sehen. Passwörter und
> E-Mail-Adressen gehören **nur** in die GitHub-Secrets (siehe unten).
> Straßen und Hausnummern aus Inseraten werden absichtlich nicht gespeichert.

## Webseite einschalten (einmalig)

1. Im Repository oben auf **Settings** → links **Pages**.
2. Bei **Source** die Option **GitHub Actions** wählen.
3. Oben auf **Actions** → links **Wohnungs-Agent** → **Run workflow** → grüner Knopf **Run workflow**.
4. Nach 1–2 Minuten ist die Seite online: **https://xdtomsen.github.io/wohnungsangebote-agent-mit-filterung/**
   (der Link steht auch unter Settings → Pages).

## Suche ändern

`config.yaml` auf GitHub öffnen → Stift-Symbol → ändern → **Commit changes**.
Der Agent läuft danach sofort mit den neuen Einstellungen.

## Optional: E-Mail bei passenden Zimmern

Unter **Settings → Secrets and variables → Actions → New repository secret**:

| Name | Inhalt |
|---|---|
| `SMTP_USER` | Absender-Adresse (z. B. Gmail) |
| `SMTP_PASSWORD` | App-Passwort dieses Kontos |
| `EMAIL_TO` | Empfänger, mehrere mit Komma |

Sind alle drei gesetzt, kommt eine Mail, sobald ein Zimmer mit passendem Einzug auftaucht.

## Gut zu wissen

- Lage und Entfernung beziehen sich auf die **ungefähre Stadtteil-Mitte**.
  Die echte Fahrzeit zeigt der Knopf „Route zum Büro“.
- WG-Zimmer werden meist 4–8 Wochen vor Einzug inseriert. Für Juli 2027 wird es also
  ab etwa April/Mai 2027 spannend. Bis dahin zeigt „Alle Angebote“ den aktuellen Markt.
- Ändern WG-Gesucht oder Kleinanzeigen ihr Seitenlayout, werden evtl. keine Inserate mehr
  erkannt. Im Actions-Protokoll steht dann „keine Inserate erkannt“.
- Gibt es 60 Tage keine Änderung im Projekt, pausiert GitHub die Automatik.
  Dann unter **Actions** wieder aktivieren.
- Beide Portale erlauben in ihren Nutzungsbedingungen kein automatisches Auslesen.
  Der Agent fragt nur wenige Seiten pro halbe Stunde ab. Nutzung auf eigene Verantwortung.

## Lokal testen

```bash
pip install -r requirements.txt
python main.py
```
Danach `site/index.html` im Browser öffnen.

---
Karte: [Leaflet](https://leafletjs.com) (BSD-2), Kacheln © OpenStreetMap-Mitwirkende © CARTO.
