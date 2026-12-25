# Feldkatalog: Dienstwagen: Überlassung

> Aus der Formulardefinition erzeugt. Nicht von Hand ändern: nach jeder Änderung der
> Definition `npm run catalogue` ausführen.

| Angabe | Wert |
| --- | --- |
| Formular | dienstwagen, Version 1.3.0 |
| Status | Entwurf zur fachlichen Freigabe, noch nicht veröffentlicht |
| Gültigkeit | gilt für „Angaben gelten ab“ ab 01.01.2026 |
| Stand | zuletzt überarbeitet am 25.12.2026 um 08:23 |
| Definition (SHA-256) | 067927dcac438dbeba7df33775370760045ed39ddd85b81da1ae57388282261c |
| Unterschrift | Einfache elektronische Unterschrift in der App genügt |
| Warum die Unterschrift in der App genügt | Für diese Angaben schreibt das Gesetz keine Form vor. Deshalb genügt eine einfache elektronische Signatur – gezeichnet oder als getippter Name (Art. 3 Nr. 10 eIDAS-Verordnung). Nur einen Verzicht auf die Nutzung erklärt die Person auf Papier, weil die Finanzverwaltung ihn „schriftlich“ verlangt (BMF-Schreiben vom 03.03.2022 Rz. 20). |
| Empfänger | Lohnabrechnende Stelle |

## Rollen

| Rolle | Unterschrift | Erforderlich | Name der unterzeichnenden Person | Bestätigungstext | Überschrift beim Ausfüllen |
| --- | --- | --- | --- | --- | --- |
| Arbeitgeber (arbeitgeber) | Pflicht | immer | – | Ich bestätige die Angaben zu Fahrzeug und Überlassung. | Angaben des Arbeitgebers |
| Beschäftigte Person (person) | Pflicht | immer | – | Ich versichere, dass meine Angaben richtig sind. Einen Umzug oder einen Wechsel der Tätigkeitsstätte teile ich meinem Arbeitgeber unverzüglich mit. | Angaben der beschäftigten Person |

## Felder

### 1. Arbeitgeber und beschäftigte Person

| Feld | Zuständig | Art | Eingabe möglich | Pflicht | Zweck |
| --- | --- | --- | --- | --- | --- |
| Firma des Arbeitgebers (agFirma)<br>Hilfe: So, wie sie auf dem Briefkopf steht. | Arbeitgeber | Text; Stammdatum „firma“, kann im Stammdaten-Link gemerkt werden | immer | Pflicht | Zuordnung |
| Familienname der beschäftigten Person (agFamilienname) | Arbeitgeber | Text, höchstens 30 Zeichen | immer<br>Belegt Beschäftigte Person vor („Familienname“): liegt dessen abgeschlossener Teil vor, steht die Angabe schon da, wird gefragt und bleibt änderbar<br>Warum: Steht schon im abgeschlossenen Teil der beschäftigten Person; hier zum Prüfen vorbelegt. | Pflicht | Zuordnung; Abgleich mit der Angabe der Person |
| Vornamen der beschäftigten Person (agVorname) | Arbeitgeber | Text, höchstens 30 Zeichen | immer<br>Belegt Beschäftigte Person vor („Vornamen“): liegt dessen abgeschlossener Teil vor, steht die Angabe schon da, wird gefragt und bleibt änderbar<br>Warum: Steht schon im abgeschlossenen Teil der beschäftigten Person; hier zum Prüfen vorbelegt. | Pflicht | Zuordnung; Abgleich mit der Angabe der Person |
| Personalnummer (agPersonalnummer)<br>Hilfe: Nur wenn schon vergeben. | Arbeitgeber | Text | immer | optional | Zuordnung in der Lohnabrechnung |
| Angaben gelten ab (agAngabenAb)<br>Frage: Ab welchem Tag gelten diese Angaben?<br>Hilfe: Bei einer neuen Überlassung der erste Tag der Überlassung; bei geänderten Bedingungen der Tag der Änderung. | Arbeitgeber | Datum | immer | Pflicht | Beginn, ab dem die Lohnabrechnung diese Angaben anwendet |

### 2. Fahrzeug

