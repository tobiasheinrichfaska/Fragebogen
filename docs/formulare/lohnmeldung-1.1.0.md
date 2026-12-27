# Feldkatalog: Monatsmeldung: Lohn- und Gehaltsdaten

> Aus der Formulardefinition erzeugt. Nicht von Hand ändern: nach jeder Änderung der
> Definition `npm run catalogue` ausführen.

| Angabe | Wert |
| --- | --- |
| Formular | lohnmeldung, Version 1.1.0 |
| Status | Entwurf zur fachlichen Freigabe, noch nicht veröffentlicht |
| Gültigkeit | gilt für „Abrechnungsmonat“ ab 01.01.2026 |
| Stand | zuletzt überarbeitet am 26.12.2026 um 19:16 |
| Definition (SHA-256) | e28278d3b715832b4ddc058163cd2c8faf9400167ac30897bedc4dc690cf2a42 |
| Unterschrift | Einfache elektronische Unterschrift in der App genügt |
| Warum die Unterschrift in der App genügt | Für die Monatsmeldung schreibt das Gesetz keine Form vor. Deshalb genügt eine einfache elektronische Signatur – gezeichnet oder als getippter Name mit dem Namen der meldenden Person (Art. 3 Nr. 10 eIDAS-Verordnung). Sie zeigt, wer die Daten gemeldet hat. |
| Empfänger | Lohnabrechnende Stelle |

## Rollen

| Rolle | Unterschrift | Erforderlich | Name der unterzeichnenden Person | Bestätigungstext | Überschrift beim Ausfüllen |
| --- | --- | --- | --- | --- | --- |
| Arbeitgeber (arbeitgeber) | Pflicht | immer | aus „Meldende Person“ | Ich bestätige, dass diese Meldung für den Abrechnungsmonat vollständig und richtig ist. | Monatsmeldung des Arbeitgebers |

## Felder

### 1. Meldung

| Feld | Zuständig | Art | Eingabe möglich | Pflicht | Zweck |
| --- | --- | --- | --- | --- | --- |
| Abrechnungsmonat (abrechnungsmonat)<br>Hilfe: Der Monat, für den abgerechnet werden soll, zum Beispiel 11.2026. Haben Sie die Meldung des Vormonats eingelesen, ist er schon eingetragen. | Arbeitgeber | Monat; wird übernommen als der folgende Monat | immer | Pflicht | Lohnzahlungszeitraum (§ 4 Abs. 2 Nr. 1 LStDV) |
| Firma des Arbeitgebers (agFirma) | Arbeitgeber | Text; Stammdatum „firma“, kann im Stammdaten-Link gemerkt werden | immer | Pflicht | Zuordnung |
| Mandantennummer (mandantennummer)<br>Hilfe: Steht auf Schreiben und Abrechnungen Ihrer lohnabrechnenden Stelle und im Stammdaten-Link. | Arbeitgeber | Text, nur Ziffern; Stammdatum „mandantennummer“, kann im Stammdaten-Link gemerkt werden | immer | Pflicht | Zuordnung bei der lohnabrechnenden Stelle |
| Abgabe bis zum … des Monats (abgabetag)<br>Frage: Bis zu welchem Tag des Monats braucht Ihre lohnabrechnende Stelle die Meldung?<br>Hilfe: Den Tag nennt Ihnen Ihre lohnabrechnende Stelle. Steht er in Ihrem Stammdaten-Link, ist er schon eingetragen. | Arbeitgeber | Zahl, ganzzahlig, mindestens 1, höchstens 31; Stammdatum „abgabetag“, kann im Stammdaten-Link gemerkt werden | immer | optional | Termin der lohnabrechnenden Stelle für die Monatsmeldung |
| Meldende Person (ansprechpartner)<br>Frage: Wer gibt die Meldung ab und ist Ansprechperson für Rückfragen?<br>Hilfe: Ihr Vor- und Familienname. | Arbeitgeber | Text; Stammdatum „ansprechpartner“, kann im Stammdaten-Link gemerkt werden | immer | Pflicht | Rückfragen; Unterschrift mit Namen |
| Telefon (ansprechpartnerTelefon) | Arbeitgeber | Text, Telefonnummer mit Vorwahl; Stammdatum „ansprechpartnerTelefon“, kann im Stammdaten-Link gemerkt werden | immer<br>Warum: Für Rückfragen genügt ein Weg: Ohne E-Mail ist das Telefon Pflicht. | Pflicht, wenn „E-Mail“ leer ist | Rückfragen |
| E-Mail (ansprechpartnerEmail) | Arbeitgeber | Text, E-Mail-Adresse; Stammdatum „ansprechpartnerEmail“, kann im Stammdaten-Link gemerkt werden | immer<br>Warum: Für Rückfragen genügt ein Weg: Ohne Telefon ist die E-Mail Pflicht. | Pflicht, wenn „Telefon“ leer ist | Rückfragen |

