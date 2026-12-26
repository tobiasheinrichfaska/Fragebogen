// The largest group of the net of crafted files (manipulierteDateien.test.ts says what must hold): one
// part of a file blown up, and parts that act on each other. Its cases are spread over several test
// files, so that they run side by side.
import { describe, expect, it, vi } from 'vitest';
import { buildPackage, packageText } from '../../src/logic/dataPackage';
import { BUDGET_MS, everything, IMPORT_LIMIT, readFile, Watch } from './durchlauf';
import { AXES, axis, build, crafted, DATA_AXES, FORM_AXES, type Axis } from './praeparierteDateien';
import { inPart, LIMIT_MS, lines, SIZE, SLOWNESS, TIMEOUT, watch, WIDE } from './zeitmass';

vi.stubGlobal('location', new URL('https://fragebogen.invalid/'));

/**
 * Parts of a file that were dangerous together, or could be: each line is one file. Every axis
 * stands in at least one of them.
 */
const TOGETHER: readonly (readonly string[])[] = [
  // An answer of any length, repeated, printed or compared once per question, rule or hint.
  ['eine lange Antwort', 'viele Abgleiche', 'viele Zuordnungsfelder', 'viele Prüfhinweise'],
  ['eine lange Antwort', 'viele Platzhalter in einer Frage'],
  ['ein langer Text mit Leerzeichen', 'viele Fassungen', 'viele Fragen mit Platzhalter'],
  ['viele leere Zeilen im Text', 'viele Entwürfe', 'viele Bedingungen, die gelten'],
  ['viele kurze Zeilen im Text', 'Vorschläge aus früheren Antworten'],
  ['Emoji, Schreibrichtung, Kombinationszeichen', 'viele Bedingungen, die nicht gelten'],
  ['viele Punkte und Bindestriche', 'viele Vorschläge', 'viele Rollen'],
  ['sehr lange Zahlen', 'viele Prüfhinweise mit Rechnung', 'eine Bedingung aus vielen Teilen'],
  ['sehr lange Zahlen', 'viele Schnellantworten'],
  ['sehr lange Daten', 'Reihenfolge vieler Daten', 'viele Kalender'],
  // Rows × what is computed or written per row.
  ['viele leere Tabellenzeilen', 'lange Beschriftungen von Spalten'],
  ['viele leere Tabellenzeilen', 'viele Spalten ohne Bedingung erfüllt', 'lange Zellen'],
  ['viele Tabellenzeilen', 'Zeilen heißen nach vielen Spalten', 'viele Spalten vom Vormonat'],
  ['eine volle Tabelle', 'viele Spalten', 'Zeilen heißen immer wieder nach derselben Spalte'],
  ['viele Tabellenzeilen', 'viele Ausschlüsse', 'viele Regeln eines Vorschlags'],
  ['Tabellenzeilen, die keine sind', 'viele häufige Fälle', 'viele Kalenderspalten'],
  ['eine volle Tabelle', 'viele Spalten', 'viele Seiten einer Tabelle'],
  ['eine volle Tabelle', 'viele Spalten mit amtlicher Liste'],
  ['eine volle Tabelle', 'lange Hilfen an Spalten'],
  ['eine Tabellenzeile mit vielen fremden Zellen', 'Vorschläge aus früheren Antworten'],
  // People × wage types × days of the payroll table.
  ['viele Personen in der Lohntabelle', 'viele Fassungen'],
  ['viele Spalten in der Lohntabelle', 'viele Einträge im Kalender einer Person'],
  ['langer Name in der Lohntabelle', 'viele Fassungen'],
  ['viele Beträge ohne Spalte bei einer Person'],
  // Options × answers, conditions and labels that name them.
  ['viele angekreuzte Antworten', 'Bedingung über viele Antworten', 'viele Antwortmöglichkeiten'],
  ['viele unbekannte Mehrfachantworten', 'Antworten mit eigener Bedingung', 'Stammdaten je Fall'],
  ['viele Kalendertage', 'lange Beschriftungen von Antworten', 'viele Abschnitte'],
  ['kaputte Kalendertage', 'viele Felder mit amtlicher Liste', 'viele Tabellen'],
  ['Listen in jedem Feld', 'übernommene Antworten mit Übersetzung', 'viele Stammdaten'],
  // Questions × what is looked up once per question.
  ['fremde Antworten', 'viele freiwillige Fragen', 'eine Kette von Bedingungen'],
  [
    'viele Fragen, die der Link einzeln vorbelegt',
    'viele Stammdaten',
    'viele Bedingungen, die gelten',
  ],
  ['viele zurückgestellte Fragen', 'viele offene Pflichtfragen', 'Pflicht unter Bedingung'],
  ['viele Fassungen', 'viele beantwortete Fragen', 'lange Beschriftungen von Fragen'],
  // What is repeated around the answers: seals, notices, receipts, merge record.
  ['viele Bestätigungen im Siegel', 'viele Hinweistexte', 'viele Hinweistexte mit Bedingung'],
  ['viele Empfangsvermerke im Siegel', 'viele Fassungen', 'lange Beschriftungen von Rollen'],
  ['ein langer Systemvermerk', 'viele Fassungen', 'viele Punkte einer Unterschrift'],
  ['viele Empfangsbelege', 'Empfangsbelege mit langen Namen', 'lange Texte des Formulars'],
  ['ein Empfangsbeleg über viele Teile', 'viele Fassungen', 'viele Hinweise des Formulars'],
  ['viele zusammengeführte Dateien', 'viele Verknüpfungen', 'viele Fassungswahlen'],
  ['Teile fremder Rollen', 'viele Rollen'],
];