| Feld | Zuständig | Art | Eingabe möglich | Pflicht | Zweck |
| --- | --- | --- | --- | --- | --- |
| Amtliches Kennzeichen (agKennzeichen)<br>Hilfe: Zum Beispiel „KA-AB 1234“, bei einem Elektrofahrzeug „KA-AB 1234E“. | Arbeitgeber | Text, amtliches Kennzeichen | immer | Pflicht | Zuordnung |
| Marke und Modell (agFahrzeug) | Arbeitgeber | Text | immer | Pflicht | Zuordnung des Fahrzeugs |
| Datum der Erstzulassung (agErstzulassung)<br>Hilfe: Zulassungsbescheinigung Teil I, Feld B. | Arbeitgeber | Datum, spätestens heute | immer | Pflicht | Bemessungsgrundlage (§ 6 Abs. 1 Nr. 4 Satz 2 EStG, R 8.1 Abs. 9 Nr. 1 Satz 6 LStR) |
| Inländischer Listenpreis bei Erstzulassung (agListenpreis)<br>Hilfe: Unverbindliche Preisempfehlung des Herstellers einschließlich Umsatzsteuer, ohne Sonderausstattung – nicht der gezahlte Preis, auch bei Gebraucht- oder Leasingfahrzeugen. Rabatte zählen nicht. | Arbeitgeber | Betrag in Euro | immer | Pflicht | Bemessungsgrundlage (§ 6 Abs. 1 Nr. 4 Satz 2 EStG, R 8.1 Abs. 9 Nr. 1 Satz 6 LStR) |
| Werkseitige Sonderausstattung (agSonderausstattung)<br>Hilfe: Einschließlich Umsatzsteuer; 0, wenn keine. Nicht: Freisprecheinrichtung, zweiter Reifensatz, später eingebaute Teile. | Arbeitgeber | Betrag in Euro | immer | Pflicht | Bemessungsgrundlage (§ 6 Abs. 1 Nr. 4 Satz 2 EStG, R 8.1 Abs. 9 Nr. 1 Satz 6 LStR) |
| Antrieb (agAntrieb)<br>Hilfe: Zulassungsbescheinigung Teil I, Feld 10. | Arbeitgeber | Auswahl: Verbrennungsmotor, Hybrid ohne Stecker, Plug-in-Hybrid (extern aufladbar), reines Elektrofahrzeug, Brennstoffzelle (Wasserstoff) | immer | Pflicht | Bemessungsgrundlage (§ 6 Abs. 1 Nr. 4 Satz 2 EStG, R 8.1 Abs. 9 Nr. 1 Satz 6 LStR); geringerer Ansatz für Elektro- und Hybridfahrzeuge |
| Kauf- oder Leasingbeginn beim Arbeitgeber (agAnschaffung)<br>Hilfe: Entscheidet, bis zu welchem Listenpreis der Ansatz mit einem Viertel gilt (60.000, 70.000 oder 100.000 €). | Arbeitgeber | Datum | erst wenn bei „Antrieb“ „reines Elektrofahrzeug“ oder „Brennstoffzelle (Wasserstoff)“ gewählt ist<br>Warum: Nur bei Fahrzeugen ohne CO2-Ausstoß: Bis zu welchem Listenpreis der Viertel-Ansatz gilt, knüpft das Gesetz an die Anschaffung (§ 52 Abs. 12 Satz 4 bis 6 EStG). Ob der geringere Ansatz bei Beschäftigten überhaupt gilt, entscheidet die erste Überlassung (eigene Frage weiter unten); ob die Finanzverwaltung bei Beschäftigten auch für die Preisgrenze auf die erste Überlassung abstellt, ist nicht geklärt. | Pflicht | Preisgrenze des Viertel-Ansatzes (§ 6 Abs. 1 Nr. 4 Satz 2 Nr. 3, § 52 Abs. 12 Satz 4 bis 6 EStG) |
| CO2-Emission (agCo2)<br>Hilfe: Übereinstimmungsbescheinigung (CoC) Ziffer 49.4, gewichteter kombinierter Wert. | Arbeitgeber | Zahl, ganzzahlig, in g/km, mindestens 0, höchstens 500 | erst wenn bei „Antrieb“ „Plug-in-Hybrid (extern aufladbar)“ gewählt ist<br>Warum: Ein Plug-in-Hybrid wird nur bei geringem CO2-Ausstoß oder ausreichender elektrischer Reichweite geringer angesetzt (§ 6 Abs. 1 Nr. 4 Satz 2 EStG). | Pflicht | Bemessungsgrundlage (§ 6 Abs. 1 Nr. 4 Satz 2 EStG, R 8.1 Abs. 9 Nr. 1 Satz 6 LStR) |
| Elektrische Reichweite (agReichweite)<br>Hilfe: CoC Ziffer 49.5.2, elektrische Reichweite innerorts. | Arbeitgeber | Zahl, ganzzahlig, in km, mindestens 0, höchstens 1500 | erst wenn bei „Antrieb“ „Plug-in-Hybrid (extern aufladbar)“ gewählt ist<br>Warum: Ein Plug-in-Hybrid wird nur bei geringem CO2-Ausstoß oder ausreichender elektrischer Reichweite geringer angesetzt (§ 6 Abs. 1 Nr. 4 Satz 2 EStG). | Pflicht | Bemessungsgrundlage (§ 6 Abs. 1 Nr. 4 Satz 2 EStG, R 8.1 Abs. 9 Nr. 1 Satz 6 LStR) |

### 3. Überlassung

