# Plan: Auszahlung, reine Änderung, Urlaubsgeld, Speichern als Link

Stand: 01.01.2027. Wünsche von Tobias vom selben Tag. **Gebaut und veröffentlicht** (sein Wort: „ja, baue alle
vier Punkte und stelle sie in den Testbereich“, beide offenen Fragen „ja“; danach „ja, veröffentliche 1.8.0 und stelle
alles live“). Die ersten drei Punkte stehen in der Fassung 1.8.0 des Personalfragebogens, der vierte in der App und gilt
damit für alle Fragebögen und Fassungen.

## 1. Der Arbeitgeber entscheidet über die Auszahlung

Heute wird nur die Person gefragt (`zahlungsweg`).

- Neue freiwillige Frage im Teil des Arbeitgebers: „Wie zahlen Sie den Lohn aus?“ – Überweisung, bar oder
  „Das entscheidet die Person“ (= leer). Sie gilt meist für den ganzen Betrieb und geht deshalb auch in den
  Stammdaten-Link und in eine Vorlage.
- **bar:** Die Person wird nach Auszahlung und Konto nicht gefragt.
- **Überweisung:** „bar“ steht nicht mehr zur Wahl. Die Person gibt ihr Konto an oder reicht es nach.
- **leer:** Die Person entscheidet wie heute.
- Hat die Person zuerst ausgefüllt und anders gewählt, sagt das ein Prüfhinweis. Ihre Antwort bleibt stehen.

## 2. Reine Änderung: Versicherungsnummer statt Grunddaten

Heute füllt die Person bei einer Änderung (`agAnlass`) denselben Bogen aus wie bei einer Neueinstellung.

- Die Person sieht „Änderung“ aus dem Teil des Arbeitgebers. Fängt sie selbst an, wird sie danach gefragt.
- **Gleich nach dem Namen kommt die Versicherungsnummer.** Der Arbeitgeber darf sie bei einer Änderung schon
  eintragen, denn er hat sie in der Lohnabrechnung. Dann wird die Person nicht danach gefragt.
- **Entfallen:** Namensbestandteile, Geburtsname, Geburtsort, Geburtsland, Geschlecht, Staatsangehörigkeit,
  Anschrift, Telefon, E-Mail, Auszahlung und Konto, Schul- und Berufsabschluss.
- Dafür eine Frage: „Hat sich bei Ihnen etwas davon geändert?“ (Name, Anschrift, Kontakt, Bankverbindung,
  Staatsangehörigkeit, Abschluss, nichts davon). Nur Angekreuztes wird gefragt.
- **Das Geburtsdatum bleibt als einzige Grundangabe.** Daran hängen die Altersgrenze in der Beurteilung und die
  Unterschrift der Eltern bei Minderjährigen. Es wird aus der Versicherungsnummer vorgeschlagen und nur bestätigt;
  ungefragt übernommen wird es nicht, weil das Datum in der Nummer vom echten abweichen kann.
- **Nummer nicht bekannt:** Dann kommen die Grunddaten wie bei einer Neueinstellung.
- **Bleiben:** Status, Rente, weitere Beschäftigungen, Krankenversicherung, Kinder und Steuer. Davon hängt die
  Beurteilung ab, oder die Änderung kann sie verschieben (Wechsel vom Minijob in eine versicherungspflichtige
  Beschäftigung).
- **Kanzlei:** Nicht Gefragtes heißt „unverändert, nicht gefragt“, nicht „fehlt“. Die Übergabe ans Lohnprogramm
  schreibt dafür nichts und schlägt „vorhandenen ergänzen“ vor. Der Tätigkeitsschlüssel behält die Stellen für
  die Abschlüsse aus dem Lohnprogramm.

## 3. Urlaubsgeld

Es gibt Urlaubsgeld heute nur als Art der Einmalzahlung; bei den Zuschlägen fehlt es.

- Zuschläge bekommen „Urlaubsgeld (je Urlaubstag oder Stunde)“.
- Die Frage nach den Einmalzahlungen nennt Urlaubs- und Weihnachtsgeld als Beispiele.
- Ein Hinweis, wenn Urlaubsgeld an beiden Stellen steht.
- Die Hinweise zu den Entgeltgrenzen lesen einen Zuschlag in Prozent heute als Anteil am ganzen Monatslohn. Für
  Urlaubsgeld wäre das falsch, denn es fällt nur für Urlaubstage an. Es zählt dort mit den Urlaubstagen im Jahr;
  ist der Betrag nicht lesbar, steht „prüfen“.

## 4. Jederzeit als Link speichern

Heute führt der Weg über „Unterbrechen“, „Link erstellen“, die Kennwortfrage und „Kopieren“.

- **Ein Knopf „Als Link speichern“ auf jeder Seite:** jede Frage, Tabelle, Hinweis, Zusammenfassung, Abschluss,
  Übersicht und Fertig-Seite, in jedem Fragebogen.
- Was gerade getippt ist, geht mit. Ist die Eingabe noch nicht gültig, sagt die Seite das.
- Der Link öffnet an der Stelle, an der es weitergeht, nicht erst in der Übersicht.
- Mit oder ohne Kennwort wie heute, einmal je Sitzung gefragt. Nach dem Kopieren oder Teilen gilt der Stand als
  gespeichert.
- **Ein Link ist eine Momentaufnahme.** Spätere Änderungen brauchen einen neuen Link; die Seite sagt das.
- **Nicht von selbst in der Adresszeile:** Sonst stünden alle Angaben im Verlauf des Browsers, oft auch auf
  anderen Geräten.
- **Die Länge reicht.** Gemessen mit erfundenen Angaben, Grenze 64.000 Zeichen:

  | Fragebogen                                 | Zeichen |
  | ------------------------------------------ | ------- |
  | Personalfragebogen vollständig, gezeichnet | 3.650   |
  | Austritt, Dienstwagen, Eigenbeleg          | 2.859   |
  | Monatsmeldung, 30 Personen mit Kalender    | 3.122   |
  | Monatsmeldung, 100 Personen mit Kalender   | 7.418   |

- **Folge: Keine veröffentlichte Fassung wird mehr entfernt.** Ein Link trägt die Antworten, nicht das Formular;
  fehlt der App die Fassung, lässt er sich nicht öffnen. Regel 3 in `forms/README.md` erlaubt das Entfernen heute
  und wird geändert.
- **Ausgenommen:** der Eingang der Kanzlei mit mehreren Dateien. Dort bleibt es bei PDF und Datei.

## Reihenfolge

1. Speichern als Link (App, sofort für alle Fragebögen nutzbar).
2. Neue Fassung des Personalfragebogens mit Auszahlung, Urlaubsgeld und reiner Änderung als Entwurf im
   Testbereich; dazu Fälle in `tests/faelle/`, die Fangnetze und die Zuordnung zum Lohnprogramm.
3. Live erst auf Ansage von Tobias.

## Offen

1. Darf der Arbeitgeber die Versicherungsnummer bei einer Änderung selbst eintragen? Vorschlag: ja.
2. Sollen bei einer Änderung auch Anschrift, Konto und Abschlüsse entfallen, solange die Person nichts ankreuzt?
   Vorschlag: ja.
