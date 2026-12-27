// The monthly report as a table (Tobias 2026-12-26), through the form and the session:
// wage types from the bookmark link, last month's report, late values for the month before, what is
// missing and what the Kanzlei is told. Fictitious data.
import { displayValue } from '../../src/logic/display';
import { missingRequired } from '../../src/logic/form';
import { checkFormDefinition } from '../../src/logic/formDefinition';
import { checkHints, fillingHints } from '../../src/logic/hints';
import {
  applyMasterData,
  holdsOtherMasterData,
  masterDataOf,
  presettableFields,
} from '../../src/logic/masterData';
import { masterDataCatalog, masterDataInput } from '../../src/logic/masterDataCatalog';
import type { FieldDefinition, FieldValue, Questionnaire } from '../../src/logic/model';
import { packageExcess } from '../../src/logic/packageLimits';
import { readPayroll } from '../../src/logic/payrollTable';
import { prefillFrom } from '../../src/logic/prefill';
import {
  createQuestionnaire,
  currentPart,
  sealPart,
  setValue,
  startPart,
} from '../../src/logic/questionnaire';
import {
  answer,
  askedSteps,
  currentStep,
  defer,
  enterRole,
  fillMasterData,
  leaveRole,
  neverShown,
  nextStep,
  startSession,
  stepsFor,
  takeOver,
  type Session,
} from '../../src/logic/session';
import { registryOf } from '../../src/logic/formRegistry';
import { verifyQuestionnaire } from '../../src/logic/verify';
import { resealed } from '../netz/verdrehteDateien';
import { completeForm } from '../support/completeForm';
import { formVersion } from '../support/formFiles';
import { note, ok, QUESTIONNAIRE_ID, STROKES } from '../support/sample';

const form = formVersion('lohnmeldung', '1.0.0');
const ROLE = 'arbeitgeber';
const HEAD = {
  abrechnungsmonat: '11.2026',
  agFirma: 'Beispiel Bau GmbH',
  mandantennummer: '99999',
  ansprechpartner: 'Jürgen Beispiel',
  ansprechpartnerEmail: 'lohn@example.org',
};
const LINK = { firma: HEAD.agFirma, lohnarten: '2000 Gehalt; Gehalt\n1000 Stundenlohn; Stunden' };
const COLUMNS = [
  { id: 'c1', kind: 'gehalt', number: '2000', label: 'Gehalt' },
  { id: 'c2', kind: 'stunden', number: '1000', label: 'Stundenlohn' },
];
const TABLE = {
  columns: COLUMNS,
  rows: [
    { rowId: 'r1', number: '34', name: 'Tobias', cells: { c1: '1.500', urlaub: '2' } },
    {
      rowId: 'r2',
      number: '33',
      name: 'Max',
      rates: { c2: '15' },
      days: ['2026-11-03:c2:6', '2026-11-04:c2:4'],
    },
    { rowId: 'r3', name: 'Erika', leaves: true, cells: { c1: '900' } },
  ],
};

const filled = (values: Record<string, unknown>, id = QUESTIONNAIRE_ID): Questionnaire =>
  Object.entries(values).reduce(
    (q, [field, raw]) => ok(setValue(q, form, ROLE, field, raw)),
    ok(startPart(createQuestionnaire(id, form), form, ROLE)),
  );
const dataOf = (q: Questionnaire) => currentPart(q, ROLE)?.data ?? {};
const tableOf = (q: Questionnaire, id = 'lohntabelle') => readPayroll(dataOf(q)[id]);
const linked = (q: Questionnaire, link: Record<string, string> = LINK, fills = {}) => {
  const result = applyMasterData(q, form, ROLE, link, fills);
  if (!result.ok) throw new Error(result.code);
  return result;
};
const table = form.definition.sections
  .flatMap((section) => section.fields)
  .find((field) => field.id === 'lohntabelle') as FieldDefinition;