| Feld | Zuständig | Art | Eingabe möglich | Pflicht | Zweck |
| --- | --- | --- | --- | --- | --- |
| Überlassen ab (agUeberlassenAb) | Arbeitgeber | Datum, nicht vor „Datum der Erstzulassung“ | immer | Pflicht | Geldwerter Vorteil nach der 1-%-Regelung (§ 8 Abs. 2 Satz 2, § 6 Abs. 1 Nr. 4 Satz 2 EStG) |
| Überlassen bis (agUeberlassenBis)<br>Hilfe: Nur wenn bekannt oder bei Rückgabe. | Arbeitgeber | Datum, nicht vor „Überlassen ab“ | immer | optional | Geldwerter Vorteil nach der 1-%-Regelung (§ 8 Abs. 2 Satz 2, § 6 Abs. 1 Nr. 4 Satz 2 EStG) |
| Privatnutzung erlaubt (agPrivatnutzung)<br>Frage: Darf die Person das Fahrzeug privat nutzen?<br>Hilfe: Dann gilt die 1-%-Regelung: monatlich 1 % des Listenpreises (bei Elektro-, Brennstoffzellen- und Plug-in-Hybridfahrzeugen unter Bedingungen weniger). | Arbeitgeber | Ja/Nein | immer | Pflicht | Geldwerter Vorteil nach der 1-%-Regelung (§ 8 Abs. 2 Satz 2, § 6 Abs. 1 Nr. 4 Satz 2 EStG) |
| Erste Tätigkeitsstätte zugeordnet (agErsteTaetigkeitsstaette)<br>Frage: Hat die Person eine erste Tätigkeitsstätte?<br>Hilfe: Erste Tätigkeitsstätte ist die ortsfeste betriebliche Einrichtung – Ihre, die eines verbundenen Unternehmens oder eines Kunden –, der Sie die Person dauerhaft zugeordnet haben, meist im Arbeitsvertrag. Fehlt eine solche Zuordnung, ist es die Einrichtung, an der sie dauerhaft arbeitstäglich, an zwei vollen Tagen je Woche oder mit mindestens einem Drittel ihrer Arbeitszeit arbeiten soll (§ 9 Abs. 4 EStG). | Arbeitgeber | Auswahl: Ja, Nein – z. B. Außendienst mit wechselnden Einsatzorten | immer | Pflicht | Ort der Fahrten, für die 0,03 % je Entfernungskilometer gelten (§ 8 Abs. 2 Satz 3, § 9 Abs. 4 EStG) |
| Anschrift der ersten Tätigkeitsstätte (agErsteTaetigkeitsstaetteAnschrift)<br>Frage: Wo ist die erste Tätigkeitsstätte der Person?<br>Hilfe: Die Anschrift der betrieblichen Einrichtung, z. B. „Musterstraße 1, 12345 Musterstadt“. Die Person sieht sie bei der Frage nach ihren Fahrten. | Arbeitgeber | Text | erst wenn bei „Erste Tätigkeitsstätte zugeordnet“ „Ja“ gewählt ist<br>Warum: Die erste Tätigkeitsstätte legt der Arbeitgeber fest (§ 9 Abs. 4 EStG); die Person braucht ihre Anschrift, um die Entfernung zu nennen. | Pflicht | Ort der Fahrten, für die 0,03 % je Entfernungskilometer gelten (§ 8 Abs. 2 Satz 3, § 9 Abs. 4 EStG); die Person misst die Entfernung dorthin |
| Fahrten zwischen Wohnung und erster Tätigkeitsstätte erlaubt (agFahrtenWohnung)<br>Frage: Darf die Person mit dem Fahrzeug zwischen Wohnung und erster Tätigkeitsstätte fahren?<br>Hilfe: Gemeint ist die erste Tätigkeitsstätte, die Sie eben genannt haben. | Arbeitgeber | Ja/Nein | erst wenn bei „Erste Tätigkeitsstätte zugeordnet“ „Ja“ gewählt ist<br>Warum: Ohne erste Tätigkeitsstätte gibt es keine Fahrten dorthin, für die 0,03 % je Entfernungskilometer anzusetzen wären (§ 8 Abs. 2 Satz 3 EStG). | Pflicht | Fahrten zwischen Wohnung und erster Tätigkeitsstätte: 0,03 % je Entfernungskilometer (§ 8 Abs. 2 Satz 3 EStG) |
| Erstmals einer beschäftigten Person für Privatfahrten oder den Arbeitsweg überlassen am (agErstUeberlassungPrivat)<br>Frage: An welchem Tag haben Sie das Fahrzeug erstmals einer beschäftigten Person für Privatfahrten oder den Arbeitsweg überlassen?<br>Hilfe: Bei einem neuen Fahrzeug meist der erste Tag dieser Überlassung. Es zählt der früheste Tag, auch wenn es eine andere Person war und auch wenn nur Fahrten zwischen Wohnung und erster Tätigkeitsstätte, zu einem Sammelpunkt oder Familienheimfahrten erlaubt waren. Zeiten mit rein dienstlicher Nutzung zählen nicht. | Arbeitgeber | Datum, nicht vor „Datum der Erstzulassung“, nicht nach „Angaben gelten ab“ | erst wenn bei „Antrieb“ „reines Elektrofahrzeug“ oder „Plug-in-Hybrid (extern aufladbar)“ oder „Brennstoffzelle (Wasserstoff)“ gewählt ist und („Privatnutzung erlaubt“ mit „Ja“ beantwortet ist oder „Fahrten zwischen Wohnung und erster Tätigkeitsstätte erlaubt“ mit „Ja“ beantwortet ist)<br>Warum: Bei Beschäftigten entscheidet für den geringeren Ansatz der Tag, an dem der Arbeitgeber das Fahrzeug erstmals einer beschäftigten Person zur privaten Nutzung überlassen hat – nicht Kauf oder Leasingbeginn. Dazu zählen auch die Fahrten zwischen Wohnung und erster Tätigkeitsstätte (BMF-Schreiben vom 05.11.2021 Rz. 22). Sind weder Privatfahrten noch diese Fahrten erlaubt, gibt es nichts anzusetzen und keinen solchen Tag. Kauf oder Leasingbeginn wird bei Fahrzeugen ohne CO2-Ausstoß zusätzlich für die Preisgrenze des Viertel-Ansatzes gefragt. | Pflicht | Maßgeblicher Zeitpunkt für den geringeren Ansatz bei Elektro-, Brennstoffzellen- und Plug-in-Hybridfahrzeugen (BMF-Schreiben vom 05.11.2021 Rz. 22) |
| Grundlage des Nutzungsverbots (agNutzungsverbot)<br>Frage: Wo ist das Verbot geregelt, das Fahrzeug privat oder für Fahrten zur ersten Tätigkeitsstätte zu nutzen?<br>Hilfe: Für das Verbot ist keine Form vorgeschrieben; einen Verzicht erklärt die Person auf Papier mit ihrer Unterschrift. Legen Sie das Dokument zum Lohnkonto – auf Papier oder als Datei, z. B. als PDF. | Arbeitgeber | Auswahl: Arbeitsvertrag, Dienstwagenvereinbarung oder Dienstwagenrichtlinie, Betriebsvereinbarung, Verzicht der Person, auf Papier unterschrieben – nur wenn ein Verbot von Ihnen aus anderen als steuerlichen Gründen nicht möglich ist | erst wenn „Privatnutzung erlaubt“ mit „Nein“ beantwortet ist oder „Fahrten zwischen Wohnung und erster Tätigkeitsstätte erlaubt“ mit „Nein“ beantwortet ist<br>Warum: Ist die Privatnutzung oder sind die Fahrten zur ersten Tätigkeitsstätte nicht erlaubt, entfällt der Vorteil dafür nur, wenn das Verbot durch Unterlagen beim Lohnkonto belegt ist (BMF-Schreiben vom 03.03.2022 Rz. 19). | Pflicht | Kein geldwerter Vorteil für verbotene Nutzungen (§ 8 Abs. 2 Satz 2 und 3 EStG; BMF-Schreiben vom 03.03.2022 Rz. 19, 20) |
| Pauschalierung mit 15 % (agPauschal15)<br>Frage: Sollen die Fahrten zwischen Wohnung und erster Tätigkeitsstätte mit 15 % pauschal versteuert werden?<br>Hilfe: Pauschal versteuert wird höchstens der Betrag, den die Person für 15 Arbeitstage im Monat als Entfernungspauschale absetzen könnte; dieser Teil ist in der Sozialversicherung beitragsfrei. | Arbeitgeber | Ja/Nein | erst wenn „Fahrten zwischen Wohnung und erster Tätigkeitsstätte erlaubt“ mit „Ja“ beantwortet ist<br>Warum: Nur wenn das Fahrzeug für Fahrten zur ersten Tätigkeitsstätte genutzt wird, kann der Arbeitgeber diese Fahrten mit 15 % pauschal versteuern (§ 40 Abs. 2 Satz 2 Nr. 1a EStG). | Pflicht | Pauschale Lohnsteuer für 15 Fahrten im Monat (§ 40 Abs. 2 Satz 2 Nr. 1a EStG); beitragsfrei (§ 1 SvEV) |
| Sonderfälle (agSonderfaelle)<br>Frage: Trifft einer dieser Sonderfälle zu?<br>Hilfe: Diese Fälle deckt der Fragebogen nicht ab; die lohnabrechnende Stelle klärt sie gesondert mit Ihnen. | Arbeitgeber | Mehrfachauswahl: Fahrtenbuch statt 1-%-Regelung, Einzelbewertung der Fahrten (0,002 % je Fahrt), weniger als 5 Arbeitstage pro Woche an der ersten Tätigkeitsstätte (z. B. Homeoffice), Zuzahlungen oder Kostenübernahme durch die Person, Familienheimfahrten (doppelte Haushaltsführung), Fahrer wird gestellt, mehrere Personen nutzen das Fahrzeug privat, Erstattung von Ladestrom zu Hause, Überlassung durch Gehaltsumwandlung, keiner davon (nur allein wählbar) | immer | Pflicht | Abweichungen von der Standardbewertung, die die lohnabrechnende Stelle gesondert klärt |
| Arbeitstage pro Woche vor Ort (agTageVorOrt)<br>Frage: An wie vielen Tagen in der Woche arbeitet die Person voraussichtlich an der ersten Tätigkeitsstätte?<br>Hilfe: Maßgeblich ist, was arbeitsvertraglich oder dienstlich festgelegt ist. Bei weniger als 5 Tagen mindern sich die 15 Fahrten der 15-%-Pauschalierung anteilig. | Arbeitgeber | Auswahl: 1 Tag, 2 Tage, 3 Tage, 4 Tage | erst wenn bei „Sonderfälle“ „weniger als 5 Arbeitstage pro Woche an der ersten Tätigkeitsstätte (z. B. Homeoffice)“ angekreuzt ist und „Pauschalierung mit 15 %“ mit „Ja“ beantwortet ist<br>Warum: Sie haben die Pauschalierung mit 15 % und weniger als 5 Arbeitstage pro Woche an der ersten Tätigkeitsstätte angegeben; davon hängt die Zahl der pauschal besteuerbaren Fahrten ab (BMF-Schreiben vom 18.11.2021 Rz. 41). Ohne diese Pauschalierung werden die Tage nicht gebraucht. | Pflicht | Zahl der Fahrten für die Pauschalierung mit 15 % (§ 40 Abs. 2 Satz 2 Nr. 1a EStG; BMF-Schreiben vom 18.11.2021 Rz. 41) |

