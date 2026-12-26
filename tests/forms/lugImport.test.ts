// Import file for a payroll program and the Erfassungsblatt (Tobias 2026-10-30), with a fictitious
// mapping — the real DATEV mapping stays out of the public repo. Fictitious data.
import { join } from 'node:path';
import mappingsRaw from '../fixtures/export/beispiel.json';
import { encodeWindows1252 } from '../../src/logic/windows1252';
import {
  checkExportMapping,
  inputProblem,
  mappingFor,
  parseExportMappings,
  subFields,
  type EmployeeMode,
  type ExportMapping,
  type ExportValue,
} from '../../src/logic/exportMapping';
import {
  answersBeside,
  buildLugImport,
  employeeQuestion,
  inputsInUse,
  inputText,
  neededInputs,
  NOT_WRITTEN,
  type LugImport,
} from '../../src/logic/lugImport';
import type { Questionnaire } from '../../src/logic/model';
import { startsWithNamePart } from '../../src/logic/options';
import { createQuestionnaire, setValue, startPart } from '../../src/logic/questionnaire';
import type { RegisteredForm } from '../../src/logic/formRegistry';
import { FORMS_DIR, newestPublished, readJson, registeredFrom } from '../support/formFiles';
import { ok, QUESTIONNAIRE_ID } from '../support/sample';

const form = registeredFrom(readJson(join(FORMS_DIR, 'personalfragebogen', '1.0.0.json')));
const { definition } = form;

function mapping(): ExportMapping {
  const parsed = parseExportMappings(structuredClone(mappingsRaw));
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  const first = parsed.mappings[0];
  if (!first) throw new Error('no mapping');
  return first;
}

type Answers = Record<string, unknown>;
function filled(role: string, values: Answers, base: Questionnaire): Questionnaire {
  let q = ok(startPart(base, form, role));
  for (const [id, raw] of Object.entries(values)) q = ok(setValue(q, form, role, id, raw));
  return q;
}

const PERSON: Answers = {
  familienname: 'Musterfrau',
  vorname: 'Erika',
  geburtsdatum: '17.05.1990',
  geschlecht: 'weiblich',
  deutscheStaatsangehoerigkeit: true,
  anschriftAusland: true,
  anschriftStaat: 'Österreich',
  wohnort: 'Wien',
  zahlungsweg: 'ueberweisung',
  iban: 'DE89 3704 0044 0532 0130 00',
  weitereBeschaeftigung: false,
  krankenversicherung: 'gesetzlich',
  krankenkasse: 'Muster-BKK',
};
const EMPLOYER: Answers = {
  agPersonalnummer: '42',
  agBeschaeftigungsbeginn: '02.11.2026',
  agEntgeltArt: 'monatsentgelt',
  agMonatsentgelt: '2.500,00',
  agBeschaeftigungsart: 'svpflichtig',
  agTaetigkeit: 'Verkauf; Kasse',
};

const withoutKey = (answers: Answers, key: string): Answers =>
  Object.fromEntries(Object.entries(answers).filter(([k]) => k !== key));

function questionnaire(person: Answers = PERSON, employer: Answers = EMPLOYER): Questionnaire {
  const base = createQuestionnaire(QUESTIONNAIRE_ID, form);
  return filled('arbeitgeber', employer, filled('person', person, base));
}

describe('export mapping', () => {
  it('decodes the example and fits the Personalfragebogen', () => {
    expect(checkExportMapping(mapping(), definition)).toEqual([]);
  });

  /** Messages of the example mapping with its first field replaced. */
  const messagesWith = (field: Record<string, unknown>): string[] => {
    const raw = structuredClone(mappingsRaw) as unknown as Record<string, unknown>[];
    const record = (raw[0]?.records as Record<string, unknown>[])[0] as Record<string, unknown>;
    (record.fields as Record<string, unknown>[])[0] = field;
    const parsed = parseExportMappings(raw);
    return parsed.ok ? [] : parsed.issues.map((i) => i.message);
  };
  const ONE_SOURCE = 'needs exactly one of field, derivation, const, blank, input, first, sum';
  const SLICE = 'expected [start, end) with start < end';

  it('refuses unknown keys and another version', () => {
    const values = [{ field: 'familienname' }];
    expect(messagesWith({ name: 'X', values })).toEqual([]);
    expect(messagesWith({ name: 'X', values, extra: true })).toEqual(['unknown property']);
    expect(parseExportMappings([{ ...mappingsRaw[0], version: 2 }]).ok).toBe(false);
  });

  it.each<[string, Record<string, unknown>, string]>([
    ['a second source', { field: 'familienname', const: 'zwei' }, ONE_SOURCE],
    ['a missing source', { optional: true }, ONE_SOURCE],
    ['a slice that ends before it starts', { field: 'familienname', slice: [4, 0] }, SLICE],
    ['an empty slice', { field: 'familienname', slice: [4, 4] }, SLICE],
    ['a slice without an end', { field: 'familienname', slice: [4] }, 'needs at least 2 item(s)'],
    ['a slice of three numbers', { field: 'familienname', slice: [0, 4, 8] }, SLICE],
  ])('refuses %s', (_name, value, message) => {
    expect(messagesWith({ name: 'X', values: [value] })).toContain(message);
  });

  it('checks fields, proposals, list codes and the number of sub-fields against the form', () => {
    const broken: ExportMapping = {
      ...mapping(),
      records: [
        {
          mask: 'X',
          fields: [
            { name: 'A', values: [{ field: 'gibtsNicht' }] },
            { name: 'B', values: [{ derivation: 'gibtsNicht' }] },
            { name: 'C', values: [{ field: 'wohnort', code: 'schluessel' }] },
            { name: 'D(x;y)', values: [{ field: 'wohnort' }] },
            { name: 'E', values: [{ field: 'weitereJobs' }] },
          ],
        },
      ],
    };
    const messages = checkExportMapping(broken, definition).map((i) => i.message);
    expect(messages).toEqual([
      'unknown field "gibtsNicht"',
      'unknown derivation "gibtsNicht"',
      '"wohnort" has no list code "schluessel"',
      '"D(x;y)" has 2 sub-field(s), 1 value(s) given',
      '"weitereJobs" is a table',
    ]);
  });

  // Audit 2026-12-23 (finding 9): a date without format went into the file as 2026-11-02.
  it('wants a date written as date or month', () => {
    const withDate = structuredClone(definition) as typeof definition;
    withDate.derivations = [
      ...(withDate.derivations ?? []),
      {
        id: 'eintritt',
        label: 'Eintritt',
        rules: [{ valueFrom: 'agBeschaeftigungsbeginn', reason: 'Beginn' }],
      },
    ];
    const values: ExportValue[] = [
      { field: 'geburtsdatum' },
      { derivation: 'eintritt' },
      {
        first: [
          { field: 'familienname', when: { field: 'vorname', answered: true } },
          { field: 'geburtsdatum' },
        ],
      },
      { field: 'geburtsdatum', format: 'date' },
      { field: 'agBeschaeftigungsbeginn', format: 'month' },
      { derivation: 'eintritt', format: 'date' },
      { first: [{ field: 'geburtsdatum' }], format: 'date' },
      { first: [{ field: 'geburtsdatum', format: 'date' }] },
      { field: 'geburtsdatum', slice: [0, 4] },
      { field: 'familienname' },
    ];
    const broken: ExportMapping = {
      ...mapping(),
      employee: { ...mapping().employee, start: { field: 'agBeschaeftigungsbeginn' } },
      records: [
        { mask: 'X', fields: values.map((value, i) => ({ name: `F${i}`, values: [value] })) },
      ],
    };
    const issues = checkExportMapping(broken, withDate);
    expect(issues).toEqual(
      ['$.employee.start', ...[0, 1, 2].map((i) => `$.records[0].fields[${i}].values[0]`)].map(
        (path) => ({ path, message: 'a date needs format "date" (or "month")' }),
      ),
    );
  });

  // Audit 2026-12-23 (cycle 3, finding 4): a month field went into the file as 2026-11, too.
  it('wants a month written as date or month', () => {
    expect(
      definition.sections.flatMap((s) => s.fields).find((f) => f.id === 'brancheSeit')?.type,
    ).toBe('month');
    const withMonth = structuredClone(definition) as typeof definition;
    withMonth.derivations = [
      ...(withMonth.derivations ?? []),
      { id: 'seit', label: 'Seit', rules: [{ valueFrom: 'brancheSeit', reason: 'Seit' }] },
    ];
    const values: ExportValue[] = [
      { field: 'brancheSeit' },
      { derivation: 'seit' },
      { first: [{ field: 'brancheSeit' }] },
      { field: 'brancheSeit', format: 'month' },
      { derivation: 'seit', format: 'month' },
      { field: 'brancheSeit', slice: [0, 4] },
    ];
    const broken: ExportMapping = {
      ...mapping(),
      records: [
        { mask: 'X', fields: values.map((value, i) => ({ name: `F${i}`, values: [value] })) },
      ],
    };
    expect(checkExportMapping(broken, withMonth)).toEqual(
      [0, 1, 2].map((i) => ({
        path: `$.records[0].fields[${i}].values[0]`,
        message: 'a date needs format "date" (or "month")',
      })),
    );
  });

  it('checks inputs: references, the fields they show and their conditions', () => {
    const base = mapping();
    const broken: ExportMapping = {
      ...base,
      inputs: [
        ...(base.inputs ?? []),
        {
          id: 'extra',
          label: 'X',
          digits: [1, 2],
          context: ['gibtsNicht'],
          when: { field: 'auchNicht', equals: 'a' },
        },
        // Prefilled from another input: could go round in circles.
        { id: 'loop', label: 'L', digits: [1, 1], defaultFrom: { input: 'extra' } },
      ],
      records: [{ mask: 'X', fields: [{ name: 'A', values: [{ input: 'unbekannt' }] }] }],
    };
    expect(checkExportMapping(broken, definition).map((i) => i.message)).toEqual([
      'unknown field "auchNicht"',
      'unknown field "gibtsNicht"',
      'cannot come from an input',
      'unknown input "unbekannt"',
    ]);
  });

  it('refuses inputs without a kind, a default that does not fit, twice the same id, deep nesting', () => {
    const raw = structuredClone(mappingsRaw) as unknown as Record<string, unknown>[];
    const first = raw[0] as Record<string, unknown>;
    first.inputs = [
      { id: 'a', label: 'A' },
      { id: 'b', label: 'B', digits: [8, 8], default: '123' },
      { id: 'b', label: 'B2', digits: [1, 1] },
    ];
    const record = (first.records as Record<string, unknown>[])[0] as Record<string, unknown>;
    (record.fields as Record<string, unknown>[])[0] = {
      name: 'X',
      values: [{ first: [{ first: [{ first: [{ const: 'x' }] }] }] }],
    };
    const parsed = parseExportMappings(raw);
    const messages = parsed.ok ? [] : parsed.issues.map((i) => i.message);
    expect(messages).toEqual(
      expect.arrayContaining([
        'needs digits or options',
        'does not fit digits or options',
        'input ids must be unique',
        'nested too deeply',
      ]),
    );
  });

  it('is meant for one form version only when it names one', () => {
    const base = mapping();
    expect(mappingFor(base, definition)).toBe(true);
    const other = { ...base, formVersion: '9.9.9' };
    expect(mappingFor(other, definition)).toBe(false);
    expect(checkExportMapping(other, definition).map((i) => i.path)).toContain('$.form');
    expect(mappingFor({ ...base, formVersion: definition.version }, definition)).toBe(true);
  });

  it('names the Kanzlei input problems in German', () => {
    expect(inputProblem({ id: 'a', label: 'A', digits: [8, 8] }, '1234')).toBe('genau 8 Ziffern');
    expect(inputProblem({ id: 'a', label: 'A', digits: [1, 4] }, '12a')).toBe('1 bis 4 Ziffern');
    expect(inputProblem({ id: 'a', label: 'A', digits: [1, 4] }, '2000')).toBeUndefined();
    const list = { id: 'a', label: 'A', options: [{ value: 'ib', label: 'Baden' }] };
    expect(inputProblem(list, 'ib')).toBeUndefined();
    expect(inputProblem(list, 'xx')).toBe('bitte aus der Liste wählen');
    // With digits the list only suggests: a number missing from it is accepted.
    const kasse = { ...list, digits: [8, 8] as [number, number] };
    expect(inputProblem(kasse, '12345678')).toBeUndefined();
    expect(inputProblem(kasse, 'ib')).toBe('genau 8 Ziffern');
  });

  it('splits combination fields into their sub-fields, nested ones too', () => {
    expect(subFields('Land(Kennzeichen;Name)')).toEqual(['Kennzeichen', 'Name']);
    expect(subFields('T(Gueltig_ab;A(B;C);D)')).toEqual(['Gueltig_ab', 'B', 'C', 'D']);
    expect(subFields('Ort')).toEqual(['Ort']);
  });
});

