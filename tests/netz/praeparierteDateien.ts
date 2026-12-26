// Crafted questionnaire files for the net in manipulierteDateien.test.ts: one small form that uses
// every kind of field, role and rule, and axes that each blow up one part of it (a long answer, many
// rows, many options, many conditions …) by a given number of bytes. Every file is sealed again
// afterwards, so it passes the decoder like a file somebody prepared on purpose. Seeded numbers only:
// the same case is the same file on every machine. All data is invented.
import { sha256Hex } from '../../src/logic/hash';
import { noticeHash, sealableData } from '../../src/logic/form';
import { definitionHash, type RegisteredForm } from '../../src/logic/formRegistry';
import { HINT_TESTS } from '../../src/logic/hints';
import { fieldKey } from '../../src/logic/masterData';
import { mergeHashOf } from '../../src/logic/mergeRecord';
import type {
  ChoiceOption,
  Condition,
  DerivationRule,
  FieldDefinition,
  FieldType,
  FieldValue,
  FormDefinition,
  MergeRecord,
  Part,
  Questionnaire,
  Receipt,
  ReceivedPart,
  RoleDefinition,
  SealPayload,
  SystemNote,
} from '../../src/logic/model';
import { contentHashOf, fieldHashesOf, strokesHashOf } from '../../src/logic/seal';
import { note, STROKES } from '../support/sample';

type Data = Record<string, FieldValue>;

/** A file before it is sealed: axes change it freely. */
export interface Crafted {
  form: FormDefinition;
  /** Answers per role. */
  data: Record<string, Data>;
  /** Answers no field of the form stands for. */
  unknown: Data;
  /** Earlier sealed versions of person and employer; only the newest of them holds the answers. */
  versions: number;
  /** Open drafts lying before the current version (a file the app never writes). */
  drafts: number;
  /** Repeated entries inside the seals. */
  received: number;
  acknowledgements: number;
  typedName: string;
  note: Partial<SystemNote>;
  strokes: string;
  receipts: Receipt[];
  merge: MergeRecord;
  /** Parts of roles the form does not know. */
  strangers: number;
  /** The role whose part is still open in the draft, and the questions it put back. */
  open: string;
  deferred: string[];
  /** The bookmark link of the employer, for the interview. */
  master: Record<string, string>;
  /** Which axis is growing, for ids that never repeat. */
  count: number;
}

export interface Axis {
  name: string;
  /** What it blows up: an answer or another part of the file, or the form. */
  kind: 'data' | 'form';
  grow: (file: Crafted, bytes: number) => void;
}

export const QUESTIONNAIRE = '3f2b8c1e-5d4a-4b6f-9a1c-2e7d8f9a0b1c';
export const OTHER_QUESTIONNAIRE = '4f2b8c1e-5d4a-4b6f-9a1c-2e7d8f9a0b1c';
const FILE = 'c'.repeat(64);
const LINK_ID = '00000000-0000-4000-8000-';

/** Mulberry32: the same row of numbers for the same seed everywhere. */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** A field of the skeleton or an axis. */
function field(
  id: string,
  role: string,
  type: FieldType,
  extra: Partial<FieldDefinition> = {},
): FieldDefinition {
  return { id, role, type, label: id, required: false, purpose: 'Netz', ...extra };
}

const options = (): ChoiceOption[] => [
  { id: 'a', label: 'Antwort A' },
  { id: 'b', label: 'Bescheid B' },
];
const marks = (): ChoiceOption[] => [
  { id: 'u', label: 'Urlaub' },
  { id: 'k', label: 'Krank' },
];

/** The type of an argument of a named test → a field of the skeleton that fits it. */
const TOP_LEVEL: Partial<Record<FieldType, string>> = {
  text: 'pText',
  date: 'pDatum',
  choice: 'pWahl',
  multiChoice: 'pMulti',
  boolean: 'pJa',
  iban: 'pIban',
  svNumber: 'pSv',
  money: 'pGeld',
  number: 'pZahl',
  month: 'pMonat',
  repeatGroup: 'pTabelle',
  payrollTable: 'pLohn',
};
const COLUMNS: Partial<Record<FieldType, string>> = {
  date: 'cDatum',
  choice: 'cWahl',
  boolean: 'cJa',
  money: 'cGeld',
  number: 'cZahl',
};

