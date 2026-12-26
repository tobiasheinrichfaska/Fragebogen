# Feldkatalog: Personalfragebogen: Angaben für die Sofortmeldung

> Aus der Formulardefinition erzeugt. Nicht von Hand ändern: nach jeder Änderung der
> Definition `npm run catalogue` ausführen.

| Angabe | Wert |
| --- | --- |
| Formular | sofortmeldung, Version 1.4.0 |
| Status | Veröffentlicht und eingefroren |
| Gültigkeit | gilt für „Tag der Beschäftigungsaufnahme“ ab 01.01.2026 |
| Stand | zuletzt überarbeitet am 26.12.2026 um 01:01 |
| Definition (SHA-256) | cc914bf8e813294dca7883bdd357ce5503271ac85d1a9c73ce3fa1a7fab4758f |
| Unterschrift | Einfache elektronische Unterschrift in der App genügt |
| Warum die Unterschrift in der App genügt | Für Ihre Angaben schreibt das Gesetz keine besondere Form vor: Sie teilen sie Ihrem Arbeitgeber nur mit (§ 28o Abs. 1 SGB IV). Deshalb genügt eine einfache elektronische Signatur – gezeichnet oder als getippter Name. Sie ist nach Art. 3 Nr. 10 der eIDAS-Verordnung jede elektronische Angabe, die Sie zum Unterzeichnen verwenden. Die Zeit stammt von diesem Gerät; Gewissheit über den Zeitpunkt gibt erst die Ablage beim Arbeitgeber. |
| Empfänger | Lohnabrechnende Stelle |

## Rollen

| Rolle | Unterschrift | Erforderlich | Name der unterzeichnenden Person | Bestätigungstext | Überschrift beim Ausfüllen |
| --- | --- | --- | --- | --- | --- |
| Beschäftigte Person (person) | Pflicht | immer | – | Ich versichere, dass meine Angaben richtig und vollständig sind. | Angaben der beschäftigten Person |
| Gesetzliche Vertretung (vertretung) | Pflicht | nur wenn die Person laut „Geburtsdatum“ am Tag ihrer Unterschrift unter 18 ist<br>Warum: Wer am Tag der eigenen Unterschrift noch minderjährig ist (§§ 187, 188 BGB), ist nur beschränkt geschäftsfähig (§ 106 BGB). Deshalb bestätigt die gesetzliche Vertretung die Angaben und die Hinweise auf die Pflichten der Person mit ihrer Unterschrift. | aus „Vor- und Familienname der gesetzlichen Vertretung“ | Als gesetzliche Vertretung der minderjährigen Person schließe ich mich ihrer Erklärung an. Ich versichere, dass ich so unterschreiben darf, wie ich es angegeben habe; unterschreibe ich mit Einverständnis des anderen Elternteils, liegt dieses Einverständnis vor. | Unterschrift der gesetzlichen Vertretung |
| Zweite gesetzliche Vertretung (vertretung2) | Pflicht | nur wenn bei „Art der Unterschrift“ „Gemeinsam – der andere Elternteil unterschreibt ebenfalls“ gewählt ist (nach dem abgeschlossenen Teil, der das angibt)<br>Warum: Haben beide Eltern das Sorgerecht und unterschreibt keiner mit Einverständnis des anderen allein, vertreten sie das Kind gemeinsam (§ 1629 Abs. 1 Satz 2 BGB). Deshalb unterschreibt auch der andere Elternteil. | aus „Vor- und Familienname der zweiten gesetzlichen Vertretung“ | Als zweite gesetzliche Vertretung der minderjährigen Person schließe ich mich ihrer Erklärung an. | Unterschrift der zweiten gesetzlichen Vertretung |
| Arbeitgeber (arbeitgeber) | freiwillig | immer | – | Ich bestätige die Angaben des Arbeitgebers. | Angaben des Arbeitgebers |

## Felder

### 1. Angaben der beschäftigten Person