describe('wage types from the bookmark link', () => {
  const begun = ok(startPart(createQuestionnaire(QUESTIONNAIRE_ID, form), form, ROLE));

  it('are the columns, and nobody has answered yet', () => {
    const { questionnaire } = linked(begun);
    expect(tableOf(questionnaire).columns.map(({ label }) => label)).toEqual([
      'Gehalt',
      'Stundenlohn',
      'Urlaubslohn',
      'Krankheitslohn',
    ]);
    expect(missingRequired(form.definition, ROLE, dataOf(questionnaire))).toContain('lohntabelle');
  });

  it('go back into the link for next time, never a person', () => {
    const data = dataOf(filled({ ...HEAD, lohntabelle: TABLE }));
    expect(masterDataOf(form.definition, ROLE, data).lohnarten).toBe(
      '2000 Gehalt; Gehalt\n1000 Stundenlohn; Stunden\n' +
        'Urlaubslohn; Urlaubslohn\nKrankheitslohn; Krankheitslohn',
    );
    expect(presettableFields(form.definition).map(({ id }) => id)).not.toContain('lohntabelle');
  });

  it('new ones join a table with people once; a removed one stays away', () => {
    const q = filled({ ...HEAD, lohntabelle: TABLE });
    const link = { ...LINK, lohnarten: `${LINK.lohnarten}\n3000 Prämie; Betrag` };
    const first = linked(q, link);
    expect(tableOf(first.questionnaire).columns.map(({ label }) => label)).toContain('Prämie');
    expect(tableOf(first.questionnaire).rows).toEqual(tableOf(q).rows);
    const without = ok(setValue(first.questionnaire, form, ROLE, 'lohntabelle', TABLE));
    const again = linked(without, link, first.fills);
    expect(tableOf(again.questionnaire).columns.map(({ label }) => label)).not.toContain('Prämie');
    // A further wage type is no sign of another firm.
    expect(holdsOtherMasterData(q, form, link)).toBe(false);
    expect(holdsOtherMasterData(q, form, { firma: 'Andere GmbH' })).toBe(true);
  });

  it('are typed on the link page column by column', () => {
    const entry = masterDataCatalog([form])
      .groups.flatMap((group) => group.entries)
      .find(({ key }) => key === 'lohnarten');
    if (!entry) throw new Error('no entry');
    expect(entry.question).toBe('Lohnarten (Spalten der Lohntabelle)');
    expect(masterDataInput(entry, { columns: COLUMNS.slice(0, 1), rows: [] })).toEqual({
      ok: true,
      value: '2000 Gehalt; Gehalt',
    });
    expect(
      masterDataInput(entry, { columns: [{ ...COLUMNS[0], label: '' }], rows: [] }),
    ).toMatchObject({ ok: false, issue: 'payroll.wageLabel' });
  });
});

describe('from last month', () => {
  const at = { local: '2026-11-30T10:00:00.000+01:00', utc: '2026-11-30T09:00:00.000Z' };
  const november = ok(
    sealPart(filled({ ...HEAD, lohntabelle: TABLE, besonderheiten: 'x' }), form, ROLE, {
      nonce: 'ab'.repeat(16),
      systemNote: note(at.local, at.utc),
      acknowledged: form.definition.infoBlocks.map(({ id }) => id),
      signature: { method: 'drawn', strokes: STROKES },
    }),
  );
  const target = createQuestionnaire('3f2b8c1e-0000-4000-8000-000000000001', form);

  it('keeps people, salary and rate and empties the month', () => {
    const { questionnaire, reports } = prefillFrom(target, form, november, form);
    expect(reports[0]?.skipped).toEqual([]);
    expect(dataOf(questionnaire).abrechnungsmonat).toBe('2026-12');
    expect(dataOf(questionnaire).besonderheiten ?? null).toBeNull();
    const { rows } = tableOf(questionnaire);
    expect(rows.map(({ name, cells, rates, days }) => [name, cells, rates, days])).toEqual([
      ['Tobias', { c1: '1500.00' }, {}, []],
      ['Max', {}, { c2: '15.00' }, []],
    ]);
    expect(missingRequired(form.definition, ROLE, dataOf(questionnaire))).not.toContain(
      'lohntabelle',
    );
  });

  it('replaces the columns of the link and takes in what they lack', () => {
    const before = linked(ok(startPart(target, form, ROLE)), {
      lohnarten: '2000 Gehalt; Gehalt\n3000 Prämie; Betrag',
    });
    const taken = prefillFrom(before.questionnaire, form, november, form).questionnaire;
    const after = linked(taken, { lohnarten: '3000 Prämie; Betrag' }, before.fills).questionnaire;
    expect(tableOf(after).rows).toHaveLength(2);
    expect(tableOf(after).columns.map(({ label }) => label)).toEqual([
      'Gehalt',
      'Stundenlohn',
      'Prämie',
      'Urlaubslohn',
      'Krankheitslohn',
    ]);
  });
});

