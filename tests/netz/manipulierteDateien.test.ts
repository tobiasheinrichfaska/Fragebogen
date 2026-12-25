// The net: a file somebody prepared on purpose never freezes or blanks the app. Everybody can be sent
// a questionnaire file, and nothing in it can be trusted: not its answers, not the form definition
// it carries, not how much there is of anything. What must hold does not come from the code: the
// app answers within a moment — with the page or with a message — whatever a file holds that is
// small enough to be read in.
//
// The files (all seeded, the same on every machine): one part of a file blown up, and two such parts
// that act on each other (a long answer × many conditions on it), as large as the app reads them;
// real forms answered with nonsense and with full tables; files and definitions with single places
// damaged, sealed again or not. Each goes through what the app does with it (durchlauf.ts); the PDFs
// and the ways a file comes in have groups of their own. Not run: what only a browser does, such as
// layout and events. `NETZ=weit` runs every pair, more seeds and files up to the import limit, by
// hand after a change to what reads or shows a file; in parts with NETZ_TEIL=1/12.
import { describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { Session as InspectorSession } from 'node:inspector';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { buildPackage, packageText } from '../../src/logic/dataPackage';
import { fieldsById } from '../../src/logic/form';
import { definitionHash, registryOf, type RegisteredForm } from '../../src/logic/formRegistry';
import { canonicalHash, sha256Hex } from '../../src/logic/hash';
import type * as PdfReader from '../../src/io/pdfReader';
import { writeQuestionnairePdf } from '../../src/io/pdfWriter';
import { writeSheetPdf } from '../../src/io/sheetPdf';
import { encodeDataLines } from '../../src/logic/dataPages';
import { buildLugImport, neededInputs } from '../../src/logic/lugImport';
import { qrPayloads } from '../../src/logic/qrParts';
import { parseFormDefinition } from '../../src/logic/formDefinition';
import type { FieldDefinition, FieldValue, Part, Questionnaire } from '../../src/logic/model';
import { maxRowsOf } from '../../src/logic/normalize';
import { currentPart } from '../../src/logic/questionnaire';
import { transferFragment } from '../../src/logic/transferLink';
import { fromTransferLink, openAnyFile } from '../../src/ui/pdfActions';
import {
  definitionFiles,
  DRAFTS_DIR,
  FORMS_DIR,
  formVersion,
  readJson,
  registeredFrom,
} from '../support/formFiles';
import { beispielForm, guardianForm } from '../support/sample';
import {
  afterwards,
  ARRIVAL,
  BUDGET_MS,
  everything,
  handOver,
  IMPORT_LIMIT,
  interview,
  kanzlei,
  mappingsOf,
  memoryAndLinks,
  NO_FORMS,
  opened,
  overview,
  pdfLogic,
  readFile,
  Watch,
  type Problem,
} from './durchlauf';
import {
  AXES,
  axis,
  build,
  crafted,
  DATA_AXES,
  emptyCrafted,
  FORM_AXES,
  OTHER_QUESTIONNAIRE,
  QUESTIONNAIRE,
  seal,
  seeded,
  type Axis,
} from './praeparierteDateien';
import { contents, damaged, fullTables, oddFile, resealed } from './verdrehteDateien';

const WIDE = process.env.NETZ === 'weit';
const [PART = 1, PARTS = 1] = (process.env.NETZ_TEIL ?? '1/1').split('/').map(Number);
/** The cases of this run: all of them, or in a wide run those of this part. */
const inPart = <T>(cases: readonly T[]): T[] =>
  WIDE ? cases.filter((_, i) => i % PARTS === PART - 1) : [...cases];

/**
 * How much slower this machine is than the one the limits were set on (a fixed piece of work, best of
 * three): a slow CI runner gets more time, a slow app does not.
 */
const SLOWNESS = (() => {
  const text = JSON.stringify(Array.from({ length: 20_000 }, (_, i) => ({ id: `z${i}`, i })));
  const once = () => {
    const used = process.cpuUsage();
    for (let i = 0; i < 4; i += 1) canonicalHash(JSON.parse(text));
    const { user, system } = process.cpuUsage(used);
    return (user + system) / 1000;
  };
  return Math.min(4, Math.max(1, Math.min(once(), once(), once()) / 200));
})();

/**
 * The files of the normal run are an eighth of the import limit and get half of the time: one that
 * needs more grows faster than its size, or is slow even so. The wide run goes up to the limit.
 */
const SIZE = WIDE ? 1_900_000 : 250_000;
const LIMIT_MS = BUDGET_MS * (WIDE ? 1 : 0.5) * SLOWNESS;
const watch = () => new Watch(LIMIT_MS);
const lines = (problems: readonly Problem[]) => problems.map((p) => `${p.step}: ${p.what}`);
const TIMEOUT = 300_000;

// What a PDF holds, for `openAnyFile`: reading a real one is checked in tests/io.
const PDF = vi.hoisted(() => ({ lines: [] as string[], codes: [] as Uint8Array[] }));
vi.mock('../../src/io/pdfReader', async (original) => ({
  ...(await original<typeof PdfReader>()),
  readPdfText: () => Promise.resolve({ lines: PDF.lines, pages: 1 }),
  renderPdfPages: () => Promise.resolve([PDF.codes]),
}));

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
  // Options × answers, conditions and labels that name them.
  ['viele angekreuzte Antworten', 'Bedingung über viele Antworten', 'viele Antwortmöglichkeiten'],
  ['viele unbekannte Mehrfachantworten', 'Antworten mit eigener Bedingung', 'Stammdaten je Fall'],
  ['viele Kalendertage', 'lange Beschriftungen von Antworten', 'viele Abschnitte'],
  ['kaputte Kalendertage', 'viele Felder mit amtlicher Liste', 'viele Tabellen'],
  ['Listen in jedem Feld', 'übernommene Antworten mit Übersetzung', 'viele Stammdaten'],
  // Questions × what is looked up once per question.
  ['fremde Antworten', 'viele freiwillige Fragen', 'eine Kette von Bedingungen'],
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
  it.each(inPart(cases).map((one) => [one.axes.map(({ name }) => name).join(' × '), one] as const))(
    '%s',
    (_name, { axes, bytes }) => {
      expect(run(axes, bytes)).toEqual([]);
    },
    TIMEOUT,
  );
});