| Feld | Zuständig | Art | Eingabe möglich | Pflicht | Zweck |
| --- | --- | --- | --- | --- | --- |
| Familienname (familienname)<br>Frage: Wie lautet Ihr Familienname?<br>Hilfe: So, wie er in Ihrem Ausweis steht – ohne Titel wie „Dr.“ und ohne Vorsatzwort wie „von“; nach diesen fragen wir gleich gesondert. | Beschäftigte Person | Text, höchstens 30 Zeichen, Hinweis bei Zeichen, die die Meldung zur Sozialversicherung nicht annimmt | immer<br>Belegt Arbeitgeber vor („Familienname der beschäftigten Person“): liegt dessen abgeschlossener Teil vor, steht die Angabe schon da, wird gefragt und bleibt änderbar<br>Warum: Hat der Arbeitgeber den Namen schon angegeben, ist er hier zum Prüfen vorbelegt; Sie können ihn ändern. | Pflicht | Inhalt der Sofortmeldung (§ 28a Abs. 4 SGB IV) |
| Vornamen (vorname)<br>Frage: Wie lauten Ihre Vornamen?<br>Hilfe: Alle Vornamen, wie in Ihrem Ausweis. Steht in Ihrem Ausweis nur ein einziger Name, tragen Sie ihn beim Familiennamen ein und hier nur das Zeichen „+“; die Meldungen zur Sozialversicherung lassen es in einem der beiden Felder zu. | Beschäftigte Person | Text, höchstens 30 Zeichen, Hinweis bei Zeichen, die die Meldung zur Sozialversicherung nicht annimmt | immer<br>Belegt Arbeitgeber vor („Vornamen der beschäftigten Person“): liegt dessen abgeschlossener Teil vor, steht die Angabe schon da, wird gefragt und bleibt änderbar<br>Warum: Hat der Arbeitgeber den Namen schon angegeben, ist er hier zum Prüfen vorbelegt; Sie können ihn ändern. | Pflicht | Inhalt der Sofortmeldung (§ 28a Abs. 4 SGB IV) |
| Titel, Vorsatzwort oder Namenszusatz (namensbestandteile)<br>Frage: Gehört zu Ihrem Namen ein Titel, ein Vorsatzwort oder ein Namenszusatz?<br>Hilfe: Zum Beispiel „Dr.“, „von“ oder „Freiherr“. Diese Teile stehen in den Meldungen zur Sozialversicherung in eigenen Feldern. | Beschäftigte Person | Ja/Nein; vorbelegt: Nein | immer | Pflicht | Meldungen zur Sozialversicherung (Datenbaustein Name nach den Gemeinsamen Grundsätzen zur DEÜV: Titel, Vorsatzwort und Namenszusatz in eigenen Feldern); Stammdaten der Lohnabrechnung |
| Titel (titel)<br>Frage: Welchen akademischen Grad oder Titel führen Sie im Namen?<br>Hilfe: Zum Beispiel „Dr.“ oder „Prof. Dr.“ – so, wie er in Ihrem Ausweis steht.<br>Knöpfe: „Keinen“ (leer lassen) | Beschäftigte Person | Text, höchstens 20 Zeichen, Hinweis bei Zeichen, die die Meldung zur Sozialversicherung nicht annimmt | erst wenn „Titel, Vorsatzwort oder Namenszusatz“ mit „Ja“ beantwortet ist<br>Warum: Nur wer einen Titel, ein Vorsatzwort oder einen Namenszusatz führt, wird danach gefragt; die Meldungen zur Sozialversicherung führen diese Teile in eigenen Feldern. | optional | Meldungen zur Sozialversicherung (Datenbaustein Name nach den Gemeinsamen Grundsätzen zur DEÜV: Titel, Vorsatzwort und Namenszusatz in eigenen Feldern); Stammdaten der Lohnabrechnung |
| Vorsatzwort (vorsatzwort)<br>Frage: Wie lautet das Vorsatzwort Ihres Namens?<br>Hilfe: Zum Beispiel „von“, „van der“ oder „de“ – aus der amtlichen Liste. Steht Ihr Vorsatzwort nicht darin, gehört es zum Familiennamen; lassen Sie dieses Feld dann leer.<br>Knöpfe: „Keines“ (leer lassen) | Beschäftigte Person | Auswahl: aus der Liste „Vorsatzworte“ (188 Einträge; DEÜV-Rundschreiben, Anlage 6 (Stand 18.03.2026, mit den Schreibweisen vom 08.08.2007)) | erst wenn „Titel, Vorsatzwort oder Namenszusatz“ mit „Ja“ beantwortet ist<br>Warum: Nur wer einen Titel, ein Vorsatzwort oder einen Namenszusatz führt, wird danach gefragt; die Meldungen zur Sozialversicherung führen diese Teile in eigenen Feldern. | optional | Meldungen zur Sozialversicherung (Datenbaustein Name nach den Gemeinsamen Grundsätzen zur DEÜV: Titel, Vorsatzwort und Namenszusatz in eigenen Feldern); Stammdaten der Lohnabrechnung – nur Einträge der amtlichen Liste (DEÜV-Rundschreiben, Anlagen 6 und 7) |
| Namenszusatz (namenszusatz)<br>Frage: Wie lautet der Namenszusatz?<br>Hilfe: Zum Beispiel „Freiherr“, „Gräfin“ oder „Edle“ – aus der amtlichen Liste. Steht er nicht darin, gehört er zum Familiennamen; lassen Sie dieses Feld dann leer.<br>Knöpfe: „Keinen“ (leer lassen) | Beschäftigte Person | Auswahl: aus der Liste „Namenszusätze“ (70 Einträge; DEÜV-Rundschreiben, Anlage 7 (Stand 04.05.2006)) | erst wenn „Titel, Vorsatzwort oder Namenszusatz“ mit „Ja“ beantwortet ist<br>Warum: Nur wer einen Titel, ein Vorsatzwort oder einen Namenszusatz führt, wird danach gefragt; die Meldungen zur Sozialversicherung führen diese Teile in eigenen Feldern. | optional | Meldungen zur Sozialversicherung (Datenbaustein Name nach den Gemeinsamen Grundsätzen zur DEÜV: Titel, Vorsatzwort und Namenszusatz in eigenen Feldern); Stammdaten der Lohnabrechnung – nur Einträge der amtlichen Liste (DEÜV-Rundschreiben, Anlagen 6 und 7) |
| Ist Ihr Geburtsname gleich Ihrem Familiennamen? (geburtsnameWieFamilienname)<br>Frage: Ist Ihr Geburtsname gleich dem gerade angegebenen Familiennamen „‹Familienname›“?<br>Hilfe: Der Geburtsname ist der Familienname, den Sie bei Ihrer Geburt hatten. | Beschäftigte Person | Ja/Nein; vorbelegt: Ja | immer | Pflicht | Vergabe einer Versicherungsnummer; Stammdaten für die Lohnabrechnung |
| Geburtsname (geburtsname)<br>Frage: Wie lautet Ihr Geburtsname?<br>Hilfe: Vollständig mit Vorsatzwort und Namenszusatz, zum Beispiel „von der Heide“ – anders als beim Familiennamen fragen wir danach nicht gesondert. Ohne Titel. | Beschäftigte Person | Text, höchstens 30 Zeichen, Hinweis bei Zeichen, die die Meldung zur Sozialversicherung nicht annimmt | erst wenn „Ist Ihr Geburtsname gleich Ihrem Familiennamen?“ mit „Nein“ beantwortet ist<br>Warum: Der Geburtsname ist nur dann eine eigene Angabe, wenn er vom Familiennamen abweicht; sonst steht er schon fest. | Pflicht | Vergabe einer Versicherungsnummer; Stammdaten für die Lohnabrechnung |
| Geburtsdatum (geburtsdatum)<br>Frage: Wann sind Sie geboren?<br>Hilfe: Zum Beispiel 17.05.1990. Fehlt im Ausweis Tag oder Monat, tragen Sie dafür 01 ein, zum Beispiel 01.01.1990, und sagen Sie es Ihrem Arbeitgeber. | Beschäftigte Person | Datum, frühestens 01.01.1876, spätestens heute | immer | Pflicht | Prüfung, ob die gesetzliche Vertretung mitunterschreiben muss; Inhalt der Sofortmeldung, wenn die Versicherungsnummer fehlt (§ 28a Abs. 4 SGB IV) |
| In Deutschland geboren? (geborenInDeutschland)<br>Frage: Sind Sie in Deutschland geboren?<br>Hilfe: Es zählt, zu welchem Staat Ihr Geburtsort heute gehört. Wer zum Beispiel vor 1990 im Gebiet der heutigen neuen Bundesländer geboren ist, antwortet mit Ja. | Beschäftigte Person | Ja/Nein; vorbelegt: Ja | immer | Pflicht | Vergabe einer Versicherungsnummer; Stammdaten für die Lohnabrechnung |
| Geburtsland (geburtsstaat)<br>Frage: In welchem Staat sind Sie geboren?<br>Hilfe: Tippen Sie die ersten Buchstaben und wählen Sie aus der Liste. Gibt es den Staat nicht mehr (zum Beispiel Sowjetunion oder Jugoslawien), wählen Sie den Staat, zu dem Ihr Geburtsort heute gehört. Nur wenn er nicht in der Liste steht, schreiben Sie ihn selbst – das macht der lohnabrechnenden Stelle aber Nacharbeit. | Beschäftigte Person | Text, Vorschläge aus der Liste „Staaten und Gebiete außer Deutschland“ (258 Einträge; DEÜV-Rundschreiben, Anlage 8 Teil A (Stand 11.09.2025)); freie Eingabe mit Hinweis | erst wenn „In Deutschland geboren?“ mit „Nein“ beantwortet ist<br>Warum: Wer in Deutschland geboren ist, braucht kein Geburtsland anzugeben; es steht dann fest. | Pflicht | Vergabe einer Versicherungsnummer; Stammdaten für die Lohnabrechnung |
| Geburtsort (Stadt oder Gemeinde) (geburtsort)<br>Frage: In welcher Stadt oder Gemeinde sind Sie geboren?<br>Hilfe: Nur der Ort, so wie er in Ihrem Ausweis steht – zum Beispiel „Karlsruhe“. Ist er nicht bekannt, schreiben Sie „unbekannt“. | Beschäftigte Person | Text, höchstens 34 Zeichen, Hinweis bei Zeichen, die die Meldung zur Sozialversicherung nicht annimmt | immer | Pflicht | Inhalt der Sofortmeldung, wenn die Versicherungsnummer fehlt (§ 28a Abs. 4 SGB IV); Stammdaten für die Lohnabrechnung |
| Geschlecht (geschlecht)<br>Frage: Welches Geschlecht ist bei Ihnen eingetragen?<br>Hilfe: So, wie es in Ihren amtlichen Papieren steht. | Beschäftigte Person | Auswahl: männlich, weiblich, divers, unbestimmt | immer | Pflicht | Vergabe einer Versicherungsnummer; Stammdaten für die Lohnabrechnung |
| Deutsche Staatsangehörigkeit? (deutscheStaatsangehoerigkeit)<br>Frage: Haben Sie die deutsche Staatsangehörigkeit?<br>Hilfe: Auch wenn Sie daneben noch eine andere haben: Dann antworten Sie mit Ja. | Beschäftigte Person | Ja/Nein; vorbelegt: Ja | immer | Pflicht | Meldungen zur Sozialversicherung |
| Staatsangehörigkeit (andereStaatsangehoerigkeit)<br>Frage: Welche Staatsangehörigkeit haben Sie?<br>Hilfe: Tippen Sie die ersten Buchstaben, zum Beispiel „türkisch“, und wählen Sie aus der Liste. Bei mehreren genügt eine. Nur wenn sie nicht in der Liste steht, schreiben Sie sie selbst – das macht der lohnabrechnenden Stelle aber Nacharbeit. | Beschäftigte Person | Text, Vorschläge aus der Liste „Staatsangehörigkeiten außer der deutschen“ (203 Einträge; DEÜV-Rundschreiben, Anlage 8 Teil A (Stand 11.09.2025)); freie Eingabe mit Hinweis | erst wenn „Deutsche Staatsangehörigkeit?“ mit „Nein“ beantwortet ist<br>Warum: Wer die deutsche Staatsangehörigkeit hat, gibt nur diese an; sie geht bei den Meldungen vor. | Pflicht | Meldungen zur Sozialversicherung |
| Versicherungsnummer der Rentenversicherung (falls bekannt) (versicherungsnummer)<br>Frage: Wie lautet Ihre Versicherungsnummer der Rentenversicherung?<br>Hilfe: Sie hat 12 Stellen und steht auf Ihrem Sozialversicherungsausweis oder einer Meldebescheinigung zur Sozialversicherung. Nicht zur Hand? Dann „Vorerst überspringen“ wählen.<br>Knöpfe: „Kenne ich nicht“ (leer lassen)<br>Hilfeseite: versicherungsnummer | Beschäftigte Person | Versicherungsnummer | immer | optional | Inhalt der Sofortmeldung (§ 28a Abs. 4 SGB IV) |