### 4. Angaben der beschäftigten Person

| Feld | Zuständig | Art | Eingabe möglich | Pflicht | Zweck |
| --- | --- | --- | --- | --- | --- |
| Familienname (familienname)<br>Frage: Wie lautet Ihr Familienname? | Beschäftigte Person | Text, höchstens 30 Zeichen | immer<br>Belegt Arbeitgeber vor („Familienname der beschäftigten Person“): liegt dessen abgeschlossener Teil vor, steht die Angabe schon da, wird gefragt und bleibt änderbar<br>Warum: Hat der Arbeitgeber schon eingetragen; hier zum Prüfen vorbelegt. | Pflicht | Zuordnung; Abgleich mit der Angabe des Arbeitgebers |
| Vornamen (vorname)<br>Frage: Wie lauten Ihre Vornamen? | Beschäftigte Person | Text, höchstens 30 Zeichen | immer<br>Belegt Arbeitgeber vor („Vornamen der beschäftigten Person“): liegt dessen abgeschlossener Teil vor, steht die Angabe schon da, wird gefragt und bleibt änderbar<br>Warum: Hat der Arbeitgeber schon eingetragen; hier zum Prüfen vorbelegt. | Pflicht | Zuordnung; Abgleich mit der Angabe des Arbeitgebers |
| Erste Tätigkeitsstätte laut Arbeitgeber (arbeitgeberTaetigkeitsstaette) | Beschäftigte Person | Auswahl: Ja, Nein – z. B. Außendienst mit wechselnden Einsatzorten | nie gefragt, nur übernommen<br>Kommt nur von Arbeitgeber („Erste Tätigkeitsstätte zugeordnet“): wird nie gefragt; ohne dessen abgeschlossenen Teil bleibt die Angabe weg<br>Warum: Der Arbeitgeber legt die erste Tätigkeitsstätte fest (§ 9 Abs. 4 EStG). | keine Eingabe | Entscheidet, ob Angaben zu den Fahrten gebraucht werden (§ 8 Abs. 2 Satz 3 EStG) |
| Fahrten zur ersten Tätigkeitsstätte erlaubt (fahrtenErlaubt) | Beschäftigte Person | Ja/Nein | nie gefragt, nur übernommen<br>Kommt nur von Arbeitgeber („Fahrten zwischen Wohnung und erster Tätigkeitsstätte erlaubt“): wird nie gefragt; ohne dessen abgeschlossenen Teil bleibt die Angabe weg<br>Warum: Der Arbeitgeber erlaubt die Fahrten; die Person wird dazu nicht gefragt. | keine Eingabe | Entscheidet, ob die Entfernung gebraucht wird (§ 8 Abs. 2 Satz 3 EStG) |
| Erste Tätigkeitsstätte (ersteTaetigkeitsstaette)<br>Frage: Wo ist Ihre erste Tätigkeitsstätte?<br>Hilfe: Der Betrieb oder Ort, dem Ihr Arbeitgeber Sie dauerhaft zugeordnet hat, meist im Arbeitsvertrag. Haben Sie keine, etwa im Außendienst mit wechselnden Einsatzorten, oder wissen Sie es nicht, lassen Sie das Feld leer. | Beschäftigte Person | Text | erst wenn nicht zutrifft, dass bei „Erste Tätigkeitsstätte laut Arbeitgeber“ „Nein – z. B. Außendienst mit wechselnden Einsatzorten“ gewählt ist und nicht zutrifft, dass „Fahrten zur ersten Tätigkeitsstätte erlaubt“ mit „Nein“ beantwortet ist<br>Legt Arbeitgeber fest („Anschrift der ersten Tätigkeitsstätte“): liegt dessen abgeschlossener Teil vor, wird die Angabe übernommen und nicht gefragt<br>Warum: Die erste Tätigkeitsstätte legt der Arbeitgeber fest (§ 9 Abs. 4 EStG); hat er sie schon eingetragen, wird sie übernommen und hier nicht gefragt. | optional | Ort der Fahrten, für die 0,03 % je Entfernungskilometer gelten (§ 8 Abs. 2 Satz 3, § 9 Abs. 4 EStG) |
| Anschrift der Wohnung, von der Sie fahren (wohnungAnschrift)<br>Frage: Von welcher Wohnung aus fahren Sie zur ersten Tätigkeitsstätte?<br>Hilfe: Straße, Hausnummer, Postleitzahl und Ort – meist die Anschrift, unter der Sie gemeldet sind. Fahren Sie von einer anderen Wohnung, geben Sie diese an. | Beschäftigte Person | Text | erst wenn nicht zutrifft, dass bei „Erste Tätigkeitsstätte laut Arbeitgeber“ „Nein – z. B. Außendienst mit wechselnden Einsatzorten“ gewählt ist und nicht zutrifft, dass „Fahrten zur ersten Tätigkeitsstätte erlaubt“ mit „Nein“ beantwortet ist<br>Warum: Entfällt, wenn Ihr Arbeitgeber die Fahrten nicht erlaubt oder keine erste Tätigkeitsstätte nennt. Liegt seine Angabe noch nicht vor, wird vorsorglich gefragt. Erlaubt er die Fahrten, zählen die 0,03 % auch, wenn Sie selten oder nie so fahren (BMF-Schreiben vom 03.03.2022). | Pflicht, wenn „Fahrten zur ersten Tätigkeitsstätte erlaubt“ mit „Ja“ beantwortet ist | Fahrten zwischen Wohnung und erster Tätigkeitsstätte: 0,03 % je Entfernungskilometer (§ 8 Abs. 2 Satz 3 EStG) |
| Entfernung Wohnung – erste Tätigkeitsstätte (entfernungKm)<br>Frage: Wie weit ist es von dieser Wohnung bis zu Ihrer ersten Tätigkeitsstätte „‹Erste Tätigkeitsstätte›“?<br>Hilfe: Einfache Strecke, kürzeste Straßenverbindung, auf volle km abgerundet – auch wenn Sie einen längeren Weg fahren. | Beschäftigte Person | Zahl, ganzzahlig, in km, mindestens 0, höchstens 999, Hinweis über 100 | erst wenn nicht zutrifft, dass bei „Erste Tätigkeitsstätte laut Arbeitgeber“ „Nein – z. B. Außendienst mit wechselnden Einsatzorten“ gewählt ist und nicht zutrifft, dass „Fahrten zur ersten Tätigkeitsstätte erlaubt“ mit „Nein“ beantwortet ist<br>Warum: Entfällt, wenn Ihr Arbeitgeber die Fahrten nicht erlaubt oder keine erste Tätigkeitsstätte nennt. Liegt seine Angabe noch nicht vor, wird vorsorglich gefragt. Erlaubt er die Fahrten, zählen die 0,03 % auch, wenn Sie selten oder nie so fahren (BMF-Schreiben vom 03.03.2022). | Pflicht, wenn „Fahrten zur ersten Tätigkeitsstätte erlaubt“ mit „Ja“ beantwortet ist | Fahrten zwischen Wohnung und erster Tätigkeitsstätte: 0,03 % je Entfernungskilometer (§ 8 Abs. 2 Satz 3 EStG) |

