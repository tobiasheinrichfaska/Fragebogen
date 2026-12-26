# Feldkatalog: Zustimmung zur elektronischen Übermittlung der Steuererklärungen

> Aus der Formulardefinition erzeugt. Nicht von Hand ändern: nach jeder Änderung der
> Definition `npm run catalogue` ausführen.

| Angabe | Wert |
| --- | --- |
| Formular | steuerfreigabe, Version 1.3.0 |
| Status | Entwurf zur fachlichen Freigabe, noch nicht veröffentlicht |
| Gültigkeit | gilt für „Datum des Anschreibens“ ab 01.01.2026 |
| Stand | zuletzt überarbeitet am 26.12.2026 um 09:13 |
| Definition (SHA-256) | 17789cc4207f472a18c5d127a1ae4917b7fa7cd3feb896966ab9c7db4bb1d825 |
| Unterschrift | Einfache elektronische Unterschrift in der App genügt |
| Warum die Unterschrift in der App genügt | Für die Zustimmung zur Übermittlung an das Finanzamt schreibt das Gesetz keine Form vor (§ 87d Abs. 3 AO); nach den Hinweisen der Bundessteuerberaterkammer genügt für Steuererklärungen eine Freigabe. Deshalb genügt eine einfache elektronische Signatur – gezeichnet oder als getippter Name (Art. 3 Nr. 10 eIDAS-Verordnung). Sie gilt nur für die Erklärungen, die Ihnen die Kanzlei mit dem genannten Schreiben übersandt hat. |
| Empfänger | Kanzlei |

## Rollen

| Rolle | Unterschrift | Erforderlich | Name der unterzeichnenden Person | Bestätigungstext | Überschrift beim Ausfüllen |
| --- | --- | --- | --- | --- | --- |
| Kanzlei (kanzlei) | keine | freiwillig – belegt nur Angaben der anderen vor | – | Wir legen die Erklärungen mit diesen Angaben zur Zustimmung vor; unsere Allgemeinen Geschäftsbedingungen haben wir mit den Erklärungen übersandt. | Vorlage der Kanzlei |
| Mandant / Steuerpflichtiger (mandant) | Pflicht | immer | aus „Name der unterschreibenden Person“ | Ich habe die oben genannten Erklärungen geprüft und habe keine Änderungswünsche. Ich beauftrage die Kanzlei, sie elektronisch einzureichen; Einschränkungen, die oben stehen, gelten dabei. Die Allgemeinen Geschäftsbedingungen, die mir die Kanzlei mit den Erklärungen übersandt hat, habe ich zur Kenntnis genommen und bin damit einverstanden. | Zustimmung |
| Ehegatte / Lebenspartner (ehegatte) | Pflicht | nur wenn bei „Veranlagung“ „Zusammenveranlagung (§ 26b EStG)“ gewählt ist (nach dem abgeschlossenen Teil, der das angibt)<br>Warum: Bei Zusammenveranlagung geben beide Ehegatten oder Lebenspartner eine gemeinsame Erklärung ab (§ 25 Abs. 3 Satz 2 EStG); deshalb stimmt auch der andere zu. | aus „Ihr Vor- und Familienname“ | Ich habe die gemeinsame Einkommensteuererklärung geprüft und habe keine Änderungswünsche. Ich beauftrage die Kanzlei, sie elektronisch einzureichen; Einschränkungen, die oben stehen, gelten dabei. Die Allgemeinen Geschäftsbedingungen, die mir die Kanzlei mit der Erklärung übersandt hat, habe ich zur Kenntnis genommen und bin damit einverstanden. | Zustimmung Ehegatte / Lebenspartner |

## Felder

### 1. Vorlage der Kanzlei

