# Trading Journal

Desktop-App für dein privates Trading-Journal. Läuft komplett offline auf deinem Mac, ohne Konto und ohne Cloud.

## Installieren (fertige App)

1. Zip entpacken und **Trading Journal** in den Ordner *Programme* ziehen.
2. Öffnen. Die App hat kein kostenpflichtiges Apple-Zertifikat, deshalb blockiert macOS den ersten Start.
   Dann: **Systemeinstellungen → Datenschutz & Sicherheit → Dennoch öffnen**.

`arm64` ist für Macs mit M-Chip, `x64` für Macs mit Intel-Chip.

## Bedienen

- **⌘N** neuer Trade, **⌘S** speichern.
- **⌘V** fügt einen Screenshot aus der Zwischenablage ein, auch direkt von der Übersicht aus (legt dann einen neuen Trade an).
  Mit **⌃⇧⌘4** kopiert macOS einen Bildausschnitt in die Zwischenablage. Ziehen und Auswählen gehen auch.
- Ein Trade ohne Ergebnis gilt als **offen** und zählt nicht in die Statistik.
- **R** = Ergebnis ÷ Risiko. Das Ergebnis trägst du selbst ein, inklusive Gebühren.

## Prop-Rechner

Simuliert eine Evaluation (Gewinnziel, Drawdown, Tageslimit, Consistency-Regel) für jede Positionsgröße und zeigt,
mit wie vielen MNQ die Chance am höchsten ist. Die Regeln deiner Firma und deine Trefferquote trägst du selbst ein
oder übernimmst deine Werte aus dem Journal. Das Ergebnis ist nur so gut wie diese Werte.

## Daten

`~/Library/Application Support/Trading Journal/journal/` enthält `journal.json` und den Ordner `screenshots`.
Unter *Daten & Backup* kannst du alles in einen Ordner kopieren. Zum Wiederherstellen App beenden und
den Inhalt des Backups in diesen Ordner legen.

## Entwickeln

```bash
npm install
npm start
npm test
npm run package:mac
```

Klick-Test unter Linux (braucht Playwright): `xvfb-run -a node test/ui.js`

Unter Linux gepackte Apps müssen vor dem Start auf M-Chip-Macs noch signiert werden (`rcodesign sign "Trading Journal.app"`).