describe('import file', () => {
  const result = buildLugImport(questionnaire(), definition, mapping(), {
    mandantennummer: '123',
    mode: 'neu',
  });
  const lines = (result.text ?? '').split('\r\n');

  it('writes the header, the record descriptions and the client', () => {
    expect(result.blocking).toEqual([]);
    expect(lines.slice(0, 3)).toEqual(['[Allgemein]', 'Ziel=LuG', 'VersionImportDatei=1.0']);
    expect(lines).toContain('Datumsformat=TT.MM.JJJJ');
    expect(lines).toContain(
      '1000;Beispiel|Personal|Name;Nachname;Vorname;Land(Kennzeichen;Name);Ort',
    );
    expect(lines).toContain('[Mandant]');
    expect(lines).toContain('12;123');
  });

  it('creates the employee in a section of its own, then selects it and writes the records', () => {
    const first = lines.indexOf('[Mitarbeiter]');
    expect(lines[first + 1]).toBe('13;42;Musterfrau;Erika;02.11.2026;11/2026');
    expect(lines).toContain('14;42');
    expect(lines.lastIndexOf('[Mitarbeiter]')).toBeGreaterThan(first);
    expect(result.employee).toEqual({
      number: '42',
      source: 'form',
      name: 'Musterfrau',
      firstName: 'Erika',
      start: '02.11.2026',
    });
  });

  it('formats dates, months, decimals, codes, mapped choices and proposals', () => {
    expect(lines).toContain('1000;Musterfrau;Erika;A;Österreich;Wien');
    expect(lines).toContain('1001;17.05.1990;w;000;');
    expect(lines).toContain('1002;11/2026;1;1;1;1');
    expect(lines).toContain('1003;DE89370400440532013000;SEPA');
    expect(lines).toContain('1004;2500,00;"Verkauf; Kasse"');
  });

  // Regression 2026-11-01: a free entry used to give an empty code silently, so a `first` with a
  // fallback (German nationality "000") would have exported the wrong state.
  it('names a free entry where a list code is needed and never falls back past it', () => {
    const other = (nationality: string) =>
      buildLugImport(
        questionnaire({
          ...PERSON,
          deutscheStaatsangehoerigkeit: false,
          andereStaatsangehoerigkeit: nationality,
        }),
        definition,
        mapping(),
        { mandantennummer: '123', mode: 'neu' },
      );
    const free = other('sowjetisch');
    expect(free.problems.join(' ')).toContain(
      '„sowjetisch“ steht nicht in der Liste – bitte von Hand eintragen',
    );
    expect(free.text ?? '').not.toContain(';w;000');
    expect((other('türkisch').text ?? '').split('\r\n')).toContain('1001;17.05.1990;w;163;');
  });

  // Regression (audit 2026-12-23, cycle 7): an input not yet entered further down the list used to
  // win over the free entry before it — under `optional` the free entry then vanished silently.
  // Cycle 8: the same under `optional` with the input first — an optional value never asks for it.
  it.each([
    { optional: false, inputFirst: false },
    { optional: true, inputFirst: false },
    { optional: true, inputFirst: true },
  ])(
    'names a free entry although an input of `first` is not entered (%o)',
    ({ optional, inputFirst }) => {
      const raw = structuredClone(mappingsRaw) as unknown as Record<string, unknown>[];
      const fields = (raw[0]?.records as { fields: { name: string; values: unknown[] }[] }[])
        .flatMap((record) => record.fields)
        .filter((field) => field.name === 'Nationalitaet(Schluessel;Zusatz)');
      expect(fields).toHaveLength(1);
      (fields[0] as { values: unknown[] }).values[0] = {
        first: inputFirst
          ? [{ input: 'lohnart' }, { field: 'andereStaatsangehoerigkeit', code: 'schluessel' }]
          : [{ field: 'andereStaatsangehoerigkeit', code: 'schluessel' }, { input: 'lohnart' }],
        ...(optional ? { optional: true } : {}),
      };
      const parsed = parseExportMappings(raw);
      if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
      const result = buildLugImport(
        questionnaire({
          ...PERSON,
          deutscheStaatsangehoerigkeit: false,
          andereStaatsangehoerigkeit: 'sowjetisch',
        }),
        definition,
        parsed.mappings[0] as ExportMapping,
        { mandantennummer: '123', mode: 'neu' },
      );
      expect(result.problems.join(' ')).toContain(
        '„sowjetisch“ steht nicht in der Liste – bitte von Hand eintragen',
      );
    },
  );

  it('takes a value only while its condition holds, else the next source of `first`', () => {
    const withStart = (start: unknown): ExportMapping => {
      const raw = structuredClone(mappingsRaw) as unknown as Record<string, unknown>[];
      const employee = (raw[0] as Record<string, unknown>).employee as Record<string, unknown>;
      employee.start = start;
      const parsed = parseExportMappings(raw);
      if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
      return parsed.mappings[0] as ExportMapping;
    };
    const conditional = withStart({
      first: [
        { const: '01.03.2019', when: { field: 'agPersonalnummer', answered: true } },
        { field: 'agBeschaeftigungsbeginn', format: 'date' },
      ],
    });
    expect(checkExportMapping(conditional, definition)).toEqual([]);
    const startOf = (employer: Answers) =>
      buildLugImport(questionnaire(PERSON, employer), definition, conditional, {
        mandantennummer: '10001',
        mode: 'vorhanden',
      }).employee.start;
    expect(startOf(EMPLOYER)).toBe('01.03.2019');
    expect(startOf(withoutKey(EMPLOYER, 'agPersonalnummer'))).toBe('02.11.2026');

    const unknown = withStart({ const: 'x', when: { field: 'gibtsNicht', equals: 'a' } });
    expect(checkExportMapping(unknown, definition).map((i) => i.message)).toEqual([
      'unknown field "gibtsNicht"',
    ]);
    const bad = structuredClone(mappingsRaw) as unknown as Record<string, unknown>[];
    ((bad[0] as Record<string, unknown>).employee as Record<string, unknown>).start = {
      const: 'x',
      when: { field: 'agEntgeltArt', gleich: 'a' },
    };
    expect(parseExportMappings(bad).ok).toBe(false);
  });

  it('leaves out records whose condition does not hold', () => {
    expect(result.text).not.toContain('Beispiel|Minijob');
  });

  it('lists every mapped value in the Erfassungsblatt, in the order of the masks', () => {
    expect(result.sheet.map((row) => row.mask)[0]).toBe('Beispiel|Personal|Name');
    expect(result.sheet).toContainEqual({
      mask: 'Beispiel|SV|Gruppen',
      field: 'Beitragsgruppen › KV',
      value: '1',
    });
    expect(result.sheet).toContainEqual({
      mask: 'Beispiel|Personal|Name',
      field: 'Land › Kennzeichen',
      value: 'A',
    });
  });

  it('names a value without a mapping and leaves the field out', () => {
    const bar = buildLugImport(
      questionnaire(withoutKey({ ...PERSON, zahlungsweg: 'bar' }, 'iban')),
      definition,
      mapping(),
      { mandantennummer: '123', mode: 'neu' },
    );
    // The answer is named as the person read it, not by its stored id.
    expect(bar.problems.join(' ')).toContain('für „bar (so vereinbart)“ gibt es keine Zuordnung');
    expect(bar.text).not.toContain(';SEPA');
  });

  // Audit 2026-12-24: a crafted answer named like a member of Object.prototype found that member in
  // `map` and `notes`, and the hand-over crashed the Kanzlei station.
  it.each(['constructor', 'toString', '__proto__'])(
    'has no mapping for the answer %j',
    (crafted) => {
      const q = structuredClone(questionnaire());
      const person = q.parts.person?.[0];
      if (!person) throw new Error('no person part');
      person.data = { ...person.data, geschlecht: crafted };
      const build = (m: ExportMapping) =>
        buildLugImport(q, definition, m, { mandantennummer: '123', mode: 'neu' });
      expect(build(mapping()).problems.join(' ')).toContain(
        `für „${crafted}“ gibt es keine Zuordnung`,
      );
      const noted: ExportMapping = {
        ...mapping(),
        records: [
          {
            mask: 'X',
            fields: [
              { name: 'A', values: [{ field: 'geschlecht', notes: { weiblich: 'prüfen' } }] },
            ],
          },
        ],
      };
      expect(build(noted).sheet).toEqual([{ mask: 'X', field: 'A', value: crafted }]);
      expect(build(noted).notes).toEqual([]);
    },
  );

  it('names an open proposal and leaves the whole combination field out', () => {
    const q = filled('arbeitgeber', EMPLOYER, createQuestionnaire(QUESTIONNAIRE_ID, form));
    const open = buildLugImport(q, definition, mapping(), {
      mandantennummer: '123',
      mitarbeiternummer: '7',
      mode: 'neu',
    });
    expect(open.problems.join(' ')).toContain('Vorschlag „Beitragsgruppen (KV RV AV PV)“ fehlt');
    expect(open.sheet.find((row) => row.field === 'Beitragsgruppen › KV')?.problem).toBeDefined();
    // Without the person part the new employee has no name: no file.
    expect(open.text).toBeUndefined();
    expect(open.blocking).toContain('Für die Neuanlage fehlt: Familienname.');
  });

  it('leaves out a record whose key only the user knows (wage type) and says so', () => {
    expect(result.text).not.toContain('Beispiel|Bezug');
    expect(result.problems).toContain(
      'Beispiel|Bezug: „Lohnart“ selbst erfassen – Datensatz nicht übertragen',
    );
    expect(result.sheet).toContainEqual({
      mask: 'Beispiel|Bezug',
      field: 'Lohnart',
      value: '',
      problem: 'selbst erfassen',
    });
    expect(result.sheet).toContainEqual({
      mask: 'Beispiel|Bezug',
      field: 'Betrag',
      value: '2500,00',
      note: NOT_WRITTEN,
    });
  });

  // Audit 2026-12-26: the sheet for the Personalakte says that the file holds every value but those
  // marked as left out; the amount beside a missing wage type stood there unmarked.
  it('marks every value of the sheet that the file does not hold', () => {
    const marked = result.sheet.filter((row) => row.note?.endsWith(NOT_WRITTEN));
    expect(marked.map(({ mask, field }) => `${mask} ${field}`)).toEqual([
      'Beispiel|Bezug Betrag',
      'Beispiel|Vertrag Beitrag › Gueltig_ab',
      'Beispiel|Vertrag Beitrag › Betrag',
      'Beispiel|Gehalt Betrag',
      'Beispiel|Kasse Krankenkasse › Gueltig_ab',
    ]);
    const written = lines.filter((line) => /^1\d{3};/.test(line)).join('\n');
    const shown = result.sheet.filter((row) => row.value !== '' && !marked.includes(row));
    expect(shown.length).toBeGreaterThan(10);
    for (const { value } of shown) expect(written).toContain(value);
  });

  it('leaves out a combination field with such a gap, but writes the rest of the record', () => {
    // Every answer is there; only the wage type is left to the Kanzlei (audit 2026-12-25).
    expect(result.problems).toContain(
      'Beispiel|Vertrag – Beitrag: „Lohnart“ selbst erfassen – nicht übertragen',
    );
    expect(lines).toContain('1005;Beispiel|Vertrag;Ort');
    expect(lines).toContain('1005;Wien');
  });

  it('leaves out a history field without its value, silently (the month alone is no value)', () => {
    expect(result.text).not.toContain('Beispiel|Historie');
    expect(result.problems.join(' ')).not.toContain('Nummer');
    // Audit 2026-12-25: the sheet showed the month as if it had been written into the file.
    expect(result.sheet.filter((row) => row.mask === 'Beispiel|Historie')).toEqual([
      { mask: 'Beispiel|Historie', field: 'Nummer › Gueltig_ab', value: '' },
      { mask: 'Beispiel|Historie', field: 'Nummer › Nummer', value: '' },
    ]);
    const withNumber = buildLugImport(
      questionnaire({ ...PERSON, versicherungsnummer: '65 170839 J 003' }),
      definition,
      mapping(),
      { mandantennummer: '123', mode: 'neu' },
    );
    expect(withNumber.text).toContain('Beispiel|Historie;Nummer(Gueltig_ab;Nummer)');
    expect(withNumber.text).toContain(';11/2026;65170839J003');
    expect(withNumber.sheet).toContainEqual({
      mask: 'Beispiel|Historie',
      field: 'Nummer › Gueltig_ab',
      value: '11/2026',
    });
  });

  it('writes no file without client and employee number', () => {
    const blocked = buildLugImport(
      questionnaire(PERSON, withoutKey(EMPLOYER, 'agPersonalnummer')),
      definition,
      mapping(),
      {},
    );
    expect(blocked.text).toBeUndefined();
    expect(blocked.blocking).toEqual([
      'Mandantennummer (1 bis 5 Ziffern) fehlt.',
      'Mitarbeiternummer fehlt: Der Fragebogen nennt keine Personalnummer. Bitte oben die Nummer aus dem Lohnprogramm eintragen (1 bis 5 Ziffern).',
      'Bitte wählen: Mitarbeiter neu anlegen oder vorhandenen Mitarbeiter ergänzen.',
    ]);
    expect(blocked.employee.source).toBe('none');
  });

  it('names a questionnaire number that does not fit, and takes an entered one instead', () => {
    const odd = questionnaire(PERSON, { ...EMPLOYER, agPersonalnummer: 'A-17' });
    const refused = buildLugImport(odd, definition, mapping(), {
      mandantennummer: '1',
      mode: 'neu',
    });
    expect(refused.blocking).toEqual([
      'Die Personalnummer laut Fragebogen („A-17“) passt nicht (1 bis 5 Ziffern). Bitte oben die Mitarbeiternummer aus dem Lohnprogramm eintragen.',
    ]);
    const entered = buildLugImport(odd, definition, mapping(), {
      mandantennummer: '1',
      mitarbeiternummer: '17',
      mode: 'neu',
    });
    expect(entered.blocking).toEqual([]);
    expect(entered.employee).toMatchObject({ number: '17', source: 'entered' });
  });

  it('asks before the download whether the number is free or belongs to this person', () => {
    expect(result.confirm).toBe(
      'Mitarbeiternummer 42 (aus dem Fragebogen): Ist sie in Beispielprogramm beim Mandanten 123 noch frei? Die Datei legt Musterfrau, Erika unter dieser Nummer neu an.',
    );
    const follow = buildLugImport(questionnaire(), definition, mapping(), {
      mandantennummer: '123',
      mitarbeiternummer: '42',
      mode: 'vorhanden',
    });
    expect(follow.confirm).toBe(
      'Gehört die Mitarbeiternummer 42 (eingetragen) in Beispielprogramm beim Mandanten 123 zu Musterfrau, Erika, Eintritt 02.11.2026? Die Datei trägt dort die Angaben des Fragebogens ein. Sie beendet nichts: Das bisherige Entgelt und andere frühere Einträge bitte danach von Hand prüfen und beenden.',
    );
  });

  // Audit 2026-12-26: „… zu diese Person“ while the person's part is missing.
  it('asks about „dieser Person“ or „diese Person“ where nobody named one', () => {
    const q = filled('arbeitgeber', EMPLOYER, createQuestionnaire(QUESTIONNAIRE_ID, form));
    const { employee } = buildLugImport(q, definition, mapping(), {});
    expect(employeeQuestion('Beispielprogramm', '123', employee, 'vorhanden')).toContain(
      'beim Mandanten 123 zu dieser Person, Eintritt 02.11.2026?',
    );
    expect(employeeQuestion('Beispielprogramm', '123', employee, 'neu')).toContain(
      'Die Datei legt diese Person unter dieser Nummer neu an.',
    );
  });

  // Audit 2026-12-26: with only the employer's part the file made an existing employee German.
  it('says that a part is missing and writes nothing in its place', () => {
    const employerOnly = filled(
      'arbeitgeber',
      EMPLOYER,
      createQuestionnaire(QUESTIONNAIRE_ID, form),
    );
    const handOver = (q: Questionnaire) =>
      buildLugImport(q, definition, mapping(), { mandantennummer: '123', mode: 'vorhanden' });
    const missing =
      'Der Teil „Beschäftigte Person“ fehlt – seine Angaben stehen nicht in der Datei.';
    const alone = handOver(employerOnly);
    expect(alone.problems[0]).toBe(missing);
    expect(alone.blocking).toEqual([]);
    expect(alone.sheet.some((row) => row.value === '000')).toBe(false);
    expect(alone.text).not.toContain(';000;');
    const personOnly = filled('person', PERSON, createQuestionnaire(QUESTIONNAIRE_ID, form));
    expect(handOver(personOnly).problems[0]).toContain('Der Teil „Arbeitgeber“ fehlt');
    // The guardian of an adult is not missing.
    expect(handOver(questionnaire()).problems.join(' ')).not.toContain('Der Teil');
  });

  it('completes an existing employee without creating one (follow-up import)', () => {
    // Only the employer part: no name for a new employee, but none is needed to select one.
    const q = filled('arbeitgeber', EMPLOYER, createQuestionnaire(QUESTIONNAIRE_ID, form));
    const follow = buildLugImport(q, definition, mapping(), {
      mandantennummer: '123',
      mode: 'vorhanden',
    });
    expect(follow.blocking).toEqual([]);
    const text = (follow.text ?? '').split('\r\n');
    expect(text).toContain('14;42');
    expect(text.some((line) => line.startsWith('13;42'))).toBe(false);
    expect(text.filter((line) => line === '[Mitarbeiter]')).toHaveLength(1);
  });
});