function skeleton(): FormDefinition {
  const role = (id: string, extra: Partial<RoleDefinition>): RoleDefinition => ({
    id,
    label: `Rolle ${id}`,
    stationHeading: `Angaben ${id}`,
    confirmationText: 'Ich bestätige meine Angaben.',
    signature: 'optional',
    ...extra,
  });
  const inTable = (id: string, type: FieldType, extra: Partial<FieldDefinition> = {}) =>
    field(id, 'person', type, extra);
  const person: FieldDefinition[] = [
    field('pText', 'person', 'text'),
    field('pNotiz', 'person', 'text', { multiline: true }),
    field('pDatum', 'person', 'date'),
    field('pMonat', 'person', 'month'),
    field('pZahl', 'person', 'number', { decimals: 2, unit: 'Stunden' }),
    field('pGeld', 'person', 'money'),
    field('pJa', 'person', 'boolean'),
    field('pWahl', 'person', 'choice', { options: options() }),
    field('pMulti', 'person', 'multiChoice', { options: options() }),
    field('pIban', 'person', 'iban'),
    field('pSteuer', 'person', 'taxId'),
    field('pSv', 'person', 'svNumber'),
    field('pBetrieb', 'person', 'betriebsnummer'),
    field('pKalender', 'person', 'calendar', { options: marks(), monthFrom: 'pMonat' }),
    field('pTabelle', 'person', 'repeatGroup', {
      rowLabel: 'Zeile',
      columns: [
        inTable('cText', 'text'),
        inTable('cJa', 'boolean'),
        inTable('cWahl', 'choice', { options: options() }),
        inTable('cZahl', 'number', { decimals: 2 }),
        inTable('cGeld', 'money'),
        inTable('cDatum', 'date'),
        inTable('cKalender', 'calendar', { options: marks(), monthFrom: 'pMonat' }),
      ],
    }),
    field('pLohn', 'person', 'payrollTable', { monthFrom: 'pMonat' }),
    field('pKopie', 'person', 'text', {
      fromRole: { role: 'arbeitgeber', field: 'agText', changeable: true },
    }),
  ];
  return {
    id: 'netz',
    version: '1.0.0',
    title: 'Netz',
    signaturePolicy: 'electronic',
    roles: [
      role('kanzlei', { signature: 'none', prefills: true }),
      role('arbeitgeber', {}),
      role('person', { signature: 'required' }),
      role('vertretung', {
        signature: 'required',
        requiredIf: { kind: 'minorOnSigning', birthDateField: 'pDatum' },
      }),
      role('partner', {
        signature: 'required',
        requiredIf: { kind: 'answer', when: { field: 'agJa', equals: true } },
      }),
    ],
    recipient: { label: 'Kanzlei' },
    sections: [
      {
        id: 'vorab',
        title: 'Vorab',
        fields: [
          field('kzText', 'kanzlei', 'text', { multiline: true }),
          field('agText', 'arbeitgeber', 'text'),
          field('agJa', 'arbeitgeber', 'boolean'),
          field('agWahl', 'arbeitgeber', 'choice', { options: options() }),
        ],
      },
      { id: 'angaben', title: 'Angaben', fields: person },
    ],
    infoBlocks: [],
    consistencyRules: [],
    matchKeys: [{ label: 'Text', fields: { person: 'pText', arbeitgeber: 'agText' } }],
    legalNotes: ['Nur für Tests.'],
  };
}

export function emptyCrafted(): Crafted {
  return {
    form: skeleton(),
    data: {
      kanzlei: { kzText: 'Vorab' },
      arbeitgeber: { agText: 'x', agJa: true, agWahl: 'a' },
      person: {
        pText: 'x',
        pNotiz: 'x',
        pDatum: '1990-05-17',
        pMonat: '2026-11',
        pZahl: '1',
        pGeld: '1.00',
        pJa: true,
        pWahl: 'a',
        pMulti: ['a'],
        pKalender: ['2026-11-03:u'],
        pTabelle: [{ rowId: 'r1', cText: 'x', cJa: true }],
        pKopie: 'x',
      },
      vertretung: {},
      partner: {},
    },
    unknown: {},
    versions: 0,
    drafts: 0,
    received: 0,
    acknowledgements: 0,
    typedName: 'Erika Muster',
    note: {},
    strokes: STROKES,
    receipts: [],
    merge: { sources: [], decisions: [] },
    strangers: 0,
    open: 'person',
    deferred: [],
    master: { firma: 'Muster GmbH' },
    count: 0,
  };
}

/** As many items as fit into `bytes`, written as JSON. */
function many<T>(bytes: number, item: (i: number) => T): T[] {
  const items: T[] = [];
  let left = bytes;
  while (left > 0) {
    const next = item(items.length);
    left -= (JSON.stringify(next) as string | undefined)?.length ?? 1;
    left -= 1;
    items.push(next);
  }
  return items;
}

const fieldsOf = (file: Crafted) => file.form.sections.flatMap((section) => section.fields);
const anchor = (file: Crafted, id: string): FieldDefinition => {
  const found = fieldsOf(file)
    .flatMap((f) => [f, ...(f.columns ?? [])])
    .find((f) => f.id === id);
  if (!found) throw new Error(`no field ${id}`);
  return found;
};
/** A section of its own at the end, so conditions only look back. */
function add(file: Crafted, fields: FieldDefinition[]): void {
  file.form.sections.push({ id: `s${file.count}`, title: 'Mehr', fields });
}
/** The id of a new thing; `i` counts within one axis. */
const idOf = (file: Crafted, i: number, letter = 'f') => `${letter}${file.count}x${i}`;

function newFields(
  file: Crafted,
  bytes: number,
  make: (id: string, i: number) => FieldDefinition,
  value?: (i: number) => FieldValue,
): FieldDefinition[] {
  const made = many(bytes, (i) => make(idOf(file, i), i));
  if (value) {
    made.forEach((f, i) => {
      const data = file.data[f.role];
      if (data) data[f.id] = value(i);
    });
  }
  add(file, made);
  return made;
}

/** Sets the same answer for the person and the employer, so equal long texts are compared whole. */
function bothTexts(file: Crafted, text: string): void {
  const { person, arbeitgeber, kanzlei } = file.data;
  if (person) Object.assign(person, { pText: text, pNotiz: text, pKopie: text });
  if (arbeitgeber) arbeitgeber.agText = text;
  if (kanzlei) kanzlei.kzText = text;
}

function rows(file: Crafted, made: FieldValue[]): void {
  const { person } = file.data;
  if (person) person.pTabelle = [...(person.pTabelle as FieldValue[]), ...made];
}

const person = (i: number, more: object = {}) => ({
  rowId: `r${i + 1}`,
  number: String(i),
  name: `P${i}`,
  leaves: false,
  cells: { c1: '1.00' },
  rates: { c1: '1.00' },
  before: { c1: '2.00' },
  days: [],
  ...more,
});
/** The payroll table with one column for hours, unless `made` names its own. */
function payroll(file: Crafted, made: { columns?: object[]; rows: object[] }): void {
  const columns = [{ id: 'c1', kind: 'stunden', number: null, label: 'Stundenlohn' }];
  if (file.data.person) {
    file.data.person.pLohn = { columns, ...made } as unknown as FieldValue;
  }
}

const table = (file: Crafted): FieldDefinition => anchor(file, 'pTabelle');
const newColumns = (
  file: Crafted,
  bytes: number,
  make: (id: string, i: number) => FieldDefinition,
): FieldDefinition[] => {
  const made = many(bytes, (i) => make(idOf(file, i, 'c'), i));
  table(file).columns?.push(...made);
  return made;
};