/** The same in files twice as large: what grows with the square shows clearly only there. */
const LARGER: readonly (readonly string[])[] = [
  ['eine lange Antwort', 'viele übernommene Antworten', 'viele Texte der Kanzlei'],
  // One kind of thing whose every piece looks through all the others.
  ['viele freiwillige Fragen'],
  ['viele Hinweistexte mit Bedingung'],
];

/** The files these cases are spread over (`verbundeneTeile1.test.ts` …): a file runs in one piece. */
export const FILES = 3;

export function partsOfAFile(number: number): void {
  describe('one part of a file blown up, and parts that act on each other', () => {
    it('knows every part it can blow up', () => {
      const used = new Set([...TOGETHER, ...LARGER].flat());
      expect(AXES.filter(({ name }) => !used.has(name)).map(({ name }) => name)).toEqual([]);
    });

    /**
     * How much of each part there may be before the app refuses the file: a file it reads must work, and
     * the largest one it reads is the one to try. That it is refused with words is part of the rule.
     */
    const caps = new Map<string, number>();
    const cap = (one: Axis, bytes: number): number => {
      const known = caps.get(`${one.name} ${bytes}`);
      if (known !== undefined) return known;
      let [good, bad] = [0, 2 * bytes];
      let tried = bytes;
      // Halved until it is read, then two steps closer to the limit.
      for (let steps = 0; good < bytes && (good === 0 || steps < 2);) {
        if (good > 0) steps += 1;
        if (tried < 1) throw new Error(`"${one.name}" is refused at any size`);
        if (readable([one], () => tried)) good = tried;
        else bad = tried;
        tried = good === 0 ? tried / 2 : (good + bad) / 2;
      }
      caps.set(`${one.name} ${bytes}`, good);
      return good;
    };
    const readable = (axes: readonly Axis[], bytes: (one: Axis) => number): boolean => {
      const { sealed, form } = build(crafted(axes, bytes));
      const text = packageText(buildPackage(sealed, form));
      if (text.length > IMPORT_LIMIT * 0.98) return false;
      const seen = watch();
      const result = readFile(seen, text);
      expect(lines(seen.problems)).toEqual([]);
      return result?.kind === 'session';
    };

    /** How much of each, for `total` bytes in all and as much as the app reads together. */
    const fitted = (axes: readonly Axis[], total: number): ((one: Axis) => number) => {
      const sizes = new Map(axes.map((one) => [one, cap(one, total / axes.length)]));
      const bytesOf = (one: Axis) => sizes.get(one) ?? 0;
      // Together they may be too much: the largest one gives way.
      while (!readable(axes, bytesOf)) {
        const [largest] = [...sizes].sort(([, a], [, b]) => b - a);
        if (!largest || largest[1] < 1) throw new Error('refused at any size');
        sizes.set(largest[0], largest[1] * 0.7);
      }
      return bytesOf;
    };

    const run = (axes: readonly Axis[], total: number) => {
      const work = (bytes: (one: Axis) => number, limit: number) => {
        const file = crafted(axes, bytes);
        const built = build(file);
        const seen = new Watch(limit);
        everything(seen, built, file);
        return { seen, size: packageText(buildPackage(built.sealed, built.form)).length };
      };
      const bytesOf = fitted(axes, total);
      const { seen, size } = work(bytesOf, LIMIT_MS);
      const problems = lines(seen.problems);
      if (WIDE || problems.length > 0) return problems;
      // A step well within its time may still grow faster than the file, and be too slow in the largest
      // one the import takes: where half as much says so, the largest file is tried as well.
      const projected = (ms: number, growth: number) =>
        ms * Math.max(1, IMPORT_LIMIT / size) ** growth > BUDGET_MS * SLOWNESS;
      const near = [...seen.slowest()].filter(([, ms]) => ms > 30 && projected(ms, 2));
      if (near.length === 0) return [];
      const half = work((one) => bytesOf(one) / 2, LIMIT_MS);
      // At the limits of the app already: a larger file holds no more of it.
      if (size < 1.3 * half.size) return [];
      const before = half.seen.slowest();
      const growing = (times: Map<string, number>) =>
        near.some(([step]) => {
          const ms = times.get(step) ?? 0;
          const growth = Math.log(ms / (before.get(step) ?? ms)) / Math.log(size / half.size);
          return growth > 1.4 && projected(ms, growth);
        });
      // Measured again: what runs for the first time takes longer.
      if (!growing(seen.slowest()) || !growing(work(bytesOf, LIMIT_MS).seen.slowest())) return [];
      const largest = work(fitted(axes, 0.95 * IMPORT_LIMIT), BUDGET_MS * SLOWNESS);
      return lines(largest.seen.problems).map((line) => `in the largest file, ${line}`);
    };

    const groups = <T>(items: readonly T[], size: number): T[][] =>
      Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
        items.slice(i * size, (i + 1) * size),
      );
    // What is known to act on each other; the wide run adds every pair of an answer and a part of the
    // form, with four kinds of answers and five parts of the form per file.
    const cases: { axes: readonly Axis[]; bytes: number }[] = [
      ...TOGETHER.map((names) => ({ axes: names.map(axis), bytes: SIZE })),
      ...LARGER.map((names) => ({ axes: names.map(axis), bytes: WIDE ? SIZE : 2 * SIZE })),
      ...(WIDE
        ? groups(DATA_AXES, 4).flatMap((answers) =>
            groups(FORM_AXES, 5).map((form) => ({ axes: [...answers, ...form], bytes: SIZE })),
          )
        : []),
    ];
    // Every case stands in exactly one file. Many parts of a wide run leave some files without one.
    const mine = inPart(cases).filter((_, i) => i % FILES === number - 1);
    if (mine.length === 0 && WIDE) return;
    it.each(mine.map((one) => [one.axes.map(({ name }) => name).join(' × '), one] as const))(
      '%s',
      (_name, { axes, bytes }) => {
        expect(run(axes, bytes)).toEqual([]);
      },
      TIMEOUT,
    );
  });
}