### 2. Lohntabelle

| Feld | Zuständig | Art | Eingabe möglich | Pflicht | Zweck |
| --- | --- | --- | --- | --- | --- |
| Lohntabelle (lohntabelle)<br>Frage: Was soll für diesen Monat abgerechnet werden?<br>Hilfe: Eine Zeile je Person, auch Neue und Ausscheidende; eine Spalte je Lohnart. Haben Sie die Meldung des Vormonats eingelesen, stehen Personen, Gehälter und Stundensätze schon da. Tragen Sie Stunden, Urlaub und Krankheit als Summe ein, oder öffnen Sie bei der Person den Kalender: Dann rechnet die App die Summen aus. Bei Stundenlohn zählen Urlaub und Krankheit mit dem Stundenlohn, außer Sie tragen dort einen eigenen Satz ein. Bei Gehalt genügen die Tage im Kalender. Bei Krankheit bitte nur die Tage, nie eine Diagnose. | Arbeitgeber | Lohntabelle (je Person eine Zeile, je Lohnart eine Spalte), höchstens 100 Zeilen; Stammdatum „lohnarten“, kann im Stammdaten-Link gemerkt werden | immer | Pflicht | Lohnabrechnung des Abrechnungsmonats (§ 41 EStG, § 28f SGB IV); Urlaubskonto und Entgeltfortzahlung (§ 11 BUrlG, § 3 EFZG), nur die Art der Fehlzeit, keine Diagnose |

### 3. Nachträge für den Vormonat

| Feld | Zuständig | Art | Eingabe möglich | Pflicht | Zweck |
| --- | --- | --- | --- | --- | --- |
| Nachträge für den Vormonat (fragVormonat)<br>Frage: Gibt es Werte, die noch für den Vormonat abgerechnet werden sollen, zum Beispiel vergessene Stunden oder Zuschläge? | Arbeitgeber | Ja/Nein; vorbelegt: Nein; wird nicht aus einer anderen Datei übernommen | immer | Pflicht | Lohnabrechnung des Abrechnungsmonats (§ 41 EStG, § 28f SGB IV) |
| Nachträge für den Vormonat (lohntabelleVormonat)<br>Frage: Was soll noch für den Vormonat abgerechnet werden?<br>Hilfe: Dieselbe Tabelle für den Vormonat. Tragen Sie nur ein, was in der letzten Meldung fehlte; wer keinen Nachtrag hat, bleibt leer. Eine falsch gemeldete Angabe beschreiben Sie bitte bei den Besonderheiten. | Arbeitgeber | Lohntabelle (je Person eine Zeile, je Lohnart eine Spalte), höchstens 100 Zeilen; wird nicht aus einer anderen Datei übernommen | erst wenn „Nachträge für den Vormonat“ mit „Ja“ beantwortet ist<br>Warum: Nur wenn es Nachträge für den Vormonat gibt, kommt diese Seite. | Pflicht | Nachträgliche Abrechnung des Vormonats (§ 41 EStG, § 28f SGB IV) |

### 4. Besonderheiten