describe('inputs of the Kanzlei', () => {
  it('asks only for the inputs of written records whose condition holds, with helpful answers', () => {
    const needed = neededInputs(questionnaire(), definition, mapping());
    expect(needed.map((n) => [n.input.id, n.value])).toEqual([
      ['lohnart', ''],
      ['kasse', ''],
      ['stelle', '7'],
    ]);
    expect(needed[1]?.context).toEqual([
      { label: 'Gesetzliche Krankenkasse', value: 'Muster-BKK' },
    ]);
  });

  it('prefills the insurer number from the list choice of the person; free text gives none', () => {
    const listed = questionnaire({ ...PERSON, krankenkasse: 'techniker krankenkasse' });
    expect(neededInputs(listed, definition, mapping())[1]?.value).toBe('15027365');
    const lines = (
      buildLugImport(listed, definition, mapping(), {
        mandantennummer: '123',
        mode: 'neu',
        inputs: { lohnart: '2000' },
      }).text ?? ''
    ).split('\r\n');
    expect(lines.some((line) => line.endsWith(';11/2026;15027365;7'))).toBe(true);
    // The Kanzlei can still override it, and a free name (Muster-BKK) prefills nothing.
    expect(neededInputs(listed, definition, mapping(), { kasse: '87654321' })[1]?.value).toBe(
      '87654321',
    );
    expect(neededInputs(questionnaire(), definition, mapping())[1]?.value).toBe('');
  });

  it('leaves out a record whose key is not entered, and a combination field missing an input', () => {
    const result = buildLugImport(questionnaire(), definition, mapping(), {
      mandantennummer: '123',
      mode: 'neu',
    });
    expect(result.problems).toContain(
      'Beispiel|Gehalt: „Lohnart für das Gehalt“ oben eintragen – Datensatz nicht übertragen',
    );
    expect(result.problems).toContain(
      'Beispiel|Kasse – Krankenkasse: „Betriebsnummer der Krankenkasse“ oben eintragen – nicht übertragen',
    );
    expect(result.text).not.toContain('Beispiel|Gehalt');
    // The rest of the record is written; the default fills its input.
    expect(result.text).toContain('Beispiel|Kasse;Stelle');
    expect(result.sheet).toContainEqual({
      mask: 'Beispiel|Kasse',
      field: 'Krankenkasse › Nummer',
      value: '',
      problem: 'oben eintragen',
    });
  });

  it('writes what the Kanzlei entered', () => {
    const result = buildLugImport(questionnaire(), definition, mapping(), {
      mandantennummer: '123',
      mode: 'neu',
      inputs: { lohnart: '2000', kasse: '12345678', stelle: '3' },
    });
    expect(result.problems.join(' ')).not.toContain('oben eintragen');
    const lines = (result.text ?? '').split('\r\n');
    const gehalt = lines.find((line) => line.endsWith(';Beispiel|Gehalt;Lohnart;Betrag'));
    expect(gehalt).toBeDefined();
    expect(lines).toContain(`${gehalt?.split(';')[0] ?? ''};2000;2500,00`);
    const kasse = lines.find((line) =>
      line.endsWith(';Beispiel|Kasse;Kasse(Gueltig_ab;Nummer);Stelle'),
    );
    expect(lines).toContain(`${kasse?.split(';')[0] ?? ''};11/2026;12345678;3`);
  });

  it('refuses an input that does not fit, and blocks the file until it is corrected', () => {
    const result = buildLugImport(questionnaire(), definition, mapping(), {
      mandantennummer: '123',
      mode: 'neu',
      inputs: { lohnart: '2000', kasse: '1234' },
    });
    expect(result.blocking).toEqual(['„Betriebsnummer der Krankenkasse“: genau 8 Ziffern.']);
    expect(result.text).toBeUndefined();
    const needed = neededInputs(questionnaire(), definition, mapping(), { kasse: '1234' });
    expect(needed[1]?.problem).toBe('genau 8 Ziffern');
  });

  // Audit 2026-12-24: an emptied box still exported the prefilled number, without a word.
  it('takes an emptied box as empty, never as the prefilled number', () => {
    const listed = questionnaire({ ...PERSON, krankenkasse: 'Techniker Krankenkasse' });
    const inputs = { lohnart: '2000', kasse: '', stelle: ' ' };
    const needed = neededInputs(listed, definition, mapping(), inputs);
    expect(needed.map((n) => n.value)).toEqual(['2000', '', '']);
    const result = buildLugImport(listed, definition, mapping(), {
      mandantennummer: '123',
      mode: 'neu',
      inputs,
    });
    expect(result.text).not.toContain('15027365');
    expect(result.problems).toEqual(
      expect.arrayContaining([
        'Beispiel|Kasse: „Kostenstelle“ oben eintragen – Datensatz nicht übertragen',
      ]),
    );
    expect(result.sheet).toContainEqual({
      mask: 'Beispiel|Kasse',
      field: 'Krankenkasse › Nummer',
      value: '',
      problem: 'oben eintragen',
    });
  });

  it.each(['Muster', '8712 7125'])('names text that is no entry („%s“) and blocks', (kasse) => {
    const listed = questionnaire({ ...PERSON, krankenkasse: 'Techniker Krankenkasse' });
    const inputs = { lohnart: '2000', kasse };
    expect(neededInputs(listed, definition, mapping(), inputs)[1]?.problem).toBe('genau 8 Ziffern');
    const result = buildLugImport(listed, definition, mapping(), {
      mandantennummer: '123',
      mode: 'neu',
      inputs,
    });
    expect(result.blocking).toEqual(['„Betriebsnummer der Krankenkasse“: genau 8 Ziffern.']);
    expect(result.text).toBeUndefined();
  });
});