| Feld | Zuständig | Art | Eingabe möglich | Pflicht | Zweck |
| --- | --- | --- | --- | --- | --- |
| Mandant / Steuerpflichtiger (mandantName)<br>Frage: Für wen legen Sie die Erklärungen vor?<br>Hilfe: Vor- und Familienname oder Firma. | Kanzlei | Text, höchstens 70 Zeichen | immer | Pflicht | Wessen Erklärungen die Zustimmung betrifft |
| Datum des Anschreibens (vorlageDatum)<br>Frage: Von wann ist das Schreiben, mit dem Sie die Erklärungen übersandt haben? | Kanzlei | Datum, spätestens heute; wird nicht aus einer anderen Datei übernommen | immer | Pflicht | Bezeichnet die übersandte Fassung, an die die Zustimmung gebunden ist (§ 87d Abs. 3 AO); Stichtag dieser Fassung |
| Erklärungen (erklaerungen)<br>Frage: Welche Erklärungen haben Sie übersandt?<br>Hilfe: Alle, die mit diesem Schreiben zur Zustimmung vorliegen. Ob es von der Anlage EÜR, der Gewerbe- oder der Umsatzsteuererklärung mehrere sind und ob eine Zerlegungserklärung dazugehört, fragt der Fragebogen danach. | Kanzlei | Mehrfachauswahl: Einkommensteuererklärung, Gesonderte und einheitliche Feststellungserklärung, Gewinnermittlung (Anlage EÜR), Körperschaftsteuererklärung, Gewerbesteuererklärung, Umsatzsteuererklärung, Zusammenfassende Meldung, E-Bilanz, Digitaler Finanzbericht (an Banken), Offenlegung oder Hinterlegung beim Unternehmensregister; wird nicht aus einer anderen Datei übernommen | immer | Pflicht | Bezeichnet die übersandte Fassung, an die die Zustimmung gebunden ist (§ 87d Abs. 3 AO) |
| Anlage EÜR: Anzahl (euerAnzahl)<br>Frage: Wie viele Anlagen EÜR haben Sie übersandt? | Kanzlei | Auswahl: Eine, Mehrere; wird nicht aus einer anderen Datei übernommen | erst wenn bei „Erklärungen“ „Gewinnermittlung (Anlage EÜR)“ angekreuzt ist<br>Warum: Nur wenn eine Anlage EÜR vorliegt, fragt der Fragebogen, ob es eine oder mehrere sind. | Pflicht | Bezeichnet die übersandte Fassung, an die die Zustimmung gebunden ist (§ 87d Abs. 3 AO) |
| Anlagen EÜR: Bezeichnungen (euerBezeichnungen)<br>Frage: Welche Anlagen EÜR sind es?<br>Hilfe: Je Zeile eine, wie im Anschreiben bezeichnet – zum Beispiel nach Betrieb oder Jahr. | Kanzlei | Text, mehrzeilig, höchstens 1000 Zeichen; wird nicht aus einer anderen Datei übernommen | erst wenn bei „Anlage EÜR: Anzahl“ „Mehrere“ gewählt ist<br>Warum: Bei mehreren Anlagen EÜR nennt die Kanzlei jede mit ihrer Bezeichnung, damit die Zustimmung genau diese betrifft. | Pflicht | Bezeichnet die übersandte Fassung, an die die Zustimmung gebunden ist (§ 87d Abs. 3 AO) |
| Gewerbesteuererklärung: Anzahl (gewstAnzahl)<br>Frage: Wie viele Gewerbesteuererklärungen haben Sie übersandt? | Kanzlei | Auswahl: Eine, Mehrere; wird nicht aus einer anderen Datei übernommen | erst wenn bei „Erklärungen“ „Gewerbesteuererklärung“ angekreuzt ist<br>Warum: Nur wenn eine Gewerbesteuererklärung vorliegt, fragt der Fragebogen, ob es eine oder mehrere sind. | Pflicht | Bezeichnet die übersandte Fassung, an die die Zustimmung gebunden ist (§ 87d Abs. 3 AO) |
| Gewerbesteuererklärungen: Bezeichnungen (gewstBezeichnungen)<br>Frage: Welche Gewerbesteuererklärungen sind es?<br>Hilfe: Je Zeile eine, wie im Anschreiben bezeichnet – zum Beispiel nach Betrieb oder Jahr. | Kanzlei | Text, mehrzeilig, höchstens 1000 Zeichen; wird nicht aus einer anderen Datei übernommen | erst wenn bei „Gewerbesteuererklärung: Anzahl“ „Mehrere“ gewählt ist<br>Warum: Bei mehreren Gewerbesteuererklärungen nennt die Kanzlei jede mit ihrer Bezeichnung, damit die Zustimmung genau diese betrifft. | Pflicht | Bezeichnet die übersandte Fassung, an die die Zustimmung gebunden ist (§ 87d Abs. 3 AO) |
| Zerlegungserklärung (zerlegung)<br>Frage: Gehört eine Zerlegungserklärung zur Gewerbesteuererklärung?<br>Hilfe: Wenn Betriebsstätten in mehreren Gemeinden lagen (§ 28 GewStG). Bei mehreren Gewerbesteuererklärungen: zu mindestens einer von ihnen. | Kanzlei | Ja/Nein; wird nicht aus einer anderen Datei übernommen | erst wenn bei „Erklärungen“ „Gewerbesteuererklärung“ angekreuzt ist<br>Warum: Eine Zerlegungserklärung gibt es nur zusammen mit der Gewerbesteuererklärung (§ 14a Satz 1 GewStG). | Pflicht | Bezeichnet die übersandte Fassung, an die die Zustimmung gebunden ist (§ 87d Abs. 3 AO) |
| Zerlegungserklärung zu (zerlegungBei)<br>Frage: Zu welchen Gewerbesteuererklärungen gehört eine Zerlegungserklärung?<br>Hilfe: Je Zeile eine, so bezeichnet wie oben bei den Gewerbesteuererklärungen. | Kanzlei | Text, mehrzeilig, höchstens 1000 Zeichen; wird nicht aus einer anderen Datei übernommen | erst wenn „Zerlegungserklärung“ mit „Ja“ beantwortet ist und bei „Gewerbesteuererklärung: Anzahl“ „Mehrere“ gewählt ist<br>Warum: Bei mehreren Gewerbesteuererklärungen nennt die Kanzlei, zu welchen eine Zerlegungserklärung gehört. | Pflicht | Bezeichnet die übersandte Fassung, an die die Zustimmung gebunden ist (§ 87d Abs. 3 AO) |
| Umsatzsteuererklärung: Anzahl (ustAnzahl)<br>Frage: Wie viele Umsatzsteuererklärungen haben Sie übersandt? | Kanzlei | Auswahl: Eine, Mehrere; wird nicht aus einer anderen Datei übernommen | erst wenn bei „Erklärungen“ „Umsatzsteuererklärung“ angekreuzt ist<br>Warum: Nur wenn eine Umsatzsteuererklärung vorliegt, fragt der Fragebogen, ob es eine oder mehrere sind. | Pflicht | Bezeichnet die übersandte Fassung, an die die Zustimmung gebunden ist (§ 87d Abs. 3 AO) |
| Umsatzsteuererklärungen: Bezeichnungen (ustBezeichnungen)<br>Frage: Welche Umsatzsteuererklärungen sind es?<br>Hilfe: Je Zeile eine, wie im Anschreiben bezeichnet – zum Beispiel nach Jahr. | Kanzlei | Text, mehrzeilig, höchstens 1000 Zeichen; wird nicht aus einer anderen Datei übernommen | erst wenn bei „Umsatzsteuererklärung: Anzahl“ „Mehrere“ gewählt ist<br>Warum: Bei mehreren Umsatzsteuererklärungen nennt die Kanzlei jede mit ihrer Bezeichnung, damit die Zustimmung genau diese betrifft. | Pflicht | Bezeichnet die übersandte Fassung, an die die Zustimmung gebunden ist (§ 87d Abs. 3 AO) |
| Veranlagung (veranlagung)<br>Frage: Einzel- oder Zusammenveranlagung? | Kanzlei | Auswahl: Einzelveranlagung (auch von Ehegatten, § 26a EStG), Zusammenveranlagung (§ 26b EStG); wird nicht aus einer anderen Datei übernommen | erst wenn bei „Erklärungen“ „Einkommensteuererklärung“ angekreuzt ist<br>Warum: Eine Veranlagung gibt es nur bei der Einkommensteuer; sie entscheidet, ob auch der Ehegatte oder Lebenspartner zustimmt. | Pflicht | Entscheidet, ob auch der Ehegatte oder Lebenspartner zustimmt (§ 25 Abs. 3 Satz 2 EStG) |
| Ehegatte / Lebenspartner (ehegatteNameKanzlei)<br>Frage: Wie heißt der Ehegatte oder Lebenspartner?<br>Hilfe: Vor- und Familienname. Er stimmt mit zu. | Kanzlei | Text, höchstens 70 Zeichen; wird nicht aus einer anderen Datei übernommen | erst wenn bei „Veranlagung“ „Zusammenveranlagung (§ 26b EStG)“ gewählt ist<br>Warum: Nur bei Zusammenveranlagung stimmt der Ehegatte oder Lebenspartner mit zu; dafür nennt die Kanzlei seinen Namen. | Pflicht | Wer bei Zusammenveranlagung mit zustimmt |
| Einschränkungen der Kanzlei (einschraenkungenKanzlei)<br>Frage: Gibt es Einschränkungen zu den übersandten Erklärungen?<br>Hilfe: Zum Beispiel „ohne die noch fehlende Spendenbescheinigung“. Wer nach Ihrem Abschluss unterschreibt, sieht sie vorher und stimmt mit ihnen zu. Wer schon unterschrieben hat, hat sie nicht gesehen: Bitte klären Sie sie dann mit der Person oder lassen Sie sie neu unterschreiben. Leer lassen, wenn es keine gibt. | Kanzlei | Text, mehrzeilig, höchstens 1000 Zeichen; wird nicht aus einer anderen Datei übernommen | immer | optional | Gehört zur übersandten Fassung, an die die Zustimmung gebunden ist (§ 87d Abs. 3 AO) |