### 2. Anschrift

| Feld | Zuständig | Art | Eingabe möglich | Pflicht | Zweck |
| --- | --- | --- | --- | --- | --- |
| Liegt die Anschrift im Ausland? (anschriftAusland)<br>Hilfe: Diese Frage steht am Anfang der Anschrift, weil davon abhängt, wie nach Staat und Postleitzahl gefragt wird: Eine deutsche Postleitzahl hat 5 Ziffern und wird geprüft, eine ausländische nur für einige Staaten und nur als Hinweis. | Beschäftigte Person | Ja/Nein; vorbelegt: Nein | immer | Pflicht | Inhalt der Sofortmeldung, wenn die Versicherungsnummer fehlt (§ 28a Abs. 4 SGB IV); Stammdaten für die Lohnabrechnung |
| Staat (anschriftStaat)<br>Frage: In welchem Staat liegt Ihre Anschrift?<br>Hilfe: Tippen Sie die ersten Buchstaben und wählen Sie aus der Liste. | Beschäftigte Person | Auswahl: aus der Liste „Staaten und Gebiete außer Deutschland“ (258 Einträge; DEÜV-Rundschreiben, Anlage 8 Teil A (Stand 11.09.2025)) | erst wenn „Liegt die Anschrift im Ausland?“ mit „Ja“ beantwortet ist<br>Warum: Bei einer Anschrift in Deutschland steht der Staat fest; nur eine Anschrift im Ausland braucht ihn. | Pflicht | Inhalt der Sofortmeldung, wenn die Versicherungsnummer fehlt (§ 28a Abs. 4 SGB IV); Stammdaten für die Lohnabrechnung |
| Straße (strassenname)<br>Frage: In welcher Straße wohnen Sie?<br>Hilfe: Nur der Straßenname; die Hausnummer kommt als Nächstes. Hat Ihre Anschrift keinen Straßennamen, tragen Sie hier den Namen des Orts oder Ortsteils ein. | Beschäftigte Person | Text, höchstens 33 Zeichen, Hinweis bei Zeichen, die die Meldung zur Sozialversicherung nicht annimmt | immer | Pflicht | Inhalt der Sofortmeldung, wenn die Versicherungsnummer fehlt (§ 28a Abs. 4 SGB IV); Stammdaten für die Lohnabrechnung |
| Hausnummer (hausnummer)<br>Frage: Welche Hausnummer hat die Anschrift?<br>Hilfe: Mit Zusatz, zum Beispiel „12a“. Leer lassen, wenn die Anschrift keine Hausnummer hat.<br>Knöpfe: „Keine Hausnummer“ (leer lassen) | Beschäftigte Person | Text, höchstens 9 Zeichen, Hinweis bei Zeichen, die die Meldung zur Sozialversicherung nicht annimmt | immer | optional | Inhalt der Sofortmeldung, wenn die Versicherungsnummer fehlt (§ 28a Abs. 4 SGB IV); Stammdaten für die Lohnabrechnung – die Meldungen führen Straße und Hausnummer getrennt |
| Anschriftenzusatz (anschriftZusatz)<br>Frage: Gibt es einen Zusatz zur Anschrift?<br>Hilfe: Zum Beispiel „bei Müller“ oder „Hinterhaus“. Sonst leer lassen.<br>Knöpfe: „Kein Zusatz“ (leer lassen) | Beschäftigte Person | Text, höchstens 40 Zeichen | immer | optional | Inhalt der Sofortmeldung, wenn die Versicherungsnummer fehlt (§ 28a Abs. 4 SGB IV); Stammdaten für die Lohnabrechnung |
| Postleitzahl (postleitzahl)<br>Frage: Wie lautet Ihre Postleitzahl?<br>Hilfe: 5 Ziffern. | Beschäftigte Person | Text, deutsche Postleitzahl (5 Ziffern) | erst wenn „Liegt die Anschrift im Ausland?“ mit „Nein“ beantwortet ist<br>Warum: Eine deutsche Postleitzahl hat immer 5 Ziffern und wird darauf geprüft. Deshalb wird sie nur bei einer Anschrift in Deutschland so gefragt. | Pflicht | Inhalt der Sofortmeldung, wenn die Versicherungsnummer fehlt (§ 28a Abs. 4 SGB IV); Stammdaten für die Lohnabrechnung |
| Postleitzahl (Ausland) (postleitzahlAusland)<br>Frage: Wie lautet die Postleitzahl?<br>Hilfe: So, wie sie in Ihrem Wohnstaat geschrieben wird. Gibt es in dem Staat keine Postleitzahlen, klicken Sie „Keine Postleitzahl“.<br>Knöpfe: „Keine Postleitzahl“ (leer lassen) | Beschäftigte Person | Text, höchstens 10 Zeichen, Hinweis bei Zeichen, die die Meldung zur Sozialversicherung nicht annimmt | erst wenn „Liegt die Anschrift im Ausland?“ mit „Ja“ beantwortet ist<br>Warum: Postleitzahlen im Ausland haben andere Formate; für die Staaten, deren Format die Meldungen zur Sozialversicherung festlegen, prüft die App es als Hinweis. Pflicht ist sie, außer in Staaten ohne Postleitzahlen. | Pflicht, wenn nicht zutrifft, dass bei „Staat“ ein Eintrag gewählt ist, der zu „Staaten ohne Postleitzahlen“ gehört | Inhalt der Sofortmeldung, wenn die Versicherungsnummer fehlt (§ 28a Abs. 4 SGB IV); Stammdaten für die Lohnabrechnung |
| Wohnort (wohnort)<br>Frage: In welchem Ort wohnen Sie? | Beschäftigte Person | Text, höchstens 34 Zeichen, Hinweis bei Zeichen, die die Meldung zur Sozialversicherung nicht annimmt | immer | Pflicht | Inhalt der Sofortmeldung, wenn die Versicherungsnummer fehlt (§ 28a Abs. 4 SGB IV); Stammdaten für die Lohnabrechnung |