describe('child allowances, the first source that has a value, and notes', () => {
  const TAX: Answers = { ...PERSON, dienstverhaeltnis: 'erstes', steuerklasse: '1' };
  const tax = (answers: Answers, inputs: Record<string, string> = {}) =>
    buildLugImport(
      questionnaire({ ...TAX, kirchensteuer: 'ev', ...answers }),
      definition,
      mapping(),
      { mandantennummer: '123', mode: 'neu', inputs },
    );
  const rowOf = (result: ReturnType<typeof tax>, field: string) =>
    result.sheet.find((row) => row.mask === 'Beispiel|Steuer' && row.field === field);

  it('writes the child allowances as entered, in half steps', () => {
    expect(rowOf(tax({ kinderfreibetraege: '4,5' }), 'Kfb')?.value).toBe('4,5');
    expect(rowOf(tax({ kinderfreibetraege: '0' }), 'Kfb')?.value).toBe('0');
  });

  it('asks the Kanzlei for the church tax code of another community, showing the answer', () => {
    const other: Answers = {
      kinderfreibetraege: '0',
      kirchensteuer: 'andere',
      kirchensteuerAndere: 'Gemeinde X',
    };
    const needed = neededInputs(questionnaire({ ...TAX, ...other }), definition, mapping());
    expect(needed.find((n) => n.input.id === 'konfession')?.context).toEqual([
      { label: 'Religionsgemeinschaft', value: 'Gemeinde X' },
    ]);
    expect(tax(other).problems).toContain(
      'Beispiel|Steuer – Konfession: „Konfession (Kürzel)“ oben eintragen – nicht übertragen',
    );
    expect(rowOf(tax(other, { konfession: 'is' }), 'Konfession › Kuerzel')?.value).toBe('is');
    expect(rowOf(tax({ kinderfreibetraege: '0' }), 'Konfession › Kuerzel')?.value).toBe('ev');
    expect(tax(other, { konfession: 'xx' }).blocking).toEqual([
      '„Konfession (Kürzel)“: bitte aus der Liste wählen.',
    ]);
  });

  it('writes Personengruppe 120 with its note, and lists the note to check', () => {
    const pensioner = questionnaire({
      ...PERSON,
      bezugRente: true,
      rentenart: 'altersvoll',
      renteSeit: '01.01.2026',
    });
    const result = buildLugImport(pensioner, definition, mapping(), {
      mandantennummer: '123',
      mode: 'neu',
    });
    expect(result.sheet).toContainEqual({
      mask: 'Beispiel|Gruppe',
      field: 'PGS',
      value: '120',
      note: 'steht nicht in der Werteliste – im Protokoll prüfen',
    });
    expect(result.notes).toEqual([
      'Beispiel|Gruppe – PGS: steht nicht in der Werteliste – im Protokoll prüfen',
    ]);
    // An ordinary employee: no note.
    const ordinary = buildLugImport(questionnaire(), definition, mapping(), {
      mandantennummer: '1',
      mode: 'neu',
    });
    expect(ordinary.notes).toEqual([]);
  });
});