### 2. Zustimmung

| Feld | Zuständig | Art | Eingabe möglich | Pflicht | Zweck |
| --- | --- | --- | --- | --- | --- |
| Mandant / Steuerpflichtiger (zustimmungMandant)<br>Frage: Für wen stimmen Sie zu?<br>Hilfe: Vor- und Familienname oder Firma, wie im Anschreiben der Kanzlei. | Mandant / Steuerpflichtiger | Text, höchstens 70 Zeichen | immer<br>Legt Kanzlei fest („Mandant / Steuerpflichtiger“): liegt dessen abgeschlossener Teil vor, wird die Angabe übernommen und nicht gefragt<br>Warum: Den Namen nennt die Kanzlei; liegt ihr Teil vor, steht er hier fest und wird nicht gefragt. | Pflicht | Wessen Erklärungen die Zustimmung betrifft |
| Schreiben der Kanzlei vom (zustimmungSchreibenVom)<br>Frage: Von wann ist das Schreiben, mit dem Sie die Erklärungen erhalten haben? | Mandant / Steuerpflichtiger | Datum; wird nicht aus einer anderen Datei übernommen | immer<br>Legt Kanzlei fest („Datum des Anschreibens“): liegt dessen abgeschlossener Teil vor, wird die Angabe übernommen und nicht gefragt<br>Warum: Das Datum des Schreibens nennt die Kanzlei; liegt ihr Teil vor, steht es hier fest und wird nicht gefragt. | Pflicht | Bezeichnet die übersandte Fassung, an die die Zustimmung gebunden ist (§ 87d Abs. 3 AO) |
| Zustimmung zu diesen Erklärungen (zustimmungErklaerungen)<br>Frage: Welchen Erklärungen stimmen Sie zu? | Mandant / Steuerpflichtiger | Mehrfachauswahl: Einkommensteuererklärung, Gesonderte und einheitliche Feststellungserklärung, Gewinnermittlung (Anlage EÜR), Körperschaftsteuererklärung, Gewerbesteuererklärung, Umsatzsteuererklärung, Zusammenfassende Meldung, E-Bilanz, Digitaler Finanzbericht (an Banken), Offenlegung oder Hinterlegung beim Unternehmensregister; wird nicht aus einer anderen Datei übernommen | immer<br>Legt Kanzlei fest („Erklärungen“): liegt dessen abgeschlossener Teil vor, wird die Angabe übernommen und nicht gefragt<br>Warum: Welche Erklärungen vorliegen, nennt die Kanzlei; liegt ihr Teil vor, steht es hier fest und wird nicht gefragt. | Pflicht | Bezeichnet die übersandte Fassung, an die die Zustimmung gebunden ist (§ 87d Abs. 3 AO) |
| Anlage EÜR: Anzahl (zustimmungEuerAnzahl)<br>Frage: Wie viele Anlagen EÜR haben Sie erhalten? | Mandant / Steuerpflichtiger | Auswahl: Eine, Mehrere; wird nicht aus einer anderen Datei übernommen | erst wenn bei „Zustimmung zu diesen Erklärungen“ „Gewinnermittlung (Anlage EÜR)“ angekreuzt ist<br>Legt Kanzlei fest („Anlage EÜR: Anzahl“): liegt dessen abgeschlossener Teil vor, wird die Angabe übernommen und nicht gefragt<br>Warum: Nur wenn eine Anlage EÜR vorliegt, fragt der Fragebogen, ob es eine oder mehrere sind. Die Anzahl nennt die Kanzlei; liegt ihr Teil vor, steht sie hier fest und wird nicht gefragt. | Pflicht | Bezeichnet die übersandte Fassung, an die die Zustimmung gebunden ist (§ 87d Abs. 3 AO) |
| Anlagen EÜR: Bezeichnungen (zustimmungEuerBezeichnungen)<br>Frage: Welche Anlagen EÜR sind es?<br>Hilfe: Je Zeile eine, wie im Anschreiben bezeichnet – zum Beispiel nach Betrieb oder Jahr. | Mandant / Steuerpflichtiger | Text, mehrzeilig, höchstens 1000 Zeichen; wird nicht aus einer anderen Datei übernommen | erst wenn bei „Anlage EÜR: Anzahl“ „Mehrere“ gewählt ist<br>Legt Kanzlei fest („Anlagen EÜR: Bezeichnungen“): liegt dessen abgeschlossener Teil vor, wird die Angabe übernommen und nicht gefragt<br>Warum: Bei mehreren Anlagen EÜR steht jede mit ihrer Bezeichnung da, damit die Zustimmung genau diese betrifft. Die Bezeichnungen nennt die Kanzlei; liegt ihr Teil vor, stehen sie hier fest und werden nicht gefragt. | Pflicht | Bezeichnet die übersandte Fassung, an die die Zustimmung gebunden ist (§ 87d Abs. 3 AO) |
| Gewerbesteuererklärung: Anzahl (zustimmungGewstAnzahl)<br>Frage: Wie viele Gewerbesteuererklärungen haben Sie erhalten? | Mandant / Steuerpflichtiger | Auswahl: Eine, Mehrere; wird nicht aus einer anderen Datei übernommen | erst wenn bei „Zustimmung zu diesen Erklärungen“ „Gewerbesteuererklärung“ angekreuzt ist<br>Legt Kanzlei fest („Gewerbesteuererklärung: Anzahl“): liegt dessen abgeschlossener Teil vor, wird die Angabe übernommen und nicht gefragt<br>Warum: Nur wenn eine Gewerbesteuererklärung vorliegt, fragt der Fragebogen, ob es eine oder mehrere sind. Die Anzahl nennt die Kanzlei; liegt ihr Teil vor, steht sie hier fest und wird nicht gefragt. | Pflicht | Bezeichnet die übersandte Fassung, an die die Zustimmung gebunden ist (§ 87d Abs. 3 AO) |
| Gewerbesteuererklärungen: Bezeichnungen (zustimmungGewstBezeichnungen)<br>Frage: Welche Gewerbesteuererklärungen sind es?<br>Hilfe: Je Zeile eine, wie im Anschreiben bezeichnet – zum Beispiel nach Betrieb oder Jahr. | Mandant / Steuerpflichtiger | Text, mehrzeilig, höchstens 1000 Zeichen; wird nicht aus einer anderen Datei übernommen | erst wenn bei „Gewerbesteuererklärung: Anzahl“ „Mehrere“ gewählt ist<br>Legt Kanzlei fest („Gewerbesteuererklärungen: Bezeichnungen“): liegt dessen abgeschlossener Teil vor, wird die Angabe übernommen und nicht gefragt<br>Warum: Bei mehreren Gewerbesteuererklärungen steht jede mit ihrer Bezeichnung da, damit die Zustimmung genau diese betrifft. Die Bezeichnungen nennt die Kanzlei; liegt ihr Teil vor, stehen sie hier fest und werden nicht gefragt. | Pflicht | Bezeichnet die übersandte Fassung, an die die Zustimmung gebunden ist (§ 87d Abs. 3 AO) |
| Zerlegungserklärung (zustimmungZerlegung)<br>Frage: Gehört eine Zerlegungserklärung zur Gewerbesteuererklärung?<br>Hilfe: Bei mehreren Gewerbesteuererklärungen: zu mindestens einer von ihnen. | Mandant / Steuerpflichtiger | Ja/Nein; wird nicht aus einer anderen Datei übernommen | erst wenn bei „Zustimmung zu diesen Erklärungen“ „Gewerbesteuererklärung“ angekreuzt ist<br>Legt Kanzlei fest („Zerlegungserklärung“): liegt dessen abgeschlossener Teil vor, wird die Angabe übernommen und nicht gefragt<br>Warum: Eine Zerlegungserklärung gibt es nur zusammen mit der Gewerbesteuererklärung (§ 14a Satz 1 GewStG). Ob sie vorliegt, nennt die Kanzlei; liegt ihr Teil vor, steht es hier fest und wird nicht gefragt. | Pflicht | Bezeichnet die übersandte Fassung, an die die Zustimmung gebunden ist (§ 87d Abs. 3 AO) |
| Zerlegungserklärung zu (zustimmungZerlegungBei)<br>Frage: Zu welchen Gewerbesteuererklärungen gehört eine Zerlegungserklärung?<br>Hilfe: Je Zeile eine, so bezeichnet wie oben bei den Gewerbesteuererklärungen. | Mandant / Steuerpflichtiger | Text, mehrzeilig, höchstens 1000 Zeichen; wird nicht aus einer anderen Datei übernommen | erst wenn „Zerlegungserklärung“ mit „Ja“ beantwortet ist und bei „Gewerbesteuererklärung: Anzahl“ „Mehrere“ gewählt ist<br>Legt Kanzlei fest („Zerlegungserklärung zu“): liegt dessen abgeschlossener Teil vor, wird die Angabe übernommen und nicht gefragt<br>Warum: Bei mehreren Gewerbesteuererklärungen gehört die Zerlegungserklärung zu bestimmten von ihnen. Welche, nennt die Kanzlei; liegt ihr Teil vor, steht es hier fest und wird nicht gefragt. | Pflicht | Bezeichnet die übersandte Fassung, an die die Zustimmung gebunden ist (§ 87d Abs. 3 AO) |
| Umsatzsteuererklärung: Anzahl (zustimmungUstAnzahl)<br>Frage: Wie viele Umsatzsteuererklärungen haben Sie erhalten? | Mandant / Steuerpflichtiger | Auswahl: Eine, Mehrere; wird nicht aus einer anderen Datei übernommen | erst wenn bei „Zustimmung zu diesen Erklärungen“ „Umsatzsteuererklärung“ angekreuzt ist<br>Legt Kanzlei fest („Umsatzsteuererklärung: Anzahl“): liegt dessen abgeschlossener Teil vor, wird die Angabe übernommen und nicht gefragt<br>Warum: Nur wenn eine Umsatzsteuererklärung vorliegt, fragt der Fragebogen, ob es eine oder mehrere sind. Die Anzahl nennt die Kanzlei; liegt ihr Teil vor, steht sie hier fest und wird nicht gefragt. | Pflicht | Bezeichnet die übersandte Fassung, an die die Zustimmung gebunden ist (§ 87d Abs. 3 AO) |
| Umsatzsteuererklärungen: Bezeichnungen (zustimmungUstBezeichnungen)<br>Frage: Welche Umsatzsteuererklärungen sind es?<br>Hilfe: Je Zeile eine, wie im Anschreiben bezeichnet – zum Beispiel nach Jahr. | Mandant / Steuerpflichtiger | Text, mehrzeilig, höchstens 1000 Zeichen; wird nicht aus einer anderen Datei übernommen | erst wenn bei „Umsatzsteuererklärung: Anzahl“ „Mehrere“ gewählt ist<br>Legt Kanzlei fest („Umsatzsteuererklärungen: Bezeichnungen“): liegt dessen abgeschlossener Teil vor, wird die Angabe übernommen und nicht gefragt<br>Warum: Bei mehreren Umsatzsteuererklärungen steht jede mit ihrer Bezeichnung da, damit die Zustimmung genau diese betrifft. Die Bezeichnungen nennt die Kanzlei; liegt ihr Teil vor, stehen sie hier fest und werden nicht gefragt. | Pflicht | Bezeichnet die übersandte Fassung, an die die Zustimmung gebunden ist (§ 87d Abs. 3 AO) |
| Veranlagung (zustimmungVeranlagung)<br>Frage: Einzel- oder Zusammenveranlagung?<br>Hilfe: Bei Zusammenveranlagung stimmt auch Ihr Ehegatte oder Lebenspartner zu. | Mandant / Steuerpflichtiger | Auswahl: Einzelveranlagung (auch von Ehegatten, § 26a EStG), Zusammenveranlagung (§ 26b EStG); wird nicht aus einer anderen Datei übernommen | erst wenn bei „Zustimmung zu diesen Erklärungen“ „Einkommensteuererklärung“ angekreuzt ist<br>Legt Kanzlei fest („Veranlagung“): liegt dessen abgeschlossener Teil vor, wird die Angabe übernommen und nicht gefragt<br>Warum: Eine Veranlagung gibt es nur bei der Einkommensteuer. Sie nennt die Kanzlei; liegt ihr Teil vor, steht sie hier fest und wird nicht gefragt. | Pflicht | Entscheidet, ob auch der Ehegatte oder Lebenspartner zustimmt (§ 25 Abs. 3 Satz 2 EStG) |
| Einschränkungen des Mandanten / Steuerpflichtigen (einschraenkungenMandant)<br>Frage: Möchten Sie Einschränkungen zu Ihrer Zustimmung angeben?<br>Hilfe: Die Kanzlei sieht sie und prüft sie vor der Übermittlung. Leer lassen, wenn es keine gibt. | Mandant / Steuerpflichtiger | Text, mehrzeilig, höchstens 1000 Zeichen; wird nicht aus einer anderen Datei übernommen | immer | optional | Einschränkungen der Zustimmung; die Kanzlei prüft sie vor der Übermittlung |
| Name der unterschreibenden Person (unterzeichnerName)<br>Frage: Wer unterschreibt?<br>Hilfe: Vor- und Familienname. Bei einer Firma die Person, die für sie unterschreibt. Dieser Name steht an der Unterschrift.<br>Vorschlag im Eingabefeld: „‹Mandant / Steuerpflichtiger›“ | Mandant / Steuerpflichtiger | Text, höchstens 70 Zeichen | immer | Pflicht | Wer zustimmt (Name an der Unterschrift) |

