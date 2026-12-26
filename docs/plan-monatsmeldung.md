# Plan: Monatsmeldung als Tabelle

Stand: 26.12.2026. Entscheidungen von Tobias vom selben Tag. Gebaut wird nach dem Abschluss der
laufenden Bearbeitung (zweiter Audit, Ablauf-Hinweise, Weitergabe per Link, Stammdaten-Link).
Ersetzt die Seiten „Mitarbeitende“, „Werte des Abrechnungsmonats“ und „Nachträge“ des Entwurfs
`form-drafts/lohnmeldung/0.1.0.json`; Kopf, Unterschrift und „Besonderheiten“ bleiben.

## Entschieden

- **Tabelle:** eine Zeile je Person (Personalnummer, Name), eine Spalte je Lohnart (Nummer,
  Bezeichnung). Beispiele: 34 Tobias, Gehalt (2000) 1.500,00 €; 33 Max, Stundenlohn (1000)
  10 Std., 15,00 €/Std.
- **Stundensatz:** eigene Spalte neben den Stunden, vorbelegt mit dem Wert des Vormonats.
- **Kalender:** bei Stundenlohn wahlweise. Stunden je Tag, mehrere Einträge an einem Tag möglich.
  Die Summe steht in der Tabelle, dort nicht änderbar, nur über „bearbeiten“ (öffnet den Kalender).
- **Urlaub und Krankheit:** eigene Spalten, ebenfalls mit dem Kalender verknüpft. Bei Gehalt je eine
  Spalte (Tage). Bei Stundenlohn daneben eine Spalte für den Krankheitslohn, mit eigener Lohnart.
- **Lohnarten:** Die Kanzlei gibt sie je Mandant im Stammdaten-Link vor; der Arbeitgeber kann
  Spalten ergänzen, auch ohne Nummer.
- **Übergabe ans Lohnprogramm:** erst die Tabelle, danach die Importdatei. Dafür fehlt noch die
  Beschreibung des Imports der Monatswerte.

## Daraus abgeleitet (Vorschlag, beim Testen zu bestätigen)

- **Urlaub bei Stundenlohn** wie Krankheit: daneben eine Spalte Urlaubslohn mit eigener Lohnart.
- **Ein Kalendereintrag** besteht aus Stunden und Art (gearbeitet, Urlaub, krank, bei weiteren
  Stunden-Lohnarten auch diese, z. B. ein Zuschlag). So passt „4 Std. gearbeitet, 4 Std. krank“ auf
  einen Tag. Aus denselben Einträgen kommen alle Summen der Zeile: Stunden, Krankheitsstunden,
  Urlaubs- und Kranktage.
- **Halbe Urlaubstage** wie bisher; bei Gehalt genügt das Antippen der Tage (U, H, K).
- **Wechsel zurück zur Eingabe von Hand** fragt nach und behält die Summe.
- **Folgemonat:** Personen (ohne Ausgeschiedene), Spalten, Gehälter und Stundensätze kommen aus der
  Meldung des Vormonats; Stunden, Kalender und Fehltage sind leer. Ein geänderter Betrag zeigt den
  Vormonatswert.
- **Nachträge für den Vormonat:** eine zweite, gleich aufgebaute Tabelle hinter einer Ja/Nein-Frage.
- **Handy:** je Person eine Karte mit den Lohnarten untereinander statt der breiten Tabelle.
- **PDF:** die Tabelle im Querformat, der Kalender je Person darunter, die Namen auf jeder Seite.
- **Grenze:** Die Meldung ist keine Arbeitszeitaufzeichnung (§ 17 MiLoG: Beginn, Ende und Dauer).

## Bausteine

1. Feldtyp „Lohntabelle“ in der Engine: Spalten sind Daten des Fragebogens, nicht des Formulars.
   Werte als Text wie überall, Prüfung je Spaltenart (Betrag, Stunden, Satz, Tage, Anzahl).
2. Kalender mit mehreren Einträgen je Tag; Summen rechnet die Logik, nie die Oberfläche.
3. Oberfläche: Tabelle am Rechner (Tastatur wie in einer Tabellenkalkulation: Tab, Eingabe, Pfeile),
   Karten am Handy, Kalender als eigene Seite je Person.
4. Übernahme aus dem Vormonat und Spalten aus dem Stammdaten-Link.
5. PDF, Kanzlei-Ansicht, Prüfhinweise (Stunden ohne Satz, Person ohne Wert, mehr als 24 Std. am Tag).
6. Entwurf 0.2.0 im Testbereich, Tests und Fangnetze, danach Importdatei.