/** One leaf per operator on the answers of the skeleton, all of them holding. */
const HOLDING: readonly Condition[] = [
  { field: 'pText', answered: true },
  { field: 'pText', startsWith: 'x' },
  { field: 'pWahl', in: ['a', 'b'] },
  { field: 'pWahl', equals: 'a' },
  { field: 'pMulti', contains: 'a' },
  { field: 'pDatum', onOrBefore: '2026-12-31' },
  { field: 'pZahl', greaterThan: '0' },
  { field: 'pJa', equals: true },
];
const holding = (i: number): Condition => HOLDING[i % HOLDING.length] as Condition;

/** Named tests with fields of the skeleton as arguments. */
const testsWith = (fieldFor: (type: FieldType, i: number) => string | undefined) => {
  const tests = Object.entries(HINT_TESTS)
    .map(([fn, test]) => ({ fn, args: test.args.map(fieldFor) }))
    .filter((test): test is { fn: string; args: string[] } => !test.args.includes(undefined));
  return (i: number) => tests[i % tests.length] as (typeof tests)[number];
};
const testAt = testsWith((type) => TOP_LEVEL[type]);
/** The same, reading a column of the table wherever a test may. */
const tableTestAt = testsWith((type, i) => (i > 0 ? COLUMNS[type] : undefined) ?? TOP_LEVEL[type]);

const text = (bytes: number, piece: string) =>
  piece.repeat(Math.max(1, Math.floor(bytes / Buffer.byteLength(piece))));

const receipt = (i: number, extra: Partial<Receipt> = {}): Receipt => ({
  station: 'Kanzlei',
  receivedAtLocal: '2026-11-02T09:00:00.000+01:00',
  receivedAtUtc: '2026-11-02T08:00:00.000Z',
  timeZone: 'Europe/Berlin',
  source: 'app',
  fileName: `f${i}.pdf`,
  fileSha256: FILE,
  parts: [{ role: 'person', contentHash: FILE }],
  appVersion: '0.1.0',
  ...extra,
});

const data = (name: string, grow: Axis['grow']): Axis => ({ name, kind: 'data', grow });
const form = (name: string, grow: Axis['grow']): Axis => ({ name, kind: 'form', grow });