### 3. Zustimmung Ehegatte / Lebenspartner

| Feld | Zuständig | Art | Eingabe möglich | Pflicht | Zweck |
| --- | --- | --- | --- | --- | --- |
| Ihr Vor- und Familienname (ehegatteName)<br>Frage: Wie heißen Sie?<br>Hilfe: Dieser Name steht an Ihrer Unterschrift. | Ehegatte / Lebenspartner | Text, höchstens 70 Zeichen | immer<br>Belegt Kanzlei vor („Ehegatte / Lebenspartner“): liegt dessen abgeschlossener Teil vor, steht die Angabe schon da, wird gefragt und bleibt änderbar<br>Warum: Den Namen nennt die Kanzlei; er steht da und kann geändert werden. | Pflicht | Wer mit zustimmt (Name an der Unterschrift) |
| Einschränkungen des Ehegatten / Lebenspartners (einschraenkungenEhegatte)<br>Frage: Möchten Sie Einschränkungen zu Ihrer Zustimmung angeben?<br>Hilfe: Die Kanzlei sieht sie und prüft sie vor der Übermittlung. Leer lassen, wenn es keine gibt. | Ehegatte / Lebenspartner | Text, mehrzeilig, höchstens 1000 Zeichen; wird nicht aus einer anderen Datei übernommen | immer | optional | Einschränkungen der Zustimmung; die Kanzlei prüft sie vor der Übermittlung |

