# Formulardefinitionen

Jedes Formular liegt als `forms/<id>/<version>.json`, zum Beispiel
`forms/personalfragebogen/1.0.0.json`. Die Definition ist reine Daten: Rollen, Abschnitte, Felder,
Bedingungen, Hinweise und Prüfregeln. Code gehört nicht hinein. Ein abgeleiteter Wert verweist nur
auf den Namen einer Funktion in `src/logic/compute.ts`.

## Regeln

1. **Veröffentlicht heißt eingefroren.** Jede mitgelieferte Version steht mit ihrem
   `definitionHash` in [`published.json`](published.json). Der Hash ist SHA-256 über die
   JCS-Form (RFC 8785) der Definition. Ein Fragebogen verweist über diesen Hash auf seine
   Definition. Eine nachträgliche Änderung würde Bögen, die mit dieser Version unterwegs sind,
   unprüfbar machen und ihre Weiterbearbeitung verhindern.
2. **Änderung = neue Version.** Eine neue Datei mit höherer Versionsnummer, dazu ein neuer Eintrag
   in `published.json`. Der Test `tests/forms/publishedForms.test.ts` nennt den Hash, der
   einzutragen ist.
3. **Einträge in `published.json` werden nie geändert und seit dem 01.01.2027 auch nie mehr
   entfernt.** Seitdem lässt sich jeder Fragebogen jederzeit als Link speichern, und ein Link trägt
   nur die Antworten, nicht das Formular: Fehlt der App die Fassung, öffnet er sich nicht mehr.
   Niemand weiß, welche Links noch aufgehoben sind. Der Test nennt jede Fassung, die fehlt.
   (Vorher durfte eine Version samt Eintrag entfernt werden, sobald keine Bögen mehr mit ihr
   unterwegs waren. Dateien tragen ihre Definition mit und bleiben in jedem Fall lesbar.)
4. **Eine Feld-ID wird nie umgedeutet.** Innerhalb eines Formulars behält eine ID über alle
   Versionen denselben Typ und dieselbe Rolle. Für eine neue Bedeutung gibt es eine neue ID.
5. Dateiname und Ordner müssen zu `id` und `version` in der Datei passen.

Der Test prüft die Regeln bei jedem `npm test`. Eine Lücke bleibt: Werden ein Eintrag und seine
Datei **gemeinsam** geändert, merkt der Test das nicht. Das prüft später die
CI gegen das letzte Release (Schritt 12). Bis dahin ist die Lücke
nicht abgesichert, auch nicht durch die Golden-Dateien: Sie kennen nur das Beispielformular.

## Testfassungen und Produktivfassungen (Tobias 03.11.2026)

- **Produktivfassung** = veröffentlicht hier in `forms/` ab Version **1.0.0**, nur nach
  ausdrücklicher Freigabe. Für neue Bögen bietet die App immer die neueste Fassung eines Formulars
  an; ältere Fassungen bleiben nur im Register, damit unterwegs befindliche Bögen weiter geprüft
  und bearbeitet werden können.
- **Testfassung** = Entwurf in [`form-drafts/`](../form-drafts/README.md), nur im Testbereich und
  dort gekennzeichnet. Eine Änderung wird dort erprobt und danach als nächste Produktivfassung
  (1.1.0, 2.0.0 …) veröffentlicht. Ein Entwurf ist immer neuer als alles Veröffentlichte desselben
  Formulars, und ein Formular mit Produktivfassung bekommt keine 0.x-Fassung mehr
  (`tests/forms/sofortmeldung100.test.ts`).
- **Die Fassungen 0.x** in `forms/` stammen aus der Testphase vor der ersten Produktivfassung (z. B.
  `sofortmeldung/0.2.0.json` bis `0.4.0.json`); die App kennzeichnet sie als „Testfassung“. Auch
  sie bleiben, weil es Links mit ihnen geben kann.

Golden-Dateien prüfen das Dateiformat (Siegel, Kanonisierung) gegen feste Beispiele; sie hängen
nicht davon ab, welche Fassungen die App mitliefert.

## Entwürfe

Ein neues Formular entsteht zuerst als Entwurf in [`form-drafts/`](../form-drafts/README.md). Zu
jedem Entwurf gibt es einen lesbaren Feldkatalog in [`docs/formulare/`](../docs/formulare/README.md)
zur fachlichen Freigabe. Erst nach der Freigabe wird die Datei hierher verschoben und in
`published.json` eingetragen.

## Aufbau

Die maßgebliche Beschreibung aller Felder steht in
[`docs/data-model.html`](../docs/data-model.html#definition). Die Prüfungen sind in
`src/logic/formDefinition.ts` hinterlegt (Form und Typen, dazu alle Verweise zwischen Rollen,
Feldern, Hinweisen und Regeln).