### 3. Gesetzliche Vertretung (nur bei Minderjährigen)

| Feld | Zuständig | Art | Eingabe möglich | Pflicht | Zweck |
| --- | --- | --- | --- | --- | --- |
| Vor- und Familienname der gesetzlichen Vertretung (vertretungName)<br>Frage: Wie lautet Ihr Vor- und Familienname?<br>Hilfe: Sie unterschreiben als gesetzliche Vertretung der minderjährigen Person – als Elternteil, Vormund oder Pfleger. | Gesetzliche Vertretung | Text | immer | Pflicht | Nachweis, wer für die minderjährige Person unterschreibt |
| Art der Unterschrift (vertretungUnterschrift)<br>Frage: Wie unterschreiben Sie für die minderjährige Person?<br>Hilfe: Haben beide Eltern das Sorgerecht, vertreten sie ihr Kind gemeinsam (§ 1629 Abs. 1 Satz 2 BGB). Ist der andere Elternteil einverstanden, können Sie allein unterschreiben; eine besondere Form braucht sein Einverständnis nicht. Wissen Sie nicht sicher, ob er einverstanden ist, wählen Sie „Gemeinsam“. | Gesetzliche Vertretung | Auswahl: Allein – ich habe das Sorgerecht allein, oder ich bin Vormund oder für diese Angelegenheit bestellter Pfleger, Allein mit Einverständnis – wir haben das Sorgerecht gemeinsam, und der andere Elternteil ist einverstanden, dass ich allein unterschreibe, Gemeinsam – der andere Elternteil unterschreibt ebenfalls | immer | Pflicht | Ob eine zweite gesetzliche Vertretung unterschreiben muss (§ 1629 Abs. 1 Satz 2 BGB; Vollmacht des anderen Elternteils, BGH, Beschluss vom 29.04.2020 – XII ZB 112/19) |