## Abhängigkeiten

Eingerückte Angaben beruhen auf der Angabe darüber und werden erst abgefragt, wenn diese sie öffnet, in der Reihenfolge des Formulars. Fällt die Voraussetzung später weg, bleibt die Antwort bis zur Unterschrift erhalten (sie kommt zurück, wenn die Voraussetzung wieder gilt), wird aber nicht mit unterschrieben.

- Erklärungen (Kanzlei; unabhängig)
  - Anlage EÜR: Anzahl (Kanzlei; Ebene 1) – erst wenn bei „Erklärungen“ „Gewinnermittlung (Anlage EÜR)“ angekreuzt ist
    - Anlagen EÜR: Bezeichnungen (Kanzlei; Ebene 2) – erst wenn bei „Anlage EÜR: Anzahl“ „Mehrere“ gewählt ist
  - Gewerbesteuererklärung: Anzahl (Kanzlei; Ebene 1) – erst wenn bei „Erklärungen“ „Gewerbesteuererklärung“ angekreuzt ist
    - Gewerbesteuererklärungen: Bezeichnungen (Kanzlei; Ebene 2) – erst wenn bei „Gewerbesteuererklärung: Anzahl“ „Mehrere“ gewählt ist
  - Zerlegungserklärung (Kanzlei; Ebene 1) – erst wenn bei „Erklärungen“ „Gewerbesteuererklärung“ angekreuzt ist
    - Zerlegungserklärung zu (Kanzlei; Ebene 2) – erst wenn „Zerlegungserklärung“ mit „Ja“ beantwortet ist und bei „Gewerbesteuererklärung: Anzahl“ „Mehrere“ gewählt ist
  - Umsatzsteuererklärung: Anzahl (Kanzlei; Ebene 1) – erst wenn bei „Erklärungen“ „Umsatzsteuererklärung“ angekreuzt ist
    - Umsatzsteuererklärungen: Bezeichnungen (Kanzlei; Ebene 2) – erst wenn bei „Umsatzsteuererklärung: Anzahl“ „Mehrere“ gewählt ist
  - Veranlagung (Kanzlei; Ebene 1) – erst wenn bei „Erklärungen“ „Einkommensteuererklärung“ angekreuzt ist
    - Ehegatte / Lebenspartner (Kanzlei; Ebene 2) – erst wenn bei „Veranlagung“ „Zusammenveranlagung (§ 26b EStG)“ gewählt ist
- Zustimmung zu diesen Erklärungen (Mandant / Steuerpflichtiger; unabhängig)
  - Anlage EÜR: Anzahl (Mandant / Steuerpflichtiger; Ebene 1) – erst wenn bei „Zustimmung zu diesen Erklärungen“ „Gewinnermittlung (Anlage EÜR)“ angekreuzt ist
    - Anlagen EÜR: Bezeichnungen (Mandant / Steuerpflichtiger; Ebene 2) – erst wenn bei „Anlage EÜR: Anzahl“ „Mehrere“ gewählt ist
  - Gewerbesteuererklärung: Anzahl (Mandant / Steuerpflichtiger; Ebene 1) – erst wenn bei „Zustimmung zu diesen Erklärungen“ „Gewerbesteuererklärung“ angekreuzt ist
    - Gewerbesteuererklärungen: Bezeichnungen (Mandant / Steuerpflichtiger; Ebene 2) – erst wenn bei „Gewerbesteuererklärung: Anzahl“ „Mehrere“ gewählt ist
  - Zerlegungserklärung (Mandant / Steuerpflichtiger; Ebene 1) – erst wenn bei „Zustimmung zu diesen Erklärungen“ „Gewerbesteuererklärung“ angekreuzt ist
    - Zerlegungserklärung zu (Mandant / Steuerpflichtiger; Ebene 2) – erst wenn „Zerlegungserklärung“ mit „Ja“ beantwortet ist und bei „Gewerbesteuererklärung: Anzahl“ „Mehrere“ gewählt ist
  - Umsatzsteuererklärung: Anzahl (Mandant / Steuerpflichtiger; Ebene 1) – erst wenn bei „Zustimmung zu diesen Erklärungen“ „Umsatzsteuererklärung“ angekreuzt ist
    - Umsatzsteuererklärungen: Bezeichnungen (Mandant / Steuerpflichtiger; Ebene 2) – erst wenn bei „Umsatzsteuererklärung: Anzahl“ „Mehrere“ gewählt ist
  - Veranlagung (Mandant / Steuerpflichtiger; Ebene 1) – erst wenn bei „Zustimmung zu diesen Erklärungen“ „Einkommensteuererklärung“ angekreuzt ist