## Abhängigkeiten

Eingerückte Angaben beruhen auf der Angabe darüber und werden erst abgefragt, wenn diese sie öffnet, in der Reihenfolge des Formulars. Fällt die Voraussetzung später weg, bleibt die Antwort bis zur Unterschrift erhalten (sie kommt zurück, wenn die Voraussetzung wieder gilt), wird aber nicht mit unterschrieben.

- Antrieb (Arbeitgeber; unabhängig)
  - Kauf- oder Leasingbeginn beim Arbeitgeber (Arbeitgeber; Ebene 1) – erst wenn bei „Antrieb“ „reines Elektrofahrzeug“ oder „Brennstoffzelle (Wasserstoff)“ gewählt ist
  - CO2-Emission (Arbeitgeber; Ebene 1) – erst wenn bei „Antrieb“ „Plug-in-Hybrid (extern aufladbar)“ gewählt ist
  - Elektrische Reichweite (Arbeitgeber; Ebene 1) – erst wenn bei „Antrieb“ „Plug-in-Hybrid (extern aufladbar)“ gewählt ist
- Privatnutzung erlaubt (Arbeitgeber; unabhängig)
- Erste Tätigkeitsstätte zugeordnet (Arbeitgeber; unabhängig)
  - Anschrift der ersten Tätigkeitsstätte (Arbeitgeber; Ebene 1) – erst wenn bei „Erste Tätigkeitsstätte zugeordnet“ „Ja“ gewählt ist
  - Fahrten zwischen Wohnung und erster Tätigkeitsstätte erlaubt (Arbeitgeber; Ebene 1) – erst wenn bei „Erste Tätigkeitsstätte zugeordnet“ „Ja“ gewählt ist
    - Erstmals einer beschäftigten Person für Privatfahrten oder den Arbeitsweg überlassen am (Arbeitgeber; Ebene 2) – erst wenn bei „Antrieb“ „reines Elektrofahrzeug“ oder „Plug-in-Hybrid (extern aufladbar)“ oder „Brennstoffzelle (Wasserstoff)“ gewählt ist und („Privatnutzung erlaubt“ mit „Ja“ beantwortet ist oder „Fahrten zwischen Wohnung und erster Tätigkeitsstätte erlaubt“ mit „Ja“ beantwortet ist)
    - Grundlage des Nutzungsverbots (Arbeitgeber; Ebene 2) – erst wenn „Privatnutzung erlaubt“ mit „Nein“ beantwortet ist oder „Fahrten zwischen Wohnung und erster Tätigkeitsstätte erlaubt“ mit „Nein“ beantwortet ist
    - Pauschalierung mit 15 % (Arbeitgeber; Ebene 2) – erst wenn „Fahrten zwischen Wohnung und erster Tätigkeitsstätte erlaubt“ mit „Ja“ beantwortet ist
      - Arbeitstage pro Woche vor Ort (Arbeitgeber; Ebene 3) – erst wenn bei „Sonderfälle“ „weniger als 5 Arbeitstage pro Woche an der ersten Tätigkeitsstätte (z. B. Homeoffice)“ angekreuzt ist und „Pauschalierung mit 15 %“ mit „Ja“ beantwortet ist