/** What a prepared file can hold too much of. */
export const AXES: readonly Axis[] = [
  // --- Answers -----------------------------------------------------------------------------
  data('eine lange Antwort', (file, bytes) => bothTexts(file, text(bytes / 5, 'x'))),
  data('ein langer Text mit Leerzeichen', (file, bytes) =>
    bothTexts(file, text(bytes / 4, 'x y ')),
  ),
  data('viele Personen in der Lohntabelle', (file, bytes) =>
    payroll(file, { rows: many(bytes, (i) => person(i)) }),
  ),
  data('viele Spalten in der Lohntabelle', (file, bytes) => {
    const columns = many(bytes, (i) => ({
      id: `c${i + 1}`,
      kind: 'stunden',
      number: null,
      label: `L${i}`,
    }));
    payroll(file, { columns, rows: [person(0), person(1)] });
  }),
  data('viele Einträge im Kalender einer Person', (file, bytes) =>
    payroll(file, {
      rows: [
        person(0, {
          days: many(bytes, (i) => `2026-11-${String(1 + (i % 30)).padStart(2, '0')}:c1:1.00`),
        }),
      ],
    }),
  ),
  data('langer Name in der Lohntabelle', (file, bytes) =>
    payroll(file, { rows: [person(0, { name: text(bytes, 'Muster ') }), person(1)] }),
  ),
  data('viele Beträge ohne Spalte bei einer Person', (file, bytes) =>
    payroll(file, {
      rows: [person(0, { cells: Object.fromEntries(many(bytes, (i) => [`k${i}`, '1.00'])) })],
    }),
  ),
  data('viele leere Zeilen im Text', (file, bytes) =>
    bothTexts(file, `x${text(bytes / 8, '\n')}x`),
  ),
  data('viele kurze Zeilen im Text', (file, bytes) =>
    bothTexts(file, `x\n${many(bytes / 4, (i) => `z${i}`).join('\n')}`),
  ),
  data('Emoji, Schreibrichtung, Kombinationszeichen', (file, bytes) =>
    bothTexts(file, `x${text(bytes / 4, '\u{1F600}\u202E\u0628a\u0301\u200D')}`),
  ),
  data('viele Punkte und Bindestriche', (file, bytes) =>
    bothTexts(file, `x${text(bytes / 4, '-.')}`),
  ),
  data('viele leere Tabellenzeilen', (file, bytes) =>
    rows(
      file,
      many(bytes, () => ({})),
    ),
  ),
  data('eine volle Tabelle', (file) =>
    // As many rows as a form allows without saying more (MAX_ROWS) but a few for the other kinds,
    // whatever the size; `fullTables` takes them all.
    rows(
      file,
      Array.from({ length: 25 }, (_, i) => ({ rowId: `r${i + 2}`, cText: 'x', cJa: true })),
    ),
  ),
  data('viele Tabellenzeilen', (file, bytes) =>
    rows(
      file,
      many(bytes, (i) => ({
        rowId: `r${i + 2}`,
        cText: 'x',
        cJa: false,
        cWahl: 'a',
        cZahl: '1',
        cGeld: '1.00',
        cDatum: '2026-11-01',
      })),
    ),
  ),
  data('Tabellenzeilen, die keine sind', (file, bytes) =>
    rows(
      file,
      many(bytes, (i) => ([null, 'x', [], true, { rowId: null }] as FieldValue[])[i % 5] ?? null),
    ),
  ),
  data('eine Tabellenzeile mit vielen fremden Zellen', (file, bytes) => {
    const cells = Object.fromEntries(many(bytes, (i) => [`z${i}`, 'x'] as [string, string]));
    rows(file, [{ rowId: 'r2', ...cells }]);
  }),
  data('lange Zellen', (file, bytes) =>
    rows(file, [
      { rowId: 'r2', cText: text(bytes / 2, 'x') },
      { rowId: 'r3', cText: text(bytes / 2, 'x') },
    ]),
  ),
  data('viele unbekannte Mehrfachantworten', (file, bytes) => {
    if (file.data.person) file.data.person.pMulti = ['a', ...many(bytes, (i) => `z${i}`)];
  }),
  data('viele angekreuzte Antworten', (file, bytes) => {
    const known = many(bytes, (i) => ({ id: idOf(file, i, 'o'), label: 'O' }));
    anchor(file, 'pMulti').options?.push(...known);
    if (file.data.person) file.data.person.pMulti = ['a', ...known.map((option) => option.id)];
  }),
  data('viele Kalendertage', (file, bytes) => {
    const days = many(bytes, (i) => {
      const day = new Date(Date.UTC(1900, 0, 1) + i * 86_400_000).toISOString().slice(0, 10);
      return `${day}:${i % 2 === 0 ? 'u' : 'k'}`;
    });
    if (file.data.person) file.data.person.pKalender = days;
  }),
  data('kaputte Kalendertage', (file, bytes) => {
    if (file.data.person) file.data.person.pKalender = many(bytes, () => '2026-99-99:u:u');
  }),
  data('sehr lange Zahlen', (file, bytes) => {
    const digits = text(bytes / 8, '9');
    Object.assign(file.data.person ?? {}, {
      pZahl: digits,
      pGeld: `${digits}.99`,
      pIban: `DE${digits}`,
      pSteuer: digits,
      pSv: digits,
      pBetrieb: digits,
    });
    rows(file, [{ rowId: 'r2', cGeld: digits, cZahl: digits }]);
  }),
  data('sehr lange Daten', (file, bytes) => {
    const digits = text(bytes / 4, '9');
    Object.assign(file.data.person ?? {}, {
      pDatum: `${digits}-01-01`,
      pMonat: `${digits}-01`,
      pKalender: [`${digits}-01-01:u`],
    });
  }),
  data('Listen in jedem Feld', (file, bytes) => {
    const own = file.data.person ?? {};
    const each = bytes / Object.keys(own).length;
    for (const id of Object.keys(own)) own[id] = many(each, () => [['x', null]]);
  }),
  data('fremde Antworten', (file, bytes) => {
    const made = many(bytes, (i): [string, string] => [`z${file.count}x${i}`, 'x'.repeat(16)]);
    Object.assign(file.unknown, Object.fromEntries(made.map(([id]) => [id, 'x'])));
  }),
  data('viele Fassungen', (file, bytes) => {
    file.versions += Math.max(1, Math.floor(bytes / 2_600));
  }),
  data('viele Entwürfe', (file, bytes) => {
    file.drafts += Math.max(1, Math.floor(bytes / 45));
  }),
  data('viele Empfangsvermerke im Siegel', (file, bytes) => {
    file.received += Math.max(1, Math.floor(bytes / 400));
  }),
  data('viele Bestätigungen im Siegel', (file, bytes) => {
    file.acknowledgements += Math.max(1, Math.floor(bytes / 260));
  }),
  data('ein langer Systemvermerk', (file, bytes) => {
    const long = text(bytes / 12, 'x');
    file.typedName = long;
    file.note = { os: long, browser: long, timeZone: long, language: long };
  }),
  data('viele Punkte einer Unterschrift', (file, bytes) => {
    file.strokes = text(bytes / 2, '100,200 1,1 -1,-1;').slice(0, -1);
  }),
  data('viele Empfangsbelege', (file, bytes) => {
    file.receipts.push(...many(bytes, (i) => receipt(i)));
  }),
  data('Empfangsbelege mit langen Namen', (file, bytes) => {
    const long = text(bytes / 3, 'x');
    file.receipts.push(receipt(0, { station: long, fileName: long, appVersion: long }));
  }),
  data('ein Empfangsbeleg über viele Teile', (file, bytes) => {
    file.receipts.push(
      receipt(0, { parts: many(bytes, () => ({ role: 'person', contentHash: FILE })) }),
    );
  }),
  data('viele zusammengeführte Dateien', (file, bytes) => {
    file.merge.sources.push(
      ...many(bytes, (i) => ({
        fileSha256: FILE,
        questionnaireId: `${LINK_ID}${String(i).padStart(12, '0')}`,
      })),
    );
  }),
  data('viele Verknüpfungen', (file, bytes) => {
    file.merge.decisions.push(
      ...many(bytes, (i) => ({
        kind: 'link' as const,
        questionnaireIds: [i, i + 1].map((n) => `${LINK_ID}${String(n).padStart(12, '0')}`),
      })),
    );
  }),
  data('viele Fassungswahlen', (file, bytes) => {
    file.merge.decisions.push(
      ...many(bytes, () => ({
        kind: 'chooseVersion' as const,
        questionnaireId: QUESTIONNAIRE,
        role: 'person',
        contentHash: FILE,
      })),
    );
  }),
  data('Teile fremder Rollen', (file, bytes) => {
    file.strangers += Math.max(1, Math.floor(bytes / 60));
  }),
  data('viele zurückgestellte Fragen', (file, bytes) => {
    file.deferred.push(...many(bytes, (i) => `z${file.count}x${i}`));
  }),

  // --- The form ----------------------------------------------------------------------------
  form('viele freiwillige Fragen', (file, bytes) => {
    newFields(file, bytes, (id) => field(id, 'person', 'text'));
  }),
  form('viele offene Pflichtfragen', (file, bytes) => {
    newFields(file, bytes, (id) => field(id, 'person', 'text', { required: true }));
  }),
  form('viele beantwortete Fragen', (file, bytes) => {
    newFields(
      file,
      bytes,
      (id, i) => field(id, i % 2 === 0 ? 'person' : 'arbeitgeber', 'text'),
      () => 'x',
    );
  }),
  form('viele Bedingungen, die gelten', (file, bytes) => {
    newFields(file, bytes, (id, i) => field(id, 'person', 'text', { showIf: holding(i) }));
  }),
  form('viele Bedingungen, die nicht gelten', (file, bytes) => {
    newFields(
      file,
      bytes,
      (id, i) => field(id, 'person', 'text', { showIf: { not: holding(i) } }),
      (i) => (i % 3 === 0 ? 'x' : null),
    );
  }),
  form('Pflicht unter Bedingung', (file, bytes) => {
    newFields(file, bytes, (id, i) => field(id, 'person', 'text', { requiredIf: holding(i) }));
  }),
  form('eine Bedingung aus vielen Teilen', (file, bytes) => {
    newFields(file, 1, (id) =>
      field(id, 'person', 'text', { showIf: { all: many(bytes / 2, holding) } }),
    );
    newFields(
      { ...file, count: file.count + 1_000 },
      1,
      (id) =>
        field(id, 'person', 'text', {
          showIf: { any: many(bytes / 2, (i) => ({ not: holding(i) })) },
        }),
      () => 'x',
    );
  }),
  form('eine Kette von Bedingungen', (file, bytes) => {
    newFields(
      file,
      bytes,
      (id, i) =>
        field(id, 'person', 'boolean', {
          showIf: { field: i === 0 ? 'pJa' : idOf(file, i - 1), equals: true },
        }),
      () => true,
    );
  }),
  form('viele Antwortmöglichkeiten', (file, bytes) => {
    for (const id of ['pWahl', 'pMulti', 'agWahl', 'cWahl']) {
      anchor(file, id).options?.push(
        ...many(bytes / 4, (i) => ({ id: idOf(file, i, 'o'), label: 'O' })),
      );
    }
  }),
  form('Bedingung über viele Antworten', (file, bytes) => {
    const options = many(bytes / 3, (i) => ({ id: idOf(file, i, 'o'), label: 'O' }));
    anchor(file, 'pWahl').options?.push(...options);
    const ids = options.map((option) => option.id);
    newFields(file, bytes / 3, (id) =>
      field(id, 'person', 'text', { showIf: { field: 'pWahl', in: ['a', ...ids] } }),
    );
  }),
  form('Antworten mit eigener Bedingung', (file, bytes) => {
    const own = field(idOf(file, 0), 'person', 'multiChoice', {
      options: many(bytes, (i) => ({
        id: idOf(file, i, 'o'),
        label: 'O',
        showIf: i % 2 === 0 ? holding(i) : { not: holding(i) },
      })),
    });
    add(file, [own]);
  }),
  form('viele Spalten', (file, bytes) => {
    newColumns(file, bytes, (id) => field(id, 'person', 'text'));
  }),
  form('viele Spalten ohne Bedingung erfüllt', (file, bytes) => {
    newColumns(file, bytes, (id) =>
      field(id, 'person', 'text', { showIf: { field: 'cJa', equals: true } }),
    );
  }),
  form('viele Spalten mit amtlicher Liste', (file, bytes) => {
    newColumns(file, bytes, (id, i) =>
      i % 2 === 0
        ? field(id, 'person', 'choice', { optionsFrom: 'deuevStaaten2025' })
        : field(id, 'person', 'text', { suggestionsFrom: 'gkvKrankenkassen202610' }),
    );
  }),
  form('lange Hilfen an Spalten', (file, bytes) => {
    for (const id of ['cText', 'cJa']) anchor(file, id).help = text(bytes / 2, 'x');
  }),
  form('viele Kalenderspalten', (file, bytes) => {
    newColumns(file, bytes, (id) =>
      field(id, 'person', 'calendar', { options: marks(), monthFrom: 'pMonat' }),
    );
  }),
  form('viele Spalten vom Vormonat', (file, bytes) => {
    newColumns(file, bytes, (id) => field(id, 'person', 'text', { carryFrom: 'cText' }));
  }),
  form('Zeilen heißen nach vielen Spalten', (file, bytes) => {
    const made = newColumns(file, bytes, (id) => field(id, 'person', 'text'));
    table(file).rowTitle = [...(table(file).rowTitle ?? []), ...made.map((column) => column.id)];
  }),
  form('Zeilen heißen immer wieder nach derselben Spalte', (file, bytes) => {
    // The last text column: a search through the columns finds it last.
    const last = (table(file).columns ?? []).filter((column) => column.type === 'text').at(-1);
    table(file).rowTitle = many(bytes, () => last?.id ?? 'cText');
  }),
  form('viele Seiten einer Tabelle', (file, bytes) => {
    const made = newColumns(file, bytes / 2, (id) => field(id, 'person', 'text'));
    table(file).pages = made.map((column, i) => ({
      id: idOf(file, i, 'p'),
      question: 'Weiter?',
      columns: [column.id],
    }));
  }),
  form('lange Beschriftungen von Fragen', (file, bytes) => {
    for (const id of ['pText', 'agText', 'pTabelle', 'pMonat']) {
      anchor(file, id).label = text(bytes / 4, 'x');
    }
  }),
  form('lange Beschriftungen von Spalten', (file, bytes) => {
    for (const id of ['cText', 'cKalender']) anchor(file, id).label = text(bytes / 2, 'x');
  }),
  form('lange Beschriftungen von Rollen', (file, bytes) => {
    for (const role of file.form.roles) role.label = text(bytes / 5, 'x');
  }),
  form('lange Beschriftungen von Antworten', (file, bytes) => {
    for (const id of ['pWahl', 'pMulti', 'cWahl', 'pKalender', 'cKalender']) {
      const option = anchor(file, id).options?.[0];
      if (option) Object.assign(option, { label: `${option.label}${text(bytes / 5, 'x')}` });
    }
  }),
  form('lange Texte des Formulars', (file, bytes) => {
    const long = text(bytes / 8, 'x ');
    file.form.title = `Netz ${long}x`;
    file.form.recipient.label = `Kanzlei ${long}x`;
    file.form.legalNotes = [`${long}x`];
    file.form.limits = [`${long}x`];
    file.form.signatureBasis = `${long}x`;
    for (const role of file.form.roles.slice(0, 3)) role.confirmationText = `${long}x`;
  }),
  form('viele Hinweise des Formulars', (file, bytes) => {
    file.form.legalNotes = many(bytes / 2, () => 'x');
    file.form.limits = many(bytes / 2, () => 'x');
  }),
  form('viele Hinweistexte', (file, bytes) => {
    file.form.infoBlocks.push(
      ...many(bytes, (i) => ({
        id: idOf(file, i, 'h'),
        role: i % 2 === 0 ? 'person' : 'arbeitgeber',
        title: 'H',
        text: 'x',
        asOf: '2026-01-01',
        acknowledgement: 'read' as const,
      })),
    );
  }),
  form('viele Hinweistexte mit Bedingung', (file, bytes) => {
    file.form.infoBlocks.push(
      ...many(bytes, (i) => ({
        id: idOf(file, i, 'h'),
        role: 'person',
        title: 'H',
        text: 'x',
        asOf: '2026-01-01',
        acknowledgement: 'paperHandout' as const,
        because: 'x',
        showIf: i % 2 === 0 ? holding(i) : { not: holding(i) },
      })),
    );
  }),
  form('viele Abgleiche', (file, bytes) => {
    file.form.consistencyRules.push(
      ...many(bytes, () => ({
        kind: 'equal' as const,
        fields: ['pText', 'agText'] as [string, string],
        message: 'x',
      })),
    );
  }),
  form('viele Zuordnungsfelder', (file, bytes) => {
    file.form.matchKeys.push(
      ...many(bytes, () => ({ label: 'x', fields: { person: 'pText', arbeitgeber: 'agText' } })),
    );
  }),
  form('viele Prüfhinweise', (file, bytes) => {
    file.form.checkHints = [
      ...(file.form.checkHints ?? []),
      ...many(bytes, (i) => ({
        id: idOf(file, i, 'p'),
        when: holding(i),
        message: 'x',
        showWhileFilling: true,
      })),
    ];
  }),
  form('viele Prüfhinweise mit Rechnung', (file, bytes) => {
    file.form.checkHints = [
      ...(file.form.checkHints ?? []),
      ...many(bytes, (i) => ({
        id: idOf(file, i, 'p'),
        test: testAt(i),
        message: 'x',
        showWhileFilling: true,
      })),
    ];
  }),
  form('viele Ausschlüsse', (file, bytes) => {
    file.form.exclusions = many(bytes, (i) => ({
      id: idOf(file, i, 'a'),
      ...(i % 2 === 0 ? { when: holding(i) } : { test: tableTestAt(i) }),
      message: 'x',
    }));
  }),
  form('viele Regeln eines Vorschlags', (file, bytes) => {
    const rule = (i: number): DerivationRule => ({
      value: '1',
      reason: 'x',
      ...(i % 2 === 0 ? { when: { not: holding(i) } } : { test: tableTestAt(i) }),
    });
    file.form.derivations = [
      ...(file.form.derivations ?? []),
      { id: idOf(file, 0, 'v'), label: 'V', rules: many(bytes, rule) },
    ];
  }),
  form('viele Vorschläge', (file, bytes) => {
    const single = many(bytes / 2, (i) => ({
      id: idOf(file, i, 'v'),
      label: 'V',
      rules: [{ value: '1', reason: 'x', when: holding(i) }],
    }));
    const joined = many(bytes / 2, (i) => ({
      id: idOf(file, i, 'w'),
      label: 'W',
      parts: single.slice(0, 40).map((d) => d.id),
    }));
    if (single.length < 2) return;
    file.form.derivations = [...(file.form.derivations ?? []), ...single, ...joined];
  }),
  form('viele häufige Fälle', (file, bytes) => {
    file.form.derivations ??= [
      { id: 'vorschlag', label: 'V', rules: [{ value: '1', reason: 'x', when: holding(0) }] },
    ];
    const cases = (part: number) =>
      many(bytes / 2, (i) => ({
        id: idOf(file, i, part === 0 ? 'g' : 'e'),
        label: 'x',
        ...(i % 2 === 0 ? { when: { not: holding(i) } } : { test: tableTestAt(i) }),
      }));
    file.form.commonCases = { cases: cases(0), except: cases(1) };
  }),
  form('viele übernommene Antworten', (file, bytes) => {
    const long = file.data.arbeitgeber?.agText ?? 'x';
    newFields(
      file,
      bytes,
      (id, i) =>
        field(id, 'person', 'text', {
          fromRole: {
            role: 'arbeitgeber',
            field: 'agText',
            ...(i % 2 === 0 ? { changeable: true } : {}),
          },
        }),
      // The first two hold the same answer, the others another one.
      (i) => (i < 2 ? long : 'y'),
    );
  }),
  form('übernommene Antworten mit Übersetzung', (file, bytes) => {
    newFields(
      file,
      bytes,
      (id) =>
        field(id, 'person', 'choice', {
          options: options(),
          fromRole: { role: 'arbeitgeber', field: 'agWahl', map: { a: 'b', b: 'a' } },
        }),
      () => 'a',
    );
  }),
  form('viele Platzhalter in einer Frage', (file, bytes) => {
    const asked = field(idOf(file, 0), 'person', 'text', {
      question: text(bytes / 3, '{pText}'),
      help: text(bytes / 3, ' {pTabelle}'),
      suggestedText: text(bytes / 3, '{pText}'),
    });
    add(file, [asked]);
  }),
  form('viele Fragen mit Platzhalter', (file, bytes) => {
    newFields(file, bytes, (id) =>
      field(id, 'person', 'text', { question: '{pText} {pNotiz}?', suggestedText: '{pText}' }),
    );
  }),
  form('viele Schnellantworten', (file, bytes) => {
    const asked = field(idOf(file, 0), 'person', 'text', {
      quickAnswers: many(bytes, () => ({ label: 'x', value: 'x' })),
    });
    add(file, [asked]);
  }),
  form('viele Stammdaten', (file, bytes) => {
    newFields(
      file,
      bytes,
      (id) => field(id, 'arbeitgeber', 'text', { masterData: id }),
      () => 'x',
    );
  }),
  // As many as a link holds; the one that opens this form may name any question of the station.
  form('viele Fragen, die der Link einzeln vorbelegt', (file, bytes) => {
    const made = newFields(file, bytes, (id) => field(id, 'arbeitgeber', 'text'));
    for (const { id } of made.slice(0, 200)) file.master[fieldKey(id)] = 'x';
    file.open = 'arbeitgeber';
  }),
  form('Stammdaten je Fall', (file, bytes) => {
    const own = field(idOf(file, 0), 'person', 'choice', {
      options: options(),
      masterDataCases: many(bytes, (i) => ({
        key: idOf(file, i, 'k'),
        label: 'x',
        when: i % 2 === 0 ? { not: holding(i) } : holding(i),
      })),
    });
    add(file, [own]);
  }),
  form('viele Abschnitte', (file, bytes) => {
    file.form.sections.push(
      ...many(bytes, (i) => ({
        id: idOf(file, i, 'q'),
        title: 'A',
        fields: [field(idOf(file, i), 'person', 'text')],
      })),
    );
  }),
  form('Reihenfolge vieler Daten', (file, bytes) => {
    newFields(
      file,
      bytes,
      (id) => field(id, 'person', 'date', { notBefore: 'pDatum' }),
      // Every other one on the wrong side of it.
      (i) => (i % 2 === 0 ? '1980-01-01' : '2026-11-02'),
    );
  }),
  form('viele Felder mit amtlicher Liste', (file, bytes) => {
    newFields(
      file,
      bytes,
      (id, i) =>
        i % 2 === 0
          ? field(id, 'person', 'choice', { optionsFrom: 'deuevStaaten2025' })
          : field(id, 'person', 'text', { suggestionsFrom: 'gkvKrankenkassen202610' }),
      () => 'Atlantis',
    );
  }),
  form('Vorschläge aus früheren Antworten', (file, bytes) => {
    newColumns(file, bytes / 2, (id) => field(id, 'person', 'text', { suggestionsFrom: 'pNotiz' }));
    newFields(file, bytes / 2, (id) =>
      field(id, 'person', 'text', { suggestionsFrom: 'pTabelle' }),
    );
    table(file).rowTitle ??= ['cText'];
  }),
  form('viele Tabellen', (file, bytes) => {
    // As many rows as a table takes; more are refused (`viele leere Tabellenzeilen`).
    const filled = Array.from({ length: 30 }, () => ({}));
    newFields(
      file,
      bytes,
      (id) =>
        field(id, 'person', 'repeatGroup', {
          columns: [field(`${id}c`, 'person', 'text', { label: text(500, 'x') })],
        }),
      () => filled,
    );
  }),
  form('viele Kalender', (file, bytes) => {
    newFields(
      file,
      bytes,
      (id) => field(id, 'person', 'calendar', { options: marks(), monthFrom: 'pMonat' }),
      () => ['2026-10-05:u', '2026-10-06:k'],
    );
  }),
  form('viele Texte der Kanzlei', (file, bytes) => {
    newFields(
      file,
      bytes,
      (id) => field(id, 'kanzlei', 'text', { multiline: true }),
      () => 'y',
    );
  }),
  form('viele Rollen', (file) => {
    // The limit is 20 roles; every pair of the unconditional ones is linked.
    const more = Array.from({ length: 15 }, (_, i) => `r${i}`);
    file.form.roles.push(
      ...more.map((id): RoleDefinition => ({
        id,
        label: id,
        stationHeading: id,
        confirmationText: 'x',
        signature: 'optional',
      })),
    );
    const linked = ['arbeitgeber', 'person', ...more];
    file.form.partLinks = linked.flatMap((a, i) =>
      linked.slice(i + 1).map((b): [string, string] => [a, b]),
    );
    for (const id of more) file.data[id] ??= {};
  }),
];