describe('the table touched before the takeover', () => {
  const november = filled({ ...HEAD, lohntabelle: TABLE });
  const target = createQuestionnaire('3f2b8c1e-0000-4000-8000-000000000001', form);
  const begun = ok(startPart(target, form, ROLE));
  const columnsOnly = (columns: unknown[]) =>
    ok(setValue(begun, form, ROLE, 'lohntabelle', { columns, rows: [] }));

  it('takes last month’s people in and keeps the wage type added', () => {
    const typed = columnsOnly([
      { id: 'c1', kind: 'gehalt', number: null, label: 'Gehalt' },
      { id: 'c3', kind: 'betrag', number: null, label: 'Prämie' },
    ]);
    const { questionnaire, reports } = prefillFrom(typed, form, november, form);
    expect(reports[0]?.kept).not.toContain('lohntabelle');
    const { columns, rows } = tableOf(questionnaire);
    expect(rows.map(({ name }) => name)).toEqual(['Tobias', 'Max']);
    expect(columns.filter(({ kind }) => kind === 'gehalt')).toHaveLength(1);
    expect(columns.map(({ label }) => label)).toContain('Prämie');
  });

  it('does not bring back a wage type of the link the employer took out', () => {
    const link = { ...LINK, lohnarten: `${LINK.lohnarten}\n3000 Prämie; Betrag` };
    const first = linked(begun, link);
    const without = ok(setValue(first.questionnaire, form, ROLE, 'lohntabelle', TABLE));
    const again = linked(without, link, first.fills);
    expect(tableOf(again.questionnaire).columns.map(({ label }) => label)).not.toContain('Prämie');
  });
});

describe('filling in', () => {
  const entered = () => {
    const session = enterRole(startSession(form, QUESTIONNAIRE_ID), ROLE);
    if (!session.ok) throw new Error(session.message);
    return session.session;
  };
  const state = (session: ReturnType<typeof entered>) =>
    stepsFor(session).flatMap((step) =>
      step.kind === 'question' && step.fieldId === 'lohntabelle' ? [step.state] : [],
    )[0];

  it('may put off the people and keep the wage types', () => {
    const typed = answer(entered(), 'lohntabelle', { columns: COLUMNS, rows: [] });
    if (!typed.ok) throw new Error(typed.message);
    expect(state(typed.session)).toBe('open');
    const later = defer(typed.session, 'lohntabelle');
    if (!later.ok) throw new Error(later.message);
    expect(state(later.session)).toBe('deferred');
    expect(tableOf(later.session.questionnaire).columns).toHaveLength(4);
    const done = answer(later.session, 'lohntabelle', TABLE);
    if (!done.ok) throw new Error(done.message);
    expect(state(done.session)).toBe('answered');
  });

  // 2026-12-26: a question the link answers is not asked again; the table would have been passed over.
  it('asks for the people although the link gave the wage types', () => {
    const filled = fillMasterData(entered(), LINK);
    if (!filled.ok) throw new Error('refused');
    const asked = askedSteps(filled.session).flatMap((step) =>
      step.kind === 'question' ? [step.fieldId] : [],
    );
    expect(asked).toContain('lohntabelle');
    expect(asked).not.toContain('agFirma');
  });

  it('asks for the late values only after "Ja", and then needs one', () => {
    const q = filled({ ...HEAD, lohntabelle: TABLE });
    expect(missingRequired(form.definition, ROLE, dataOf(q))).toEqual([]);
    const late = ok(setValue(q, form, ROLE, 'fragVormonat', true));
    expect(missingRequired(form.definition, ROLE, dataOf(late))).toEqual(['lohntabelleVormonat']);
  });
});

