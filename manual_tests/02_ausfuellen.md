# 02 – Ausfüllen (Interview)

Alle Tests verwenden die **Sofortmeldung** und erfundene Daten.

Die übrigen Tests dieses Bereichs – Rollenwahl, Interview, ungültige Eingaben, „Vorerst
überspringen“, Zusammenfassung, Zwischenstand, Warnung beim Schließen, alle Daten löschen, Angaben
übernehmen, Verwerfen und der angefangene Fragebogen im Browser – laufen automatisch in
`tests/e2e/handtests/02_ausfuellen.spec.ts`. Hier bleibt, was nur ein echtes Handy zeigt.

## MT-118: Tastatur und Kalender des Handys beim Datum

**Einstieg:** Auf einem **iPhone** (Safari) und, wenn vorhanden, einem **Android-Handy** (Chrome)
den Testordner öffnen,
[Zusammenfassung des Arbeitgebers öffnen](start:sofortmeldung-arbeitgeber-zusammenfassung) – der
Arbeitgeber hat alles ausgefüllt, aber noch nicht abgeschlossen.

**Voraussetzungen:** Ein iPhone und, wenn vorhanden, ein Android-Handy.

**Schritte:**

1. Tippen Sie beim „Tag der Beschäftigungsaufnahme“ auf **„ändern“**.
   - **Danach:** Die Frage „An welchem Tag beginnt die Beschäftigung?“ erscheint; im Feld steht
     „02.11.2026“.
2. Tippen Sie in das Datumsfeld.
   - **Danach:** _Nicht offensichtlich:_ Die Tastatur zeigt nur Ziffern und ein Komma (das iPhone
     bietet Webseiten keine Zifferntastatur mit Punkt).
3. Löschen Sie das Datum im Feld.
4. Tippen Sie mit dieser Tastatur <kbd>2,11,2026</kbd>.
   - **Danach:** _Nicht offensichtlich:_ Jedes Komma erscheint sofort als Punkt: Im Feld steht
     „2.11.2026“ (iPhone-Testberichte vom 01.11. und 04.11.2026).
5. Tippen Sie auf den **Kalender-Knopf** rechts neben dem Feld.
   - **Danach:** Der Datumswähler des Geräts öffnet sich, und zwar auf dem 02.11.2026 – dem Tag,
     der im Feld steht. Die Seite zoomt dabei **nicht** heran.
6. Wählen Sie einen anderen Tag, z. B. den 9. November.
   - **Danach:** Der gewählte Tag steht als „TT.MM.JJJJ“ im Feld, z. B. „09.11.2026“.
7. [Geburtsdatum der Person öffnen](start:sofortmeldung-person-ab-geburtsdatum) tippen und
   **„Öffnen“** wählen.
   - **Danach:** Die Frage „Wann sind Sie geboren?“ erscheint, das Feld ist leer.
8. Tippen Sie auf den Kalender-Knopf.
   - **Danach:** _Nicht offensichtlich:_ Tage nach heute sind beim Geburtsdatum grau und nicht
     wählbar.
9. Stellen Sie als Jahr „1965“ ein.
   - **Danach:** _Nicht offensichtlich:_ Auf dem iPhone kommt man zum Jahr über einen Tipp auf
     **„Monat Jahr ›“** oben im Kalender – dann erscheinen Drehräder für Monat und Jahr; 1965 ist
     mit wenigen Wischern erreicht. Auf Android tippt man im Kalender oben auf die **Jahreszahl**
     und bekommt eine Jahresliste.

**Erwartet:**

- Dass der Kalender dem Feld folgt und beim Geburtsdatum keinen Tag nach heute zulässt, prüft ein
  automatischer Test. Hier zählt, wie Tastatur und Datumswähler des echten Geräts aussehen und sich
  bedienen lassen.

## MT-136: Mit Tastatur und Bildschirmleser ausfüllen

**Einstieg:** Am Computer den Testordner öffnen,
[Zusammenfassung des Arbeitgebers öffnen](start:sofortmeldung-arbeitgeber-zusammenfassung) – der
Arbeitgeber hat alles ausgefüllt, aber noch nicht abgeschlossen.

**Voraussetzungen:** Ein Windows-PC mit dem kostenlosen Bildschirmleser **NVDA** (oder ein Mac mit
**VoiceOver**, ein iPhone mit VoiceOver). Bildschirmleser einschalten. Die Maus bleibt liegen.