Alle übrigen Angaben sind unabhängig.

## Hinweise zur Kenntnisnahme

### Steuererklärungen

- Kenntnisnahme durch: Mandant / Steuerpflichtiger
- Art: wird in der App gelesen und bestätigt
- Stand: 12.11.2026
- Nur wenn bei „Zustimmung zu diesen Erklärungen“ „Einkommensteuererklärung“ angekreuzt ist oder bei „Zustimmung zu diesen Erklärungen“ „Gesonderte und einheitliche Feststellungserklärung“ angekreuzt ist oder bei „Zustimmung zu diesen Erklärungen“ „Gewinnermittlung (Anlage EÜR)“ angekreuzt ist oder bei „Zustimmung zu diesen Erklärungen“ „Körperschaftsteuererklärung“ angekreuzt ist oder bei „Zustimmung zu diesen Erklärungen“ „Gewerbesteuererklärung“ angekreuzt ist oder bei „Zustimmung zu diesen Erklärungen“ „Umsatzsteuererklärung“ angekreuzt ist oder bei „Zustimmung zu diesen Erklärungen“ „Zusammenfassende Meldung“ angekreuzt ist oder bei „Zustimmung zu diesen Erklärungen“ „E-Bilanz“ angekreuzt ist
- Warum: Ein Hinweis je Empfänger (Tobias 2026-11-12): diese Seite, sobald die Kanzlei eine Erklärung an die Finanzverwaltung vorlegt.

> Sie haben die Steuererklärungen, die Ihnen die Kanzlei übersandt hat, auf Vollständigkeit und Richtigkeit geprüft (§ 87d Abs. 3 AO) und haben keine Änderungswünsche. Die Kanzlei übermittelt sie in Ihrem Auftrag elektronisch an die Finanzverwaltung (§ 87d AO) – an das Finanzamt, die Zusammenfassende Meldung an das Bundeszentralamt für Steuern (§ 18a Abs. 1 UStG).
>
> Es bleiben Ihre Erklärungen: Die Angaben müssen wahrheitsgemäß nach bestem Wissen und Gewissen sein (§ 150 Abs. 2 AO). Daten, die Dritte dem Finanzamt schon gemeldet haben und die übernommen wurden (zum Beispiel die Lohnsteuerbescheinigung), gelten als Ihre Angaben, wenn Sie nichts anderes angeben (§ 150 Abs. 7 AO). Erkennen Sie später einen Fehler, müssen Sie ihn unverzüglich anzeigen und richtigstellen (§ 153 AO) – sagen Sie dann bitte sofort der Kanzlei Bescheid.
>
> Bei Zusammenveranlagung stimmt auch Ihr Ehegatte oder Lebenspartner der Einkommensteuererklärung zu.
>
> Haben Sie Änderungswünsche, schließen Sie nicht ab und melden Sie sich bei der Kanzlei.

### Digitaler Finanzbericht

- Kenntnisnahme durch: Mandant / Steuerpflichtiger
- Art: wird in der App gelesen und bestätigt
- Stand: 12.11.2026
- Nur wenn bei „Zustimmung zu diesen Erklärungen“ „Digitaler Finanzbericht (an Banken)“ angekreuzt ist
- Warum: Ein Hinweis je Empfänger: diese Seite nur mit dem Digitalen Finanzbericht, der an Banken geht.

> Den Digitalen Finanzbericht übermittelt die Kanzlei nicht an das Finanzamt, sondern an Banken. Sie haben ihn geprüft und haben keine Änderungswünsche; mit Ihrer Zustimmung beauftragen Sie die Kanzlei, ihn elektronisch zu übermitteln.
>
> Haben Sie Änderungswünsche, schließen Sie nicht ab und melden Sie sich bei der Kanzlei.

### Offenlegung oder Hinterlegung beim Unternehmensregister

- Kenntnisnahme durch: Mandant / Steuerpflichtiger
- Art: wird in der App gelesen und bestätigt
- Stand: 12.11.2026
- Nur wenn bei „Zustimmung zu diesen Erklärungen“ „Offenlegung oder Hinterlegung beim Unternehmensregister“ angekreuzt ist
- Warum: Ein Hinweis je Empfänger: diese Seite nur mit der Offenlegung oder Hinterlegung, die an das Unternehmensregister geht.

> Die Kanzlei übermittelt den Jahresabschluss in Ihrem Auftrag elektronisch an die das Unternehmensregister führende Stelle (§ 325 Abs. 1 HGB). Eine Kleinstkapitalgesellschaft kann stattdessen nur die Bilanz übermitteln und ihre dauerhafte Hinterlegung verlangen (§ 326 Abs. 2 HGB). Sie haben die Unterlagen geprüft und haben keine Änderungswünsche.
>
> Haben Sie Änderungswünsche, schließen Sie nicht ab und melden Sie sich bei der Kanzlei.

### Allgemeine Geschäftsbedingungen und Datenschutz

- Kenntnisnahme durch: Mandant / Steuerpflichtiger
- Art: wird in der App gelesen und bestätigt
- Stand: 25.12.2026

