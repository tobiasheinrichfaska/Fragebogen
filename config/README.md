# Kanzlei-Konfiguration

Name, offizielle Adresse der App und Adresse der Hilfeseiten gehören **nicht** ins öffentliche
Repo. Beim Build liest `vite.config.ts` die Datei `config/kanzlei.local.json`, falls es sie gibt,
sonst die neutrale `config/kanzlei.example.json` (leer). `kanzlei.local.json` ist per `.gitignore`
ausgeschlossen.

```json
{
  "kanzleiName": "Musterkanzlei",
  "appAddress": "https://fragebogen.example.org/",
  "explainerBase": "hilfe",
  "testAddress": "test/"
}
```

- Alle Angaben sind freiwillig.
- `appAddress`, `imprintAddress` und `privacyAddress` müssen mit `https://` beginnen. `explainerBase` und
  `testAddress` dürfen auch ein einfacher relativer Pfad sein (Buchstaben, Ziffern, `-`, `_`, `/`), zum
  Beispiel `hilfe` oder `test/`. Adressen dürfen weder Zugangsdaten noch `?` oder `#` enthalten. Eine
  ungültige Datei bricht den Build ab.
- `appAddress` wird in die PDF des Fragebogens gedruckt und verlinkt, nicht in die des Erfassungsblatts.
- `explainerBase` ist die Basis der Hilfeseiten: Mit dem im Formular eingefrorenen Pfad ergibt sie den
  Link „Wo finde ich das?“, zum Beispiel `hilfe/versicherungsnummer`. Ein relativer Pfad gilt ab dem
  Ordner der App (in einem Testordner `test/` also `test/hilfe/`); der Link erscheint dann nur, wenn die
  App über https läuft.
- `colors` (freiwillig) übernimmt die Farben der Kanzlei-Homepage: `accent` (Knöpfe, Links, gewählte
  Antwort; Pflicht, sobald `colors` da ist), `chosenBg` (Hintergrund einer gewählten Antwort),
  `infoBg` (Hinweiskästen), `accentDark` (Hauptfarbe im dunklen Modus), je als `#rrggbb`. Der Build
  lehnt eine Farbe ab, auf der Text nicht lesbar bliebe (Kontrast unter 4,5 : 1). Beispiel:
  `"colors": { "accent": "#1f5fa8", "chosenBg": "#e4eefa" }`.
- `testAddress` setzt auf der Startseite den Link „Testbereich (für Tester)“: ein einfacher relativer
  Pfad wie `test/` (Buchstaben, Ziffern, `-`, `_`, `/`) oder eine `https://`-Adresse. Er erscheint nur,
  wenn die App über https läuft – in einer heruntergeladenen Datei führte er ins Leere.
- `imprintAddress` und `privacyAddress` (freiwillig, seit 15.11.2026): Impressum und
  Datenschutzerklärung der Kanzlei-Homepage, je als `https://`-Adresse. Die App verlinkt beide unten
  auf jedem Bildschirm, auch auf dem Zugangshinweis; sie öffnen in einem neuen Tab. Der Build für den
  Upload schreibt sie auch unten in jede Hilfeseite (`dist/hilfe/`, `dist-test/hilfe/`). Ohne die
  Einträge verlinkt die App nichts.
- `accessNotice` (freiwillig, seit 13.11.2026) ist der Text, den die Online-Fassung vor dem Öffnen
  bestätigen lässt, z. B. „Ich bestätige, dass ich Mandant der Kanzlei … bin. Die Nutzung dieser
  Tools ist Mandanten vorbehalten.“ Mit „Antwort für die Zukunft merken“ merkt sich der Browser die
  Bestätigung (kein Cookie; „Alle Daten auf diesem Gerät löschen“ nimmt sie weg); ein geänderter Text
  wird neu gefragt. Eine heruntergeladene Datei fragt nicht. Ohne den Eintrag fragt die App nichts.

## Lokale Tests der Testseite (`tests.local.md`)

Tests, die DATEV-Lohnarten oder Felder von Lohn und Gehalt nennen, stehen in
`config/tests.local.md` (per `.gitignore` ausgeschlossen) und erscheinen nur auf der Testseite des
Testordners (`npm run build:test`). Format wie `manual_tests/`: Überschrift `# Bereich`, je Test
`## L-01: Titel`, darunter **Voraussetzungen:**, **Schritte:** (nummeriert) und **Erwartet:**
(Aufzählung). Nie echte Berater- oder Mandantennummern – nur erfundene.