| Feld | Zuständig | Art | Eingabe möglich | Pflicht | Zweck |
| --- | --- | --- | --- | --- | --- |
| Besonderheiten (besonderheiten)<br>Frage: Gibt es Besonderheiten in diesem Monat?<br>Hilfe: Neue Beschäftigte melden Sie bitte vor dem ersten Arbeitstag mit dem Personalfragebogen, in Branchen mit Sofortmeldepflicht mit der Sofortmeldung – nicht erst mit dieser Meldung. Hierher gehören zum Beispiel der letzte Arbeitstag beim Austritt, ab wann ein neues Gehalt oder ein neuer Stundensatz gilt, eine neue Anschrift oder Bankverbindung, weitere Fehlzeiten (Kind krank, unbezahlter Urlaub, Mutterschutz, Elternzeit), ein Arbeitsunfall, eine von Dritten verursachte Krankheit oder am ersten Krankheitstag noch gearbeitet. Bitte keine Diagnosen. Eine Pfändung oder Abtretung schicken Sie bitte sofort an die lohnabrechnende Stelle, nicht erst mit dieser Meldung; bei einer Pfändung ist die Erklärung als Drittschuldner binnen zwei Wochen fällig (§ 840 ZPO). | Arbeitgeber | Text, mehrzeilig; wird nicht aus einer anderen Datei übernommen | immer | optional | Lohnabrechnung des Abrechnungsmonats (§ 41 EStG, § 28f SGB IV) |

## Abhängigkeiten

Eingerückte Angaben beruhen auf der Angabe darüber und werden erst abgefragt, wenn diese sie öffnet, in der Reihenfolge des Formulars. Fällt die Voraussetzung später weg, bleibt die Antwort bis zur Unterschrift erhalten (sie kommt zurück, wenn die Voraussetzung wieder gilt), wird aber nicht mit unterschrieben.

- Nachträge für den Vormonat (Arbeitgeber; unabhängig)
  - Nachträge für den Vormonat (Arbeitgeber; Ebene 1) – erst wenn „Nachträge für den Vormonat“ mit „Ja“ beantwortet ist

Alle übrigen Angaben sind unabhängig.

## Hinweise zur Kenntnisnahme

### Bis wann die Meldung gebraucht wird

- Kenntnisnahme durch: Arbeitgeber
- Art: wird in der App gelesen und bestätigt
- Stand: 01.11.2026

> Die Beiträge zur Sozialversicherung sind am drittletzten Bankarbeitstag des Monats fällig; der Beitragsnachweis muss zwei Arbeitstage vorher bei den Krankenkassen sein (§ 23 Abs. 1, § 28f Abs. 3 SGB IV). Bitte geben Sie die Meldung deshalb bis zu dem Tag ab, den Ihre lohnabrechnende Stelle Ihnen nennt.

### Arbeitszeit aufzeichnen

- Kenntnisnahme durch: Arbeitgeber
- Art: wird in der App gelesen und bestätigt
- Stand: 13.11.2026

> Für Minijobs (nicht im Privathaushalt) und in den Branchen nach § 2a SchwarzArbG müssen Beginn, Ende und Dauer der täglichen Arbeitszeit spätestens bis zum siebten Tag nach dem Arbeitstag aufgezeichnet und zwei Jahre aufbewahrt werden (§ 17 MiLoG). Arbeitszeit über acht Stunden je Werktag ist immer aufzuzeichnen (§ 16 Abs. 2 ArbZG); nach der Rechtsprechung des Bundesarbeitsgerichts ist die gesamte Arbeitszeit aller Beschäftigten zu erfassen (Beschluss vom 13.09.2022 – 1 ABR 22/21). Diese Meldung ersetzt die Aufzeichnungen nicht.

### Datenschutz

- Kenntnisnahme durch: Arbeitgeber
- Art: wird in der App gelesen und bestätigt
- Stand: 27.12.2026