describe('hints', () => {
  const ids = (q: Questionnaire) => checkHints(q, form.definition).map(({ id }) => id);

  it('come for both tables, each with its own month', () => {
    const q = filled({
      ...HEAD,
      lohntabelle: TABLE,
      fragVormonat: true,
      lohntabelleVormonat: {
        columns: COLUMNS,
        rows: [
          { rowId: 'r1', name: 'Max', days: ['2026-10-30:c2:2', '2026-11-02:c2:2'], rates: {} },
        ],
      },
    });
    expect(ids(q)).toEqual([
      'payrollRate:lohntabelleVormonat',
      'payrollOutside:lohntabelleVormonat',
    ]);
    const outside = checkHints(q, form.definition).at(-1);
    expect(outside?.detail).toEqual(['Max: 02.11.2026.']);
    expect(fillingHints(q, form.definition, ROLE).map(({ id }) => id)).toEqual(ids(q));
  });

  it('name days that a changed month left behind', () => {
    const q = ok(
      setValue(filled({ ...HEAD, lohntabelle: TABLE }), form, ROLE, 'abrechnungsmonat', '12.2026'),
    );
    expect(ids(q)).toEqual(['payrollOutside:lohntabelle']);
  });
});

it('reads as text for the summary of the signature', () => {
  const value = dataOf(filled({ lohntabelle: TABLE })).lohntabelle as FieldValue;
  expect(displayValue(table, value)).toBe(
    '1. 34 Tobias: Gehalt (2000): 1.500,00 €; Urlaub: 2 Tage\n' +
      '2. 33 Max: Stundenlohn (1000): 10,00 Std.; Stundenlohn (1000): 15,00 € je Std.; ' +
      'Kalender: 03.11.: Stundenlohn 6,00 Std.; 04.11.: Stundenlohn 4,00 Std.\n' +
      '3. Erika: Gehalt (2000): 900,00 €; scheidet aus',
  );
});

// Review 2026-12-26: with every question of the head answered last month, „Weiter“ led from the late
// values to the summary, and nobody was asked for this month's hours, holidays and sickness.
describe('after reading in last month’s report', () => {
  const complete = { ...HEAD, abgabetag: '20', ansprechpartnerTelefon: '0911 12345' };
  const people = { columns: COLUMNS, rows: [TABLE.rows[0]] };
  const november = ok(
    sealPart(filled({ ...complete, lohntabelle: people }), form, ROLE, {
      nonce: 'ab'.repeat(16),
      systemNote: note('2026-11-30T10:00:00.000+01:00', '2026-11-30T09:00:00.000Z'),
      acknowledged: form.definition.infoBlocks.map(({ id }) => id),
      signature: { method: 'drawn', strokes: STROKES },
    }),
  );
  const entered = (session: Session): Session => {
    const result = enterRole(session, ROLE);
    if (!result.ok) throw new Error(result.message);
    return result.session;
  };
  const begun = (): Session => {
    const session = startSession(form, '3f2b8c1e-0000-4000-8000-000000000002');
    const taken = takeOver(session, { questionnaire: november, form, altered: false });
    if (!taken.ok) throw new Error(taken.message);
    return taken.session;
  };
  const walk = (session: Session): string[] => {
    const shown: string[] = [];
    let at = session;
    while (shown.at(-1) !== 'summary' && shown.length < 20) {
      shown.push(currentStep(at)?.key ?? 'summary');
      at = nextStep(at);
    }
    return shown;
  };

  it('begins at the month and comes to the table', () => {
    const shown = walk(entered(begun()));
    expect(shown[0]).toBe('question:abrechnungsmonat');
    expect(shown).toContain('question:lohntabelle');
    expect(shown).toContain('question:fragVormonat');
  });

  it('comes to the table after a reload, too, and not again once it was confirmed', () => {
    const reloaded = begun();
    delete reloaded.unseen;
    expect(walk(entered(reloaded))).toContain('question:lohntabelle');
    let at = entered(begun());
    while (currentStep(at)?.key !== 'question:besonderheiten') at = nextStep(at);
    expect(currentStep(entered(leaveRole(at)))?.key).toBe('question:besonderheiten');
  });

  it('the wage types still go into a template', () => {
    expect(neverShown(entered(begun()), ROLE)).not.toContain('lohntabelle');
  });
});