// Audit 2026-12-24: the factor went into the file as typed (the file's decimal sign is the comma, so
// the program ignores a point), and a text longer than the program's field without a word.
describe('typed factor and length of the target field', () => {
  const written = (value: ExportValue, answers: Answers, employer: Answers = {}) => {
    const only: ExportMapping = {
      ...mapping(),
      records: [{ mask: 'X', fields: [{ name: 'F', values: [value] }] }],
    };
    expect(checkExportMapping(only, definition)).toEqual([]);
    const result = buildLugImport(
      questionnaire({ ...PERSON, ...answers }, { ...EMPLOYER, ...employer }),
      definition,
      only,
      { mandantennummer: '123', mode: 'neu' },
    );
    expect(result.text).toBeDefined();
    return { value: result.sheet[0]?.value, problems: result.problems };
  };
  const factor = (faktor: string) =>
    written(
      { field: 'faktor', format: 'factor' },
      { dienstverhaeltnis: 'erstes', steuerklasse: '4f', faktor },
    );

  it.each([
    ['0,912', '0,912'],
    ['0.912', '0,912'],
    [',9', '0,9'],
  ])('writes the factor %s as %s', (typed, expected) => {
    expect(factor(typed)).toEqual({ value: expected, problems: [] });
  });

  it.each(['null Komma neun', '912', '1,5', '0,9123'])('names „%s“ as no factor', (typed) => {
    const { value, problems } = factor(typed);
    expect(value).toBe('');
    expect(problems).toEqual([
      `X – F: „${typed}“ ist kein Faktor wie 0,912 – bitte von Hand eintragen`,
    ]);
  });

  it('says that the neighbours of such a value in a combination field stay out too', () => {
    const combined: ExportMapping = {
      ...mapping(),
      records: [
        {
          mask: 'X',
          fields: [
            {
              name: 'Klasse(Klasse;Faktor)',
              values: [{ field: 'steuerklasse' }, { field: 'faktor', format: 'factor' }],
            },
          ],
        },
      ],
    };
    const result = buildLugImport(
      questionnaire({
        ...PERSON,
        dienstverhaeltnis: 'erstes',
        steuerklasse: '4f',
        faktor: 'unklar',
      }),
      definition,
      combined,
      { mandantennummer: '123', mode: 'neu' },
    );
    expect(result.problems).toEqual([
      'X – Klasse › Faktor: „unklar“ ist kein Faktor wie 0,912 – bitte von Hand eintragen',
      'X – Klasse: unvollständig, nicht übertragen',
    ]);
  });

  it('names a text longer than the field of the program takes', () => {
    const of = (agTaetigkeit: string) =>
      written({ field: 'agTaetigkeit', maxLength: 8 }, {}, { agTaetigkeit });
    expect(of('Verkäufe')).toEqual({ value: 'Verkäufe', problems: [] });
    expect(of('Verkäufer')).toEqual({
      value: '',
      problems: [
        'X – F: „Verkäufer“ ist zu lang für das Lohnprogramm (höchstens 8 Zeichen) – bitte von Hand eintragen',
      ],
    });
  });

  it('writes a value the program spells differently in its spelling, every other one unchanged', () => {
    const of = (agTaetigkeit: string) =>
      written({ field: 'agTaetigkeit', spelling: { verkauf: 'Verkauf' } }, {}, { agTaetigkeit });
    expect(of('verkauf')).toEqual({ value: 'Verkauf', problems: [] });
    expect(of('lager')).toEqual({ value: 'lager', problems: [] });
    expect(of('constructor')).toEqual({ value: 'constructor', problems: [] });
  });

  // Audit 2026-12-24: the hours of the fixed days went into the file without the weekly total, and
  // nothing could say what a number refers to (e.g. holidays based on a 6-day week).
  it('adds up number fields, unanswered ones left out, and stays empty without any', () => {
    const days = { agArbeitszeitmodell: 'festeTage', agArbeitstageFest: ['mo', 'di', 'sa'] };
    const sum: ExportValue = {
      sum: ['agStdMo', 'agStdDi', 'agStdMi', 'agStdSa'],
      format: 'decimal',
    };
    const hours = { ...days, agStdMo: '7,7', agStdDi: '8', agStdSa: '0,25' };
    expect(written(sum, {}, hours)).toEqual({ value: '15,95', problems: [] });
    expect(written(sum, {})).toEqual({ value: '', problems: [] });
    const only = (ids: string[]): ExportMapping => ({
      ...mapping(),
      records: [{ mask: 'X', fields: [{ name: 'F', values: [{ sum: ids }] }] }],
    });
    expect(checkExportMapping(only(['agStdMo', 'fehlt', 'wohnort']), definition)).toEqual([
      expect.objectContaining({ message: 'unknown field "fehlt"' }),
      expect.objectContaining({ message: '"wohnort" is no number' }),
    ]);
  });

  it('writes a value with the note it always carries, also as a source of `first`', () => {
    const value: ExportValue = {
      first: [
        {
          field: 'agMonatsentgelt',
          when: { field: 'agEntgeltArt', equals: 'monatsentgelt' },
          note: 'bitte umrechnen',
        },
        { field: 'agMonatsentgelt' },
      ],
      format: 'decimal',
    };
    const only: ExportMapping = {
      ...mapping(),
      records: [{ mask: 'X', fields: [{ name: 'F', values: [value] }] }],
    };
    const result = buildLugImport(questionnaire(), definition, only, {
      mandantennummer: '123',
      mode: 'neu',
    });
    expect(result.sheet).toEqual([
      { mask: 'X', field: 'F', value: '2500,00', note: 'bitte umrechnen' },
    ]);
    expect(result.notes).toEqual(['X – F: bitte umrechnen']);
  });

  it('decodes these keys strictly', () => {
    const decoded = (value: unknown) => {
      const raw = structuredClone(mappingsRaw) as unknown as Record<string, unknown>[];
      const record = (raw[0]?.records as Record<string, unknown>[])[0] as Record<string, unknown>;
      record.fields = [{ name: 'X', values: [value] }];
      const parsed = parseExportMappings(raw);
      return parsed.ok ? parsed.mappings[0]?.records[0]?.fields[0]?.values[0] : undefined;
    };
    const value = { field: 'faktor', format: 'factor', maxLength: 5, spelling: { a: 'A' } };
    expect(decoded(value)).toEqual(value);
    expect(decoded({ field: 'faktor', spelling: { a: '' } })).toBeUndefined();
    expect(decoded({ field: 'faktor', maxLength: 0 })).toBeUndefined();
    const sum = { sum: ['agStdMo', 'agStdDi'], format: 'decimal', note: 'prüfen' };
    expect(decoded(sum)).toEqual(sum);
    expect(decoded({ sum: [] })).toBeUndefined();
    expect(decoded({ sum: ['agStdMo'], field: 'agStdMo' })).toBeUndefined();
    expect(decoded({ field: 'faktor', note: '' })).toBeUndefined();
  });
});