const files = [...definitionFiles(FORMS_DIR), ...definitionFiles(DRAFTS_DIR)];
// The newest version of each form where it lies: the last file of its folder.
const newest = files.filter(
  ({ folder, path }) => files.filter((other) => other.folder === folder).at(-1)?.path === path,
);

describe.skipIf(PART > files.length)('real forms answered with nonsense', () => {
  const seeds = WIDE ? 12 : 1;
  const cases = inPart(WIDE ? files : newest);
  it.each(cases.map((file) => ({ name: `${file.folder} ${file.file}`, path: file.path })))(
    '$name',
    ({ name, path }) => {
      const form = registeredFrom(readJson(path));
      const problems = new Set<string>();
      for (let seed = 1; seed <= seeds; seed += 1) {
        const file = oddFile(form.definition, seeded(seed));
        for (const [i, role] of form.definition.roles.entries()) {
          file.open = role.id;
          const built = seal(form, file);
          const seen = watch();
          if (i === 0) everything(seen, built, file);
          else {
            const session = opened(seen, form, built.draft);
            if (session) interview(seen, session, file);
          }
          for (const line of lines(seen.problems)) problems.add(`${line} (seed ${seed})`);
        }
      }
      expect([...problems], name).toEqual([]);
    },
    TIMEOUT,
  );
});

const withTables = files
  .map((file) => ({
    name: `${file.folder} ${file.file}`,
    form: registeredFrom(readJson(file.path)),
  }))
  .filter(({ form }) =>
    [...fieldsById(form.definition).values()].some((field) => field.type === 'repeatGroup'),
  );