> Mit Ihrer Zustimmung sind Sie auch mit den Allgemeinen Geschäftsbedingungen einverstanden, die Ihnen die Kanzlei mit den Erklärungen übersandt hat. Liegen sie Ihnen nicht vor, fragen Sie bitte die Kanzlei, bevor Sie zustimmen.
>
> Datenschutz: Verantwortlich ist die Kanzlei, die Ihnen diesen Fragebogen vorgelegt hat; ihre Kontaktdaten stehen in ihrer Datenschutzinformation. Rechtsgrundlage ist Art. 6 Abs. 1 Buchst. b und c DSGVO. Die Zustimmung wird in der Handakte aufbewahrt (§ 66 StBerG). Sie haben die Rechte nach Art. 15 bis 18 und 77 DSGVO und, soweit die Verarbeitung auf einem Vertrag mit der Kanzlei beruht, das Recht, die von Ihnen bereitgestellten Angaben in einem gängigen, maschinenlesbaren Format zu erhalten (Art. 20 DSGVO). Diese App versendet nichts; Ihre Angaben verlassen das Gerät nur als Datei oder als Link, die Sie selbst weitergeben. Damit eine versehentliche Unterbrechung nichts kostet, merkt sich die Online-Fassung einen angefangenen Fragebogen im Browser dieses Geräts – bis Sie eine PDF oder einen Zwischenstand speichern oder den Fragebogen schließen oder verwerfen; sonst wird er nach 7 Tagen beim nächsten Öffnen gelöscht. Beim Aufruf der Seite verarbeitet der Webserver wie bei jeder Website technische Zugriffsdaten (siehe Datenschutzerklärung der Website).

### Gemeinsame Einkommensteuererklärung

- Kenntnisnahme durch: Ehegatte / Lebenspartner
- Art: wird in der App gelesen und bestätigt
- Stand: 12.11.2026

> Sie haben die gemeinsame Einkommensteuererklärung, die Ihnen die Kanzlei übersandt hat, auf Vollständigkeit und Richtigkeit geprüft (§ 87d Abs. 3 AO) und haben keine Änderungswünsche. Die Kanzlei übermittelt sie in Ihrem Auftrag elektronisch an das Finanzamt (§ 87d AO).
>
> Es ist auch Ihre Erklärung: Die Angaben müssen wahrheitsgemäß nach bestem Wissen und Gewissen sein (§ 150 Abs. 2 AO). Daten, die Dritte dem Finanzamt schon gemeldet haben und die übernommen wurden (zum Beispiel die Lohnsteuerbescheinigung), gelten als Ihre Angaben, wenn Sie nichts anderes angeben (§ 150 Abs. 7 AO). Erkennen Sie später einen Fehler, müssen Sie ihn unverzüglich anzeigen und richtigstellen (§ 153 AO) – sagen Sie dann bitte sofort der Kanzlei Bescheid.
>
> Haben Sie Änderungswünsche, schließen Sie nicht ab und melden Sie sich bei der Kanzlei.

### Allgemeine Geschäftsbedingungen und Datenschutz

- Kenntnisnahme durch: Ehegatte / Lebenspartner
- Art: wird in der App gelesen und bestätigt
- Stand: 25.12.2026

> Mit Ihrer Zustimmung sind Sie auch mit den Allgemeinen Geschäftsbedingungen einverstanden, die Ihnen die Kanzlei mit der Erklärung übersandt hat. Liegen sie Ihnen nicht vor, fragen Sie bitte die Kanzlei, bevor Sie zustimmen.
>
> Datenschutz: Verantwortlich ist die Kanzlei, die Ihnen diesen Fragebogen vorgelegt hat; ihre Kontaktdaten stehen in ihrer Datenschutzinformation. Rechtsgrundlage ist Art. 6 Abs. 1 Buchst. b und c DSGVO. Die Zustimmung wird in der Handakte aufbewahrt (§ 66 StBerG). Sie haben die Rechte nach Art. 15 bis 18 und 77 DSGVO und, soweit die Verarbeitung auf einem Vertrag mit der Kanzlei beruht, das Recht, die von Ihnen bereitgestellten Angaben in einem gängigen, maschinenlesbaren Format zu erhalten (Art. 20 DSGVO). Diese App versendet nichts; Ihre Angaben verlassen das Gerät nur als Datei oder als Link, die Sie selbst weitergeben. Damit eine versehentliche Unterbrechung nichts kostet, merkt sich die Online-Fassung einen angefangenen Fragebogen im Browser dieses Geräts – bis Sie eine PDF oder einen Zwischenstand speichern oder den Fragebogen schließen oder verwerfen; sonst wird er nach 7 Tagen beim nächsten Öffnen gelöscht. Beim Aufruf der Seite verarbeitet der Webserver wie bei jeder Website technische Zugriffsdaten (siehe Datenschutzerklärung der Website).

## Verknüpfung der Teile

- Kanzlei und Mandant / Steuerpflichtiger: Wer zuletzt abschließt, bestätigt die aktuelle Fassung des anderen Teils. Ohne diese Verknüpfung ist der Fragebogen nicht vollständig.

## Prüfregeln

- „Mandant / Steuerpflichtiger“ (Kanzlei) und „Mandant / Steuerpflichtiger“ (Mandant / Steuerpflichtiger) sollen übereinstimmen. Sonst: „Der Name weicht zwischen der Vorlage der Kanzlei und der Zustimmung ab.“
- „Datum des Anschreibens“ (Kanzlei) und „Schreiben der Kanzlei vom“ (Mandant / Steuerpflichtiger) sollen übereinstimmen. Sonst: „Das Datum des Schreibens weicht zwischen der Vorlage der Kanzlei und der Zustimmung ab.“
- „Erklärungen“ (Kanzlei) und „Zustimmung zu diesen Erklärungen“ (Mandant / Steuerpflichtiger) sollen übereinstimmen. Sonst: „Die Erklärungen weichen zwischen der Vorlage der Kanzlei und der Zustimmung ab.“
- „Zerlegungserklärung“ (Kanzlei) und „Zerlegungserklärung“ (Mandant / Steuerpflichtiger) sollen übereinstimmen. Sonst: „Die Zerlegungserklärung weicht zwischen der Vorlage der Kanzlei und der Zustimmung ab.“
- „Anlage EÜR: Anzahl“ (Kanzlei) und „Anlage EÜR: Anzahl“ (Mandant / Steuerpflichtiger) sollen übereinstimmen. Sonst: „Die Anzahl der Anlagen EÜR weicht zwischen der Vorlage der Kanzlei und der Zustimmung ab.“
- „Anlagen EÜR: Bezeichnungen“ (Kanzlei) und „Anlagen EÜR: Bezeichnungen“ (Mandant / Steuerpflichtiger) sollen übereinstimmen. Sonst: „Die Bezeichnungen der Anlagen EÜR weichen zwischen der Vorlage der Kanzlei und der Zustimmung ab.“
- „Gewerbesteuererklärung: Anzahl“ (Kanzlei) und „Gewerbesteuererklärung: Anzahl“ (Mandant / Steuerpflichtiger) sollen übereinstimmen. Sonst: „Die Anzahl der Gewerbesteuererklärungen weicht zwischen der Vorlage der Kanzlei und der Zustimmung ab.“
- „Gewerbesteuererklärungen: Bezeichnungen“ (Kanzlei) und „Gewerbesteuererklärungen: Bezeichnungen“ (Mandant / Steuerpflichtiger) sollen übereinstimmen. Sonst: „Die Bezeichnungen der Gewerbesteuererklärungen weichen zwischen der Vorlage der Kanzlei und der Zustimmung ab.“
- „Zerlegungserklärung zu“ (Kanzlei) und „Zerlegungserklärung zu“ (Mandant / Steuerpflichtiger) sollen übereinstimmen. Sonst: „Die Gewerbesteuererklärungen mit Zerlegungserklärung weichen zwischen der Vorlage der Kanzlei und der Zustimmung ab.“
- „Umsatzsteuererklärung: Anzahl“ (Kanzlei) und „Umsatzsteuererklärung: Anzahl“ (Mandant / Steuerpflichtiger) sollen übereinstimmen. Sonst: „Die Anzahl der Umsatzsteuererklärungen weicht zwischen der Vorlage der Kanzlei und der Zustimmung ab.“
- „Umsatzsteuererklärungen: Bezeichnungen“ (Kanzlei) und „Umsatzsteuererklärungen: Bezeichnungen“ (Mandant / Steuerpflichtiger) sollen übereinstimmen. Sonst: „Die Bezeichnungen der Umsatzsteuererklärungen weichen zwischen der Vorlage der Kanzlei und der Zustimmung ab.“
- „Veranlagung“ (Kanzlei) und „Veranlagung“ (Mandant / Steuerpflichtiger) sollen übereinstimmen. Sonst: „Die Veranlagung weicht zwischen der Vorlage der Kanzlei und der Zustimmung ab.“