// Audit 2026-12-24: one letter outside Windows-1252 kept the whole file from being written, and the
// message named only the letter.
describe('a value the file cannot show', () => {
  const occupation = (field: string, agTaetigkeit: string): ReturnType<typeof buildLugImport> =>
    buildLugImport(
      questionnaire(PERSON, { ...EMPLOYER, agTaetigkeit }),
      definition,
      {
        ...mapping(),
        records: [
          {
            mask: 'X',
            fields: [
              { name: 'F', values: [{ field }] },
              { name: 'G', values: [{ field: 'wohnort' }] },
            ],
          },
        ],
      },
      { mandantennummer: '123', mode: 'neu' },
    );

  it('is left out and named, the rest of the file is written', () => {
    const result = occupation('agTaetigkeit', 'Köchin für Żurek');
    const problem =
      '„Köchin für Żurek“ enthält Zeichen, die die Importdatei nicht darstellen kann (Ż) – bitte von Hand eintragen';
    expect(result.problems).toEqual([`X – F: ${problem}`]);
    expect(result.sheet[0]).toEqual({ mask: 'X', field: 'F', value: '', problem });
    expect(result.text).toContain('\r\n1000;Wien\r\n');
    expect(encodeWindows1252(result.text ?? '').ok).toBe(true);
  });

  it('blocks a new employee by name of the field, completing one still works', () => {
    const q = questionnaire({ ...PERSON, familienname: 'Wałęsa' });
    const build = (mode: 'neu' | 'vorhanden') =>
      buildLugImport(q, definition, mapping(), { mandantennummer: '123', mode });
    expect(build('neu').text).toBeUndefined();
    expect(build('neu').blocking).toEqual([
      'Familienname: „Wałęsa“ enthält Zeichen, die die Importdatei nicht darstellen kann (ł, ę) – bitte von Hand eintragen. Dazu den Mitarbeiter im Lohnprogramm selbst anlegen und hier „vorhandenen Mitarbeiter ergänzen“ wählen.',
    ]);
    const completed = build('vorhanden');
    expect(completed.blocking).toEqual([]);
    expect(encodeWindows1252(completed.text ?? '').ok).toBe(true);
    // The name to compare with the program is shown as the person wrote it.
    expect(completed.confirm).toContain('Wałęsa, Erika');
  });
});

// Audit 2026-12-24: a doubtful proposal went onto the sheet and into the file like a sure value.
describe('a proposal to check', () => {
  const build = (employer: Answers) =>
    buildLugImport(
      questionnaire(PERSON, { ...EMPLOYER, ...employer }),
      definition,
      { ...mapping(), records: mapping().records.filter((r) => /Gruppe/.test(r.mask)) },
      { mandantennummer: '123', mode: 'neu' },
    );

  it('is named once with its reason, and marked in every row of the sheet', () => {
    const doubtful = build({ agBeschaeftigungsart: 'minijob', agMonatsentgelt: '650,00' });
    expect(doubtful.checks).toEqual([
      expect.stringMatching(/^Personengruppe: 101 – Als Minijob vorgesehen.* Bitte prüfen\.$/),
    ]);
    expect(doubtful.sheet.filter((row) => row.field === 'PGS')).toEqual([
      expect.objectContaining({ value: '101', note: 'Vorschlag – bitte prüfen' }),
    ]);
    // Still written; the import report of the program has nothing to say about it.
    expect(doubtful.text).toContain(';101\r\n');
    expect(doubtful.notes).toEqual([]);
  });

  it('says nothing about a sure one', () => {
    const sure = build({});
    expect(sure.sheet.some((row) => row.value === '101')).toBe(true);
    expect(sure.checks).toEqual([]);
    expect(sure.sheet.some((row) => row.note !== undefined)).toBe(false);
  });

  it('names a joined proposal once for its slices, and keeps the note of the mapping', () => {
    // Privately insured below the JAEG: the KV digit is doubtful, all four digits are one proposal.
    const slices = buildLugImport(
      questionnaire({ ...withoutKey(PERSON, 'krankenkasse'), krankenversicherung: 'privat' }),
      definition,
      mapping(),
      { mandantennummer: '123', mode: 'neu' },
    );
    const own = {
      ...mapping(),
      records: [
        {
          mask: 'X',
          fields: ['A', 'B'].map((name) => ({
            name,
            values: [{ derivation: 'personengruppe', notes: { '109': 'im Protokoll ansehen' } }],
          })),
        },
      ],
    };
    const twice = buildLugImport(
      questionnaire(PERSON, { ...EMPLOYER, agMonatsentgelt: '500,00' }),
      definition,
      own,
      { mandantennummer: '123', mode: 'neu' },
    );
    expect(slices.checks).toEqual([expect.stringMatching(/^Beitragsgruppen .*: 1111 – /)]);
    const asked = slices.sheet.filter((row) => row.note === 'Vorschlag – bitte prüfen');
    expect(asked).toHaveLength(4);
    expect(twice.checks).toEqual([expect.stringMatching(/^Personengruppe: 109 /)]);
    expect(twice.notes).toEqual(['X – A: im Protokoll ansehen', 'X – B: im Protokoll ansehen']);
    expect(twice.sheet[0]?.note).toBe('im Protokoll ansehen · Vorschlag – bitte prüfen');
  });
});