// More parts than forms leave some parts without one.
describe.skipIf(PART > withTables.length)('as many rows as a real form takes, and more', () => {
  // The normal run takes the newest version of each form.
  const cases = WIDE
    ? inPart(withTables)
    : withTables.filter(
        ({ form: { definition } }) =>
          withTables.filter((other) => other.form.definition.id === definition.id).at(-1)?.form
            .definition === definition,
      );

  it.each(cases)(
    'in a file: $name',
    ({ form }) => {
      const problems = new Set<string>();
      const file = fullTables(form.definition, seeded(5));
      for (const [i, role] of form.definition.roles.entries()) {
        file.open = role.id;
        const built = seal(form, file);
        const seen = watch();
        if (i === 0) everything(seen, built, file);
        else {
          const session = opened(seen, form, built.draft);
          if (session) interview(seen, session, file);
        }
        for (const line of lines(seen.problems)) problems.add(line);
      }
      expect([...problems]).toEqual([]);
    },
    TIMEOUT,
  );

  // A link holds at most 2,000 characters, but rows that are all the same shrink to nearly none.
  it.each(cases)(
    'in a link: $name',
    ({ form }) => {
      const { definition } = form;
      const fields = [...fieldsById(definition).values()];
      const tables = fields.filter((field) => field.type === 'repeatGroup');
      const open = (rowsOf: (table: FieldDefinition) => number) => {
        const seen = watch();
        const parts = Object.fromEntries(
          definition.roles.map(({ id: role }): [string, Part[]] => {
            const own = fields.filter((field) => field.role === role);
            const data = own.flatMap((field): [string, FieldValue][] =>
              field.type === 'boolean'
                ? [[field.id, true]]
                : field.type === 'repeatGroup'
                  ? [[field.id, Array.from({ length: rowsOf(field) }, () => ({}))]]
                  : [],
            );
            return [role, [{ role, status: 'draft', data: Object.fromEntries(data) }]];
          }),
        );
        const link = transferFragment({
          format: 'fragebogen',
          formatVersion: 1,
          questionnaireId: QUESTIONNAIRE,
          form: {
            id: definition.id,
            version: definition.version,
            definitionHash: form.definitionHash,
          },
          parts,
          receipts: [],
        });
        expect(link.ok).toBe(true);
        const read = seen.run('Link öffnen', () =>
          fromTransferLink(link.ok ? link.fragment : '', registryOf([form])),
        );
        if (read) seen.message('Link öffnen', read.message);
        return { seen, read };
      };

      const { seen, read } = open(maxRowsOf);
      expect(read?.kind).toBe('session');
      if (read?.kind === 'session') {
        for (const role of definition.roles) {
          overview(seen, read.session, role.id);
          interview(seen, read.session, { ...emptyCrafted(), open: role.id });
        }
      }
      expect(lines(seen.problems)).toEqual([]);

      // One row more or a great many: the message names the table.
      for (const count of [1, Math.ceil(90_000 / tables.length)]) {
        const over = open((table) => maxRowsOf(table) + count);
        expect(lines(over.seen.problems)).toEqual([]);
        expect(over.read?.kind).toBe('error');
        const [table] = tables;
        expect(over.read?.message.text).toContain(`Die Tabelle „${table?.label ?? ''}“ hat `);
      }
    },
    TIMEOUT,
  );

  it('in one row more of a sealed file: refused, whatever table and version holds it', () => {
    for (const { form } of cases) {
      const file = { ...oddFile(form.definition, seeded(5)), versions: 2 };
      const { sealed } = seal(form, file);
      for (const table of fieldsById(form.definition).values()) {
        if (table.type !== 'repeatGroup') continue;
        for (const at of [0, -1]) {
          const copy = structuredClone(sealed);
          const part = copy.parts[table.role]?.at(at);
          if (!part) throw new Error(`no part of ${table.role}`);
          part.data[table.id] = Array.from({ length: maxRowsOf(table) + 1 }, () => ({}));
          const seen = watch();
          const result = readFile(seen, packageText(buildPackage(resealed(copy), form)));
          expect(lines(seen.problems)).toEqual([]);
          expect(result?.kind).toBe('error');
          expect(result?.message.text).toMatch(/hat \d+ Zeilen, möglich sind höchstens \d+\./);
        }
      }
    }
  });
});