**Schritte:**

1. Mit <kbd>Tab</kbd> zum Knopf **„ändern“** beim „Wirtschaftsbereich“ gehen und <kbd>Enter</kbd>
   drücken.
   - **Danach:** Der Bildschirmleser liest sofort die neue Frage „In welchem Wirtschaftsbereich
     arbeitet die Person?“ vor. _Nicht offensichtlich:_ Die Frage selbst hat den Fokus, aber keinen
     farbigen Rahmen – sie ist kein Knopf.
2. Einmal <kbd>Tab</kbd> drücken (bei einem Erklärvideo-Link zweimal).
   - **Danach:** Der Fokus steht auf der gewählten Antwort „Baugewerbe“; der Bildschirmleser sagt
     „Optionsfeld, aktiviert“ (oder ähnlich) und „1 von 12“.
3. Zweimal <kbd>Pfeil nach unten</kbd> drücken.
   - **Danach:** Der Fokus wandert zu „Personenbeförderungsgewerbe“. _Nicht offensichtlich:_ Die Pfeile
     wählen noch nichts aus – die Frage bleibt stehen, „Baugewerbe“ bleibt gewählt.
4. <kbd>Leertaste</kbd> drücken.
   - **Danach:** „Personenbeförderungsgewerbe“ ist gewählt, und die App geht zurück zur Zusammenfassung;
     der Bildschirmleser liest „Zusammenfassung“ vor.
5. Mit <kbd>Tab</kbd> zum Knopf **„ändern“** bei der „Betriebsnummer des Arbeitgebers“ gehen,
   <kbd>Enter</kbd> drücken, im Feld eine Ziffer löschen und <kbd>Enter</kbd> drücken.
   - **Danach:** Unter dem Feld steht „Die Betriebsnummer hat genau 8 Ziffern.“, und der
     Bildschirmleser liest es vor.
6. Mit <kbd>Umschalt</kbd>+<kbd>Tab</kbd> das Feld verlassen und mit <kbd>Tab</kbd> wieder hinein.
   - **Danach:** _Nicht offensichtlich:_ Der Bildschirmleser nennt das Feld „ungültig“ und liest
     die Fehlermeldung mit der Frage vor.
7. Die gelöschte Ziffer wieder eintippen und <kbd>Enter</kbd> drücken.
   - **Danach:** Die Zusammenfassung erscheint, der Bildschirmleser liest „Zusammenfassung“ vor.
8. Mit <kbd>Tab</kbd> zum Knopf **„Unterbrechen – zur Übersicht (Angaben bleiben erhalten)“**
   gehen und <kbd>Enter</kbd> drücken.
   - **Danach:** Die Übersicht erscheint, und der Bildschirmleser liest ihre Überschrift „Wer füllt
     jetzt aus?“ vor, nicht den Seitenanfang.
9. Mit <kbd>Tab</kbd> zum Knopf **„Weitermachen“** beim Arbeitgeber gehen und <kbd>Enter</kbd>
   drücken.
   - **Danach:** _Nicht offensichtlich:_ Auch der erste Schritt nach dem Öffnen bekommt den Fokus –
     der Bildschirmleser liest die noch offene Frage „Welche Personalnummer hat die Person?“ vor,
     nicht den Seitenanfang.

**Erwartet:**

- Alle neun Schritte geht auch ein automatischer Test durch und prüft, welchen Namen, welche Rolle
  und welchen Zustand der Browser einem Bildschirmleser übergibt. Hier zählt nur, was ein echter
  Bildschirmleser daraus vorliest.
- _Nicht offensichtlich:_ In einer Tabelle (z. B. „Andere Beschäftigungen“ im
  Personalfragebogen) wählen die Pfeiltasten bei einer Auswahl sofort aus – dort führt eine
  Antwort nicht gleich weiter. Ein Fehler im Kalender der Monatsmeldung wird wie bei einem Feld als
  „ungültig“ vorgelesen.
- _Nicht offensichtlich:_ Wird in einer Tabelle eine Zeile mit „… entfernen“ entfernt, steht der
  Fokus danach auf der Zeile, die nachrückt (bei der letzten Zeile auf der neuen letzten, ohne Zeile
  auf der Frage); der Bildschirmleser liest deren Überschrift vor, z. B. „Kind 2“. Auf der Seite
  „Stammdaten-Link“ wird ein falscher Wert ebenso als „ungültig“ mit seiner Meldung vorgelesen.