// Audit 2026-12-24: the records followed the kind of employment chosen, the keys the proposal.
describe('a record that has to fit a proposal', () => {
  const withFit = (): ExportMapping => ({
    ...mapping(),
    records: [
      {
        mask: 'Beispiel|Kasse',
        fits: {
          derivation: 'personengruppe',
          when: { not: { field: 'agBeschaeftigungsart', equals: 'minijob' } },
          for: ['101'],
          against: ['109'],
        },
        fields: [{ name: 'Kasse', label: 'Krankenkasse', values: [{ input: 'kasse' }] }],
      },
      {
        mask: 'Beispiel|Minijob',
        fits: {
          derivation: 'personengruppe',
          when: { field: 'agBeschaeftigungsart', equals: 'minijob' },
          for: ['109'],
          against: ['101'],
        },
        fields: [{ name: 'Mini', values: [{ const: 'J' }] }],
      },
    ],
  });
  const build = (agBeschaeftigungsart: string, agMonatsentgelt: string) => {
    const q = questionnaire(PERSON, { ...EMPLOYER, agBeschaeftigungsart, agMonatsentgelt });
    const inputs = { kasse: '12345678' };
    return {
      asked: neededInputs(q, definition, withFit()).map((n) => n.input.id),
      ...buildLugImport(q, definition, withFit(), { mandantennummer: '123', mode: 'neu', inputs }),
    };
  };

  it('is written while answer and proposal agree, and silent while both speak against it', () => {
    const main = build('svpflichtig', '2.500,00');
    expect(main.problems).toEqual([]);
    expect(main.asked).toEqual(['kasse']);
    expect(main.text).toContain('\r\n1000;12345678\r\n');
    expect(main.sheet).toHaveLength(1);
    const mini = build('minijob', '500,00');
    expect(mini.problems).toEqual([]);
    expect(mini.asked).toEqual([]);
    expect(mini.text).toContain('\r\n1000;J\r\n');
  });

  it('is left out and named both ways when they differ', () => {
    const above = build('minijob', '650,00');
    expect(above.problems).toEqual([
      'Beispiel|Kasse – Krankenkasse: nach dem Vorschlag „Personengruppe“ (101) nötig, nach den Angaben nicht – Datensatz nicht übertragen',
      'Beispiel|Minijob – Mini: passt nicht zum Vorschlag „Personengruppe“ (101) – Datensatz nicht übertragen',
    ]);
    expect(above.sheet.map((row) => [row.field, row.value, row.problem !== undefined])).toEqual([
      ['Krankenkasse', '', true],
      ['Mini', '', true],
    ]);
    expect(above.asked).toEqual([]);
    expect(above.text).not.toContain('1000;');
    expect(build('svpflichtig', '500,00').problems).toEqual([
      expect.stringContaining('Krankenkasse: passt nicht zum Vorschlag „Personengruppe“ (109)'),
      expect.stringContaining('Mini: nach dem Vorschlag „Personengruppe“ (109) nötig'),
    ]);
  });

  // Audit 2026-12-26: after a change the pay and the flat tax of before stayed without a word.
  describe('names what an employee the program knows already keeps', () => {
    const newest = newestPublished('personalfragebogen');
    const fillIn = (target: RegisteredForm, role: string, values: Answers, base: Questionnaire) =>
      Object.entries(values).reduce(
        (q, [id, raw]) => ok(setValue(q, target, role, id, raw)),
        ok(startPart(base, target, role)),
      );
    const withDepartment = (): ExportMapping => ({
      ...withFit(),
      records: [
        ...withFit().records,
        {
          mask: 'Beispiel|Firma|Abteilung',
          when: { field: 'agAbteilung', answered: true },
          fields: [{ name: 'Abteilung', values: [{ field: 'agAbteilung' }] }],
        },
      ],
    });
    const PAY =
      'Entgelt, auch Zulagen und vermögenswirksame Leistungen: bitte von Hand beenden, sonst kann das alte Entgelt neben dem neuen weiterlaufen.';
    const MINIJOB = 'Beispiel|Minijob – Mini: gehört nicht zur Beschäftigung in diesem Fragebogen.';
    const SILENT =
      'Leere Felder des Erfassungsblatts und alles, wozu dieser Fragebogen nichts sagt: Abteilung.';
    const handOver = (mode: EmployeeMode | undefined, employer: Answers = {}) => {
      const base = createQuestionnaire(QUESTIONNAIRE_ID, newest);
      const part = { ...EMPLOYER, ...employer };
      const q = fillIn(newest, 'arbeitgeber', part, fillIn(newest, 'person', PERSON, base));
      return buildLugImport(q, newest.definition, withDepartment(), {
        mandantennummer: '123',
        ...(mode === undefined ? {} : { mode }),
        inputs: { kasse: '12345678' },
      });
    };
    const change = { agAnlass: 'aenderung', agErsteintritt: '01.03.2020' };

    it('for an existing employee and for a change, whichever way the file goes', () => {
      expect(handOver('vorhanden').stays).toEqual([PAY, MINIJOB, SILENT]);
      expect(handOver('neu', change).stays).toEqual([PAY, MINIJOB, SILENT]);
      expect(handOver(undefined, change).stays).toEqual([PAY, MINIJOB, SILENT]);
      expect(handOver('neu', { agAnlass: 'neueinstellung' }).stays).toEqual([]);
    });

    it('but not what the file writes or names as left out', () => {
      const written = handOver('vorhanden', { agAbteilung: 'Verkauf' });
      expect(written.stays).toEqual([PAY, MINIJOB]);
      const mini = { agBeschaeftigungsart: 'minijob', agMonatsentgelt: '500,00' };
      expect(handOver('vorhanden', mini).stays).toEqual([
        PAY,
        'Beispiel|Kasse – Krankenkasse: gehört nicht zur Beschäftigung in diesem Fragebogen.',
        SILENT,
      ]);
      // Answer and proposal differ about both: they stand under „Nicht übertragen“.
      const open = handOver('vorhanden', { ...mini, agMonatsentgelt: '650,00' });
      expect(open.stays).toEqual([PAY, SILENT]);
      expect(open.problems.join(' ')).toContain('Beispiel|Minijob – Mini: passt nicht');
    });

    // Review 2026-12-26: the 2 % tax of a Werkstudent with 500 € was to be ended by hand, although it
    // belongs to this very job; so was the insurer of a Minijob while the person's part was missing.
    it('but not a record of this very job, or one nobody can judge yet', () => {
      const minijobTax = (base: ExportMapping): ExportMapping => ({
        ...base,
        records: base.records.map((record) =>
          record.mask === 'Beispiel|Minijob'
            ? { ...record, when: { field: 'agBesteuerung', equals: 'pauschal20' } }
            : record,
        ),
      });
      const staysOf = (employer: Answers, person: Answers | undefined = PERSON) => {
        const base = createQuestionnaire(QUESTIONNAIRE_ID, newest);
        const own = person === undefined ? base : fillIn(newest, 'person', person, base);
        const q = fillIn(newest, 'arbeitgeber', { ...EMPLOYER, ...employer }, own);
        return buildLugImport(q, newest.definition, minijobTax(withFit()), {
          mandantennummer: '123',
          mode: 'vorhanden',
          inputs: { kasse: '12345678' },
        }).stays.join(' ');
      };
      const FOREIGN = 'gehört nicht zur Beschäftigung';
      const helper = { agMonatsentgelt: '500,00', agBeschaeftigungsart: 'werkstudent' };
      expect(staysOf(helper)).not.toContain(FOREIGN);
      expect(staysOf({ ...helper, agBeschaeftigungsart: 'minijob' })).not.toContain('Mini: ');
      expect(staysOf({ ...helper, agBeschaeftigungsart: 'pruefen' })).not.toContain('Mini: ');
      const early = createQuestionnaire(QUESTIONNAIRE_ID, newest);
      const alone = fillIn(newest, 'arbeitgeber', { ...EMPLOYER, ...helper }, early);
      expect(
        buildLugImport(alone, newest.definition, withFit(), {
          mandantennummer: '123',
          mode: 'vorhanden',
          inputs: { kasse: '12345678' },
        }).stays.join(' '),
      ).not.toContain(FOREIGN);
      // The other way round it is named: nothing of the Minijob belongs to 2.500 € any more.
      expect(staysOf({})).toContain(`Beispiel|Minijob – Mini: ${FOREIGN}`);
    });

    it('in the safety question too', () => {
      expect(handOver('vorhanden', change).confirm).toMatch(
        /Eintritt 02\.11\.2026\? Die Datei trägt dort die Angaben des Fragebogens ein\. Sie beendet nichts: Das bisherige Entgelt /,
      );
      expect(handOver('neu', change).confirm).toMatch(
        /neu an\. Laut Fragebogen ändert sich aber ein bestehendes Arbeitsverhältnis: /,
      );
      expect(handOver('neu').confirm).toMatch(/unter dieser Nummer neu an\.$/);
    });

    it('says nothing of a pay the form does not ask for', () => {
      const early = newestPublished('sofortmeldung');
      const names = { familienname: 'Musterfrau', vorname: 'Erika' };
      const q = fillIn(early, 'person', names, createQuestionnaire(QUESTIONNAIRE_ID, early));
      const onlyNames = {
        ...withFit(),
        records: [{ mask: 'X', fields: [{ name: 'A', values: [{ field: 'familienname' }] }] }],
      };
      const entries = { mandantennummer: '1', mitarbeiternummer: '7', mode: 'vorhanden' } as const;
      const result = buildLugImport(q, early.definition, onlyNames, entries);
      expect(result.stays).toEqual([]);
      expect(result.confirm).toMatch(/Die Datei trägt dort die Angaben des Fragebogens ein\.$/);
    });
  });

  it('follows the answer while the proposal is neither for nor against it', () => {
    const pruefen = build('pruefen', '2.500,00');
    expect(pruefen.problems).toEqual([]);
    expect(pruefen.text).toContain('\r\n1000;12345678\r\n');
  });

  it('is decoded strictly and checked against the form', () => {
    const raw = (fits: unknown) => [
      { ...structuredClone(mappingsRaw)[0], records: [{ ...withFit().records[0], fits }] },
    ];
    const fits = withFit().records[0]?.fits;
    const parsed = parseExportMappings(raw(fits));
    expect(parsed.ok && parsed.mappings[0]?.records[0]?.fits).toEqual(fits);
    expect(parseExportMappings(raw({ ...fits, against: 'x' })).ok).toBe(false);
    expect(parseExportMappings(raw({ ...fits, extra: true })).ok).toBe(false);
    expect(checkExportMapping(withFit(), definition)).toEqual([]);
    const broken = withFit();
    broken.records[0] = {
      mask: 'X',
      fields: [{ name: 'A', values: [{ const: '1' }] }],
      fits: {
        derivation: 'gibtsNicht',
        when: { field: 'auchNicht', equals: 'x' },
        for: [],
        against: [],
      },
    };
    expect(checkExportMapping(broken, definition).map((i) => i.message)).toEqual([
      'unknown derivation "gibtsNicht"',
      'unknown field "auchNicht"',
    ]);
  });
});

describe('Windows-1252', () => {
  it('encodes umlauts, ß and the euro sign as single bytes', () => {
    const encoded = encodeWindows1252('Äöüß €');
    expect(encoded).toEqual({
      ok: true,
      bytes: Uint8Array.from([0xc4, 0xf6, 0xfc, 0xdf, 0x20, 0x80]),
    });
  });

  it('names characters it cannot encode instead of replacing them', () => {
    expect(encodeWindows1252('Łódź')).toEqual({ ok: false, unsupported: ['Ł', 'ź'] });
  });
});

// Audit 2026-12-23: the box kept its first text while the sheet and the file used the new number.
describe('the box of an input with a list', () => {
  const insurer = (q: Questionnaire, entered: Record<string, string> = {}) => {
    const found = neededInputs(q, definition, mapping(), entered).find(
      (n) => n.input.id === 'kasse',
    );
    if (!found) throw new Error('no insurer input');
    return found;
  };
  const person = (krankenkasse: string, entered?: Record<string, string>) =>
    insurer(
      filled('person', { ...PERSON, krankenkasse }, createQuestionnaire(QUESTIONNAIRE_ID, form)),
      entered,
    );

  it('shows the value in use until something is typed', () => {
    const tk = person('Techniker Krankenkasse');
    expect(tk.value).toMatch(/^\d{8}$/);
    expect(inputText(tk, undefined)).toBe(tk.value);
    expect(inputText({ ...tk, value: '87654321' }, undefined)).toBe('87654321 – Beispiel-Kasse');
    expect(inputText(person('Eine freie Eingabe'), undefined)).toBe('');
  });

  it('keeps what was typed, an emptied box too', () => {
    const typed = (text: string) =>
      inputText(person('Techniker Krankenkasse', { kasse: text }), { text, value: text });
    expect(typed('Beisp')).toBe('Beisp');
    expect(typed(' Beisp ')).toBe(' Beisp ');
    expect(typed('')).toBe('');
  });

  // Audit 2026-12-25: joined or taken apart, a questionnaire goes on with other entries; the box
  // still named the insurer picked before, the import file another one.
  it('shows the value in use once another entry takes the place of the picked one', () => {
    const picked = { text: '87654321 – Beispiel-Kasse', value: '87654321' };
    expect(inputText(person('Techniker Krankenkasse', { kasse: '87654321' }), picked)).toBe(
      picked.text,
    );
    const tk = person('Techniker Krankenkasse');
    expect(inputText(tk, picked)).toBe(tk.value);
  });
});

