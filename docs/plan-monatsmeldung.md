# Plan: Monatsmeldung als Tabelle

Stand: 26.12.2026. Entscheidungen von Tobias vom selben Tag. Erprobt als Entwurf 0.2.0 im
Testbereich, am selben Tag als Fassung 1.0.0 veröffentlicht. Die Importdatei ist seit dem 29.12.2026 gebaut, im Lohnprogramm aber noch nicht erprobt. Ersetzt die Seiten „Mitarbeitende“, „Werte des Abrechnungsmonats“ und „Nachträge“ des Entwurfs
0.1.0 (heute `tests/fixtures/forms/lohnmeldung/0.1.0.json`); Kopf, Unterschrift und „Besonderheiten“ bleiben.

## Entschieden

- **Tabelle:** eine Zeile je Person (Personalnummer, Name), eine Spalte je Lohnart (Nummer,
  Bezeichnung). Beispiele: 34 Tobias, Gehalt (2000) 1.500,00 €; 33 Max, Stundenlohn (1000)
  10 Std., 15,00 €/Std.
- **Stundensatz:** eigene Spalte neben den Stunden, vorbelegt mit dem Wert des Vormonats.
- **Kalender:** bei Stundenlohn wahlweise. Stunden je Tag, mehrere Einträge an einem Tag möglich.
  Die Summe steht in der Tabelle, dort nicht änderbar, nur über „bearbeiten“ (öffnet den Kalender).
- **Urlaub und Krankheit:** eigene Spalten, ebenfalls mit dem Kalender verknüpft. Bei Gehalt je eine
  Spalte (Tage). Bei Stundenlohn daneben eine Spalte für den Krankheitslohn, mit eigener Lohnart.
- **Satz bei Urlaub und Krankheit** (Tobias, 26.12.2026): der Stundenlohn der Lohnart 1000 (gibt es die Nummer
  nicht, der ersten Stundenspalte) oder ein eigener Satz, einzutragen in der Tabelle oder im Kalender. Er bleibt
  für den nächsten Monat stehen und sagt dann „unverändert“ oder „geändert, bisher …“.
- **Gehalt:** Urlaub und Krankheit nur als Tage im Kalender, ohne Lohnart, Stunden und Satz. Oben wählt man
  „Urlaub“, „halber Urlaubstag“ oder „krank“, ein Tipp trägt es ein, derselbe Tipp noch einmal leert den Tag;
  aus den Spalten „Urlaub“ und „Krank“ geöffnet, ist das schon gewählt. Über „Kalender“ in der Zeile gilt „der
  Reihe nach“: jeder Tipp wechselt, Urlaub, halber Urlaubstag, krank, leer (27.12.2026).
- **Lohnarten:** Die Kanzlei gibt sie je Mandant im Stammdaten-Link vor; der Arbeitgeber kann
  Spalten ergänzen, auch ohne Nummer.
- **Vergleich mit dem Vormonat:** Bei Gehalt und Stundensatz, die im Lohnprogramm hinterlegt sind, steht
  „unverändert“, „geändert, bisher …“, „neu“ oder „entfallen“ (beim Ausfüllen, in der Zusammenfassung, bei
  der Kanzlei und in der PDF).
- **Summen zum Abgleich:** je Lohnart, je Person und das Gesamtbrutto, in der PDF und in der Zusammenfassung.
- **Übergabe ans Lohnprogramm:** erst die Tabelle, danach die Importdatei (nächster Abschnitt).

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
- **Gesamtbrutto:** nur aus den Werten der Meldung. Stunden mal Stundensatz;
  Zuschläge mit dem Prozentsatz, den ihre Bezeichnung nennt („Nachtzuschlag 25 %“). Was keinen Betrag hat,
  steht als „nicht enthalten“ darunter.
- **Grenze:** Die Meldung ist keine Arbeitszeitaufzeichnung (§ 17 MiLoG: Beginn, Ende und Dauer).

## Importdatei (Tobias, 29.12.2026: „Setze beides um“)

Zu finden in der Kanzlei-Station unter „Monatswerte an …“, nur in der Testfassung und im Kanzlei-Build. Den
Aufbau der Zeilen beschreibt `config/monatswerte.local.json` (lokal), die Regeln stehen in
`src/logic/payrollImport.ts`:

- **Monatssummen:** eine Zeile je Person und Lohnart. Der Stundensatz der Meldung geht immer mit.
- **Urlaub und Krankheit:** eine Zeile je Kalendertag, bei Stundenlohn mit Stunden, Lohnart und Satz, bei
  Gehalt nur der Tag. Für einen Krankheitstag verlangt das Programm Stunden, auch bei Gehalt: Dafür gibt es ein
  freiwilliges Feld, sonst bleibt der Tag weg und wird genannt.
- **Gehalt steht nie in der Datei**, weil es im Programm hinterlegt ist und sonst doppelt gezahlt würde. Ist es
  geändert, neu oder entfallen, nennt es die Station zum Eintragen von Hand.
- **Nachträge** sind eine eigene Datei für den Vormonat, nur mit Summen.
- **Fehlende Nummern** (Berater, Mandant, Person, Lohnart) trägt die Kanzlei ein. Vorher gibt es keine Datei: Eine
  halbe Datei verleitet dazu, später eine zweite einzulesen, dann stünden Werte doppelt.
- **Nichts wird geraten:** Was die Datei nicht enthält, steht unter „Nicht in der Datei“.

## Bausteine

1. Feldtyp „Lohntabelle“ in der Engine: Spalten sind Daten des Fragebogens, nicht des Formulars.
   Werte als Text wie überall, Prüfung je Spaltenart (Betrag, Stunden, Satz, Tage, Anzahl).
2. Kalender mit mehreren Einträgen je Tag; Summen rechnet die Logik, nie die Oberfläche.
3. Oberfläche: Tabelle am Rechner (Tastatur wie in einer Tabellenkalkulation: Tab, Eingabe, Pfeile),
   Karten am Handy, Kalender als eigene Seite je Person.
4. Übernahme aus dem Vormonat und Spalten aus dem Stammdaten-Link.
5. PDF, Kanzlei-Ansicht, Prüfhinweise (Stunden ohne Satz, Person ohne Wert, mehr als 24 Std. am Tag).
6. Entwurf 0.2.0 im Testbereich, Tests und Fangnetze, Fassung 1.0.0; danach Importdatei.
