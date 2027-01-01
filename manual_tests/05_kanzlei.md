# Station Kanzlei: Eingänge zusammenführen

Die Abläufe in der App – Einlesen, Zusammenführen, Entscheidungen, PDF zur Ablage,
Vorschläge und die Übergabe an Lohn und Gehalt bis zur Importdatei – laufen automatisch in
`tests/e2e/handtests/05_kanzlei.spec.ts`. Hier bleibt, was nur in DATEV Lohn und Gehalt geht. Nur
erfundene Daten und ein Testmandant.

## MT-68: Übergabe an Lohn und Gehalt – Importdatei einspielen (nur Kanzlei-Build mit Zuordnung)

**Einstieg:** [Kanzlei mit vollständigem Personalfragebogen öffnen](start:kanzlei-personalfragebogen-vollstaendig)
– die Kanzlei-Station mit einem eingelesenen Personalfragebogen (Erika Musterfrau, Beginn
02.11.2026, 2.500,00 €, Personalnummer 42).

**Testbereich:** Die Importdatei lässt sich auch dort erstellen; eingespielt wird sie nur in der
Kanzlei (Testmandant).

**Voraussetzungen:**

- Kanzlei-Build mit `config/export.local.json`: `npm run build:kanzlei` (im
  Testbereich ist die Zuordnung schon geladen).
- **Ein Testmandant** in Lohn und Gehalt, nie ein echter Mandant.

**Schritte:**

1. Unter „Übergabe an DATEV Lohn und Gehalt“ bei „Mandantennummer“ die Nummer des Testmandanten
   eintragen.
2. Bei „Mitarbeiternummer“ eine Nummer eintragen, die im Testmandanten frei ist.
3. „neu anlegen“ wählen.
4. Bei „Lohnart für das Monatsentgelt“ die Lohnart aus dem Testmandanten eintragen.
5. „Betriebsnummer der Krankenkasse“ mit der Krankenkasse im Testmandanten vergleichen.
   - **Danach:** _Nicht offensichtlich:_ Sie ist aus dem Fragebogen schon eingetragen (Techniker
     Krankenkasse, 15027365).
6. Bei „KK-Nr. der Krankenkasse beim Mandanten“ die Nummer aus dem Testmandanten eintragen.
7. **„Importdatei herunterladen“** klicken.
   - **Danach:** Die Sicherheitsfrage fragt, ob die Mitarbeiternummer beim Mandanten noch frei ist.
8. **„Ja, geprüft – Datei herunterladen“** klicken.
   - **Danach:** Die Importdatei wird heruntergeladen.
9. In Lohn und Gehalt auf Kanzleiebene Extras | Stammdatenimport die Datei wählen.
10. Auf Mandantenebene das Protokoll (Mandant | Ausgeben | Protokolle, „Stammdaten-Import-Prot.“)
    ansehen.
    - **Danach:** Der Mitarbeiter ist angelegt; das Protokoll zeigt die übernommenen Felder.
      Krankenkasse und Gehalt (mit der eingetragenen Lohnart) sind übernommen. _Nicht
      offensichtlich:_ Die Krankenkasse muss beim Testmandanten schon angelegt sein, sonst lehnt
      Lohn und Gehalt sie ab. Fehlerhafte Felder nennt nur das Protokoll von Lohn und Gehalt.

**Erwartet:**

- Variante Rentner (Altersvollrente vor der Regelaltersgrenze): Personengruppe 120 wird übertragen
  und steht unter „Übertragen, bitte im Importprotokoll prüfen“. **Bitte im Protokoll nachsehen, ob
  Lohn und Gehalt die 120 annimmt**; die Feldbeschreibung V16.1 führt sie nicht.
- Danach den Testmitarbeiter wieder löschen.

## MT-70: Sofortmeldung zuerst, Personalfragebogen später zum selben Mitarbeiter

**Einstieg:** [Kanzlei mit Sofortmeldung öffnen](start:kanzlei-sofortmeldung-personalnummer) – die
Kanzlei-Station mit einer eingelesenen Sofortmeldung (Erika Musterfrau, Personalnummer 42). In
Schritt 7 öffnet ein zweiter Startlink den Personalfragebogen derselben Person.

**Testbereich:** nur in der Kanzlei – braucht einen Testmandanten in Lohn und Gehalt.

**Voraussetzungen:** Fassung mit der Zuordnung `config/export.local.json` (im Testbereich schon geladen;
lokal `npm run build:kanzlei`), **ein Testmandant** in Lohn und Gehalt, nie ein echter Mandant.

**Schritte:**

1. Unter „Übergabe an DATEV Lohn und Gehalt“ bei „Mandantennummer“ die Nummer des Testmandanten
   eintragen.
2. Bei „Mitarbeiternummer“ eine Nummer eintragen, die im Testmandanten frei ist, und sie notieren.
3. „neu anlegen“ wählen.
4. **„Importdatei herunterladen“** klicken.
   - **Danach:** Die Sicherheitsfrage erscheint.
5. **„Ja, geprüft – Datei herunterladen“** klicken.
   - **Danach:** Die Importdatei wird heruntergeladen.
6. In Lohn und Gehalt auf Kanzleiebene Extras | Stammdatenimport die Datei einspielen.
   - **Danach:** Der Mitarbeiter ist mit Name, Anschrift und persönlichen Angaben angelegt.
7. [Kanzlei mit Personalfragebogen öffnen](start:kanzlei-personalfragebogen-vollstaendig) klicken
   und **„Laden“** wählen.
   - **Danach:** Die Kanzlei-Station zeigt den Personalfragebogen derselben Person.