### 4. Zweite gesetzliche Vertretung (nur bei gemeinsamer Sorge)

| Feld | Zuständig | Art | Eingabe möglich | Pflicht | Zweck |
| --- | --- | --- | --- | --- | --- |
| Vor- und Familienname der zweiten gesetzlichen Vertretung (vertretung2Name)<br>Frage: Wie lautet Ihr Vor- und Familienname?<br>Hilfe: Sie unterschreiben als zweite gesetzliche Vertretung der minderjährigen Person, zum Beispiel als zweiter Elternteil mit gemeinsamem Sorgerecht. | Zweite gesetzliche Vertretung | Text | immer | Pflicht | Nachweis, wer für die minderjährige Person zusätzlich unterschreibt |

### 5. Angaben des Arbeitgebers

| Feld | Zuständig | Art | Eingabe möglich | Pflicht | Zweck |
| --- | --- | --- | --- | --- | --- |
| Firma des Arbeitgebers (agFirma)<br>Frage: Wie lautet die Firma des Arbeitgebers?<br>Hilfe: So, wie sie auf dem Briefkopf oder im Handelsregister steht. | Arbeitgeber | Text; Stammdatum „firma“, kann im Stammdaten-Link gemerkt werden | immer | Pflicht | Kopfzeile des Fragebogens, Zuordnung |
| Betriebsnummer schon vorhanden (agBetriebsnummerVorhanden)<br>Frage: Haben Sie schon eine Betriebsnummer?<br>Hilfe: Wer zum ersten Mal jemanden beschäftigt, hat sie oft noch nicht: Die Bundesagentur für Arbeit vergibt sie auf Antrag, den auch Ihre Lohnabrechnung stellen kann. Ohne sie lässt sich die Sofortmeldung nicht senden; bitte beantragen Sie sie vor dem ersten Arbeitstag. Kennen Sie die Nummer nur nicht auswendig, bleiben Sie bei „Ja“. | Arbeitgeber | Ja/Nein; vorbelegt: Ja | immer | Pflicht | Betriebsnummer als Inhalt der Sofortmeldung (§ 28a Abs. 4 SGB IV), solange sie noch fehlt (§ 18i SGB IV) |
| Betriebsnummer des Arbeitgebers (agBetriebsnummer)<br>Frage: Wie lautet die Betriebsnummer?<br>Hilfe: 8 Ziffern, vergeben von der Bundesagentur für Arbeit. Sie steht auf den Meldungen zur Sozialversicherung; Ihre Lohnabrechnung kennt sie. | Arbeitgeber | Betriebsnummer (8 Ziffern); Stammdatum „betriebsnummer“, kann im Stammdaten-Link gemerkt werden | erst wenn „Betriebsnummer schon vorhanden“ mit „Ja“ beantwortet ist<br>Warum: Wer noch keine Betriebsnummer hat, kann sie nicht angeben; sie wird nachgereicht. | Pflicht | Inhalt der Sofortmeldung (§ 28a Abs. 4 SGB IV) |
| Wirtschaftsbereich (agBranche)<br>Frage: Zu welchem Wirtschaftsbereich gehört der Betrieb?<br>Hilfe: Es zählt der Betrieb als Ganzes, nicht die Tätigkeit der einzelnen Person. Ist er nur zum Teil in einem dieser Bereiche tätig, kommt es auf den Unternehmenszweck an und darauf, was die meisten Beschäftigten tun; widerspricht sich beides, entscheidet der Zweck. Die Sofortmeldung ist nur in diesen Bereichen vorgeschrieben; dort müssen die Beschäftigten bei der Arbeit auch ihre Ausweispapiere mitführen. | Arbeitgeber | Auswahl: Baugewerbe, Gaststätten- und Beherbergungsgewerbe, Personenbeförderungsgewerbe, Speditions-, Transport- und damit verbundenes Logistikgewerbe, auch plattformbasierte Lieferdienste, Schaustellergewerbe, Gebäudereinigungsgewerbe, Auf- und Abbau von Messen und Ausstellungen, Fleischwirtschaft (ohne Fleischerhandwerk), Prostitutionsgewerbe, Wach- und Sicherheitsgewerbe, Friseur- und Kosmetikgewerbe, Der Betrieb gehört zu keinem dieser Bereiche; Stammdatum „branche“, kann im Stammdaten-Link gemerkt werden | immer | Pflicht | Pflicht zur Sofortmeldung (§ 28a Abs. 4 SGB IV; maßgeblich ist der Betrieb als Ganzes, Gemeinsames Rundschreiben Meldeverfahren Tz. 1.1.8) und zum Mitführen der Ausweispapiere (§ 2a Abs. 1 SchwarzArbG); Stammdaten für die Lohnabrechnung |
| Familienname der beschäftigten Person (agFamilienname)<br>Frage: Wie lautet der Familienname der beschäftigten Person?<br>Hilfe: Ohne Titel wie „Dr.“ und ohne Vorsatzwort wie „von“; danach fragt der Teil der beschäftigten Person gesondert. | Arbeitgeber | Text, höchstens 30 Zeichen | immer<br>Belegt Beschäftigte Person vor („Familienname“): liegt dessen abgeschlossener Teil vor, steht die Angabe schon da, wird gefragt und bleibt änderbar<br>Warum: Steht schon im abgeschlossenen Teil der beschäftigten Person; hier zum Prüfen vorbelegt. | Pflicht | Zuordnung zu den Angaben der beschäftigten Person |
| Vornamen der beschäftigten Person (agVorname)<br>Frage: Wie lauten die Vornamen der beschäftigten Person?<br>Hilfe: Alle Vornamen, wie im Ausweis. Steht dort nur ein einziger Name, gehört er zum Familiennamen und hierher nur das Zeichen „+“. | Arbeitgeber | Text, höchstens 30 Zeichen | immer<br>Belegt Beschäftigte Person vor („Vornamen“): liegt dessen abgeschlossener Teil vor, steht die Angabe schon da, wird gefragt und bleibt änderbar<br>Warum: Steht schon im abgeschlossenen Teil der beschäftigten Person; hier zum Prüfen vorbelegt. | Pflicht | Zuordnung zu den Angaben der beschäftigten Person |
| Personalnummer (agPersonalnummer)<br>Frage: Welche Personalnummer hat die Person?<br>Hilfe: Nur, wenn schon eine vergeben ist. | Arbeitgeber | Text | immer | optional | Zuordnung in der Lohnabrechnung |
| Tag der Beschäftigungsaufnahme (agBeschaeftigungsbeginn)<br>Frage: An welchem Tag beginnt die Beschäftigung?<br>Hilfe: Der erste Arbeitstag. Die Sofortmeldung muss spätestens bei Arbeitsaufnahme erstattet sein. | Arbeitgeber | Datum | immer | Pflicht | Inhalt der Sofortmeldung (§ 28a Abs. 4 SGB IV) |
| Hinweis zu den Ausweispapieren (agAusweisHinweis)<br>Frage: Haben Sie der Person den Hinweis zu den Ausweispapieren auf Papier gegeben?<br>Hilfe: Der Arbeitgeber muss vor dem Arbeitsbeginn nachweislich und schriftlich darauf hinweisen, dass Ausweispapiere bei der Arbeit mitzuführen sind. Das Blatt dazu können Sie hier erstellen: ausdrucken, unterschreiben lassen, aufbewahren, solange die Beschäftigung dauert, und bei einer Prüfung vorlegen. | Arbeitgeber | Auswahl: Ja, die Person hat ihn erhalten, Noch nicht, ich hole das vor dem Arbeitsbeginn nach | immer | Pflicht | Nachweis des schriftlichen Hinweises auf die Mitführungspflicht (§ 2a Abs. 2 SchwarzArbG) |