export const DATA_AXES = AXES.filter((axis) => axis.kind === 'data');
export const FORM_AXES = AXES.filter((axis) => axis.kind === 'form');

export function axis(name: string): Axis {
  const found = AXES.find((a) => a.name === name);
  if (!found) throw new Error(`no axis "${name}"`);
  return found;
}

/**
 * The skeleton with the axes grown one after the other, `bytes` each or as many as given for the
 * axis; the answers come first.
 */
export function crafted(axes: readonly Axis[], bytes: number | ((axis: Axis) => number)): Crafted {
  const file = emptyCrafted();
  const inOrder = [...axes].sort((a, b) => a.kind.localeCompare(b.kind));
  for (const [i, one] of inOrder.entries()) {
    file.count = i + 1;
    one.grow(file, typeof bytes === 'number' ? bytes : bytes(one));
  }
  return file;
}

const nonce = (seed: string) => sha256Hex(seed).slice(0, 32);

export interface Built {
  form: RegisteredForm;
  /** Every part sealed. */
  sealed: Questionnaire;
  /** The same questionnaire with another newest version of the person: a conflict to compare. */
  twin: Questionnaire;
  /** Another questionnaire of the same person, so the match keys propose a link. */
  other: Questionnaire;
  /** The part of `Crafted.open` still open. */
  draft: Questionnaire;
}