- Sonderfälle (Arbeitgeber; unabhängig)
- Erste Tätigkeitsstätte laut Arbeitgeber (Beschäftigte Person; unabhängig)
  - Erste Tätigkeitsstätte (Beschäftigte Person; Ebene 1) – erst wenn nicht zutrifft, dass bei „Erste Tätigkeitsstätte laut Arbeitgeber“ „Nein – z. B. Außendienst mit wechselnden Einsatzorten“ gewählt ist und nicht zutrifft, dass „Fahrten zur ersten Tätigkeitsstätte erlaubt“ mit „Nein“ beantwortet ist
  - Anschrift der Wohnung, von der Sie fahren (Beschäftigte Person; Ebene 1) – erst wenn nicht zutrifft, dass bei „Erste Tätigkeitsstätte laut Arbeitgeber“ „Nein – z. B. Außendienst mit wechselnden Einsatzorten“ gewählt ist und nicht zutrifft, dass „Fahrten zur ersten Tätigkeitsstätte erlaubt“ mit „Nein“ beantwortet ist
  - Entfernung Wohnung – erste Tätigkeitsstätte (Beschäftigte Person; Ebene 1) – erst wenn nicht zutrifft, dass bei „Erste Tätigkeitsstätte laut Arbeitgeber“ „Nein – z. B. Außendienst mit wechselnden Einsatzorten“ gewählt ist und nicht zutrifft, dass „Fahrten zur ersten Tätigkeitsstätte erlaubt“ mit „Nein“ beantwortet ist
- Fahrten zur ersten Tätigkeitsstätte erlaubt (Beschäftigte Person; unabhängig)

Alle übrigen Angaben sind unabhängig.

## Hinweise zur Kenntnisnahme

### Datenschutzhinweis

- Kenntnisnahme durch: Beschäftigte Person
- Art: wird in der App gelesen und bestätigt
- Stand: 25.12.2026

> Ihr Arbeitgeber verarbeitet diese Angaben, um den geldwerten Vorteil aus der Überlassung des Dienstwagens zu ermitteln und die Lohnsteuer richtig einzubehalten. Rechtsgrundlage ist Art. 6 Abs. 1 Buchst. b und c DSGVO. Verantwortlich ist Ihr Arbeitgeber. Seine Kontaktdaten und gegebenenfalls die seines Datenschutzbeauftragten stehen in der Datenschutzinformation für Beschäftigte, die Sie von Ihrem Arbeitgeber erhalten. Empfänger sind die lohnabrechnende Stelle, die Finanzverwaltung und die Sozialversicherung. Die Angaben werden als Beleg zum Lohnkonto aufbewahrt (§ 41 Abs. 1 EStG). Sie haben die Rechte nach Art. 15 bis 18 und 77 DSGVO und, soweit die Verarbeitung auf dem Arbeitsvertrag beruht, das Recht, die von Ihnen bereitgestellten Angaben in einem gängigen, maschinenlesbaren Format zu erhalten (Art. 20 DSGVO). Diese App versendet nichts; Ihre Angaben verlassen das Gerät nur als Datei oder als Link, die Sie selbst weitergeben. Damit eine versehentliche Unterbrechung nichts kostet, merkt sich die Online-Fassung einen angefangenen Fragebogen im Browser dieses Geräts – bis Sie eine PDF oder einen Zwischenstand speichern oder den Fragebogen schließen oder verwerfen; sonst wird er nach 7 Tagen beim nächsten Öffnen gelöscht. Beim Aufruf der Seite verarbeitet der Webserver wie bei jeder Website technische Zugriffsdaten (siehe Datenschutzerklärung der Website).

### Was Ihre Angaben bewirken

- Kenntnisnahme durch: Beschäftigte Person
- Art: wird in der App gelesen und bestätigt
- Stand: 20.12.2026

> Dürfen Sie das Fahrzeug privat nutzen, versteuern Sie jeden Monat einen Vorteil. Er wird meist als Anteil vom Listenpreis berechnet: bei Verbrennern und Hybriden ohne Stecker 1 %, bei Elektro-, Brennstoffzellen- und Plug-in-Hybridfahrzeugen je nach Voraussetzungen 0,25 %, 0,5 % oder 1 %; mit einem Fahrtenbuch zählen stattdessen die tatsächlichen Fahrten. Dürfen Sie damit zur ersten Tätigkeitsstätte fahren, kommt dafür ein Vorteil je Entfernungskilometer hinzu (in der Regel 0,03 % im Monat). Welcher Ansatz für Sie gilt, legt die lohnabrechnende Stelle fest. Der Vorteil ist in der Regel auch beitragspflichtig in der Sozialversicherung. Melden Sie einen Umzug oder einen Wechsel der Tätigkeitsstätte sofort.

## Verknüpfung der Teile

- Arbeitgeber und Beschäftigte Person: Wer zuletzt abschließt, bestätigt die aktuelle Fassung des anderen Teils. Ohne diese Verknüpfung ist der Fragebogen nicht vollständig.

## Prüfregeln

- „Familienname“ (Beschäftigte Person) und „Familienname der beschäftigten Person“ (Arbeitgeber) sollen übereinstimmen. Sonst: „Der Familienname weicht zwischen den Angaben der beschäftigten Person und des Arbeitgebers ab.“
- „Vornamen“ (Beschäftigte Person) und „Vornamen der beschäftigten Person“ (Arbeitgeber) sollen übereinstimmen. Sonst: „Die Vornamen weichen zwischen den Angaben der beschäftigten Person und des Arbeitgebers ab.“

## Zuordnung getrennt eingegangener Teile

- Familienname: „Familienname“ (Beschäftigte Person) = „Familienname der beschäftigten Person“ (Arbeitgeber)
- Vornamen: „Vornamen“ (Beschäftigte Person) = „Vornamen der beschäftigten Person“ (Arbeitgeber)

Ein Vorschlag zur Verknüpfung entsteht nur, wenn alle Merkmale übereinstimmen. Verknüpft wird nur auf menschliche Entscheidung.

## Prüfhinweise für den Empfänger (Lohnabrechnende Stelle)

Nur Hinweise: Sie blockieren nichts und werden nicht unterschrieben. Sie erscheinen bei der Zusammenführung, sobald alle genannten Teile vorliegen.