## Abhängigkeiten

Eingerückte Angaben beruhen auf der Angabe darüber und werden erst abgefragt, wenn diese sie öffnet, in der Reihenfolge des Formulars. Fällt die Voraussetzung später weg, bleibt die Antwort bis zur Unterschrift erhalten (sie kommt zurück, wenn die Voraussetzung wieder gilt), wird aber nicht mit unterschrieben.

- Titel, Vorsatzwort oder Namenszusatz (Beschäftigte Person; unabhängig)
  - Titel (Beschäftigte Person; Ebene 1) – erst wenn „Titel, Vorsatzwort oder Namenszusatz“ mit „Ja“ beantwortet ist
  - Vorsatzwort (Beschäftigte Person; Ebene 1) – erst wenn „Titel, Vorsatzwort oder Namenszusatz“ mit „Ja“ beantwortet ist
  - Namenszusatz (Beschäftigte Person; Ebene 1) – erst wenn „Titel, Vorsatzwort oder Namenszusatz“ mit „Ja“ beantwortet ist
- Ist Ihr Geburtsname gleich Ihrem Familiennamen? (Beschäftigte Person; unabhängig)
  - Geburtsname (Beschäftigte Person; Ebene 1) – erst wenn „Ist Ihr Geburtsname gleich Ihrem Familiennamen?“ mit „Nein“ beantwortet ist
- In Deutschland geboren? (Beschäftigte Person; unabhängig)
  - Geburtsland (Beschäftigte Person; Ebene 1) – erst wenn „In Deutschland geboren?“ mit „Nein“ beantwortet ist
- Deutsche Staatsangehörigkeit? (Beschäftigte Person; unabhängig)
  - Staatsangehörigkeit (Beschäftigte Person; Ebene 1) – erst wenn „Deutsche Staatsangehörigkeit?“ mit „Nein“ beantwortet ist
- Liegt die Anschrift im Ausland? (Beschäftigte Person; unabhängig)
  - Staat (Beschäftigte Person; Ebene 1) – erst wenn „Liegt die Anschrift im Ausland?“ mit „Ja“ beantwortet ist
  - Postleitzahl (Beschäftigte Person; Ebene 1) – erst wenn „Liegt die Anschrift im Ausland?“ mit „Nein“ beantwortet ist
  - Postleitzahl (Ausland) (Beschäftigte Person; Ebene 1) – erst wenn „Liegt die Anschrift im Ausland?“ mit „Ja“ beantwortet ist