/** Seals the file as the app would: every hash fits, so it is refused nowhere for a wrong one. */
export function build(file: Crafted): Built {
  return seal({ definition: file.form, definitionHash: definitionHash(file.form) }, file);
}

export function seal(registered: RegisteredForm, file: Crafted): Built {
  const { definition } = registered;
  const reference = {
    id: definition.id,
    version: definition.version,
    definitionHash: registered.definitionHash,
  };
  /** `variant`: the person's newest version differs; `open`: one part is a draft. */
  const questionnaire = (id: string, variant: string, open: boolean): Questionnaire => {
    const parts: Record<string, Part[]> = {};
    let hour = 0;
    const newest: ReceivedPart[] = [];
    for (const role of definition.roles) {
      const own = file.data[role.id];
      if (own === undefined) continue;
      hour += 1;
      const at = `2026-11-02T${String(hour).padStart(2, '0')}:00:00.000`;
      const systemNote = {
        ...note(`${at}+00:00`, `${at}Z`),
        ...(role.id === 'person' ? file.note : {}),
      };
      const visible = sealableData(definition, role.id, own);
      const last = role.id === 'person' ? variant : '';
      const signed = role.signature !== 'none';
      const versionsHere = ['person', 'arbeitgeber'].includes(role.id) ? file.versions : 0;
      const versions: Part[] = [];
      let supersedes: string | undefined;
      const repeated = <T>(items: T[], more: number): T[] => {
        const [first] = items;
        return first === undefined
          ? items
          : [...items, ...Array.from({ length: more }, () => first)];
      };
      const acknowledgements = repeated(
        definition.infoBlocks
          .filter((block) => block.role === role.id)
          .map((block) => ({
            infoBlockId: block.id,
            kind: block.acknowledgement,
            textHash: noticeHash(block),
          })),
        0,
      );
      for (let version = 1; version <= versionsHere + 1; version += 1) {
        const current = version === versionsHere + 1;
        const answers: Data = current
          ? { ...visible, ...(role.id === 'person' ? file.unknown : {}) }
          : version === versionsHere
            ? { ...visible, ...(role.id === 'person' ? { pText: 'früher' } : {}) }
            : {};
        if (current && last !== '') answers.pWahl = 'b';
        const strokes = signed && role.id !== 'person' ? STROKES : file.strokes;
        const typed = role.id === 'person' && version % 2 === 0;
        const own16 = nonce(`${id}/${role.id}/${version}/${current ? last : ''}`);
        const payload: SealPayload = {
          schema: 'fragebogen.siegel/1',
          canon: 1,
          questionnaireId: id,
          form: reference,
          role: role.id,
          version,
          ...(supersedes === undefined ? {} : { supersedes }),
          fieldHashes: fieldHashesOf(own16, answers),
          confirmationText: current ? role.confirmationText : 'x',
          acknowledgements: current
            ? role.id === 'person' && file.acknowledgements > 0
              ? [
                  ...acknowledgements,
                  ...Array.from({ length: file.acknowledgements }, () => ({
                    infoBlockId: 'fremd',
                    kind: 'read' as const,
                    textHash: FILE,
                  })),
                ]
              : acknowledgements
            : [],
          ...(signed
            ? {
                signature: typed
                  ? { method: 'typed' as const, typedName: file.typedName }
                  : { method: 'drawn' as const, strokesHash: strokesHashOf(strokes) },
              }
            : {}),
          systemNote: current ? systemNote : note(`${at}+00:00`, `${at}Z`),
          receivedParts:
            current && role.id === 'person' ? repeated(newest, file.received) : [...newest],
          nonce: own16,
        };
        const contentHash = contentHashOf(payload);
        versions.push({
          role: role.id,
          status: signed ? 'signed' : 'sealed',
          data: answers,
          ...(signed && !typed ? { signatureStrokes: strokes } : {}),
          seal: { payload, contentHash },
        });
        supersedes = contentHash;
      }
      if (role.id === 'person' && file.drafts > 0) {
        versions.unshift(
          ...Array.from({ length: file.drafts }, (): Part => ({
            role: 'person',
            status: 'draft',
            data: {},
          })),
        );
      }
      if (role.id === file.open && open) {
        const answers = { ...own, ...(role.id === 'person' ? file.unknown : {}) };
        versions.splice(-1, 1, {
          role: role.id,
          status: 'draft',
          data: answers,
          ...(file.deferred.length === 0 ? {} : { deferred: file.deferred }),
          ...((answers.pKopie ?? null) === null
            ? {}
            : { preset: { pKopie: 'otherRole' as const } }),
        });
      } else if (supersedes !== undefined) {
        newest.push({
          role: role.id,
          contentHash: supersedes,
          receivedAtLocal: `${at.slice(0, -6)}30.000+00:00`,
          receivedAtUtc: `${at.slice(0, -6)}30.000Z`,
          source: 'same-device',
        });
      }
      parts[role.id] = versions;
    }
    for (let i = 0; i < file.strangers; i += 1) {
      parts[`fremd${i}`] = [{ role: `fremd${i}`, status: 'draft', data: {} }];
    }
    const merged = file.merge.sources.length + file.merge.decisions.length > 0;
    const result: Questionnaire = {
      format: 'fragebogen',
      formatVersion: 1,
      questionnaireId: id,
      form: reference,
      parts,
      receipts: file.receipts,
      ...(merged
        ? {
            mergeRecord: {
              sources:
                file.merge.sources.length > 0
                  ? file.merge.sources
                  : [{ fileSha256: FILE, questionnaireId: id }],
              decisions: file.merge.decisions,
            },
          }
        : {}),
    };
    return merged ? { ...result, mergeHash: mergeHashOf(result) } : result;
  };
  return {
    form: registered,
    sealed: questionnaire(QUESTIONNAIRE, '', false),
    twin: questionnaire(QUESTIONNAIRE, 'twin', false),
    other: questionnaire(OTHER_QUESTIONNAIRE, '', false),
    draft: questionnaire(QUESTIONNAIRE, '', true),
  };
}