- „Nutzungsverzicht statt Verbot: Er zählt nur, wenn ein Verbot des Arbeitgebers aus außersteuerlichen Gründen nicht in Betracht kommt; die Person muss ihn ausdrücklich für die Zukunft schriftlich erklären, er gehört als Beleg zum Lohnkonto.“ – wenn bei „Grundlage des Nutzungsverbots“ „Verzicht der Person, auf Papier unterschrieben – nur wenn ein Verbot von Ihnen aus anderen als steuerlichen Gründen nicht möglich ist“ gewählt ist (BMF-Schreiben vom 03.03.2022 Rz. 20)
- „Die Fahrten sind erlaubt, die Person hat keine Entfernung angegeben (sie hat ausgefüllt, bevor die Angaben des Arbeitgebers vorlagen). Bitte Anschrift und Entfernung nachfragen.“ – wenn „Fahrten zwischen Wohnung und erster Tätigkeitsstätte erlaubt“ mit „Ja“ beantwortet ist und nicht zutrifft, dass „Entfernung Wohnung – erste Tätigkeitsstätte“ ausgefüllt ist (§ 8 Abs. 2 Satz 3 EStG)
- „Der Arbeitgeber nennt keine erste Tätigkeitsstätte, die Person macht Angaben zu Fahrten dorthin. Bitte klären, ob sie eine hat, oder ob sie zu einem Sammelpunkt oder in ein weiträumiges Tätigkeitsgebiet fährt.“ – wenn bei „Erste Tätigkeitsstätte zugeordnet“ „Nein – z. B. Außendienst mit wechselnden Einsatzorten“ gewählt ist und („Erste Tätigkeitsstätte“ ausgefüllt ist oder „Anschrift der Wohnung, von der Sie fahren“ ausgefüllt ist oder „Entfernung Wohnung – erste Tätigkeitsstätte“ ausgefüllt ist) (§ 8 Abs. 2 Satz 3, § 9 Abs. 1 Satz 3 Nr. 4a Satz 3, Abs. 4 EStG)
- „Der Listenpreis ist null oder ungewöhnlich hoch (über 150.000 €). Bitte prüfen: Gemeint ist die unverbindliche Preisempfehlung des Herstellers einschließlich Umsatzsteuer bei Erstzulassung.“ – wenn („Inländischer Listenpreis bei Erstzulassung“ ausgefüllt ist und nicht zutrifft, dass „Inländischer Listenpreis bei Erstzulassung“ über 0,99 liegt) oder „Inländischer Listenpreis bei Erstzulassung“ über 150000 liegt – wird auch der ausfüllenden Person angezeigt
- „Sonderfall „Fahrtenbuch statt 1-%-Regelung“: Der Fragebogen deckt ihn nicht ab, bitte gesondert klären.“ – wenn bei „Sonderfälle“ „Fahrtenbuch statt 1-%-Regelung“ angekreuzt ist
- „Sonderfall „Einzelbewertung der Fahrten (0,002 % je Fahrt)“: Der Fragebogen deckt ihn nicht ab, bitte gesondert klären.“ – wenn bei „Sonderfälle“ „Einzelbewertung der Fahrten (0,002 % je Fahrt)“ angekreuzt ist
- „Arbeitstage vor Ort je Woche: 1. Für die Pauschalierung mit 15 % gelten dann 3 Fahrten im Monat statt 15; die 0,03 % je Entfernungskilometer bleiben unverändert.“ – wenn bei „Arbeitstage pro Woche vor Ort“ „1 Tag“ gewählt ist (BMF-Schreiben vom 18.11.2021 Rz. 41)
- „Arbeitstage vor Ort je Woche: 2. Für die Pauschalierung mit 15 % gelten dann 6 Fahrten im Monat statt 15; die 0,03 % je Entfernungskilometer bleiben unverändert.“ – wenn bei „Arbeitstage pro Woche vor Ort“ „2 Tage“ gewählt ist (BMF-Schreiben vom 18.11.2021 Rz. 41)
- „Arbeitstage vor Ort je Woche: 3. Für die Pauschalierung mit 15 % gelten dann 9 Fahrten im Monat statt 15; die 0,03 % je Entfernungskilometer bleiben unverändert.“ – wenn bei „Arbeitstage pro Woche vor Ort“ „3 Tage“ gewählt ist (BMF-Schreiben vom 18.11.2021 Rz. 41)
- „Arbeitstage vor Ort je Woche: 4. Für die Pauschalierung mit 15 % gelten dann 12 Fahrten im Monat statt 15; die 0,03 % je Entfernungskilometer bleiben unverändert.“ – wenn bei „Arbeitstage pro Woche vor Ort“ „4 Tage“ gewählt ist (BMF-Schreiben vom 18.11.2021 Rz. 41)
- „Weniger als 5 Arbeitstage je Woche an der ersten Tätigkeitsstätte, aber keine Pauschalierung mit 15 %: Die 0,03 % je Entfernungskilometer bleiben unverändert; die Zahl der Tage wurde deshalb nicht gefragt.“ – wenn bei „Sonderfälle“ „weniger als 5 Arbeitstage pro Woche an der ersten Tätigkeitsstätte (z. B. Homeoffice)“ angekreuzt ist und „Pauschalierung mit 15 %“ mit „Nein“ beantwortet ist (BMF-Schreiben vom 18.11.2021 Rz. 41)
- „Sonderfall „Zuzahlungen oder Kostenübernahme durch die Person“: Der Fragebogen deckt ihn nicht ab, bitte gesondert klären.“ – wenn bei „Sonderfälle“ „Zuzahlungen oder Kostenübernahme durch die Person“ angekreuzt ist
- „Sonderfall „Familienheimfahrten (doppelte Haushaltsführung)“: Der Fragebogen deckt ihn nicht ab, bitte gesondert klären.“ – wenn bei „Sonderfälle“ „Familienheimfahrten (doppelte Haushaltsführung)“ angekreuzt ist
- „Sonderfall „Fahrer wird gestellt“: Der Fragebogen deckt ihn nicht ab, bitte gesondert klären.“ – wenn bei „Sonderfälle“ „Fahrer wird gestellt“ angekreuzt ist
- „Sonderfall „mehrere Personen nutzen das Fahrzeug privat“: Der Fragebogen deckt ihn nicht ab, bitte gesondert klären.“ – wenn bei „Sonderfälle“ „mehrere Personen nutzen das Fahrzeug privat“ angekreuzt ist
- „Sonderfall „Erstattung von Ladestrom zu Hause“: Der Fragebogen deckt ihn nicht ab, bitte gesondert klären.“ – wenn bei „Sonderfälle“ „Erstattung von Ladestrom zu Hause“ angekreuzt ist
- „Sonderfall „Überlassung durch Gehaltsumwandlung“: Der Fragebogen deckt ihn nicht ab, bitte gesondert klären.“ – wenn bei „Sonderfälle“ „Überlassung durch Gehaltsumwandlung“ angekreuzt ist

