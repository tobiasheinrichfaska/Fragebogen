# Plan: Testabdeckung des Personalfragebogens

Stand: 26.12.2026, gemessen am Personalfragebogen 1.5.0. Fragen von Tobias: wie viele Konstellationen es gibt, wie viele die
Tests abdecken, und ob eine Testlandschaft „getrennt nach zB RV, KV etc“ einen geringeren Umfang hätte.

## Entschieden (Tobias, 26.12.2026)

- „Wir schließen nur testlücken für häufige Fälle bzw Fälle die in den Beispieldaten vorgesehen sind. Ansonsten erweitern wir die
  Testkonstellationen in Zukunft nach Bedarf.“
- Häufig ist, was die Definition unter `commonCases` nennt. Die veröffentlichten Beispiele
  (`tests/fixtures/sv-vorgaben/`) laufen schon alle als Fälle.

## Gemessen

| Was                                                              | Zahl                   |
| ---------------------------------------------------------------- | ---------------------- |
| Denkbare Konstellationen (nur Auswahl- und Ja/Nein-Fragen)       | rund 5 × 10³⁴          |
| davon nur Fragen, von denen die Vorschläge abhängen              | rund 7 × 10¹⁸          |
| Verschiedene Konstellationen in den Tests                        | rund 6.000             |
| Antworten, die in einem Test vorkommen                           | 339 von 367            |
| Regeln der Vorschläge, die ein Test auslöst                      | 538 von 583            |
| Paare von Antworten in häufigen Fällen, die ein Test durchspielt | 4.297 von 7.177 (60 %) |

Von den 45 nie ausgelösten Regeln tragen fast alle „prüfen“ und betreffen seltene Fälle; die bleiben offen. Nach ihren
Begründungen gehören zu häufigen Fällen nur die Regeln des Tätigkeitsschlüssels zu mittlerer Reife, Master, Promotion und „unbekannt“.

## Getrennt nach Zweigen?

Jede Regeltabelle liest nur ihre Fragen und wird für sich ausgewertet. Getrennt gezählt wird es viel weniger, zum vollständigen
Durchspielen aber immer noch zu viel. Reichen soll deshalb, dass jedes Paar von Antworten einmal vorkommt:

| Zweig               | Regeln | Fragen | Kombinationen häufiger Fälle | getestete Paare | Testfälle für alle Paare |
| ------------------- | ------ | ------ | ---------------------------- | --------------- | ------------------------ |
| Personengruppe      | 171    | 81     | 2 × 10⁸                      | 73 %            | rund 235                 |
| KV                  | 127    | 82     | 4 × 10⁸                      | 70 %            | rund 245                 |
| RV                  | 83     | 50     | 6 × 10⁶                      | 74 %            | rund 210                 |
| AV                  | 57     | 64     | 6 × 10⁷                      | 73 %            | rund 225                 |
| PV                  | 63     | 71     | 10⁸                          | 71 %            | rund 235                 |
| Übergangsbereich    | 42     | 75     | 8 × 10⁷                      | 72 %            | rund 235                 |
| Tätigkeitsschlüssel | 34     | 10     | 19.000                       | 42 %            | rund 70                  |
| Beginn              | 6      | 5      | 300                          | 100 %           | rund 30                  |
| **alles zusammen**  | 583    | 97     | 2 × 10¹¹                     | 60 %            | **rund 260**             |

Ein ausgefüllter Fragebogen liefert alle Schlüssel zugleich. Getrennte Testreihen wären darum zusammen größer (rund 1.500
Durchläufe) als eine gemeinsame (rund 260). Getrennt wird besser die **Auswertung**: je Zweig ein eigenes Soll und eine Meldung,
die den Zweig nennt.

## Zu bauen

1. Fangnetz `tests/netz/`: rund 260 erzeugte Fragebögen, in denen jedes Paar von Antworten der häufigen Fälle einmal vorkommt,
   nach festem Startwert. Soll je Zweig aus den Rechnern, die es schon gibt (`svRechner.ts`, `svAusbildungRechner.ts`); wo sie
   eine Antwort nicht kennen, gilt: Eine Antwort, die in keiner Regel des Zweigs steht, darf dessen Schlüssel nicht ändern.
   Dazu immer DEÜV Anlage 16 und „PV folgt KV“.
2. Beispielfälle in `tests/faelle/personalfragebogen/` für die genannten Regeln des Tätigkeitsschlüssels.
3. Ein Wächter: Kommt in häufigen Fällen eine Antwort oder Regel dazu, die kein Test kennt, wird er rot.
4. Was das Netz findet, wird zuerst ein Fall in `tests/faelle/`, dann behoben.

Danach prüfen, welche der bisherigen Läufe dasselbe noch einmal tun. Weggelassen wird nur, was doppelt ist.
Die Skripte der Messung und die Liste der fehlenden Paare liegen im privaten Repository unter
`recherche/audit-2026-12/testabdeckung/`.
