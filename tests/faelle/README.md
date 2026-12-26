# Fallsammlung

Jeder Fall hält fest: Bei diesen Antworten muss die App dieses Ergebnis liefern. Ein Ordner je
Formular (`personalfragebogen/`, …), darin eine Datei je Thema. `faelle.test.ts` prüft jeden Fall in
jeder Fassung, für die er gilt: `npx vitest run tests/faelle`. Die veröffentlichten Beispiele aus
`tests/fixtures/sv-vorgaben/` (Behörden, Krankenkassen, Fachverlage) laufen dort mit; neue Beispiele
und Befunde kommen hierher.

**Regel:** Zu jedem bestätigten Befund über Antworten und Ergebnisse kommt zuerst der Fall hierher (er
schlägt fehl), dann wird der Fehler behoben. Ein Fall wird nie dem Ergebnis der App angepasst, ohne
dass die Rechtslage es verlangt.

## Einen Fall ergänzen

Passende Datei suchen oder eine neue anlegen (Name klein, mit Bindestrichen). Zum Kopieren:

```json
{
  "titel": "Übergangsbereich: Grenze von 2.000 €",
  "herkunft": { "befund": "2026-12-25", "grundlage": "§ 20 Abs. 2 SGB IV" },
  "fassungen": { "ab": "1.3.0" },
  "vorlagen": {
    "Arbeitnehmerin": {
      "rolle": "person",
      "antworten": {
        "geburtsdatum": "1990-05-17",
        "status": "arbeitnehmer",
        "bezugRente": false,
        "artLautVereinbarung": "festeStelle",
        "weitereBeschaeftigung": false,
        "krankenversicherung": "gesetzlich",
        "versorgungswerk": "nein"
      }
    },
    "feste Stelle, 2.000 €": {
      "rolle": "arbeitgeber",
      "antworten": {
        "agBeschaeftigungsbeginn": "2026-03-01",
        "agEntgeltArt": "monatsentgelt",
        "agMonatsentgelt": "2000.00",
        "agBeschaeftigungsart": "svpflichtig",
        "agBefristet": false
      }
    }
  },
  "faelle": [
    {
      "id": "PF-BSP-01",
      "titel": "Genau 2.000 € im Monat",
      "sachverhalt": "Die Obergrenze gehört noch zum Übergangsbereich.",
      "antworten": {
        "person": { "wie": "Arbeitnehmerin" },
        "arbeitgeber": { "wie": "feste Stelle, 2.000 €" }
      },
      "erwartet": { "vorschlaege": { "uebergangsbereich": { "wert": "1", "pruefen": false } } }
    },
    {
      "id": "PF-BSP-02",
      "titel": "Ein Cent darüber",
      "sachverhalt": "Ab 2.000,01 € gilt der Übergangsbereich nicht mehr.",
      "antworten": {
        "person": { "wie": "Arbeitnehmerin" },
        "arbeitgeber": {
          "wie": "feste Stelle, 2.000 €",
          "antworten": { "agMonatsentgelt": "2000.01" }
        }
      },
      "erwartet": { "vorschlaege": { "uebergangsbereich": { "wert": "0" } } }
    }
  ]
}
```

- `id`: eindeutig, bleibt für immer. `herkunft`: `befund` (Tag) oder `beispiel` mit `stelle`, dazu
  `grundlage`; sie und `fassungen` (`ab`, `bis`) gelten für die ganze Datei oder stehen am Fall.
- `antworten`: Schreibweise wie gespeichert (Datum `2026-03-01`, Betrag `"2000.00"`); Feldnamen und
  Auswahl stehen im Formular (`forms/`, `form-drafts/`). `wie` übernimmt eine Vorlage, `ohne` nimmt
  Antworten heraus. Tippfehler und nie gestellte Fragen lassen den Fall fehlschlagen.
  Wer `"pruefen": false` erwartet, gibt auch die Antworten an, an denen das hängt: bei einer befristeten
  Stelle über drei Monate die Arbeitstage je Woche, denn höchstens 70 (Landwirtschaft 90) genügen ebenso.
- `tag`: das Datum des Geräts, wenn es darauf ankommt. `reihenfolge`: Rollen, die ihren Teil
  nacheinander abschließen (die nächste übernimmt dann Antworten der vorigen).

## Was unter `erwartet` stehen kann

Nur, worum es im Fall geht – mindestens eines:

| Schlüssel                   | Bedeutung                                                                                                                                                                                 |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `vorschlaege`               | je Vorschlag `wert` („?“ = offene Stelle) oder `stand` (`ausgeschlossen`, `unvollstaendig`, `keiner`; `offen` = die App selbst schreibt „?“), `pruefen`, `nennt`, `nenntNicht`            |
| `begruendung`               | Worte in der Begründung aller Vorschläge zusammen: `nennt`, `nenntNicht`                                                                                                                  |
| `selten`                    | ob „Seltene Fallkonstellation – prüfen“ erscheint                                                                                                                                         |
| `hinweise`, `keineHinweise` | Prüfhinweise, die erscheinen müssen (`true` oder Worte) oder nicht dürfen (`["*"]` = keine weiteren)                                                                                      |
| `ausschluesse`              | genau diese Ausschlüsse, `{}` = keiner                                                                                                                                                    |
| `fehlend`, `nichtFehlend`   | Pflichtangaben, die noch fehlen oder nicht fehlen                                                                                                                                         |
| `gefragt`, `nichtGefragt`   | Fragen, die gestellt oder nicht gestellt werden                                                                                                                                           |
| `abgelehnt`                 | Antworten, die das Formular ablehnt, mit Worten der Meldung                                                                                                                               |
| `widersprueche`             | genau diese Widersprüche zwischen den Teilen, `[]` = keiner                                                                                                                               |
| `lohnuebergabe`             | `angaben` der Kanzlei, was die Datei `schreibt` oder nicht schreiben darf (`schreibtNicht`), was sie `nennt`; braucht die lokale Zuordnung, sonst wird der Fall als übersprungen gemeldet |

`frueher` am Fall hält fest, was eine ältere, eingefrorene Fassung falsch macht: `fassungen`, `fehler`
(ein Satz) und `erwartet`. Namen von Masken und Feldern des Lohnprogramms stehen nur in Dateien
mit der Endung „.local.json“; sie kommen nie in dieses Repository.

Bei `lohnuebergabe` zählt für `schreibt` und `schreibtNicht` nur, was in der Importdatei steht: Ein Wert,
den das Erfassungsblatt als „nicht übertragen“ zeigt, gilt als nicht geschrieben. `nennt` sucht in allen
Meldungen der Übergabe, auch in der Sicherheitsfrage.