> Die Meldung enthält Angaben über Ihre Beschäftigten, auch Krankheitstage. Verantwortlich dafür ist der Arbeitgeber; er gibt sie an die lohnabrechnende Stelle, damit Lohnsteuer und Sozialversicherungsbeiträge richtig abgerechnet werden (Art. 6 Abs. 1 Buchst. b und c, für Krankheitstage Art. 9 Abs. 2 Buchst. b DSGVO). Tragen Sie bitte nur ein, was für die Abrechnung nötig ist, und schützen Sie die PDF oder den Link beim Versand am besten mit einem Kennwort; die App bietet es an.
>
> Ihre eigenen Kontaktdaten dienen den Rückfragen zu dieser Meldung. Verantwortlich dafür ist Ihr Arbeitgeber; sind Sie selbst der Arbeitgeber, ist es die lohnabrechnende Stelle. Rechtsgrundlage ist Ihr Arbeitsvertrag oder der Vertrag über die Lohnabrechnung (Art. 6 Abs. 1 Buchst. b DSGVO), sonst das berechtigte Interesse, Rückfragen klären zu können (Art. 6 Abs. 1 Buchst. f DSGVO). Die Kontaktdaten der Verantwortlichen stehen in deren Datenschutzinformation. Die Meldung wird aufbewahrt, solange gesetzliche Fristen es verlangen (unter anderem § 28f SGB IV, § 41 EStG). Sie haben die Rechte nach Art. 15 bis 18, 21 und 77 DSGVO und, soweit die Verarbeitung auf einem Vertrag mit Ihnen beruht, das Recht, die von Ihnen bereitgestellten Angaben in einem gängigen, maschinenlesbaren Format zu erhalten (Art. 20 DSGVO).
>
> Diese App versendet nichts; die Angaben verlassen das Gerät nur als Datei oder als Link, die Sie selbst weitergeben. Damit eine versehentliche Unterbrechung nichts kostet, merkt sich die Online-Fassung einen angefangenen Fragebogen im Browser dieses Geräts – bis Sie eine PDF oder einen Zwischenstand speichern oder den Fragebogen schließen oder verwerfen; sonst wird er nach 7 Tagen beim nächsten Öffnen gelöscht. Beim Aufruf der Seite verarbeitet der Webserver wie bei jeder Website technische Zugriffsdaten (siehe Datenschutzerklärung der Website).

## Verknüpfung der Teile

Keine.

## Prüfregeln

Keine.

## Zuordnung getrennt eingegangener Teile

Keine.

## Was dieser Fragebogen nicht abdeckt

- Die Meldung ersetzt keine Arbeitszeitaufzeichnung (z. B. § 17 MiLoG); sie fasst nur zusammen, was abgerechnet werden soll.
- Neue und ausscheidende Personen und geänderte Gehälter und Stundensätze zeigt die Lohntabelle; Einzelheiten wie der letzte Arbeitstag gehören zu den Besonderheiten. Pfändungen gehen sofort und gesondert an die lohnabrechnende Stelle; die Fragebögen für neue Beschäftigte und die Bescheinigungen beim Austritt kommen gesondert.
- Zu Urlaub und Krankheit meldet sie die Tage, bei Stundenlohn auch die ausgefallenen Stunden; Durchschnitte und Entgeltfortzahlung berechnet die Lohnabrechnung.
- Die Lohntabelle fasst höchstens 100 Personen und 20 Lohnarten; weitere Werte kommen gesondert.

## Sonderfälle, die Abschließen und Weitergeben sperren

Keine.

## Rechtliche Hinweise

- Die Unterschrift in dieser App ist eine einfache elektronische Signatur (Art. 3 Nr. 10 eIDAS-Verordnung).
- Die Monatsmeldung ist keine Arbeitszeitaufzeichnung nach § 17 MiLoG oder § 16 ArbZG; die Aufzeichnungen bleiben beim Arbeitgeber.
- Steuerklasse, Kinderfreibeträge und Kirchensteuermerkmal ruft die lohnabrechnende Stelle elektronisch ab (§ 39e EStG); Arbeitsunfähigkeitszeiten gesetzlich Versicherter ruft sie bei der Krankenkasse ab (§ 109 SGB IV).
- Krankheitstage sind Gesundheitsdaten (Art. 9 DSGVO); gemeldet werden nur die Tage oder ausgefallenen Stunden, nie eine Diagnose.
