// The net: a file somebody prepared on purpose never freezes or blanks the app. Everybody can be sent
// a questionnaire file, and nothing in it can be trusted: not its answers, not the form definition
// it carries, not how much there is of anything. What must hold does not come from the code: the
// app answers within a moment — with the page or with a message — whatever a file holds that is
// small enough to be read in.
//
// Three kinds of files (all seeded, the same on every machine): one part of a file blown up, and two
// such parts that act on each other (a long answer × many conditions on it); real forms answered
// with nonsense; and files and definitions with single places damaged. Each goes through all the app
// does with it (durchlauf.ts). `NETZ=weit` runs every pair, more seeds and larger files; in parts
// with NETZ_TEIL=1/12.
import { describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { Session as InspectorSession } from 'node:inspector';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fieldsById } from '../../src/logic/form';
import { definitionHash, registryOf } from '../../src/logic/formRegistry';
import { writeQuestionnairePdf } from '../../src/io/pdfWriter';
import { parseFormDefinition } from '../../src/logic/formDefinition';
import type { FieldValue, Part, Questionnaire } from '../../src/logic/model';
import { transferFragment } from '../../src/logic/transferLink';
import { fromPackageText, fromTransferLink } from '../../src/ui/pdfActions';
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
  IMPORT_LIMIT,
  interview,
  NO_FORMS,
  opened,
  overview,
  pdfLogic,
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
  QUESTIONNAIRE,
  seal,
  seeded,
  type Axis,
} from './praeparierteDateien';
import { damaged, oddFile, overfullTables } from './verdrehteDateien';

const WIDE = process.env.NETZ === 'weit';
const [PART = 1, PARTS = 1] = (process.env.NETZ_TEIL ?? '1/1').split('/').map(Number);
/** The cases of this run: all of them, or in a wide run those of this part. */
const inPart = <T>(cases: readonly T[]): T[] =>
  WIDE ? cases.filter((_, i) => i % PARTS === PART - 1) : [...cases];

/**
 * The files of the normal run are a fifth of the import limit and get half of the time: one that
 * needs more grows faster than its size, or is slow even so. The wide run goes up to the limit.
 */
const SIZE = WIDE ? 1_900_000 : 400_000;
const watch = () => new Watch(BUDGET_MS * (WIDE ? 2.5 : 0.5));
const lines = (problems: readonly Problem[]) => problems.map((p) => `${p.step}: ${p.what}`);
const TIMEOUT = 300_000;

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

  /** All of them at once within the import limit, as large as given. */
  const run = (axes: readonly Axis[], total: number) => {
    let bytes = total / axes.length;
    for (;;) {
      const file = crafted(axes, bytes);
      const built = build(file);
      const size = JSON.stringify([built.sealed, built.form.definition]).length;
      if (size > IMPORT_LIMIT * 0.95) {
        bytes *= Math.min(0.9, (IMPORT_LIMIT * 0.9) / size);
        continue;
      }
      const seen = watch();
      everything(seen, built, file);
      return lines(seen.problems);
    }
  };

  const groups = <T>(items: readonly T[], size: number): T[][] =>
    Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
      items.slice(i * size, (i + 1) * size),
    );
  // Four kinds of answers and five parts of the form per file: every pair of the two kinds.
  const cases: { axes: readonly Axis[]; bytes: number }[] = WIDE
    ? groups(DATA_AXES, 4).flatMap((answers) =>
        groups(FORM_AXES, 5).map((form) => ({ axes: [...answers, ...form], bytes: SIZE })),
      )
    : [
        ...TOGETHER.map((names) => ({ axes: names.map(axis), bytes: SIZE })),
        ...LARGER.map((names) => ({ axes: names.map(axis), bytes: 2 * SIZE })),
      ];
  it.each(inPart(cases).map((one) => [one.axes.map(({ name }) => name).join(' × '), one] as const))(
    '%s',
    (_name, { axes, bytes }) => {
      expect(run(axes, bytes)).toEqual([]);
    },
    TIMEOUT,
  );
});