## Was dieser Fragebogen nicht abdeckt

- Nur Standardfälle: Listenpreisregel (1 %), Fahrten zur ersten Tätigkeitsstätte (0,03 %) und deren Pauschalierung mit 15 %.
- Nicht abgedeckt: Fahrtenbuch, Einzelbewertung der Fahrten (0,002 %), Zuzahlungen und Kostenübernahmen der Person, mehrere Fahrzeuge, Familienheimfahrten und Sammelbeförderung.
- Nicht abgedeckt: die Minderung des Listenpreises um das Batteriesystem bei älteren Elektro- und Hybridfahrzeugen (§ 6 Abs. 1 Nr. 4 Satz 2 Nr. 1 EStG).
- Ohne erste Tätigkeitsstätte fragt er nicht nach Fahrten zu einem Sammelpunkt oder in ein weiträumiges Tätigkeitsgebiet (§ 9 Abs. 1 Satz 3 Nr. 4a Satz 3 EStG); das klärt die lohnabrechnende Stelle.
- Der Fragebogen berechnet den geldwerten Vorteil nicht; das übernimmt die Lohnabrechnung.

## Vorschlag Monatlicher Ansatz vom Listenpreis (erste passende Regel gilt; die App entscheidet nicht)

Grundlage: § 6 Abs. 1 Nr. 4 Satz 2 EStG; BMF-Schreiben vom 05.11.2021 und vom 03.03.2022 Rz. 11, 19, 20

1. entfällt: wenn „Privatnutzung erlaubt“ mit „Nein“ beantwortet ist und „Fahrten zwischen Wohnung und erster Tätigkeitsstätte erlaubt“ mit „Ja“ beantwortet ist – Privatnutzung nicht erlaubt: kein Vorteil dafür, wenn das Verbot beim Lohnkonto belegt ist. Für die Fahrten zur ersten Tätigkeitsstätte bleiben 0,03 % des Listenpreises je Entfernungskilometer; ob er dafür nur zur Hälfte oder zu einem Viertel zählt, hängt vom Antrieb, vom Listenpreis und vom Tag der ersten Überlassung ab. (prüfen)
2. entfällt: wenn „Privatnutzung erlaubt“ mit „Nein“ beantwortet ist – Privatnutzung nicht erlaubt: kein Vorteil dafür, wenn das Verbot beim Lohnkonto belegt ist. (prüfen)
3. 1 %: wenn bei „Antrieb“ „Verbrennungsmotor“ oder „Hybrid ohne Stecker“ gewählt ist – Kein ermäßigter Ansatz für diesen Antrieb.
4. prüfen: wenn bei „Antrieb“ „reines Elektrofahrzeug“ oder „Plug-in-Hybrid (extern aufladbar)“ oder „Brennstoffzelle (Wasserstoff)“ gewählt ist und „Erstmals einer beschäftigten Person für Privatfahrten oder den Arbeitsweg überlassen am“ am oder vor dem 31.12.2018 liegt – Erste Überlassung vor 2019 (auch nur für den Arbeitsweg): Minderung um das Batteriesystem, nicht abgedeckt. (prüfen)
5. 0,25 %: wenn bei „Antrieb“ „reines Elektrofahrzeug“ oder „Brennstoffzelle (Wasserstoff)“ gewählt ist und „Inländischer Listenpreis bei Erstzulassung“ mit „Werkseitige Sonderausstattung“ die Preisgrenze am „Kauf- oder Leasingbeginn beim Arbeitgeber“ nicht übersteigt – Kein CO2-Ausstoß und Bruttolistenpreis innerhalb der Grenze. (prüfen)
6. 0,5 %: wenn bei „Antrieb“ „reines Elektrofahrzeug“ oder „Brennstoffzelle (Wasserstoff)“ gewählt ist – Kein CO2-Ausstoß, Bruttolistenpreis über der Grenze. (prüfen)
7. 0,5 %: wenn bei „Antrieb“ „Plug-in-Hybrid (extern aufladbar)“ gewählt ist und „CO2-Emission“ oder „Elektrische Reichweite“ die Bedingung des Jahres von „Erstmals einer beschäftigten Person für Privatfahrten oder den Arbeitsweg überlassen am“ erfüllt – Plug-in-Hybrid erfüllt CO2- oder Reichweitenbedingung. (prüfen)
8. 1 %: wenn bei „Antrieb“ „Plug-in-Hybrid (extern aufladbar)“ gewählt ist – Plug-in-Hybrid erfüllt weder CO2- noch Reichweitenbedingung. (prüfen)

## Sonderfälle, die Abschließen und Weitergeben sperren

Keine.

## Rechtliche Hinweise

- Die Unterschrift in dieser App ist eine einfache elektronische Signatur (Art. 3 Nr. 10 eIDAS-Verordnung). Für diese Angaben schreibt das Gesetz keine Form vor.
- Der Fragebogen deckt den Standard ab: 1-%-Regelung, Fahrten zwischen Wohnung und erster Tätigkeitsstätte mit 0,03 % je Entfernungskilometer und die Pauschalierung mit 15 %. Sonderfälle (Fahrtenbuch, Einzelbewertung, Zuzahlungen, Familienheimfahrten u. a.) klärt die lohnabrechnende Stelle gesondert.
- Dieser Fragebogen ist weder die Dienstwagenvereinbarung noch ein Nutzungsverbot oder ein Nutzungsverzicht. Das Dokument mit dem Verbot gehört zum Lohnkonto und darf als Datei aufbewahrt werden (§ 147 Abs. 2 AO); einen Nutzungsverzicht erklärt die Person auf Papier.
- Den geldwerten Vorteil berechnet die Lohnabrechnung, nicht die App. Bei einem Fahrzeugwechsel ist ein neuer Fragebogen nötig, bei geänderten Bedingungen eine neue Fassung.