## Übergabe an das Lohnprogramm (`export.local.json`)

Die Zuordnung „Antwort im Fragebogen → Maske und Feld im Lohnprogramm“ nennt die Felder des
Programms (für DATEV Lohn und Gehalt aus den DATEV-Unterlagen zum Stammdatenimport) und bleibt
deshalb **lokal**: `config/export.local.json` ist per `.gitignore` ausgeschlossen. Ohne diese Datei
hat der Build keine Übergabe. Mit ihr zeigt die Station „Kanzlei“ je Fragebogen das Erfassungsblatt
in der Reihenfolge der Programmmasken und bietet die Importdatei an (Lohn und Gehalt:
Kanzleiebene, Extras | Stammdatenimport).

**Nur drei Builds enthalten die Zuordnung:** der Kanzlei-Build (`npm run build:kanzlei`, Ausgabe
`dist-kanzlei/`), die Prüf-Vorschau (`npm run build:preview`, `dist-preview/`) und die Testfassung
(`npm run build:test`, `dist-test/`), die nur hinter der Anmeldung der Testzone online liegt. Die gehostete App für die Mandanten (`npm run build`) enthält sie nie; das
prüfen ein E2E-Test und vor dem Veröffentlichen der Job `package` (`deploy/README.md`).

Aufbau (eine Liste, je Formular eine Zuordnung; `formVersion` beschränkt sie auf eine Fassung, z. B.
die Sofortmeldung 0.2.0): siehe `src/logic/exportMapping.ts` und das frei erfundene Beispiel
`tests/fixtures/export/beispiel.json`. `howTo` steht neben dem Download (wo die Datei eingespielt
wird). Eine ungültige Datei bricht den Build ab;
ob sie zur Formularfassung passt, prüft die Kanzlei-Station und zeigt Abweichungen an.

Besondere Werte:

- `"blank": true`: Diesen Wert kennt nur die Kanzlei, z. B. die Lohnart des Mandanten. Ist er Teil
  eines Einzelfelds, wird der ganze Datensatz nicht übertragen. Das Erfassungsblatt zeigt ihn mit
  „selbst erfassen“.
- `"format": "factor"`: ein als Text getippter Steuerfaktor (`0,912` oder `0.912`), geschrieben mit
  Komma; anderer Text wird nicht übertragen und genannt.
- `"maxLength": 40`: So viele Zeichen nimmt das Feld im Lohnprogramm; ein längerer Wert wird nicht
  übertragen und genannt.
- `"spelling": { "<Wert>": "<Schreibweise>" }`: Werte, die das Programm anders schreibt; jeder andere
  Wert bleibt, wie er ist (anders als bei `map`, das einen fehlenden Wert als „keine Zuordnung“ nennt).
- `"companion": true`: Dieser Wert, z. B. der Monat „gültig ab“ eines Historienfelds, zählt nur
  zusammen mit den übrigen Werten des Felds.
- `"optional": true`: Das Unterfeld darf leer bleiben; das Programm ergänzt es selbst.
- `"input": "<id>"`: Den Wert trägt die Kanzlei je Fragebogen in der Station ein (`inputs`: Bezeichnung,
  Hilfe, `digits` [min, max] und/oder `options` (mit `digits` nur Vorschläge, jede passende Zahl geht),
  `default`, `defaultFrom` (Vorbelegung aus dem Fragebogen, z. B. die Betriebsnummer der Kasse, die die Person
  aus der Liste gewählt hat), `when`, `context` = Antworten, die beim
  Ausfüllen helfen). Beispiele: Lohnart des Mandanten, Betriebsnummer und KK-Nr. der Krankenkasse,
  Kürzel einer „anderen“ Konfession. Gefragt wird nur, solange ein Datensatz sie braucht. Leer zählt wie
  `blank`, auch ein geleertes Feld mit Vorbelegung; ein Wert, der nicht passt, sperrt die Importdatei.
- `"first": [ … ]`: der erste dieser Werte, der etwas ergibt (z. B. die genaue Zahl der
  Kinderfreibeträge hinter „mehr als 3“, sonst die gewählte Zahl).