// Audit 2026-12-26: the KK-Nr. typed for the old insurer went out with the new insurer's number.
describe('an entry made for an answer that changed since', () => {
  const insured = (krankenkasse: string) =>
    questionnaire({ ...PERSON, krankenkasse, versicherungsnummer: null });
  const tk = insured('Techniker Krankenkasse');
  const barmer = insured('BARMER');
  /** The example with a KK-Nr. in the field of the insurer: only the insurer's box shows an answer. */
  const paired = (): ExportMapping => {
    const used = mapping();
    used.inputs?.push({ id: 'kkNummer', label: 'KK-Nr.', digits: [1, 4] });
    const insurer = used.records.find((r) => r.mask === 'Beispiel|Kasse')?.fields[0];
    if (!insurer) throw new Error('no insurer field');
    insurer.name = 'Kasse(Gueltig_ab;Nummer;KKNr)';
    insurer.values.push({ input: 'kkNummer' });
    return used;
  };
  const used = paired();
  const typedFor = (q: Questionnaire, texts: Record<string, string>) => {
    const beside = answersBeside(q, definition, used);
    return Object.fromEntries(
      Object.entries(texts).map(([id, text]) => [id, { text, beside: beside[id] ?? '' }]),
    );
  };
  const inUse = (typed: ReturnType<typeof typedFor>, q: Questionnaire) =>
    inputsInUse(typed, answersBeside(q, definition, used));
  const typed = typedFor(tk, { kkNummer: '3', kasse: '15027365', lohnart: '2000' });

  it('counts while the answer stays, whatever else changes', () => {
    const all = { kkNummer: '3', kasse: '15027365', lohnart: '2000' };
    expect(inUse(typed, tk)).toEqual(all);
    const other = questionnaire(
      { ...PERSON, krankenkasse: 'Techniker Krankenkasse', wohnort: 'Graz' },
      { ...EMPLOYER, agMonatsentgelt: '3.000,00' },
    );
    expect(inUse(typed, other)).toEqual(all);
  });

  it('is asked anew with another insurer, and counts again once that is taken back', () => {
    const now = inUse(typed, barmer);
    expect(now).toEqual({ lohnart: '2000' });
    const result: LugImport = buildLugImport(barmer, definition, used, {
      mandantennummer: '123',
      mode: 'neu',
      inputs: now,
    });
    expect(result.problems.join(' ')).toContain('„KK-Nr.“ oben eintragen – nicht übertragen');
    expect(result.text).not.toContain(';3\r\n');
    expect(neededInputs(barmer, definition, used, now).map((n) => n.value)).toEqual([
      '2000',
      '42938966',
      '7',
      '',
    ]);
    expect(inUse(typed, tk)['kkNummer']).toBe('3');
  });
});

describe('a birth name with parts of its own', () => {
  it.each(['von der Heide', 'Van Beethoven', 'Freiherr von Stein', "d'Angelo", 'D’Angelo'])(
    'knows „%s“',
    (name) => expect(startsWithNamePart(name)).toBe(true),
  );
  it.each(['Vonderheide', 'Graf', 'Von', 'Muster-Beispiel', 'Dalman', 'Musterfrau von'])(
    'leaves „%s“ alone',
    (name) => expect(startsWithNamePart(name)).toBe(false),
  );
});

// December 2026: an answer the payroll needs is never passed over, whatever the mapping lacks.
describe('answers that stand in no field of the import file', () => {
  const facts = (person: Answers, employer: Answers = {}, change?: (m: ExportMapping) => void) => {
    const used = mapping();
    change?.(used);
    return buildLugImport(
      questionnaire({ ...PERSON, ...person }, { ...EMPLOYER, ...employer }),
      definition,
      used,
      { mandantennummer: '10001', mode: 'neu' },
    ).problems.filter((line) => line.startsWith('Fragebogen – '));
  };
  const TICKET = [{ rowId: 'r1', sbArt: 'ticket', sbHinweis: 'Deutschlandticket' }];
  const labelOf = (id: string) =>
    definition.sections.flatMap((s) => s.fields).find((f) => f.id === id)?.label ?? id;

  it('names pay besides the regular pay with its answer', () => {
    const lines = facts(
      {},
      {
        agEinmalzahlungen: [
          { rowId: 'r1', ezArt: 'weihnachtsgeld', ezBetrag: '1.000,00', ezAnspruch: true },
        ],
        agSachbezuege: TICKET,
      },
    );
    expect(lines).toHaveLength(2);
    expect(lines.find((line) => line.includes(labelOf('agEinmalzahlungen')))).toContain('1.000,00');
    expect(lines.find((line) => line.includes(labelOf('agSachbezuege')))).toMatch(
      /Deutschlandticket – steht nicht in der Importdatei/,
    );
  });

  // Audit 2026-12-26: the file carried the RV key only, and nothing said that a request exists.
  it('names the day the request for the freedom from the RV arrived', () => {
    const minijob = { agBeschaeftigungsart: 'minijob', agMonatsentgelt: '500,00' };
    expect(
      facts({}, { ...minijob, agUnterlagen: ['rvBefreiung'], agRvBefreiungEingang: '02.11.2026' }),
    ).toEqual([expect.stringMatching(/Befreiungsantrag.*02\.11\.2026 – steht nicht in der/)]);
    expect(facts({}, minijob)).toEqual([]);
  });

  // Audit 2026-12-26: a request held since a Minijob was to be entered in the job that followed it.
  describe('means nothing in this kind of job', () => {
    const request = { agUnterlagen: ['rvBefreiung'], agRvBefreiungEingang: '02.11.2026' };
    it.each([
      ['minijob', '500,00', /02\.11\.2026 – steht nicht in der Importdatei/],
      ['svpflichtig', '700,00', /02\.11\.2026 – wirkt nur im Minijob/],
    ])('the request for the freedom from the RV: %s, %s €', (kind, agMonatsentgelt, line) => {
      const job = { ...request, agBeschaeftigungsart: kind, agMonatsentgelt };
      expect(facts({}, job)).toEqual([expect.stringMatching(line)]);
    });
    it('but the request is to be entered while no Personengruppe is proposed yet', () => {
      const alone = { ...EMPLOYER, ...request, agMonatsentgelt: '700,00' };
      const q = filled('arbeitgeber', alone, createQuestionnaire(QUESTIONNAIRE_ID, form));
      expect(buildLugImport(q, definition, mapping(), {}).problems.join(' ')).toContain(
        '02.11.2026 – steht nicht in der Importdatei',
      );
    });

    const pensioner = {
      geburtsdatum: '17.05.1955',
      dienstverhaeltnis: 'weiteres',
      aktivrenteNichtAnderswo: true,
    };
    it.each([
      ['minijob', '500,00', /es keine Aktivrente, hier ist nichts zu erfassen/],
      ['svpflichtig', '2.500,00', /gehört zum Lohnkonto/],
    ])('the Aktivrente: %s, %s €', (agBeschaeftigungsart, agMonatsentgelt, line) => {
      expect(facts(pensioner, { agBeschaeftigungsart, agMonatsentgelt })).toEqual([
        expect.stringMatching(line),
      ]);
    });

    it.each([
      ['pauschal2', /bei pauschaler Lohnsteuer ist hier nichts zu erfassen/],
      ['elstam', /steht nicht in der Importdatei/],
    ])('contributions of a private health insurance with the wage tax %s', (tax, line) => {
      const insured = { krankenversicherung: 'privat', krankenkasse: null, pkvWiderspruch: true };
      const job = {
        agBeschaeftigungsart: 'minijob',
        agMonatsentgelt: '500,00',
        agBesteuerung: tax,
      };
      expect(facts(insured, job)).toEqual([expect.stringMatching(line)]);
    });
  });

  it('says nothing about answers that say there is nothing', () => {
    expect(facts({}, { agBav: 'keine', agSozialkasse: 'nein', agVwl: false })).toEqual([]);
  });

  it('names a later start of the vermögenswirksame Leistungen only', () => {
    const since = (month: string) => facts({}, { agVwl: true, agVwlSeit: month });
    expect(since('11.2026')).toEqual([]);
    expect(since('01.2027')).toEqual([
      expect.stringMatching(/Januar 2027 – der Vertrag beginnt erst nach der Beschäftigung/),
    ]);
  });

  it('leaves an answer to the file once the mapping writes it', () => {
    const written = facts({}, { agVwl: true, agVwlSeit: '01.2027' }, (used) => {
      used.records.push({
        mask: 'X',
        fields: [{ name: 'Beginn', values: [{ field: 'agVwlSeit', format: 'month' }] }],
      });
    });
    expect(written).toEqual([]);
  });
});