- Betriebsnummer schon vorhanden (Arbeitgeber; unabhängig)
  - Betriebsnummer des Arbeitgebers (Arbeitgeber; Ebene 1) – erst wenn „Betriebsnummer schon vorhanden“ mit „Ja“ beantwortet ist

Alle übrigen Angaben sind unabhängig.

## Hinweise zur Kenntnisnahme

### Datenschutzhinweis

- Kenntnisnahme durch: Beschäftigte Person
- Art: wird in der App gelesen und bestätigt
- Stand: 25.12.2026

> Ihr Arbeitgeber verarbeitet diese Angaben, um den Beginn Ihrer Beschäftigung an die Datenstelle der Träger der Rentenversicherung zu melden (Sofortmeldung nach § 28a Abs. 4 SGB IV) und um Ihre Beschäftigung abzurechnen. Rechtsgrundlage ist Art. 6 Abs. 1 Buchst. b und c DSGVO. Sie sind gesetzlich verpflichtet, diese Angaben zu machen (§ 28o Abs. 1 SGB IV); ohne sie kann die Meldung nicht erstattet werden.
>
> Verantwortlich ist Ihr Arbeitgeber. Seine Kontaktdaten und gegebenenfalls die seines Datenschutzbeauftragten stehen in der Datenschutzinformation für Beschäftigte, die Sie von Ihrem Arbeitgeber erhalten. Empfänger sind die vom Arbeitgeber beauftragte lohnabrechnende Stelle und die Datenstelle der Träger der Rentenversicherung. Die Angaben werden aufbewahrt, solange gesetzliche Fristen es verlangen (unter anderem § 28f SGB IV, § 41 EStG).
>
> Sie haben das Recht auf Auskunft, Berichtigung, Löschung und Einschränkung der Verarbeitung nach Art. 15 bis 18 DSGVO, soweit die Verarbeitung auf dem Arbeitsvertrag beruht, das Recht, die von Ihnen bereitgestellten Angaben in einem gängigen, maschinenlesbaren Format zu erhalten (Art. 20 DSGVO), und das Recht auf Beschwerde bei einer Datenschutz-Aufsichtsbehörde.
>
> Diese App versendet Ihre Angaben nicht; sie verlassen das Gerät nur als Datei oder als Link, die Sie selbst weitergeben. Damit eine versehentliche Unterbrechung nichts kostet, merkt sich die Online-Fassung einen angefangenen Fragebogen im Browser dieses Geräts – bis Sie eine PDF oder einen Zwischenstand speichern oder den Fragebogen schließen oder verwerfen; sonst wird er nach 7 Tagen beim nächsten Öffnen gelöscht. Beim Aufruf der Seite verarbeitet der Webserver wie bei jeder Website technische Zugriffsdaten (siehe Datenschutzerklärung der Website).

### Hinweis: Ausweispapiere mitführen (§ 2a Schwarzarbeitsbekämpfungsgesetz)

- Kenntnisnahme durch: Beschäftigte Person
- Art: wird in der App gelesen und bestätigt
- Stand: 26.12.2026

> Im Wirtschaftsbereich Ihres Arbeitgebers müssen Sie bei der Arbeit Ihren Personalausweis, Pass, Passersatz oder Ausweisersatz bei sich haben und den Behörden der Zollverwaltung auf Verlangen vorlegen (§ 2a Abs. 1 SchwarzArbG).
>
> Ihr Arbeitgeber muss Sie darauf nachweislich und schriftlich hinweisen (§ 2a Abs. 2 SchwarzArbG). Deshalb bekommen Sie von ihm dazu noch ein Blatt auf Papier und bestätigen dort mit Ihrer Unterschrift, dass Sie es erhalten haben.

Blatt zum Ausdrucken und Unterschreiben:

> Sie arbeiten in einem Wirtschaftsbereich, in dem das Gesetz verlangt, Ausweispapiere mitzuführen.
>
> Bei der Arbeit müssen Sie Ihren Personalausweis, Pass, Passersatz oder Ausweisersatz bei sich haben und den Behörden der Zollverwaltung auf Verlangen vorlegen (§ 2a Abs. 1 Schwarzarbeitsbekämpfungsgesetz). Das gilt an jedem Arbeitstag und ab dem ersten.

## Was eine Vorlage nicht enthält

„Vorlage erstellen“ macht aus den Antworten einen Link für weitere Fragebögen. Diese Angaben betreffen nur eine Person oder einen Fall und bleiben draußen, ebenso Tabellen und was ein anderer Teil festlegt:

- „Familienname der beschäftigten Person“ (Arbeitgeber)
- „Vornamen der beschäftigten Person“ (Arbeitgeber)
- „Personalnummer“ (Arbeitgeber)
- „Tag der Beschäftigungsaufnahme“ (Arbeitgeber)
- „Hinweis zu den Ausweispapieren“ (Arbeitgeber)

## Verknüpfung der Teile

- Beschäftigte Person und Arbeitgeber: Wer zuletzt abschließt, bestätigt die aktuelle Fassung des anderen Teils. Ohne diese Verknüpfung ist der Fragebogen nicht vollständig.

## Prüfregeln

- „Familienname“ (Beschäftigte Person) und „Familienname der beschäftigten Person“ (Arbeitgeber) sollen übereinstimmen. Sonst: „Der Familienname weicht zwischen den Angaben der beschäftigten Person und des Arbeitgebers ab.“
- „Vornamen“ (Beschäftigte Person) und „Vornamen der beschäftigten Person“ (Arbeitgeber) sollen übereinstimmen. Sonst: „Die Vornamen weichen zwischen den Angaben der beschäftigten Person und des Arbeitgebers ab.“

## Zuordnung getrennt eingegangener Teile

- Familienname: „Familienname“ (Beschäftigte Person) = „Familienname der beschäftigten Person“ (Arbeitgeber)
- Vornamen: „Vornamen“ (Beschäftigte Person) = „Vornamen der beschäftigten Person“ (Arbeitgeber)