describe('single places damaged', () => {
  const GOLDEN = fileURLToPath(new URL('../golden/', import.meta.url));
  const golden = readdirSync(GOLDEN, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap(({ name }) => readdirSync(join(GOLDEN, name)).map((file) => join(GOLDEN, name, file)))
    .map((path) => {
      const questionnaire = readJson(path) as Questionnaire;
      const { version } = questionnaire.form;
      return { form: version === '1.0.0' ? beispielForm() : guardianForm(), questionnaire };
    });
  /** The newest version of every real form, answered as far as it goes, sealed and with one open part. */
  const real = newest.flatMap(({ path }, i) => {
    const form = registeredFrom(readJson(path));
    const file = fullTables(form.definition, seeded(i + 1), () => 2);
    file.open = form.definition.roles[i % form.definition.roles.length]?.id ?? 'person';
    const { sealed, draft } = seal(form, file);
    return [sealed, draft].map((questionnaire) => ({ form, questionnaire }));
  });

  /** Everything the app does with a file, from the package it came in. */
  const use = (seen: Watch, form: RegisteredForm, questionnaire: Questionnaire): boolean => {
    // Not `buildPackage`: it does not take a file whose form was damaged.
    const { definition } = form;
    const raw = { format: 'fragebogen-paket', formatVersion: 1, questionnaire, definition };
    const result = readFile(seen, JSON.stringify(raw));
    if (result?.kind !== 'session') return false;
    const { session } = result;
    const open = form.definition.roles.find(
      (role) => currentPart(questionnaire, role.id)?.status === 'draft',
    );
    const file = { ...emptyCrafted(), form: form.definition, open: open?.id ?? 'person' };
    overview(seen, session, file.open);
    pdfLogic(seen, session);
    memoryAndLinks(seen, session, file);
    afterwards(seen, session);
    const other = { ...questionnaire, questionnaireId: OTHER_QUESTIONNAIRE };
    kanzlei(seen, { form, sealed: questionnaire, twin: questionnaire, other });
    handOver(seen, session.questionnaire, form);
    if (open) interview(seen, session, file);
    return true;
  };

  it.each([
    ['anywhere', golden, undefined, WIDE ? 3_000 : 300, 0.02],
    ['in what it says, sealed again', golden, contents, WIDE ? 2_000 : 120, 0.5],
    ['in what it says, a real form', real, contents, WIDE ? 600 : 24, 0.5],
  ] as const)(
    'in a questionnaire file, %s: opened with a message or not at all',
    (_name, files, within, tries, share) => {
      const problems = new Set<string>();
      const random = seeded(11);
      let [read, tried] = [0, 0];
      for (let i = 0; i < tries; i += 1) {
        const { form, questionnaire } = files[i % files.length] as (typeof files)[number];
        const { value, what } = damaged(questionnaire, random, within);
        if (WIDE && i % PARTS !== PART - 1) continue;
        tried += 1;
        const seen = watch();
        if (use(seen, form, within ? resealed(value) : value)) read += 1;
        for (const line of lines(seen.problems)) {
          problems.add(`${line} (${form.definition.id}: ${what})`);
        }
      }
      expect([...problems]).toEqual([]);
      // Without files read in the net would only test the refusal.
      expect(read).toBeGreaterThan(tried * share);
    },
    TIMEOUT,
  );

  it(
    'in a form definition: refused, or the form works',
    () => {
      const problems = new Set<string>();
      const random = seeded(7);
      const forms = [...definitionFiles(DRAFTS_DIR)].map(({ path }) => readJson(path));
      let accepted = 0;
      const tries = WIDE ? 600 : 25;
      for (let i = 0; i < tries; i += 1) {
        if (WIDE && i % PARTS !== PART - 1) continue;
        const { value, what } = damaged(forms[i % forms.length], random);
        const seen = watch();
        const parsed = seen.run('Formular lesen', () => parseFormDefinition(value));
        if (parsed?.ok) {
          accepted += 1;
          const { definition } = parsed;
          const file = oddFile(definition, seeded(i));
          file.open = definition.roles[i % definition.roles.length]?.id ?? 'person';
          everything(
            seen,
            seal({ definition, definitionHash: definitionHash(definition) }, file),
            file,
          );
        }
        for (const line of lines(seen.problems)) problems.add(`${line} (${what})`);
      }
      // Without accepted ones the net would only test the refusal.
      expect(accepted).toBeGreaterThan(0);
      expect([...problems]).toEqual([]);
    },
    TIMEOUT,
  );
});

describe('the PDF of a crafted file', () => {
  const font = (name: string) =>
    new Uint8Array(readFileSync(new URL(`../../assets/fonts/${name}`, import.meta.url)));
  const FONTS = {
    sans: font('NotoSans-Regular.subset.ttf'),
    bold: font('NotoSans-SemiBold.subset.ttf'),
    mono: font('NotoSansMono-Regular.subset.ttf'),
  };
  // Drawing it cannot be stopped from outside, so the files are smaller: half as much shows what grows
  // with the square of a long word or of the number of rows. The app says „PDF wird erstellt …“
  // meanwhile, so it may take longer than a page.
  const drawn = async (work: () => Promise<{ pages: number }>) => {
    const used = process.cpuUsage();
    const { pages } = await work();
    const { user, system } = process.cpuUsage(used);
    expect(pages).toBeGreaterThan(0);
    return (user + system) / 1000;
  };
  const written = (questionnaire: Questionnaire, form: RegisteredForm) =>
    drawn(() =>
      writeQuestionnairePdf(
        { questionnaire, form, origin: 'embedded', config: {}, created: ARRIVAL },
        FONTS,
      ),
    );
  const sheet = (questionnaire: Questionnaire, form: RegisteredForm) =>
    drawn(async () => {
      const { definition } = form;
      const [mapping] = mappingsOf(form);
      if (!mapping) throw new Error('no mapping');
      const entries = { mandantennummer: '1', mitarbeiternummer: '1', mode: 'neu' as const };
      return writeSheetPdf(
        {
          questionnaire,
          definition,
          mapping,
          result: buildLugImport(questionnaire, definition, mapping, { ...entries, inputs: {} }),
          inputs: neededInputs(questionnaire, definition, mapping, {}),
          mandant: '1',
          mode: 'neu',
          config: {},
          created: ARRIVAL,
        },
        FONTS,
      );
    });
  const PAIRS: readonly (readonly string[])[] = [
    ['eine lange Antwort', 'viele Hinweistexte'],
    ['viele leere Zeilen im Text', 'Emoji, Schreibrichtung, Kombinationszeichen'],
    ['viele kurze Zeilen im Text', 'lange Beschriftungen von Rollen'],
    ['viele Fassungen', 'ein langer Systemvermerk'],
    ['eine volle Tabelle', 'viele Spalten'],
    ['viele Hinweistexte mit Bedingung', 'viele Prüfhinweise'],
    ['lange Beschriftungen von Fragen', 'lange Texte des Formulars'],
  ];
  it.each(PAIRS)(
    '%s × %s',
    async (...names) => {
      const size = WIDE ? 120_000 : 30_000;
      const at = (bytes: number) => {
        const { sealed, form } = build(crafted(names.map(axis), bytes));
        const { length } = packageText(buildPackage(sealed, form));
        return { length, writers: [() => written(sealed, form), () => sheet(sealed, form)] };
      };
      const wholes = at(size);
      const halves = at(size / 2);
      for (const [i, whole] of wholes.writers.entries()) {
        const ms = await whole();
        expect(ms).toBeLessThan(BUDGET_MS * SLOWNESS * (WIDE ? 20 : 5));
        if (ms < 1_000) continue;
        const half = (await halves.writers[i]?.()) ?? ms;
        // Measured again: what runs for the first time takes longer.
        const again = Math.min(ms, await whole());
        const growth = Math.log(again / half) / Math.log(wholes.length / halves.length);
        expect(growth, `${again} ms, half as much ${half} ms`).toBeLessThan(1.6);
      }
    },
    TIMEOUT,
  );

  it(
    'of a real form with full tables and odd answers',
    async () => {
      const form = formVersion('personalfragebogen', '1.4.0');
      const { sealed } = seal(form, fullTables(form.definition, seeded(5)));
      expect(await written(sealed, form)).toBeLessThan(BUDGET_MS * SLOWNESS * 10);
      expect(await sheet(sealed, form)).toBeLessThan(BUDGET_MS * SLOWNESS * 5);
    },
    TIMEOUT,
  );
});

describe('the ways a file comes in', () => {
  const form = beispielForm();
  const { sealed } = seal(form, oddFile(form.definition, seeded(3)));
  const text = packageText(buildPackage(sealed, form));
  const block = encodeDataLines(text, QUESTIONNAIRE);
  const codes = qrPayloads(block.compressed, QUESTIONNAIRE, block.sha256);
  /** A package that inflates to far more than the import takes: 60 MB of zeros. */
  const bomb = deflateRawSync(new Uint8Array(60_000_000));

  const dataLine = (n: number, chunk: string) =>
    `${String(n).padStart(4, '0')} ${chunk} ${sha256Hex(`${n}:${chunk}`).slice(0, 4)}`;

  /** Opened as the app does it, within the time of a page; the message is judged. */
  const open = async (file: File, collected: readonly Uint8Array[] = []) => {
    const used = process.cpuUsage();
    const { result } = await openAnyFile(file, NO_FORMS, collected);
    const { user, system } = process.cpuUsage(used);
    expect((user + system) / 1000).toBeLessThan(BUDGET_MS * SLOWNESS);
    const seen = watch();
    seen.message('Datei öffnen', result.message);
    expect(lines(seen.problems)).toEqual([]);
    return result;
  };
  const pdfOf = (textLines: readonly string[], payloads: readonly Uint8Array[] = []) => {
    Object.assign(PDF, { lines: textLines, codes: payloads });
    return new File([new Uint8Array(1)], 'datei.pdf', { type: 'application/pdf' });
  };
  const all = [...block.header, ...block.lines];
  const headed = (header: (line: string) => string) => [
    ...block.header.map(header),
    ...block.lines,
  ];
  const [idHeader = ''] = block.header;

  it('an interim file', async () => {
    expect((await open(new File([text], 'a.json'))).kind).toBe('session');
    for (const content of [
      '',
      '[',
      '[]',
      '{}',
      'null',
      '"x"',
      '[['.repeat(400_000),
      'x'.repeat(3_000_000),
    ]) {
      expect((await open(new File([content], 'a.json'))).kind).toBe('error');
    }
  });

  const bombLines = (length: number) => {
    const made = encodeDataLines('x', QUESTIONNAIRE);
    const data =
      Buffer.from(bomb)
        .toString('base64url')
        .match(/.{1,96}/g) ?? [];
    return [
      idHeader.replace(/ZEILEN \d+ BYTES \d+/, `ZEILEN ${data.length} BYTES ${length}`),
      ...made.header.slice(1),
      ...data.map((chunk, i) => dataLine(i + 1, chunk)),
    ];
  };
  it.each<[string, () => readonly string[]]>([
    ['nothing of this app', () => Array.from({ length: 50_000 }, () => 'Lorem ipsum')],
    ['a header alone', () => block.header],
    [
      'a header that claims a million lines',
      () => headed((l) => l.replace(/ZEILEN \d+/, 'ZEILEN 999999')),
    ],
    [
      'a header that claims another length',
      () => headed((l) => l.replace(/BYTES \d+/, 'BYTES 17')),
    ],
    [
      'a header that claims too much',
      () => headed((l) => l.replace(/BYTES \d+/, 'BYTES 999999999')),
    ],
    [
      'another version',
      () => headed((l) => l.replace(/^FRAGEBOGEN-DATEN \d+/, 'FRAGEBOGEN-DATEN 9')),
    ],
    [
      'a wrong check line',
      () => headed((l) => l.replace(/^SHA256 .*/, `SHA256 ${'0'.repeat(64)}`)),
    ],
    ['no check line', () => all.filter((line) => !line.startsWith('SHA256'))],
    ['a missing line', () => all.slice(0, -1)],
    [
      'every line damaged',
      () => [...block.header, ...block.lines.map((line) => line.replace(/.$/, 'x'))],
    ],
    ['a package that inflates to 60 MB', () => bombLines(1_000)],
  ])(
    'a PDF with %s: refused with words',
    async (_name, made) => {
      expect((await open(pdfOf(made()))).kind).toBe('error');
    },
    TIMEOUT,
  );
  it('a PDF with its lines in any order, repeated, or a line that contradicts the right one', async () => {
    expect((await open(pdfOf([...all].reverse()))).kind).toBe('session');
    expect((await open(pdfOf([...all, ...all, ...all]))).kind).toBe('session');
    // The last line of a number counts: the check sum of the whole then refuses it.
    expect((await open(pdfOf([...all, dataLine(1, 'AAAA')]))).kind).toBe('error');
  });

  it('QR codes: in any order, missing, foreign, contradicting, many', async () => {
    const other = encodeDataLines(`${text} `, OTHER_QUESTIONNAIRE);
    const foreign = qrPayloads(other.compressed, OTHER_QUESTIONNAIRE, other.sha256);
    const junk = Array.from({ length: 3_000 }, (_, i) => new TextEncoder().encode(`x${i}`));
    const [first = new Uint8Array()] = codes;
    const wrong = first.slice();
    wrong[wrong.length - 1] = (wrong.at(-1) ?? 0) ^ 1;
    const scan = async (payloads: readonly Uint8Array[], collected: readonly Uint8Array[] = []) =>
      (await open(pdfOf([], payloads), collected)).kind;
    expect(codes.length).toBeGreaterThan(1);
    expect(await scan([...codes, ...codes].reverse())).toBe('session');
    expect(await scan(codes.slice(1))).toBe('partial');
    expect(await scan(codes.slice(1), [...foreign, first, ...junk])).toBe('session');
    expect(await scan([...codes, ...junk])).toBe('session');
    expect(await scan(junk)).toBe('error');
    expect(await scan([...codes, wrong])).toBe('error');
    expect(await scan([wrong, ...codes.slice(1)])).toBe('error');
    expect(await scan(qrPayloads(bomb, QUESTIONNAIRE, block.sha256))).toBe('error');
  });
});

/**
 * Functions the app calls that never see the content of a file: what the person types or taps here,
 * the forms and settings of this build, the address, the device. Every other one has to run in this net
 * with blown-up files. That shows a new function that reads a file; it does not show that the part
 * it reads was among the large ones — a new kind of content needs an axis of its own.
 */
const WITHOUT_FILE: Readonly<Record<string, readonly string[]>> = {
  'settings and forms of this build': [
    'appConfig:colorVariables',
    'appConfig:legalLinks',
    'formRegistry:buildFormRegistry',
    'formRegistry:isTestVersion',
    'accessGate:accessGateNeeded',
    'accessGate:accessToken',
    'storageKeys:storageKey',
    'webApp:offlineStartNote',
    'webApp:webAppHere',
    'validity:describeRevised',
  ],
  'the screen that makes a Stammdaten-Link, from the forms of this build': [
    'masterDataCatalog:catalogEntries',
    'masterDataCatalog:entriesOutside',
    'masterDataCatalog:masterDataInput',
    'masterDataCatalog:unknownMasterDataKeys',
  ],
  'the reference lists of this build': [
    'options:listValidityOf',
    'options:searchWordsOf',
    'options:validityNote',
  ],
  'typed or drawn here': [
    'fileNames:importFileName',
    'normalize:nextRowId',
    'normalize:stepHalfSteps',
    'passwords:passwordKeyText',
    'passwords:pdfPasswordCandidates',
    'passwords:proposedPassword',
    'strokes:encodeStrokes',
    'strokes:withoutRestingHands',
    'typing:caretAfterTyping',
    'typing:fromPicker',
    'typing:typedText',
  ],
  'states of the app, numbers and bytes': [
    'delivery:deliveryFor',
    'inTurn:inTurn',
    'linkArrival:linkMayLeaveAddressBar',
    'linkArrival:linkNeedsStart',
    'resume:resumeAction',
    'resume:resumeAllowed',
    'transferLink:lockedTransferFragment',
    'userAgent:platformFromClientHints',
    'userAgent:platformFromUserAgent',
  ],
  'the ways a file comes in and the PDFs: run by the groups above': [
    'fileNames:sheetFileName',
    'pdfActions:createPdf',
    'pdfActions:createSheetPdf',
    'pdfActions:fromTransferLink',
    'pdfActions:openAnyFile',
    'pdfWriter:wrap',
    'pdfWriter:printable',
    'pdfWriter:writeQuestionnairePdf',
    'qr:qrMatrix',
    'sheetPdf:writeSheetPdf',
  ],
  'tested on their own with crafted input (tests/io)': [
    'imageSize:imageTooLarge',
    'imageSize:imageTooLargeMessage',
    'pdfReader:editClues',
    'pdfReader:imageFileToRgba',
    'pdfReader:pageLimitNote',
    'pdfReader:passwordIssue',
    'pdfReader:readPdfText',
    'pdfReader:renderPdfPages',
    'qr:readQrCodes',
    'pdfActions:unreadableFile',
  ],
};

// The coverage run measures with the same instrument; two of them disturb each other.
describe.skipIf(process.env.npm_lifecycle_event === 'test:coverage')('the net itself', () => {
  it(
    'runs every function that the app hands something of a file',
    () => {
      const src = fileURLToPath(new URL('../../src/', import.meta.url));
      const called = new Set<string>();
      for (const file of readdirSync(src, { recursive: true, encoding: 'utf8' })) {
        const app = /^(?:ui|io)[/\\]|^main\.tsx$/.test(file) && !/testbereich|\.test\./.test(file);
        if (!app || !/\.tsx?$/.test(file)) continue;
        const text = readFileSync(join(src, file), 'utf8');
        // The logic, and what reads files or writes them.
        for (const [, names = '', from = ''] of text.matchAll(
          /import \{([^}]*)\} from '(?:\.\.?\/logic\/|(?=[^']*\/(?:pdfActions|pdfReader|pdfWriter|sheetPdf|qr)')[^']*\/)(\w+)'/g,
        )) {
          for (const name of names.split(',').map((part) => part.trim())) {
            // Functions only: types are marked or start with a capital letter, as constants do.
            if (/^[a-z]\w*$/.test(name)) called.add(`${from}:${name}`);
          }
        }
      }

      const inspector = new InspectorSession();
      inspector.connect();
      inspector.post('Profiler.enable');
      inspector.post('Profiler.startPreciseCoverage', { callCount: true, detailed: false });
      for (const names of [
        ['viele kurze Zeilen im Text', 'viele Hinweistexte'],
        ['lange Zellen', 'viele Vorschläge', 'viele häufige Fälle'],
        ['Reihenfolge vieler Daten', 'Vorschläge aus früheren Antworten'],
      ]) {
        const file = crafted(names.map(axis), 5_000);
        const seen = new Watch(BUDGET_MS * SLOWNESS);
        everything(seen, build(file), file);
        expect(lines(seen.problems)).toEqual([]);
      }
      const form = formVersion('personalfragebogen', '1.3.0');
      for (const seed of [1, 2]) {
        const file = oddFile(form.definition, seeded(seed));
        file.open = seed === 1 ? 'arbeitgeber' : 'person';
        everything(watch(), seal(form, file), file);
      }
      const ran = new Set<string>();
      inspector.post('Profiler.takePreciseCoverage', (_error, { result }) => {
        for (const { url, functions } of result) {
          const [, module] = /src\/(?:logic|io|ui)\/(\w+)\.tsx?/.exec(url) ?? [];
          if (module === undefined) continue;
          for (const { functionName, ranges } of functions) {
            if ((ranges[0]?.count ?? 0) > 0) ran.add(`${module}:${functionName}`);
          }
        }
      });
      inspector.post('Profiler.stopPreciseCoverage');
      inspector.disconnect();

      const without = new Set(Object.values(WITHOUT_FILE).flat());
      expect(called.size).toBeGreaterThan(100);
      expect([...called].filter((name) => !ran.has(name) && !without.has(name)).sort()).toEqual([]);
    },
    TIMEOUT,
  );
});