## Zuordnung getrennt eingegangener Teile

- Mandant / Steuerpflichtiger: „Mandant / Steuerpflichtiger“ (Kanzlei) = „Mandant / Steuerpflichtiger“ (Mandant / Steuerpflichtiger)

Ein Vorschlag zur Verknüpfung entsteht nur, wenn alle Merkmale übereinstimmen. Verknüpft wird nur auf menschliche Entscheidung.

## Prüfhinweise für den Empfänger (Kanzlei)

Nur Hinweise: Sie blockieren nichts und werden nicht unterschrieben. Sie erscheinen bei der Zusammenführung, sobald alle genannten Teile vorliegen.

- „Der Mandant hat Einschränkungen zu seiner Zustimmung angegeben. Bitte vor der Übermittlung prüfen, ob sie zu den Erklärungen passen.“ – wenn „Einschränkungen des Mandanten / Steuerpflichtigen“ ausgefüllt ist
- „Der Ehegatte oder Lebenspartner hat Einschränkungen zu seiner Zustimmung angegeben. Bitte vor der Übermittlung prüfen, ob sie zu der Erklärung passen.“ – wenn „Einschränkungen des Ehegatten / Lebenspartners“ ausgefüllt ist

## Was dieser Fragebogen nicht abdeckt

- Der Fragebogen übermittelt nichts. Er dokumentiert die Zustimmung zu den Erklärungen, die die Kanzlei mit dem genannten Schreiben übersandt hat (§ 87d AO).
- Eine Erklärung, die das Gesetz eigenhändig unterschrieben verlangt, ersetzt er nicht; dafür bleibt das Papier.
- Er prüft den Inhalt der Erklärungen nicht; das bleibt Sache der Kanzlei und der Mandanten.
- Änderungswünsche nimmt er nicht auf: Wer nicht zustimmt, schließt nicht ab und meldet sich bei der Kanzlei. Einschränkungen dagegen können Kanzlei, Mandant und Ehegatte frei eintragen; die der Kanzlei sieht nur, wer nach ihr unterschreibt. Trägt die Kanzlei sie erst nach einer Unterschrift ein oder ändert sie, meldet die App ihr das als Prüfhinweis und sperrt nichts; ebenso meldet sie ihr die Einschränkungen der anderen.
- Die Kanzlei belegt nur vor und unterschreibt nicht. Wer ohne ihren Teil beginnt, trägt Name, Datum des Schreibens und Erklärungen selbst ein; weichen sie später von den Angaben der Kanzlei ab, zeigt die App einen Widerspruch.
- Mehrere Anlagen EÜR, Gewerbe- oder Umsatzsteuererklärungen nennt die Kanzlei als Text, je Zeile eine; der Fragebogen prüft nicht, ob die Bezeichnungen zu den übersandten Erklärungen passen.
- Höchstens zwei Personen stimmen zu: der Mandant oder Steuerpflichtige und bei Zusammenveranlagung der Ehegatte oder Lebenspartner.
- Die Allgemeinen Geschäftsbedingungen fügt die App nicht bei: Die Zustimmung bezieht sich auf die, die die Kanzlei mit den Erklärungen übersandt hat.

## Sonderfälle, die Abschließen und Weitergeben sperren

Keine.

## Rechtliche Hinweise

- Die Unterschrift in dieser App ist eine einfache elektronische Signatur (Art. 3 Nr. 10 eIDAS-Verordnung). § 87d Abs. 3 AO schreibt für die Zustimmung keine Form vor; nach den Hinweisen der Bundessteuerberaterkammer genügt für Steuererklärungen eine Freigabe.
- Bei Zusammenveranlagung stimmen beide Ehegatten oder Lebenspartner zu, weil die gemeinsame Erklärung eine Erklärung beider ist (§ 25 Abs. 3 Satz 2 EStG). Sonst stimmt eine Person zu – bei einer Firma die Person, die für sie unterschreibt.
- Eine Zerlegungserklärung gibt es nur zusammen mit der Gewerbesteuererklärung (§ 14a Satz 1, § 28 Abs. 1 GewStG); deshalb fragt der Fragebogen nach ihr nur, wenn die Gewerbesteuererklärung vorliegt, und bei mehreren Gewerbesteuererklärungen, zu welchen sie gehört.
- Die Zustimmung gilt für die Erklärungen, die die Kanzlei mit dem genannten Schreiben übersandt hat: Ändert die Kanzlei danach eine Erklärung, ist eine neue Zustimmung nötig.
- § 87d AO gilt für Übermittlungen an die Finanzverwaltung. Der Digitale Finanzbericht geht an Banken, die Offenlegung oder Hinterlegung an die das Unternehmensregister führende Stelle (§ 325 Abs. 1, § 326 Abs. 2 HGB); dafür ist die Zustimmung der Auftrag an die Kanzlei.
- Dieser Fragebogen ist weder eine Steuererklärung noch eine Vollmacht (§ 80 AO).
- Die Kanzlei bewahrt die Zustimmung in der Handakte auf (§ 66 StBerG).