- `"fits": { "derivation": "personengruppe", "when": …, "for": ["101"], "against": ["109", "110"] }`
  an einem Datensatz, der zu einer Art der Beschäftigung gehört (Krankenkasse, Pauschalsteuer): Er
  wird geschrieben, solange die Angabe (`when`) ihn verlangt. Steht der Vorschlag der App dagegen
  (`against`), oder verlangt nur der Vorschlag ihn (`for`), bleibt er weg und wird unter „Nicht
  übertragen“ genannt. So widerspricht sich die Datei nicht, wenn der Arbeitgeber z. B. „Minijob“
  gewählt hat, der Vorschlag aber 101 lautet.
- `"notes": { "<Wert>": "<Hinweis>" }`: Der Wert wird übertragen, aber mit Hinweis „im Importprotokoll
  prüfen“ (z. B. Personengruppe 120, die in der Werteliste der LuG-Feldbeschreibung V16.1 fehlt).
  Einen Vorschlag, den die App selbst mit „prüfen“ kennzeichnet, nennt sie ohne Eintrag hier unter
  „Vorschläge der App – bitte prüfen“ mit seiner Begründung.
- `"note": "<Hinweis>"`: derselbe Hinweis bei jedem Wert, den `notes` nicht nennt (z. B. auf welche
  Arbeitswoche sich die Urlaubstage beziehen; je Antwort über `first` und `when`).
- `"sum": ["<Feld>", …]`: die Summe mehrerer Zahlen- oder Betragsfelder mit zwei Nachkommastellen
  (z. B. die Wochenstunden aus den Stunden der festen Tage); ohne eine Antwort leer.

Einen Datensatz, den das Programm nach einem Datum, Monat oder Jahr auswählt (in der
Satzbeschreibung hinter „Sel“), immer mit diesem Feld zuordnen. Kann es im Fragebogen leer bleiben,
gehört dazu ein zweiter Datensatz mit `when` („nicht beantwortet“) und `blank`: So bleibt der
Datensatz weg und wird genannt.

**Mitarbeiter neu anlegen oder vorhandenen ergänzen** (Pflichtwahl in der Station): „neu anlegen“
schreibt die spezielle Satzbeschreibung `mitarbeiterNeu`, „vorhandenen ergänzen“ nur `mitarbeiterSel`
(legt nie einen Mitarbeiter an). So wird die Sofortmeldung als neuer Mitarbeiter eingespielt und der
Personalfragebogen später unter derselben Mitarbeiternummer ergänzt. Die Station zeigt Nummer, Name
und Eintritt zum Vergleich mit dem Lohnprogramm.

Eine Importdatei beendet und löscht nichts. Beim Ergänzen und bei einer Änderung des
Arbeitsverhältnisses nennt die Übergabe deshalb, was von Hand zu prüfen und zu beenden ist: das
Entgelt, Datensätze mit `fits`, die zu dieser Beschäftigung nicht gehören, und die Masken, in die
diese Datei nichts schreibt. Dafür braucht die Zuordnung keine eigene Angabe.

## Monatswerte an das Lohnprogramm (`monatswerte.local.json`)

So liest das Lohnprogramm die Werte eines Monats aus einer Textdatei. Die Angaben nennen Felder des
Programms und bleiben deshalb ebenso **lokal**; dieselben drei Builds enthalten sie, die öffentliche App
nie. Ohne die Datei bietet die Kanzlei-Station für die Monatsmeldung keine Importdatei an; der
Testbereich wird ohne sie nicht veröffentlicht. Aufbau: `src/logic/payrollFormat.ts`, frei erfundenes
Beispiel: `tests/fixtures/export/monatswerte.json`.

- `description`: Name und Zeilen der Formatbeschreibung, die das Programm einmal einliest.
- `columns`: die Spalten einer Zeile in ihrer Reihenfolge. `person`, `day` (Kalendertag), `absence`
  (Fehlgrund), `wage` (Lohnart), `hours` und `days` (eines Fehltags), `value` (Monatssumme) und `rate`
  (Stundensatz) kommen je genau einmal vor; `leer` bleibt leer.
- `absence`: die Kürzel des Programms für Urlaub und Krankheit.
- `numbers`: kleinste und größte Nummer für Berater (`advisor`), Mandant (`client`), Person und Lohnart
  (bei der Lohnart mehrere Bereiche).
- `howTo`: Hinweise in der Station, für das erste Mal (`once`) und für jeden Monat (`monthly`).