describe('real forms answered with nonsense', () => {
  const files = [...definitionFiles(FORMS_DIR), ...definitionFiles(DRAFTS_DIR)];
  // The newest version of each form where it lies: the last file of its folder.
  const newest = files.filter(
    ({ folder, path }) => files.filter((other) => other.folder === folder).at(-1)?.path === path,
  );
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
            const session = opened(seen, form, built.draft, false);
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

describe('more rows than a real form takes', () => {
  const withTables = [...definitionFiles(FORMS_DIR), ...definitionFiles(DRAFTS_DIR)]
    .map((file) => ({
      name: `${file.folder} ${file.file}`,
      form: registeredFrom(readJson(file.path)),
    }))
    .filter(({ form }) =>
      [...fieldsById(form.definition).values()].some((field) => field.type === 'repeatGroup'),
    );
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
      const file = overfullTables(form.definition, seeded(5), WIDE ? 1_500_000 : 400_000);
      for (const [i, role] of form.definition.roles.entries()) {
        file.open = role.id;
        const built = seal(form, file);
        const seen = watch();
        if (i === 0) everything(seen, built, file);
        else {
          const session = opened(seen, form, built.draft, false);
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
      const seen = watch();
      const { definition } = form;
      const fields = [...fieldsById(definition).values()];
      const tables = fields.filter((field) => field.type === 'repeatGroup').length;
      const rows = Array.from({ length: Math.ceil(90_000 / tables) }, () => ({}));
      const parts = Object.fromEntries(
        definition.roles.map(({ id: role }): [string, Part[]] => {
          const own = fields.filter((field) => field.role === role);
          const data = own.flatMap((field): [string, FieldValue][] =>
            field.type === 'boolean'
              ? [[field.id, true]]
              : field.type === 'repeatGroup'
                ? [[field.id, rows]]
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
      expect(read?.kind).toBe('session');
      if (read?.kind === 'session') {
        for (const role of definition.roles) {
          overview(seen, read.session, role.id);
          interview(seen, read.session, { ...emptyCrafted(), open: role.id });
        }
      }
      expect(lines(seen.problems)).toEqual([]);
    },
    TIMEOUT,
  );
});

describe('single places damaged', () => {
  const GOLDEN = fileURLToPath(new URL('../golden/', import.meta.url));
  const golden = readdirSync(GOLDEN, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap(({ name }) => readdirSync(join(GOLDEN, name)).map((file) => join(GOLDEN, name, file)));

  it(
    'in a questionnaire file: opened with a message or not at all',
    () => {
      const problems = new Set<string>();
      const random = seeded(11);
      const packages = golden.map((path) => {
        const questionnaire = readJson(path) as Questionnaire;
        const { version } = questionnaire.form;
        const { definition } = version === '1.0.0' ? beispielForm() : guardianForm();
        return { format: 'fragebogen-paket', formatVersion: 1, questionnaire, definition };
      });
      let read = 0;
      for (let i = 0; i < (WIDE ? 4_000 : 400); i += 1) {
        const { value, what } = damaged(packages[i % packages.length], random);
        if (WIDE && i % PARTS !== PART - 1) continue;
        const seen = watch();
        const text = JSON.stringify(value);
        const result = seen.run('Datei öffnen', () => fromPackageText(text, NO_FORMS, ARRIVAL, []));
        if (result?.kind === 'session') {
          read += 1;
          const { session } = result;
          overview(seen, session, 'person');
          pdfLogic(seen, session);
          afterwards(seen, session);
        } else if (result && result.message.text.trim() === '') {
          seen.problems.push({ step: 'Datei öffnen', what: 'refused without a word' });
        }
        for (const line of lines(seen.problems)) problems.add(`${line} (${what})`);
      }
      // Without files read in the net would only test the refusal.
      expect(read).toBeGreaterThan(0);
      expect([...problems]).toEqual([]);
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
  // Drawing it cannot be stopped from outside, so the files are smaller: what grows with the square
  // of a long word or of the number of rows still shows. The app says „PDF wird erstellt …“
  // meanwhile, so it may take longer than a page.
  it.each([
    ['eine lange Antwort', 'viele Hinweistexte'],
    ['viele leere Zeilen im Text', 'Emoji, Schreibrichtung, Kombinationszeichen'],
    ['viele Tabellenzeilen', 'lange Beschriftungen von Rollen'],
    ['viele Fassungen', 'ein langer Systemvermerk'],
  ])(
    '%s × %s',
    async (...names) => {
      const { sealed, form } = build(crafted(names.map(axis), WIDE ? 120_000 : 30_000));
      const used = process.cpuUsage();
      const { pages } = await writeQuestionnairePdf(
        { questionnaire: sealed, form, origin: 'embedded', config: {}, created: ARRIVAL },
        FONTS,
      );
      const { user, system } = process.cpuUsage(used);
      expect(pages).toBeGreaterThan(1);
      expect((user + system) / 1000).toBeLessThan(BUDGET_MS * (WIDE ? 20 : 5));
    },
    TIMEOUT,
  );
});

/**
 * Logic the app calls that never sees the content of a file: what the person types or taps here,
 * the forms and settings of this build, the address, the device. Everything else has to be run by
 * this net, so a new function that reads a file cannot be forgotten.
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
  'tested on their own with crafted input': [
    'imageSize:imageTooLarge',
    'imageSize:imageTooLargeMessage',
    'fileNames:sheetFileName',
  ],
};

// The coverage run measures with the same instrument; two of them disturb each other.
describe.skipIf(process.env.npm_lifecycle_event === 'test:coverage')('the net itself', () => {
  it(
    'runs every function of the logic that the app hands something of a file',
    () => {
      const src = fileURLToPath(new URL('../../src/', import.meta.url));
      const called = new Set<string>();
      for (const file of readdirSync(src, { recursive: true, encoding: 'utf8' })) {
        const app = /^(?:ui|io)[/\\]|^main\.tsx$/.test(file) && !/testbereich|\.test\./.test(file);
        if (!app || !/\.tsx?$/.test(file)) continue;
        const text = readFileSync(join(src, file), 'utf8');
        for (const [, names = '', from = ''] of text.matchAll(
          /import \{([^}]*)\} from '\.\.?\/logic\/(\w+)'/g,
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
      const small = crafted(
        [
          'eine lange Antwort',
          'viele Hinweistexte',
          'Reihenfolge vieler Daten',
          'Vorschläge aus früheren Antworten',
        ].map(axis),
        2_000,
      );
      everything(watch(), build(small), small);
      const form = formVersion('personalfragebogen', '1.3.0');
      for (const seed of [1, 2]) {
        const file = oddFile(form.definition, seeded(seed));
        file.open = seed === 1 ? 'arbeitgeber' : 'person';
        everything(watch(), seal(form, file), file);
      }
      const ran = new Set<string>();
      inspector.post('Profiler.takePreciseCoverage', (_error, { result }) => {
        for (const { url, functions } of result) {
          const [, module] = /src\/logic\/(\w+)\.ts/.exec(url) ?? [];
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