8. Bei „Mandantennummer“ die Nummer des Testmandanten eintragen.
9. Bei „Mitarbeiternummer“ die Nummer aus Schritt 2 eintragen.
10. „vorhandenen Mitarbeiter ergänzen“ wählen.
    - **Danach:** Die Zeile „Bitte in DATEV Lohn und Gehalt vergleichen: Mitarbeiter … ist …“ nennt
      Name und Eintritt. Darunter steht „Frühere Einträge beendet die Datei nicht“ mit einer Liste.
11. Den Mitarbeiter in Lohn und Gehalt aufrufen und mit dieser Zeile vergleichen.
    - **Danach:** Es ist dieselbe Person.
12. **„Importdatei herunterladen“** klicken.
    - **Danach:** Die Sicherheitsfrage fragt, ob die Nummer zu dieser Person gehört.
13. **„Ja, geprüft – Datei herunterladen“** klicken.
14. Die Datei in Lohn und Gehalt einspielen (Extras | Stammdatenimport).
    - **Danach:** Derselbe Mitarbeiter ist ergänzt; es gibt keinen zweiten. Was vorher dort stand und
      in der Liste genannt ist, steht noch da.
15. Gegenprobe: Bei „Mitarbeiternummer“ eine Nummer eintragen, die es im Testmandanten nicht gibt.
16. **„Importdatei herunterladen“** klicken.
17. **„Ja, geprüft – Datei herunterladen“** klicken.
18. Die Datei in Lohn und Gehalt einspielen.
    - **Danach:** **Bitte festhalten, was das Protokoll meldet** – erwartet ist ein Fehler
      „Mitarbeiter nicht gefunden“ und kein neu angelegter Mitarbeiter (in der DATEV-Beschreibung
      nicht ausdrücklich beschrieben).

**Erwartet:**

- _Nicht offensichtlich:_ Den Personalfragebogen **nicht zweimal** zum selben Mitarbeiter
  einspielen: Lohn und Gehalt legt Bezüge/Abzüge dann ein zweites Mal an (Auswahl nach „Gültig ab“
  und Bezug/Abzug-Nr.). Aus demselben Grund läuft nach einer Änderung (z. B. Gehaltserhöhung) das alte
  Entgelt weiter, bis es dort von Hand beendet wird.

## MT-137: Monatsmeldung an Lohn und Gehalt – Monatswerte einlesen

**Einstieg:** [Kanzlei mit Monatsmeldung öffnen](start:kanzlei-monatsmeldung) – die Kanzlei-Station mit einer
eingelesenen Monatsmeldung für November 2026 (33 Erika Musterfrau mit Stundenlohn, 34 Tobias Beispiel und
35 Max Beispiel mit Gehalt).

**Testbereich:** Die Dateien lassen sich auch dort erstellen; eingelesen werden sie nur in der Kanzlei
(Testmandant).

**Voraussetzungen:**

- Kanzlei-Build mit `config/monatswerte.local.json`: `npm run build:kanzlei` (im Testbereich schon geladen).
- **Ein Testmandant** in Lohn und Gehalt, nie ein echter Mandant, mit den Mitarbeitern 33 und 34 und den
  Lohnarten 1000 (Stunden), 1100 (Zuschlag), 1200 (Urlaub) und 1300 (Krankheit). Hat er andere Nummern, füllen
  Sie auf der Startseite eine eigene Monatsmeldung mit seinen Nummern aus und lesen sie in der Station ein.

**Schritte:**

1. Unter „Monatswerte an DATEV Lohn und Gehalt“ bei „Beraternummer“ die eigene Beraternummer eintragen.
2. Bei „Mandantennummer“ die Nummer des Testmandanten eintragen.
   - **Danach:** Der Kasten „Noch keine Importdatei“ verschwindet.
3. „Zum ersten Mal: Formatbeschreibung“ aufklappen.
4. **„Formatbeschreibung herunterladen“** klicken und die Datei so einlesen, wie es darüber steht (nur
   einmal je Kanzlei).
   - **Danach:** Das Format steht in der Liste des Assistenten.
5. **„Werte ansehen“** klicken.
   - **Danach:** Unter 33 Erika Musterfrau stehen 12,00 Std. zu 14,50 € und die Tage 03.11., 04.11. und
     17.11.
6. **„Importdatei 11/2026“** klicken und die Datei beim Testmandanten so einlesen, wie es darunter steht.
   - **Danach:** Das Protokoll nennt keinen abgewiesenen Satz. **Bitte festhalten, was es sonst meldet.**
7. In der Monatserfassung und im Kalender von Mitarbeiter 33 und 34 nachsehen.
   - **Danach:** Die Werte sind dieselben wie unter „Werte ansehen“.
8. Für Mitarbeiter 33 eine Probeabrechnung ansehen.
   - **Danach:** Stundenlohn, Urlaub und Krankheit sind mit 14,50 € gerechnet, jede Stunde nur einmal.

**Erwartet:**

- _Nicht offensichtlich:_ Die Gehälter stehen nicht in der Datei, weil Lohn und Gehalt sie schon kennt. Die
  Station nennt sie unter „Nicht in der Datei“ zum Vergleich.
- Der Weg ist nach der Beschreibung des Herstellers gebaut und noch nie ausprobiert. Lohn und Gehalt darf die
  Datei also auch ablehnen; dann hilft das Protokoll bei der Korrektur.
- Die Testwerte danach wieder löschen.