it('refuses a file with too many people or too long a text', () => {
  const q = structuredClone(filled({ lohntabelle: TABLE }));
  const data = dataOf(q) as Record<string, FieldValue>;
  expect(packageExcess(q, form.definition)).toBeUndefined();
  data.lohntabelle = {
    columns: [],
    rows: Array.from({ length: 101 }, (_, i) => ({ rowId: `r${i + 1}`, name: 'x' })),
  };
  expect(packageExcess(q, form.definition)).toContain('101 Zeilen, möglich sind höchstens 100');
  data.lohntabelle = { columns: [], rows: [{ rowId: 'r1', name: 'x'.repeat(5000) }] };
  expect(packageExcess(q, form.definition)).toContain('mehr als 200 Zeichen');
});

describe('definition rules', () => {
  const problems = (change: (fields: Record<string, unknown>[]) => void) => {
    const definition = structuredClone(form.definition);
    change(
      definition.sections.flatMap((section) => section.fields) as unknown as Record<
        string,
        unknown
      >[],
    );
    return checkFormDefinition(definition).map(({ message }) => message);
  };
  const by = (fields: Record<string, unknown>[], id: string) =>
    fields.find((field) => field.id === id) ?? {};

  it.each<[string, (fields: Record<string, unknown>[]) => void, string]>([
    [
      'a month',
      (fields) => Reflect.deleteProperty(by(fields, 'lohntabelle'), 'monthFrom'),
      'needs monthFrom',
    ],
    [
      'an earlier table to add to',
      (fields) => (by(fields, 'lohntabelleVormonat').supplements = 'agFirma'),
      'must be an earlier payroll table',
    ],
    [
      'no table of late values in the link',
      (fields) => (by(fields, 'lohntabelleVormonat').masterData = 'x'),
      'come from the other table',
    ],
    [
      'no more than 100 rows',
      (fields) => (by(fields, 'lohntabelle').maxRows = 101),
      'at most 100 rows',
    ],
    [
      'supplements at a payroll table only',
      (fields) => (by(fields, 'agFirma').supplements = 'lohntabelle'),
      'only payroll tables supplement',
    ],
  ])('want %s', (_what, change, message) => {
    expect(problems(change).join('\n')).toContain(message);
  });
});