Ein Vorschlag zur Verknüpfung entsteht nur, wenn alle Merkmale übereinstimmen. Verknüpft wird nur auf menschliche Entscheidung.

## Prüfhinweise für den Empfänger (Lohnabrechnende Stelle)

Nur Hinweise: Sie blockieren nichts und werden nicht unterschrieben. Sie erscheinen bei der Zusammenführung, sobald alle genannten Teile vorliegen.

- „Die Versicherungsnummer passt nicht ganz zu Geburtsdatum, Geburtsname oder Geschlecht. Das kann richtig sein – die Nummer bleibt auch nach einer Namensänderung oder einer späteren Korrektur gleich –, bitte aber mit dem Sozialversicherungsausweis vergleichen.“ – wenn „Versicherungsnummer der Rentenversicherung (falls bekannt)“ nicht zu „Geburtsdatum“, „Geburtsname“ (sonst „Familienname“) oder „Geschlecht“ passt (§ 2 VKVV; Gemeinsames Rundschreiben Meldeverfahren Tz. 3.1.1) – wird auch der ausfüllenden Person angezeigt
- „Ohne deutsche Staatsangehörigkeit und am Ersten eines Monats geboren: Fehlt im Ausweis Tag oder Monat der Geburt, trägt die Person dafür 01 ein. Bitte mit dem Ausweis vergleichen. In den Meldungen zur Sozialversicherung steht für unbekannte Teile 00 statt 01 (fehlt der Monat, auch für den Tag). Das Alter ist dann unsicher, zum Beispiel für die Volljährigkeit.“ – wenn „Deutsche Staatsangehörigkeit?“ mit „Nein“ beantwortet ist und „Geburtsdatum“ der Erste eines Monats ist (Gemeinsames Rundschreiben Meldeverfahren Tz. 3.1, 3.1.1.2; DSME, Datenbaustein DBGB)
- „Die Postleitzahl hat nicht das Format, das die Meldungen zur Sozialversicherung für diesen Staat verlangen. Bitte prüfen.“ – wenn „Postleitzahl (Ausland)“ nicht dem Format der Postleitzahlen von „Staat“ entspricht (Gemeinsames Rundschreiben Meldeverfahren, Anlage 18) – wird auch der ausfüllenden Person angezeigt
- „Der Arbeitgeber hat noch keine Betriebsnummer. Ohne sie lässt sich die Sofortmeldung nicht senden: vor dem ersten Arbeitstag bei der Bundesagentur für Arbeit beantragen lassen; den Antrag kann auch die lohnabrechnende Stelle für ihn stellen.“ – wenn „Betriebsnummer schon vorhanden“ mit „Nein“ beantwortet ist (§ 18i, § 28a Abs. 4 SGB IV; Gemeinsames Rundschreiben Meldeverfahren Tz. 1.3.2.2)
- „Der schriftliche Hinweis auf die Pflicht, Ausweispapiere mitzuführen, ist noch nicht ausgehändigt: bitte vor dem Arbeitsbeginn nachholen lassen. Das Blatt dazu erstellt die App beim Arbeitgeber.“ – wenn bei „Hinweis zu den Ausweispapieren“ „Noch nicht, ich hole das vor dem Arbeitsbeginn nach“ gewählt ist (§ 2a Abs. 2 SchwarzArbG)

## Was dieser Fragebogen nicht abdeckt

- Der Fragebogen ist nicht die Sofortmeldung selbst: Die Meldung an die Rentenversicherung (§ 28a Abs. 4 SGB IV) erstattet die lohnabrechnende Stelle mit diesen Angaben spätestens bei Beschäftigungsaufnahme.
- Der Hinweis auf die Mitführungspflicht wird auf Papier ausgehändigt. Die App erstellt das Blatt dazu; der Fragebogen hält nur fest, dass die Person den Hinweis gelesen und der Arbeitgeber das Blatt ausgehändigt hat.
- Er fragt nur, was die Sofortmeldung braucht; die übrigen Angaben für die Lohnabrechnung folgen im Personalfragebogen.

## Sonderfälle, die Abschließen und Weitergeben sperren

- Eine Sofortmeldung ist nur für Betriebe der genannten Wirtschaftsbereiche vorgeschrieben. Es zählt der Betrieb als Ganzes: der Unternehmenszweck und was die meisten Beschäftigten tun; widerspricht sich beides, entscheidet der Zweck. Gehört der Betrieb danach zu keinem dieser Bereiche, ist der Fragebogen nicht für ihn gedacht. – wenn bei „Wirtschaftsbereich“ „Der Betrieb gehört zu keinem dieser Bereiche“ gewählt ist (§ 28a Abs. 4 SGB IV; Gemeinsames Rundschreiben Meldeverfahren Tz. 1.1.8)

## Rechtliche Hinweise

- Die Unterschrift in dieser App ist eine einfache elektronische Signatur (Art. 3 Nr. 10 eIDAS-Verordnung). Für die Angaben zur Sofortmeldung schreibt das Gesetz keine besondere Form vor.
- Dieser Fragebogen ist nicht die Sofortmeldung selbst. Der Arbeitgeber meldet den Beginn der Beschäftigung bei deren Aufnahme an die Datenstelle der Träger der Rentenversicherung (§ 28a Abs. 4 SGB IV).
- Den Hinweis auf die Pflicht, Ausweispapiere mitzuführen, gibt der Arbeitgeber nachweislich und schriftlich (§ 2a Abs. 2 SchwarzArbG). Er händigt ihn deshalb auf Papier aus; das Lesen im Fragebogen ersetzt das Blatt nicht.
- Die Unterschrift der gesetzlichen Vertretung bestätigt die Angaben im Fragebogen. Sie ersetzt nicht ihre Zustimmung zum Arbeits- oder Ausbildungsvertrag; bei gemeinsamer Sorge stimmen beide Eltern zu oder einer mit Vollmacht des anderen.