describe('quality audit 2026-12-27: the link beside last month’s report', () => {
  const OTHER = '11111111-1111-4111-8111-111111111111';
  const report = (values: Record<string, unknown> = {}) => ({
    questionnaire: filled({ ...HEAD, lohntabelle: TABLE, ...values }),
    form,
    altered: false,
  });
  const taken = (source = report()): Session => {
    const result = takeOver(startSession(form, OTHER), source);
    if (!result.ok) throw new Error(result.message);
    return result.session;
  };
  const enter = (session: Session): Session => {
    const entered = enterRole(session, ROLE);
    if (!entered.ok) throw new Error(entered.message);
    return entered.session;
  };
  const link = { ...LINK, mandantennummer: '77777' };

  it('another value of the link is named once: the report holds', () => {
    const first = fillMasterData(enter(taken()), link);
    if (!first.ok) throw new Error('not filled');
    const label = form.definition.sections
      .flatMap(({ fields }) => fields)
      .find(({ id }) => id === 'mandantennummer')?.label;
    expect(first.differing).toEqual([label]);
    expect(currentPart(first.session.questionnaire, ROLE)?.data.mandantennummer).toBe('99999');
    const again = fillMasterData(first.session, link);
    expect(again.ok && again.differing).toEqual([]);
    // Without a report nothing is another file's.
    const own = fillMasterData(enter(startSession(form, OTHER)), link);
    expect(own.ok && own.differing).toEqual([]);
  });

  it('a wage type without room is named, and the people come over', () => {
    const columns = Array.from({ length: 20 }, (_, i) => ({
      id: `c${i + 1}`,
      kind: 'betrag',
      number: String(3000 + i),
      label: `Zulage ${i + 1}`,
    }));
    const full = report({
      lohntabelle: { columns, rows: [{ rowId: 'r1', name: 'Max', cells: { c1: '100' } }] },
    });
    const more = { ...LINK, lohnarten: '4000 Neue Zulage; Betrag' };
    // The report first, then the link.
    const later = fillMasterData(enter(taken(full)), more);
    expect(later.ok && later.skipped.join()).toContain('„Neue Zulage (4000)“ passt nicht mehr');
    // The link first, then the report.
    const begun = fillMasterData(enter(startSession(form, OTHER)), more);
    if (!begun.ok) throw new Error('not filled');
    const joined = takeOver(leaveRole(begun.session), full);
    if (!joined.ok) throw new Error(joined.message);
    expect(joined.lines.join()).toContain('„Neue Zulage (4000)“ passt nicht mehr');
    const table = currentPart(joined.session.questionnaire, ROLE)?.data.lohntabelle;
    expect(readPayroll(table).rows.map(({ name }) => name)).toEqual(['Max']);
  });

  it('a link never holds the month of the report', () => {
    expect(presettableFields(form.definition).map(({ id }) => id)).not.toContain(
      'abrechnungsmonat',
    );
  });
});

// A file made elsewhere: the screen and the sums leave out what they cannot read.
describe('quality audit 2026-12-27: a table the app does not write', () => {
  const complete = completeForm(form, 'first');
  const findings = (value: FieldValue) => {
    const own = complete.parts[ROLE] ?? [];
    const parts = own.map((part) => ({ ...part, data: { ...part.data, lohntabelle: value } }));
    const file = resealed({ ...complete, parts: { [ROLE]: parts } });
    return verifyQuestionnaire(file, { registry: registryOf([form]) }).parts.flatMap(
      (part) => part.findings,
    );
  };
  const [gehalt] = COLUMNS;
  const row = (rowId: string, cells: Record<string, string>) => ({
    ...{ rowId, number: null, name: rowId, leaves: false, cells, rates: {}, before: {}, days: [] },
  });

  it('is named, the app’s own is not', () => {
    const own = dataOf(complete).lohntabelle ?? null;
    expect(findings(own)).toEqual([]);
    for (const rows of [
      [row('r1', { c1: '1000.00' }), row('r1', { c1: '2000.00' })],
      [row('r1', { c1: '1000.00', c9: '500.00' })],
      [row('r1', { c1: '-1000.00' })],
      [row('r1', { c1: '1000.00' }), 'Muster 5000'],
    ]) {
      const value = { columns: [gehalt], rows } as unknown as FieldValue;
      expect(findings(value).map(({ code }) => code)).toEqual(['tableUnusual']);
    }
  });
});
